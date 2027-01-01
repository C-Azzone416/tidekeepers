// CPU time and garbage per simulated frame, without a browser.
// node --expose-gc frame-cpu.mjs <checkout> ; prints the median of 15 runs.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = (file) => import(pathToFileURL(resolve(process.argv[2], 'src', file)).href);
const { createTraversal, rectangle } = await load('traversal.ts');
const { stepFollow, rockBoxes, initialFollowState } = await load('follow-camera.ts');
const { groundHeight } = await load('terrain.ts');
const { bounds } = await load('movement.ts');
const median = (v) => v.toSorted((a, b) => a - b)[v.length >> 1];
function scenario(name, solids, frames, limit) {
  const times = [], bytes = [];
  for (let run = -5; run < 15; run++) {
    const engine = createTraversal({ bounds: limit, ground: groundHeight, solids: () => solids }, .3, 1.7);
    let p = engine.start({ x: 0, z: 4 }), camera = initialFollowState;
    globalThis.gc?.();
    const heap = process.memoryUsage().heapUsed, start = performance.now();
    for (let i = 0; i < frames; i++) {
      const angle = Math.floor(i / 90) * 2.4, x = Math.cos(angle), z = Math.sin(angle);
      const next = engine.step(p, { x: x / 15, z: z / 15 }, { x, z }, i % 45 === 0, 1 / 60);
      camera = stepFollow(next, { x: next.x - p.x, z: next.z - p.z }, 1 / 60, camera, 16 / 9, next.traversal.height).state;
      p = next;
    }
    if (run < 0) continue;
    times.push((performance.now() - start) * 1000 / frames);
    bytes.push((process.memoryUsage().heapUsed - heap) / frames);
  }
  console.log(`${name}: ${median(times).toFixed(2)} us/frame, ${Math.round(median(bytes))} heap bytes/frame`);
}
const demo = rockBoxes.map(({ min, max }, i) => ({ id: `r${i}`, footprint: rectangle({ minX: min.x, maxX: max.x, minZ: min.z, maxZ: max.z }), bottom: min.y, top: max.y, climbable: i !== 0 }));
scenario('demo scene', demo, 2000, bounds);
const many = Array.from({ length: 400 }, (_, i) => {
  const x = -38 + (i % 20) * 4, z = -38 + Math.floor(i / 20) * 4, top = 1.2 + (i % 5) * .5;
  return { id: `s${i}`, footprint: rectangle({ minX: x, maxX: x + 1.5, minZ: z, maxZ: z + 1.5 }), bottom: -.2, top: top + 1, climbable: i % 3 !== 0,
    ...(i % 2 ? { surfaceAt: (p) => p.x >= x && p.x <= x + 1.5 && p.z >= z && p.z <= z + 1.5 ? { height: top + p.x - x, standable: false, downhill: { x: -1, z: 0 } } : undefined } : {}) };
});
scenario('400 solids', many, 1000, { minX: -40, maxX: 40, minZ: -40, maxZ: 40 });
