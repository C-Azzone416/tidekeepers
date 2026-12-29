import assert from 'node:assert/strict';
import test from 'node:test';
import {
  avatarHalfWidth, bounds, maxFrameSeconds, move, obstacles, spawn, walkSpeed,
} from '../src/movement.ts';
import { groundHeight, vertexHeight } from '../src/terrain.ts';

function close(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} differs from ${expected}`);
}

test('idle and zero-time input preserve position', () => {
  assert.deepEqual(move(spawn, { x: 0, z: 0 }, 0.016), spawn);
  assert.deepEqual(move(spawn, { x: 1, z: 0 }, 0), spawn);
});

test('diagonal input has the same speed as cardinal input', () => {
  const elapsed = 0.025;
  const next = move(spawn, { x: 1, z: -1 }, elapsed);
  close(Math.hypot(next.x - spawn.x, next.z - spawn.z), walkSpeed * elapsed);
});

test('ordinary frame rates cover the same distance in open space', () => {
  for (const fps of [30, 60, 120]) {
    let position = spawn;
    for (let frame = 0; frame < fps; frame++) position = move(position, { x: 0, z: -1 }, 1 / fps);
    close(position.z, spawn.z - walkSpeed);
  }
});

test('a stalled frame cannot cause a large jump', () => {
  const next = move(spawn, { x: 0, z: -1 }, 15);
  close(next.z, spawn.z - maxFrameSeconds * walkSpeed);
});

test('obstacle contact clips the avatar edge, allows sliding, and releases on retreat', () => {
  const [block] = obstacles;
  assert.ok(block);
  const contact = block.minX - avatarHalfWidth;
  const start = { x: contact - 0.05, z: 0 };

  const blocked = move(start, { x: 1, z: 0 }, 1);
  close(blocked.x, contact);
  assert.deepEqual(move(blocked, { x: 1, z: 0 }, 0.05), blocked);

  const slide = move(blocked, { x: 1, z: -1 }, 0.05);
  close(slide.x, contact);
  assert.ok(slide.z < blocked.z);
  const retreat = move(slide, { x: -1, z: 0 }, 0.05);
  assert.ok(retreat.x < contact);

  const oppositeContact = block.maxX + avatarHalfWidth;
  const opposite = move({ x: oppositeContact + 0.05, z: 0 }, { x: -1, z: 0 }, 1);
  close(opposite.x, oppositeContact);
});

test('all four boundaries contain the full avatar footprint', () => {
  for (const side of [-1, 1]) {
    const edgeX = side < 0 ? bounds.minX + avatarHalfWidth : bounds.maxX - avatarHalfWidth;
    const edgeZ = side < 0 ? bounds.minZ + avatarHalfWidth : bounds.maxZ - avatarHalfWidth;
    const near = { x: edgeX - side * 0.05, z: edgeZ - side * 0.05 };
    const stopped = move(near, { x: side, z: side }, 1);
    assert.deepEqual(stopped, { x: edgeX, z: edgeZ });
    assert.deepEqual(move(stopped, { x: side, z: side }, 0.05), stopped);
  }
});

test('ground height follows both rendered triangles and agrees at their shared edge', () => {
  const nw = vertexHeight(-3, -2);
  const ne = vertexHeight(-2, -2);
  const sw = vertexHeight(-3, -1);
  const se = vertexHeight(-2, -1);
  close(groundHeight(-2.75, -1.75), nw * 0.5 + ne * 0.25 + sw * 0.25);
  close(groundHeight(-2.25, -1.25), se * 0.5 + ne * 0.25 + sw * 0.25);
  close(groundHeight(-2.5, -1.5), (ne + sw) / 2);
});
