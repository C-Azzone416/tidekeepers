import assert from 'node:assert/strict';
import test from 'node:test';
import { contexts, FeedbackSession, maxNotes } from '../src/feedback/session.ts';
import type { Delivery, Report, SessionOptions } from '../src/feedback/session.ts';

const png = new Blob(['synthetic bytes'], { type: 'image/png' });
const receipt = (report: Report): Delivery => ({ state: 'received', reportId: report.id });
function opened(options: SessionOptions = {}) {
  const session = new FeedbackSession({ adapter: { async send(report) { return receipt(report); } }, ...options });
  session.open(true);
  return session;
}

test('Given the note limit, When sending at and over it, Then only the longest allowed note is accepted', async () => {
  const session = opened();
  session.edit('x'.repeat(maxNotes + 1), 'game');
  await session.submit();
  assert.equal(session.view.error, 'Enter a note of 1 to 2000 characters.');
  session.edit('x'.repeat(maxNotes), 'game');
  assert.equal(session.view.error, '', 'editing clears the message');
  await session.submit();
  assert.equal(session.view.status, 'received');
});

test('Given a closed form, When editing, capturing or sending, Then nothing changes', async () => {
  let calls = 0;
  const session = new FeedbackSession({
    adapter: { async send(report) { calls++; return receipt(report); } },
    capture: { game: async () => { calls++; return { image: png, nonblank: true }; } },
  });
  session.edit('Too early', 'menu');
  await session.takeScreenshot();
  await session.submit();
  assert.equal(calls, 0);
  assert.equal(session.view.notes, '');
  assert.equal(session.view.context, 'game');
  assert.equal(session.view.error, '');
});

test('Given a report awaiting delivery, When editing or changing its screenshot, Then the reviewed report is kept', async () => {
  let captures = 0;
  const session = opened({
    adapter: { async send() { return { state: 'queued' }; } },
    capture: { game: async () => { captures++; return { image: png, nonblank: true }; } },
  });
  session.edit('Reviewed', 'game');
  await session.takeScreenshot();
  await session.submit();
  assert.equal(session.view.locked, true);
  session.edit('Changed', 'menu');
  session.removeScreenshot();
  await session.takeScreenshot();
  const { notes, context, screenshot, status } = session.view;
  assert.deepEqual({ notes, context, status }, { notes: 'Reviewed', context: 'game', status: 'queued' });
  assert.equal(screenshot, png);
  assert.equal(captures, 1);
});

test('Given a capture in progress, When asking again, sending or removing it, Then it stays single and removable', async () => {
  let finish!: () => void;
  let captures = 0;
  let sends = 0;
  const session = opened({
    adapter: { async send(report) { sends++; return receipt(report); } },
    capture: { game: () => { captures++; return new Promise((done) => { finish = () => done({ image: png, nonblank: true }); }); } },
  });
  session.edit('With a picture', 'game');
  const capture = session.takeScreenshot();
  assert.equal(session.view.capturing, true);
  await session.takeScreenshot();
  await session.submit();
  assert.equal(captures, 1);
  assert.equal(sends, 0);
  session.removeScreenshot();
  assert.equal(session.view.capturing, false);
  finish();
  await capture;
  assert.equal(session.view.screenshot, undefined);
});

test('Given an empty or wrongly typed image, When capturing, Then it is refused and the earlier problem clears on retry', async () => {
  const images = [new Blob([], { type: 'image/png' }), new Blob(['x'], { type: 'image/jpeg' }), png];
  const session = opened({ capture: { game: async () => ({ image: images.shift()!, nonblank: true }) } });
  for (let i = 0; i < 2; i++) {
    await session.takeScreenshot();
    assert.match(session.view.captureError, /blank or unavailable/);
    assert.equal(session.view.screenshot, undefined);
  }
  await session.takeScreenshot();
  assert.equal(session.view.captureError, '');
  assert.equal(session.view.screenshot, png);
});

test('Given each context, When a provider exists for only one, Then screenshots are offered only there', () => {
  const session = opened({ capture: { menu: async () => ({ image: png, nonblank: true }) } });
  assert.equal(session.canCapture('menu'), true);
  assert.equal(session.canCapture('game'), false);
  assert.deepEqual(contexts, { game: 'Game view', menu: 'Menu/UI' });
});

test('Given every delivery outcome, When the player looks at the form, Then the wording says what happened', async () => {
  const bare = new FeedbackSession();
  bare.open(true);
  assert.equal(bare.statusText, 'Feedback delivery is unconfigured. You can keep a draft while you play.');
  bare.edit('Note', 'game');
  await bare.submit();
  assert.equal(bare.statusText, 'Feedback delivery is unconfigured. Your draft is still here.');

  let online = false;
  let respond!: (delivery: Delivery) => void;
  const session = opened({
    isOnline: () => online, createId: () => 'one',
    adapter: { send: () => new Promise((done) => { respond = done; }) },
  });
  assert.equal(session.statusText, 'Draft');
  session.edit('Note', 'game');
  await session.submit();
  assert.equal(session.statusText, 'You are offline. Your notes are still here. Try again when you are online.');
  online = true;
  const outcomes: [Delivery, string][] = [
    [{ state: 'queued' }, 'Queued. Waiting for a receipt.'],
    [{ state: 'received', reportId: 'other' }, 'Delivery could not be confirmed. Retry the same report or close and return later.'],
    [{ state: 'received', reportId: 'one' }, 'Feedback received.'],
  ];
  for (const [delivery, text] of outcomes) {
    const sending = session.submit();
    assert.equal(session.statusText, 'Sending feedback…');
    respond(delivery);
    await sending;
    assert.equal(session.statusText, text);
  }
});
