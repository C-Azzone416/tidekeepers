import { isEditingTarget, keyboardEventClaimed } from './keyboard-action.ts';

const previousKeys = new Set(['KeyW', 'KeyA', 'ArrowUp', 'ArrowLeft']);
const nextKeys = new Set(['KeyS', 'KeyD', 'ArrowDown', 'ArrowRight']);

export function choiceCommand(event: Pick<KeyboardEvent,
  'code' | 'shiftKey' | 'target' | 'defaultPrevented' | 'ctrlKey' | 'metaKey' | 'altKey' | 'isComposing'>,
  { spatial = false, selectWithE = true } = {},
) {
  if (keyboardEventClaimed(event) || isEditingTarget(event.target)) return;
  if (event.code === 'Tab') return event.shiftKey ? 'previous' : 'next';
  if (event.shiftKey) return;
  if (event.code === 'Enter' || event.code === 'NumpadEnter' || (selectWithE && event.code === 'KeyE')) {
    return 'activate';
  }
  if (spatial) return;
  if (previousKeys.has(event.code)) return 'previous';
  if (nextKeys.has(event.code)) return 'next';
}

export function bindChoiceNavigation(root: HTMLElement, onChange = () => {}) {
  let activeId: string | undefined;
  let activeIndex = 0;
  const buttons = () => [...root.querySelectorAll<HTMLButtonElement>('button[data-nav-id]')];
  const available = (button: HTMLButtonElement) =>
    !button.matches(':disabled, [aria-disabled="true"]')
    && !button.closest('[hidden], [inert], [aria-hidden="true"]')
    && button.getClientRects().length > 0
    && getComputedStyle(button).visibility === 'visible';

  function update(step = 0, focus = true) {
    const all = buttons();
    const enabled = all.filter(available);
    const current = enabled.findIndex((button) => button.dataset.navId === activeId);
    const fallback = enabled.find((button) => all.indexOf(button) >= activeIndex) ?? enabled.at(-1);
    const active = step && enabled.length
      ? enabled[(current < 0 ? (step > 0 ? 0 : enabled.length - 1)
        : (current + step + enabled.length) % enabled.length)]
      : enabled[current] ?? fallback;
    activeId = active?.dataset.navId;
    activeIndex = active ? all.indexOf(active) : 0;
    for (const button of all) {
      button.classList.toggle('is-active', button === active);
      button.tabIndex = button === active ? 0 : -1;
    }
    if (focus) active?.focus();
    onChange();
    return active;
  }

  function followTarget(event: Event) {
    const button = (event.target as Element | null)?.closest?.<HTMLButtonElement>('button[data-nav-id]');
    if (!button || !root.contains(button) || button.dataset.navId === activeId || !available(button)) return;
    activeId = button.dataset.navId;
    update(0, false);
  }
  root.addEventListener('focusin', followTarget);
  root.addEventListener('click', followTarget, true);

  return {
    reset(preferred?: string) {
      activeId = preferred;
      activeIndex = 0;
      update();
    },
    refresh() { update(); },
    handle(event: KeyboardEvent, first: boolean, options?: Parameters<typeof choiceCommand>[1]) {
      const command = choiceCommand(event, options);
      if (!command) return false;
      event.preventDefault();
      if (!first) return true;
      if (command === 'activate') update()?.click();
      else update(command === 'next' ? 1 : -1);
      return true;
    },
  };
}
