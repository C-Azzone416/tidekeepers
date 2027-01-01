import assert from 'node:assert/strict';
import test from 'node:test';
import { cameraShellOpacities, intersectsCameraBounds } from '../src/camera-visibility.ts';
import { bindChoiceNavigation } from '../src/choice-navigation.ts';
import { facingAction, keyboardAction } from '../src/keyboard-action.ts';
import { stepOrbitPose } from '../src/orbit-pose.ts';
import { bindTraversalButton } from '../src/traversal-button.ts';

const origin = { x: 0, z: 0 };
const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} differs from ${expected}`);

test('Given a target at the edge of reach or view, When facing it, Then only targets inside both limits count', () => {
  const at = (x: number, z: number, reach = 2) => [{ id: 'one', point: { x, z }, reach }];
  const north = { x: 0, z: -1 };
  assert.equal(facingAction(at(0, -2), origin, north), undefined, 'the reach limit itself is too far');
  assert.ok(facingAction(at(0, -1.99), origin, north));
  const spread = (degrees: number) => at(Math.sin(degrees * Math.PI / 180), -Math.cos(degrees * Math.PI / 180));
  assert.ok(facingAction(spread(59), origin, north));
  assert.ok(facingAction(spread(-59), origin, north));
  assert.equal(facingAction(spread(61), origin, north), undefined);
  assert.ok(facingAction(spread(59), origin, { x: 0, z: -0.01 }), 'the facing length does not matter');
});

test('Given placement mode, When pressing each direction key, Then it moves the matching way only there', () => {
  const expected = {
    KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
  };
  for (const [code, [x, z]] of Object.entries(expected)) {
    assert.deepEqual(keyboardAction(code, 'preview'), { type: 'move', direction: { x, z } });
    for (const mode of ['play', 'choices', 'blocked'] as const) assert.equal(keyboardAction(code, mode), undefined);
  }
});

test('Given a list, When a button is focused or clicked directly, Then it becomes the active one without moving focus', (t) => {
  Object.defineProperty(globalThis, 'getComputedStyle', { configurable: true, value: () => ({ visibility: 'visible' }) });
  t.after(() => Reflect.deleteProperty(globalThis, 'getComputedStyle'));
  const button = (navId: string, disabled = false) => {
    const self = {
      dataset: { navId }, tabIndex: -2, active: false, focused: 0, clicked: 0,
      classList: { toggle: (_: string, on: boolean) => { self.active = on; } },
      matches: () => disabled,
      closest: (selector: string) => selector.startsWith('button') ? self : null,
      getClientRects: () => [{}],
      focus: () => { self.focused++; },
      click: () => { self.clicked++; },
    };
    return self;
  };
  const buttons = [button('a'), button('b'), button('c', true)];
  const listeners = new Map<string, (event: unknown) => void>();
  let changes = 0;
  const navigation = bindChoiceNavigation({
    querySelectorAll: () => buttons,
    contains: () => true,
    addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
  } as unknown as HTMLElement, () => { changes++; });
  navigation.reset();
  for (const [type, index] of [['focusin', 1], ['click', 0]] as const) {
    changes = 0;
    listeners.get(type)!({ target: buttons[index] });
    assert.deepEqual(buttons.map(({ active }) => active), [index === 0, index === 1, false]);
    assert.deepEqual(buttons.map(({ tabIndex }) => tabIndex), [index === 0 ? 0 : -1, index === 1 ? 0 : -1, -1]);
    assert.equal(changes, 1);
    listeners.get(type)!({ target: buttons[index] });
    assert.equal(changes, 1, 'the active button does not change again');
  }
  listeners.get('click')!({ target: buttons[2] });
  listeners.get('click')!({ target: null });
  assert.equal(buttons[0]!.active, true, 'unavailable buttons are ignored');
  assert.deepEqual(buttons.map(({ focused }) => focused), [1, 0, 0]);
});

test('Given a touch release, When a click follows later, elsewhere or from another device, Then it still counts', () => {
  for (const click of [
    { timeStamp: 1500, clientX: 10, clientY: 10 }, { timeStamp: 1100, clientX: 13, clientY: 10 },
    { timeStamp: 1100, clientX: 10, clientY: 13 }, { timeStamp: 1100, clientX: 10, clientY: 10, pointerType: 'mouse' },
  ]) {
    const listeners = new Map<string, (event: unknown) => void>();
    let actions = 0;
    bindTraversalButton({
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
      setPointerCapture() {},
      getBoundingClientRect: () => ({ left: 0, right: 20, top: 0, bottom: 20 }),
    } as unknown as HTMLButtonElement, () => { actions++; });
    const touch = { pointerType: 'touch', pointerId: 1, button: 0, clientX: 10, clientY: 10, timeStamp: 1000 };
    listeners.get('pointerdown')!(touch);
    listeners.get('pointerup')!(touch);
    assert.equal(actions, 1);
    listeners.get('click')!({ detail: 1, ...click });
    assert.equal(actions, 2, JSON.stringify(click));
  }
});

test('Given segments around a box, When testing them, Then a hit needs the box before the far end', () => {
  const box = { min: { x: 1, y: 0, z: -1 }, max: { x: 2, y: 2, z: 1 } };
  const from = { x: 0, y: 1, z: 0 };
  const hits = (x: number, y = 1, z = 0) => intersectsCameraBounds(from, { x, y, z }, box);
  assert.equal(hits(3), true);
  assert.equal(hits(1.5), true);
  assert.equal(hits(1), false, 'only touching the near face with the far end is clear');
  assert.equal(hits(-3), false);
  assert.equal(hits(3, 9), false);
  assert.equal(intersectsCameraBounds({ x: 1.5, y: 1, z: 0 }, { x: 9, y: 1, z: 0 }, box), true);
  assert.equal(intersectsCameraBounds({ x: 0, y: 3, z: 0 }, { x: 3, y: 3, z: 0 }, box), false, 'level above the box');
});

test('Given a hidden wall that is now clear, When time passes, Then it returns fully over 0.18 seconds', () => {
  const far = { min: { x: 90, y: 0, z: 90 }, max: { x: 91, y: 1, z: 91 } };
  const wall = { bounds: far, contains: () => true, intersects: () => true };
  const opacity = (elapsed: number, previous?: number[]) => cameraShellOpacities(
    { eye: { x: 0, y: 1, z: 5 }, target: { x: 0, y: 1, z: 0 } }, { x: 0, y: 0, z: 0 },
    { near: 0.04, aspect: 1, fieldOfView: 48 }, [wall], elapsed, previous)[0]!;
  close(opacity(0.09, [0]), 0.5);
  close(opacity(0.18, [0]), 1);
  assert.equal(opacity(5, [0.5]), 1);
  assert.equal(opacity(-1, [0.5]), 0.5);
  assert.equal(opacity(0), 1);
});

test('Given an eye lifted over a ridge, When the ridge is gone, Then the camera settles without jumping', () => {
  const orbit = { yaw: 0, pitch: 0.26, distance: 6 };
  const projection = { near: 0.04, aspect: 16 / 9, fieldOfView: 48 };
  const step = (ground: () => number, previous?: ReturnType<typeof stepOrbitPose>['state'], supportY = 0) =>
    stepOrbitPose({ ...origin, feetY: 0, supportY }, orbit, projection, { ground, slopeBound: 1 }, 1 / 60, previous);
  const lifted = step(() => 2);
  assert.ok(lifted.correction > 1);
  let view = lifted;
  for (let i = 0; i < 240; i++) {
    const next = step(() => 0, view.state);
    const fall = view.eye.y - next.eye.y;
    assert.ok(fall >= 0 && fall <= 2.5 / 60 + 1e-9, 'the release is limited to 2.5 m per second');
    view = next;
  }
  assert.ok(view.correction < 1e-3);

  const raised = step(() => 0, view.state, 1);
  assert.ok(raised.state.ground > view.state.ground && raised.state.ground < 1, 'a step in the ground is eased');
  close(step(() => 0, view.state, 5).state.ground, 5 - 0.72 * Math.exp(-11 / 60));
});
