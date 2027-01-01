import type { CarPhysics, CollisionWorld } from '../../car/CarPhysics';
import { clamp, lerp } from '../../util/math';
import { SegmentField } from '../SegmentField';
import { useGround } from '../height';
import { HALF, SEA, bends, curvature, curve, dirtAt, frames, islandHeight, length, nearestRoad, roadside, SIDE, WEST, SOUTH, CELL } from './terrain';

type Contact = Parameters<CollisionWorld['resolve']>[5];

/** Something round and solid beside the road: a trunk, a pole, a post. */
export interface Post { x: number; z: number; r: number }

/** Guard rails as stretches of road: from, to (metres along) and which side (1 left, -1 right). */
export interface Rail { from: number; to: number; side: number }
export const RAIL_AT = HALF + 1.15;

/** Rails stand where the ground falls away beside the road and on the outside of tight bends. */
export const rails: Rail[] = [];
for (const side of [1, -1]) {
  let open: Rail | undefined;
  const needs = frames.map((f, i) => {
    const x = f.pos.x - f.right.x * side * (HALF + 13), z = f.pos.z - f.right.z * side * (HALF + 13);
    const drop = f.pos.y - islandHeight(x, z);
    return drop > 3 || (curvature[i] * side < -1 / 105 && drop > -1.5);
  });
  // Close small gaps and round every stretch up to whole pieces.
  const near = (i: number, reach: number) => { for (let k = -reach; k <= reach; k++) if (needs[(i + k + needs.length) % needs.length]) return true; return false; };
  for (let i = 0; i < frames.length; i++) {
    const on = near(i, 5) && !(frames[i].distance < 210 || frames[i].distance > length - 40);
    if (on && !open) open = { from: frames[i].distance, to: 0, side };
    if (open && (!on || i === frames.length - 1)) {
      open.to = frames[i].distance;
      if (open.to - open.from > 24) rails.push(open);
      open = undefined;
    }
  }
}

/**
 * Metres a rail stands further out than usual. Both ends bend away from the road, so a car that runs wide
 * is led along the rail and never meets the end of it head on.
 */
export function flare(rail: Rail, along: number): number {
  const reach = Math.min(18, (rail.to - rail.from) / 2), left = Math.min(along - rail.from, rail.to - along);
  return 3.4 * clamp(1 - left / reach, 0, 1) ** 2;
}

/** The same for whatever rail stands at this point of the road, or nothing. */
export const flareAt = (along: number, side: number): number => {
  const rail = rails.find(r => r.side === side && along >= r.from && along <= r.to);
  return rail ? flare(rail, along) : 0;
};

/** Rails and posts. Everywhere else a car may leave the road and drive on. */
class IslandWalls implements CollisionWorld {
  readonly segments = new SegmentField();
  private readonly posts = new Map<number, Post[]>();
  count = 0;

  add(post: Post): void {
    const key = this.key(Math.floor(post.x / 16), Math.floor(post.z / 16)), list = this.posts.get(key);
    if (list) list.push(post); else this.posts.set(key, [post]);
    this.count++;
  }

  private key(i: number, j: number): number { return (i + 4096) * 8192 + j + 4096; }

  resolve(x: number, z: number, yaw: number, halfLength: number, halfWidth: number, out: Contact): boolean {
    let hit = this.segments.resolve(x, z, yaw, halfLength, halfWidth, out), depth = hit ? out.depth : 0;
    const sin = Math.sin(yaw), cos = Math.cos(yaw), reach = halfLength - halfWidth;
    for (let i = Math.floor((x - 4) / 16); i <= Math.floor((x + 4) / 16); i++) for (let j = Math.floor((z - 4) / 16); j <= Math.floor((z + 4) / 16); j++) {
      const list = this.posts.get(this.key(i, j));
      if (!list) continue;
      for (const p of list) {
        const along = clamp((p.x - x) * sin + (p.z - z) * cos, -reach, reach);
        const dx = x + sin * along - p.x, dz = z + cos * along - p.z, d = Math.hypot(dx, dz), over = halfWidth + p.r - d;
        if (over <= depth || d < 1e-4) continue;
        depth = over; hit = true;
        out.nx = dx / d; out.nz = dz / d; out.depth = over;
      }
    }
    return hit;
  }

  /** Trunks, houses and hillsides. A rail is low enough to look over, and a pole too thin to matter. */
  sight(ax: number, az: number, bx: number, bz: number): number {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    let free = 1;
    if (l2 < 1e-6) return free;
    for (let i = Math.floor((Math.min(ax, bx) - 4) / 16); i <= Math.floor((Math.max(ax, bx) + 4) / 16); i++) {
      for (let j = Math.floor((Math.min(az, bz) - 4) / 16); j <= Math.floor((Math.max(az, bz) + 4) / 16); j++) {
        for (const p of this.posts.get(this.key(i, j)) ?? []) {
          if (p.r < .28) continue;
          // Where the line first comes within the trunk's reach.
          const fx = ax - p.x, fz = az - p.z, r = p.r + .15, half = fx * dx + fz * dz, c = fx * fx + fz * fz - r * r, d = half * half - l2 * c;
          if (c <= 0 || d <= 0 || half >= 0) continue;
          free = Math.min(free, Math.max(0, (-half - Math.sqrt(d)) / l2));
        }
      }
    }
    return free;
  }
}

/** The island's lap in the form the race code reads. Building it also puts the cars on the island's ground. */
export function buildStage() {
  useGround(islandHeight);
  const walls = new IslandWalls();
  const step = length / frames.length;
  for (const rail of rails) for (let i = Math.round(rail.from / step); i < Math.round(rail.to / step); i++) {
    const a = frames[i % frames.length], b = frames[(i + 1) % frames.length];
    const w = (RAIL_AT + flare(rail, i * step)) * rail.side, v = (RAIL_AT + flare(rail, (i + 1) * step)) * rail.side;
    walls.segments.addWall(a.pos.x - a.right.x * w, a.pos.z - a.right.z * w, b.pos.x - b.right.x * v, b.pos.z - b.right.z * v, a.pos.x, a.pos.z);
  }
  const start = frames.reduce((a, b) => Math.hypot(a.pos.x, a.pos.z) < Math.hypot(b.pos.x, b.pos.z) ? a : b);
  let wet = 0;
  return {
    curve, length, frames, bends, start, collision: walls,
    name: 'Aoba Island', laps: 1, roams: true,
    /** Long, fast and partly unpaved: most people need a few runs to learn it. */
    ease: .93,
    spawn: { x: start.pos.x, z: start.pos.z, yaw: Math.atan2(start.tangent.x, start.tangent.z) },
    clearance: () => HALF - .1,
    setWet(amount: number) { wet = amount; },
    /** Grip a driver can plan on at a point of the lap. */
    gripAt: (along: number) => lerp(1, .74, dirtAt(along)),
    /** What the ground does to a car this instant. */
    ground(car: CarPhysics) {
      const road = nearestRoad(car.x, car.z), off = road.away > HALF + .4, dirt = road.away < HALF + 8 ? dirtAt(road.along) : 0;
      car.traction = (off ? .64 : lerp(1, .78, dirt)) * lerp(1, off ? .9 : .87, wet);
      // Long grass holds a fast car back, but must not trap one that is trying to pull away.
      car.rolling = off ? lerp(.5, 1.9, clamp(car.speed / 14, 0, 1)) : .35 * dirt;
      car.loose = off ? 1 : dirt;
      const sin = Math.sin(car.yaw), cos = Math.cos(car.yaw), reach = 1.5;
      car.slope = clamp((islandHeight(car.x + sin * reach, car.z + cos * reach) - islandHeight(car.x - sin * reach, car.z - cos * reach)) / (2 * reach), -.7, .7);
    },
    /** Swept out to sea, or so far up a mountain that there is no way on. */
    lost: (x: number, z: number) => islandHeight(x, z) < SEA + .35,
    surface: (x: number, z: number) => {
      const road = nearestRoad(x, z);
      return road.away > HALF + .8 ? 'Grass' : dirtAt(road.along) > .5 ? 'Earth' : 'Asphalt';
    },
  };
}
export type Stage = ReturnType<typeof buildStage>;

/** Metres from the edge of the road, read quickly from the grid. */
export const roadEdge = (x: number, z: number) => roadside[clamp(Math.round((z - SOUTH) / CELL), 0, SIDE - 1) * SIDE + clamp(Math.round((x - WEST) / CELL), 0, SIDE - 1)];
