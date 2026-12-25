// Coffee breaks: who leaves their desk, where they stand in the kitchen and the
// way there. Pure maths, so it can be tested without a browser.

import type { BuildingLayout, RoomLayout, Seat } from './layout';

/** A waypoint in world x and z. */
export type Step = [number, number];

/** A moment's grace, so a quick approval does not send someone on a pointless walk. */
export const BREAK_DELAY = 2;

/** Should this agent be at the coffee counter rather than at its desk? */
export function wantsBreak(status: string, activity: string | undefined, hasWorked: boolean) {
  if (status === 'waiting' || status === 'done') return true;
  return status === 'idle' && (hasWorked || activity === 'Waiting for you');
}

// Kitchen-local standing spots [x, z, yaw], clear of the island and the tables.
const SPOTS: [number, number, number][] = [
  [-1.1, 0.8, 0], // at the island
  [0.0, 0.8, 0],
  [1.1, 0.8, 0],
  [-0.9, -2.2, 0], // at the coffee counter
  [0.3, -2.2, 0],
  [1.4, -2.2, 0],
  [-0.6, 1.8, Math.PI], // chatting by the corridor
  [0.6, 1.8, Math.PI],
  [0.0, 3.0, Math.PI],
];
export const SPOT_COUNT = SPOTS.length;

/** Rotate an office-local point into world space. */
function toWorld(room: RoomLayout, x: number, z: number): [number, number] {
  const c = Math.cos(room.yaw);
  const s = Math.sin(room.yaw);
  return [x * c + z * s + room.x, -x * s + z * c + room.z];
}

/** The walk from a desk to kitchen spot `slot`, or null if there is no kitchen. */
export function breakRoute(plan: BuildingLayout, room: RoomLayout, seat: Seat, slot: number) {
  const kitchen = plan.amenities.find((a) => a.kind === 'kitchen');
  if (!kitchen) return null;
  const { x: kx, z: kz } = kitchen.rect;
  const [sx, sz, yaw] = SPOTS[slot % SPOTS.length];
  // Past the ninth drinker, stand a little to one side rather than inside someone.
  const nudge = Math.floor(slot / SPOTS.length) * 0.3;

  const out: Step[] = [...seat.path].reverse();
  out.push([room.doorX, room.d / 2 + 0.3]);
  const steps: Step[] = out.map(([x, z]) => toWorld(room, x, z));
  const doorX = steps[steps.length - 1][0];
  const home = room.corridorZ;
  const there = plan.corridors[0];
  steps.push([doorX, home]);
  // A different corridor is reached through the lobby.
  if (Math.abs(home - there) > 0.01) steps.push([plan.aisle, home], [plan.aisle, there]);
  steps.push([kx, there], [kx, kz + 1.4]);
  // The counter is behind the island: go round its right-hand end.
  if (sz < -1) steps.push([kx + 1.45, kz + 1.4], [kx + 1.45, kz + sz]);
  steps.push([kx + sx + nudge, kz + sz]);
  return { steps, yaw };
}

/** The way home from partway along `route`, `left` being the steps not yet walked. */
export function wayBack(route: Step[], left: number): Step[] {
  return route.slice(0, Math.max(1, route.length - left)).reverse();
}

/** From partway through a break straight out of the front door. */
export function wayOut(plan: BuildingLayout, back: Step[]): Step[] {
  const at = back.findIndex((p) => plan.corridors.some((z) => Math.abs(p[1] - z) < 0.01));
  const steps = at < 0 ? [...back] : back.slice(0, at + 1);
  const z = steps[steps.length - 1][1];
  steps.push([plan.aisle, z], [plan.aisle, 0], [plan.x0 + 1.5, 0], [...plan.entrance]);
  return steps;
}
