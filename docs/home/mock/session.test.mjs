import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from './session.mjs';
import { SAVE_KEY } from './save.mjs';
import { fakeStorage } from './fake-storage.mjs';
import { PLACEMENT_MESSAGES } from './messages.mjs';

const slotOf = (session, itemId) =>
  session.home.placements.find((p) => p.itemId === itemId)?.anchor.slotId;

test('full loop: place, discover, return, place, move, reload', () => {
  const storage = fakeStorage();
  let s = createSession(storage);
  assert.equal(s.loadStatus, 'empty');

  s.begin('driftwood-bench');
  s.aim('porch-left');
  assert.deepEqual(s.confirm(), { ok: true, saved: true });

  assert.equal(s.begin('seaglass-lantern').code, 'locked');
  assert.deepEqual(s.discover('glass-float').unlocked, ['seaglass-lantern']);
  s = createSession(storage); // reload before placing: the unlock survives
  assert.equal(s.begin('seaglass-lantern').ok, true);
  s.aim('eave-hook');
  s.confirm();

  s.begin('driftwood-bench');
  s.aim('porch-right');
  s.confirm();

  s = createSession(storage);
  assert.equal(s.loadStatus, 'ok');
  assert.equal(slotOf(s, 'driftwood-bench'), 'porch-right');
  assert.equal(slotOf(s, 'seaglass-lantern'), 'eave-hook');
});

test('cancelling a first placement places and saves nothing', () => {
  const storage = fakeStorage();
  const s = createSession(storage);
  s.begin('driftwood-bench');
  s.aim('porch-left');
  s.cancel();
  assert.equal(s.preview, null);
  assert.deepEqual(s.home.placements, []);
  assert.equal(storage.data.has(SAVE_KEY), false);
  assert.equal(s.confirm().code, 'no-preview');
});

test('cancelling a move, or reloading during it, keeps the old spot', () => {
  const storage = fakeStorage();
  const s = createSession(storage);
  s.begin('driftwood-bench');
  s.aim('porch-left');
  s.confirm();

  s.begin('driftwood-bench');
  assert.equal(s.preview.slotId, 'porch-left');
  s.aim('porch-right');
  assert.equal(slotOf(createSession(storage), 'driftwood-bench'), 'porch-left');
  s.cancel();
  assert.equal(slotOf(s, 'driftwood-bench'), 'porch-left');
});

test('an invalid confirm keeps the preview open for another try', () => {
  const s = createSession(fakeStorage());
  s.begin('driftwood-bench');
  assert.equal(s.confirm().code, 'no-slot');
  s.aim('eave-hook');
  assert.equal(s.preview.check.code, 'wrong-surface');
  assert.equal(s.confirm().code, 'wrong-surface');
  assert.equal(s.preview.itemId, 'driftwood-bench');
  s.aim('porch-left');
  assert.equal(s.confirm().ok, true);
});

test('put away persists', () => {
  const storage = fakeStorage();
  const s = createSession(storage);
  s.begin('driftwood-bench');
  s.aim('porch-left');
  s.confirm();
  assert.equal(s.putAway('driftwood-bench').saved, true);
  assert.deepEqual(createSession(storage).home.placements, []);
});

test('a failed write is reported and the change stays for this visit', () => {
  const storage = fakeStorage();
  storage.setItem = () => {
    throw new Error('quota');
  };
  const s = createSession(storage);
  s.begin('driftwood-bench');
  s.aim('porch-left');
  assert.deepEqual(s.confirm(), { ok: true, saved: false });
  assert.equal(slotOf(s, 'driftwood-bench'), 'porch-left');
});

test('a repeated discovery retries its pending save without unlocking twice', () => {
  const storage = fakeStorage();
  const setItem = storage.setItem;
  storage.setItem = () => {
    throw new Error('quota');
  };
  const s = createSession(storage);

  assert.deepEqual(s.discover('glass-float'), {
    ok: true, unlocked: ['seaglass-lantern'], saved: false,
  });
  assert.deepEqual(s.discover('glass-float'), { ok: true, unlocked: [], saved: false });
  assert.equal(s.begin('seaglass-lantern').ok, true);
  assert.equal(createSession(storage).begin('seaglass-lantern').code, 'locked');

  storage.setItem = setItem;
  assert.deepEqual(s.discover('glass-float'), { ok: true, unlocked: [], saved: true });
  assert.equal(createSession(storage).begin('seaglass-lantern').ok, true);
});

test('a persisted discovery remains a no-op in the same session and after reload', () => {
  const storage = fakeStorage();
  let writes = 0;
  const setItem = storage.setItem;
  storage.setItem = (key, value) => {
    writes += 1;
    setItem(key, value);
  };
  const s = createSession(storage);
  assert.equal(s.discover('glass-float').saved, true);
  const repeat = { ok: true, unlocked: [], saved: true };
  assert.deepEqual(s.discover('glass-float'), repeat);
  assert.deepEqual(createSession(storage).discover('glass-float'), repeat);
  assert.equal(writes, 1);
});

test('callers cannot mutate session state', () => {
  const s = createSession(fakeStorage());
  s.home.discoveries.push('glass-float');
  assert.equal(s.begin('seaglass-lantern').code, 'locked');
});

test('every player-reachable placement error has wording', () => {
  for (const code of ['locked', 'unknown-item', 'unknown-slot', 'wrong-surface', 'occupied', 'no-slot']) {
    assert.ok(PLACEMENT_MESSAGES[code], code);
  }
});
