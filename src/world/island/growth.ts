import * as THREE from 'three';
import { lerp, smoothstep } from '../../util/math';
import { dice } from './dice';

/**
 * The island's trees, grown branch by branch. Shapes follow real species of the
 * Japanese countryside: konara oak, keyaki, sugi cedar both in plantations and
 * standing alone, red pine and roadside shrubs.
 */
export const KONARA = 0, KEYAKI = 1, SUGI = 2, SHRUB = 3, LONE_SUGI = 4, PINE = 5, SPECIES = 6;

/** A bough or trunk: points along its middle with a thickness at each. */
interface Limb { at: THREE.Vector3[]; r: number[]; rank: number }
/** A leafy twig drawn on a card. It hangs on to the tree at `from`. */
interface Spray { from: THREE.Vector3; along: THREE.Vector3; face: THREE.Vector3; long: number; wide: number; droop: number }

export interface Level { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry }
export interface Model {
  /** Everything, for trees beside the road, and a thinned version for those behind them. */
  full: Level; light: Level;
  /** Height and half width as grown. */
  high: number; half: number;
  bark: number;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = v(0, 1, 0);

class Plant {
  readonly limbs: Limb[] = [];
  readonly sprays: Spray[] = [];
  readonly rng: () => number;
  constructor(seed: number) { this.rng = dice(seed); }

  /** Any number between two others. */
  between(a: number, b: number): number { return a + (b - a) * this.rng(); }

  /** A line that wanders off in some direction, rising or sinking as it goes. */
  wander(from: THREE.Vector3, dir: THREE.Vector3, length: number, bits: number, crooked: number, lift: number): THREE.Vector3[] {
    const d = dir.clone().normalize(), p = from.clone(), out = [p.clone()];
    for (let i = 0; i < bits; i++) {
      d.x += (this.rng() - .5) * crooked; d.y += (this.rng() - .5) * crooked + lift / bits; d.z += (this.rng() - .5) * crooked;
      out.push(p.addScaledVector(d.normalize(), length / bits).clone());
    }
    return out;
  }

  /** `bulge` above 1 keeps a limb thick for longer before it thins out. */
  limb(at: THREE.Vector3[], from: number, to: number, rank: number, bulge = 1): THREE.Vector3[] {
    this.limbs.push({ at, rank, r: at.map((_, i) => lerp(from, to, (i / (at.length - 1)) ** bulge)) });
    return at;
  }

  /** A trunk with points close together at the foot, where it spreads into the ground. */
  trunk(top: THREE.Vector3, from: number, to: number, crooked: number, bulge = 1): THREE.Vector3[] {
    const heights = [-.5, .02, .14, .30, .55, .95, 1.6], a = this.rng() * 6.283, b = this.rng() * 6.283, bits = Math.ceil((top.y - 1.6) / 1.15);
    for (let i = 1; i <= bits; i++) heights.push(1.6 + (top.y - 1.6) * i / bits);
    return this.limb(heights.map(y => {
      const t = Math.max(0, y) / top.y, loose = crooked * smoothstep(.04, .5, t) * (1 - t * .4);
      return v(top.x * t * t + Math.sin(y * .9 + a) * loose, y, top.z * t * t + Math.sin(y * 1.15 + b) * loose);
    }), from, to, 0, bulge);
  }

  along(line: THREE.Vector3[], t: number): { at: THREE.Vector3; dir: THREE.Vector3 } {
    const f = Math.min(.9999, Math.max(0, t)) * (line.length - 1), i = Math.floor(f);
    return { at: line[i].clone().lerp(line[i + 1], f - i), dir: line[i + 1].clone().sub(line[i]).normalize() };
  }

  /** A direction that leaves `dir` at some angle, turned `round` it. */
  fork(dir: THREE.Vector3, angle: number, round: number): THREE.Vector3 {
    const side = Math.abs(dir.y) > .95 ? v(1, 0, 0).cross(dir) : v(0, 1, 0).cross(dir);
    side.normalize().applyAxisAngle(dir, round);
    return dir.clone().multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle)).normalize();
  }

  spray(from: THREE.Vector3, along: THREE.Vector3, long: number, wide: number, droop: number, towards = UP, turn = .9): void {
    // The leaves of a twig lie mostly flat and face the light, each twig a little differently.
    const d = along.clone().normalize(), face = towards.clone().addScaledVector(d, -towards.dot(d));
    if (face.lengthSq() < .02) face.set(d.z, .2, -d.x);
    face.normalize().applyAxisAngle(d, (this.rng() - .5) * 2 * turn);
    this.sprays.push({ from, along: d, face, long, wide, droop });
  }

  /** A side twig with leaves along it. */
  twig(from: THREE.Vector3, dir: THREE.Vector3, length: number, thick: number, leaves: number, size: number, lift: number, droop: number): void {
    const line = this.limb(this.wander(from, dir, length, 3, .28, lift), thick, .008, 2);
    for (let i = 0; i < leaves; i++) {
      const t = leaves === 1 ? .9 : .30 + .70 * i / (leaves - 1), p = this.along(line, t), last = i === leaves - 1;
      const out = last ? p.dir : this.fork(p.dir, this.between(.5, .95), this.rng() * 6.283);
      const light = v(p.at.x * .16, 1, p.at.z * .16).normalize();
      this.spray(p.at, out, size * this.between(.82, 1.2), size * this.between(.72, 1.0), droop, light, 1.15);
    }
  }
}

/** Oak of the village woods: a crooked trunk that stays single, and a broad round crown. */
function konara(p: Plant): void {
  const trunk = p.trunk(v(.35, 7.4, -.25), .31, .07, .20, .8);
  for (let k = 0; k < 16; k++) {
    const t = k / 15, { at } = p.along(trunk, lerp(.56, .985, t)), a = k * 2.4 + p.rng() * .5, tilt = lerp(1.18, .30, t ** 1.2) + p.between(-.08, .08);
    const out = v(Math.sin(tilt) * Math.cos(a), Math.cos(tilt), Math.sin(tilt) * Math.sin(a)), length = lerp(3.9, 2.6, t) * p.between(.90, 1.06);
    const bough = p.limb(p.wander(at, out, length, 6, .26, lerp(.55, .05, t)), lerp(.135, .06, t), .018, 1, .8);
    for (let i = 0; i < 7; i++) {
      const s = lerp(.30, .96, i / 6), q = p.along(bough, s);
      p.twig(q.at, p.fork(q.dir, p.between(.6, 1.1), i * 2.6 + p.rng()), lerp(1.55, .9, s) * p.between(.8, 1.15), .028, 4, 1.28, .25, .14);
    }
    const tip = p.along(bough, .99);
    p.spray(tip.at, tip.dir, 1.3, 1.1, .1);
  }
}

/** Keyaki: a short trunk that parts into many steep stems and opens like a fan. */
function keyaki(p: Plant): void {
  const trunk = p.trunk(v(.05, 3.0, .06), .37, .25, .05, .7);
  for (let k = 0; k < 11; k++) {
    const t = (k + .5) / 11, a = k * 2.4 + p.rng() * .5, tilt = .07 + .60 * Math.sqrt(t), { at } = p.along(trunk, lerp(.86, .70, t) + p.between(-.02, .03));
    at.x += Math.cos(a) * .10; at.z += Math.sin(a) * .10;
    const out = v(Math.sin(tilt) * Math.cos(a), Math.cos(tilt), Math.sin(tilt) * Math.sin(a)), length = lerp(9.3, 7.3, t) * p.between(.95, 1.04);
    const stem = p.limb(p.wander(at, out, length, 9, .10, -.16 * t), lerp(.155, .115, t), .018, 1, .85);
    for (let i = 0; i < 9; i++) {
      const s = lerp(.40, .97, i / 8), q = p.along(stem, s), outward = v(q.at.x, 0, q.at.z);
      const dir = p.fork(q.dir, p.between(.55, .95), i * 2.4 + p.rng() * .8);
      if (outward.lengthSq() > .1 && p.rng() < .6) dir.addScaledVector(outward.normalize(), .45);
      p.twig(q.at, dir, lerp(2.0, .95, s) * p.between(.8, 1.15), .026, s < .5 ? 3 : 4, 1.34, -.10, .18);
    }
    const tip = p.along(stem, .99);
    p.spray(tip.at, tip.dir, 1.4, 1.1, .05);
  }
}

/** A cushion of cedar foliage at the end of a bough whose tip turns upwards. */
function tuft(p: Plant, at: THREE.Vector3, dir: THREE.Vector3, size: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const out = i === 0 ? dir.clone() : p.fork(dir, p.between(.55, 1.15), i * 2.4 + p.rng() * .9);
    out.y += i === 0 ? .1 : -.12;
    p.spray(at.clone().addScaledVector(dir, (p.rng() - .7) * size * .5), out, size * p.between(.85, 1.25), size * p.between(.75, 1.05), .30, UP, 1.3);
  }
}

/** Cedar in a plantation: a bare straight trunk, dead stubs, and a narrow crown of separate cushions. */
function sugi(p: Plant): void {
  const trunk = p.trunk(v(.10, 16.2, -.06), .29, .03, .02, 1.05);
  for (let k = 0; k < 11; k++) {
    const a = k * 2.4 + p.rng(), { at } = p.along(trunk, p.between(.38, .60));
    p.limb(p.wander(at, v(Math.cos(a), -.15, Math.sin(a)), p.between(.35, 1.1), 2, .3, -.3), .022, .006, 2);
  }
  for (let k = 0; k < 50; k++) {
    const t = (k + p.rng()) / 50, y = lerp(5.9, 15.7, t ** .92), a = k * 2.4 + p.rng() * .9;
    const reach = (2.05 * (1 - t) ** .72 + .30) * smoothstep(-.28, .16, t) * p.between(.62, 1.14);
    const from = v(.10 * (y / 16.2) ** 2, y, -.06 * (y / 16.2) ** 2), dir = v(Math.cos(a), lerp(-.18, .75, t), Math.sin(a));
    const bough = p.limb(p.wander(from, dir, reach, 4, .14, .75), lerp(.040, .018, t), .010, 2), tip = p.along(bough, .97), mid = p.along(bough, .55);
    tuft(p, tip.at, tip.dir, .86 + reach * .20, 6);
    if (reach > .9) tuft(p, mid.at, mid.dir, .84, 3);
  }
  for (let i = 0; i < 4; i++) p.spray(v(.10, 15.5, -.06), p.fork(UP, i ? .5 : .02, i * 2.1), 1.05, .62, .08, v(Math.cos(i * 1.6), .1, Math.sin(i * 1.6)), .4);
}

/** Cedar with room around it: a full cone, its lowest boughs close to the grass. */
function loneSugi(p: Plant): void {
  p.trunk(v(0, 14.3, 0), .33, .03, .02, 1.05);
  for (let k = 0; k < 74; k++) {
    const t = (k + p.rng()) / 74, y = lerp(1.25, 13.7, t ** .94), a = k * 2.4 + p.rng() * .9;
    const reach = (3.35 * (1 - t) ** .86 + .30) * p.between(.66, 1.10), dir = v(Math.cos(a), lerp(-.30, .70, t), Math.sin(a));
    const bough = p.limb(p.wander(v(0, y, 0), dir, reach, 4, .14, .70), lerp(.055, .018, t), .010, 2), tip = p.along(bough, .97), mid = p.along(bough, .6);
    tuft(p, tip.at, tip.dir, .90 + reach * .16, 4);
    if (reach > .9) tuft(p, mid.at, mid.dir, .92 + reach * .08, 3);
  }
  for (let i = 0; i < 4; i++) p.spray(v(0, 13.6, 0), p.fork(UP, i ? .45 : .02, i * 2.1), 1.1, .62, .08, v(Math.cos(i * 1.6), .1, Math.sin(i * 1.6)), .4);
}

/** Red pine of the coast: a leaning, winding trunk and flat plates of needles. */
function pine(p: Plant): void {
  const trunk = p.trunk(v(1.35, 9.4, .6), .27, .06, .34, .9);
  for (let k = 0; k < 12; k++) {
    const t = k / 11, { at } = p.along(trunk, lerp(.56, .99, t)), a = k * 2.4 + p.rng() * .6, tilt = lerp(1.50, .55, t ** 1.5);
    const bough = p.limb(p.wander(at, v(Math.sin(tilt) * Math.cos(a), Math.cos(tilt), Math.sin(tilt) * Math.sin(a)), lerp(3.3, 1.5, t) * p.between(.8, 1.15), 5, .42, .25), lerp(.085, .045, t), .016, 1);
    for (let i = 0; i < 6; i++) {
      const q = p.along(bough, lerp(.36, .99, i / 5)), side = v(-q.dir.z, 0, q.dir.x).normalize().multiplyScalar(i % 2 ? 1 : -1), dir = q.dir.clone().setY(q.dir.y * .4 + .12).addScaledVector(side, i === 5 ? 0 : 1.1);
      const line = p.limb(p.wander(q.at, dir, p.between(.45, .9), 2, .3, .3), .020, .008, 2), end = p.along(line, .95);
      // Each plate is built from tufts that stand up from it and one that lies flat.
      for (let c = 0; c < 3; c++) p.spray(end.at.clone().add(v(p.between(-.3, .3), p.between(-.12, .02), p.between(-.3, .3))), v(p.between(-.5, .5), 1, p.between(-.5, .5)), p.between(.58, .78), p.between(.95, 1.25), 0, v(Math.cos(c * 1.05 + k), 0, Math.sin(c * 1.05 + k)), .3);
      p.spray(end.at.clone().addScaledVector(dir.normalize(), -.45), end.dir.setY(.05), 1.1, 1.1, .1, UP, .35);
    }
  }
}

function shrub(p: Plant): void {
  for (let k = 0; k < 5; k++) {
    const a = k * 1.256 + p.rng() * .5, c = v(Math.cos(a) * .62, p.between(.1, .28), Math.sin(a) * .62), high = p.between(.85, 1.25);
    for (let i = 0; i < 13; i++) {
      const b = i * 2.4 + p.rng(), e = lerp(-.05, 1.45, (i + .5) / 13), d = v(Math.cos(b) * Math.cos(e), Math.sin(e), Math.sin(b) * Math.cos(e));
      const root = c.clone().add(d.clone().multiply(v(.42, .48 * high, .42)));
      if (i % 3 === 0) p.limb([v(c.x * .3, -.1, c.z * .3), c.clone().lerp(root, .5), root], .022, .007, 2);
      p.spray(root, d.clone().add(v(0, .25, 0)), p.between(.68, .92), p.between(.62, .82), .10, d.clone().add(v(0, .5, 0)), 1.0);
    }
  }
}

/** Bark: how each kind's trunk is coloured from the ground up, as linear light. */
type Skin = (y: number, rank: number) => [number, number, number];
const skins: Skin[] = [
  (_, rank) => rank > 1 ? [.085, .068, .050] : [.150, .128, .102],
  (_, rank) => rank > 1 ? [.080, .062, .047] : [.148, .130, .108],
  (y, rank) => rank > 1 ? [.095, .060, .038] : [lerp(.195, .150, smoothstep(0, 9, y)), lerp(.118, .088, smoothstep(0, 9, y)), lerp(.082, .060, smoothstep(0, 9, y))],
  () => [.080, .060, .042],
  (_, rank) => rank > 1 ? [.095, .060, .038] : [.185, .108, .072],
  // Red pine is grey and plated at the foot and orange higher up.
  (y, rank) => { const t = smoothstep(1.2, 5.5, y); return rank > 1 ? [.16, .085, .050] : [lerp(.140, .300, t), lerp(.112, .125, t), lerp(.088, .058, t)]; },
];

/** How much of the sky a point sees past the foliage around it. */
function openness(at: THREE.Vector3, out: THREE.Vector3, cover: THREE.Vector3[], reach: number, weight: number): number {
  let shut = 0;
  for (const c of cover) {
    const x = c.x - at.x, y = c.y - at.y, z = c.z - at.z, d2 = x * x + y * y + z * z;
    if (d2 > reach * reach || d2 < .02) continue;
    const d = Math.sqrt(d2), facing = (x * out.x * .55 + y * (.75 + out.y * .25) + z * out.z * .55) / d;
    if (facing > 0) shut += facing * (1 - d / reach);
  }
  return Math.exp(-shut * weight);
}

function woodMesh(limbs: Limb[], kind: number, sides: number[], light: boolean, cover: THREE.Vector3[], weight: number): THREE.BufferGeometry {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], color: number[] = [], index: number[] = [];
  const u = new THREE.Vector3(), w = new THREE.Vector3(), axis = new THREE.Vector3(), n = new THREE.Vector3(), q = new THREE.Vector3();
  limbs.forEach((limb, which) => {
    const S = sides[limb.rank];
    if (!S) return;
    const lobes = which * 1.7 + 1, keep = limb.at.map((_, i) => i).filter(i => !light || limb.rank === 0 && i < 4 || i % 2 === 0 || i === limb.at.length - 1);
    const round = (i: number, a: number) => {
      // The foot of a trunk spreads into ridges that run down into roots.
      const y = Math.max(0, limb.at[i].y), foot = limb.rank ? 0 : Math.exp(-y / .36), ridge = limb.rank ? 0 : Math.exp(-y / .75);
      return limb.r[i] * (1 + foot * .40 + ridge * (.15 * Math.cos(a * 5 + lobes) + .10 * Math.cos(a * 3 - lobes * 2)) + (limb.rank ? 0 : .035 * Math.cos(a * 4 + y * 1.3)));
    };
    let run = 0, base = position.length / 3;
    u.set(1, 0, 0);
    keep.forEach((i, ring) => {
      const before = limb.at[keep[Math.max(0, ring - 1)]], after = limb.at[keep[Math.min(keep.length - 1, ring + 1)]];
      axis.copy(after).sub(before).normalize();
      if (ring === 0 && Math.abs(axis.x) > .9) u.set(0, 0, 1);
      u.addScaledVector(axis, -u.dot(axis)).normalize(); w.crossVectors(axis, u);
      if (ring) run += limb.at[i].distanceTo(before);
      const j0 = keep[Math.max(0, ring - 1)], j1 = keep[Math.min(keep.length - 1, ring + 1)], far = Math.max(.01, before.distanceTo(after));
      const wraps = limb.rank === 0 ? 2 : 1, [r, g, b] = skins[kind](limb.at[i].y, limb.rank);
      let first = 0;
      for (let s = 0; s <= S; s++) {
        const a = s / S * Math.PI * 2, radius = round(i, a), slope = (round(j0, a) - round(j1, a)) / far;
        n.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
        q.copy(limb.at[i]).addScaledVector(n, radius);
        n.addScaledVector(axis, slope).normalize();
        position.push(q.x, q.y, q.z); normal.push(n.x, n.y, n.z); uv.push(s / S * wraps, run / (limb.rank === 0 ? 2.1 : 1.3));
        const shade = s === S ? first : (.25 + .75 * openness(q, n, cover, 3.4, weight)) * (limb.rank ? 1 : lerp(.55, 1, smoothstep(-.1, .5, limb.at[i].y)));
        if (!s) first = shade;
        // Moss on the damp side of the foot.
        const moss = limb.rank ? 0 : Math.exp(-Math.max(0, limb.at[i].y) / .45) * smoothstep(-.3, .8, Math.sin(a + lobes)) * .7;
        color.push(shade * r, shade * lerp(g, .105, moss), shade * lerp(b, .030, moss));
      }
    });
    for (let ring = 0; ring < keep.length - 1; ring++) for (let s = 0; s < S; s++) {
      const a = base + ring * (S + 1) + s, b = a + S + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  });
  return build({ position: [position, 3], normal: [normal, 3], uv: [uv, 2], color: [color, 3] }, index);
}

function build(parts: Record<string, [number[], number]>, index: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, [values, size]] of Object.entries(parts)) g.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  g.setIndex(index);
  return g;
}

function leafMesh(sprays: Spray[], light: boolean, heartOf: (spray: Spray) => THREE.Vector3, cover: THREE.Vector3[], weight: number): THREE.BufferGeometry {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], shade: number[] = [], index: number[] = [];
  const side = new THREE.Vector3(), q = new THREE.Vector3(), out = new THREE.Vector3();
  for (const s of sprays) {
    const heart = heartOf(s), base = position.length / 3, grow = light ? 1.42 : 1, long = s.long * grow, wide = s.wide * grow / 2;
    side.crossVectors(s.along, s.face).normalize();
    // Twigs fold along the middle and bend under their own weight; far off a flat card will do.
    for (const y of [0, 1]) for (const x of light ? [-1, 1] : [-1, 0, 1]) {
      q.copy(s.from).addScaledVector(s.along, (y - (light ? .24 : .04)) * long).addScaledVector(side, x * wide).addScaledVector(s.face, -Math.abs(x) * wide * .34);
      q.y -= s.droop * long * y * (.6 + .4 * Math.abs(x));
      position.push(q.x, q.y, q.z);
      out.copy(q).sub(heart); out.y *= 1.1; out.normalize().addScaledVector(s.face, .24); out.y += .22; out.normalize();
      normal.push(out.x, out.y, out.z);
      uv.push(x * .5 + .5, y);
      shade.push(.20 + .95 * openness(q, out, cover, 2.6, weight));
    }
    if (light) index.push(base, base + 1, base + 3, base, base + 3, base + 2);
    else index.push(base, base + 1, base + 4, base, base + 4, base + 3, base + 1, base + 2, base + 5, base + 1, base + 5, base + 4);
  }
  return build({ position: [position, 3], normal: [normal, 3], uv: [uv, 2], shade: [shade, 1] }, index);
}

const growers = [konara, keyaki, sugi, shrub, loneSugi, pine];
/** Which bark each kind wears: 0 furrowed plates, 1 smooth and flaking, 2 long strips. */
const barks = [0, 1, 2, 1, 2, 0];

export function grow(kind: number): Model {
  const p = new Plant(4100 + kind * 97);
  growers[kind](p);
  const cover = p.sprays.map(s => s.from.clone().addScaledVector(s.along, s.long * .5)), heart = new THREE.Vector3();
  for (const c of cover) heart.addScaledVector(c, 1 / cover.length);
  heart.y -= kind === SHRUB ? .35 : .9;
  // The same total of shade whether a tree has a hundred twigs or four hundred.
  const weight = 9 / Math.max(8, cover.reduce((sum, c, i) => sum + (i % 7 ? 0 : cover.filter(o => o.distanceTo(c) < 2.6).length), 0) / Math.ceil(cover.length / 7));
  const thin = p.sprays.filter((_, i) => i * .618 % 1 < .44);
  // A tall cone is lit like a column: each layer faces away from the trunk beside it.
  const tall = kind === SUGI || kind === LONE_SUGI, heartOf = (spray: Spray) => tall ? v(heart.x, spray.from.y - .9, heart.z) : heart;
  const full = { wood: woodMesh(p.limbs, kind, [12, 7, 3], false, cover, weight), leaves: leafMesh(p.sprays, false, heartOf, cover, weight) };
  const light = { wood: woodMesh(p.limbs, kind, [6, kind === KEYAKI ? 4 : 3, 0], true, cover, weight), leaves: leafMesh(thin, true, heartOf, cover, weight) };
  const box = new THREE.Box3().setFromBufferAttribute(full.leaves.attributes.position as THREE.BufferAttribute).union(new THREE.Box3().setFromBufferAttribute(light.leaves.attributes.position as THREE.BufferAttribute));
  return { full, light, high: box.max.y + .1, half: Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z) + .1, bark: barks[kind] };
}
