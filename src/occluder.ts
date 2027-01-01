import { BasicDepthPacking, BoxGeometry, Mesh, MeshDepthMaterial, MeshStandardMaterial } from 'three';
import type { CameraPoint } from './orbit-pose.ts';

export function createOccluder(min: CameraPoint, max: CameraPoint) {
  const surface = new MeshStandardMaterial({ color: 0x918a7c, roughness: 1, transparent: true });
  // Three's BasicDepthPacking passes opacity into the alpha-hashed depth
  // shader. With fixed light and geometry the same depth samples survive
  // at the same opacity, so the fade changes coverage without phase flicker.
  const shadow = new MeshDepthMaterial({ depthPacking: BasicDepthPacking, alphaHash: true });
  const mesh = new Mesh(new BoxGeometry(max.x - min.x, max.y - min.y, max.z - min.z), surface);
  mesh.position.set((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
  mesh.customDepthMaterial = shadow;
  mesh.castShadow = mesh.receiveShadow = true;

  function setOpacity(opacity: number) {
    surface.opacity = shadow.opacity = opacity;
    surface.depthWrite = opacity === 1;
    surface.colorWrite = opacity > 0;
    mesh.castShadow = opacity > 0;
  }

  return { mesh, setOpacity };
}
