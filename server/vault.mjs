// Read-only scan of an Obsidian vault into a graph: note names, folders and links.
// Note contents are read to find links and are never returned. Nothing is written.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

/**
 * The vault to show: AGENT_FLOOR_VAULT, or "vault" in ~/.agent-floor/config.json.
 * Nothing is read unless one of them names a folder.
 */
export function vaultPath() {
  if (process.env.AGENT_FLOOR_VAULT) return process.env.AGENT_FLOOR_VAULT;
  const home = process.env.AGENT_FLOOR_HOME || join(homedir(), '.agent-floor');
  try {
    const { vault } = JSON.parse(readFileSync(join(home, 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
    return typeof vault === 'string' ? vault : '';
  } catch {
    return '';
  }
}

/** Markdown files under `root`, skipping dot folders (.obsidian, .trash) and links. */
async function walk(root, rel = '', out = []) {
  for (const e of await readdir(join(root, rel), { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'node_modules' || e.isSymbolicLink()) continue;
    const path = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) await walk(root, path, out);
    else if (/\.md$/i.test(e.name)) out.push(path);
  }
  return out;
}

/** Link targets written in a note. Code blocks and inline code do not link. */
export function linksIn(text) {
  const body = text
    .replace(/^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1/gm, '')
    .replace(/`[^`\n]*`/g, '');
  const out = [];
  for (const m of body.matchAll(/\[\[([^\[\]\n]+?)\]\]/g)) {
    // [[target#heading|alias]]; a table cell writes the pipe as \|
    const target = m[1].split(/\\?\|/)[0].split('#')[0].trim();
    if (target) out.push({ target, relative: false });
  }
  for (const m of body.matchAll(/\[[^\]\n]*\]\((<[^>\n]+>|[^)\s]+)(?:\s+"[^"\n]*")?\)/g)) {
    let target = m[1].replace(/^<|>$/g, '');
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // http:, obsidian:, file: ...
    target = target.split('#')[0];
    try {
      target = decodeURIComponent(target);
    } catch {
      /* keep it as written */
    }
    if (/\.md$/i.test(target)) out.push({ target, relative: true });
  }
  return out;
}

function resolver(files) {
  const byPath = new Map();
  const byName = new Map();
  files.forEach((path, i) => {
    const key = path.slice(0, -3).toLowerCase();
    byPath.set(key, i);
    const name = posix.basename(key);
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(i);
  });
  return (from, { target, relative }) => {
    const key = target.replace(/\\/g, '/').replace(/^\//, '').replace(/\.md$/i, '').toLowerCase();
    const folder = posix.dirname(files[from].toLowerCase());
    if (relative || key.startsWith('.')) {
      const hit = byPath.get(posix.normalize(posix.join(folder, key)));
      if (hit !== undefined) return hit;
    }
    if (byPath.has(key)) return byPath.get(key);
    // A bare name, or the tail of a path: prefer the same folder, then the shortest path.
    let matches = byName.get(posix.basename(key)) || [];
    if (key.includes('/')) matches = matches.filter((i) => `/${files[i].slice(0, -3).toLowerCase()}`.endsWith(`/${key}`));
    if (!matches.length) return undefined;
    return (
      matches.find((i) => posix.dirname(files[i].toLowerCase()) === folder) ??
      [...matches].sort((a, b) => files[a].split('/').length - files[b].split('/').length || files[a].length - files[b].length)[0]
    );
  };
}

/** Per-file cache so a rescan only reads notes that changed. */
const cache = new Map();

export async function scanVault(root) {
  const files = (await walk(root)).sort();
  const resolve = resolver(files);
  const seen = new Set();
  const edges = [];
  for (let i = 0; i < files.length; i++) {
    const full = join(root, files[i]);
    let links;
    try {
      const { mtimeMs, size } = await stat(full);
      const stamp = `${mtimeMs}:${size}`;
      let hit = cache.get(full);
      if (hit?.stamp !== stamp) cache.set(full, (hit = { stamp, links: linksIn(await readFile(full, 'utf8')) }));
      links = hit.links;
    } catch {
      continue; // renamed or locked mid-scan; the next scan gets it
    }
    for (const link of links) {
      const j = resolve(i, link);
      if (j === undefined || j === i) continue;
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push(i < j ? [i, j] : [j, i]);
    }
  }
  const nodes = files.map((path) => {
    const dir = posix.dirname(path);
    return { name: posix.basename(path).slice(0, -3), folder: dir === '.' ? '' : dir };
  });
  const hash = createHash('sha1').update(JSON.stringify([nodes, edges])).digest('hex').slice(0, 12);
  return { nodes, edges, hash };
}
