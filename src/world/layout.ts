import type { Agent, Team, WorldState } from '../../shared/protocol';

// One square floor. Units are roughly metres.
//
//   z-   ┌───────┬─────────┬─────────┐  shared rooms (tall windows)
//        │       │ meeting │ kitchen │
//        │       ├─────────┴─────────┤
//        │       │      corridor     │
//        │       ├─────────┬─────────┤
//   door ▸ lobby │ office  │ office  │
//        │       ├─────────┼─────────┤
//        │       │ office  │ office  │
//        │       ├─────────┴─────────┤
//        │       │      corridor     │
//        │       ├─────────┬─────────┤
//        │       │ server  │ lounge  │  (cut-away wall)
//   z+   └───────┴─────────┴─────────┘
//        x-                          x+
//
// Offices sit in a grid of 2x2, then 4x4, then 8x8. Rows face each other across a
// corridor. Offices are laid out in their own frame: the door side (+Z) faces the
// corridor. Rows north of a corridor have yaw 0, rows south of it yaw PI.

export const DESK_PITCH = 1.95;
export const SEAT_Z = 1.22;
export const OFFICE_D = 8.2;
export const CORRIDOR = 3.4;
export const WALL_H = 3.0;
const LEAD_SPACE = 2.7;
const LEFT_ROOM = 2.2; // bookshelf, reading nook, coat rack
const RIGHT_ROOM = 3.0; // walking lane, water cooler, plants
const LOBBY_W = 10;
export const SERVER_W = 12;
/** No grid cell is narrower than this: an office with a lead and the server room fit. */
export const MIN_CELL = 12;
export const LOBBY_WIDTH = LOBBY_W;
export const BUILDING_X0 = -24;
/** Distance from the west wall to the lobby's walkway, clear of its furniture. */
export const AISLE = 8.7;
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
  /** World-space centre and rotation of the office. */
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  side: 'north' | 'south';
  /** World z of the corridor this office opens onto. */
  corridorZ: number;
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
  /** Which grid cell it fills; unique on the floor. */
  cell: string;
}

export interface BuildingLayout {
  /** Outer footprint, world space, centred on the origin. */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  lobby: Rect;
  /** World z of each corridor's centre line, north to south. */
  corridors: number[];
  corridorW: number;
  /** World x of the lobby's north-south walkway. */
  aisle: number;
  /** World z of each wall between two back-to-back rows. */
  backWalls: number[];
  /** Offices per side of the grid: 2, 4, 8... */
  grid: number;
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
  /** Each team's place in the office grid; kept so offices do not jump around. */
  readonly cells = new Map<string, { col: number; row: number; span: number }>();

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
        this.cells.delete(teamId);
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

type Draft = Omit<RoomLayout, 'x' | 'z' | 'yaw' | 'entry' | 'w' | 'side' | 'corridorZ'> & { w: number };

/**
 * Give every team a run of `span` cells in one row of a k by k grid, where k is the
 * smallest power of two that holds them all. Teams keep their cells while they fit.
 */
function placeInGrid(book: SeatBook, wanted: { id: string; span: number }[]) {
  for (let k = 2; ; k *= 2) {
    if (wanted.some((t) => t.span > k)) continue;
    const used = new Set<string>();
    const placed = new Map<string, { col: number; row: number; span: number }>();
    const free = (col: number, row: number, span: number) =>
      col + span <= k && row < k && Array.from({ length: span }, (_, i) => `${col + i},${row}`).every((c) => !used.has(c));
    const take = (id: string, col: number, row: number, span: number) => {
      for (let i = 0; i < span; i++) used.add(`${col + i},${row}`);
      placed.set(id, { col, row, span });
    };
    for (const t of wanted) {
      const at = book.cells.get(t.id);
      if (at && free(at.col, at.row, t.span)) take(t.id, at.col, at.row, t.span);
    }
    // Newcomers fill the corner square first, then work outwards: 2x2, 4x4, 8x8.
    const order: [number, number][] = [];
    for (let row = 0; row < k; row++) for (let col = 0; col < k; col++) order.push([col, row]);
    const ring = ([c, r]: [number, number]) => Math.ceil(Math.log2(Math.max(c, r, 1) + 1));
    order.sort((a, b) => ring(a) - ring(b) || a[1] - b[1] || a[0] - b[0]);
    let fits = true;
    for (const t of wanted) {
      if (placed.has(t.id)) continue;
      const at = order.find(([col, row]) => free(col, row, t.span));
      if (!at) {
        fits = false;
        break;
      }
      take(t.id, at[0], at[1], t.span);
    }
    if (!fits) continue;
    book.cells.clear();
    for (const [id, at] of placed) book.cells.set(id, at);
    return k;
  }
}

export function computeLayout(state: WorldState, book: SeatBook): BuildingLayout {
  book.assign(state);
  const teams = Object.values(state.teams).sort((a, b) => a.order - b.order);

  // --- size every office
  const drafts: Draft[] = [];
  for (const team of teams) {
    const slots = book.slotsFor(team.id);
    const leadId = book.lead(team.id);
    const maxSlot = slots.size ? Math.max(...slots.values()) + 1 : 0;
    // Offices grow four seats at a time, so the building is reshaped rarely.
    const podSlots = Math.max(4, Math.ceil(maxSlot / 4) * 4);
    const { w } = officeWidth(podSlots, Boolean(leadId));
    drafts.push({ team, w, d: OFFICE_D, hasLead: Boolean(leadId), podLeft: 0, podRight: 0, doorX: 0, seats: new Map() });
  }

  // --- the grid: square offices block, shared rooms around it, lobby down the west side
  const k = placeInGrid(book, drafts.map((r) => ({ id: r.team.id, span: Math.max(1, Math.ceil(r.w / MIN_CELL)) })));
  // A 2x2 floor has a row of shared rooms above and below; bigger floors need only one.
  const rows = k === 2 ? 4 : k + 1;
  const pairs = Math.ceil(rows / 2);
  const rowsDepth = rows * OFFICE_D;
  // Stretch the cells or the corridors, whichever makes the floor square.
  const narrowest = LOBBY_W + k * MIN_CELL;
  const cell = Math.max(MIN_CELL, (rowsDepth + pairs * CORRIDOR - LOBBY_W) / k);
  const corridorW = Math.max(CORRIDOR, (narrowest - rowsDepth) / pairs);
  const length = LOBBY_W + k * cell;
  const depth = rowsDepth + pairs * corridorW;
  // The west end is fixed so the building grows east without moving what exists.
  const x0 = BUILDING_X0;
  const z0 = -depth / 2;

  const pairDepth = OFFICE_D * 2 + corridorW;
  const rowAt = (row: number) => {
    const top = z0 + Math.floor(row / 2) * pairDepth;
    const side: 'north' | 'south' = row % 2 ? 'south' : 'north';
    const z = top + (side === 'north' ? OFFICE_D / 2 : OFFICE_D * 1.5 + corridorW);
    return { side, z, corridorZ: top + OFFICE_D + corridorW / 2 };
  };
  const corridors = Array.from({ length: pairs }, (_, p) => z0 + p * pairDepth + OFFICE_D + corridorW / 2);
  const backWalls = Array.from({ length: pairs - 1 }, (_, p) => z0 + (p + 1) * pairDepth);

  const entrance: [number, number] = [x0 - 2.2, 0];
  /** Where the lobby's north-south walkway runs. */
  const aisle = x0 + AISLE;

  const rooms = new Map<string, RoomLayout>();
  const amenities: Amenity[] = [];
  const taken = new Set<string>();

  // Offices: grid row 0 is the second row of the building.
  for (const draft of drafts) {
    const at = book.cells.get(draft.team.id)!;
    const row = at.row + 1;
    for (let i = 0; i < at.span; i++) taken.add(`${at.col + i},${row}`);
    const w = at.span * cell;
    const slots = book.slotsFor(draft.team.id);
    const leadId = book.lead(draft.team.id);
    const d = OFFICE_D;
    const { side, z, corridorZ } = rowAt(row);
    const maxSlot = slots.size ? Math.max(...slots.values()) + 1 : 0;
    const cols = Math.max(1, Math.ceil(Math.max(4, Math.ceil(maxSlot / 4) * 4) / 2));
    const extra = w - (LEFT_ROOM + (leadId ? LEAD_SPACE : 0) + cols * DESK_PITCH + RIGHT_ROOM);

    const podWidth = cols * DESK_PITCH;
    const podLeft = -w / 2 + LEFT_ROOM + extra / 2 + (leadId ? LEAD_SPACE : 0);
    const podRight = podLeft + podWidth;
    const front = d / 2 - 0.9;
    const lane = podRight + 0.85;
    const doorX = Math.min(w / 2 - 0.9, lane);
    const seats = draft.seats;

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

    const cx = x0 + LOBBY_W + at.col * cell + w / 2;
    const yaw = side === 'north' ? 0 : Math.PI;
    const pos = { x: cx, z, yaw };
    const doorWorldX = cx + (side === 'north' ? doorX : -doorX);
    // From the street, through the lobby, along the walkway to the right corridor.
    const entry = [entrance, [x0 + 1.5, 0], [aisle, 0], [aisle, corridorZ], [doorWorldX, corridorZ]].map((p) =>
      toLocal(pos, p as [number, number]),
    );
    entry.push([doorX, d / 2 + 0.3]);
    rooms.set(draft.team.id, { ...draft, w, podLeft, podRight, doorX, x: cx, z, yaw, side, corridorZ, entry });
  }

  // Shared rooms, then something to do in every cell nobody is using.
  const add = (kind: AmenityKind, col: number, row: number) => {
    taken.add(`${col},${row}`);
    const { side, z } = rowAt(row);
    amenities.push({ kind, side, cell: `${col},${row}`, rect: { x: x0 + LOBBY_W + (col + 0.5) * cell, z, w: cell, d: OFFICE_D } });
  };
  add('meeting', 0, 0);
  add('kitchen', 1, 0);
  // The vault's server room.
  if (k === 2) {
    add('server', 0, rows - 1);
    add('lounge', 1, rows - 1);
  } else {
    add('server', 2, 0);
    add('lounge', 3, 0);
  }
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < k; col++) if (!taken.has(`${col},${row}`)) add((col + row) % 2 ? 'games' : 'booths', col, row);
  }

  const key = [
    k,
    length.toFixed(2),
    depth.toFixed(2),
    ...[...rooms.values()].map((r) => `${r.team.id}:${r.x.toFixed(2)}:${r.z.toFixed(2)}:${r.w.toFixed(2)}:${r.doorX.toFixed(2)}`),
  ].join('|');

  return {
    x0,
    x1: x0 + length,
    z0,
    z1: z0 + depth,
    lobby: { x: x0 + LOBBY_W / 2, z: 0, w: LOBBY_W, d: depth },
    corridors,
    corridorW,
    aisle,
    backWalls,
    grid: k,
    amenities,
    rooms,
    entrance,
    key,
  };
}
