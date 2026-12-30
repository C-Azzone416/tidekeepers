export type CameraPoint = Readonly<{ x: number; y: number; z: number }>;
export type CameraBox = Readonly<{ min: CameraPoint; max: CameraPoint }>;
export type CameraOrbit = Readonly<{ yaw: number; pitch: number; distance: number }>;
export type OrbitPoseState = Readonly<{
  ground: number; eye: CameraPoint; nominal: CameraPoint;
  contact?: CameraBox; contactTime: number;
  player: Readonly<{ x: number; z: number }>; yaw: number;
}>;

type Surface = Readonly<{
  ground(x: number, z: number): number;
  slopeBound: number;
  solids: readonly CameraBox[];
}>;
type Projection = Readonly<{ near: number; fieldOfView: number; aspect: number }>;

const axes = ['x', 'y', 'z'] as const;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const settle = (time: number, rate: number) => Math.exp(-time * rate);
const distance = (a: CameraPoint, b: CameraPoint) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const mix = (from: CameraPoint, to: CameraPoint, t: number): CameraPoint => ({
  x: from.x + (to.x - from.x) * t,
  y: from.y + (to.y - from.y) * t,
  z: from.z + (to.z - from.z) * t,
});

function containing(point: CameraPoint, box: CameraBox, padding: number) {
  return axes.every((axis) => point[axis] > box.min[axis] - padding && point[axis] < box.max[axis] + padding);
}

function sweep(from: CameraPoint, to: CameraPoint, boxes: readonly CameraBox[], padding: number) {
  let first: { t: number; axis: typeof axes[number]; box: CameraBox } | undefined;
  for (const box of boxes) {
    let enter = -Infinity;
    let exit = Infinity;
    let normal: typeof axes[number] = 'x';
    for (const axis of axes) {
      const low = box.min[axis] - padding;
      const high = box.max[axis] + padding;
      const delta = to[axis] - from[axis];
      if (Math.abs(delta) < 1e-9) {
        if (from[axis] <= low || from[axis] >= high) {
          exit = -Infinity;
          break;
        }
        continue;
      }
      const a = (low - from[axis]) / delta;
      const b = (high - from[axis]) / delta;
      const start = Math.min(a, b);
      if (start > enter) { enter = start; normal = axis; }
      exit = Math.min(exit, Math.max(a, b));
    }
    if (enter >= 0 && enter < exit && enter < (first?.t ?? 1)) first = { t: enter, axis: normal, box };
  }
  return first;
}

function slide(from: CameraPoint, goal: CameraPoint, boxes: readonly CameraBox[], padding: number) {
  let eye = from;
  let target = goal;
  for (let step = 0; step < 3; step++) {
    const hit = sweep(eye,target,boxes,padding);
    if (!hit) return target;
    const t = Math.max(0,hit.t - .003 / Math.max(.003,distance(eye,target)));
    eye = mix(eye,target,t);
    target = { ...target, [hit.axis]: eye[hit.axis] };
  }
  return eye;
}

function limitOffset(offset: CameraPoint, maximum: number) {
  const size = Math.hypot(offset.x,offset.y,offset.z);
  return size > maximum ? mix({ x:0,y:0,z:0 },offset,maximum / size) : offset;
}

function riseForSightline(surface: Surface, body: CameraPoint, at: CameraPoint) {
  let y = surface.ground(at.x, at.z);
  for (let step = 3; step < 20; step++) {
    const t = step / 20;
    const line = mix(body,at,t);
    // Solve the line's height for the eye, only when the ridge actually
    // intersects the lower torso ray.
    y = Math.max(y, body.y + (surface.ground(line.x,line.z) + .025 - body.y) / t);
  }
  return y;
}

function phase(view: CameraPoint, target: CameraPoint) {
  const x = target.x - view.x, z = target.z - view.z;
  return [Math.atan2(x,z), Math.atan2(target.y - view.y, Math.hypot(x,z))] as const;
}

export function stepOrbitPose(
  player: Readonly<{ x: number; z: number }>,
  orbit: CameraOrbit,
  projection: Projection,
  surface: Surface,
  elapsed: number,
  previous?: OrbitPoseState,
) {
  const dt = clamp(elapsed,0,.05);
  const floor = surface.ground(player.x, player.z);
  const ground = previous
    ? floor + clamp(previous.ground - floor,-.72,.72) * settle(dt,11)
    : floor;
  const sin = Math.sin(orbit.yaw), cos = Math.cos(orbit.yaw);
  const boom = orbit.distance * Math.cos(orbit.pitch);
  const shoulder = .65 * boom / 5.8;
  const nominal: CameraPoint = {
    x: player.x + sin * boom + cos * shoulder,
    y: ground + 1.1 + orbit.distance * Math.sin(orbit.pitch),
    z: player.z + cos * boom - sin * shoulder,
  };
  const framing = clamp((boom - 2.6) / 3.2,0,1);
  const fixedAim: CameraPoint = {
    x: player.x + (.35 * cos - 3.2 * sin) * framing,
    y: ground + 1.27 + .38 * framing,
    z: player.z - (.35 * sin + 3.2 * cos) * framing,
  };
  const body = { ...player, y: floor + .92 };
  const anchor = { ...player, y: ground + .92 };
  const nearHeight = projection.near * Math.tan(projection.fieldOfView * Math.PI / 360);
  const padding = .055 + Math.hypot(projection.near,nearHeight,nearHeight * projection.aspect);
  const paddingY = padding * (1 + surface.slopeBound);
  const minimumY = (at: CameraPoint) =>
    Math.max(surface.ground(at.x,at.z) + paddingY, riseForSightline(surface,body,at));
  let intended = nominal;
  let contact: CameraBox | undefined;
  let contactTime = 0;
  if (previous) {
    const recovery = 1 - settle(dt,7);
    const offset = {
      x: previous.eye.x - previous.nominal.x,
      y: previous.eye.y - previous.nominal.y,
      z: previous.eye.z - previous.nominal.z,
    };
    const previousRadius = Math.hypot(previous.eye.x - player.x,previous.eye.z - player.z);
    const excess = clamp(previousRadius - boom - 1,0,2);
    const release = limitOffset(mix({ x:0,y:0,z:0 },offset,recovery), (2.5 + excess) * dt);
    intended = {
      x: nominal.x + offset.x - release.x,
      y: nominal.y + offset.y - release.y,
      z: nominal.z + offset.z - release.z,
    };
    contact = sweep(previous.eye,{ ...nominal,y:Math.max(nominal.y,minimumY(nominal)) },
      surface.solids,padding)?.box;
    contactTime = contact ? (contact === previous.contact ? previous.contactTime : 0) + dt : 0;
    let roof = contact && contactTime > .09 && distance(previous.eye,nominal) > .48
      ? contact.max.y + padding + .04 : nominal.y;
    // Only anticipate a collision if the current orbit/translation actually
    // sweeps into a solid shortly ahead. Nearby walls off that path are inert.
    if (dt > 0) {
      const horizon = .48;
      const yawRate = Math.atan2(Math.sin(orbit.yaw-previous.yaw),Math.cos(orbit.yaw-previous.yaw)) / dt;
      const velocityX = (player.x-previous.player.x)/dt;
      const velocityZ = (player.z-previous.player.z)/dt;
      let last = nominal;
      for (let i=1; i<=8; i++) {
        const time = horizon*i/8;
        const turn = orbit.yaw + yawRate*time;
        const point = {
          x:player.x + velocityX*time + Math.sin(turn)*boom + Math.cos(turn)*shoulder,
          y:nominal.y,
          z:player.z + velocityZ*time + Math.cos(turn)*boom - Math.sin(turn)*shoulder,
        };
        const predicted = sweep(last,point,surface.solids,padding);
        if (predicted) {
          const arrival = (i-1+predicted.t)/8;
          const weight = 1 - arrival*arrival*(3-2*arrival);
          roof = Math.max(roof,nominal.y + (predicted.box.max.y+padding+.04-nominal.y)*weight);
          break;
        }
        last = point;
      }
    }
    if (roof > nominal.y) intended = {
      ...intended, y: Math.max(intended.y,Math.min(roof,previous.eye.y + 4 * dt)),
    };
    const radialX = intended.x - player.x, radialZ = intended.z - player.z;
    const radial = Math.hypot(radialX,radialZ);
    const requestedRadius = Math.hypot(nominal.x - player.x,nominal.z - player.z);
    const bounded = clamp(radial, Math.min(3.45,requestedRadius), requestedRadius + .75);
    if (radial > .01 && radial !== bounded) {
      intended = {
        ...intended,
        x: player.x + radialX * bounded / radial,
        z: player.z + radialZ * bounded / radial,
      };
    }
    const translation = limitOffset({
      x:intended.x-previous.eye.x, y:intended.y-previous.eye.y, z:intended.z-previous.eye.z,
    }, distance(previous.nominal,nominal) + (2.5 + excess) * dt);
    intended = {
      x:previous.eye.x+translation.x, y:previous.eye.y+translation.y, z:previous.eye.z+translation.z,
    };
  }
  intended = { ...intended, y: Math.max(intended.y, minimumY(intended)) };
  let eye = previous ? slide(previous.eye,intended,surface.solids,padding) : intended;

  // A load can begin inside a solid at a new point. Raise the initial eye
  // outside it; motion between subsequent eyes is swept.
  for (const box of surface.solids) {
    if (containing(eye,box,padding)) eye = { ...eye,y:box.max.y + padding + .002 };
  }
  const needed = minimumY(eye);
  if (needed > eye.y) eye = slide(eye,{ ...eye,y:needed },surface.solids,padding);

  const [nominalYaw,nominalPitch] = phase(nominal,fixedAim);
  const [nominalActorYaw,nominalActorPitch] = phase(nominal,anchor);
  const [actorYaw,actorPitch] = phase(eye,anchor);
  const yaw = nominalYaw + actorYaw - nominalActorYaw;
  const displacement = actorPitch - nominalActorPitch;
  const forward = (player.x - eye.x)*Math.sin(yaw) + (player.z - eye.z)*Math.cos(yaw);
  const halfFrame = projection.fieldOfView * Math.PI / 360 * .88;
  const feetPitch = Math.atan2(floor + .28 - eye.y, forward);
  const headPitch = Math.atan2(floor + 1.62 - eye.y, forward);
  // During a real correction, let the actor move modestly on screen before
  // tilting the horizon more. At the framing limit, keep both feet and head.
  const preferred = nominalPitch + displacement * .69;
  const pitch = clamp(clamp(preferred,headPitch-halfFrame,feetPitch+halfFrame),-1.48,1.48);
  const aimLength = distance(nominal,fixedAim);
  const target = {
    x: eye.x + Math.sin(yaw) * Math.cos(pitch) * aimLength,
    y: eye.y + Math.sin(pitch) * aimLength,
    z: eye.z + Math.cos(yaw) * Math.cos(pitch) * aimLength,
  };
  return {
    eye, target, state: { ground, eye, nominal, contact, contactTime, player, yaw:orbit.yaw },
    correction: distance(eye,nominal),
  };
}
