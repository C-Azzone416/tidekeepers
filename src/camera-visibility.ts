import type { CameraBox, CameraPoint } from './orbit-pose.ts';

/** All probes use world coordinates. The shell can include multiple roof or wall meshes. */
export type CameraShell = Readonly<{
  bounds: CameraBox;
  contains(eye: CameraPoint): boolean;
  intersects(from: CameraPoint, to: CameraPoint): boolean;
}>;

type CameraView = Readonly<{ eye: CameraPoint; target: CameraPoint }>;
type Projection = Readonly<{ near: number; fieldOfView: number; aspect: number }>;
const axes = ['x', 'y', 'z'] as const;

/** How far along the segment it enters the padded box, or undefined when it misses. */
export function boxEntry(from: CameraPoint, to: CameraPoint, box: CameraBox, padding = 0) {
  let start = 0;
  let end = 1;
  for (const axis of axes) {
    const travel = to[axis] - from[axis];
    const low = box.min[axis] - padding - from[axis];
    const high = box.max[axis] + padding - from[axis];
    if (travel === 0) {
      if (low > 0 || high < 0) return;
      continue;
    }
    start = Math.max(start, Math.min(low / travel, high / travel));
    end = Math.min(end, Math.max(low / travel, high / travel));
    if (start > end) return;
  }
  return start;
}

export function intersectsCameraBounds(from: CameraPoint, to: CameraPoint, box: CameraBox) {
  return (boxEntry(from, to, box) ?? 1) < 1;
}

export function cameraShellOpacities(
  view: CameraView,
  feet: CameraPoint,
  projection: Projection,
  shells: readonly CameraShell[],
  elapsed: number,
  previous?: readonly number[],
) {
  const { eye, target } = view;
  const x = target.x - eye.x, y = target.y - eye.y, z = target.z - eye.z;
  const horizontal = Math.hypot(x, z);
  const length = Math.hypot(horizontal, y);
  const rightX = z / horizontal, rightZ = -x / horizontal;
  const nearHeight = projection.near * Math.tan(projection.fieldOfView * Math.PI / 360);
  const nearWidth = nearHeight * projection.aspect;
  const probes: CameraPoint[] = [];
  // Probe the clipping plane as well as the actor. A wall can cross a near
  // corner before it reaches the actor, including on the camera's back side.
  for (const h of [-1, 0, 1]) {
    for (const v of [-1, 0, 1]) {
      probes.push({
        x: eye.x + x / length * projection.near + rightX * h * nearWidth - x / horizontal * y / length * v * nearHeight,
        y: eye.y + y / length * projection.near + horizontal / length * v * nearHeight,
        z: eye.z + z / length * projection.near + rightZ * h * nearWidth - z / horizontal * y / length * v * nearHeight,
      });
    }
  }
  for (const height of [.32, .92, 1.62]) {
    for (const side of [-.23, 0, .23]) {
      probes.push({
        x: feet.x + side * rightX,
        y: feet.y + height,
        z: feet.z + side * rightZ,
      });
    }
  }

  const recoverySeconds = .18;
  return shells.map((shell, index) => {
    // A zero-length segment is a containment check on the broad bounds.
    if (intersectsCameraBounds(eye, eye, shell.bounds) && shell.contains(eye)) return 0;
    if (probes.some((point) => intersectsCameraBounds(eye, point, shell.bounds) && shell.intersects(eye, point))) return 0;
    const prior = previous?.[index] ?? 1;
    return Math.min(1, prior + Math.max(0, elapsed) / recoverySeconds);
  });
}
