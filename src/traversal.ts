import type { Footprint, Point } from './movement.ts';

export type Surface = Readonly<{ height: number; standable: boolean; downhill?: Point }>;

export type Solid = Readonly<{
  id: string;
  footprint: readonly Point[];
  bottom: number;
  top: number;
  climbable: boolean;
  surfaceAt?: (point: Point) => Surface | undefined;
}>;

export type TraversalWorld = Readonly<{
  bounds: Footprint;
  ground: (x: number, z: number) => number;
  solids: () => readonly Solid[];
  canOccupy?: (point: Point, height: number) => boolean;
}>;

export type TraversalPose = Readonly<{
  phase: 'grounded' | 'jump' | 'climb' | 'fall';
  elapsed: number;
  height: number;
  groundHeight: number;
  supportHeight: number;
  direction: Point;
  ledge?: Readonly<{ id: string; contact: Point; top: number }>;
}>;

type Climb = Readonly<{ start: Point; end: Point; from: number; top: number; clearance: number; ledge: NonNullable<TraversalPose['ledge']> }>;
export type PlayerState = Point & Readonly<{
  traversal: TraversalPose;
  verticalSpeed: number;
  climb?: Climb;
}>;

const epsilon = 1e-7;
const gravity = 15;
const launchSpeed = 3.8;
const maxClimbHeight = 1.65;
const stepDown = 0.12;
const liftTime = 0.26;
const crossTime = 0.27;

export function rectangle({ minX, maxX, minZ, maxZ }: Footprint): Point[] {
  return [{ x: minX, z: minZ }, { x: maxX, z: minZ }, { x: maxX, z: maxZ }, { x: minX, z: maxZ }];
}

function cross(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

export function convexFootprint(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.z - b.z);
  function half(ordered: readonly Point[]) {
    const edge: Point[] = [];
    for (const p of ordered) {
      while (edge.length >= 2 && cross(edge.at(-2)!, edge.at(-1)!, p) <= epsilon) edge.pop();
      edge.push(p);
    }
    return edge.slice(0, -1);
  }
  return [...half(sorted), ...half(sorted.reverse())];
}

type Collider = Solid & { expanded: Point[]; bounds: Footprint };

export function createTraversal(world: TraversalWorld, radius: number, avatarHeight: number) {
  const cache = new WeakMap<Solid, Collider>();
  let cachedSolids: readonly Solid[] | undefined;
  let cachedColliders: readonly Collider[] = [];
  function colliders() {
    const solids = world.solids();
    if (solids === cachedSolids) return cachedColliders;
    cachedColliders = solids.map((solid) => {
      const cached = cache.get(solid);
      if (cached) return cached;
      const expanded = convexFootprint(solid.footprint.flatMap(({ x, z }) =>
        rectangle({ minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius })));
      const bounds = {
        minX: Math.min(...expanded.map(p => p.x)), maxX: Math.max(...expanded.map(p => p.x)),
        minZ: Math.min(...expanded.map(p => p.z)), maxZ: Math.max(...expanded.map(p => p.z)),
      };
      const collider = { ...solid, expanded, bounds };
      cache.set(solid, collider);
      return collider;
    });
    cachedSolids = solids;
    return cachedColliders;
  }

  function inside(p: Point, polygon: readonly Point[]) {
    return polygon.every((a, i) => cross(a, polygon[(i + 1) % polygon.length]!, p) > epsilon);
  }

  function overlapsSegment(p: Point, d: Point, box: Footprint) {
    return Math.max(p.x, p.x + d.x) >= box.minX && Math.min(p.x, p.x + d.x) <= box.maxX
      && Math.max(p.z, p.z + d.z) >= box.minZ && Math.min(p.z, p.z + d.z) <= box.maxZ;
  }

  const stationary = { x: 0, z: 0 };

  // Parametric entry and exit across the half planes of a convex footprint.
  function interval(p: Point, d: Point, polygon: readonly Point[]) {
    let enter = 0;
    let exit = 1;
    for (const [i, a] of polygon.entries()) {
      const b = polygon[(i + 1) % polygon.length]!;
      const at = cross(a, b, p);
      const rate = (b.x - a.x) * d.z - (b.z - a.z) * d.x;
      if (Math.abs(rate) < epsilon) {
        if (at <= epsilon) return;
      } else if (rate > 0) {
        enter = Math.max(enter, -at / rate);
      } else {
        exit = Math.min(exit, -at / rate);
      }
      if (exit - enter <= epsilon) return;
    }
    return { enter, exit };
  }

  function inBounds(p: Point) {
    return p.x >= world.bounds.minX + radius && p.x <= world.bounds.maxX - radius
      && p.z >= world.bounds.minZ + radius && p.z <= world.bounds.maxZ - radius;
  }

  function safe(p: Point, height: number) {
    return inBounds(p) && (world.canOccupy?.(p, height) ?? true);
  }

  function blocks(s: Solid, feet: number) {
    return feet < s.top - epsilon && feet + avatarHeight > s.bottom + epsilon;
  }

  function clipFraction(p: Point, delta: Point, feet: number, solids: readonly Collider[]) {
    let fraction = 1;
    for (const s of solids) {
      // A confirmed decoration can appear around the avatar. Preserve an exit.
      if (!blocks(s, feet) || !overlapsSegment(p, delta, s.bounds) || inside(p, s.expanded)) continue;
      const hit = interval(p, delta, s.expanded);
      if (hit) fraction = Math.min(fraction, hit.enter);
    }
    return fraction;
  }

  function sweep(p: Point, delta: Point, feet: number, solids: readonly Collider[]) {
    let result = p;
    for (const axis of ['x', 'z'] as const) {
      const min = axis === 'x' ? world.bounds.minX : world.bounds.minZ;
      const max = axis === 'x' ? world.bounds.maxX : world.bounds.maxZ;
      const end = Math.max(min + radius, Math.min(max - radius, result[axis] + delta[axis]));
      const d = { x: 0, z: 0, [axis]: end - result[axis] };
      const fraction = clipFraction(result, d, feet, solids);
      const next = { ...result, [axis]: result[axis] + d[axis] * fraction };
      if (safe(next, feet)) result = next;
    }
    return result;
  }

  function meshSurface(p: Point, solids: readonly Collider[]) {
    let highest: Surface | undefined;
    for (const s of solids) {
      if (!s.surfaceAt || !overlapsSegment(p, stationary, s.bounds)) continue;
      const surface = s.surfaceAt(p);
      if (surface && (!highest || surface.height > highest.height)) {
        highest = s.climbable ? surface : { ...surface, standable: false };
      }
    }
    return highest;
  }

  function support(p: Point, ceiling: number, solids: readonly Collider[]) {
    let height = world.ground(p.x, p.z);
    for (const s of solids) {
      if (!s.climbable || s.top <= height || !overlapsSegment(p, stationary, s.bounds)) continue;
      const surface = s.surfaceAt?.(p);
      const top = s.surfaceAt ? (surface?.standable ? surface.height : undefined)
        : (inside(p, s.expanded) ? s.top : undefined);
      if (top !== undefined && top <= ceiling + epsilon && top > height) height = top;
    }
    return height;
  }

  function contactHeight(p: Point, solids: readonly Collider[]) {
    return Math.max(support(p, Infinity, solids), meshSurface(p, solids)?.height ?? -Infinity);
  }

  // A neighbor can constrain both axis steps while a diagonal along its side is clear.
  // Try bounded swept segments, using real contact heights to follow the lower way out.
  function releaseSlope(p: Point, preferred: Point, downhill: Point, feet: number,
    distance: number, solids: readonly Collider[]): Point {
    const minimumDrop = 1e-5;
    if (contactHeight(preferred, solids) < feet - minimumDrop) return preferred;
    const directions = Array.from({ length: 24 }, (_, i) => {
      const angle = Math.atan2(downhill.z, downhill.x) + i * Math.PI / 12;
      return { x: Math.cos(angle), z: Math.sin(angle) };
    });
    let best = preferred;
    let lowest = feet - minimumDrop;
    function advance(start: Point, direction: Point, length: number, y: number) {
      const delta = { x: direction.x * length, z: direction.z * length };
      const fraction = clipFraction(start, delta, y, solids);
      const end = { x: start.x + delta.x * fraction, z: start.z + delta.z * fraction };
      return safe(end, y) ? end : start;
    }
    for (const direction of directions) {
      const candidate = advance(p, direction, distance, feet);
      const height = contactHeight(candidate, solids);
      if (height < lowest) {
        best = candidate;
        lowest = height;
      }
    }
    if (best !== preferred) return best;

    // At a seam the first step can be level or slightly uphill. Only take it
    // when the same clear route leads below the contact within one avatar width.
    let shortest = Infinity;
    for (const direction of directions) {
      const first = advance(p, direction, distance, feet);
      const firstHeight = contactHeight(first, solids);
      if (first === p || Math.hypot(first.x - p.x, first.z - p.z) < epsilon
        || firstHeight > feet + stepDown) continue;
      let point = first;
      let height = firstHeight;
      for (let traveled = distance; traveled < radius * 2 && traveled < shortest; traveled += .05) {
        const next = advance(point, direction, .05, height);
        if (Math.hypot(next.x - point.x, next.z - point.z) < epsilon) break;
        const nextHeight = contactHeight(next, solids);
        if (nextHeight > feet + stepDown) break;
        if (nextHeight < feet - minimumDrop) {
          best = first;
          shortest = traveled;
          break;
        }
        point = next;
        height = nextHeight;
      }
    }
    return best;
  }

  function plan(p: Point, direction: Point, height: number, solids: readonly Collider[]) {
    const reach = 1.55;
    const ray = { x: direction.x * reach, z: direction.z * reach };
    const front = solids
      .flatMap((s) => {
        const hit = blocks(s, height) && overlapsSegment(p, ray, s.bounds) && interval(p, ray, s.expanded);
        return hit ? [{ s, enter: hit.enter }] : [];
      })
      .sort((a, b) => a.enter - b.enter)[0];
    if (!front?.s.climbable || front.enter * reach > 0.5) return;
    const { s } = front;
    const topHit = interval(p, ray, s.footprint);
    if (!topHit) return;
    const at = (fraction: number) => ({ x: p.x + ray.x * fraction, z: p.z + ray.z * fraction });
    const contact = at(topHit.enter);
    const first = topHit.enter + Math.min(0.144 / reach, (topHit.exit - topHit.enter) / 2);
    const last = s.surfaceAt ? topHit.exit : first;
    for (let fraction = first; fraction <= last + epsilon; fraction += 0.055 / reach) {
      const end = at(fraction);
      const top = s.surfaceAt ? landingHeight(s.surfaceAt, end) : s.top;
      if (top === undefined || top <= height + epsilon || top - height > maxClimbHeight || !safe(end, top)) continue;
      const route = { x: end.x - p.x, z: end.z - p.z };
      let clearance = top;
      let terrainHigh = -Infinity;
      for (let i = 1; i <= 12; i++) {
        const point = at(fraction * i / 12);
        clearance = Math.max(clearance, s.surfaceAt?.(point)?.height ?? top);
        terrainHigh = Math.max(terrainHigh, world.ground(point.x, point.z));
      }
      if (terrainHigh > clearance || clearance - height > maxClimbHeight
        || solids.some((other) => other !== s && (
          (other.bottom < clearance + avatarHeight && other.top > height && inside(p, other.expanded))
          || (other.bottom < clearance + avatarHeight && other.top > top + epsilon
            && interval(p, route, other.expanded))
        ))) continue;
      let passable = true;
      for (let i = 1; i <= 12; i++) {
        if (!safe(at(fraction * i / 12), clearance)) passable = false;
      }
      if (!passable) continue;
      return {
        start: { x: p.x, z: p.z }, end, from: height, top, clearance,
        ledge: { id: s.id, contact, top },
      };
    }
  }

  function landingHeight(sample: NonNullable<Solid['surfaceAt']>, point: Point) {
    const center = sample(point);
    if (!center?.standable) return;
    const pad = radius * 0.4;
    const neighbors = [
      { x: point.x - pad, z: point.z }, { x: point.x + pad, z: point.z },
      { x: point.x, z: point.z - pad }, { x: point.x, z: point.z + pad },
    ];
    if (neighbors.every((neighbor) => {
      const surface = sample(neighbor);
      return surface?.standable && Math.abs(surface.height - center.height) <= pad;
    })) return center.height;
  }

  function state(p: Point, phase: TraversalPose['phase'], elapsed: number, height: number,
    supportHeight: number, direction: Point, verticalSpeed = 0, climb?: Climb): PlayerState {
    return {
      x: p.x, z: p.z,
      traversal: {
        phase, elapsed, height, groundHeight: world.ground(p.x, p.z), supportHeight, direction,
        ...(climb ? { ledge: climb.ledge } : {}),
      },
      verticalSpeed,
      ...(climb ? { climb } : {}),
    };
  }

  function start(p: Point, direction: Point = { x: 0, z: -1 }) {
    const height = support(p, Infinity, colliders());
    return state(p, 'grounded', 0, height, height, direction);
  }

  function step(previous: PlayerState, delta: Point, facing: Point, action: boolean, dt: number): PlayerState {
    const solids = colliders();
    const pose = previous.traversal;
    const magnitude = Math.hypot(facing.x, facing.z);
    const direction = magnitude ? { x: facing.x / magnitude, z: facing.z / magnitude } : pose.direction;
    const climb = previous.climb ?? (action && pose.phase === 'grounded'
      ? plan(previous, direction, pose.height, solids) : undefined);
    if (climb) {
      const elapsed = (previous.climb ? pose.elapsed : 0) + dt;
      const along = Math.min(1, Math.max(0, (elapsed - liftTime) / crossTime));
      const up = Math.min(1, elapsed / liftTime);
      const eased = up * up * (3 - 2 * up);
      const p = {
        x: climb.start.x + (climb.end.x - climb.start.x) * along,
        z: climb.start.z + (climb.end.z - climb.start.z) * along,
      };
      const surface = solids.find(s => s.id === climb.ledge.id)?.surfaceAt?.(p)?.height ?? climb.top;
      const height = along > 0
        ? Math.max(surface, climb.clearance + (climb.top - climb.clearance) * along)
        : climb.from + (climb.clearance - climb.from) * eased;
      return along === 1
        ? state(p, 'grounded', 0, climb.top, climb.top, pose.direction)
        : state(p, 'climb', elapsed, height, pose.supportHeight, previous.climb ? pose.direction : direction, 0, climb);
    }

    const jumping = action && pose.phase === 'grounded';
    const grounded = pose.phase === 'grounded' && !jumping;
    const speed = jumping ? launchSpeed : previous.verticalSpeed;
    let nextHeight = grounded ? pose.height : pose.height + speed * dt - gravity * dt * dt / 2;
    // Use the lower of the two heights when crossing a side during a frame.
    const oldSurface = meshSurface(previous, solids);
    const onMesh = oldSurface && Math.abs(pose.height - oldSurface.height) < epsilon;
    const slide = pose.phase === 'fall' && onMesh && !oldSurface.standable ? oldSurface.downhill : undefined;
    const drive = slide ? { x: delta.x + slide.x * 1.6 * dt, z: delta.z + slide.z * 1.6 * dt } : delta;
    const swept = sweep(previous, drive, Math.min(pose.height, nextHeight), solids);
    let p = slide ? releaseSlope(previous, swept, slide, pose.height, 1.6 * dt, solids) : swept;
    let surface = meshSurface(p, solids);
    let walked = Math.hypot(p.x - previous.x, p.z - previous.z);
    const reachableRise = slide ? stepDown : grounded && onMesh ? walked : 0;
    // A broad footprint permits motion within the current solid. Its real face
    // can still rise into the feet, so cap that motion before resolving gravity.
    if (onMesh && walked > epsilon && surface && surface.height > Math.max(pose.height, nextHeight) + reachableRise + epsilon) {
      p = previous;
      surface = oldSurface;
      walked = 0;
    }
    let hitCeiling = false;
    if (nextHeight > pose.height) {
      for (const s of solids) {
        if (pose.height + avatarHeight <= s.bottom + epsilon && nextHeight + avatarHeight > s.bottom
          && overlapsSegment(p, stationary, s.bounds) && inside(p, s.expanded)) {
          nextHeight = Math.min(nextHeight, s.bottom - avatarHeight);
          hitCeiling = true;
        }
      }
    }
    const slopeAllowance = Math.max(stepDown, walked);
    const floor = support(p, pose.height + (grounded ? slopeAllowance : 0), solids);
    // Keep a falling avatar above a steep face without treating it as a place to stand.
    if (!jumping && speed <= 0 && surface && !surface.standable && surface.height > floor
      && surface.height <= pose.height + reachableRise + epsilon) {
      const followingFace = slide && walked > epsilon && surface.height >= pose.height - stepDown;
      if (followingFace || surface.height > nextHeight) {
        const descentSpeed = followingFace && dt > 0 ? Math.min(0, (surface.height - pose.height) / dt) : 0;
        return state(p, 'fall', pose.phase === 'fall' ? pose.elapsed + dt : dt,
          surface.height, pose.supportHeight, direction, descentSpeed);
      }
    }
    if ((grounded && floor >= pose.height - slopeAllowance) || (!grounded && speed <= 0 && nextHeight <= floor)) {
      return state(p, 'grounded', grounded ? pose.elapsed + dt : 0, floor, floor, direction);
    }
    const verticalSpeed = hitCeiling ? 0 : speed - gravity * dt;
    const phase = verticalSpeed > 0 ? 'jump' : 'fall';
    return state(p, phase, pose.phase === phase ? pose.elapsed + dt : dt, nextHeight, pose.supportHeight, direction, verticalSpeed);
  }

  return { start, step };
}
