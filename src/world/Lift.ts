// A glass lift in the lobby. Upper-floor agents step out of it and leave by it.
import { Group, Mesh } from 'three';
import { disposeKit, Kit } from './kit';
import { LEVEL_H, LIFT } from './layout';
import { clay, G } from './materials';
import { damp } from './motion';
import { glassMat } from './props';

export class Lift {
  readonly root = new Group();
  private shaft: Group | null = null;
  private car: Mesh;
  private floor = 0;
  private hold = 0;
  private height = 0;

  constructor() {
    this.root.position.set(LIFT.x, 0, LIFT.z);
    this.root.visible = false;
    this.car = new Mesh(G.box(1.5, 0.12, 1.5), clay('#ff5f2e', { emissive: '#ff5f2e', emissiveIntensity: 0.45 }));
    this.root.add(this.car);
  }

  /** `top` is the highest floor to draw up to (floors above the viewed one stay hidden). */
  show(levels: number, top: number) {
    this.root.visible = levels > 1;
    const height = (top + 1) * LEVEL_H - 0.3;
    if (height === this.height) return;
    this.height = height;
    if (this.shaft) disposeKit(this.shaft);
    const k = new Kit();
    const frame = clay('#2f343c');
    for (const x of [-0.82, 0.82]) for (const z of [-0.82, 0.82]) k.add(G.box(0.1, height, 0.1), frame, x, height / 2, z);
    // Glass on three sides; the side facing the corridor is the doorway.
    k.add(G.box(1.64, height, 0.03), glassMat, 0, height / 2, 0.82, { cast: false });
    for (const x of [-0.82, 0.82]) k.add(G.box(0.03, height, 1.64), glassMat, x, height / 2, 0, { cast: false });
    for (let y = LEVEL_H; y <= height + 0.4; y += LEVEL_H) k.add(G.box(1.74, 0.14, 1.74), frame, 0, Math.min(y, height), 0);
    this.shaft = k.build();
    this.root.add(this.shaft);
  }

  /** Send the car to a floor for someone, then let it drift back down. */
  call(level: number) {
    this.floor = level;
    this.hold = 4;
  }

  update(dt: number) {
    this.hold -= dt;
    const goal = (this.hold > 0 ? this.floor : 0) * LEVEL_H + 0.08;
    this.car.position.y = damp(this.car.position.y, goal, 3, dt);
  }
}
