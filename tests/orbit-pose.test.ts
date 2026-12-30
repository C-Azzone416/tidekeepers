import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { createLookInput } from '../src/look-input.ts';
import { stepOrbitPose } from '../src/orbit-pose.ts';
import type { OrbitPoseState } from '../src/orbit-pose.ts';

const avatar = { x:0,z:0 };
const orbit = { yaw:0,pitch:Math.atan2(1.55,5.8),distance:Math.hypot(1.55,5.8) };
const projection = { near:.04,aspect:16/9,fieldOfView:48 };
const flat = () => 0;
const length = (a: { x:number;y:number;z:number }) => Math.hypot(a.x,a.y-1.1,a.z);

function cameraAt(pose: Pick<ReturnType<typeof stepOrbitPose>, 'eye' | 'target'>) {
  const camera = new PerspectiveCamera(projection.fieldOfView,projection.aspect,projection.near,700);
  camera.position.set(pose.eye.x,pose.eye.y,pose.eye.z);
  camera.lookAt(pose.target.x,pose.target.y,pose.target.z);
  camera.updateMatrixWorld();
  return camera;
}

const close = (actual:number,expected:number) => assert.ok(Math.abs(actual-expected)<1e-8);

test('a full orbit preserves true radius, view pitch and body framing', () => {
  const surface = { ground: flat, slopeBound: 1 };
  for (const rate of [30,60,120]) {
    let state: OrbitPoseState | undefined;
    let initial: {radius:number; aimY:number; x:number; y:number} | undefined;
    for(let frame=0;frame<=4*rate;frame++) {
      const view=stepOrbitPose(avatar,{ ...orbit,yaw:frame/(4*rate)*Math.PI*2 },projection,surface,1/rate,state);
      state=view.state;
      const camera=cameraAt(view);
      const direction=camera.getWorldDirection(new Vector3());
      const body=new Vector3(0,.92,0).project(camera);
      const result={radius:length(view.eye),aimY:direction.y,x:body.x,y:body.y};
      initial??=result;
      close(view.correction,0);
      close(result.radius,initial.radius);
      close(result.aimY,initial.aimY);
      close(result.x,initial.x);
      close(result.y,initial.y);
    }
  }
});

test('terrain and water clear every near-plane corner, including at low orbit pitch', () => {
  const surface = {
    ground: (x: number, z: number) => Math.max(-2, 2.5 - Math.abs(z - 5) - Math.abs(x)),
    slopeBound: Math.SQRT2,
    waterLevel: 0,
  };
  let state: OrbitPoseState | undefined;
  for (let frame = 0; frame <= 240; frame++) {
    const yaw = frame / 240 * Math.PI * 2;
    const view = stepOrbitPose(avatar, { ...orbit, yaw, pitch: .0524 }, projection, surface, 1/60, state);
    state = view.state;
    const camera = cameraAt(view);
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      const near = new Vector3(x, y, -1).unproject(camera);
      assert.ok(near.y > Math.max(surface.ground(near.x, near.z), 0));
    }
  }
});

test('visual feet follow an airborne actor while the nominal orbit stays on stable support', () => {
  const surface = { ground: flat, slopeBound: 0 };
  const grounded = stepOrbitPose({ ...avatar, feetY: 4, supportY: 4 }, orbit, projection, surface, 0);
  const jumping = stepOrbitPose({ ...avatar, feetY: 5.4, supportY: 4 }, orbit, projection, surface, 1/60, grounded.state);
  assert.deepEqual(jumping.eye, grounded.eye);
  assert.deepEqual(jumping.target, grounded.target);
  close(jumping.eye.y, 4 + 2.65);
});

test('sideways pointer noise cannot add tilt, while deliberate tilt and invert still work', () => {
  for (const invert of [false,true]) {
    const input=createLookInput();
    if(invert) input.invertTilt();
    assert.ok(input.start(1,0,0,true,0,false));
    let yaw=0;
    for(let i=1;i<=40;i++) {
      input.drag(1,i*6,i*.45);
      const delta=input.read(1/60,0,0);
      yaw+=delta.yaw;
      close(delta.pitch,0);
    }
    assert.ok(yaw<-.5);
    let pitch=0;
    for(let i=1;i<=24;i++) {
      input.drag(1,240,18+i*2);
      pitch+=input.read(1/60,0,0).pitch;
    }
    assert.ok(invert ? pitch<-.08 : pitch>.08);
  }
});

test('low-speed vertical and coherent shallow diagonal drags retain their full tilt', () => {
  for (const invert of [false,true]) {
    for (const [dx,dy] of [[0,.5],[4,1]] as const) {
      const look=createLookInput();
      if (invert) look.invertTilt();
      assert.ok(look.start(1,0,0,true,0,false));
      let pitch=0;
      for(let i=1;i<=24;i++) {
        look.drag(1,dx*i,dy*i);
        pitch+=look.read(1/60,0,0).pitch;
      }
      close(pitch,(invert ? -1 : 1)*24*dy*.00335);
    }
  }
});

test('horizontal reversals suppress jitter and mid-drag tilt never releases buffered noise', () => {
  const look=createLookInput();
  assert.ok(look.start(1,0,0,true,0,false));
  let x=0;
  let y=0;
  for(let i=1;i<=40;i++) {
    x+=i%2 ? 6:-6;
    y+=.45;
    look.drag(1,x,y);
    close(look.read(1/60,0,0).pitch,0);
  }
  let vertical=0;
  for(let i=1;i<=24;i++) {
    y+=.5;
    look.drag(1,x,y);
    const delta=look.read(1/60,0,0).pitch;
    assert.ok(delta>=0 && delta<=.5*.00335+1e-10);
    vertical+=delta;
  }
  assert.ok(vertical>.018);
});

test('zero-net vertical spikes during a horizontal drag do not ratchet the pitch', () => {
  const input=createLookInput();
  assert.ok(input.start(1,0,0,true,0,false));
  let x=0;
  for(let cycle=0;cycle<8;cycle++) for(const y of [2,1.5,1,.5,0]) {
    x+=3;
    input.drag(1,x,y);
    const delta=input.read(1/60,0,0);
    assert.ok(delta.yaw<0);
    close(delta.pitch,0);
  }
});

test('after confirmed tilt the signed return stroke cancels the outbound movement', () => {
  const input=createLookInput();
  assert.ok(input.start(1,0,0,true,0,false));
  let pitch=0;
  let x=0;
  for(const y of [1,2,3,2.5,2,1.5,1,.5,0]) {
    x+=2;
    input.drag(1,x,y);
    pitch+=input.read(1/60,0,0).pitch;
  }
  close(pitch,0);
});
