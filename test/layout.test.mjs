import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeLayout, SeatBook } from '../src/world/layout.ts';

function world(n, helpers = 0) {
  const teams = {};
  const agents = {};
  for (let i = 0; i < n; i++) {
    teams[`t${i}`] = { id: `t${i}`, name: `T${i}`, hue: 0, order: i };
    agents[`a${i}`] = { id: `a${i}`, team: `t${i}`, role: 'Lead', joinedAt: i };
  }
  for (let i = 0; i < helpers; i++) agents[`h${i}`] = { id: `h${i}`, team: 't0', role: 'Helper', joinedAt: 100 + i };
  return { teams, agents };
}

function check(L) {
  assert.ok(Math.abs(L.x1 - L.x0 - (L.z1 - L.z0)) < 0.01, 'square');
  const boxes = [...[...L.rooms.values()].map((r) => ({ x: r.x, z: r.z, w: r.w, d: r.d })), ...L.amenities.map((a) => a.rect)];
  for (const [i, a] of boxes.entries()) {
    assert.ok(a.x - a.w / 2 >= L.x0 && a.x + a.w / 2 <= L.x1 + 0.01 && a.z - a.d / 2 >= L.z0 - 0.01 && a.z + a.d / 2 <= L.z1 + 0.01);
    for (const b of boxes.slice(i + 1)) {
      assert.ok(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 0.01 || Math.abs(a.z - b.z) >= (a.d + b.d) / 2 - 0.01, 'no overlap');
    }
  }
  for (const kind of ['meeting', 'kitchen', 'server', 'lounge']) assert.equal(L.amenities.filter((a) => a.kind === kind).length, 1);
}

test('the floor is a square and the grid grows 2x2, 4x4, 8x8', () => {
  for (const [n, grid] of [[0, 2], [1, 2], [3, 2], [4, 2], [5, 4], [14, 4], [16, 4], [17, 8], [40, 8]]) {
    const L = computeLayout(world(n), new SeatBook());
    assert.equal(L.grid, grid, `${n} projects`);
    assert.equal(L.rooms.size, n);
    check(L);
  }
});

test('a crowded office takes more than one cell and the floor stays square', () => {
  const L = computeLayout(world(3, 11), new SeatBook());
  assert.ok(L.rooms.get('t0').w > L.rooms.get('t1').w);
  check(L);
});

test('offices stay put when another project joins', () => {
  const book = new SeatBook();
  const before = computeLayout(world(2), book).rooms;
  const after = computeLayout(world(3), book).rooms;
  for (const [id, r] of before) assert.deepEqual([after.get(id).x, after.get(id).z], [r.x, r.z]);
});
