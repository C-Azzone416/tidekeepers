import test from 'node:test';
import assert from 'node:assert/strict';
import { availableItems, checkPlacement, discover, newHome, place, putAway } from './home.mjs';

const found = () => discover(newHome(), 'glass-float').home;

test('the starter bench can be placed before any discovery', () => {
  assert.deepEqual(availableItems(newHome()).map((i) => i.id), ['driftwood-bench']);
  const result = place(newHome(), 'driftwood-bench', 'porch-left');
  assert.equal(result.ok, true);
  assert.deepEqual(result.home.placements, [
    { itemId: 'driftwood-bench', anchor: { type: 'slot', slotId: 'porch-left' } },
  ]);
});

test('an undiscovered item is locked', () => {
  assert.equal(checkPlacement(newHome(), 'seaglass-lantern', 'eave-hook').code, 'locked');
});

test('the discovery unlocks the lantern exactly once', () => {
  const first = discover(newHome(), 'glass-float');
  assert.deepEqual(first.unlocked, ['seaglass-lantern']);
  const again = discover(first.home, 'glass-float');
  assert.deepEqual(again.unlocked, []);
  assert.deepEqual(again.home.discoveries, ['glass-float']);
  assert.equal(discover(newHome(), 'nope').code, 'unknown-discovery');
});

test('invalid targets are rejected and leave the home unchanged', () => {
  const home = found();
  const cases = [
    ['driftwood-bench', 'eave-hook', 'wrong-surface'],
    ['driftwood-bench', 'roof', 'unknown-slot'],
    ['piano', 'porch-left', 'unknown-item'],
  ];
  for (const [itemId, slotId, code] of cases) {
    const result = place(home, itemId, slotId);
    assert.equal(result.code, code);
    assert.equal(result.home, home);
  }
});

test('two items cannot overlap', () => {
  const home = place(found(), 'driftwood-bench', 'porch-left').home;
  const result = place(home, 'seaglass-lantern', 'porch-left');
  assert.equal(result.code, 'occupied');
  assert.equal(result.occupiedBy, 'driftwood-bench');
  assert.deepEqual(result.home, home);
});

test('placing a placed item moves it and frees the old slot', () => {
  const first = place(found(), 'driftwood-bench', 'porch-left').home;
  const moved = place(first, 'driftwood-bench', 'porch-right').home;
  assert.equal(moved.placements.length, 1);
  assert.equal(checkPlacement(moved, 'seaglass-lantern', 'porch-left').ok, true);
  assert.equal(first.placements[0].anchor.slotId, 'porch-left', 'input not mutated');
});

test('an item may be confirmed on the slot it already occupies', () => {
  const home = place(newHome(), 'driftwood-bench', 'porch-left').home;
  assert.equal(place(home, 'driftwood-bench', 'porch-left').ok, true);
});

test('put away removes a placement', () => {
  const home = place(newHome(), 'driftwood-bench', 'porch-left').home;
  assert.deepEqual(putAway(home, 'driftwood-bench').home.placements, []);
  assert.equal(putAway(newHome(), 'driftwood-bench').code, 'not-placed');
});
