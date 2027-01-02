import * as THREE from 'three';
import { CROSS_TOWN_Z } from './height';
import { makeBillboards, makeFacade, makeKanbanAtlas, makeNeonAtlas, makeTowerTexture, seeded } from './cityTextures';
import { buildFront, wallMaterial, windowMaterial } from './facades';
import { bayQuad, shopGlass, SHOP_LIGHT } from './shopGlass';
import { makeRadialGlow, mergeAll, type Frame } from './roadkit';

export interface BlockOptions {
  /** Distance from the road centreline to the building line. */
  setback: number;
  /** Which side of the road: -1 or +1. */
  side: number;
  minHeight: number;
  maxHeight: number;
  minWidth: number;
  maxWidth: number;
  /** Chance a given plot has shops at street level. */
  shopChance: number;
  /** Chance a given plot gets projecting signs. */
  neonChance: number;
  /** Gap between plots, read as alleys. */
  gap: number;
  startDistance?: number;
  endDistance?: number;
  /** Widen the last plots so that they end exactly at `endDistance`. */
  fit?: boolean;
}

const FLOOR_HEIGHT = 3.2;
const GLOW = [0xff156f, 0x00a8ff, 0xff6a20, 0x852cff];

type Bucket = 'facade' | 'walls' | 'windows' | 'shop' | 'neon' | 'kanban' | 'board' | 'trim' | 'accents' | 'spill';
export type Buckets = Record<Bucket, THREE.BufferGeometry[]>;

export function emptyBuckets(): Buckets {
  return { facade: [], walls: [], windows: [], shop: [], neon: [], kanban: [], board: [], trim: [], accents: [], spill: [] };
}

export function createCityMaterials(): Record<Bucket, THREE.Material> {
  const facade = makeFacade();
  const lit = (map: THREE.Texture, gain: number) => new THREE.MeshBasicMaterial({ map, color: new THREE.Color(gain, gain, gain) });
  return {
    facade: new THREE.MeshStandardMaterial({
      map: facade.map, emissiveMap: facade.emissive, emissive: 0xffffff, emissiveIntensity: .62,
      roughnessMap: facade.roughness, roughness: 1, metalness: .04, envMapIntensity: .8,
    }),
    walls: wallMaterial(),
    windows: windowMaterial(),
    shop: shopGlass(),
    neon: Object.assign(lit(makeNeonAtlas(), 2.1), { side: THREE.DoubleSide }),
    kanban: lit(makeKanbanAtlas(), .95),
    board: lit(makeBillboards(), .82),
    trim: new THREE.MeshStandardMaterial({ color: 0x15171d, roughness: .62, metalness: .3 }),
    accents: new THREE.MeshBasicMaterial({ vertexColors: true }),
    // Shop light lying across the wet pavement.
    spill: new THREE.MeshBasicMaterial({
      map: makeRadialGlow(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }),
  };
}

/**
 * Walks a road's frames and lines one side with buildings. Geometry is merged
 * per material at the end, so a city block costs one draw per finish.
 */
export function buildBlock(frames: Frame[], opts: BlockOptions, buckets: Buckets, rng: () => number): void {
  const to = opts.endDistance ?? frames[frames.length - 1].distance;
  let d = opts.startDistance ?? 0;
  while (d < to) {
    let width = opts.minWidth + rng() * (opts.maxWidth - opts.minWidth);
    // The last ones share what is left, so that no hole stays before a corner.
    const left = to - d;
    if (opts.fit && left > opts.minWidth * .6) width = left <= opts.maxWidth ? left : left < width + opts.gap + opts.minWidth ? (left - opts.gap) / 2 : width;
    if (width > left + .001) break;
    const frame = frameAt(frames, d + width / 2);
    if (!frame) break;

    if (frame.pos.x > 104 && Math.abs(frame.pos.z - CROSS_TOWN_Z) < width/2 + 11) {
      d += width + opts.gap;
      continue;
    }
    const floors = Math.max(1, Math.round((opts.minHeight + rng() * (opts.maxHeight - opts.minHeight)) / FLOOR_HEIGHT));
    const height = floors * FLOOR_HEIGHT;
    const depth = 16 + rng() * 14;
    const column = Math.floor(rng() * 4);
    const yaw = Math.atan2(frame.tangent.x, frame.tangent.z);
    // Local +Z of every part faces the road.
    const face = yaw + (opts.side > 0 ? Math.PI / 2 : -Math.PI / 2);
    const nx = frame.right.x * opts.side, nz = frame.right.z * opts.side;
    /** Place a part by its distance along the front, height, and how far it stands proud of the wall. */
    const put = (g: THREE.BufferGeometry, along: number, y: number, proud: number, turn = 0) => {
      const out = opts.setback - proud;
      return g.rotateY(face + turn).translate(
        frame.pos.x + nx * out + frame.tangent.x * along, y, frame.pos.z + nz * out + frame.tangent.z * along);
    };
    const trim = (along: number, y: number, proud: number, w: number, h: number, deep: number) =>
      buckets.trim.push(put(new THREE.BoxGeometry(w, h, deep), along, y, proud));
    const strip = (along: number, y: number, proud: number, w: number, h: number, deep: number, colour: number, gain = 3.4) =>
      buckets.accents.push(tinted(put(new THREE.BoxGeometry(w, h, deep), along, y, proud), new THREE.Color(colour).multiplyScalar(gain)));

    buckets.facade.push(put(facadeBox(width, height, depth, column), 0, height / 2, -depth / 2));
    trim(0, height + .3, -depth / 2, width + .5, .65, depth + .5);

    const accent = GLOW[column];
    buildFront({ width, height, style: column, seed: Math.round(d * 40) + opts.side, put, strip }, buckets);
    /** Balconies push hanging signs further out. */
    const reach = column === 1 ? .95 : 0;
    for (const end of [-1, 1]) {
      trim(end * (width / 2 - .24), height / 2, .16, .46, height, .37);
      if (column === 1 || column === 3) strip(end * (width / 2 - .25), height - 2, .60 + reach, .064, 4.4, .064, accent);
    }
    if (column === 1) strip(0, height, .60, width, .079, .08, accent);
    // Drainpipes and cable trunking break up the flat walls.
    for (let i = 0; i < 3; i++) trim((rng() - .5) * (width - 1), 4 + height / 2, .07, .07 + rng() * .06, height - 5, .1);

    // ---- street level
    const top = 3.62;
    if (rng() < opts.shopChance) {
      const bays = Math.max(3, Math.round((width - .8) / 4));
      const w = (width - .8) / bays;
      let kind = Math.floor(rng() * 8);
      for (let i = 0; i < bays; i++) {
        const at = -width / 2 + .4 + (i + .5) * w;
        // A shop is two or three bays wide, then the next one starts.
        if (rng() < .42) kind = Math.floor(rng() * 8);
        const roll = rng(), state = roll < .58 ? 0 : roll < .74 ? 1 : 2;
        buckets.shop.push(put(bayQuad({ width: w - .16, height: 3.3, kind, seed: rng(), state }), at, 1.89, .06));
        trim(at + w / 2, 1.9, .16, .2, top, .34);
        if (state === 0) {
          const [r, g, b] = SHOP_LIGHT[kind];
          const spill = new THREE.PlaneGeometry(w * 2.1, 6.4).rotateX(-Math.PI / 2);
          buckets.spill.push(tinted(put(spill, at, .168, 1.5), new THREE.Color(r, g, b).multiplyScalar(.12)));
        }
        // Name board over each bay: half are lit.
        if (rng() < .55) buckets.kanban.push(put(fascia(w - .5, .58, Math.floor(rng() * 24)), at, 4.06, .50));
      }
      trim(0, .14, .17, width - .4, .24, .28);
      trim(0, 4.06, .22, width - .3, .84, .5);
      trim(0, 3.62, .85, width - .8, .10, 1.7);
      strip(0, 3.55, 1.62, width - 1, .05, .06, accent, 2.6);
    } else {
      // Closed for the night: shutters from end to end, in a plain frame.
      const own = seeded(Math.round(d * 23) + opts.side), bays = Math.max(3, Math.round((width - .8) / 4.4)), w = (width - .8) / bays;
      for (let i = 0; i < bays; i++) {
        const at = -width / 2 + .4 + (i + .5) * w;
        buckets.shop.push(put(bayQuad({ width: w - .3, height: 3.3, kind: 0, seed: own(), state: 2 }), at, 1.89, .06));
        trim(at + w / 2, 1.9, .16, .32, top, .34);
      }
      trim(0, 4.06, .22, width - .3, .84, .5);
    }

    // ---- signs
    let signTop = 0;
    if (rng() < opts.neonChance) {
      const h = 1.7 + rng() * 1.4, y = 5.9 + rng() * Math.min(5, height - 8);
      const at = (rng() - .5) * width * .5;
      buckets.neon.push(put(neonQuad(h * 1.5, h, Math.floor(rng() * 24)), at, y, 1.7, turnToTraffic(opts.side)));
      signTop = y + h / 2;
      trim(at, y + h / 2, .5, .1, .1, 1.1);
      trim(at, y - h / 2, .5, .1, .1, 1.1);
    }
    if (rng() < opts.neonChance) {
      // Stacks of narrow lightboxes climb the corner of the building.
      const pick = rng() < .5 ? -1 : 1;
      // Beside the start line they would stand right behind the lap timer.
      const end = frame.pos.x < 50 && opts.side * frame.right.x < 0 && frame.pos.z > -206 && frame.pos.z < -170 ? 1 : pick;
      for (let y = 5.2, n = 0; y < Math.min(height - 3, 21) && n < 4; n++) {
        const h = 2.7 + rng() * 2.4, deep = .98;
        if (rng() < .84) {
          buckets.kanban.push(put(kanbanBox(deep, h, Math.floor(rng() * 32)), end * (width / 2 - .9), y + h / 2, .46 + reach + deep / 2, Math.PI / 2));
          trim(end * (width / 2 - .9), y + h * .8, .25 + reach / 2, .08, .08, .5 + reach);
          trim(end * (width / 2 - .9), y + h * .2, .25 + reach / 2, .08, .08, .5 + reach);
        }
        y += h + .25;
      }
    }
    if (rng() < opts.neonChance * .5 && height > 15 && width > 17) {
      const w = Math.min(width - 5, 9.5), y = Math.min(Math.max(8.2 + rng() * 3, signTop + w / 4 + .5), height - w / 4 - 1);
      buckets.board.push(put(cellQuad(w, w / 2, Math.floor(rng() * 8), 2, 4), 0, y, .78 + reach));
      trim(0, y, .54 + reach, w + .3, w / 2 + .3, .44);
      for (const x of [-w / 3, 0, w / 3]) { trim(x, y + w / 4 + .32, 1.02 + reach, .05, .05, .9); strip(x, y + w / 4 + .28, 1.42 + reach, .5, .05, .12, 0xffe2b8, 2.4); }
    }

    // Roof plant, visible from the raised road.
    for (let u = 1 + Math.floor(rng() * 3); u > 0; u--) {
      const s = .9 + rng() * 1.6;
      trim((rng() - .5) * (width - 3), height + .9, -3 - rng() * (depth - 6), s, .9 + rng() * .9, s * 1.2);
    }
    if (floors > 9 && rng() < .5) {
      trim(0, height + 4, -depth / 2, .16, 8, .16);
      strip(0, height + 8.1, -depth / 2, .26, .26, .26, 0xff1a1a, 4);
    }
    d += width + opts.gap * (.6 + rng() * .8);
  }
}

export function finishBlocks(buckets: Buckets, mats: Record<Bucket, THREE.Material>, group: THREE.Group): void {
  const names: Record<Bucket, string> = {
    facade: 'facades', walls: 'walls', windows: 'windows', shop: 'shopfronts', neon: 'neon_signs', kanban: 'kanban', board: 'billboards', trim: 'building_trim', accents: 'accents', spill: 'shop_light',
  };
  for (const key of Object.keys(names) as Bucket[]) {
    const merged = mergeAll(buckets[key]);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mats[key]);
    mesh.name = names[key];
    mesh.receiveShadow = key === 'facade' || key === 'trim' || key === 'walls';
    if (key === 'spill') mesh.renderOrder = 1;
    group.add(mesh);
  }
}

/**
 * Skyscrapers standing behind the street, seen over the rooftops. They ignore
 * most of the fog, because city haze glows rather than hides.
 */
export function buildTowers(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'towers';
  const rng = seeded(306);
  const walls: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [], caps: THREE.BufferGeometry[] = [];
  const tower = (x: number, z: number, w: number, d: number, h: number) => {
    const tint = new THREE.Color().setHSL(.6 + rng() * .1, .1, .55 + rng() * .45);
    const u = Math.floor(rng() * 64) / 64, v = Math.floor(rng() * 128) / 128;
    // Setbacks: two or three stacked slabs.
    let y = 0, sw = w, sd = d;
    const steps = h > 110 ? 3 : h > 70 ? 2 : 1;
    for (let i = 0; i < steps; i++) {
      const part = i === steps - 1 ? h - y : (h - y) * (.55 + rng() * .15);
      const g = new THREE.BoxGeometry(sw, part, sd);
      const uv = g.attributes.uv;
      for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
        const n = f * 4 + k, across = f < 2 ? sd : sw;
        if (f === 2 || f === 3) uv.setXY(n, .0005, .0005);
        else uv.setXY(n, u + uv.getX(n) * Math.round(across / 1.8) / 64, v + (y + uv.getY(n) * part) / 3.6 / 128);
      }
      walls.push(tinted(g.translate(x, y + part / 2, z), tint));
      y += part;
      caps.push(new THREE.BoxGeometry(sw + .6, 1.2, sd + .6).translate(x, y, z));
      if (i === steps - 1 && rng() < .62) {
        const c = new THREE.Color([0xff2a8a, 0x2aa8ff, 0xffa030, 0xffffff, 0x8a4aff][Math.floor(rng() * 5)]).multiplyScalar(1.7);
        glow.push(tinted(new THREE.BoxGeometry(sw + .8, .7, sd + .8).translate(x, y - 1.6, z), c));
        if (rng() < .5) for (const s of [-1, 1]) for (const q of [-1, 1]) {
          glow.push(tinted(new THREE.BoxGeometry(.5, part * .82, .5).translate(x + s * (sw / 2 + .1), y - part * .42, z + q * (sd / 2 + .1)), c));
        }
      }
      sw *= .74; sd *= .74;
    }
    caps.push(new THREE.BoxGeometry(.7, h * .14, .7).translate(x, y + h * .07, z));
    glow.push(tinted(new THREE.BoxGeometry(1.3, 1.3, 1.3).translate(x, y + h * .14, z), new THREE.Color(4, .12, .1)));
  };
  // Outside the boulevard, then a spine between the two straights, then both ends of the avenue.
  for (let z = -330; z < 286; z += 34 + rng() * 16) {
    if (Math.abs(z - CROSS_TOWN_Z) < 30) continue;
    tower(-62 - rng() * 22, z, 22 + rng() * 12, 22 + rng() * 10, 62 + rng() * 78);
    if (rng() < .8) tower(-124 - rng() * 60, z + 14, 26 + rng() * 14, 26, 96 + rng() * 110);
    if (Math.abs(z) < 250) tower(60 + (rng() - .5) * 10, z, 20 + rng() * 8, 20 + rng() * 9, 58 + rng() * 86);
  }
  for (const end of [-1, 1]) for (let i = 0; i < 13; i++) {
    tower(-110 + i * 24 + rng() * 9, end * ((end > 0 ? 903 : 392) + rng() * 80), 22 + rng() * 14, 24, 90 + rng() * 140);
  }
  // The river cut looks back across two layers of the city.
  for (let z=355;z<850;z+=42) {
    tower(-330-rng()*80,z,30,32,72+rng()*116);
    if (z<653) tower(-68+rng()*87,z+50,31,31,64+rng()*104);
    tower(610+rng()*75,z,37,33,61+rng()*98);
  }
  for (let x=130;x<505;x+=51) tower(x,915+rng()*70,38,31,87+rng()*129);
  const clear = (m: THREE.Material) => {
    m.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', `
        float haze = 1. - exp(-fogDensity * fogDensity * .12 * vFogDepth * vFogDepth);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * 1.1, haze * .86);`);
    };
    return m;
  };
  const map = makeTowerTexture();
  group.add(new THREE.Mesh(mergeAll(walls)!, clear(new THREE.MeshBasicMaterial({ map, vertexColors: true, color: new THREE.Color(.74, .74, .74) }))));
  group.add(new THREE.Mesh(mergeAll(caps)!, clear(new THREE.MeshBasicMaterial({ color: 0x070a12 }))));
  group.add(new THREE.Mesh(mergeAll(glow)!, clear(new THREE.MeshBasicMaterial({ vertexColors: true }))));
  return group;
}

// ---------------------------------------------------------------------------

function frameAt(frames: Frame[], distance: number): Frame | null {
  for (let i = 0; i < frames.length - 1; i++) if (frames[i + 1].distance >= distance) return frames[i];
  return frames[frames.length - 1] ?? null;
}

/** Projecting signs face the drivers coming towards them. */
const turnToTraffic = (side: number) => (side > 0 ? Math.PI / 2 : -Math.PI / 2);

function tinted(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const rgb = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i);
  g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  return g;
}

/** The sides and back of a block; `buildFront` makes the face. Each samples one column of the facade sheet, repeated by floor so tall blocks get more windows, not bigger ones. */
function facadeBox(w: number, h: number, d: number, column: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  // One column of artwork at a time: split each face into 9 m strips so UVs never run into the neighbour.
  const parts: THREE.BufferGeometry[] = [];
  const rows = Math.max(1, Math.round(h / FLOOR_HEIGHT)) / 10;
  for (const [across, turn, out] of [[w, Math.PI, d / 2], [d, Math.PI / 2, w / 2], [d, -Math.PI / 2, w / 2]]) {
    const n = Math.max(1, Math.round(across / 9));
    for (let i = 0; i < n; i++) {
      const q = new THREE.PlaneGeometry(across / n, h);
      const t = q.attributes.uv;
      for (let k = 0; k < t.count; k++) t.setXY(k, (column + .002 + t.getX(k) * .996) / 4, t.getY(k) * rows);
      parts.push(q.translate(-across / 2 + (i + .5) * across / n, 0, out).rotateY(turn));
    }
  }
  const roof = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, h / 2, 0);
  for (let k = 0; k < uv.count && k < 4; k++) roof.attributes.uv.setXY(k, column / 4 + .001, .999);
  parts.push(roof);
  return mergeAll(parts)!;
}

function cellQuad(w: number, h: number, cell: number, cols: number, rows: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv, x = cell % cols, y = Math.floor(cell / cols);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i)) / cols, 1 - (y + 1 - uv.getY(i)) / rows);
  return g;
}

const neonQuad = (w: number, h: number, cell: number) => cellQuad(w, h, cell, 4, 6);

/** A slim lightbox lit on both faces, dark round the edge. */
function kanbanBox(w: number, h: number, cell: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, .24);
  const uv = g.attributes.uv, x = cell % 16, y = Math.floor(cell / 16);
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    if (f > 3) uv.setXY(i, (x + uv.getX(i)) / 16, 1 - (y + (1 - uv.getY(i)) * .992) / 3);
    else uv.setXY(i, .5, .0004);
  }
  return g;
}

/** Name board over a shop. */
function fascia(w: number, h: number, cell: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv, x = cell % 4, y = 1024 + Math.floor(cell / 4) * 85;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i)) / 4, 1 - (y + (1 - uv.getY(i)) * 83) / 1536);
  return g;
}
