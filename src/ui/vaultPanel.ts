// The server room's controls, and the poll that keeps its graph current.
import { hwLines } from '../world/ServerRoom';
import type { World } from '../world/World';

const HIDE_KEY = 'agent-floor:hide-note-names';
const PANTRY_KEY = 'agent-floor:simple-pantry';
const POLL_MS = 15_000;

export function mountVaultPanel(container: HTMLElement, world: World) {
  const panel = document.createElement('div');
  panel.className = 'vault-panel glass';
  panel.hidden = true;
  const legend = document.createElement('ul');
  const button = (label: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    return b;
  };
  const go = button('Server room (V)');
  const hide = button('Hide names');
  const row = document.createElement('div');
  const pantry = button('Simple pantry');
  row.append(go, hide, pantry);
  const readout = document.createElement('p');
  readout.hidden = true;
  panel.append(legend, readout, row);
  container.append(panel);

  let hidden = false;
  try {
    hidden = localStorage.getItem(HIDE_KEY) === '1';
  } catch {
    /* storage unavailable */
  }
  const apply = () => {
    world.server.setHideNames(hidden);
    hide.setAttribute('aria-pressed', String(hidden));
    hide.textContent = hidden ? 'Show names' : 'Hide names';
    panel.classList.toggle('names-hidden', hidden);
  };
  apply();

  // The lighter cartoon pantry, for when the PC is busy.
  let simple = false;
  try {
    simple = localStorage.getItem(PANTRY_KEY) === '1';
  } catch {
    /* storage unavailable */
  }
  const applyPantry = () => {
    world.setRealisticPantry(!simple);
    pantry.textContent = simple ? 'Realistic pantry' : 'Simple pantry';
  };
  applyPantry();
  pantry.addEventListener('click', () => {
    simple = !simple;
    applyPantry();
    try {
      localStorage.setItem(PANTRY_KEY, simple ? '1' : '0');
    } catch {
      /* still applies for this visit */
    }
  });

  go.addEventListener('click', () => world.focusServer());
  hide.addEventListener('click', () => {
    hidden = !hidden;
    apply();
    try {
      localStorage.setItem(HIDE_KEY, hidden ? '1' : '0');
    } catch {
      /* still applies for this visit */
    }
  });
  addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'v' && !e.ctrlKey && !e.metaKey && !e.altKey && !panel.hidden) world.focusServer();
  });

  let flyOnLoad = new URLSearchParams(location.search).has('server');
  async function poll() {
    try {
      const res = await fetch('/vault', { cache: 'no-store' });
      if (!res.ok) return;
      const changed = world.server.setData(await res.json());
      panel.hidden = !world.server.available;
      if (changed)
        legend.replaceChildren(
          ...world.server.folders().map((f) => {
            const li = document.createElement('li');
            const dot = document.createElement('i');
            dot.style.background = f.color;
            const name = document.createElement('span');
            name.textContent = f.name;
            li.append(dot, name);
            return li;
          }),
        );
      if (flyOnLoad && world.server.available) {
        flyOnLoad = false;
        world.focusServer();
      }
    } catch {
      /* not running, or the hosted demo: no server room */
    }
  }
  async function pollHardware() {
    if (document.hidden) return;
    try {
      const res = await fetch('/hw', { cache: 'no-store' });
      if (!res.ok) return;
      const stats = await res.json();
      world.server.setStats(stats);
      readout.hidden = !stats.available;
      if (stats.available) readout.textContent = hwLines(stats).join('\n');
    } catch {
      /* the floor is not running */
    }
  }
  poll();
  setInterval(poll, POLL_MS);
  pollHardware();
  setInterval(pollHardware, 3000);
}
