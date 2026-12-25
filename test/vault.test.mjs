import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { scanVault } from '../server/vault.mjs';
import { startServer } from '../server/index.mjs';

async function fakeVault() {
  const root = await mkdtemp(join(tmpdir(), 'vault-'));
  const files = {
    'Home.md': '[[Alpha]] [[alpha|again]] [[Sub/Beta#Part]] ![[Gamma]] [rel](Sub/My%20Note.md) [web](https://x.com/a.md) [[Missing]] [[pic.png]] [[Home]]',
    'Alpha.md': 'SECRET-BODY\n`[[Gamma]]`\n```\n[[Gamma]]\n```\n',
    'Gamma.md': '',
    'Sub/Beta.md': '[up](../Alpha.md) [[Dup]]',
    'Sub/Dup.md': '',
    'Other/Dup.md': '',
    'Sub/My Note.md': '[[Other/Dup]]',
    '.obsidian/Hidden.md': '[[Alpha]]',
    '.trash/Old.md': '[[Alpha]]',
  };
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return root;
}

const named = (g) => {
  const id = (i) => (g.nodes[i].folder ? `${g.nodes[i].folder}/` : '') + g.nodes[i].name;
  return g.edges.map(([a, b]) => [id(a), id(b)].sort().join(' - ')).sort();
};

test('vault links resolve like Obsidian, and only names leave', async () => {
  const root = await fakeVault();
  try {
    const g = await scanVault(root);
    assert.equal(g.nodes.length, 7);
    assert.deepEqual(named(g), [
      'Alpha - Home',
      'Alpha - Sub/Beta',
      'Gamma - Home',
      'Home - Sub/Beta',
      'Home - Sub/My Note',
      'Other/Dup - Sub/My Note',
      'Sub/Beta - Sub/Dup',
    ]);
    assert.ok(!JSON.stringify(g).includes('SECRET-BODY'));
    assert.ok(!JSON.stringify(g).includes(root.split(/[\\/]/).pop()));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('GET /vault serves the graph and reports a missing vault', async () => {
  const root = await fakeVault();
  const ok = await startServer({ port: 4391, vaultDir: root, log: () => {} });
  const none = await startServer({ port: 4392, vaultDir: join(root, 'nope'), log: () => {} });
  try {
    const g = await (await fetch('http://127.0.0.1:4391/vault')).json();
    assert.equal(g.available, true);
    assert.equal(g.nodes.length, 7);
    assert.ok(g.hash);
    const n = await (await fetch('http://127.0.0.1:4392/vault')).json();
    assert.equal(n.available, false);
  } finally {
    await ok.close();
    await none.close();
    await rm(root, { recursive: true, force: true });
  }
});
