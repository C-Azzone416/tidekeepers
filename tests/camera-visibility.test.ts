import assert from 'node:assert/strict';
import test from 'node:test';
import { cameraShellOpacities, intersectsCameraBounds } from '../src/camera-visibility.ts';
import type { CameraShell } from '../src/camera-visibility.ts';

const box = (x: number, z: number) => ({
  min: { x: x - .4, y: 0, z: z - .4 },
  max: { x: x + .4, y: 3, z: z + .4 },
});
const solid = (bounds: ReturnType<typeof box>): CameraShell => ({
  bounds,
  contains: (eye) => intersectsCameraBounds(eye, eye, bounds),
  intersects: (from, to) => intersectsCameraBounds(from, to, bounds),
});
const target = { x: 0, y: 1, z: 0 };
const feet = { ...target, y: 0 };
const projection = { near: .04, aspect: 16/9, fieldOfView: 48 };
const view = { eye: { x: 0, y: 1, z: 5 }, target };

test('cuts whole shells inside the eye, between eye and actor, and at the near plane', () => {
  assert.deepEqual(cameraShellOpacities(view, feet, projection, [
    solid(box(0, 5)), solid(box(0, 3)), solid(box(0, 4.58)), solid(box(0, -1)),
  ], 0), [0, 0, 0, 1]);
});

test('broad bounds alone leave empty spaces beside a roof or shed opaque', () => {
  const roof = solid(box(0, 2));
  const shed = solid(box(2, 4));
  const shell = {
    bounds: { min: roof.bounds.min, max: shed.bounds.max },
    contains: (eye: typeof target) => roof.contains(eye) || shed.contains(eye),
    intersects: (from: typeof target, to: typeof target) => roof.intersects(from, to) || shed.intersects(from, to),
  };
  assert.deepEqual(cameraShellOpacities(view, feet, projection, [shell], 0), [0]);
  const clear = { eye: { x: 1, y: 1, z: 5 }, target: { ...target, x: 1 } };
  assert.deepEqual(cameraShellOpacities(clear, { ...feet, x: 1 }, projection, [shell], 0), [1]);
});

test('clear views restore monotonically, with immediate cuts on re-entry', () => {
  const shells = [solid(box(0, 2))];
  const clear = { eye: { x: 0, y: 1, z: -5 }, target };
  let opacity = cameraShellOpacities(view, feet, projection, shells, 0);
  for (let i = 0; i < 12; i++) {
    const next = cameraShellOpacities(clear, feet, projection, shells, 1/60, opacity);
    assert.ok(next[0]! >= opacity[0]!);
    opacity = next;
  }
  assert.deepEqual(opacity, [1]);
  assert.deepEqual(cameraShellOpacities(view, feet, projection, shells, 1/60, opacity), [0]);
});
