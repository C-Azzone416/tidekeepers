export type LookDelta = Readonly<{ yaw: number; pitch: number; zoom: number }>;

export const turnSpeeds = [0.7, 1, 1.45] as const;
export const turnLabels = ['Slow', 'Standard', 'Fast'] as const;
const limit = (value: number, max: number) => Math.max(-max, Math.min(max, value));

function pendingLook() { return { horizontal: 0, vertical: 0, zoom: 0 }; }

export function createLookInput() {
  let pointer: {
    id: number; x: number; y: number;
    recentX: number; recentY: number;
    tentativeTilt: number; tilting: boolean; levelTravel: number; startedLevel: boolean;
    pending: ReturnType<typeof pendingLook>;
  } | undefined;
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
      pointer = {
        id, x, y, recentX: 0, recentY: 0, tentativeTilt: 0,
        tilting: false, levelTravel: 0, startedLevel: false, pending: pendingLook(),
      };
      return true;
    },
    drag(id: number, x: number, y: number) {
      if (pointer?.id !== id) return;
      const { pending } = pointer;
      const dx = x - pointer.x;
      const dy = y - pointer.y;
      pointer.recentX = pointer.recentX * .58 + Math.abs(dx);
      pointer.recentY = pointer.recentY * .58 + dy;
      pending.horizontal = limit(pending.horizontal + dx, 260);
      // One oblique spike is weak evidence of intent. Require coherent
      // signed motion before beginning tilt, unless it is clearly vertical.
      // Once engaged, accept return strokes as well as the opening stroke.
      const coherent = Math.abs(pointer.recentY) >= pointer.recentX * .20 &&
        Math.sign(pointer.recentY) === Math.sign(dy) && dy !== 0 &&
        Math.abs(dy) >= Math.abs(dx) * .20;
      let tilt = 0;
      if (pointer.tilting) {
        tilt = dy;
        pointer.levelTravel = coherent ? 0 : pointer.levelTravel + Math.abs(dx);
        if (pointer.levelTravel >= 12) {
          pointer.tilting = false;
          pointer.startedLevel = true;
          pointer.levelTravel = 0;
        }
      } else if (coherent) {
        const obvious = pointer.recentX < .01 || (Math.abs(dy) >= 3 && Math.abs(dy) >= Math.abs(dx) * .55);
        const agrees = pointer.tentativeTilt !== 0 && Math.sign(pointer.tentativeTilt) === Math.sign(dy);
        if (obvious || agrees) {
          tilt = dy + (agrees && !pointer.startedLevel ? pointer.tentativeTilt : 0);
          pointer.tentativeTilt = 0;
          pointer.tilting = true;
        } else {
          pointer.tentativeTilt = dy;
        }
      } else {
        pointer.tentativeTilt = 0;
        if (dx !== 0) pointer.startedLevel = true;
      }
      pending.vertical = limit(pending.vertical + tilt, 220);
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
