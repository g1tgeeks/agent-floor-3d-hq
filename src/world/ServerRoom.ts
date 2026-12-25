// The server room inside the building: racks along its side walls, with the Obsidian vault floating above them
// as a slowly turning 3D graph. It only ever knows note names, folders and links.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector2,
  Vector3,
  type Camera,
} from 'three';
import { disposeKit, Kit } from './kit';
import { OFFICE_D, SERVER_W, type Rect } from './layout';
import { clay, G } from './materials';
import type { ThemeName } from './palette';
import { fit, makeCanvas, roundRect, UI_FONT } from './text';

export interface VaultGraph {
  available: boolean;
  hash: string;
  nodes: { name: string; folder: string }[];
  edges: [number, number][];
}

/** What GET /hw returns. Anything that cannot be read is null. */
export interface HwStats {
  available: boolean;
  cpu?: number | null;
  cpuTemp?: number | null;
  gpu?: number | null;
  gpuTemp?: number | null;
}

/** One line per chip, as shown on the screen and in the panel. */
export function hwLines(s: HwStats) {
  const use = (v?: number | null) => (v == null ? 'not available' : `${v}%`);
  const heat = (v?: number | null) => (v == null ? 'temp not available' : `${v} \u00b0C`);
  return [`CPU  ${use(s.cpu)}  \u00b7  ${heat(s.cpuTemp)}`, `GPU  ${use(s.gpu)}  \u00b7  ${heat(s.gpuTemp)}`];
}

export interface FolderColor {
  name: string;
  color: string;
  count: number;
}

const WIDTH = SERVER_W;
const DEPTH = OFFICE_D;
/** Graph radius, half height and the height of its centre, in metres. All inside the walls. */
const RADIUS = 3.6;
const HALF_HEIGHT = 1.4;
const HEIGHT = 2.0;
const ITERATIONS = 260;
const LABELS = 14;
const FOLDER_COLORS = ['#ff5f2e', '#3b82f6', '#22c55e', '#f5a524', '#a855f7', '#06b6d4', '#ec4899', '#84cc16', '#ef4444', '#14b8a6', '#6366f1', '#d97706'];

export class ServerRoom {
  readonly root = new Group();
  readonly focus = new Vector3(0, 1.3, 0);
  private placed = false;
  private shell: Group;
  private sign = makeCanvas(1024, 192);
  private screen = makeCanvas(768, 224);
  private screenSprite: Sprite;
  private leds: InstancedMesh;
  private ledClock = 0;
  private graph = new Group();
  private nodes: InstancedMesh | null = null;
  private lines: LineSegments | null = null;
  private hot: LineSegments | null = null;
  private labels: { sprite: Sprite; node: number }[] = [];
  private data: VaultGraph | null = null;
  private pos = new Float32Array(0);
  private shown = new Float32Array(0);
  private degree: number[] = [];
  private step = ITERATIONS;
  private hovered = -1;
  private hideNames = false;
  private theme: ThemeName = 'light';
  private tip = document.createElement('div');

  constructor(private container: HTMLElement) {
    this.root.visible = false;
    this.shell = this.buildShell();
    this.leds = this.buildLeds();
    const signMesh = new Mesh(G.box(3.2, 0.6, 0.02), new MeshBasicMaterial({ map: this.sign.texture, transparent: true }));
    // Over the door, readable from inside the room.
    signMesh.position.set(0, 2.72, -DEPTH / 2 + 0.14);
    this.graph.position.y = HEIGHT;
    // A readout floating above the graph, always turned to the camera.
    this.screenSprite = new Sprite(new SpriteMaterial({ map: this.screen.texture, transparent: true, depthTest: false, depthWrite: false }));
    this.screenSprite.renderOrder = 4; // over the sign behind it
    this.screenSprite.scale.set(4.8, 1.4, 1);
    this.screenSprite.position.y = 4.3;
    this.screenSprite.visible = false;
    this.root.add(this.screenSprite);
    this.root.add(this.shell, this.leds, signMesh, this.graph);
    this.tip.className = 'note-tip glass';
    this.tip.hidden = true;
    container.append(this.tip);
  }

  // ---------------------------------------------------------------- room

  /** Follow the room as the building is reshaped around it. */
  setRect(rect: Rect) {
    this.placed = true;
    this.root.position.set(rect.x, 0, rect.z);
    this.focus.set(rect.x, 1.3, rect.z);
    this.root.visible = Boolean(this.data?.available);
  }

  setStats(s: HwStats) {
    this.screenSprite.visible = s.available;
    if (!s.available) return;
    const { ctx, texture, canvas } = this.screen;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(12,16,24,0.88)';
    roundRect(ctx, 4, 4, canvas.width - 8, canvas.height - 8, 28);
    ctx.fill();
    ctx.fillStyle = '#7dd3fc';
    ctx.font = `600 50px ${UI_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    hwLines(s).forEach((line, i) => ctx.fillText(line, 40, 70 + i * 84, canvas.width - 80));
    texture.needsUpdate = true;
  }

  private buildShell() {
    const k = new Kit();
    const rack = clay('#20252e');
    const face = clay('#2b313c');
    const trim = clay('#8c96a6');
    // Walls, glass and door belong to the building; this is only the equipment.
    for (const spot of this.rackSpots()) {
      k.push(spot.x, 0, spot.z, spot.ry);
      k.add(G.rbox(0.9, 2.3, 0.8, 0.05), rack, 0, 1.15, 0);
      for (let i = 0; i < 6; i++) k.add(G.box(0.76, 0.26, 0.02), face, 0, 0.35 + i * 0.34, 0.41, { cast: false });
      k.add(G.box(0.92, 0.04, 0.82), trim, 0, 2.31, 0, { cast: false });
      k.pop();
    }
    // The projector the graph rises from.
    k.add(G.cyl(1.1, 1.3, 0.35, 24), rack, 0, 0.18, 0);
    k.add(G.cyl(0.85, 0.85, 0.06, 24), clay('#7dd3fc', { emissive: '#38bdf8', emissiveIntensity: 0.9 }), 0, 0.38, 0, { cast: false });
    return k.build();
  }

  private rackSpots() {
    const spots: { x: number; z: number; ry: number }[] = [];
    for (let z = -DEPTH / 2 + 1.1; z <= DEPTH / 2 - 0.8; z += 1.15) {
      spots.push({ x: -WIDTH / 2 + 0.55, z, ry: Math.PI / 2 });
      spots.push({ x: WIDTH / 2 - 0.55, z, ry: -Math.PI / 2 });
    }
    return spots;
  }

  private buildLeds() {
    const spots = this.rackSpots();
    const mesh = new InstancedMesh(G.box(0.05, 0.05, 0.02), new MeshBasicMaterial(), spots.length * 18);
    const m = new Matrix4();
    const turn = new Matrix4();
    let n = 0;
    for (const s of spots) {
      turn.makeRotationY(s.ry).setPosition(s.x, 0, s.z);
      for (let row = 0; row < 6; row++)
        for (let col = 0; col < 3; col++) {
          m.makeTranslation(-0.28 + col * 0.09, 0.35 + row * 0.34, 0.43).premultiply(turn);
          mesh.setMatrixAt(n, m);
          mesh.setColorAt(n, new Color('#22c55e'));
          n++;
        }
    }
    return mesh;
  }

  private blink() {
    const c = new Color();
    for (let i = 0; i < this.leds.count; i++) {
      const r = Math.random();
      c.set(r > 0.45 ? '#22c55e' : r > 0.3 ? '#38bdf8' : r > 0.26 ? '#f5a524' : '#12351f');
      this.leds.setColorAt(i, c);
    }
    this.leds.instanceColor!.needsUpdate = true;
  }

  private drawSign() {
    const { ctx, texture, canvas } = this.sign;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(16,20,28,0.92)';
    roundRect(ctx, 0, 0, canvas.width, canvas.height, 36);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 76px ${UI_FONT}`;
    ctx.fillText('SERVER ROOM', 512, 72);
    ctx.fillStyle = '#7dd3fc';
    ctx.font = `500 42px ${UI_FONT}`;
    ctx.fillText(`${this.data?.nodes.length ?? 0} notes · ${this.data?.edges.length ?? 0} links`, 512, 146);
    texture.needsUpdate = true;
  }

  // ---------------------------------------------------------------- graph

  get available() {
    return this.placed && Boolean(this.data?.available);
  }

  folders(): FolderColor[] {
    const counts = new Map<string, number>();
    for (const n of this.data?.nodes ?? []) counts.set(top(n.folder), (counts.get(top(n.folder)) ?? 0) + 1);
    return [...counts.keys()].sort().map((name, i) => ({ name, color: FOLDER_COLORS[i % FOLDER_COLORS.length], count: counts.get(name)! }));
  }

  setData(data: VaultGraph) {
    this.root.visible = data.available && this.placed;
    if (!data.available || data.hash === this.data?.hash) return false;
    // Notes that were already there start where they are, so an edit does not reshuffle the graph.
    const before = new Map<string, number>();
    this.data?.nodes.forEach((n, i) => before.set(`${n.folder}/${n.name}`, i));
    const old = this.pos;
    this.data = data;
    const count = data.nodes.length;
    this.degree = new Array(count).fill(0);
    for (const [a, b] of data.edges) {
      this.degree[a]++;
      this.degree[b]++;
    }
    const folders = this.folders();
    const index = new Map(folders.map((f, i) => [f.name, i]));
    this.pos = new Float32Array(count * 3);
    let kept = 0;
    data.nodes.forEach((n, i) => {
      const j = before.get(`${n.folder}/${n.name}`);
      if (j !== undefined) {
        this.pos.set(old.subarray(j * 3, j * 3 + 3), i * 3);
        kept++;
        return;
      }
      // Each folder starts in its own patch of a sphere, so clusters form quickly.
      const f = index.get(top(n.folder))!;
      const y = 1 - (2 * (f + 0.5)) / folders.length;
      const a = f * 2.39996;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      this.pos.set([Math.cos(a) * r * 6 + noise(i, 1), y * 6 + noise(i, 2), Math.sin(a) * r * 6 + noise(i, 3)], i * 3);
    });
    this.step = kept > count / 2 ? ITERATIONS - 60 : 0;
    this.shown = new Float32Array(count * 3);
    this.hovered = -1;
    this.tip.hidden = true;
    this.buildGraph();
    this.drawSign();
    return true;
  }

  private buildGraph() {
    this.clearGraph();
    const { nodes, edges } = this.data!;
    const colors = new Map(this.folders().map((f) => [f.name, new Color(f.color)]));
    const mesh = new InstancedMesh(new SphereGeometry(1, 10, 8), new MeshBasicMaterial({ toneMapped: false, fog: false }), nodes.length);
    nodes.forEach((n, i) => mesh.setColorAt(i, colors.get(top(n.folder))!));
    mesh.frustumCulled = false;
    const line = (count: number, material: LineBasicMaterial) => {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(count * 6), 3));
      const l = new LineSegments(g, material);
      l.frustumCulled = false;
      return l;
    };
    this.lines = line(edges.length, new LineBasicMaterial({ transparent: true, depthWrite: false, fog: false }));
    this.hot = line(edges.length, new LineBasicMaterial({ fog: false }));
    this.hot.geometry.setDrawRange(0, 0);
    this.nodes = mesh;
    this.graph.add(this.lines, this.hot, mesh);

    const busiest = this.degree.map((d, i) => [d, i]).filter(([d]) => d > 0).sort((a, b) => b[0] - a[0]).slice(0, LABELS);
    for (const [, node] of busiest) {
      const sprite = label(nodes[node].name);
      this.labels.push({ sprite, node });
      this.graph.add(sprite);
    }
    this.setTheme(this.theme);
  }

  private clearGraph() {
    for (const { sprite } of this.labels) {
      sprite.material.map?.dispose();
      sprite.material.dispose();
    }
    this.labels = [];
    for (const o of [this.nodes, this.lines, this.hot]) {
      if (!o) continue;
      o.geometry.dispose();
      (o.material as MeshBasicMaterial).dispose();
    }
    this.graph.clear();
  }

  /** One round of a force layout: notes push apart, links pull together. */
  private relax() {
    const p = this.pos;
    const n = p.length / 3;
    const force = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = p[i * 3] - p[j * 3];
        const dy = p[i * 3 + 1] - p[j * 3 + 1];
        const dz = p[i * 3 + 2] - p[j * 3 + 2];
        const k = 1 / (dx * dx + dy * dy + dz * dz + 0.05);
        force[i * 3] += dx * k;
        force[i * 3 + 1] += dy * k;
        force[i * 3 + 2] += dz * k;
        force[j * 3] -= dx * k;
        force[j * 3 + 1] -= dy * k;
        force[j * 3 + 2] -= dz * k;
      }
    }
    for (const [a, b] of this.data!.edges) {
      // Softer for hubs, or a note with a hundred links collapses its neighbours onto itself.
      const k = 0.3 / Math.sqrt(Math.min(this.degree[a], this.degree[b]));
      for (let c = 0; c < 3; c++) {
        const d = (p[b * 3 + c] - p[a * 3 + c]) * k;
        force[a * 3 + c] += d;
        force[b * 3 + c] -= d;
      }
    }
    const limit = 0.9 * (1 - this.step / ITERATIONS) + 0.02;
    for (let i = 0; i < n; i++) {
      // Gravity keeps unlinked notes from drifting away.
      const gravity = n / 2200;
      const fx = force[i * 3] - p[i * 3] * gravity;
      const fy = force[i * 3 + 1] - p[i * 3 + 1] * gravity;
      const fz = force[i * 3 + 2] - p[i * 3 + 2] * gravity;
      const length = Math.hypot(fx, fy, fz) || 1;
      const move = Math.min(length, limit) / length;
      p[i * 3] += fx * move;
      p[i * 3 + 1] += fy * move;
      p[i * 3 + 2] += fz * move;
    }
    this.step++;
  }

  /** Copy the layout into the meshes, scaled to fit the room. */
  private place() {
    const n = this.pos.length / 3;
    if (!n || !this.nodes || !this.lines) return;
    const radii = Array.from({ length: n }, (_, i) => Math.hypot(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2])).sort((a, b) => a - b);
    const scale = RADIUS / Math.max(1, radii[Math.floor((n - 1) * 0.97)]);
    const m = new Matrix4();
    const base = Math.min(0.065, 1.0 / Math.sqrt(n));
    for (let i = 0; i < n; i++) {
      // Stragglers are pulled back to the edge so nothing pokes through a wall.
      const flat = Math.hypot(this.pos[i * 3], this.pos[i * 3 + 2]) * scale;
      const pull = flat > RADIUS ? RADIUS / flat : 1;
      const x = this.pos[i * 3] * scale * pull;
      const y = Math.max(-HALF_HEIGHT, Math.min(HALF_HEIGHT, this.pos[i * 3 + 1] * scale * (HALF_HEIGHT / RADIUS)));
      const z = this.pos[i * 3 + 2] * scale * pull;
      this.shown.set([x, y, z], i * 3);
      const size = base * (0.75 + Math.sqrt(this.degree[i]) * 0.36);
      m.makeScale(size, size, size).setPosition(x, y, z);
      this.nodes.setMatrixAt(i, m);
    }
    this.nodes.instanceMatrix.needsUpdate = true;
    this.writeLines(this.lines, this.data!.edges);
    for (const { sprite, node } of this.labels) sprite.position.set(this.shown[node * 3], this.shown[node * 3 + 1] + 0.22, this.shown[node * 3 + 2]);
    this.highlight();
  }

  private writeLines(target: LineSegments, edges: [number, number][]) {
    const attr = target.geometry.getAttribute('position') as BufferAttribute;
    edges.forEach(([a, b], i) => {
      (attr.array as Float32Array).set(this.shown.subarray(a * 3, a * 3 + 3), i * 6);
      (attr.array as Float32Array).set(this.shown.subarray(b * 3, b * 3 + 3), i * 6 + 3);
    });
    attr.needsUpdate = true;
    target.geometry.setDrawRange(0, edges.length * 2);
  }

  private highlight() {
    if (!this.hot || !this.data) return;
    this.writeLines(this.hot, this.hovered < 0 ? [] : this.data.edges.filter(([a, b]) => a === this.hovered || b === this.hovered));
  }

  // ---------------------------------------------------------------- per frame

  setTheme(theme: ThemeName) {
    this.theme = theme;
    const night = theme === 'dark';
    if (this.lines) {
      const m = this.lines.material as LineBasicMaterial;
      m.color.set(night ? '#8fa3c7' : '#4b5563');
      m.opacity = night ? 0.28 : 0.32;
    }
    (this.hot?.material as LineBasicMaterial | undefined)?.color.set(night ? '#ffffff' : '#ff5f2e');
  }

  setHideNames(hide: boolean) {
    this.hideNames = hide;
    if (hide) this.tip.hidden = true;
  }

  /** Name the note under the pointer (screen pixels inside the container). */
  hover(pointer: Vector2 | null, camera: Camera) {
    let best = -1;
    if (pointer && this.available) {
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      const v = new Vector3();
      let near = 12;
      this.graph.updateWorldMatrix(true, false);
      for (let i = 0; i < this.shown.length / 3; i++) {
        v.fromArray(this.shown, i * 3).applyMatrix4(this.graph.matrixWorld).project(camera);
        if (v.z > 1) continue;
        const d = Math.hypot((v.x * 0.5 + 0.5) * w - pointer.x, (-v.y * 0.5 + 0.5) * h - pointer.y);
        if (d < near) {
          near = d;
          best = i;
        }
      }
    }
    if (best !== this.hovered) {
      this.hovered = best;
      this.highlight();
    }
    this.tip.hidden = best < 0 || this.hideNames;
    if (!this.tip.hidden) {
      this.tip.textContent = this.data!.nodes[best].name;
      this.tip.style.transform = `translate(${pointer!.x + 14}px, ${pointer!.y + 10}px)`;
    }
  }

  update(dt: number, reduced: boolean, camera: Camera) {
    if (!this.available) return;
    if (this.step < ITERATIONS) {
      // A few rounds a frame: the graph unfolds instead of freezing the window.
      const until = performance.now() + 8;
      do this.relax();
      while (this.step < ITERATIONS && performance.now() < until);
      this.place();
    }
    if (!reduced && this.hovered < 0) this.graph.rotation.y += dt * 0.07;
    this.ledClock += dt;
    if (!reduced && this.ledClock > 0.35) {
      this.ledClock = 0;
      this.blink();
    }
    // Permanent labels only up close, where they can be read.
    const near = camera.position.distanceToSquared(this.focus) < 22 * 22;
    for (const { sprite } of this.labels) sprite.visible = near && !this.hideNames;
    // The "floor is empty" card would sit on top of the graph.
    document.documentElement.classList.toggle("at-server", camera.position.distanceToSquared(this.focus) < 22 * 22);
  }

  dispose() {
    this.clearGraph();
    disposeKit(this.shell);
    this.tip.remove();
  }
}

/** The vault's top-level folder a note lives in. */
function top(folder: string) {
  return folder.split('/')[0] || '(vault root)';
}

/** Repeatable jitter, so the same vault settles into the same shape. */
function noise(i: number, salt: number) {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return (x - Math.floor(x) - 0.5) * 2.5;
}

function label(text: string) {
  const { canvas, ctx, texture } = makeCanvas(512, 72);
  ctx.font = `600 34px ${UI_FONT}`;
  const shown = fit(ctx, text, 470);
  const w = ctx.measureText(shown).width + 34;
  ctx.fillStyle = 'rgba(16,20,28,0.82)';
  roundRect(ctx, (canvas.width - w) / 2, 8, w, 56, 28);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(shown, canvas.width / 2, 37);
  texture.needsUpdate = true;
  const sprite = new Sprite(new SpriteMaterial({ map: texture, depthTest: false, transparent: true, fog: false }));
  sprite.scale.set(1.6, 0.23, 1);
  sprite.renderOrder = 5;
  return sprite;
}
