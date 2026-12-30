import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Spherical, Vector3 } from 'three';
import { createLookInput } from '../src/look-input.ts';

const dt = 1 / 60;

function screenX(landmark: Vector3, orbitYaw: number) {
  const camera = new PerspectiveCamera(48, 16 / 9, .04, 700);
  const focus = new Vector3(0, 1.35, 0);
  camera.position.setFromSpherical(new Spherical(5.8, 1.31, orbitYaw)).add(focus);
  camera.lookAt(focus);
  camera.updateMatrixWorld();
  return landmark.clone().project(camera).x;
}

for (const source of ['arrow axis', 'mouse drag', 'touch drag'] as const) {
  test(`horizontal ${source} brings landmarks on either side toward screen center`, () => {
    for (const direction of [-1, 1]) {
      const input = createLookInput();
      const landmark = new Vector3(direction * 2.6, 1.35, -9);
      const before = screenX(landmark, 0);
      const keyboard = source === 'arrow axis';
      if (!keyboard) {
        const id = source === 'mouse drag' ? 1 : 7;
        assert.ok(input.start(id, 100, 100, true, 0, false));
        input.drag(id, 100 + direction * 18, 100);
        input.end(id);
      }
      const { yaw } = input.read(dt, keyboard ? direction : 0, 0);
      const after = screenX(landmark, yaw);
      assert.equal(Math.sign(before), direction);
      assert.ok(Math.abs(after) < Math.abs(before), `${source} turned away from landmark: ${before} → ${after}`);
    }
  });
}
