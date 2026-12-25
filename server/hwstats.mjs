// CPU and graphics card readings for the server room. Windows only; anything that
// cannot be read is null, never a guess. The reader runs only while someone is looking.
// CPU temperature needs a kernel driver, so it is taken from LibreHardwareMonitor's
// own web page on this PC, when the owner has that program and its web server on.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./hwstats.ps1', import.meta.url));
const IDLE_MS = 20_000;
const STALE_MS = 15_000;
// Only ever this PC. `localhost` is for a server that was bound to that name.
const LHM_URLS = ['http://127.0.0.1:8085/data.json', 'http://localhost:8085/data.json'];

/** The CPU temperature in LibreHardwareMonitor's sensor tree, or null. */
export function cpuTempFrom(tree) {
  const found = [];
  const walk = (node, chip, group) => {
    const text = node?.Text ?? '';
    if (/ryzen|threadripper|epyc|intel (core|xeon)/i.test(text)) chip = true;
    if (chip && group === 'Temperatures' && typeof node.Value === 'string') {
      const value = parseFloat(node.Value.replace(',', '.'));
      // Fahrenheit, blanks and dead sensors are treated as no reading.
      if (node.Value.includes('C') && value > 0 && value < 150) found.push([text, value]);
    }
    for (const child of node?.Children ?? []) walk(child, chip, text);
  };
  walk(tree, false, '');
  for (const name of [/tctl|tdie/i, /package/i]) {
    const hit = found.find(([text]) => name.test(text));
    if (hit) return Math.round(hit[1]);
  }
  return null;
}

async function readCpuTemp() {
  for (const url of LHM_URLS) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500), redirect: 'error' });
      if (res.ok) return cpuTempFrom(await res.json());
    } catch {
      /* not running, or its web server is off */
    }
  }
  return null;
}

export function createHwMonitor() {
  let child = null;
  let last = null;
  let lastAt = 0;
  let idle = null;
  let cpuTemp = null;
  let asking = false;

  const refreshCpuTemp = () => {
    if (asking) return;
    asking = true;
    readCpuTemp().then((t) => {
      cpuTemp = t;
      asking = false;
    });
  };

  const stop = () => {
    clearTimeout(idle);
    child?.kill();
    child = null;
  };

  function start() {
    const script = `$parentId = ${process.pid}\n${readFileSync(SCRIPT, 'utf8')}`;
    const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    proc.on('error', () => {});
    proc.on('exit', () => {
      if (child === proc) child = null;
    });
    createInterface({ input: proc.stdout }).on('line', (line) => {
      try {
        last = JSON.parse(line);
        lastAt = Date.now();
      } catch {
        /* not a reading */
      }
    });
    child = proc;
  }

  return {
    read() {
      if (process.platform !== 'win32') return { available: false };
      if (!child) start();
      refreshCpuTemp();
      clearTimeout(idle);
      idle = setTimeout(stop, IDLE_MS);
      idle.unref?.();
      return last && Date.now() - lastAt < STALE_MS ? { available: true, ...last, cpuTemp } : { available: false };
    },
    stop,
  };
}
