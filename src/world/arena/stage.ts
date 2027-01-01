import type { CarPhysics, CollisionWorld } from '../../car/CarPhysics';
import { clamp } from '../../util/math';
import { useGround } from '../height';
import { SegmentField } from '../SegmentField';
import { arenaHeight, bends, blocked, branch, branchBends, branchLength, curve, leaves, length, offRoad, rejoins, sectionAt, sections, spawn, start, wallAt, walls, zoneAt } from './layout';

type Contact = Parameters<CollisionWorld['resolve']>[5];

/** Metres from the road surface to the underside of the bridge deck. */
export const DECK = 1.4;
/** Walls below the first height belong to the ground, above the second to the bridge, and in between to both. */
const LOW = 2.6, HIGH = 4.4;

/** The barriers, kept apart by level so that a car under the bridge never meets the parapets above it. */
class ArenaWalls implements CollisionWorld {
  private readonly ground = new SegmentField();
  private readonly deck = new SegmentField();
  count = 0;

  constructor() {
    for (const { points, roadRight } of walls) points.forEach((a, i) => {
      const b = points[(i + 1) % points.length], dir = roadRight ? 1 : -1, y = (a.y + b.y) / 2;
      const inX = (a.x + b.x) / 2 - (b.z - a.z) * dir, inZ = (a.z + b.z) / 2 + (b.x - a.x) * dir;
      if (y < HIGH) this.ground.addWall(a.x, a.z, b.x, b.z, inX, inZ);
      if (y > LOW) this.deck.addWall(a.x, a.z, b.x, b.z, inX, inZ);
      this.count++;
    });
  }

  resolve(x: number, z: number, yaw: number, halfLength: number, halfWidth: number, out: Contact, level = 0): boolean {
    return (level > (LOW + HIGH) / 2 ? this.deck : this.ground).resolve(x, z, yaw, halfLength, halfWidth, out);
  }

  sight(ax: number, az: number, bx: number, bz: number, level = 0): number {
    return (level > (LOW + HIGH) / 2 ? this.deck : this.ground).sight(ax, az, bx, bz);
  }
}

/** Harbor Eight's lap in the form the race code reads. Building it also puts the cars on its ground. */
export function buildStage() {
  useGround(arenaHeight);
  const collision = new ArenaWalls();
  const reach = 1.5;
  return {
    curve, length, sections, bends, collision, spawn, start: sectionAt(start),
    name: 'Harbor Eight', laps: 2, roams: true, ease: .94,
    /** The hairpin is far wider than a city street. */
    reach: 19,
    clearance: (d: number) => { const s = sectionAt(d); return Math.min(wallAt(s, 1), wallAt(s, -1)); },
    blocked,
    branch: {
      leaves, rejoins, length: branchLength, bends: branchBends,
      points: branch.map(s => ({ x: s.pos.x, y: s.pos.y, z: s.pos.z })),
      clearance: wallAt(branch[0], 1),
    },
    levels: true,
    /** What the ground does to a car this instant. */
    ground(car: CarPhysics) {
      car.deck = arenaHeight(car.x, car.z, car.deck);
      // Standing water lies in patches, as on any wet street.
      car.traction = .965 + .035 * Math.cos(car.z * .19 + car.x);
      const sin = Math.sin(car.yaw) * reach, cos = Math.cos(car.yaw) * reach;
      car.slope = clamp((arenaHeight(car.x + sin, car.z + cos, car.deck) - arenaHeight(car.x - sin, car.z - cos, car.deck)) / (2 * reach), -.3, .3);
    },
    /** Through a wall, by whatever accident. */
    lost: (x: number, z: number) => offRoad(x, z) > 6,
    surface: (along: number) => zoneAt(along).name,
  };
}
export type Stage = ReturnType<typeof buildStage>;
