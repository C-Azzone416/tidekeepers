type Point = Readonly<{ x: number; z: number }>;
type Location = Readonly<{ id: string; point: Point }>;
export type ActionTarget = Location & { reach: number };

// A 60-degree half-angle gives the avatar a forward cone. A target at the
// avatar's exact position is reachable without a meaningful facing angle.
export function facingAction<T extends ActionTarget>(
  targets: readonly T[], position: Point, facing: Point,
): T | undefined {
  const magnitude = Math.hypot(facing.x, facing.z);
  let best: T | undefined;
  let nearest = Infinity;
  for (const target of targets) {
    const x = target.point.x - position.x;
    const z = target.point.z - position.z;
    const distance = Math.hypot(x, z);
    if (distance >= target.reach) continue;
    if (distance > 0 && (!magnitude || x * facing.x + z * facing.z < 0.5 * distance * magnitude)) continue;
    if (!best || distance < nearest || (distance === nearest && target.id < best.id)) {
      best = target;
      nearest = distance;
    }
  }
  return best;
}

// Take the closest spot in the requested half-plane, favoring spots aligned
// with the direction. The caller decides which spots can be inspected.
export function directionalSlot<T extends Location>(
  slots: readonly T[], current: T, direction: Point,
): T | undefined {
  let best: T | undefined;
  let nearest = Infinity;
  for (const slot of slots) {
    if (slot.id === current.id) continue;
    const x = slot.point.x - current.point.x;
    const z = slot.point.z - current.point.z;
    const forward = x * direction.x + z * direction.z;
    if (forward <= 1e-8) continue;
    const score = (x * x + z * z) / forward;
    if (!best || score < nearest || (score === nearest && slot.id < best.id)) {
      best = slot;
      nearest = score;
    }
  }
  return best;
}

// Observe downs before focused controls can stop propagation. Resolve commands
// later, after native widgets and other handlers have had a chance to claim them.
export function createPhysicalPresses() {
  const down = new Set<string>();
  const first = new WeakSet<object>();
  return {
    observe(event: Pick<KeyboardEvent, 'code' | 'repeat'>) {
      if (!event.repeat && !down.has(event.code)) first.add(event);
      down.add(event.code);
    },
    take(event: object) { return first.delete(event); },
    release(code: string) { down.delete(code); },
    clear() { down.clear(); },
  };
}

export function keyboardEventClaimed(event: Pick<KeyboardEvent,
  'defaultPrevented' | 'ctrlKey' | 'metaKey' | 'altKey' | 'isComposing'>) {
  return event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing;
}

export function isEditingTarget(target: EventTarget | null) {
  const element = target as Element | null;
  return !!element?.closest?.(
    'input, textarea, select, [role="textbox"], [role="combobox"], [contenteditable]:not([contenteditable="false"])',
  );
}

// Native buttons get the initial Enter default action. Auto-repeat must
// stay blocked when that action moves focus to a button in another mode.
export function isRepeatedButtonEnter(event: Pick<KeyboardEvent, 'key' | 'target'>, first: boolean) {
  const button = (event.target as Element | null)?.closest?.('button');
  return event.key === 'Enter' && !first && !!button;
}

export const directions = {
  north: { x: 0, z: -1 }, west: { x: -1, z: 0 },
  south: { x: 0, z: 1 }, east: { x: 1, z: 0 },
} satisfies Record<string, Point>;
export type Direction = keyof typeof directions;
export const directionKeys = new Map<string, Direction>([
  ['KeyW', 'north'], ['ArrowUp', 'north'], ['KeyA', 'west'], ['ArrowLeft', 'west'],
  ['KeyS', 'south'], ['ArrowDown', 'south'], ['KeyD', 'east'], ['ArrowRight', 'east'],
]);

export function keyboardAction(code: string, mode: 'play' | 'choices' | 'preview' | 'blocked') {
  if (mode === 'play') return code === 'KeyE' ? { type: 'interact' } as const : undefined;
  if (mode !== 'preview') return;
  if (code === 'KeyE') return { type: 'confirm' } as const;
  if (code === 'KeyR') return { type: 'rotate' } as const;
  if (code === 'KeyX') return { type: 'putAway' } as const;
  const direction = directionKeys.get(code);
  if (direction) return { type: 'move', direction: directions[direction] } as const;
}
