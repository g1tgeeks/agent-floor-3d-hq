import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeLayout, SeatBook } from '../src/world/layout.ts';
import { breakRoute, SPOT_COUNT, wantsBreak, wayBack, wayOut } from '../src/world/breaks.ts';

function world(n) {
  const teams = {};
  const agents = {};
  for (let i = 0; i < n; i++) {
    teams[`t${i}`] = { id: `t${i}`, name: `T${i}`, hue: 0, order: i };
    agents[`a${i}`] = { id: `a${i}`, team: `t${i}`, role: 'Lead', joinedAt: i };
  }
  return { teams, agents };
}

test('finished and waiting agents take a break, fresh and busy ones stay', () => {
  assert.ok(wantsBreak('waiting', 'Claude needs your permission', false));
  assert.ok(wantsBreak('idle', 'Waiting for you', false));
  assert.ok(wantsBreak('done', '', false));
  assert.ok(wantsBreak('idle', '', true));
  assert.ok(!wantsBreak('idle', 'Ready', false));
  for (const busy of ['working', 'thinking', 'error', 'offline']) assert.ok(!wantsBreak(busy, '', true));
});

test('every office can walk to every spot in the kitchen', () => {
  const L = computeLayout(world(14), new SeatBook());
  const kitchen = L.amenities.find((a) => a.kind === 'kitchen').rect;
  for (const room of L.rooms.values()) {
    const seat = [...room.seats.values()][0];
    for (let i = 0; i < SPOT_COUNT; i++) {
      const [x, z] = breakRoute(L, room, seat, i).steps.at(-1);
      assert.ok(Math.abs(x - kitchen.x) < kitchen.w / 2 && Math.abs(z - kitchen.z) < kitchen.d / 2);
    }
  }
});

test('turning round retraces the walk, and leaving goes out of the front door', () => {
  const L = computeLayout(world(1), new SeatBook());
  const room = [...L.rooms.values()][0];
  const { steps } = breakRoute(L, room, [...room.seats.values()][0], 0);
  assert.deepEqual(wayBack(steps, 0), [...steps].reverse());
  assert.deepEqual(wayBack(steps, steps.length - 3), steps.slice(0, 3).reverse());
  assert.deepEqual(wayOut(L, wayBack(steps, 0)).at(-1), L.entrance);
});
