import {
  BufferGeometry, CapsuleGeometry, Color, DirectionalLight, Float32BufferAttribute,
  HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, NeutralToneMapping,
  PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, SRGBColorSpace, WebGLRenderer,
} from 'three';
import { cameraFieldOfView, cameraNear, initialFollowState, rockBoxes, stepFollow } from './follow-camera';
import { avatarHalfWidth, avatarHeight, bounds } from './movement';
import type { Point } from './movement';
import { createTraversal, rectangle } from './traversal';
import type { PlayerState } from './traversal';
import { createOccluder } from './occluder';
import { groundHeight, terrainRadius, vertexHeight } from './terrain';

function createTerrain() {
  const size = terrainRadius * 2 + 1;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let z = -terrainRadius; z <= terrainRadius; z++) {
    for (let x = -terrainRadius; x <= terrainRadius; x++) {
      positions.push(x, vertexHeight(x, z), z);
      if (x < terrainRadius && z < terrainRadius) {
        const nw = (z + terrainRadius) * size + x + terrainRadius;
        indices.push(nw, nw + size, nw + 1, nw + 1, nw + size, nw + size + 1);
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: 0x78975d, roughness: 1 }));
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

export function createScene(viewport: HTMLElement) {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.domElement.setAttribute('aria-label', 'Third-person camera test scene');
  viewport.append(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color(0xb9e1f2);
  const sun = new DirectionalLight(0xffedce, 2.25);
  sun.position.set(-15, 19, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 0.5, far: 55 });
  sun.shadow.normalBias = 0.045;
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun, new HemisphereLight(0xd1edff, 0xb8a174, 1.18), createTerrain());

  const water = new Mesh(new PlaneGeometry(2000, 2000), new MeshBasicMaterial({ color: 0x3279a0 }));
  water.rotation.x = -Math.PI / 2;
  scene.add(water);

  const occluders = rockBoxes.map(({ min, max }) => createOccluder(min, max));
  for (const { mesh } of occluders) scene.add(mesh);

  const solids = rockBoxes.map(({ min, max }, i) => ({
    id: `rock-${i}`, footprint: rectangle({ minX: min.x, maxX: max.x, minZ: min.z, maxZ: max.z }),
    bottom: min.y, top: max.y, climbable: i !== 0,
  }));
  const traversal = createTraversal({ bounds, ground: groundHeight, solids: () => solids }, avatarHalfWidth, avatarHeight);

  const avatar = new Mesh(
    new CapsuleGeometry(avatarHalfWidth, avatarHeight - 2 * avatarHalfWidth, 8, 16),
    new MeshStandardMaterial({ color: 0xc25732, roughness: 0.9 }),
  );
  avatar.castShadow = avatar.receiveShadow = true;
  scene.add(avatar);

  const follow = new PerspectiveCamera(cameraFieldOfView, 1, cameraNear, 1350);
  let state = initialFollowState;
  let drawn: number[] = [];

  function resize() {
    const { clientWidth: width, clientHeight: height } = viewport;
    if (!width || !height) return;
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(width, height, false);
    follow.aspect = width / height;
    follow.updateProjectionMatrix();
    drawn = [];
  }

  // A browser may drop the image of a hidden page, so draw again on return.
  const redraw = () => { drawn = []; };
  document.addEventListener('visibilitychange', redraw);
  window.addEventListener('pageshow', redraw);

  function render(position: PlayerState, travel: Point, elapsed: number) {
    if (renderer.getPixelRatio() !== window.devicePixelRatio) resize();
    const { x, z, traversal: { height } } = position;
    const { eye, target, state: next, rockOpacity } = stepFollow(position, travel, elapsed, state, follow.aspect, height);
    state = next;
    // Everything that moves or fades. The canvas keeps its last image, so an
    // unchanged frame needs no drawing. Resizing clears the canvas and this list.
    const frame = [x, height, z, eye.x, eye.y, eye.z, target.x, target.y, target.z, ...rockOpacity];
    if (frame.every((value, index) => value === drawn[index])) return;
    drawn = frame;
    avatar.position.set(x, height + avatarHeight / 2 - 0.035, z);
    occluders.forEach(({ setOpacity }, index) => setOpacity(rockOpacity[index] ?? 1));
    follow.position.set(eye.x, eye.y, eye.z);
    follow.lookAt(target.x, target.y, target.z);
    renderer.render(scene, follow);
  }

  return { resize, render, traversal };
}
