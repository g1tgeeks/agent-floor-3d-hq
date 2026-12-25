import type { Agent, Team, WorldState } from '../../shared/protocol';

// One building. Units are roughly metres.
//
//   z-   ┌───────┬────────┬────────┬─────────┬─────────┐  north wing (tall windows)
//        │       │ office │ office │ meeting │ kitchen │
//        │ lobby ├────────┴────────┴─────────┴─────────┤
//   door ▸       │              corridor               │
//        │       ├────────┬────────┬───────────────────┤
//        │       │ office │ office │      lounge       │  south wing (cut-away wall)
//   z+   └───────┴────────┴────────┴───────────────────┘
//        x-                                          x+
//
// Offices are laid out in their own frame: the door side (+Z) faces the corridor.
// North offices have yaw 0, south offices are turned around (yaw PI).

export const DESK_PITCH = 1.95;
export const SEAT_Z = 1.22;
export const OFFICE_D = 8.2;
export const CORRIDOR = 3.4;
export const WALL_H = 3.0;
const LEAD_SPACE = 2.7;
const LEFT_ROOM = 2.2; // bookshelf, reading nook, coat rack
const RIGHT_ROOM = 3.0; // walking lane, water cooler, plants
const LOBBY_W = 10;
const KITCHEN_W = 7.5;
const MEETING_W = 6.5;
const LOUNGE_W = 9;
export const SERVER_W = 12;
/** Project offices on a floor before the next one opens: three a side. */
export const OFFICES_PER_FLOOR = 6;
export const LOBBY_WIDTH = LOBBY_W;
export const BUILDING_X0 = -24;
/** Floor-to-floor height. */
export const LEVEL_H = WALL_H + 0.4;
/** The lift, in the lobby, clear of the reception and the waiting area. */
export const LIFT = { x: BUILDING_X0 + 8.7, z: 3 };
/** Static sections of the shell are built in fixed-width segments and cached. */
export const SEGMENT = 13.2;

export interface Seat {
  /** Room-local seat position (where the chair is). */
  x: number;
  z: number;
  /** Direction the seated agent faces, radians around Y. 0 = facing -Z. */
  yaw: number;
  /** Room-local path from the office door to the seat. Last point is the seat. */
  path: [number, number][];
  isLead: boolean;
}

export interface RoomLayout {
  team: Team;
  /** 0 is the ground floor. */
  level: number;
  /** World-space centre and rotation of the office. */
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  side: 'north' | 'south';
  /** Local x of the door in the corridor wall. */
  doorX: number;
  podLeft: number;
  podRight: number;
  hasLead: boolean;
  seats: Map<string, Seat>;
  /** Local path from the building entrance to just inside this office's door. */
  entry: [number, number][];
}

export interface Rect {
  x: number;
  z: number;
  w: number;
  d: number;
}

export type AmenityKind = 'kitchen' | 'meeting' | 'lounge' | 'games' | 'booths' | 'server';

export interface Amenity {
  kind: AmenityKind;
  rect: Rect;
  side: 'north' | 'south';
}

export interface Level {
  rooms: Map<string, RoomLayout>;
  amenities: Amenity[];
}

export interface BuildingLayout {
  levels: Level[];
  /** Outer footprint, world space, centred on the origin. */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  lobby: Rect;
  corridor: Rect;
  amenities: Amenity[];
  rooms: Map<string, RoomLayout>;
  /** Where people come in (world space, just outside the door). */
  entrance: [number, number];
  /** Changes whenever the building shell has to be rebuilt. */
  key: string;
}

/** Remembers seats, leads and which wing each team sits in, so nothing jumps around. */
export class SeatBook {
  private slots = new Map<string, Map<string, number>>();
  private leads = new Map<string, string>();
  readonly wings = new Map<string, 'north' | 'south'>();
  readonly levels = new Map<string, number>();

  assign(state: WorldState) {
    const byTeam = new Map<string, Agent[]>();
    for (const a of Object.values(state.agents)) {
      if (!byTeam.has(a.team)) byTeam.set(a.team, []);
      byTeam.get(a.team)!.push(a);
    }
    for (const [teamId, map] of this.slots) {
      const present = new Set((byTeam.get(teamId) || []).map((a) => a.id));
      for (const id of map.keys()) if (!present.has(id)) map.delete(id);
      if (!byTeam.has(teamId)) {
        this.slots.delete(teamId);
        this.wings.delete(teamId);
        this.levels.delete(teamId);
      }
      const lead = this.leads.get(teamId);
      if (lead && !present.has(lead)) this.leads.delete(teamId);
    }
    for (const [teamId, agents] of byTeam) {
      agents.sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));
      if (!this.leads.has(teamId)) {
        const lead =
          agents.find((a) => a.role.toLowerCase() === 'lead') ||
          agents.find((a) => !a.parent && agents.some((b) => b.parent === a.id));
        if (lead) this.leads.set(teamId, lead.id);
      }
      let map = this.slots.get(teamId);
      if (!map) this.slots.set(teamId, (map = new Map()));
      const leadId = this.leads.get(teamId);
      for (const a of agents) {
        if (a.id === leadId || map.has(a.id)) continue;
        const used = new Set(map.values());
        let slot = 0;
        while (used.has(slot)) slot++;
        map.set(a.id, slot);
      }
    }
  }

  lead(teamId: string) {
    return this.leads.get(teamId);
  }

  slotsFor(teamId: string) {
    return this.slots.get(teamId) || new Map<string, number>();
  }
}

function officeWidth(podSlots: number, hasLead: boolean) {
  const cols = Math.max(1, Math.ceil(podSlots / 2));
  const need = LEFT_ROOM + (hasLead ? LEAD_SPACE : 0) + cols * DESK_PITCH + RIGHT_ROOM;
  const w = Math.max(9, need);
  return { w, cols, extra: w - need };
}

/** Rotate a world-space point into an office's local frame. */
export function toLocal(room: { x: number; z: number; yaw: number }, p: [number, number]): [number, number] {
  const dx = p[0] - room.x;
  const dz = p[1] - room.z;
  const c = Math.cos(room.yaw);
  const s = Math.sin(room.yaw);
  // Inverse of three.js's rotation around Y by yaw.
  return [dx * c - dz * s, dx * s + dz * c];
}

type Draft = Omit<RoomLayout, 'x' | 'z' | 'yaw' | 'entry'>;

export function computeLayout(state: WorldState, book: SeatBook): BuildingLayout {
  book.assign(state);
  const teams = Object.values(state.teams).sort((a, b) => a.order - b.order);

  // --- size every office, then give it a floor and a wing
  type Wing = Record<'north' | 'south', Draft[]>;
  const floors: { wing: Wing; len: { north: number; south: number } }[] = [];
  const floor = (n: number) => {
    while (floors.length <= n) floors.push({ wing: { north: [], south: [] }, len: { north: 0, south: 0 } });
    return floors[n];
  };
  floor(0);
  // Teams that already have a floor keep it; newcomers take the lowest free office.
  const used: number[] = [];
  for (const team of teams) {
    const level = book.levels.get(team.id);
    if (level !== undefined) used[level] = (used[level] ?? 0) + 1;
  }
  for (const team of teams) {
    if (book.levels.has(team.id)) continue;
    let level = 0;
    while ((used[level] ?? 0) >= OFFICES_PER_FLOOR) level++;
    used[level] = (used[level] ?? 0) + 1;
    book.levels.set(team.id, level);
  }
  for (const team of teams) {
    const slots = book.slotsFor(team.id);
    const leadId = book.lead(team.id);
    const maxSlot = slots.size ? Math.max(...slots.values()) + 1 : 0;
    // Offices grow four seats at a time, so the building is reshaped rarely.
    const podSlots = Math.max(4, Math.ceil(maxSlot / 4) * 4);
    const { w, cols, extra } = officeWidth(podSlots, Boolean(leadId));
    const d = OFFICE_D;
    const level = book.levels.get(team.id)!;
    const here = floor(level);
    let side = book.wings.get(team.id);
    if (!side) {
      side = here.len.north <= here.len.south ? 'north' : 'south';
      book.wings.set(team.id, side);
    }
    here.len[side] += w;

    const podWidth = cols * DESK_PITCH;
    const podLeft = -w / 2 + LEFT_ROOM + extra / 2 + (leadId ? LEAD_SPACE : 0);
    const podRight = podLeft + podWidth;
    const front = d / 2 - 0.9;
    const lane = podRight + 0.85;
    const doorX = Math.min(w / 2 - 0.9, lane);
    const seats = new Map<string, Seat>();

    if (leadId) {
      const lx = podLeft - 1.25;
      seats.set(leadId, {
        x: lx,
        z: 0,
        yaw: -Math.PI / 2,
        isLead: true,
        path: [
          [doorX, front],
          [lx - 0.8, front],
          [lx - 0.8, 0],
          [lx, 0],
        ],
      });
    }
    for (const [agentId, slot] of slots) {
      const col = Math.floor(slot / 2);
      const back = slot % 2 === 0;
      const x = podLeft + DESK_PITCH * (col + 0.5);
      if (back) {
        // Back row faces the corridor; reach it round the end of the pod.
        const behind = -SEAT_Z - 0.75;
        seats.set(agentId, {
          x,
          z: -SEAT_Z,
          yaw: Math.PI,
          isLead: false,
          path: [
            [lane, front],
            [lane, behind],
            [x, behind],
            [x, -SEAT_Z],
          ],
        });
      } else {
        seats.set(agentId, {
          x,
          z: SEAT_Z,
          yaw: 0,
          isLead: false,
          path: [
            [doorX, front],
            [x, front],
            [x, SEAT_Z],
          ],
        });
      }
    }
    here.wing[side].push({ team, level, w, d, side, doorX, podLeft, podRight, hasLead: Boolean(leadId), seats });
  }
  // A floor emptied at the top goes away.
  while (floors.length > 1 && !floors[floors.length - 1].wing.north.length && !floors[floors.length - 1].wing.south.length) floors.pop();

  // --- shared rooms close each wing: the ground floor has them all, upper floors only fill gaps
  type Shared = { kind: AmenityKind; w: number; side: 'north' | 'south' };
  const shared: Shared[][] = floors.map((_, n) =>
    n
      ? []
      : [
          { kind: 'meeting', w: MEETING_W, side: 'north' },
          { kind: 'kitchen', w: KITCHEN_W, side: 'north' },
          // The vault's server room sits right after the south offices.
          { kind: 'server', w: SERVER_W, side: 'south' },
          { kind: 'lounge', w: LOUNGE_W, side: 'south' },
        ],
  );
  const taken = (n: number, side: 'north' | 'south') =>
    floors[n].len[side] + shared[n].filter((a) => a.side === side).reduce((sum, a) => sum + a.w, 0);
  const wingLength = Math.max(...floors.flatMap((_, n) => [taken(n, 'north'), taken(n, 'south')]));
  const pad = (gap: number): AmenityKind => (gap > 5.5 ? 'games' : 'booths');
  floors.forEach((_, n) => {
    for (const side of ['north', 'south'] as const) {
      const gap = wingLength - taken(n, side);
      if (gap <= 0.01) continue;
      const filler: Shared = { kind: pad(gap), w: gap, side };
      // On the ground floor the filler goes before the lounge and the meeting room.
      const at = n === 0 ? shared[n].findIndex((a) => a.kind === (side === 'north' ? 'meeting' : 'lounge')) : shared[n].length;
      shared[n].splice(at, 0, filler);
    }
  });

  const length = LOBBY_W + wingLength;
  const depth = CORRIDOR + OFFICE_D * 2;
  // The west end is fixed so the building grows east without moving what exists.
  const x0 = BUILDING_X0;
  const z0 = -depth / 2;
  const wingZ = { north: -(CORRIDOR / 2 + OFFICE_D / 2), south: CORRIDOR / 2 + OFFICE_D / 2 };
  const entrance: [number, number] = [x0 - 2.2, 0];
  const corridorStart: [number, number] = [x0 + LOBBY_W - 0.5, 0];

  const rooms = new Map<string, RoomLayout>();
  const levels: Level[] = floors.map(({ wing }, n) => {
    const level: Level = { rooms: new Map(), amenities: [] };
    for (const side of ['north', 'south'] as const) {
      let x = x0 + LOBBY_W;
      for (const dft of wing[side]) {
        const cx = x + dft.w / 2;
        const yaw = side === 'north' ? 0 : Math.PI;
        const pos = { x: cx, z: wingZ[side], yaw };
        const doorWorldX = cx + (side === 'north' ? dft.doorX : -dft.doorX);
        // Ground: from the street, through the lobby. Upstairs: out of the lift.
        const from: [number, number][] = n
          ? [[LIFT.x, LIFT.z], [LIFT.x, 0]]
          : [entrance, [x0 + 1.5, 0], corridorStart];
        const entry = [...from, [doorWorldX, 0] as [number, number]].map((p) => toLocal(pos, p));
        entry.push([dft.doorX, dft.d / 2 + 0.3]);
        const room = { ...dft, x: cx, z: wingZ[side], yaw, entry };
        rooms.set(dft.team.id, room);
        level.rooms.set(dft.team.id, room);
        x += dft.w;
      }
      for (const a of shared[n].filter((a) => a.side === side)) {
        level.amenities.push({ kind: a.kind, side, rect: { x: x + a.w / 2, z: wingZ[side], w: a.w, d: OFFICE_D } });
        x += a.w;
      }
    }
    return level;
  });

  const key = [
    length.toFixed(2),
    levels.length,
    ...[...rooms.values()].map((r) => `${r.team.id}:${r.level}:${r.side}:${r.x.toFixed(2)}:${r.w.toFixed(2)}:${r.doorX.toFixed(2)}`),
  ].join('|');

  return {
    x0,
    x1: x0 + length,
    z0,
    z1: z0 + depth,
    lobby: { x: x0 + LOBBY_W / 2, z: 0, w: LOBBY_W, d: depth },
    corridor: { x: x0 + LOBBY_W + wingLength / 2, z: 0, w: wingLength, d: CORRIDOR },
    amenities: levels[0].amenities,
    levels,
    rooms,
    entrance,
    key,
  };
}
