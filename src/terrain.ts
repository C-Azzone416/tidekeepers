import { bounds } from './movement.ts';

export const terrainRadius = 20;

export const terrainSlopeBound = 3;

export function vertexHeight(x: number, z: number): number {
  const outside = Math.max(0, x - bounds.maxX, bounds.minX - x, z - bounds.maxZ, bounds.minZ - z);
  const shelf = 1.25 + 0.16 * Math.sin(x * 0.41) * Math.cos(z * 0.31);
  const hill = 1.55 * Math.exp(-((x + 5) ** 2 + (z + 4) ** 2) / 17);
  return shelf + hill - Math.min(outside, 2) * 1.45 - Math.max(0, outside - 2) * 0.18;
}

// Match the mesh triangles: each cell is split between its east and south corners.
export function groundHeight(x: number, z: number): number {
  const clampedX = Math.max(-terrainRadius, Math.min(terrainRadius, x));
  const clampedZ = Math.max(-terrainRadius, Math.min(terrainRadius, z));
  const west = Math.min(terrainRadius - 1, Math.floor(clampedX));
  const north = Math.min(terrainRadius - 1, Math.floor(clampedZ));
  const u = clampedX - west;
  const v = clampedZ - north;
  const east = vertexHeight(west + 1, north);
  const south = vertexHeight(west, north + 1);
  if (u + v <= 1) {
    return vertexHeight(west, north) * (1 - u - v) + east * u + south * v;
  }
  return vertexHeight(west + 1, north + 1) * (u + v - 1) + east * (1 - v) + south * (1 - u);
}
