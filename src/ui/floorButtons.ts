// Floor buttons, shown once the office has more than one floor. Keys 1-9 work too.
import type { World } from '../world/World';

export function mountFloorButtons(container: HTMLElement, world: World) {
  const panel = document.createElement('nav');
  panel.className = 'floor-panel glass';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Floors');
  container.append(panel);

  world.onLevels = (count, view) => {
    panel.hidden = count < 2;
    panel.replaceChildren(
      ...Array.from({ length: count }, (_, i) => count - 1 - i).map((level) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = level === 0 ? 'G' : `${level + 1}F`;
        b.title = `${level === 0 ? 'Ground floor' : `Floor ${level + 1}`} (${level + 1})`;
        b.setAttribute('aria-pressed', String(level === view));
        b.addEventListener('click', () => world.setLevel(level));
        return b;
      }),
    );
  };

  addEventListener('keydown', (e) => {
    const n = Number(e.key);
    if (!panel.hidden && n >= 1 && n <= world.levelCount && !e.ctrlKey && !e.metaKey && !e.altKey) world.setLevel(n - 1);
  });
}
