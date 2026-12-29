export type Point = Readonly<{ x: number; z: number }>;
export type Footprint = Readonly<{ minX: number; maxX: number; minZ: number; maxZ: number }>;

export const bounds: Footprint = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };
export const spawn: Point = { x: 0, z: 4 };
export const avatarHalfWidth = 0.3;
export const avatarHeight = 1.7;
export const walkSpeed = 4;
export const maxFrameSeconds = 0.05;

export const obstacles: readonly (Footprint & { height: number; origin?: Point })[] = [
  { minX: -6, maxX: -3, minZ: -2, maxZ: 1, height: 2.45 },
  { minX: 2, maxX: 5, minZ: -5, maxZ: -3, height: 1.25 },
  { minX: 5, maxX: 7, minZ: 3, maxZ: 5, height: 1.55 },
  { minX: 1.8, maxX: 2.8, minZ: -1.49, maxZ: -0.74, height: 0.6, origin: { x: 2.3, z: -1.1 } },
];

function sweepAxis(
  position: Point, delta: number, along: keyof Point, across: keyof Point,
  min: number, max: number,
): number {
  const start = position[along];
  const cross = position[across];
  let end = Math.max(min + avatarHalfWidth, Math.min(max - avatarHalfWidth, start + delta));
  for (const obstacle of obstacles) {
    const lo = (along === 'x' ? obstacle.minX : obstacle.minZ) - avatarHalfWidth;
    const hi = (along === 'x' ? obstacle.maxX : obstacle.maxZ) + avatarHalfWidth;
    const crossLo = (across === 'x' ? obstacle.minX : obstacle.minZ) - avatarHalfWidth;
    const crossHi = (across === 'x' ? obstacle.maxX : obstacle.maxZ) + avatarHalfWidth;
    if (cross <= crossLo || cross >= crossHi) continue;
    if (start <= lo && end > lo) end = lo;
    if (start >= hi && end < hi) end = hi;
  }
  return end;
}

export function move(position: Point, intent: Point, elapsedSeconds: number): Point {
  const distance = walkSpeed * Math.min(maxFrameSeconds, Math.max(0, elapsedSeconds));
  const scale = distance / Math.max(1, Math.hypot(intent.x, intent.z));
  const x = sweepAxis(position, intent.x * scale, 'x', 'z', bounds.minX, bounds.maxX);
  const z = sweepAxis({ x, z: position.z }, intent.z * scale, 'z', 'x', bounds.minZ, bounds.maxZ);
  return { x, z };
}
