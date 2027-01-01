import assert from 'node:assert/strict';
import test from 'node:test';
import { createLookInput } from '../src/look-input.ts';

const dt = 1 / 60;
const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} differs from ${expected}`);
type Input = ReturnType<typeof createLookInput>;
const press = (input: Input, id = 1) => input.start(id, 0, 0, true, 0, false);
function total(input: Input, axis: 'yaw' | 'pitch' | 'zoom') {
  let sum = 0;
  for (let i = 0; i < 400; i++) sum += input.read(dt, 0, 0)[axis];
  return sum;
}

test('Given the turn speed setting, When cycling it, Then the label and turn rate follow and wrap', () => {
  const input = createLookInput();
  for (const [label, speed] of [['Standard', 1], ['Fast', 1.45], ['Slow', 0.7], ['Standard', 1]] as const) {
    assert.equal(input.speedLabel, label);
    const look = input.read(dt, 1, 1);
    close(look.yaw, -Math.min(speed * 1.65, 2.45) * dt);
    close(look.pitch, speed * 0.84 * dt);
    input.cycleSpeed();
  }
});

test('Given changed settings, When resetting them, Then speed and tilt return to their defaults', () => {
  const input = createLookInput();
  assert.equal(input.inverted, false);
  input.cycleSpeed();
  input.invertTilt();
  assert.equal(input.inverted, true);
  assert.ok(input.read(dt, 0, 1).pitch < 0);
  input.resetSettings();
  assert.equal(input.inverted, false);
  assert.equal(input.speedLabel, 'Standard');
  assert.ok(input.read(dt, 0, 1).pitch > 0);
});

test('Given no input, When reading, Then the camera stays exactly still', () => {
  assert.deepEqual(createLookInput().read(dt, 0, 0), { yaw: 0, pitch: 0, zoom: 0 });
});

test('Given a press off the canvas, with another button, blocked, or during a drag, When starting, Then it is refused', () => {
  const input = createLookInput();
  assert.equal(input.start(1, 0, 0, false, 0, false), false);
  assert.equal(input.start(1, 0, 0, true, 2, false), false);
  assert.equal(input.start(1, 0, 0, true, 0, true), false);
  assert.equal(input.pointerId, undefined);
  assert.equal(press(input), true);
  assert.equal(input.pointerId, 1);
  assert.equal(press(input, 2), false);
  assert.equal(input.pointerId, 1);
});

test('Given a drag, When another pointer moves, ends or cancels, Then only the first pointer counts', () => {
  const input = createLookInput();
  press(input);
  input.drag(2, 50, 0);
  input.end(2);
  input.cancel(2);
  assert.equal(input.pointerId, 1);
  assert.equal(total(input, 'yaw'), 0);
  input.drag(1, 10, 0);
  input.end(1);
  assert.equal(input.pointerId, undefined);
  close(total(input, 'yaw'), -10 * 0.0038);
});

test('Given a fast drag, When reading each frame, Then the turn is spread out and capped without losing travel', () => {
  const input = createLookInput();
  press(input);
  input.drag(1, 14, 0);
  close(input.read(dt, 0, 0).yaw, -7 * 0.0038);
  input.end(1);
  close(input.read(dt, 0, 0).yaw, -7 * 0.0038);
  assert.equal(input.read(dt, 0, 0).yaw, 0);

  press(input);
  input.drag(1, 1000, 0);
  input.end(1);
  close(total(input, 'yaw'), -260 * 0.0038);
});

test('Given an unfinished drag, When it is cancelled, Then it is dropped but finished travel remains', () => {
  const input = createLookInput();
  press(input);
  input.drag(1, 5, 0);
  input.end(1);
  press(input);
  input.drag(1, 100, 0);
  input.cancel(1);
  close(total(input, 'yaw'), -5 * 0.0038);
});

test('Given queued input, When clearing, Then nothing moves and a new drag can start', () => {
  const input = createLookInput();
  press(input);
  input.drag(1, 5, 0);
  input.end(1);
  input.scroll(50);
  press(input);
  input.drag(1, 50, 0);
  input.clear();
  assert.deepEqual(input.read(dt, 0, 0), { yaw: 0, pitch: 0, zoom: 0 });
  assert.equal(press(input), true);
});

test('Given scrolling, When it arrives before, during or after a drag, Then zoom is limited per event and in total', () => {
  const input = createLookInput();
  input.scroll(50);
  close(input.read(dt, 0, 0).zoom, 5.4 * dt);
  close(total(input, 'zoom'), 0.2 - 5.4 * dt);

  input.scroll(-10_000);
  close(total(input, 'zoom'), -0.6);

  for (let i = 0; i < 10; i++) input.scroll(10_000);
  close(total(input, 'zoom'), 1.8);

  press(input);
  input.scroll(50);
  input.end(1);
  close(total(input, 'zoom'), 0.2);
  press(input);
  input.scroll(50);
  input.cancel(1);
  assert.equal(total(input, 'zoom'), 0);
});
