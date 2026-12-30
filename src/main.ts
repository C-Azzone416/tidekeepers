import { bindTraversalButton } from './traversal-button';
import { isGameplayAction } from './traversal-input';
import { maxFrameSeconds, spawn, walkSpeed } from './movement';
import type { Point } from './movement';
import { createScene } from './scene';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('Missing #app element');

app.innerHTML = `
  <div class="viewport"></div>
  <header class="toolbar">
    <h1>Tidekeepers</h1>
    <p class="keys">WASD or arrows to move · Space to jump or climb</p>
  </header>
  <div class="direction-pad" role="group" aria-label="Hold to move">
    <button type="button" data-direction="north" aria-label="Move north">↑</button>
    <button type="button" data-direction="west" aria-label="Move west">←</button>
    <button type="button" data-direction="south" aria-label="Move south">↓</button>
    <button type="button" data-direction="east" aria-label="Move east">→</button>
    <button type="button" data-traverse>Jump / climb</button>
  </div>
  <p class="message" role="status" hidden></p>
`;

const viewport = app.querySelector<HTMLElement>('.viewport')!;
const message = app.querySelector<HTMLElement>('.message')!;
const directions = {
  north: { x: 0, z: -1 }, west: { x: -1, z: 0 },
  south: { x: 0, z: 1 }, east: { x: 1, z: 0 },
} satisfies Record<string, Point>;
type Direction = keyof typeof directions;
const bindings = new Map<string, Direction>([
  ['KeyW', 'north'], ['ArrowUp', 'north'], ['KeyA', 'west'], ['ArrowLeft', 'west'],
  ['KeyS', 'south'], ['ArrowDown', 'south'], ['KeyD', 'east'], ['ArrowRight', 'east'],
]);

function start() {
  const view = createScene(viewport);
  let action = false;
  bindTraversalButton(app!.querySelector<HTMLButtonElement>('[data-traverse]')!, () => { action = true; });
  const keys = new Map<string, Direction>();
  const pointers = new Map<number, Direction>();

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isGameplayAction(event)) {
      event.preventDefault();
      if (!event.repeat) action = true;
    }
    const direction = bindings.get(event.code);
    if (direction) {
      event.preventDefault();
      keys.set(event.code, direction);
    }
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));

  for (const button of app!.querySelectorAll<HTMLButtonElement>('[data-direction]')) {
    const direction = button.dataset.direction as Direction;
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, direction);
    });
    for (const eventName of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      button.addEventListener(eventName, (event) => pointers.delete(event.pointerId));
    }
  }

  let position = view.traversal.start(spawn);
  let previous: number | undefined;
  let frameId = 0;

  function clearInput() {
    action = false;
    keys.clear();
    pointers.clear();
    previous = undefined;
  }
  window.addEventListener('blur', clearInput);
  document.addEventListener('visibilitychange', clearInput);

  view.resize();
  const resize = new ResizeObserver(view.resize);
  resize.observe(viewport);
  viewport.querySelector('canvas')!.addEventListener('webglcontextlost', () => {
    cancelAnimationFrame(frameId);
    resize.disconnect();
    showError('The graphics context was lost. Reload to restart the prototype.');
  });

  function frame(now: number) {
    const active = new Set([...keys.values(), ...pointers.values()]);
    let x = 0;
    let z = 0;
    for (const direction of active) {
      x += directions[direction].x;
      z += directions[direction].z;
    }
    const elapsed = (now - (previous ?? now)) / 1000;
    const dt = Math.min(maxFrameSeconds, elapsed);
    const scale = dt * walkSpeed / Math.max(1, Math.hypot(x, z));
    const next = dt > 0 ? view.traversal.step(position, { x: x * scale, z: z * scale }, { x, z }, action, dt) : position;
    if (dt > 0) action = false;
    view.render(next, { x: next.x - position.x, z: next.z - position.z }, elapsed);
    position = next;
    previous = now;
    frameId = requestAnimationFrame(frame);
  }

  frameId = requestAnimationFrame(frame);
}

function showError(text: string) {
  message.textContent = text;
  message.hidden = false;
}

try {
  start();
} catch (error) {
  console.error(error);
  showError('The coastal scene could not start. Check WebGL 2 and reload.');
}
