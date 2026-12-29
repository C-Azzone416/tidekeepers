import assert from 'node:assert/strict';
import test from 'node:test';
import { BasicDepthPacking, Box3, MeshDepthMaterial, PerspectiveCamera, Ray, Vector3 } from 'three';
import { cameraFieldOfView, cameraNear, initialFollowState, rockBoxes, stepFollow } from '../src/follow-camera.ts';
import { avatarHalfWidth, move, spawn } from '../src/movement.ts';
import { createOccluder } from '../src/occluder.ts';
import { groundHeight, terrainRadius, terrainSlopeBound, vertexHeight } from '../src/terrain.ts';

test('reload produces the documented comparison pose', () => {
  const floor = groundHeight(spawn.x, spawn.z);
  const { eye, target, state, rockOpacity } = stepFollow(spawn, { x: 0, z: 0 }, 0, initialFollowState, 16 / 9);
  assert.deepEqual(state, initialFollowState);
  assert.ok(rockOpacity.every((opacity) => opacity === 1));
  assert.deepEqual(eye, { x: 0.65, y: floor + 2.65, z: 9.8 });
  assert.deepEqual(target, { x: 0.35, y: floor + 1.65, z: 4 - 3.2 });
});

test('terrain clearance bound covers every rendered triangle', () => {
  for (let z = -terrainRadius; z < terrainRadius; z++) {
    for (let x = -terrainRadius; x < terrainRadius; x++) {
      const nw = vertexHeight(x, z);
      const ne = vertexHeight(x + 1, z);
      const sw = vertexHeight(x, z + 1);
      const se = vertexHeight(x + 1, z + 1);
      assert.ok(Math.max(Math.hypot(ne - nw, sw - nw), Math.hypot(se - sw, se - ne)) <= terrainSlopeBound);
    }
  }
});

test('the slab and its shadow fade together and recover without swapping materials', () => {
  const rock = rockBoxes[0]!;
  const { mesh, setOpacity } = createOccluder(rock.min, rock.max);
  const shadow = mesh.customDepthMaterial;
  assert.ok(shadow instanceof MeshDepthMaterial);
  assert.equal(shadow.depthPacking, BasicDepthPacking);
  assert.equal(shadow.alphaHash, true);
  const version = shadow.version;
  const stages = [
    { z: -9, expected: 'opaque' },
    { z: -7.9, expected: 'partial' },
    { z: -2.3, expected: 'invisible' },
    { z: -7.9, expected: 'partial' },
    { z: -9, expected: 'opaque' },
  ];
  for (const { z, expected } of stages) {
    const { rockOpacity } = stepFollow({ x: -4.5, z }, { x: 0, z: 0 }, 1 / 60, initialFollowState, 16 / 9);
    const opacity = rockOpacity[0]!;
    if (expected === 'opaque') assert.equal(opacity, 1);
    else if (expected === 'invisible') assert.equal(opacity, 0);
    else assert.ok(opacity > 0 && opacity < 1);
    setOpacity(opacity);
    assert.equal(mesh.material.opacity, opacity);
    assert.equal(mesh.material.depthWrite, opacity === 1);
    assert.equal(mesh.material.colorWrite, opacity > 0);
    assert.equal(mesh.castShadow, opacity > 0);
    assert.equal(mesh.customDepthMaterial, shadow);
    assert.equal(shadow.opacity, opacity);
    assert.equal(shadow.version, version);
  }
  assert.deepEqual(move({ x: -4.5, z: -2.3 }, { x: 0, z: 1 }, 1 / 60), { x: -4.5, z: -2.3 });
});

test('side reversal eases through centre and settles without swinging behind travel', () => {
  const stopped = { x: 0, z: 0 };
  let state = initialFollowState;
  for (let i = 0; i < 60; i++) state = stepFollow(spawn, { x: 1, z: 0 }, 1 / 60, state, 16 / 9).state;
  assert.ok(state.yaw > 0.31 && state.yaw < 0.32);
  const reversed = stepFollow(spawn, { x: -1, z: 0 }, 1 / 60, state, 16 / 9).state;
  assert.ok(reversed.yaw > 0 && reversed.yaw < state.yaw);
  state = reversed;
  for (let i = 0; i < 60; i++) state = stepFollow(spawn, stopped, 1 / 60, state, 16 / 9).state;
  assert.ok(Math.abs(state.yaw) < 0.001);
});

const W = { x: 0, z: -1 };
const A = { x: -1, z: 0 };
const S = { x: 0, z: 1 };
const SD = { x: 1, z: 1 };
const idle = { x: 0, z: 0 };
const routes = [
  { name: 'slab approach and retreat', moves: [[W, 1.2], [A, 1.2], [W, 0.7], [A, 0.45], [S, 0.5], [W, 1.7], [idle, 0.5]] },
  { name: 'cardinal', moves: [[W, 2.5], [A, 1.4], [S, 1.5]] },
  { name: 'diagonal', moves: [[W, 2.5], [A, 2], [SD, 1.5]] },
  { name: 'diagonal with release', moves: [[W, 2.5], [idle, 1 / 60], [A, 2], [idle, 1 / 60], [SD, 1.5]] },
] as const;

for (const { name, moves } of routes) {
  test(`${name} keeps a continuous clear view at 30, 60 and 120 fps`, () => {
    const boxes = rockBoxes.map(({ min, max }) =>
      new Box3(new Vector3(min.x, min.y, min.z), new Vector3(max.x, max.y, max.z)));
    for (const fps of [30, 60, 120]) {
      for (const aspect of [0.5, 16 / 9, 32 / 9]) {
        const camera = new PerspectiveCamera(cameraFieldOfView, aspect, cameraNear, 1350);
        let position = spawn;
        let state = initialFollowState;
        let previous: { eye: Vector3; direction: Vector3 } | undefined;
        let sawFade = false;
        let slabOpacity = 1;
        for (const [intent, seconds] of moves) {
          for (let i = 0; i < Math.round(seconds * fps); i++) {
            const next = move(position, intent, 1 / fps);
            const travel = { x: next.x - position.x, z: next.z - position.z };
            const view = stepFollow(next, travel, 1 / fps, state, camera.aspect);
            const label = `${fps} fps, ${aspect.toFixed(2)}, (${next.x.toFixed(2)}, ${next.z.toFixed(2)})`;
            camera.position.set(view.eye.x, view.eye.y, view.eye.z);
            camera.lookAt(view.target.x, view.target.y, view.target.z);
            camera.updateMatrixWorld();
            const floor = groundHeight(next.x, next.z);
            const direction = camera.getWorldDirection(new Vector3());
            if (previous) {
              assert.ok(previous.eye.distanceTo(camera.position) <= 15 / fps, `eye jumped: ${label}`);
              assert.ok(previous.direction.angleTo(direction) <= (115 * Math.PI / 180) / fps, `view cut: ${label}`);
            }
            previous = { eye: camera.position.clone(), direction };
            slabOpacity = view.rockOpacity[0]!;
            sawFade ||= slabOpacity === 0;

            assert.ok(Math.hypot(view.eye.x - next.x, view.eye.z - next.z) > avatarHalfWidth, label);
            const horizon = camera.position.clone().add(new Vector3(direction.x, 0, direction.z).multiplyScalar(100));
            assert.ok(Math.abs(horizon.project(camera).y) < 1, label);
            for (const y of [floor + 0.37, floor + 0.92, floor + 1.6]) {
              const point = new Vector3(next.x, y, next.z);
              const projected = point.clone().project(camera);
              assert.ok(Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1 && Math.abs(projected.z) < 1, label);
              const distance = point.distanceTo(camera.position);
              const ray = new Ray(camera.position, point.clone().sub(camera.position).normalize());
              for (const [index, box] of boxes.entries()) {
                const hit = ray.intersectBox(box, new Vector3());
                assert.ok(!hit || hit.distanceTo(camera.position) >= distance || view.rockOpacity[index] === 0, label);
              }
              for (let sample = 1; sample < 20; sample++) {
                const probe = camera.position.clone().lerp(point, sample / 20);
                assert.ok(probe.y > groundHeight(probe.x, probe.z), label);
              }
            }

            // Test the actual oriented near plane against all solids, even faded ones.
            assert.ok(!boxes.some((box) => box.containsPoint(camera.position)), label);
            for (const x of [-1, 0, 1]) {
              for (const y of [-1, 0, 1]) {
                const near = new Vector3(x, y, -1).unproject(camera);
                assert.ok(near.y > groundHeight(near.x, near.z), label);
                assert.ok(!boxes.some((box) => box.containsPoint(near)), label);
              }
            }
            position = next;
            state = view.state;
          }
        }
        assert.ok(sawFade);
        if (name === 'slab approach and retreat') assert.equal(slabOpacity, 1);
      }
    }
  });
}
