import { boxEntry } from './camera-visibility.ts';
import { avatarHalfWidth, maxFrameSeconds, obstacles } from './movement.ts';
import type { Point } from './movement.ts';
import type { CameraBox, CameraPoint } from './orbit-pose.ts';
import { groundHeight, terrainSlopeBound } from './terrain.ts';

export type FollowState = Readonly<{ yaw: number }>;

export const cameraFieldOfView = 48;
export const cameraNear = 0.04;
export const initialFollowState: FollowState = { yaw: 0 };
export const rockBoxes = obstacles.map(({ minX, maxX, minZ, maxZ, height, origin }): CameraBox => {
  const floor = origin
    ? groundHeight(origin.x, origin.z)
    : groundHeight((minX + maxX) / 2, (minZ + maxZ) / 2);
  return {
    min: { x: minX, y: floor - 0.6, z: minZ },
    max: { x: maxX, y: floor + height, z: maxZ },
  };
});

function smoothStep(start: number, end: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

function fadeRock(eye: CameraPoint, body: readonly CameraPoint[], rock: CameraBox): number {
  const occludes = (padding: number) => body.some((point) => boxEntry(eye, point, rock, padding) !== undefined);
  const fullyClear = 0.65;
  const fullyFaded = 0.12;
  if (!occludes(fullyClear)) return 1;
  if (occludes(fullyFaded)) return 0;

  // Find the first expanded box that enters the sightline. The continuous
  // clearance band fades the rock before its real surface reaches the avatar.
  let clear = fullyFaded;
  let blocked = fullyClear;
  for (let i = 0; i < 7; i++) {
    const padding = (clear + blocked) / 2;
    if (occludes(padding)) blocked = padding;
    else clear = padding;
  }
  return smoothStep(fullyFaded, fullyClear, (clear + blocked) / 2);
}

export function stepFollow(
  position: Point, travel: Point, elapsed: number, state: FollowState, aspect: number, feetY?: number,
) {
  const dt = Math.max(0, Math.min(maxFrameSeconds, elapsed));
  const speed = Math.hypot(travel.x, travel.z);
  const steering = speed > 1e-6 ? travel.x / speed : 0;
  const turn = (steering * 0.32 - state.yaw) * (1 - Math.exp(-7 * dt));
  const turnLimit = 1.45 * dt;
  const yaw = state.yaw + Math.max(-turnLimit, Math.min(turnLimit, turn));
  const floor = groundHeight(position.x, position.z);
  const offset = (x: number, y: number, z: number): CameraPoint => ({
    x: position.x + x * Math.cos(yaw) - z * Math.sin(yaw),
    y: floor + y,
    z: position.z + x * Math.sin(yaw) + z * Math.cos(yaw),
  });
  const desired = offset(0.65, 2.65, 5.8);
  const aim = offset(0.35, 1.65, -3.2);
  const nearHeight = cameraNear * Math.tan(cameraFieldOfView * Math.PI / 360);
  const radius = 0.035 + Math.hypot(cameraNear, nearHeight, nearHeight * aspect);
  // Lift over a nearby solid progressively, before the near-plane sphere
  // reaches it. This envelope depends on position and has no hand-off point.
  let eyeY = Math.max(desired.y, groundHeight(desired.x, desired.z) + radius * (1 + terrainSlopeBound));
  for (const { min, max } of rockBoxes) {
    const dx = Math.max(min.x - desired.x, 0, desired.x - max.x);
    const dz = Math.max(min.z - desired.z, 0, desired.z - max.z);
    const weight = 1 - smoothStep(radius, radius + 2.6, Math.hypot(dx, dz));
    const lift = Math.max(0, max.y + radius - desired.y) * weight;
    eyeY = Math.max(eyeY, desired.y + lift);
  }
  const eye = { ...desired, y: eyeY };
  const target = { ...aim, y: aim.y + (eyeY - desired.y) * 0.5 };
  const body = [0.32, 0.92, 1.62].map((y) => ({ x: position.x, y: (feetY ?? floor) + y, z: position.z }));
  const rockOpacity = rockBoxes.map((rock) => {
    // The fade clearance band can extend above an otherwise clear platform.
    // Keep it solid when both the avatar over its top and the eye clear it.
    if (feetY !== undefined && feetY >= rock.max.y && eye.y >= rock.max.y
      && position.x > rock.min.x - avatarHalfWidth && position.x < rock.max.x + avatarHalfWidth
      && position.z > rock.min.z - avatarHalfWidth && position.z < rock.max.z + avatarHalfWidth) return 1;
    return fadeRock(eye, body, rock);
  });
  return { eye, target, state: { yaw }, rockOpacity };
}
