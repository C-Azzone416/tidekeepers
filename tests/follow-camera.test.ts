import assert from 'node:assert/strict';
import test from 'node:test';
import { BasicDepthPacking, Box3, MeshDepthMaterial, PerspectiveCamera, Ray, Vector3 } from 'three';
import { cameraFieldOfView, cameraNear, initialFollowState, rockBoxes, stepFollow } from '../src/follow-camera.ts';
import { avatarHalfWidth, avatarHeight, bounds, move, spawn } from '../src/movement.ts';
import { createOccluder } from '../src/occluder.ts';
import { createTraversal, rectangle } from '../src/traversal.ts';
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
    const { rockOpacity } = stepFollow({ x: -4.5, z }, { x: 0, z: 0 }, 1 / 60, initialFollowState, 16 / 9, groundHeight(-4.5, z));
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

test('the three climbable boxes stay opaque beneath the avatar through a second jump', () => {
  const solids = rockBoxes.map(({ min, max }, i) => ({
    id: `rock-${i}`,
    footprint: rectangle({ minX: min.x, maxX: max.x, minZ: min.z, maxZ: max.z }),
    bottom: min.y, top: max.y, climbable: i !== 0,
  }));
  const motor = createTraversal({ bounds, ground: groundHeight, solids: () => solids }, avatarHalfWidth, avatarHeight);
  const dt = 1 / 60;
  const aspect = 16 / 9;
  const cases = [
    { start: { x: 2.3, z: -0.25 }, facing: W, rock: 3 },
    { start: { x: 3.5, z: -2.57 }, facing: W, rock: 1 },
    { start: { x: 4.55, z: 4 }, facing: { x: 1, z: 0 }, rock: 2 },
  ];
  for (const { start, facing, rock } of cases) {
    let player = motor.start(start, facing);
    for (let frame = 0; frame < 40; frame++) player = motor.step(player, idle, facing, frame === 0, dt);
    assert.equal(player.traversal.phase, 'grounded');
    assert.equal(player.traversal.height, rockBoxes[rock]!.max.y);
    const before = stepFollow(player, idle, dt, initialFollowState, aspect);
    assert.equal(before.rockOpacity[rock], 0, 'terrain-relative body samples reproduce the original cut');
    const view = stepFollow(player, idle, dt, initialFollowState, aspect, player.traversal.height);
    assert.equal(view.rockOpacity[rock], 1);
    assert.deepEqual(view.eye, before.eye);
    assert.deepEqual(view.target, before.target);
    const camera = new PerspectiveCamera(cameraFieldOfView, aspect, cameraNear, 1350);
    camera.position.set(view.eye.x, view.eye.y, view.eye.z);
    camera.lookAt(view.target.x, view.target.y, view.target.z);
    camera.updateMatrixWorld();

    for (let frame = 0; frame < 35; frame++) {
      player = motor.step(player, idle, facing, frame === 0, dt);
      if (frame === 0) assert.equal(player.traversal.phase, 'jump');
      const shot = stepFollow(player, idle, dt, initialFollowState, aspect, player.traversal.height);
      assert.equal(shot.rockOpacity[rock], 1);
      assert.deepEqual(shot.eye, view.eye);
      assert.deepEqual(shot.target, view.target);
      for (const offset of [0.05, 1.62]) {
        const sampledBody = new Vector3(player.x, player.traversal.height + offset, player.z).project(camera);
        assert.ok(Math.abs(sampledBody.x) < 1 && Math.abs(sampledBody.y) < 1 && Math.abs(sampledBody.z) < 1,
          `box ${rock}, jump frame ${frame}: body sample outside frame`);
      }
    }
    assert.equal(player.traversal.phase, 'grounded');
  }
});

test('terrain-referenced follow keeps a jumping player framed while a real foreground slab fades', () => {
  const pos = { x: -4.5, z: -2.3 };
  const floor = groundHeight(pos.x, pos.z);
  const motor = createTraversal({ bounds, ground: groundHeight, solids: () => [] }, avatarHalfWidth, avatarHeight);
  let player = motor.start(pos);
  const dt = 1 / 60;
  const aspect = 16 / 9;
  const base = stepFollow(player, idle, dt, initialFollowState, aspect, floor);
  const camera = new PerspectiveCamera(cameraFieldOfView, aspect, cameraNear, 1350);
  camera.position.set(base.eye.x, base.eye.y, base.eye.z);
  camera.lookAt(base.target.x, base.target.y, base.target.z);
  camera.updateMatrixWorld();
  const slab = rockBoxes[0]!;
  const box = new Box3(new Vector3(slab.min.x, slab.min.y, slab.min.z),
    new Vector3(slab.max.x, slab.max.y, slab.max.z));
  let reachedMidair = false;
  for (let frame = 0; frame < 35; frame++) {
    player = motor.step(player, idle, W, frame === 0, dt);
    const shot = stepFollow(player, idle, dt, initialFollowState, aspect, player.traversal.height);
    assert.deepEqual(shot.eye, base.eye);
    assert.deepEqual(shot.target, base.target);
    for (const offset of [0.05, 1.62]) {
      const projected = new Vector3(player.x, player.traversal.height + offset, player.z).project(camera);
      assert.ok(Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1);
    }
    if (player.traversal.height > floor + 0.35) {
      reachedMidair = true;
      const foot = new Vector3(player.x, player.traversal.height + 0.32, player.z);
      const segment = foot.clone().sub(camera.position);
      const hit = new Ray(camera.position, segment.clone().normalize()).intersectBox(box, new Vector3());
      assert.ok(hit && hit.distanceTo(camera.position) < segment.length());
      assert.equal(shot.rockOpacity[0], 0);
    }
  }
  assert.ok(reachedMidair);
});
