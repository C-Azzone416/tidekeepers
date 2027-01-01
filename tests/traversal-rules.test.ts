import assert from 'node:assert/strict';
import test from 'node:test';
import { isGameplayAction } from '../src/traversal-input.ts';
import { createTraversal, rectangle } from '../src/traversal.ts';
import type { PlayerState, Solid, TraversalWorld } from '../src/traversal.ts';

const idle = { x: 0, z: 0 };
const east = { x: 1, z: 0 };
const dt = 1 / 60;
const block: Solid = {
  id: 'block', footprint: rectangle({ minX: 0, maxX: 1, minZ: -1, maxZ: 1 }),
  bottom: -0.2, top: 1.4, climbable: true,
};
const engineFor = (solids: readonly Solid[], overrides: Partial<TraversalWorld> = {}) => createTraversal({
  bounds: { minX: -4, maxX: 4, minZ: -4, maxZ: 4 }, ground: () => 0, solids: () => solids, ...overrides,
}, 0.3, 1.7);
const close = (actual: number, expected: number, within = 1e-8) =>
  assert.ok(Math.abs(actual - expected) <= within, `${actual} differs from ${expected}`);

test('Given a low ceiling, When the player jumps, Then the head stops at it and the player falls back', () => {
  const ceiling = { ...block, id: 'ceiling', bottom: 1.9, top: 2.4, climbable: false };
  const engine = engineFor([ceiling]);
  let p = engine.step(engine.start({ x: 0.5, z: 0 }), idle, idle, true, dt);
  let highest = 0;
  const phases = new Set<string>();
  for (let i = 0; i < 40; i++) {
    highest = Math.max(highest, p.traversal.height);
    phases.add(p.traversal.phase);
    if (p.traversal.height === highest && p.traversal.phase === 'fall') assert.equal(p.verticalSpeed, 0);
    p = engine.step(p, idle, idle, false, dt);
  }
  close(highest, 0.2);
  assert.deepEqual([...phases], ['jump', 'fall', 'grounded']);
  assert.equal(p.traversal.height, 0);
});

test('Given blocks at the edge of the height and reach limits, When acting, Then only the reachable ones are climbed', () => {
  const phaseAfterAction = (top: number, gap: number) => {
    const engine = engineFor([{ ...block, top }]);
    return engine.step(engine.start({ x: -0.3 - gap, z: 0 }), idle, east, true, dt).traversal.phase;
  };
  assert.equal(phaseAfterAction(1.65, 0), 'climb');
  assert.equal(phaseAfterAction(1.651, 0), 'jump');
  assert.equal(phaseAfterAction(1.4, 0.49), 'climb');
  assert.equal(phaseAfterAction(1.4, 0.51), 'jump');
});

test('Given a climb in progress, When the player steers or acts, Then the lift and crossing finish on the planned spot', () => {
  const engine = engineFor([block]);
  let p = engine.step(engine.start({ x: -0.3, z: 0 }), idle, east, true, 0.05);
  const planned = p.climb!.end;
  close(planned.x, 0.144);
  let elapsed = 0.05;
  let previous = 0;
  while (p.traversal.phase === 'climb') {
    assert.ok(p.traversal.height >= previous);
    if (elapsed < 0.26) close(p.x, -0.3);
    else close(p.traversal.height, block.top);
    assert.deepEqual(p.traversal.direction, east);
    previous = p.traversal.height;
    p = engine.step(p, { x: -1, z: 1 }, { x: -1, z: 1 }, true, 0.05);
    elapsed += 0.05;
  }
  close(elapsed, 0.55);
  close(p.x, planned.x);
  close(p.z, planned.z);
  assert.equal(p.traversal.height, block.top);
  assert.equal(p.climb, undefined);
});

test('Given a surface with a raised lip, When climbing it, Then the feet clear the lip before landing below it', () => {
  const lipped: Solid = { ...block, top: 1.5, surfaceAt: ({ x, z }) => x < 0 || x > 1 || Math.abs(z) > 1 ? undefined
    : x < 0.2 ? { height: 1.5, standable: false } : { height: 1.2, standable: true } };
  const engine = engineFor([lipped]);
  let p = engine.step(engine.start({ x: -0.3, z: 0 }), idle, east, true, dt);
  assert.equal(p.traversal.phase, 'climb');
  assert.equal(p.climb!.clearance, 1.5);
  assert.equal(p.climb!.top, 1.2);
  for (let i = 0; i < 40; i++) {
    if (p.x > 0 && p.x < 0.2) assert.ok(p.traversal.height >= 1.5);
    p = engine.step(p, idle, idle, false, dt);
  }
  assert.equal(p.traversal.height, 1.2);
  assert.ok(p.x >= 0.32, 'the whole landing pad is past the lip');
});

test('Given a spot the world refuses, When walking or climbing into it, Then the player stays out', () => {
  const walled = engineFor([], { canOccupy: ({ x }) => x < 1 });
  let p = walled.start(idle);
  for (let i = 0; i < 60; i++) p = walled.step(p, { x: 0.05, z: 0.01 }, east, false, dt);
  assert.ok(p.x < 1 && p.x > 0.9);
  close(p.z, 0.6);

  const overhead = engineFor([block], { canOccupy: (_, height) => height < 1 });
  const blocked = overhead.step(overhead.start({ x: -0.3, z: 0 }), idle, east, true, dt);
  assert.equal(blocked.traversal.phase, 'jump');
});

test('Given small and large drops, When walking over them, Then a small one is a step and a large one is a fall', () => {
  for (const [drop, expected] of [[0.11, 'grounded'], [0.13, 'fall']] as const) {
    const engine = engineFor([], { ground: (x) => x < 0.01 ? drop : 0 });
    const p = engine.step(engine.start(idle), { x: 0.05, z: 0 }, east, false, dt);
    assert.equal(p.traversal.phase, expected, `${drop} m`);
    if (expected === 'fall') assert.equal(p.traversal.supportHeight, drop);
  }
});

test('Given a steep face, When landing on it, Then the player slides downhill to the ground without standing', () => {
  const slope: Solid = { ...block, top: 2, surfaceAt: ({ x, z }) => x < 0 || x > 1 || Math.abs(z) > 1 ? undefined
    : { height: 2 - 2 * x, standable: false, downhill: { x: 1, z: 0 } } };
  const engine = engineFor([slope]);
  const start = engine.start({ x: 0.3, z: 0 });
  assert.equal(start.traversal.height, 0, 'a steep face never supports the player');
  let p: PlayerState = { ...start, verticalSpeed: -1, traversal: { ...start.traversal, phase: 'fall', height: 1.5 } };
  for (let i = 0; i < 120; i++) {
    const next = engine.step(p, idle, idle, false, dt);
    assert.ok(next.x >= p.x - 1e-9, 'the slide never goes back uphill');
    assert.ok(next.traversal.height <= p.traversal.height + 1e-9);
    if (next.x < 1) assert.equal(next.traversal.phase, 'fall');
    p = next;
  }
  assert.ok(p.x > 1);
  assert.equal(p.traversal.phase, 'grounded');
  assert.equal(p.traversal.height, 0);
});

test('Given scenery that changes, When it appears, moves underfoot or vanishes, Then the next step uses it', () => {
  let solids: readonly Solid[] = [];
  const engine = engineFor([], { solids: () => solids });
  let p = engine.start({ x: -0.5, z: 0 });
  solids = [block];
  p = engine.step(p, { x: 0.5, z: 0 }, east, false, dt);
  close(p.x, -0.3);

  const onTop = engine.start({ x: 0.5, z: 0 });
  assert.equal(onTop.traversal.height, block.top);
  solids = [];
  assert.equal(engine.step(onTop, idle, idle, false, dt).traversal.phase, 'fall');
});

test('Given a solid that appears around the player, When walking out, Then the exit stays open', () => {
  let solids: readonly Solid[] = [];
  const engine = engineFor([], { solids: () => solids });
  let p = engine.start({ x: 0.5, z: 0 });
  solids = [{ ...block, climbable: false }];
  for (let i = 0; i < 60; i++) p = engine.step(p, { x: 0.05, z: 0 }, east, false, dt);
  assert.ok(p.x > 1.3);
});

test('Given two blocks in line, When acting, Then only the nearer one counts', () => {
  const wall = { ...block, id: 'wall', climbable: false, footprint: rectangle({ minX: 0.1, maxX: 0.2, minZ: -1, maxZ: 1 }) };
  const behind = { ...block, footprint: rectangle({ minX: 0.3, maxX: 1, minZ: -1, maxZ: 1 }) };
  for (const solids of [[wall, behind], [behind, wall]]) {
    const engine = engineFor(solids);
    assert.equal(engine.step(engine.start({ x: -0.25, z: 0 }), idle, east, true, dt).traversal.phase, 'jump');
  }
});

test('Given Space with one modifier or an earlier claim, When pressed, Then gameplay ignores it', () => {
  const event = {
    code: 'Space', defaultPrevented: false, ctrlKey: false, metaKey: false, altKey: false, isComposing: false, target: null,
  };
  assert.equal(isGameplayAction(event), true);
  assert.equal(isGameplayAction({ ...event, code: 'KeyE' }), false);
  for (const flag of ['defaultPrevented', 'ctrlKey', 'metaKey', 'altKey', 'isComposing']) {
    assert.equal(isGameplayAction({ ...event, [flag]: true }), false, flag);
  }
});
