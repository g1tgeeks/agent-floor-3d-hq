import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeLayout, OFFICES_PER_FLOOR, SeatBook } from '../src/world/layout.ts';

function world(n) {
  const teams = {};
  const agents = {};
  for (let i = 0; i < n; i++) {
    teams[`t${i}`] = { id: `t${i}`, name: `T${i}`, hue: 0, order: i };
    agents[`a${i}`] = { id: `a${i}`, team: `t${i}`, role: 'Lead', joinedAt: i };
  }
  return { teams, agents };
}

test('a full floor spills upward and the server room stays on the ground', () => {
  const book = new SeatBook();
  const L = computeLayout(world(OFFICES_PER_FLOOR * 2 + 1), book);
  assert.equal(L.levels.length, 3);
  assert.deepEqual(L.levels.map((l) => l.rooms.size), [OFFICES_PER_FLOOR, OFFICES_PER_FLOOR, 1]);
  assert.equal(L.levels[0].amenities.filter((a) => a.kind === 'server').length, 1);
  assert.ok(L.levels.slice(1).every((l) => l.amenities.every((a) => a.kind === 'games' || a.kind === 'booths')));
  for (const level of L.levels) for (const r of level.rooms.values()) assert.ok(r.x + r.w / 2 <= L.x1 + 1e-6);
});

test('offices keep their floor when another leaves, and empty floors go away', () => {
  const book = new SeatBook();
  const state = world(OFFICES_PER_FLOOR + 2);
  computeLayout(state, book);
  delete state.teams.t0;
  delete state.agents.a0;
  const L = computeLayout(state, book);
  assert.equal(L.rooms.get(`t${OFFICES_PER_FLOOR}`).level, 1);
  delete state.teams[`t${OFFICES_PER_FLOOR}`];
  delete state.agents[`a${OFFICES_PER_FLOOR}`];
  delete state.teams[`t${OFFICES_PER_FLOOR + 1}`];
  delete state.agents[`a${OFFICES_PER_FLOOR + 1}`];
  assert.equal(computeLayout(state, book).levels.length, 1);
});
