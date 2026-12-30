import assert from 'node:assert/strict';
import test from 'node:test';
import { bindTraversalButton } from '../src/traversal-button.ts';

function fixture() {
  const captured: number[] = [];
  const button = Object.assign(new EventTarget(), {
    setPointerCapture: (id: number) => captured.push(id),
    getBoundingClientRect: () => ({ left: 0, right: 20, top: 0, bottom: 20 }),
  });
  let actions = 0;
  bindTraversalButton(button as unknown as HTMLButtonElement, () => { actions++; });
  const send = (type: string, props: Readonly<Record<string, unknown>>) => {
    const event = Object.assign(new Event(type, { cancelable: true }), props);
    button.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { send, captured, actions: () => actions };
}

const touch = { pointerType: 'touch', pointerId: 2, isPrimary: false, button: 0, clientX: 10, clientY: 10 };

test('second-finger release activates once even when native touch click is missing or duplicated', () => {
  const { send, captured, actions } = fixture();
  send('pointerdown', touch);
  assert.deepEqual(captured, [2]);
  assert.equal(actions(), 0);
  send('pointerup', touch);
  assert.equal(actions(), 1);
  send('click', { ...touch, detail: 1 });
  send('click', { detail: 1, clientX: 10, clientY: 10 });
  assert.equal(actions(), 1);

  send('pointerdown', touch);
  send('pointerup', { ...touch, clientX: 30 });
  send('click', { ...touch, detail: 1 });
  assert.equal(actions(), 1);
  send('pointerdown', touch);
  send('pointercancel', touch);
  send('pointerup', touch);
  assert.equal(actions(), 1);
});

test('focused Space, first Enter and mouse clicks retain their native activation', () => {
  const { send, actions } = fixture();
  assert.equal(send('keydown', { key: 'Enter', repeat: false }), false);
  send('click', { detail: 0 });
  assert.equal(actions(), 1);
  assert.equal(send('keydown', { key: 'Enter', repeat: true }), true);
  assert.equal(actions(), 1);
  assert.equal(send('keydown', { key: ' ', repeat: true }), false);
  send('click', { detail: 0 });
  send('click', { detail: 1, pointerType: 'mouse' });
  assert.equal(actions(), 3);
});
