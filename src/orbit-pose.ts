export type CameraPoint = Readonly<{ x: number; y: number; z: number }>;
export type CameraBox = Readonly<{ min: CameraPoint; max: CameraPoint }>;
export type CameraOrbit = Readonly<{ yaw: number; pitch: number; distance: number }>;
export type OrbitPoseState = Readonly<{
  ground: number; eye: CameraPoint; nominal: CameraPoint;
}>;

type Surface = Readonly<{
  ground(x: number, z: number): number;
  slopeBound: number;
  waterLevel?: number;
}>;
export type Projection = Readonly<{ near: number; fieldOfView: number; aspect: number }>;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const settle = (time: number, rate: number) => Math.exp(-time * rate);
const distance = (a: CameraPoint, b: CameraPoint) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const mix = (from: CameraPoint, to: CameraPoint, t: number): CameraPoint => ({
  x: from.x + (to.x - from.x) * t,
  y: from.y + (to.y - from.y) * t,
  z: from.z + (to.z - from.z) * t,
});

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
  player: Readonly<{ x: number; z: number; feetY?: number; supportY?: number }>,
  orbit: CameraOrbit,
  projection: Projection,
  surface: Surface,
  elapsed: number,
  previous?: OrbitPoseState,
) {
  const dt = clamp(elapsed,0,.05);
  const support = player.supportY ?? surface.ground(player.x, player.z);
  const floor = player.feetY ?? support;
  const ground = previous
    ? support + clamp(previous.ground - support,-.72,.72) * settle(dt,11)
    : support;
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
  const body = { x: player.x, y: floor + .92, z: player.z };
  const anchor = { ...player, y: ground + .92 };
  const nearHeight = projection.near * Math.tan(projection.fieldOfView * Math.PI / 360);
  const padding = .055 + Math.hypot(projection.near,nearHeight,nearHeight * projection.aspect);
  const paddingY = padding * (1 + surface.slopeBound);
  const minimumY = Math.max(
    surface.ground(nominal.x, nominal.z) + paddingY,
    (surface.waterLevel ?? -Infinity) + padding,
    riseForSightline(surface, body, nominal),
  );
  const retainedLift = previous ? previous.eye.y - previous.nominal.y : 0;
  const releasedLift = Math.min(retainedLift * (1 - settle(dt, 9)), 2.5 * dt);
  const eye = { ...nominal, y: Math.max(minimumY, nominal.y + retainedLift - releasedLift) };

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
    eye, target, state: { ground, eye, nominal },
    correction: distance(eye,nominal),
  };
}
