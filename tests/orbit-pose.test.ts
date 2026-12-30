import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, PerspectiveCamera, Vector3 } from 'three';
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

test('nearby solids that miss the eye path preserve true radius, view pitch and body framing', () => {
  const surface = { ground: flat,slopeBound:1,
    solids:[{ min:{x:1.3,y:0,z:1.5},max:{x:2.6,y:5.3,z:3.1} }] };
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

test('a crossing avoids the wall, keeps the body framed and settles once the path clears', () => {
  const solid={ min:{x:2.1,y:0,z:4.3},max:{x:3.7,y:4.4,z:5.8} };
  const box=new Box3(new Vector3(solid.min.x,solid.min.y,solid.min.z),new Vector3(solid.max.x,solid.max.y,solid.max.z));
  const surface={ ground:flat,slopeBound:1,solids:[solid] };
  for(const rate of [30,60,120]) {
    let state: OrbitPoseState | undefined;
    let prior: Vector3 | undefined;
    let maxCorrection=0;
    for(let i=0;i<=3*rate;i++) {
      const view=stepOrbitPose(avatar,{ ...orbit,yaw:Math.min(i/rate,1.2) },projection,surface,1/rate,state);
      state=view.state;
      maxCorrection=Math.max(maxCorrection,view.correction);
      const camera=cameraAt(view);
      const body=new Vector3(0,.92,0).project(camera);
      assert.ok(Math.abs(body.y)<.94 && Math.abs(body.x)<.9);
      for(const x of [-1,1]) for(const y of [-1,1]) {
        const near=new Vector3(x,y,-1).unproject(camera);
        assert.ok(!box.containsPoint(near) && near.y>0);
      }
      if(prior) {
        const position=camera.position;
        assert.ok(prior.distanceTo(position)<.30*60/rate);
        for(const t of [.25,.5,.75]) assert.ok(!box.containsPoint(prior.clone().lerp(position,t)));
      }
      prior=camera.position.clone();
      if(i===3*rate) assert.ok(view.correction<.01);
    }
    assert.ok(maxCorrection>.3);
  }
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

test('the moving orbit catches up promptly after a wall instead of carrying the old heading', () => {
  const solid={ min:{x:0,y:0,z:-7},max:{x:4,y:5,z:-2} };
  const box=new Box3(new Vector3(solid.min.x,solid.min.y,solid.min.z),new Vector3(solid.max.x,solid.max.y,solid.max.z));
  const surface={ ground:flat,slopeBound:1,solids:[solid] };
  const dt=1/60;
  for (const stop of [140,200,240]) {
    let player={ x:0,z:0 };
    let state: OrbitPoseState | undefined;
    let prior: Vector3 | undefined;
    let yaw=0;
    for(let i=0;i<=stop+60;i++) {
      if(i&&i<=stop) {
        yaw=i*Math.PI*2/240;
        player={
          x:player.x+.065*(-Math.sin(yaw)+.25*Math.cos(yaw)),
          z:player.z+.065*(-Math.cos(yaw)-.25*Math.sin(yaw)),
        };
      }
      const request={ ...orbit,yaw };
      const pose=stepOrbitPose(player,request,projection,surface,i?dt:0,state);
      state=pose.state;
      const camera=cameraAt(pose);
      for(const x of [-1,1]) for(const y of [-1,1]) {
        const near=new Vector3(x,y,-1).unproject(camera);
        assert.ok(!box.containsPoint(near) && near.y>0);
      }
      if(prior) {
        assert.ok(prior.distanceTo(camera.position)<.28,`eye step at frame ${i}`);
        for(const t of [.25,.5,.75]) assert.ok(!box.containsPoint(prior.clone().lerp(camera.position,t)));
      }
      prior=camera.position.clone();
      if (i>=140) {
        const fresh=stepOrbitPose(player,request,projection,surface,0);
        close(fresh.correction,0);
        const headingError=Math.abs(Math.atan2(
          Math.sin(Math.atan2(pose.eye.x-player.x,pose.eye.z-player.z)-Math.atan2(fresh.eye.x-player.x,fresh.eye.z-player.z)),
          Math.cos(Math.atan2(pose.eye.x-player.x,pose.eye.z-player.z)-Math.atan2(fresh.eye.x-player.x,fresh.eye.z-player.z)),
        ));
        assert.ok(headingError<.1,`stale heading at frame ${i}: ${headingError}`);
        assert.ok(pose.correction<.45,`stale correction at frame ${i}: ${pose.correction}`);
      }
      if (i===stop+30) assert.ok(pose.correction<.02,`hold did not settle at frame ${i}`);
    }
  }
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
