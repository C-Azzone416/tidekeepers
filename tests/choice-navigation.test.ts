import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bindChoiceNavigation, choiceCommand } from '../src/choice-navigation.ts';
import { createPhysicalPresses } from '../src/keyboard-action.ts';

function key(code: string, overrides: Partial<KeyboardEvent> = {}) {
  const event = {
    code, shiftKey: false, target: null, defaultPrevented: false, ctrlKey: false,
    metaKey: false, altKey: false, isComposing: false, repeat: false,
    preventDefault() { event.defaultPrevented = true; },
    ...overrides,
  };
  return event as unknown as KeyboardEvent;
}

test('game keys map to list commands while preview directions and E can stay spatial', () => {
  for (const code of ['KeyW', 'KeyA', 'ArrowUp', 'ArrowLeft']) assert.equal(choiceCommand(key(code)), 'previous');
  for (const code of ['KeyS', 'KeyD', 'ArrowDown', 'ArrowRight', 'Tab']) assert.equal(choiceCommand(key(code)), 'next');
  assert.equal(choiceCommand(key('Tab', { shiftKey: true })), 'previous');
  for (const code of ['KeyE', 'Enter', 'NumpadEnter']) assert.equal(choiceCommand(key(code)), 'activate');
  const preview = { spatial: true, selectWithE: false };
  for (const code of ['ArrowRight', 'KeyA', 'KeyE', 'KeyR', 'KeyX', 'Escape', 'Space']) {
    assert.equal(choiceCommand(key(code), preview), undefined);
  }
  assert.equal(choiceCommand(key('Enter'), preview), 'activate');
  assert.equal(choiceCommand(key('Tab'), preview), 'next');
});

test('text editing, composition, modified and claimed events pass through', () => {
  const target = { closest: () => ({}) } as unknown as EventTarget;
  for (const overrides of [{ target }, { defaultPrevented: true }, { ctrlKey: true },
    { metaKey: true }, { altKey: true }, { isComposing: true }]) {
    for (const code of ['KeyE', 'Tab', 'Enter', 'ArrowLeft']) {
      const event = key(code, overrides);
      assert.equal(choiceCommand(event), undefined);
      assert.equal(event.defaultPrevented, overrides.defaultPrevented ?? false);
    }
  }
});

function fakeButton(id: string) {
  return {
    dataset: { navId: id },
    active: false, hidden: false, disabled: false, cssHidden: false,
    tabIndex: 0, focused: 0, clicked: 0,
    matches() { return this.disabled; },
    closest(selector: string) { return selector.startsWith('button') || this.hidden ? this : null; },
    getClientRects() { return { length: this.cssHidden ? 0 : 1 }; },
    classList: { toggle(_name: string, _active: boolean) {} },
    focus() { this.focused++; },
    click() { this.clicked++; },
  };
}

test('highlights and focuses the first button, wraps, skips unavailable buttons and activates each action', (t) => {
  Object.defineProperty(globalThis, 'getComputedStyle', { configurable: true, value: () => ({ visibility: 'visible' }) });
  t.after(() => Reflect.deleteProperty(globalThis, 'getComputedStyle'));
  const first = fakeButton('first');
  const second = fakeButton('second');
  const disabled = fakeButton('disabled');
  const hidden = fakeButton('hidden');
  const cssHidden = fakeButton('css-hidden');
  const close = fakeButton('close');
  const buttons = [first, second, disabled, hidden, cssHidden, close];
  for (const button of buttons) button.classList.toggle = (_, active) => { button.active = active; };
  disabled.disabled = true;
  hidden.hidden = true;
  cssHidden.cssHidden = true;
  const root = {
    querySelectorAll: () => buttons,
    addEventListener() {},
  } as unknown as HTMLElement;
  const navigation = bindChoiceNavigation(root);
  navigation.reset();
  assert.equal(first.focused, 1);
  assert.equal(first.active, true);
  assert.deepEqual(buttons.map(({ tabIndex }) => tabIndex), [0, -1, -1, -1, -1, -1]);

  navigation.handle(key('Tab', { shiftKey: true }), true);
  assert.equal(close.active, true);
  navigation.handle(key('Enter'), true);
  navigation.handle(key('Tab'), true);
  assert.equal(first.active, true);
  navigation.handle(key('KeyE'), true);
  navigation.handle(key('ArrowDown'), true);
  navigation.handle(key('Enter'), true);
  assert.deepEqual(buttons.map(({ clicked }) => clicked), [1, 1, 0, 0, 0, 1]);

  navigation.reset('second');
  assert.equal(second.active, true);
  second.disabled = true;
  navigation.refresh();
  assert.equal(close.active, true);
  navigation.reset('missing');
  assert.equal(first.active, true);

  const presses = createPhysicalPresses();
  for (const code of ['KeyE', 'Enter']) {
    const opening = key(code);
    presses.observe(opening);
    assert.equal(presses.take(opening), true);
    navigation.reset('close');
    const held = key(code, { repeat: true });
    presses.observe(held);
    assert.equal(navigation.handle(held, presses.take(held)), true);
    assert.equal(held.defaultPrevented, true);
    presses.release(code);
  }
  assert.equal(close.clicked, 1);
});
