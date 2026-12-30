import assert from 'node:assert/strict';
import test from 'node:test';
import { isGameplayAction } from '../src/traversal-input.ts';
import { convexFootprint, createTraversal, rectangle } from '../src/traversal.ts';
import type { PlayerState, Solid } from '../src/traversal.ts';

const idle = { x: 0, z: 0 };
const east = { x: 1, z: 0 };
const bounds = { minX: -4, maxX: 4, minZ: -4, maxZ: 4 };
const dt = 1 / 60;
const low: Solid = {
  id: 'block', footprint: rectangle({ minX: 0, maxX: 1, minZ: -1, maxZ: 1 }),
  bottom: -0.2, top: 1.4, climbable: true,
};

const world = (solids: Solid[] = []) => createTraversal({ bounds, ground: () => 0, solids: () => solids }, 0.3, 1.7);

test('open-ground action creates a ballistic jump, fall and landing with a stable camera reference', () => {
  for (const fps of [30, 60, 120]) {
    const engine = world();
    let p = engine.start(idle);
    let maxHeight = 0;
    const phases = new Set<string>();
    for (let i = 0; i < fps; i++) {
      p = engine.step(p, { x: 2 / fps, z: 0 }, east, i === 0, 1 / fps);
      maxHeight = Math.max(maxHeight, p.traversal.height);
      phases.add(p.traversal.phase);
      assert.equal(p.traversal.groundHeight, 0);
      assert.equal(p.traversal.supportHeight, 0);
    }
    assert.deepEqual([...phases], ['jump', 'fall', 'grounded']);
    assert.ok(maxHeight > 0.47 && maxHeight < 0.49);
    assert.ok(Math.abs(p.x - 2) < 1e-8);
  }
});

test('a nearby faced block stops walking, climbs, supports top walk, and permits a harmless drop', () => {
  const engine = world([low]);
  let p = engine.start({ x: -0.6, z: 0 }, east);
  p = engine.step(p, { x: 0.4, z: 0 }, east, false, dt);
  assert.ok(Math.abs(p.x + 0.3) < 1e-8);
  p = engine.step(p, idle, idle, true, dt);
  assert.equal(p.traversal.phase, 'climb');
  assert.deepEqual(p.traversal.ledge, { id: 'block', contact: { x: 0, z: 0 }, top: low.top });
  for (let i = 0; i < 40; i++) p = engine.step(p, idle, idle, false, dt);
  assert.equal(p.traversal.phase, 'grounded');
  assert.equal(p.traversal.height, low.top);
  assert.equal(p.traversal.supportHeight, low.top);
  const phases = new Set<string>();
  for (let i = 0; i < 60; i++) {
    p = engine.step(p, { x: 0.04, z: 0 }, east, false, dt);
    phases.add(p.traversal.phase);
  }
  assert.deepEqual([...phases], ['grounded', 'fall']);
  assert.ok(p.x > 2);
  assert.equal(p.traversal.height, 0);
});

test('a tall wall, blocked overhead route and wrong facing produce a jump without a climb', () => {
  const awning = { ...low, id: 'awning', bottom: 1.9, top: 2.05, climbable: false,
    footprint: rectangle({ minX: -0.7, maxX: 0.5, minZ: -0.5, maxZ: 0.5 }) };
  const start = { x: -0.3, z: 0 };
  const cases: [Solid[], { x: number; z: number }][] = [
    [[{ ...low, top: 1.66 }], east], [[{ ...low, climbable: false }], east],
    [[low, awning], east], [[low], { x: -1, z: 0 }],
  ];
  for (const [solids, direction] of cases) {
    const engine = world(solids);
    let p = engine.step(engine.start(start, direction), idle, direction, true, dt);
    assert.equal(p.traversal.phase, 'jump');
    for (let i = 0; i < 60; i++) p = engine.step(p, idle, direction, false, dt);
    assert.equal(p.traversal.height, 0);
  }
});

test('rotated convex footprints free empty bounding-box corners and stop at real edges', () => {
  const diamond = convexFootprint([{ x: 0, z: -1 }, { x: 1, z: 0 }, { x: 0, z: 1 }, { x: -1, z: 0 }]);
  const engine = world([{ ...low, footprint: diamond }]);
  const run = (p: PlayerState) => engine.step(p, { x: 1, z: 0 }, east, false, dt);
  const corner = run(engine.start({ x: -1.8, z: 1.23 }));
  assert.ok(corner.x > -1);
  const barrier = run(engine.start({ x: -1.8, z: 0 }));
  assert.ok(Math.abs(barrier.x + 1.3) < 1e-8);
});

test('airborne movement respects all world edges and cannot re-jump in midair', () => {
  const engine = world();
  for (const sign of [-1, 1]) {
    let p = engine.start({ x: 3.65 * sign, z: 3.65 * sign });
    const drive = { x: 0.2 * sign, z: 0.2 * sign };
    for (let i = 0; i < 10; i++) p = engine.step(p, drive, drive, true, dt);
    assert.equal(p.x, 3.7 * sign);
    assert.equal(p.z, 3.7 * sign);
    assert.ok(p.traversal.height < 0.49);
  }
});

test('Space belongs to gameplay only outside editor and interactive focus', () => {
  const key = (closest: () => unknown, overrides = {}) => ({
    code: 'Space', ctrlKey: false, metaKey: false, altKey: false, isComposing: false, defaultPrevented: false,
    target: { closest } as unknown as EventTarget, ...overrides,
  });
  assert.equal(isGameplayAction(key(() => null)), true);
  assert.equal(isGameplayAction(key(() => ({}))), false);
  assert.equal(isGameplayAction(key(() => null, { defaultPrevented: true })), false);
  assert.equal(isGameplayAction(key(() => null, { isComposing: true })), false);
});

test('a single supported point on a tapered edge cannot trigger a climb landing', () => {
  const narrow: Solid = {
    ...low,
    surfaceAt: ({ x, z }) => Math.abs(x - 0.24) < 0.05 && Math.abs(z) < 0.05
      ? { height: low.top, standable: true } : undefined,
  };
  const engine = world([narrow]);
  const start = engine.start({ x: -0.4, z: 0 }, east);
  const next = engine.step(start, idle, east, true, dt);
  assert.equal(next.traversal.phase, 'jump');
  assert.equal(next.traversal.ledge, undefined);
});
