import assert from 'node:assert/strict';
import test from 'node:test';
import { createPhysicalPresses, directionalSlot, facingAction, isEditingTarget, isRepeatedButtonEnter, keyboardAction, keyboardEventClaimed } from '../src/keyboard-action.ts';

const origin = { x: 0, z: 0 };
const north = { x: 0, z: -1 };
const far = { id: 'far', point: { x: 0, z: -4 }, reach: 5 };
const east = { id: 'east', point: { x: 1, z: 0 }, reach: 2 };
const near = { id: 'near', point: { x: 1, z: -2 }, reach: 3 };

test('action chooses the nearest eligible fully faced target across rotations', () => {
  assert.equal(facingAction([far, east, near], origin, north), near);
  assert.equal(facingAction([far, near, east], origin, { x: 9, z: 0 }), east);
  assert.equal(facingAction([far, east, near], origin, { x: 0, z: 1 }), undefined);
  assert.equal(facingAction([far, east, near], origin, origin), undefined);
  assert.equal(facingAction([{ ...far, reach: 4 }], origin, north), undefined);
  const underfoot = { id: 'underfoot', point: origin, reach: 1 };
  assert.equal(facingAction([far, underfoot], origin, north), underfoot);
  const tied = { ...near, id: 'alpha', point: { x: -1, z: -2 } };
  for (const targets of [[near, tied], [tied, near]]) assert.equal(facingAction(targets, origin, north), tied);
});

test('preview moves spatially, skips the back half-plane, and has stable ties', () => {
  const center = { id: 'center', point: origin };
  const a = { id: 'a', point: { x: -1, z: -3 } };
  const b = { id: 'b', point: { x: 1, z: -3 } };
  const behind = { id: 'behind', point: { x: 0, z: 1 } };
  const sideways = { id: 'sideways', point: { x: 1, z: -0.1 } };
  const slots = [center, b, behind, a, sideways];
  assert.equal(directionalSlot(slots, center, north), a);
  assert.equal(directionalSlot(slots, center, { x: 0, z: 1 }), behind);
  assert.equal(directionalSlot(slots, center, { x: 1, z: 0 }), sideways);
  assert.equal(directionalSlot(slots, a, { x: -1, z: 0 }), undefined);
});

test('one physical press survives mode transitions and an earlier stopped or blocked event', () => {
  const presses = createPhysicalPresses();
  function enter(repeat: boolean) {
    const event = { code: 'KeyE', repeat };
    presses.observe(event);
    return event;
  }
  const first = enter(false);
  assert.ok(presses.take(first));
  assert.ok(!presses.take(first));
  assert.ok(!presses.take(enter(true)));
  assert.ok(!presses.take(enter(false)));
  presses.release('KeyE');
  enter(false); // An editable widget stopped propagation after capture.
  assert.ok(!presses.take(enter(false)));
  presses.release('KeyE');
  assert.ok(presses.take(enter(false)));
  presses.clear();
  assert.ok(!presses.take(enter(true)));
});

test('held Enter cannot activate a second native button after a focus or mode change', () => {
  const presses = createPhysicalPresses();
  const button = () => ({ closest: (selector: string) => selector === 'button' ? {} : null }) as unknown as EventTarget;
  const enter = (target: EventTarget | null, repeat = false) => {
    const event = { code: 'Enter', key: 'Enter', repeat, target };
    presses.observe(event);
    return isRepeatedButtonEnter(event, presses.take(event));
  };

  assert.equal(enter(button()), false); // The default click can close an overlay.
  assert.equal(enter(button(), true), true); // Focus moved to a new launcher.
  assert.equal(enter(button()), true);
  assert.equal(enter(null, true), false); // The game viewport has no native activation.
  presses.release('Enter');
  assert.equal(enter(button()), false);
});

test('commands respect context and leave Tab, Enter, and Escape to host and native controls', () => {
  assert.deepEqual(keyboardAction('KeyE', 'play'), { type: 'interact' });
  assert.equal(keyboardAction('KeyE', 'blocked'), undefined);
  assert.equal(keyboardAction('KeyE', 'choices'), undefined);
  assert.deepEqual(keyboardAction('KeyE', 'preview'), { type: 'confirm' });
  assert.deepEqual(keyboardAction('KeyR', 'preview'), { type: 'rotate' });
  assert.deepEqual(keyboardAction('KeyX', 'preview'), { type: 'putAway' });
  assert.deepEqual(keyboardAction('KeyW', 'preview'), keyboardAction('ArrowUp', 'preview'));
  for (const key of ['Tab', 'Enter', 'Escape', 'Space']) assert.equal(keyboardAction(key, 'preview'), undefined);
});

test('text controls, native selectors, canceled events, IME and modifiers claim shortcuts', () => {
  const event = { defaultPrevented: false, ctrlKey: false, metaKey: false, altKey: false, isComposing: false, target: null };
  assert.equal(keyboardEventClaimed(event), false);
  for (const flag of ['defaultPrevented', 'ctrlKey', 'metaKey', 'altKey', 'isComposing']) {
    assert.equal(keyboardEventClaimed({ ...event, [flag]: true }), true);
  }
  for (const type of ['input', 'textarea', 'select', '[role="textbox"]', '[contenteditable]:not([contenteditable="false"])']) {
    const target = {
      closest: (selector: string) => selector.includes(type) ? {} : null,
    };
    assert.equal(isEditingTarget(target as unknown as EventTarget), true);
  }
  const button = { closest: () => null };
  assert.equal(isEditingTarget(button as unknown as EventTarget), false);
});
