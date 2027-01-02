import { CatmullRomCurve3, Vector3 } from 'three';
import type { CarPhysics, CollisionWorld } from '../car/CarPhysics';
import type { Crossing } from '../core/Race';
import { Railway } from '../core/Railway';
import { clamp, smoothstep } from '../util/math';
import { useGround } from './height';
import { SegmentField } from './SegmentField';

export const QUARTER_MILE = 402.336;
/** Length of a lap: two miles and a tenth. */
const LAP = 3380;
/** Half the width of the drag strip, and of the rest of the road. */
export const STRIP = 10.5, ROAD = 8;
/** Where the railway crosses the strip, and the ramp beside it. Metres from the start line, and to the left of the middle. */
export const RAIL = 556;
export const RAMP = { foot: RAIL - 54, lip: RAIL - 10, high: 3.9, from: -10.2, to: -2.2 };
export const SPLIT = -1.8;
/** How high the return road passes over the same railway, and how long it takes to get up there and down again. */
export const BRIDGE = { high: 6.3, reach: 122 };

/** The corners of the map, where they lie on the drawing, and how wide each is taken in metres. The lap begins on the strip, ahead of the first. */
const START = [283, 508], FINISH = [460, 525];
const CORNERS: [number, number, number][] = [
  [757, 279, 46], [806, 303, 44], [829, 236, 52], [1065, 115, 62], [1172, 392, 58], [1003, 416, 46], [972, 512, 60], [828, 584, 74], [692, 413, 92], [240, 631, 62.5], [200, 548, 62.5],
];
/** The strip runs along z. Left of it is +x. */
const ahead = [.9006, -.4347], left = [-.4347, -.9006];

/** The ramp's own height, for a place on it. */
export function rampHeight(z: number): number {
  const long = RAMP.lip - RAMP.foot, t = clamp((z - RAMP.foot) / long, 0, 1), steep = .1057, last = .11, bend = .35;
  if (t < bend) { const u = t / bend; return long * steep * bend * (u ** 3 - u ** 4 / 2); }
  return long * (steep * bend / 2 + steep * (t - bend) + (last - steep) * (t - bend) ** 2 / (2 * (1 - bend)));
}

interface Bend { from: number; to: number; side: number; radius: number }

/** Straights joined by arcs, as points a couple of metres apart, and where the bends are. */
function trace(scale: number) {
  const place = ([x, y]: number[]) => { const u = x - START[0], v = y - START[1]; return new Vector3((u * left[0] + v * left[1]) * scale, 0, (u * ahead[0] + v * ahead[1]) * scale); };
  const spots = CORNERS.map(place), points = [new Vector3()], bends: Bend[] = [];
  let s = 0;
  const to = (p: Vector3) => {
    const from = points.at(-1)!.clone(), far = from.distanceTo(p), n = Math.max(1, Math.round(far / 3));
    for (let i = 1; i <= n; i++) points.push(from.clone().lerp(p, i / n));
    s += far;
  };
  spots.forEach((corner, i) => {
    const before = i ? spots[i - 1] : new Vector3(), after = spots[(i + 1) % spots.length] ?? new Vector3(), radius = CORNERS[i][2];
    const a = corner.clone().sub(before).normalize(), b = (i === spots.length - 1 ? new Vector3() : after).clone().sub(corner).normalize();
    const turn = Math.atan2(a.z * b.x - a.x * b.z, a.dot(b)), cut = radius * Math.tan(Math.abs(turn) / 2);
    to(corner.clone().addScaledVector(a, -cut));
    const heading = Math.atan2(a.x, a.z), long = radius * Math.abs(turn), n = Math.ceil(long / 3), from = s;
    for (let k = 0; k < n; k++) {
      const h = heading + turn * (k + .5) / n, step = 2 * radius * Math.sin(Math.abs(turn) / n / 2);
      points.push(points.at(-1)!.clone().add(new Vector3(Math.sin(h) * step, 0, Math.cos(h) * step)));
      s += step;
    }
    bends.push({ from, to: s, side: Math.sign(turn), radius });
  });
  to(new Vector3());
  points.pop();
  return { points, bends, length: s, place };
}

export function portStage() {
  // The drawing has no scale to trust, but it does say how long a lap is.
  let scale = 1.36;
  for (let i = 0; i < 6; i++) scale *= 1 + (LAP / trace(scale).length - 1) * 1.05;
  const { points, bends, place } = trace(scale);
  const curve = new CatmullRomCurve3(points, true);
  curve.arcLengthDivisions = 6000;
  const length = curve.getLength(), count = 1690, gap = length / count;
  // North on the drawing, which is the way the trains go.
  const dx = -left[1], dz = -ahead[1];

  const width = (d: number) => {
    const s = (d % length + length) % length, strip = Math.max(1 - smoothstep(RAIL + 78, RAIL + 112, s), smoothstep(length - 110, length - 60, s));
    return ROAD + (STRIP - ROAD) * strip;
  };
  const flat = Array.from({ length: count }, (_, i) => curve.getPointAt(i / count));
  // The return road meets the railway where the two are closest to one line.
  const over = flat.reduce((best, p, i) => i > count / 2 && Math.abs(p.x * dz - (p.z - RAIL) * dx) < Math.abs(flat[best].x * dz - (flat[best].z - RAIL) * dx) ? i : best, count - 1) * gap;
  const rise = (d: number) => { const t = Math.abs(d - over) / BRIDGE.reach; return t < 1 ? BRIDGE.high * (1 + Math.cos(Math.PI * t)) / 2 : 0; };
  /** More room on the outside of a bend, for whoever arrives too fast. */
  const rail = (d: number, k: number) => {
    const s = (d % length + length) % length;
    const loose = bends.reduce((n, b) => b.side === k ? n : Math.max(n, smoothstep(b.from + 4, b.from + 34, s) * (1 - smoothstep(b.to + 12, b.to + 50, s))), 0);
    return width(s) + 1.2 + 3 * loose * (rise(s) ? 0 : 1);
  };
  const frames = flat.map((pos, i) => {
    const d = i * gap, tangent = curve.getTangentAt(i / count).setY(0).normalize(), side = new Vector3(tangent.z, 0, -tangent.x);
    pos.y = rise(d);
    const at = (offset: number, h = 0) => { const v = pos.clone().addScaledVector(side, offset); v.y += h; return v; };
    return { pos, d, tangent, side, at, w: width(d) };
  });
  const frameAt = (d: number) => frames[(Math.round(d / gap) % count + count) % count];

  // ---- walls
  const field = new SegmentField(), lip = new SegmentField();
  const cells = new Map<number, number[]>();
  frames.forEach((a, i) => {
    const b = frames[(i + 1) % count];
    for (const k of [-1, 1]) { const p = a.at(rail(a.d, k) * k), q = b.at(rail(b.d, k) * k); field.addWall(p.x, p.z, q.x, q.z, a.pos.x, a.pos.z); }
    const cx = Math.floor(a.pos.x / 24), cz = Math.floor(a.pos.z / 24);
    for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) {
      const key = x * 4096 + z, list = cells.get(key);
      if (list) list.push(i); else cells.set(key, [i]);
    }
  });
  // Between the ramp and the road over the rails: a wall with a pointed end, and nothing but air behind the lip.
  const { foot, lip: top, from, to } = RAMP, tip = foot - 14;
  field.addWall(-2, tip, SPLIT, foot - 6, 4, foot); field.addWall(SPLIT, foot - 6, SPLIT, top, 4, foot);
  field.addWall(-2, tip, to, foot - 6, -6, foot); field.addWall(to, foot - 6, to, top, -6, foot);
  lip.addWall(from - 1.6, top + .15, SPLIT, top + .15, -6, top + 9);
  const collision: CollisionWorld = {
    // The back of the ramp stops whoever is on the ground behind it, and nobody who comes over the top.
    resolve: (x, z, yaw, long, wide, out, level = 0) => (level < 2.2 && z > top - .5 && z < top + 6 && lip.resolve(x, z, yaw, long, wide, out)) || field.resolve(x, z, yaw, long, wide, out),
  };

  const near = { y: 0, d: 0, off: 0, away: Infinity };
  function nearest(x: number, z: number) {
    near.y = near.d = near.off = 0; near.away = Infinity;
    let best = Infinity;
    for (const i of cells.get(Math.floor(x / 24) * 4096 + Math.floor(z / 24)) ?? []) {
      const p = frames[i].pos, q = frames[(i + 1) % count].pos, ux = q.x - p.x, uz = q.z - p.z;
      const t = clamp(((x - p.x) * ux + (z - p.z) * uz) / (ux * ux + uz * uz), 0, 1), far = (x - p.x - t * ux) ** 2 + (z - p.z - t * uz) ** 2;
      if (far < best) { best = far; near.y = p.y + t * (q.y - p.y); near.d = (i + t) * gap; near.off = ((x - p.x) * uz - (z - p.z) * ux) / Math.hypot(ux, uz); }
    }
    near.away = Math.sqrt(best);
    return near;
  }
  function height(x: number, z: number): number {
    if (z > foot && z < top + .2 && x > from - 1.5 && x < SPLIT) return rampHeight(z);
    if (x > -60) return 0;
    const { y, d, away } = nearest(x, z);
    return y && away < rail(d, 1) + 2 ? y : 0;
  }
  useGround(height);

  const train = new Railway({ x: 0, z: RAIL, dx, dz });
  const crossing: Crossing = { train, gate: RAIL - 9.5, at: RAIL, clear: RAIL + 9, foot, lip: top, ramp: (from + to) / 2, split: SPLIT, least: 24 };
  const finish = place(FINISH), line = frames.reduce((a, b) => a.pos.distanceToSquared(finish) < b.pos.distanceToSquared(finish) ? a : b);
  return {
    curve, length, bends, frames, frameAt, collision, width, rail, over, place, scale,
    spawn: { x: 0, z: 0, yaw: 0 }, laps: 2, drag: QUARTER_MILE, finishLead: length - line.d, crossing, ease: .95, reach: 17,
    clearance: (d: number) => width(d) + .35,
    floor: (car: CarPhysics) => height(car.x, car.z),
    terrain: height,
    lost: (x: number, z: number) => { const { d, away } = nearest(x, z); return away > width(d) + 10; },
    ground(car: CarPhysics) {
      const x = Math.sin(car.yaw), z = Math.cos(car.yaw), here = height(car.x, car.z);
      // On the ramp only what is behind counts: in front of the lip there is no ground to speak of.
      car.slope = here > 3.4 && car.x > -60 ? .11 * z : (height(car.x + x, car.z + z) - height(car.x - x, car.z - z)) / 2;
      if (Math.abs(car.slope) > .3) car.slope = 0;
      car.deck = here;
      const { off, d } = nearest(car.x, car.z);
      // Dust and gravel beyond the painted edge.
      car.traction = Math.abs(off) > width(d) ? .84 : 1;
    },
  };
}
export type PortStage = ReturnType<typeof portStage>;
