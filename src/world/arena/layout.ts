import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../util/math';
import type { Frame } from '../roadkit';
import data from './arena_layout.json';

/**
 * Everything about the shape of Harbor Eight, worked out from arena_layout.json: where the road is, how wide and
 * how high, and the unbroken lines of wall beside it. No drawing here, so races can be simulated without a screen.
 */

type Pair = [number, number];
type Key = [number, number, number];

/** One slice across a road. `right` points to the driver's right, and the road is level from side to side. */
export interface Section extends Frame {
  /** Half the road between its edge lines, and the extra paved room beyond them. */
  half: number;
  left: number;
  spare: number;
  /** Rise over run. */
  grade: number;
  /** 1/m, positive to the left. */
  bend: number;
}

/** Metres from the edge of the tarmac to the face of the wall. */
export const WALL_GAP = .35;
const STEP = 2;

// ---------------------------------------------------------------- splines

/** A smooth curve through every waypoint whose bend never jumps, as a cubic spline over the distance between points. */
function throughPoints(points: Pair[], closed: boolean): (u: number) => Pair {
  const n = points.length, last = closed ? n : n - 1;
  const knots = [0];
  for (let i = 0; i < last; i++) knots.push(knots[i] + Math.hypot(points[(i + 1) % n][0] - points[i][0], points[(i + 1) % n][1] - points[i][1]));
  const gap = (i: number) => knots[i + 1] - knots[i];
  // Second derivatives. A few hundred sweeps settle this diagonal system far below a millimetre.
  const second: Pair[] = points.map(() => [0, 0]);
  for (let pass = 0; pass < 200; pass++) for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
    const a = (i - 1 + n) % n, b = (i + 1) % n, ha = gap(closed ? a : i - 1), hb = gap(i);
    for (const k of [0, 1]) {
      const want = 6 * ((points[b][k] - points[i][k]) / hb - (points[i][k] - points[a][k]) / ha);
      second[i][k] = (want - ha * second[a][k] - hb * second[b][k]) / (2 * (ha + hb));
    }
  }
  let at = 0;
  return u => {
    const d = clamp(u, 0, 1) * knots[last];
    if (d < knots[at]) at = 0;
    while (at < last - 1 && knots[at + 1] < d) at++;
    const h = gap(at), b = (d - knots[at]) / h, a = 1 - b, p = points[at], q = points[(at + 1) % n], s = second[at], t = second[(at + 1) % n];
    return [0, 1].map(k => a * p[k] + b * q[k] + ((a ** 3 - a) * s[k] + (b ** 3 - b) * t[k]) * h * h / 6) as Pair;
  };
}

/** Height and grade at a distance: between two keys a quintic that starts and ends without any curvature. */
function profile(keys: Key[], d: number): { y: number; grade: number } {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1][0] < d) i++;
  const [d0, y0, g0] = keys[i], [d1, y1, g1] = keys[i + 1], h = d1 - d0, t = clamp((d - d0) / h, 0, 1);
  const rise = y1 - y0, a = h * g0, b = h * g1;
  const c3 = 10 * rise - 6 * a - 4 * b, c4 = -15 * rise + 8 * a + 7 * b, c5 = 6 * rise - 3 * (a + b);
  return {
    y: y0 + a * t + c3 * t ** 3 + c4 * t ** 4 + c5 * t ** 5,
    grade: (a + 3 * c3 * t ** 2 + 4 * c4 * t ** 3 + 5 * c5 * t ** 4) / h,
  };
}

/** Widths change along a smooth step from one key to the next. */
function between(keys: number[][], d: number, k = 1): number {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1][0] < d) i++;
  return lerp(keys[i][k], keys[i + 1][k], smoothstep(keys[i][0], keys[i + 1][0], d));
}

/** Slices at even distances along a spline. */
function slice(points: Pair[], closed: boolean, shape: (d: number, scale: number) => Omit<Section, keyof Frame | 'bend'> & { y: number }) {
  const at = throughPoints(points, closed), fine = points.length * 72;
  const walk = new Float64Array(fine + 1), px = new Float64Array(fine + 1), pz = new Float64Array(fine + 1);
  for (let i = 0; i <= fine; i++) {
    [px[i], pz[i]] = at(i / fine);
    if (i) walk[i] = walk[i - 1] + Math.hypot(px[i] - px[i - 1], pz[i] - pz[i - 1]);
  }
  const length = walk[fine], n = Math.round(length / STEP), step = length / n;
  let k = 0;
  const locate = (d: number): Pair => {
    if (walk[k] > d) k = 0;
    while (k < fine - 1 && walk[k + 1] < d) k++;
    const t = clamp((d - walk[k]) / (walk[k + 1] - walk[k]), 0, 1);
    return [lerp(px[k], px[k + 1], t), lerp(pz[k], pz[k + 1], t)];
  };
  const round = (d: number) => closed ? (d % length + length) % length : clamp(d, 0, length);
  const sections: Section[] = [];
  for (let i = 0; i < (closed ? n : n + 1); i++) {
    const d = i * step, [x, z] = locate(d), a = locate(round(d - .4)), b = locate(round(d + .4));
    const size = Math.hypot(b[0] - a[0], b[1] - a[1]), tangent = new THREE.Vector3((b[0] - a[0]) / size, 0, (b[1] - a[1]) / size);
    const { y, ...rest } = shape(d, length);
    sections.push({ pos: new THREE.Vector3(x, y, z), tangent, right: new THREE.Vector3(-tangent.z, 0, tangent.x), distance: d, bend: 0, ...rest });
  }
  sections.forEach((s, i) => {
    const a = sections[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = sections[closed ? (i + 1) % n : Math.min(n, i + 1)];
    s.bend = Math.asin(clamp(a.tangent.z * b.tangent.x - a.tangent.x * b.tangent.z, -1, 1)) / (step * (a === s || b === s ? 1 : 2));
  });
  return { sections, length, step };
}

// ---------------------------------------------------------------- the two roads

const elevation = data.main.elevation as Key[], drawn = elevation[elevation.length - 1][0];
const main = slice(data.main.waypoints as Pair[], true, (d, length) => {
  // The keys were written for the road as designed; the spline through the waypoints is a few centimetres different.
  const at = d * drawn / length, { y, grade } = profile(elevation, at);
  return { y, grade, half: between(data.main.widths, at) / 2, left: between(data.main.runoff, at, 1), spare: between(data.main.runoff, at, 2) };
});
const side = slice(data.shortcut.waypoints as Pair[], false, () => ({ y: 0, grade: 0, half: data.shortcut.width / 2, left: 0, spare: 0 }));

export const sections = main.sections, length = main.length, step = main.step, COUNT = sections.length;
export const branch = side.sections, branchLength = side.length;
export const leaves = data.shortcut.leaves, rejoins = data.shortcut.rejoins;
export const warehouse = data.shortcut.warehouse;
export const island = data.island, braking = data.braking, crossing = data.crossing;
export const start = data.start, spawn = { x: data.spawn[0], y: data.spawn[1], z: data.spawn[2], yaw: data.spawn[3] };
export const zones = data.zones;

export const wrap = (i: number) => (i % COUNT + COUNT) % COUNT;
export const sectionAt = (distance: number) => sections[wrap(Math.round(distance / step))];
export const branchAt = (distance: number) => branch[clamp(Math.round(distance / side.step), 0, branch.length - 1)];
/** Which part of the lap this is. */
export const zoneAt = (distance: number) => {
  const d = (distance % length + length) % length;
  return zones.find(z => z.from !== undefined && d >= z.from && d < z.to!) ?? zones[0];
};

/** A spot beside or on a road: `aside` metres to the driver's right of the middle. */
export function spot(s: Section, aside: number, ahead = 0) {
  return {
    x: s.pos.x + s.right.x * aside + s.tangent.x * ahead, y: s.pos.y + s.grade * ahead,
    z: s.pos.z + s.right.z * aside + s.tangent.z * ahead, yaw: Math.atan2(s.tangent.x, s.tangent.z),
  };
}
/** Metres from the middle to the face of the wall. `dir` is 1 for the right side and -1 for the left. */
export const wallAt = (s: Section, dir: number) => s.half + (dir > 0 ? s.spare : s.left) + WALL_GAP;

/** The circuit in the form three.js and the race code read a curve. */
class Circuit extends THREE.Curve<THREE.Vector3> {
  override getPoint(t: number, out = new THREE.Vector3()): THREE.Vector3 {
    const d = (t % 1) * COUNT, i = Math.floor(d), a = sections[wrap(i)], b = sections[wrap(i + 1)], f = d - i;
    // A curve that leaves and arrives along the road is closer to it than a straight line from slice to slice.
    const bow = f * (1 - f) * step * step / 2 * lerp(a.bend, b.bend, f);
    return out.lerpVectors(a.pos, b.pos, f).addScaledVector(a.right, bow);
  }
  override getPointAt(u: number, out?: THREE.Vector3): THREE.Vector3 { return this.getPoint(u, out); }
  override getLength(): number { return length; }
}
export const curve = new Circuit();

// ---------------------------------------------------------------- finding roads from a place on the map

const CELL = 12, REACH = 16;
type Near = { s: Section; next: Section; main: boolean };
const cells = new Map<number, Near[]>();
const key = (i: number, j: number) => (i + 512) * 1024 + j + 512;
function file(list: Section[], closed: boolean): void {
  list.forEach((s, i) => {
    const next = list[i + 1] ?? (closed ? list[0] : undefined);
    if (!next) return;
    const out = s.half + Math.max(s.left, s.spare) + REACH, item = { s, next, main: closed };
    for (let a = Math.floor((s.pos.x - out) / CELL); a <= Math.floor((s.pos.x + out) / CELL); a++) {
      for (let b = Math.floor((s.pos.z - out) / CELL); b <= Math.floor((s.pos.z + out) / CELL); b++) {
        const held = cells.get(key(a, b));
        if (held) held.push(item); else cells.set(key(a, b), [item]);
      }
    }
  });
}
file(sections, true);
file(branch, false);

/** Roads at least this high are their own level; nothing passes under a lower one. */
const LEVEL = 3.5;

/**
 * Height of the road at a place. Where the bridge passes over the straight there are two answers, so `near` says how
 * high the one asking is now. Beside the roads the ground is flat.
 */
export function arenaHeight(x: number, z: number, near = 0): number {
  const list = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!list) return 0;
  let best: Near | undefined, least = Infinity;
  for (const n of list) {
    const y = n.s.pos.y;
    if (y <= 0 && n.next.pos.y <= 0) continue;
    if (y > LEVEL && near < y * .5) continue;
    const d = (n.s.pos.x - x) ** 2 + (n.s.pos.z - z) ** 2;
    if (d < least) { least = d; best = n; }
  }
  if (!best || least > (best.s.half + best.s.spare + 5) ** 2) return 0;
  const { s, next } = best, a = (x - s.pos.x) * s.tangent.x + (z - s.pos.z) * s.tangent.z;
  const b = (next.pos.x - x) * next.tangent.x + (next.pos.z - z) * next.tangent.z;
  return lerp(s.pos.y, next.pos.y, clamp(a / (a + b), -1, 2));
}

/** Metres from the nearest wall face at or near height `y`: negative on a road, positive beside it. Far away is 99. */
export function offRoad(x: number, z: number, y?: number): number {
  const list = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  let least = 99;
  if (list) for (const { s, next } of list) {
    if (y !== undefined && Math.abs(s.pos.y - y) > 5) continue;
    const a = (x - s.pos.x) * s.tangent.x + (z - s.pos.z) * s.tangent.z, b = (next.pos.x - x) * next.tangent.x + (next.pos.z - z) * next.tangent.z;
    if (a < 0 || b < 0) continue;
    const t = a / (a + b || 1), aside = lerp((x - s.pos.x) * s.right.x + (z - s.pos.z) * s.right.z, (x - next.pos.x) * next.right.x + (z - next.pos.z) * next.right.z, t);
    least = Math.min(least, Math.abs(aside) - lerp(wallAt(s, aside), wallAt(next, aside), t));
  }
  return least;
}

// ---------------------------------------------------------------- walls

export interface WallPoint { x: number; y: number; z: number }
/** A closed loop of wall. `inside` is a function of the piece's middle that points at drivable ground. */
export interface WallLoop { name: string; points: WallPoint[]; /** Is the road on the right of the line as listed? */ roadRight: boolean }

const edge = (s: Section, dir: number): WallPoint => { const p = spot(s, wallAt(s, dir) * dir); return { x: p.x, y: p.y, z: p.z }; };

/** Where line `a` first meets line `b`: the index of the piece in each and the place. */
function meet(a: WallPoint[], b: WallPoint[], backwards = false) {
  for (let n = 0; n < a.length - 1; n++) {
    const i = backwards ? a.length - 2 - n : n, p = a[i], q = a[i + 1];
    for (let j = 0; j < b.length - 1; j++) {
      const r = b[j], s = b[j + 1], dx = q.x - p.x, dz = q.z - p.z, ex = s.x - r.x, ez = s.z - r.z, det = dx * ez - dz * ex;
      if (Math.abs(det) < 1e-9) continue;
      const t = ((r.x - p.x) * ez - (r.z - p.z) * ex) / det, u = ((r.x - p.x) * dz - (r.z - p.z) * dx) / det;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return { i, j, at: { x: p.x + dx * t, y: lerp(p.y, q.y, t), z: p.z + dz * t } };
    }
  }
  throw new Error('arena: the shortcut does not meet the circuit');
}

const apart = (a: WallPoint, b: WallPoint) => Math.hypot(a.x - b.x, a.z - b.z);

/** Replace the corner at one point of a loop by a curve that starts and ends `reach` metres either side of it. */
function soften(loop: WallPoint[], corner: WallPoint, reach: number, pieces: number): WallPoint[] {
  const n = loop.length, at = loop.indexOf(corner), walk = (dir: number) => {
    let k = 0, far = 0;
    while (far < reach) { far += apart(loop[(at + dir * k + n * 2) % n], loop[(at + dir * (k + 1) + n * 2) % n]); k++; }
    return k;
  };
  const back = walk(-1), on = walk(1), p = loop[(at - back + n) % n], q = loop[(at + on) % n];
  // Aim each end of the curve the way its own wall is running there.
  const way = (a: WallPoint, b: WallPoint) => { const d = apart(a, b) || 1; return { x: (b.x - a.x) / d, z: (b.z - a.z) / d }; };
  const u = way(loop[(at - back - 1 + n) % n], p), v = way(loop[(at + on + 1) % n], q);
  const meeting = Math.max(-.999, Math.min(.999, -(u.x * v.x + u.z * v.z))), turn = Math.acos(meeting), hold = apart(p, q) * (4 / 3) * Math.tan(turn / 4) / (2 * Math.sin(turn / 2));
  const curve: WallPoint[] = [];
  for (let k = 1; k < pieces; k++) {
    const t = k / pieces, a = (1 - t) ** 3, b = 3 * t * (1 - t) ** 2, c = 3 * t * t * (1 - t), d = t ** 3;
    curve.push({
      x: a * p.x + b * (p.x + u.x * hold) + c * (q.x + v.x * hold) + d * q.x, y: lerp(p.y, q.y, t),
      z: a * p.z + b * (p.z + u.z * hold) + c * (q.z + v.z * hold) + d * q.z,
    });
  }
  const kept: WallPoint[] = [];
  for (let k = on; k <= n - back; k++) kept.push(loop[(at + k) % n]);
  return [...kept, ...curve];
}

function buildWalls() {
  const left = sections.map(s => edge(s, -1)), right = sections.map(s => edge(s, 1));
  const inner = branch.map(s => edge(s, -1)), outer = branch.map(s => edge(s, 1));
  const from = Math.round(leaves / step) - 4, to = Math.round(rejoins / step) + 4;
  const passing = right.slice(from, to + 1);
  // The shortcut opens the circuit's right-hand wall: its own outer wall takes over from one meeting to the other.
  const a = meet(outer, passing), b = meet(outer, passing, true);
  const around = [...right.slice(0, from + a.j + 1), a.at, ...outer.slice(a.i + 1, b.i + 1), b.at, ...right.slice(from + b.j + 1)];
  // Between the two roads stands an island of its own, rounded where they part and where they join.
  const c = meet(inner, passing), d = meet(inner, passing, true);
  const roadside = [c.at, ...passing.slice(c.j + 1, d.j + 1), d.at], dockside = [c.at, ...inner.slice(c.i + 1, d.i + 1), d.at];
  let between = [c.at, ...roadside.slice(1, -1), d.at, ...dockside.slice(1, -1).reverse()];
  between = soften(soften(between, c.at, 2.6, 9), d.at, 2.6, 9);
  const open = soften(soften(around, a.at, 10, 10), b.at, 12, 12);
  // The divider on the straight is narrow and blunt at the ends, so that a car that brushes it slides by.
  const split: WallPoint[] = [], s0 = sectionAt((island.from + island.to) / 2), reach = (island.to - island.from) / 2, full = island.width / 2, tip = .38;
  const put = (aside: number, ahead: number) => { const p = spot(s0, aside, ahead); split.push({ x: p.x, y: p.y, z: p.z }); };
  for (const dir of [1, -1]) {
    for (let u = -reach + tip; u < reach - tip; u += 1.2) put(dir * lerp(tip, full, smoothstep(reach - tip, reach - 11, Math.abs(u))), dir * u);
    for (let k = 0; k < 7; k++) put(dir * tip * Math.cos(k / 7 * Math.PI), dir * (reach - tip + tip * Math.sin(k / 7 * Math.PI)));
  }
  const loops: WallLoop[] = [
    { name: 'left', points: left, roadRight: true }, { name: 'right', points: open, roadRight: false },
    { name: 'between', points: between, roadRight: false }, { name: 'island', points: split, roadRight: true },
  ];
  return { loops, opens: { leave: a.at, join: b.at, front: c.at, back: d.at } };
}
export const { loops: walls, opens } = buildWalls();

/** Half the width blocked by the divider, easing in well before it so that drivers choose a side in time. */
export function blocked(distance: number): number {
  const d = (distance % length + length) % length, full = island.width / 2 + 1.5;
  return full * smoothstep(island.from - 75, island.from - 8, d) * (1 - smoothstep(island.to + 4, island.to + 30, d));
}

// ---------------------------------------------------------------- bends, for the co-driver and the chevron boards

export interface Bend { from: number; to: number; /** 1 left, -1 right. */ side: number; /** Of the middle of the road, and of its inner edge. */ radius: number; inner: number }
function findBends(list: Section[], closed: boolean, least: number): Bend[] {
  const out: Bend[] = [];
  let open: Bend | undefined, peak = 0;
  for (const s of [...list, closed ? list[0] : undefined]) {
    const dir = s && Math.abs(s.bend) > least ? Math.sign(s.bend) : 0;
    if (open && dir !== open.side) {
      open.to = s?.distance || list[list.length - 1].distance;
      open.radius = 1 / peak;
      if (open.to - open.from > 12) out.push(open);
      open = undefined;
    }
    if (!s || !dir) continue;
    if (!open) { open = { from: s.distance, to: 0, side: dir, radius: 0, inner: Infinity }; peak = 0; }
    peak = Math.max(peak, Math.abs(s.bend));
    open.inner = Math.min(open.inner, 1 / Math.abs(s.bend) - s.half);
  }
  return out;
}
export const bends = findBends(sections, true, 1 / 260);
export const branchBends = findBends(branch, false, 1 / 120);
