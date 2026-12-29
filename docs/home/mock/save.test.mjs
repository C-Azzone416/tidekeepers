import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP_KEY, SAVE_KEY, loadHome, parse, saveHome, serialize } from './save.mjs';
import { createSession } from './session.mjs';
import { newHome, place } from './home.mjs';
import { fakeStorage } from './fake-storage.mjs';
import { BACKUP_FAILED_MESSAGE, LOAD_MESSAGES, loadMessage } from './messages.mjs';

const slot = (slotId) => ({ type: 'slot', slotId });
const envelope = (over = {}) =>
  JSON.stringify({ format: 'tidekeepers.home', version: 1, discoveries: [], placements: [], ...over });

const placeBench = (s) => {
  s.begin('driftwood-bench');
  s.aim('porch-left');
  return s.confirm();
};

test('serialize then parse round-trips', () => {
  const home = place(newHome(), 'driftwood-bench', 'porch-left').home;
  assert.deepEqual(parse(serialize(home)), { status: 'ok', home });
});

test('corrupt data starts fresh, is backed up, then can be replaced', () => {
  const bad = [
    '',
    '{not json',
    'null',
    '[]',
    '"text"',
    '{}',
    envelope({ format: 'other' }),
    envelope({ version: '1' }),
    envelope({ placements: {} }),
    envelope({ discoveries: null }),
  ];
  for (const raw of bad) {
    const storage = fakeStorage({ [SAVE_KEY]: raw });
    const s = createSession(storage);
    assert.equal(s.loadStatus, 'corrupt', raw);
    assert.deepEqual(s.home, newHome());
    assert.equal(storage.data.get(BACKUP_KEY), raw);
    assert.equal(placeBench(s).saved, true);
    assert.equal(createSession(storage).loadStatus, 'ok');
  }
});

test('an unknown version is never overwritten', () => {
  for (const version of [0, 2, 99]) {
    const raw = envelope({ version, somethingNew: true });
    const storage = fakeStorage({ [SAVE_KEY]: raw });
    const s = createSession(storage);
    assert.equal(s.loadStatus, 'unsupported-version');
    assert.equal(s.writable, false);
    assert.equal(placeBench(s).saved, false);
    assert.equal(s.discover('glass-float').saved, false);
    assert.equal(storage.data.get(SAVE_KEY), raw);
    assert.equal(loadMessage(s), LOAD_MESSAGES['unsupported-version']);
  }
});

test('a newer save written after load is not overwritten', () => {
  const storage = fakeStorage();
  const s = createSession(storage);
  const newer = envelope({ version: 2 });
  storage.setItem(SAVE_KEY, newer);
  assert.equal(placeBench(s).saved, false);
  assert.equal(s.discover('glass-float').saved, false);
  assert.equal(s.discover('glass-float').saved, false);
  assert.equal(saveHome(storage, newHome()), false);
  assert.equal(storage.data.get(SAVE_KEY), newer);
});

test('bad entries are dropped, good ones kept, and the original backed up', () => {
  const good = { itemId: 'driftwood-bench', anchor: slot('porch-left') };
  const bad = [
    null,
    { itemId: 'piano', anchor: slot('porch-right') },
    { itemId: 'seaglass-lantern', anchor: slot('eave-hook') }, // not discovered
    { itemId: 'driftwood-bench', anchor: slot('porch-right') }, // duplicate
    { itemId: 'driftwood-bench' },
    { itemId: 'driftwood-bench', anchor: { type: 'point', x: 1, y: 2 } },
  ];
  for (const entry of bad) {
    const raw = envelope({ placements: [good, entry] });
    const storage = fakeStorage({ [SAVE_KEY]: raw });
    const loaded = loadHome(storage);
    assert.equal(loaded.status, 'recovered', JSON.stringify(entry));
    assert.deepEqual(loaded.home.placements, [good]);
    assert.equal(storage.data.get(BACKUP_KEY), raw);
  }
});

test('overlapping saved placements keep only the first', () => {
  const raw = envelope({
    discoveries: ['glass-float'],
    placements: [
      { itemId: 'driftwood-bench', anchor: slot('porch-left') },
      { itemId: 'seaglass-lantern', anchor: slot('porch-left') },
    ],
  });
  const result = parse(raw);
  assert.equal(result.status, 'recovered');
  assert.deepEqual(result.home.placements.map((p) => p.itemId), ['driftwood-bench']);
});

test('unrecognised discovery ids are preserved', () => {
  const result = parse(envelope({ discoveries: ['future-shell'] }));
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.home.discoveries, ['future-shell']);
});

test('if the backup fails, the original is left alone', () => {
  const storage = fakeStorage({ [SAVE_KEY]: '{broken' });
  const setItem = storage.setItem;
  storage.setItem = () => {
    throw new Error('quota');
  };
  const s = createSession(storage);
  assert.equal(s.writable, false);
  assert.equal(placeBench(s).saved, false);
  assert.equal(s.discover('glass-float').saved, false);
  storage.setItem = setItem;
  assert.equal(s.discover('glass-float').saved, false);
  assert.equal(storage.data.get(SAVE_KEY), '{broken');
  assert.equal(loadMessage(s), BACKUP_FAILED_MESSAGE);
});

test('unreadable storage still allows playing', () => {
  const storage = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      assert.fail('must not write');
    },
  };
  const s = createSession(storage);
  assert.equal(s.loadStatus, 'unavailable');
  assert.deepEqual(placeBench(s), { ok: true, saved: false });
  assert.equal(s.discover('glass-float').saved, false);
  assert.equal(s.discover('glass-float').saved, false);
});
