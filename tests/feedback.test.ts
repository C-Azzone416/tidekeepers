import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isolateFeedbackKeys } from '../src/feedback/keyboard.ts';
import { FeedbackSession, maxNotes } from '../src/feedback/session.ts';
import type { Delivery, Report } from '../src/feedback/session.ts';
import { prepareLocalFeedback } from '../src/feedback/vendor/framebriar/adapters/browser/local-export.mjs';

const png = new Blob(['synthetic bytes'], { type: 'image/png' });
const receipt = (report: Report): Delivery => ({ state: 'received', reportId: report.id });

test('menu-only open holds exact player state until close and restores the previous pause', () => {
  const player = { x: 14.25, y: 3.875, camera: 'shore', tick: 77, animation: .4 };
  const saved = { ...player };
  let paused = true;
  let captures = 0;
  let opened = 0;
  let closed = 0;
  const session = new FeedbackSession({
    hold() {
      const prior = paused;
      paused = true;
      opened++;
      return () => {
        paused = prior;
        closed++;
      };
    },
    adapter: { async send(report) { return receipt(report); } },
    capture: { game: async () => { captures++; return { image: png, nonblank: true }; } },
  });
  assert.equal(session.open(false), false);
  assert.equal(session.open(true), true);
  assert.equal(session.open(true), false);
  session.edit('c and movement keys', 'game');
  if (!paused) player.x++;
  assert.deepEqual(player, saved);
  assert.equal(captures, 0);
  session.close();
  session.close();
  assert.equal(paused, true);
  assert.equal(opened, 1);
  assert.equal(closed, 1);
  assert.equal(session.open(true), true);
  assert.equal(session.view.notes, 'c and movement keys');
  session.close();
});

test('feedback keyboard events stop bubbling and preserve browser editing defaults', () => {
  const dialog = new EventTarget();
  isolateFeedbackKeys(dialog);
  for (const type of ['keydown', 'keyup', 'keypress']) {
    const key = new Event(type, { bubbles: true, cancelable: true });
    assert.equal(dialog.dispatchEvent(key), true);
    assert.equal(key.cancelBubble, true);
    assert.equal(key.defaultPrevented, false);
  }
});

test('validation, closing, and reopening never submit implicitly', async () => {
  let calls = 0;
  const session = new FeedbackSession({
    adapter: { async send(report) { calls++; return receipt(report); } },
  });
  session.open(true);
  for (const notes of ['   ', 'x'.repeat(maxNotes + 1)]) {
    session.edit(notes, 'game');
    await session.submit();
    assert.match(session.view.error, /Enter a note/);
  }
  session.edit('Keep this draft', 'menu');
  session.close();
  await session.submit();
  session.open(true);
  assert.equal(session.view.notes, 'Keep this draft');
  assert.equal(session.view.context, 'menu');
  assert.equal(calls, 0);
});

test('explicit notes-only Send works in both contexts and needs a matching receipt', async () => {
  for (const context of ['game', 'menu'] as const) {
    const reports: Report[] = [];
    const session = new FeedbackSession({
      adapter: { async send(report) { reports.push(report); return receipt(report); } },
    });
    session.open(true);
    session.edit('  Mock note  ', context);
    await session.submit();
    assert.equal(session.view.status, 'received');
    assert.equal(session.view.notes, '');
    assert.deepEqual(reports, [{ id: reports[0]?.id, notes: 'Mock note', context }]);
    await session.submit();
    assert.equal(reports.length, 1);
  }
});

test('unconfigured and offline preserve editable drafts and never call an adapter', async () => {
  for (const configured of [false, true]) {
    const session = new FeedbackSession({
      isOnline: () => false,
      adapter: configured ? { async send() { assert.fail('Offline send'); } } : undefined,
    });
    session.open(true);
    session.edit('Retain this note', 'game');
    await session.submit();
    assert.equal(session.view.status, configured ? 'offline' : 'unconfigured');
    session.close();
    session.open(true);
    assert.equal(session.view.notes, 'Retain this note');
    assert.equal(session.view.locked, false);
  }
});

test('concurrent, failed, queued and mismatched receipt retries reuse immutable reviewed payload', async () => {
  const reports: Report[] = [];
  let fail!: () => void;
  const session = new FeedbackSession({
    createId: () => 'same-report',
    adapter: {
      async send(report) {
        reports.push(report);
        if (reports.length === 1) return new Promise((_, reject) => { fail = () => reject(new Error()); });
        if (reports.length === 2) return { state: 'queued' };
        if (reports.length === 3) return { state: 'received', reportId: 'different-report' };
        return receipt(report);
      },
    },
  });
  session.open(true);
  session.edit('Review me', 'menu');
  const sending = session.submit();
  assert.equal(session.view.status, 'sending');
  assert.equal(session.startNewDraft(), false);
  await session.submit();
  assert.equal(reports.length, 1);
  session.close();
  fail();
  await sending;
  assert.equal(session.view.status, 'failed');
  session.open(true);
  session.edit('Do not overwrite submitted data', 'game');
  for (const status of ['queued', 'failed', 'received']) {
    await session.submit();
    assert.equal(session.view.status, status);
  }
  assert.equal(reports.length, 4);
  assert.ok(reports.every((report) => report === reports[0]));
  assert.deepEqual(reports[0], { id: 'same-report', notes: 'Review me', context: 'menu' });
});

test('queued or failed reports can be explicitly replaced with a new draft', async () => {
  for (const prior of ['queued', 'failed'] as const) {
    const reports: Report[] = [];
    let ids = 0;
    let online = true;
    const session = new FeedbackSession({
      createId: () => `submission-${++ids}`,
      isOnline: () => online,
      capture: { menu: async () => ({ image: png, nonblank: true }) },
      adapter: {
        async send(report) {
          reports.push(report);
          if (report.id === 'submission-2') return receipt(report);
          if (prior === 'failed') throw new Error('Synthetic failure');
          return { state: 'queued' };
        },
      },
    });
    session.open(true);
    assert.equal(session.startNewDraft(), false);
    session.edit('First note', 'menu');
    await session.takeScreenshot();
    await session.submit();
    assert.equal(session.view.status, prior);
    online = false;
    await session.submit();
    assert.equal(session.view.status, prior);
    assert.equal(reports.length, 1);
    online = true;
    for (let reopen = 0; reopen < 2; reopen++) {
      session.close();
      assert.equal(session.startNewDraft(), false);
      session.open(true);
      assert.equal(session.view.notes, 'First note');
      assert.equal(session.view.screenshot, png);
      assert.equal(session.view.status, prior);
    }
    assert.equal(session.startNewDraft(), true);
    assert.equal(session.view.locked, false);
    assert.equal(session.view.status, 'draft');
    assert.equal(session.view.notes, '');
    assert.equal(session.view.screenshot, undefined);
    assert.equal(session.view.context, 'menu');
    assert.equal(reports.length, 1);
    assert.equal(ids, 1);

    session.edit('Different note', 'menu');
    session.close();
    session.open(true);
    assert.equal(session.view.notes, 'Different note');
    await session.submit();
    assert.deepEqual(reports, [
      { id: 'submission-1', notes: 'First note', context: 'menu', screenshot: png },
      { id: 'submission-2', notes: 'Different note', context: 'menu' },
    ]);
    assert.equal(session.view.status, 'received');
    assert.equal(session.view.context, 'menu');
    assert.equal(session.startNewDraft(), false);
  }
});

test('capture is opt-in, context-specific, removable, and only travels on explicit submit', async () => {
  const captured: string[] = [];
  const reports: Report[] = [];
  const session = new FeedbackSession({
    adapter: { async send(report) { reports.push(report); return receipt(report); } },
    capture: {
      game: async () => { captured.push('game'); return { image: png, nonblank: true }; },
      menu: async () => { captured.push('menu'); return { image: png, nonblank: true }; },
    },
  });
  session.open(true);
  assert.deepEqual(captured, []);
  await session.takeScreenshot();
  assert.equal(session.view.screenshot, png);
  assert.equal(reports.length, 0);
  session.edit('Menu layout', 'menu');
  assert.equal(session.view.screenshot, undefined);
  await session.takeScreenshot();
  session.removeScreenshot();
  assert.equal(session.view.screenshot, undefined);
  await session.takeScreenshot();
  session.close();
  session.open(true);
  assert.equal(session.view.screenshot, png);
  assert.equal(reports.length, 0);
  await session.submit();
  assert.deepEqual(captured, ['game', 'menu', 'menu']);
  assert.equal(reports[0]?.context, 'menu');
  assert.equal(reports[0]?.screenshot, png);
});

test('absent capability, blank/error and late capture after close do not attach images', async () => {
  const unavailable = new FeedbackSession({
    capture: { game: async () => assert.fail('Capture without an adapter') },
  });
  unavailable.open(true);
  await unavailable.takeScreenshot();
  assert.equal(unavailable.canCapture('game'), false);

  let resolve!: (value: { image: Blob; nonblank: boolean }) => void;
  let calls = 0;
  const session = new FeedbackSession({
    adapter: { async send(report) { return receipt(report); } },
    capture: {
      game: async () => {
        calls++;
        if (calls === 1) return { image: png, nonblank: false };
        if (calls === 2) throw new Error();
        return new Promise((done) => { resolve = done; });
      },
    },
  });
  session.open(true);
  await session.takeScreenshot();
  assert.match(session.view.captureError, /blank/);
  assert.equal(session.view.screenshot, undefined);
  await session.takeScreenshot();
  assert.match(session.view.captureError, /Could not take/);
  const stale = session.takeScreenshot();
  session.close();
  session.open(true);
  resolve({ image: png, nonblank: true });
  await stale;
  assert.equal(session.view.screenshot, undefined);
});

test('Framebriar stock sources and MIT notice match the approved byte pin', () => {
  const root = new URL('../src/feedback/vendor/framebriar/', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('VENDORED.json', root), 'utf8'));
  assert.equal(manifest.commit, '855a8a7b21602443ee9d319a9e7c2077145787b8');
  assert.equal(manifest.license, 'MIT');
  assert.deepEqual(Object.keys(manifest.sha256).sort(), [
    'LICENSE',
    'adapters/browser/local-export.mjs',
    'adapters/browser/submit-feedback.mjs',
    'adapters/browser/telemetry.mjs',
    'src/protocol.mjs',
  ]);
  for (const [path, expected] of Object.entries(manifest.sha256)) {
    const actual = createHash('sha256').update(readFileSync(new URL(path, root))).digest('hex');
    assert.equal(actual, expected, path);
  }
});

test('stock sender import is inert and explicit submission carries only reviewed feedback', async (t) => {
  const requests: { method?: string; body?: BodyInit | null }[] = [];
  let reportId: string;
  t.mock.method(globalThis, 'fetch', async (_url: string, init?: RequestInit) => {
    requests.push({ method: init?.method, body: init?.body });
    const pending = init?.method === 'POST' && JSON.parse(String(init.body)).media !== null;
    return Response.json(pending
      ? { id: reportId, status: 'pending', ticket: 'a'.repeat(43) }
      : { id: reportId, status: 'ready' });
  });
  const effects: string[] = [];
  const originalTimeout = globalThis.setTimeout;
  const originalInterval = globalThis.setInterval;
  const fakeWindow = { addEventListener: () => effects.push('window listener') };
  const fakeDocument = {
    addEventListener: () => effects.push('document listener'),
    createElement: () => effects.push('DOM element'),
  };
  const fakeNavigator = { mediaDevices: { getDisplayMedia: () => effects.push('screen capture') } };
  const globals = ['window', 'document', 'navigator'] as const;
  const descriptors = globals.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  let sender: typeof import('../src/feedback/vendor/framebriar/adapters/browser/submit-feedback.mjs');
  try {
    Object.defineProperties(globalThis, {
      window: { configurable: true, value: fakeWindow },
      document: { configurable: true, value: fakeDocument },
      navigator: { configurable: true, value: fakeNavigator },
    });
    globalThis.setTimeout = Object.assign((...args: Parameters<typeof setTimeout>) => {
      effects.push('timeout');
      return originalTimeout(...args);
    }, originalTimeout);
    globalThis.setInterval = ((...args: Parameters<typeof setInterval>) => {
      effects.push('interval');
      return originalInterval(...args);
    }) as typeof setInterval;
    sender = await import('../src/feedback/vendor/framebriar/adapters/browser/submit-feedback.mjs');
  } finally {
    globalThis.setTimeout = originalTimeout;
    globalThis.setInterval = originalInterval;
    globals.forEach((name, index) => {
      const descriptor = descriptors[index];
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  assert.deepEqual(effects, []);
  assert.equal(requests.length, 0);
  for (const blob of [null, png]) {
    requests.length = 0;
    const { report, media } = await prepareLocalFeedback({
      blob,
      notes: 'Synthetic QA note',
      captureContext: {
        gameId: 'tidekeepers-mock', scene: blob ? 'menu' : 'game', sessionId: 'mock',
        platform: 'test', input: 'unknown', capturedAt: '2026-12-29T00:00:00.000Z',
      },
    });
    reportId = report.id;
    const result = await sender.sendPreparedFeedback({
      report, media, endpoint: 'https://feedback.invalid', getToken: async () => 'synthetic-test-value',
    });
    assert.equal(result.id, reportId);
    assert.deepEqual(requests.map(({ method }) => method), blob ? ['POST', 'PUT'] : ['POST']);
    const payload = JSON.parse(String(requests[0]?.body));
    assert.equal(payload.notes, 'Synthetic QA note');
    for (const field of ['seed', 'diagnostics', 'incident', 'traceId', 'spanId']) {
      assert.equal(payload[field] ?? null, null);
    }
    assert.deepEqual(payload.breadcrumbs, []);
    if (blob) assert.equal(await (requests[1]?.body as Blob).text(), await blob.text());
    else assert.equal(payload.media, null);
    assert.deepEqual(payload, report);
  }
});
