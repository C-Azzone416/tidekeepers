// Feed identical seeded inputs to two checkouts and require identical results.
// node compare-behaviour.mjs <old checkout> <new checkout> <camera|traversal|input> [seconds] [seed]
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [oldRoot, newRoot, part, seconds = '20', seedText = '1'] = process.argv.slice(2);
const load = (file) => Promise.all([oldRoot, newRoot].map((root) => import(pathToFileURL(resolve(root, 'src', file)).href)));
let seed = Number(seedText);
function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (min, max) => min + (max - min) * random();
const pick = (items) => items[Math.floor(random() * items.length)];
const seen = {};
const count = (name) => { seen[name] = (seen[name] ?? 0) + 1; };
const until = Date.now() + Number(seconds) * 1000;

async function camera() {
  const [a, b] = await load('camera-visibility.ts');
  const [fa, fb] = await load('follow-camera.ts');
  const grid = () => pick([between(-4, 4), Math.round(between(-4, 4))]);
  const point = () => ({ x: grid(), y: grid(), z: grid() });
  while (Date.now() < until) {
    for (let i = 0; i < 500; i++) {
      const p = point(), q = point();
      const box = {
        min: { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), z: Math.min(p.z, q.z) },
        max: { x: Math.max(p.x, q.x), y: Math.max(p.y, q.y), z: Math.max(p.z, q.z) },
      };
      const from = point(), to = random() < .1 ? from : point();
      const hit = a.intersectsCameraBounds(from, to, box);
      assert.equal(b.intersectsCameraBounds(from, to, box), hit);
      count(hit ? 'segment hit' : 'segment miss');
    }
    let position = { x: between(-9.7, 9.7), z: between(-9.7, 9.7) };
    let state = fa.initialFollowState;
    for (let i = 0; i < 300; i++) {
      const travel = { x: between(-.07, .07), z: between(-.07, .07) };
      position = { x: Math.max(-9.7, Math.min(9.7, position.x + travel.x)), z: Math.max(-9.7, Math.min(9.7, position.z + travel.z)) };
      const args = [position, travel, pick([0, 1 / 120, 1 / 60, .2]), state, pick([.6, 16 / 9, 3]), pick([undefined, between(0, 5)])];
      const expected = fa.stepFollow(...args);
      assert.deepStrictEqual(fb.stepFollow(...args), expected);
      for (const opacity of expected.rockOpacity) count(opacity === 1 ? 'rock solid' : opacity === 0 ? 'rock hidden' : 'rock fading');
      state = expected.state;
    }
  }
}

async function traversal() {
  const [a, b] = await load('traversal.ts');
  while (Date.now() < until) {
    const solids = Array.from({ length: 1 + Math.floor(random() * 6) }, (_, i) => {
      const x = between(-3, 3), z = between(-3, 3), w = between(.3, 1.6), d = between(.3, 1.6);
      const bottom = pick([-.2, -.2, between(0, 2.2)]), top = bottom + between(.3, 2);
      const box = a.rectangle({ minX: x - w, maxX: x + w, minZ: z - d, maxZ: z + d });
      const footprint = random() < .4 ? a.convexFootprint(Array.from({ length: 7 }, () => ({ x: between(x - w, x + w), z: between(z - d, z + d) }))) : box;
      const slope = between(-1.5, 1.5), limit = between(.2, 1.2), sign = Math.sign(slope) || 1;
      const inside = (p) => Math.abs(p.x - x) <= w && Math.abs(p.z - z) <= d;
      const surfaceAt = random() < .45 ? (p) => inside(p)
        ? { height: top - Math.abs(slope) * (sign * (p.x - x) + w) / 2, standable: Math.abs(slope) < limit, downhill: { x: sign, z: 0 } } : undefined : undefined;
      return { id: `s${i}`, footprint, bottom, top, climbable: random() < .8, ...(surfaceAt ? { surfaceAt } : {}) };
    });
    const hole = { x: between(-3, 3), z: between(-3, 3) };
    const world = {
      bounds: { minX: -4, maxX: 4, minZ: -4, maxZ: 4 },
      ground: pick([() => 0, (x, z) => .15 * Math.sin(x) * Math.cos(z)]),
      solids: pick([() => solids, () => [...solids]]),
      ...(random() < .3 ? { canOccupy: (p) => Math.hypot(p.x - hole.x, p.z - hole.z) > .5 } : {}),
    };
    const [ea, eb] = [a, b].map((module) => module.createTraversal(world, .3, 1.7));
    const from = { x: between(-3.7, 3.7), z: between(-3.7, 3.7) };
    let p = ea.start(from);
    assert.deepStrictEqual(eb.start(from), p);
    let facing = { x: 1, z: 0 };
    for (let i = 0; i < 400; i++) {
      if (random() < .05) facing = pick([{ x: 0, z: 0 }, { x: between(-1, 1), z: between(-1, 1) }, { x: pick([-1, 1]), z: 0 }, { x: 0, z: pick([-1, 1]) }]);
      const dt = pick([1 / 120, 1 / 60, .05]);
      const args = [p, { x: facing.x * 4 * dt, z: facing.z * 4 * dt }, facing, random() < .15, dt];
      const next = ea.step(...args);
      assert.deepStrictEqual(eb.step(...args), next);
      if (next.traversal.phase !== p.traversal.phase) count(`to ${next.traversal.phase}`);
      if (next.climb?.clearance > next.climb?.top) count('climb over a higher lip');
      if (next.traversal.phase === 'fall' && next.verticalSpeed === 0) count('slope contact');
      p = next;
    }
  }
}

async function input() {
  const [a, b] = await load('keyboard-action.ts');
  const [ta, tb] = await load('traversal-input.ts');
  const codes = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'KeyE', 'KeyR', 'KeyX', 'Space', 'Enter', 'Tab', 'Escape', 'KeyQ'];
  for (const code of codes) {
    for (const mode of ['play', 'choices', 'preview', 'blocked']) {
      assert.deepStrictEqual(b.keyboardAction(code, mode), a.keyboardAction(code, mode));
      count('action');
    }
    for (let bits = 0; bits < 32; bits++) {
      for (const target of [null, {}, { closest: () => null }, { closest: () => ({}) }]) {
        const [defaultPrevented, ctrlKey, metaKey, altKey, isComposing] = [1, 2, 4, 8, 16].map((bit) => !!(bits & bit));
        const event = { code, defaultPrevented, ctrlKey, metaKey, altKey, isComposing, target };
        assert.equal(tb.isGameplayAction(event), ta.isGameplayAction(event));
        count('claim');
      }
    }
  }
}

await { camera, traversal, input }[part]();
console.log(`${part}: identical`, JSON.stringify(seen));
