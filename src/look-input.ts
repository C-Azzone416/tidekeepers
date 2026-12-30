export type LookDelta = Readonly<{ yaw: number; pitch: number; zoom: number }>;

export const turnSpeeds = [0.7, 1, 1.45] as const;
export const turnLabels = ['Slow', 'Standard', 'Fast'] as const;
const limit = (value: number, max: number) => Math.max(-max, Math.min(max, value));

function pendingLook() { return { horizontal: 0, vertical: 0, zoom: 0 }; }

export function createLookInput() {
  let pointer: { id: number; x: number; y: number; recentX: number; recentY: number; pending: ReturnType<typeof pendingLook> } | undefined;
  let accepted = pendingLook();
  let speedIndex = 1;
  let inverted = false;

  function drain(axis: keyof typeof accepted, max: number) {
    const ready = limit(accepted[axis], max);
    accepted[axis] -= ready;
    if (!pointer) return ready;
    const current = limit(ready + limit(pointer.pending[axis], max), max) - ready;
    pointer.pending[axis] -= current;
    return ready + current;
  }

  return {
    get speedLabel() { return turnLabels[speedIndex]; },
    get inverted() { return inverted; },
    get pointerId() { return pointer?.id; },
    cycleSpeed() { speedIndex = (speedIndex + 1) % turnSpeeds.length; },
    invertTilt() { inverted = !inverted; },
    resetSettings() { speedIndex = 1; inverted = false; },
    start(id: number, x: number, y: number, onCanvas: boolean, button: number, blocked: boolean) {
      if (!onCanvas || button !== 0 || blocked || pointer) return false;
      pointer = { id, x, y, recentX: 0, recentY: 0, pending: pendingLook() };
      return true;
    },
    drag(id: number, x: number, y: number) {
      if (pointer?.id !== id) return;
      const { pending } = pointer;
      const dx = x - pointer.x;
      const dy = y - pointer.y;
      pointer.recentX = pointer.recentX * .58 + dx;
      pointer.recentY = pointer.recentY * .58 + dy;
      pending.horizontal = limit(pending.horizontal + dx, 260);
      // Ignore vertical noise in predominantly sideways drags, but allow
      // deliberate diagonal tilt or a change of direction mid-gesture.
      if (Math.abs(pointer.recentY) >= Math.max(1.5, Math.abs(pointer.recentX) * .35) &&
        Math.abs(dy) >= Math.abs(dx) * .24) {
        pending.vertical = limit(pending.vertical + dy, 220);
      }
      pointer.x = x;
      pointer.y = y;
    },
    end(id: number) {
      if (pointer?.id !== id) return;
      accepted.horizontal = limit(accepted.horizontal + pointer.pending.horizontal, 260);
      accepted.vertical = limit(accepted.vertical + pointer.pending.vertical, 220);
      accepted.zoom = limit(accepted.zoom + pointer.pending.zoom, 1.8);
      pointer = undefined;
    },
    cancel(id: number) {
      if (pointer?.id === id) pointer = undefined;
    },
    scroll(pixels: number) {
      const queue = pointer?.pending ?? accepted;
      queue.zoom = limit(queue.zoom + limit(pixels * .004, .6), 1.8);
    },
    clear() {
      pointer = undefined;
      accepted = pendingLook();
    },
    read(dt: number, yawAxis: number, pitchAxis: number): LookDelta {
      const sensitivity = turnSpeeds[speedIndex] ?? 1;
      const dx = drain('horizontal', dt * 420);
      const dy = drain('vertical', dt * 360);
      const horizontal = limit(sensitivity * (dx * .0038 + yawAxis * 1.65 * dt), dt * 2.45);
      return {
        // Positive input looks to screen right, which orbits the eye left.
        yaw: horizontal === 0 ? 0 : -horizontal,
        pitch: (inverted ? -1 : 1) * limit(sensitivity * (dy * .00335 + pitchAxis * .84 * dt), dt * 1.85),
        zoom: drain('zoom', dt * 5.4),
      };
    },
  };
}
