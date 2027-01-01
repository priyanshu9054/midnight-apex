import * as THREE from 'three';
import { clamp, clamp01, lerp, smoothstep } from '../../util/math';
import { sampleFrames, type Frame } from '../roadkit';

/**
 * The shape of Aoba Island: hills, coast and the road laid over them. No
 * graphics in here, so races can be simulated on it without drawing anything.
 */

/** Half the paved width. The painted edge line sits just inside it. */
export const HALF = 6;
export const SEA = -12;
/** The height grid: metres between samples, samples per side, and the corner it starts from. */
export const CELL = 4, SIDE = 1024, WEST = -1948, SOUTH = -1728;

/** Centre line, as x, z and height. The start line is at the origin, heading +Z. */
const LINE: [number, number, number][] = [
  [0, -150, 0], [0, 0, 0], [0, 170, 0], [-8, 300, 1], [-62, 398, 4], [-172, 436, 7],
  [-262, 498, 10], [-292, 612, 14], [-392, 694, 20], [-536, 690, 27], [-650, 768, 36],
  [-694, 896, 45], [-640, 1016, 52], [-534, 1036, 55], [-458, 956, 55], [-372, 898, 52],
  [-268, 938, 47], [-196, 1046, 41], [-84, 1128, 34], [44, 1150, 28], [150, 1226, 23],
  [288, 1206, 18], [446, 1088, 13], [556, 952, 10], [616, 790, 7], [700, 636, 4],
  [838, 500, 2], [902, 340, 2], [852, 170, 4], [724, 74, 8], [640, -26, 13], [668, -140, 16],
  [742, -238, 15], [736, -372, 10], [628, -462, 6], [500, -452, 4], [386, -520, 3], [226, -500, 1],
  [88, -412, 0], [14, -290, 0],
];
/** Where the tarmac gives way to packed earth and back, as points the road passes. */
const DIRT_FROM = [770, 104], DIRT_TO = [560, -452];

// ---------------------------------------------------------------- noise

function cellHash(x: number, z: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise, 0 to 1. */
export function noise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  let u = x - ix, v = z - iz;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = cellHash(ix, iz), b = cellHash(ix + 1, iz), c = cellHash(ix, iz + 1), d = cellHash(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x: number, z: number, octaves: number): number {
  let sum = 0, level = .5, total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += level * noise(x, z); total += level;
    level *= .5;
    const t = x * 1.62 - z * 1.18 + 17.3; z = x * 1.18 + z * 1.62 + 9.1; x = t;
  }
  return sum / total;
}

// ---------------------------------------------------------------- land before the road

/** Mountains, as x, z, height and radius. */
const PEAKS = [[-60, 1800, 330, 340], [-520, 1660, 250, 290], [400, 1730, 200, 280], [-1010, 1010, 240, 230], [150, 640, 58, 210]];
const bump = (x: number, z: number, cx: number, cz: number, r: number) => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (r * r));

/** How much this spot belongs to the farmed plain around the start, 0 to 1. */
export function plain(x: number, z: number): number {
  return 1 - smoothstep(.72, 1.12, Math.hypot((x - 60) / 520, (z + 90) / 400));
}

function land(x: number, z: number): number {
  const ragged = (fbm(x * .0017 + 3, z * .0017, 4) - .5) * 460;
  const south = Math.hypot((x - 60) / 1.04, (z - 330) / 1.12) + ragged + 620 * bump(x, z, 1240, 330, 300);
  const north = Math.hypot(x + 120, (z - 1640) * 1.15) + ragged;
  return Math.max(1 - smoothstep(960, 1260, south), 1 - smoothstep(560, 860, north));
}

function wild(x: number, z: number): number {
  const shore = land(x, z);
  if (shore <= 0) return -34;
  let h = fbm(x * .0023, z * .0023, 5) * 46 - 11 + (fbm(x * .017, z * .017, 3) - .5) * 3.2;
  const flat = plain(x, z);
  h = lerp(h, .4 + (fbm(x * .006, z * .006, 2) - .5) * 2.4, flat);
  h = lerp(h, 10.5, .9 * bump(x, z, 540, 960, 170));
  let peaks = 0;
  for (const [px, pz, height, radius] of PEAKS) peaks += height * bump(x, z, px, pz, radius);
  if (peaks > 1) h += peaks * (.52 + .85 * (1 - Math.abs(2 * fbm(x * .0042, z * .0042, 4) - 1)) ** 2);
  h = lerp(h, -.03, 1 - smoothstep(58, 120, Math.hypot(x, z - 6)));
  return lerp(-34, h, shore);
}

// ---------------------------------------------------------------- the road

const curve = new THREE.CatmullRomCurve3(LINE.map(([x, z, y]) => new THREE.Vector3(x, y, z)), true, 'centripetal');
curve.arcLengthDivisions = 3200;
const length = curve.getLength();
const frames = sampleFrames(curve, Math.round(length / 4), true);
const COUNT = frames.length;
const px = Float64Array.from(frames, f => f.pos.x), pz = Float64Array.from(frames, f => f.pos.z), py = Float64Array.from(frames, f => f.pos.y);

/** Frames worth testing for any spot, so finding the road costs a couple of dozen comparisons. */
const TILE = 32, TILES = Math.ceil(SIDE * CELL / TILE), REACH = 120;
const tiles: (Uint16Array | undefined)[] = new Array(TILES * TILES);
for (let tz = 0; tz < TILES; tz++) for (let tx = 0; tx < TILES; tx++) {
  const x = WEST + (tx + .5) * TILE, z = SOUTH + (tz + .5) * TILE;
  let best = Infinity;
  for (let i = 0; i < COUNT; i++) best = Math.min(best, (px[i] - x) ** 2 + (pz[i] - z) ** 2);
  best = Math.sqrt(best);
  if (best > REACH + TILE) continue;
  const near: number[] = [], limit = (best + TILE * 1.5 + 4) ** 2;
  for (let i = 0; i < COUNT; i++) if ((px[i] - x) ** 2 + (pz[i] - z) ** 2 < limit) near.push(i);
  tiles[tz * TILES + tx] = Uint16Array.from(near);
}

export interface RoadSpot {
  /** Metres from the centre line; Infinity when the road is out of reach. */
  away: number;
  /** Signed offset, positive to the left of the driving direction. */
  lateral: number;
  /** Distance along the road, and the road's height there. */
  along: number;
  height: number;
}
const scratch: RoadSpot = { away: Infinity, lateral: 0, along: 0, height: 0 };

/** The nearest point of the road. The result is reused by the next call. */
export function nearestRoad(x: number, z: number, out = scratch): RoadSpot {
  const tx = Math.floor((x - WEST) / TILE), tz = Math.floor((z - SOUTH) / TILE);
  const list = tx < 0 || tz < 0 || tx >= TILES || tz >= TILES ? undefined : tiles[tz * TILES + tx];
  out.away = Infinity;
  if (!list) return out;
  let best = Infinity, at = 0, part = 0;
  for (let n = 0; n < list.length; n++) {
    const i = list[n], j = i + 1 === COUNT ? 0 : i + 1;
    const dx = px[j] - px[i], dz = pz[j] - pz[i];
    const t = clamp01(((x - px[i]) * dx + (z - pz[i]) * dz) / (dx * dx + dz * dz));
    const d = (px[i] + dx * t - x) ** 2 + (pz[i] + dz * t - z) ** 2;
    if (d < best) { best = d; at = i; part = t; }
  }
  const j = at + 1 === COUNT ? 0 : at + 1, dx = px[j] - px[at], dz = pz[j] - pz[at];
  out.away = Math.sqrt(best);
  out.lateral = dz * (x - px[at]) - dx * (z - pz[at]) >= 0 ? out.away : -out.away;
  out.along = (at + part) * length / COUNT;
  out.height = py[at] + (py[j] - py[at]) * part;
  return out;
}

const alongAt = ([x, z]: number[]) => nearestRoad(x, z).along;
const dirtFrom = alongAt(DIRT_FROM), dirtTo = alongAt(DIRT_TO);
/** 0 on tarmac, 1 on packed earth. */
export const dirtAt = (along: number) => smoothstep(dirtFrom - 7, dirtFrom + 7, along) * (1 - smoothstep(dirtTo - 7, dirtTo + 7, along));

// ---------------------------------------------------------------- finished ground

/** Land with the road's cuttings and embankments shaped into it. */
function shaped(x: number, z: number): number {
  const base = wild(x, z), road = nearestRoad(x, z);
  if (road.away > REACH) return base;
  const bank = clamp(9 + Math.abs(base - road.height) * 2.1, 12, 84);
  return lerp(road.height, base, smoothstep(HALF + 2, HALF + 2 + bank, road.away));
}

/** Height at every grid point, row by row from the south-west corner. */
export const heights = new Float32Array(SIDE * SIDE);
/** Metres from the road's edge at every grid point, at most 120. */
export const roadside = new Float32Array(SIDE * SIDE);
for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
  const x = WEST + i * CELL, z = SOUTH + j * CELL;
  heights[j * SIDE + i] = shaped(x, z);
  roadside[j * SIDE + i] = Math.min(REACH, scratch.away) - HALF;
}

function sampleGrid(grid: Float32Array, x: number, z: number): number {
  const u = clamp((x - WEST) / CELL, 0, SIDE - 1.001), v = clamp((z - SOUTH) / CELL, 0, SIDE - 1.001);
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * SIDE + i;
  return (grid[k] * (1 - a) + grid[k + 1] * a) * (1 - b) + (grid[k + SIDE] * (1 - a) + grid[k + SIDE + 1] * a) * b;
}

/** Height of whatever a car would be standing on. */
export function islandHeight(x: number, z: number): number {
  const road = nearestRoad(x, z);
  if (road.away <= HALF + 2) return road.height;
  const ground = sampleGrid(heights, x, z);
  return road.away < HALF + 7 ? lerp(road.height, ground, smoothstep(HALF + 2, HALF + 7, road.away)) : ground;
}

export const slopeAt = (x: number, z: number, reach = 6) => Math.hypot(
  sampleGrid(heights, x + reach, z) - sampleGrid(heights, x - reach, z),
  sampleGrid(heights, x, z + reach) - sampleGrid(heights, x, z - reach)) / (2 * reach);

/** Chance of trees, 0 to 1. Woods fill the hills and leave the plain, the village and the shore open. */
export function woods(x: number, z: number): number {
  const patch = smoothstep(.44, .62, fbm(x * .0052 + 40, z * .0052, 3));
  return clamp01(patch * (1 - .93 * plain(x, z)) * (1 - 1.3 * bump(x, z, 540, 960, 190)) * (1 - smoothstep(130, 230, sampleGrid(heights, x, z))));
}

// ---------------------------------------------------------------- bends, for the co-driver

export interface Bend { from: number; to: number; /** 1 left, -1 right. */ side: number; radius: number }

/** Curvature of the centre line at each frame, positive to the left. */
export const curvature = Float32Array.from(frames, (_, i) => {
  const reach = 4, a = frames[(i - reach + COUNT) % COUNT], b = frames[(i + reach) % COUNT];
  const cross = a.tangent.z * b.tangent.x - a.tangent.x * b.tangent.z;
  return Math.asin(clamp(cross, -1, 1)) / (2 * reach * length / COUNT);
});

export const bends: Bend[] = [];
{
  let open: Bend | undefined, peak = 0;
  for (let i = 0; i < COUNT; i++) {
    const c = curvature[i], side = Math.abs(c) > 1 / 210 ? Math.sign(c) : 0;
    if (open && side !== open.side) {
      open.to = i * length / COUNT; open.radius = 1 / peak;
      if (open.to - open.from > 16) bends.push(open);
      open = undefined;
    }
    if (!open && side) { open = { from: i * length / COUNT, to: 0, side, radius: 0 }; peak = 0; }
    peak = Math.max(peak, Math.abs(c));
  }
}

export { curve, frames, length, type Frame };
