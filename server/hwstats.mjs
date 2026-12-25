// CPU and graphics card readings for the server room. Windows only; anything that
// cannot be read is null, never a guess. The reader runs only while someone is looking.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./hwstats.ps1', import.meta.url));
const IDLE_MS = 20_000;
const STALE_MS = 15_000;

export function createHwMonitor() {
  let child = null;
  let last = null;
  let lastAt = 0;
  let idle = null;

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
      clearTimeout(idle);
      idle = setTimeout(stop, IDLE_MS);
      idle.unref?.();
      return last && Date.now() - lastAt < STALE_MS ? { available: true, ...last } : { available: false };
    },
    stop,
  };
}
