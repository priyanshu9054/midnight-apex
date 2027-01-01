import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { lerp, smoothstep } from '../../util/math';
import { dice } from './dice';
import { barkTexture, leafTexture } from './foliage';

/**
 * What grows on the island. The trees are ready-made models by LOLIPOP and LoneFennec, fitted to it by
 * art/scripts/import_trees.py: oak and maple in the woods, sugi cedar in plantations and standing
 * alone, pine by the sea. Roadside shrubs are grown here, twig by twig.
 */
export const KONARA = 0, KEYAKI = 1, SUGI = 2, SHRUB = 3, LONE_SUGI = 4, PINE = 5, KONARA_B = 6, KEYAKI_B = 7, PINE_B = 8, SPECIES = 9;
/** The second shape some kinds come in. */
export const OTHER: Record<number, number> = { [KONARA]: KONARA_B, [KEYAKI]: KEYAKI_B, [PINE]: PINE_B };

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
  bark: number; leaf: number;
}
export interface Flora { models: Model[]; barks: { map: THREE.Texture; normalMap?: THREE.Texture }[]; leaves: THREE.Texture[] }

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = v(0, 1, 0);

class Plant {
  readonly limbs: Limb[] = [];
  readonly sprays: Spray[] = [];
  readonly rng: () => number;
  constructor(seed: number) { this.rng = dice(seed); }

  /** Any number between two others. */
  between(a: number, b: number): number { return a + (b - a) * this.rng(); }

  /** `bulge` above 1 keeps a limb thick for longer before it thins out. */
  limb(at: THREE.Vector3[], from: number, to: number, rank: number, bulge = 1): THREE.Vector3[] {
    this.limbs.push({ at, rank, r: at.map((_, i) => lerp(from, to, (i / (at.length - 1)) ** bulge)) });
    return at;
  }

  spray(from: THREE.Vector3, along: THREE.Vector3, long: number, wide: number, droop: number, towards = UP, turn = .9): void {
    // The leaves of a twig lie mostly flat and face the light, each twig a little differently.
    const d = along.clone().normalize(), face = towards.clone().addScaledVector(d, -towards.dot(d));
    if (face.lengthSq() < .02) face.set(d.z, .2, -d.x);
    face.normalize().applyAxisAngle(d, (this.rng() - .5) * 2 * turn);
    this.sprays.push({ from, along: d, face, long, wide, droop });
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

function woodMesh(limbs: Limb[], sides: number[], light: boolean, cover: THREE.Vector3[], weight: number): THREE.BufferGeometry {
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
      const wraps = limb.rank === 0 ? 2 : 1, [r, g, b] = [.080, .060, .042];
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

function leafMesh(sprays: Spray[], light: boolean, heart: THREE.Vector3, cover: THREE.Vector3[], weight: number): THREE.BufferGeometry {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], shade: number[] = [], index: number[] = [];
  const side = new THREE.Vector3(), q = new THREE.Vector3(), out = new THREE.Vector3();
  for (const s of sprays) {
    const base = position.length / 3, grow = light ? 1.42 : 1, long = s.long * grow, wide = s.wide * grow / 2;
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

function growShrub(): Model {
  const p = new Plant(4391);
  shrub(p);
  const cover = p.sprays.map(s => s.from.clone().addScaledVector(s.along, s.long * .5)), heart = new THREE.Vector3();
  for (const c of cover) heart.addScaledVector(c, 1 / cover.length);
  heart.y -= .35;
  const weight = 9 / Math.max(8, cover.reduce((sum, c, i) => sum + (i % 7 ? 0 : cover.filter(o => o.distanceTo(c) < 2.6).length), 0) / Math.ceil(cover.length / 7));
  const thin = p.sprays.filter((_, i) => i * .618 % 1 < .44);
  const full = { wood: woodMesh(p.limbs, [12, 7, 3], false, cover, weight), leaves: leafMesh(p.sprays, false, heart, cover, weight) };
  const light = { wood: woodMesh(p.limbs, [6, 3, 0], true, cover, weight), leaves: leafMesh(thin, true, heart, cover, weight) };
  return { full, light, ...extent(full.leaves, light.leaves), bark: 3, leaf: 4 };
}

function extent(...leaves: THREE.BufferGeometry[]): { high: number; half: number } {
  const box = new THREE.Box3();
  for (const g of leaves) box.union(new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute));
  return { high: box.max.y + .1, half: Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z) + .1 };
}

/** Which model each kind is, and the bark and leaves it wears. */
const KINDS: [number, string, number, number][] = [
  [KONARA, 'konara', 0, 0], [KONARA_B, 'konara_b', 0, 0], [KEYAKI, 'keyaki', 1, 1], [KEYAKI_B, 'keyaki_b', 1, 1],
  [PINE, 'pine', 2, 2], [PINE_B, 'pine_b', 2, 2], [SUGI, 'sugi', 4, 3], [LONE_SUGI, 'lone_sugi', 4, 3],
];

export async function loadFlora(): Promise<Flora> {
  const draco = new DRACOLoader().setDecoderPath('draco/'), pictures = new THREE.TextureLoader().setPath('textures/trees/');
  const picture = async (name: string, colour = true, wrap = true) => {
    const t = await pictures.loadAsync(name + '.webp');
    t.flipY = false; t.anisotropy = 4;
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  const bark = async (name: string) => { const [map, normalMap] = await Promise.all([picture(name + '_bark'), picture(name + '_bark_n', false)]); return { map, normalMap }; };
  const [{ scene }, oak, acer, pine, ...leaves] = await Promise.all([new GLTFLoader().setDRACOLoader(draco).loadAsync('models/trees.glb'), bark('oak'), bark('acer'), bark('pine'),
    ...['oak', 'acer', 'pine', 'sugi'].map(n => picture(n + '_leaves', true, false))]);
  draco.dispose();
  const models: Model[] = [];
  models[SHRUB] = growShrub();
  for (const [kind, name, bark, leaf] of KINDS) {
    const level = (l: string): Level => {
      const part = (p: string) => { const g = (scene.getObjectByName(`${name}_${l}_${p}`) as THREE.Mesh).geometry; return g; };
      const wood = part('wood'), crown = part('leaves'), sky = crown.attributes.color;
      // A crown needs only how light it is, a trunk its colour.
      const shade = new Float32Array(sky.count);
      for (let i = 0; i < sky.count; i++) shade[i] = sky.getX(i);
      crown.setAttribute('shade', new THREE.BufferAttribute(shade, 1)); crown.deleteAttribute('color');
      const c = wood.attributes.color, colour = new Float32Array(c.count * 3);
      for (let i = 0; i < c.count; i++) { colour[i * 3] = c.getX(i); colour[i * 3 + 1] = c.getY(i); colour[i * 3 + 2] = c.getZ(i); }
      wood.setAttribute('color', new THREE.BufferAttribute(colour, 3));
      return { wood, leaves: crown };
    };
    const full = level('full'), light = level('light');
    models[kind] = { full, light, ...extent(full.leaves, light.leaves), bark, leaf };
  }
  // The cedar's bark is on the same picture as its leaves.
  return { models, barks: [oak, acer, pine, barkTexture(), { map: leaves[3] }], leaves: [...leaves, leafTexture()] };
}
