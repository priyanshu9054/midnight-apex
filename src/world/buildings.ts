import * as THREE from 'three';
import { makeFacadeEmissive, makeFacadeTexture, makeNeonAtlas, makeShopfrontTexture } from './cityTextures';
import { mergeAll, type Frame } from './roadkit';

export interface BlockOptions {
  /** Distance from the road centreline to the building line. */
  setback: number;
  /** Which side of the road: -1 or +1. */
  side: number;
  minHeight: number;
  maxHeight: number;
  minWidth: number;
  maxWidth: number;
  /** Chance a given plot gets a lit shopfront at street level. */
  shopChance: number;
  /** Chance a given plot gets a projecting neon sign. */
  neonChance: number;
  /** Gap between plots, read as alleys. */
  gap: number;
  startDistance?: number;
  endDistance?: number;
}

export interface CityMaterials {
  facade: THREE.MeshStandardMaterial;
  shopfront: THREE.MeshStandardMaterial;
  neon: THREE.MeshBasicMaterial;
  trim: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
}

const FLOOR_HEIGHT = 3.2;

export function createCityMaterials(): CityMaterials {
  const facadeMap = makeFacadeTexture(1024);
  const facadeEmissive = makeFacadeEmissive(facadeMap);
  const neon = makeNeonAtlas(1024);

  return {
    // The lit windows are emissive, so they feed bloom and read as real light
    // sources without a single extra light in the scene.
    facade: new THREE.MeshStandardMaterial({
      map: facadeMap,
      emissiveMap: facadeEmissive,
      emissive: 0xffffff,
      emissiveIntensity: 0.85,
      roughness: 0.82,
      metalness: 0.04,
    }),
    shopfront: new THREE.MeshStandardMaterial({
      map: makeShopfrontTexture(1024),
      emissiveMap: makeShopfrontTexture(1024),
      emissive: 0xffffff,
      emissiveIntensity: 0.7,
      roughness: 0.42,
      metalness: 0.1,
    }),
    neon: new THREE.MeshBasicMaterial({
      map: neon.texture,
      transparent: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
    trim: new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.72, metalness: 0.28 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0x24262c, roughness: 0.92, metalness: 0.03 }),
  };
}

/** One plot's worth of geometry, collected per material. */
interface Buckets {
  facade: THREE.BufferGeometry[];
  shopfront: THREE.BufferGeometry[];
  neon: THREE.BufferGeometry[];
  trim: THREE.BufferGeometry[];
  concrete: THREE.BufferGeometry[];
}

/**
 * Walks a road's frames and lines one side with buildings.
 *
 * Everything is merged per material at the end, so an entire city block costs
 * five draw calls regardless of how many plots it contains.
 */
export function buildBlock(frames: Frame[], opts: BlockOptions, buckets: Buckets, rng: () => number): void {
  const total = frames[frames.length - 1].distance;
  const from = opts.startDistance ?? 0;
  const to = opts.endDistance ?? total;

  let d = from;
  while (d < to) {
    const width = opts.minWidth + rng() * (opts.maxWidth - opts.minWidth);
    if (d + width > to) break;

    const frame = frameAt(frames, d + width / 2);
    if (!frame) break;

    const floors = Math.max(1, Math.round((opts.minHeight + rng() * (opts.maxHeight - opts.minHeight)) / FLOOR_HEIGHT));
    const height = floors * FLOOR_HEIGHT;
    const depth = 16 + rng() * 14;
    const column = Math.floor(rng() * 4);

    const yaw = Math.atan2(frame.tangent.x, frame.tangent.z);
    const nx = frame.right.x * opts.side;
    const nz = frame.right.z * opts.side;
    const cx = frame.pos.x + nx * (opts.setback + depth / 2);
    const cz = frame.pos.z + nz * (opts.setback + depth / 2);

    buckets.facade.push(facadeBox(width, height, depth, cx, height / 2, cz, yaw, column));

    // Parapet so the roofline is not a bare edge against the sky.
    buckets.trim.push(slab(width + 0.5, 0.65, depth + 0.5, cx, height + 0.3, cz, yaw));

    // Street level: a lit shopfront or a shuttered unit, set into the facade.
    const shopH = 3.4;
    if (rng() < opts.shopChance) {
      const fx = frame.pos.x + nx * (opts.setback + 0.06);
      const fz = frame.pos.z + nz * (opts.setback + 0.06);
      buckets.shopfront.push(
        panel(width - 1.0, shopH, fx, shopH / 2 + 0.25, fz, yaw, opts.side),
      );
      // Awning over the pavement.
      buckets.trim.push(slab(width - 1.0, 0.18, 1.7, fx - nx * 0.85, shopH + 0.45, fz - nz * 0.85, yaw));
    } else {
      buckets.concrete.push(
        panel(width - 1.0, shopH, frame.pos.x + nx * (opts.setback + 0.06), shopH / 2 + 0.25,
              frame.pos.z + nz * (opts.setback + 0.06), yaw, opts.side),
      );
    }

    // Projecting neon sign: the thing that actually lights the street.
    if (rng() < opts.neonChance) {
      const cell = Math.floor(rng() * 24);
      const signH = 2.0 + rng() * 2.2;
      const signW = signH * 1.45;
      const signY = 5.6 + rng() * Math.max(1, height - 9);
      const out = opts.setback - 0.9;
      const sx = frame.pos.x + nx * out;
      const sz = frame.pos.z + nz * out;
      buckets.neon.push(signQuad(signW, signH, sx, signY, sz, yaw, cell));
      // Bracket back to the wall.
      buckets.trim.push(slab(0.12, 0.12, 1.1, frame.pos.x + nx * (opts.setback - 0.4),
                             signY + signH / 2, frame.pos.z + nz * (opts.setback - 0.4), yaw));
    }

    // Roof clutter: AC units and a vent stack, visible from the elevated road.
    const units = 1 + Math.floor(rng() * 3);
    for (let u = 0; u < units; u++) {
      const ox = (rng() - 0.5) * (width - 2);
      const oz = (rng() - 0.5) * (depth - 4);
      const s = 0.8 + rng() * 1.1;
      buckets.trim.push(
        slab(s, 0.7 + rng() * 0.5, s * 1.2,
             cx + Math.cos(yaw) * ox + Math.sin(yaw) * oz,
             height + 0.95,
             cz - Math.sin(yaw) * ox + Math.cos(yaw) * oz, yaw),
      );
    }

    d += width + opts.gap * (0.6 + rng() * 0.8);
  }
}

export function finishBlocks(buckets: Buckets, mats: CityMaterials, group: THREE.Group): void {
  const pairs: [THREE.BufferGeometry[], THREE.Material, string][] = [
    [buckets.facade, mats.facade, 'facades'],
    [buckets.shopfront, mats.shopfront, 'shopfronts'],
    [buckets.neon, mats.neon, 'neon_signs'],
    [buckets.trim, mats.trim, 'building_trim'],
    [buckets.concrete, mats.concrete, 'concrete'],
  ];
  for (const [parts, material, name] of pairs) {
    const merged = mergeAll(parts);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.receiveShadow = name !== 'neon_signs';
    group.add(mesh);
  }
}

export function emptyBuckets(): Buckets {
  return { facade: [], shopfront: [], neon: [], trim: [], concrete: [] };
}

// ---------------------------------------------------------------------------

function frameAt(frames: Frame[], distance: number): Frame | null {
  for (let i = 0; i < frames.length - 1; i++) {
    if (frames[i + 1].distance >= distance) return frames[i];
  }
  return frames[frames.length - 1] ?? null;
}

/**
 * Box whose side faces sample one column of the facade atlas, tiled by floor
 * so a tall building gets more window rows rather than stretched ones.
 */
function facadeBox(
  w: number, h: number, d: number,
  x: number, y: number, z: number,
  rotY: number, column: number,
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const rows = Math.max(1, Math.round(h / FLOOR_HEIGHT) / 4);
  const colU = 0.25;

  // BoxGeometry face order: +X, -X, +Y, -Y, +Z, -Z (4 verts each).
  for (let face = 0; face < 6; face++) {
    const horizontal = face === 0 || face === 1 ? d : w;
    const cols = Math.max(1, Math.round(horizontal / 9));
    for (let v = 0; v < 4; v++) {
      const i = face * 4 + v;
      const u0 = uv.getX(i);
      const v0 = uv.getY(i);
      if (face === 2 || face === 3) {
        // Roof and underside get a flat, dark corner of the atlas.
        uv.setXY(i, column * colU + 0.012 + u0 * 0.01, 0.985 + v0 * 0.01);
      } else {
        uv.setXY(i, column * colU + u0 * colU * cols, v0 * rows);
      }
    }
  }
  uv.needsUpdate = true;
  geo.rotateY(rotY);
  geo.translate(x, y, z);
  return geo;
}

function slab(w: number, h: number, d: number, x: number, y: number, z: number, rotY: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

/** Vertical quad facing out from the building line. */
function panel(w: number, h: number, x: number, y: number, z: number, rotY: number, side: number) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const repeats = Math.max(1, Math.round(w / 5.5));
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * repeats);
  uv.needsUpdate = true;
  g.rotateY(rotY + (side > 0 ? Math.PI / 2 : -Math.PI / 2));
  g.translate(x, y, z);
  return g;
}

/** Double-sided sign quad with UVs pointing at one atlas cell. */
function signQuad(w: number, h: number, x: number, y: number, z: number, rotY: number, cell: number) {
  const g = new THREE.PlaneGeometry(w, h);
  const cols = 4;
  const rows = 6;
  const cx = (cell % cols) / cols;
  const cy = 1 - Math.floor(cell / cols) / rows;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, cx + uv.getX(i) / cols, cy - (1 - uv.getY(i)) / rows);
  }
  uv.needsUpdate = true;
  // Turned to face oncoming traffic. Facing along the tangent instead shows
  // the driver the back of the quad, which renders the lettering mirrored.
  g.rotateY(rotY + Math.PI);
  g.translate(x, y, z);
  return g;
}
