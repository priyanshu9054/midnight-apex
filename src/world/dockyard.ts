import * as THREE from 'three';
import { CROSS_TOWN_Z } from './height';
import { mergeAll, type Frame } from './roadkit';

/**
 * Container yard, gantry cranes and floodlight masts.
 *
 * The art direction is a Miami dockyard after rain: a cyan key from the
 * floodlights, amber sodium rim, and everything reflected in standing water.
 * Containers are instanced and everything else is merged, so the whole yard
 * costs five draw calls.
 */

// 40ft and 20ft ISO containers, in metres.
export const LONG = { l: 12.19, w: 2.44, h: 2.59 };
export const SHORT = { l: 6.06, w: 2.44, h: 2.59 };

const CONTAINER_COLOURS = [
  0x9c3326, 0x1d5f6b, 0x234a85, 0xb5641c, 0x3f4650, 0x2c6b4a, 0x7a2f3e, 0x8a8f96,
];

export const PALETTE = {
  cyan: 0x00a8ff,
  deepBlue: 0x0055ff,
  amber: 0xff8c00,
  wetAsphalt: 0x1a1c22,
};

export function buildContainerYard(
  frames: Frame[],
  startDistance: number,
  endDistance: number,
  setback: number,
  rng: () => number,
): THREE.Group {
  const out = new THREE.Group();
  out.name = 'container_yard';

  type Slot = { x: number; z: number; yaw: number; y: number; long: boolean; tint: THREE.Color };
  const slots: Slot[] = [];

  let d = startDistance;
  while (d < endDistance) {
    const frame = frameAt(frames, d);
    if (!frame) break;
    const long = rng() < 0.68;
    const spec = long ? LONG : SHORT;
    const yaw = Math.atan2(frame.tangent.x, frame.tangent.z);

    for (const side of [-1, 1]) {
      // Rows of containers marching away from the road.
      const rows = 1 + Math.floor(rng() * 4);
      for (let r = 0; r < rows; r++) {
        const depth = setback + 3.2 + r * (spec.w + 0.5);
        const sx = frame.pos.x + frame.right.x * depth * side;
        if ((sx > 131 && sx < 145 && frame.pos.z < 12 && frame.pos.z > -230) || Math.abs(frame.pos.z - CROSS_TOWN_Z)<17) continue;
        const stack = 1 + Math.floor(rng() * 3);
        const jitter = (rng() - 0.5) * 1.2;
        for (let k = 0; k < stack; k++) {
          slots.push({
            x: frame.pos.x + frame.right.x * depth * side + frame.tangent.x * jitter,
            z: frame.pos.z + frame.right.z * depth * side + frame.tangent.z * jitter,
            yaw: yaw + Math.PI / 2 + (rng() - 0.5) * 0.04,
            y: k * spec.h,
            long,
            tint: new THREE.Color(CONTAINER_COLOURS[Math.floor(rng() * CONTAINER_COLOURS.length)]),
          });
        }
      }
    }
    d += (long ? LONG.l : SHORT.l) + 1.5 + rng() * 5;
  }

  for (const [spec, wantLong] of [[LONG, true], [SHORT, false]] as const) {
    const mine = slots.filter((s) => s.long === wantLong);
    if (!mine.length) continue;
    const mesh = new THREE.InstancedMesh(
      containerGeometry(spec),
      new THREE.MeshStandardMaterial({ map: containerPaint(), roughness: 0.62, metalness: 0.18 }),
      mine.length,
    );
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    mine.forEach((s, i) => {
      q.setFromEuler(new THREE.Euler(0, s.yaw, 0));
      m.compose(new THREE.Vector3(s.x, s.y, s.z), q, new THREE.Vector3(1, 1, 1));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, s.tint);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    out.add(mesh);
  }

  return out;
}

/** Bake repeating pressed-steel folds and stencils into the shared box material. */
export function containerPaint() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#bebebe';
  ctx.fillRect(0,0,1024,256);
  for (let x = 16; x < 1000; x += 36) {
    ctx.fillStyle = '#777';
    ctx.fillRect(x,10,23,236);
    ctx.fillStyle = '#ddd';
    ctx.fillRect(x+4,10,16,236);
    ctx.fillStyle = '#fff';
    ctx.fillRect(x+20,10,3,236);
  }
  ctx.fillStyle = '#171b25bc';
  ctx.fillRect(74,67,446,102);
  ctx.fillStyle = '#fff';
  ctx.font = 'italic 900 73px sans-serif';
  ctx.fillText('PACIFIC',104,145);
  ctx.font = 'bold 19px monospace';
  ctx.fillText('MAEU  420176  8',781,43);
  ctx.fillText('45G1',781,70);
  for (let i = 0; i < 1500; i++) {
    ctx.fillStyle = '#43211633';
    ctx.fillRect(Math.random()*1024,Math.random()*256,2,Math.random()*12);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function containerGeometry(spec: { l: number; w: number; h: number }): THREE.BufferGeometry {
  const body = new THREE.BoxGeometry(spec.l,spec.h-.12,spec.w);
  const uv = body.attributes.uv;
  for (let i = 0; i < 16; i++) uv.setX(i,uv.getX(i)*.12+.56);
  const parts = [body.translate(0,spec.h/2,0)];
  for (const y of [.06,spec.h-.06]) {
    const rail = new THREE.BoxGeometry(spec.l+.04,.12,spec.w+.04);
    const map = rail.attributes.uv;
    for (let i = 0; i < map.count; i++) map.setY(i,.01);
    parts.push(rail.translate(0,y,0));
  }
  return mergeAll(parts)!;
}

/**
 * Gantry cranes straddling the yard. Three draw calls for the lot: steel,
 * the cyan strip lights on the beam, and the amber warning lamps.
 */
export function buildCranes(positions: { x: number; z: number; yaw: number }[]): THREE.Group {
  const out = new THREE.Group();
  out.name = 'cranes';
  const steel: THREE.BufferGeometry[] = [];
  const cyan: THREE.BufferGeometry[] = [];
  const amber: THREE.BufferGeometry[] = [];

  for (const p of positions) {
    const span = 34;
    const height = 26;
    const push = (g: THREE.BufferGeometry, bucket: THREE.BufferGeometry[]) => {
      g.rotateY(p.yaw);
      g.translate(p.x, 0, p.z);
      bucket.push(g);
    };

    for (const side of [-1, 1]) {
      // Legs, braced in an A.
      for (const dz of [-3.2, 3.2]) {
        const leg = new THREE.BoxGeometry(1.5, height, 1.5);
        leg.translate((span / 2) * side, height / 2, dz);
        push(leg, steel);
      }
      const brace = new THREE.BoxGeometry(1.0, 0.9, 7.2);
      brace.translate((span / 2) * side, height * 0.42, 0);
      push(brace, steel);
    }

    const beam = new THREE.BoxGeometry(span + 7, 2.8, 4.2);
    beam.translate(0, height + 1.4, 0);
    push(beam, steel);
    const boom = new THREE.BoxGeometry(span * 0.5, 1.6, 3.0);
    boom.translate(span * 0.75, height + 4.0, 0);
    push(boom, steel);
    const trolley = new THREE.BoxGeometry(4.2, 2.2, 3.6);
    trolley.translate(-4, height - 0.6, 0);
    push(trolley, steel);

    const strip = new THREE.BoxGeometry(span + 6, 0.22, 0.4);
    strip.translate(0, height - 0.1, 2.1);
    push(strip, cyan);

    for (const side of [-1, 1]) {
      const lamp = new THREE.BoxGeometry(0.6, 0.5, 0.6);
      lamp.translate((span / 2 + 3) * side, height + 3.1, 0);
      push(lamp, amber);
    }
  }

  out.add(new THREE.Mesh(mergeAll(steel)!, new THREE.MeshStandardMaterial({
    color: 0x2e3238, roughness: 0.82, metalness: 0.45,
  })));
  out.add(new THREE.Mesh(mergeAll(cyan)!, new THREE.MeshStandardMaterial({
    color: 0x0a1016, emissive: PALETTE.cyan, emissiveIntensity: 3.2, roughness: 0.4,
  })));
  out.add(new THREE.Mesh(mergeAll(amber)!, new THREE.MeshStandardMaterial({
    color: 0x14100a, emissive: PALETTE.amber, emissiveIntensity: 3.6, roughness: 0.4,
  })));
  return out;
}

/**
 * Floodlight masts: the cyan key the whole yard is lit by. Real lights would
 * cost a shadow pass each, so these are emissive heads plus a wide additive
 * pool on the wet ground.
 */
export function buildFloodMasts(
  frames: Frame[],
  startDistance: number,
  endDistance: number,
  setback: number,
  glow: THREE.Texture,
  rng: () => number,
): THREE.Group {
  const out = new THREE.Group();
  out.name = 'flood_masts';
  const steel: THREE.BufferGeometry[] = [];
  const heads: THREE.BufferGeometry[] = [];
  const amberHeads: THREE.BufferGeometry[] = [];
  const pools: THREE.BufferGeometry[] = [];

  let d = startDistance;
  let side = 1;
  while (d < endDistance) {
    const f = frameAt(frames, d);
    if (!f) break;
    d += 58 + rng() * 18;
    side = -side;

    const h = 17 + rng() * 5;
    const bx = f.pos.x + f.right.x * (setback + 1.5) * side;
    const bz = f.pos.z + f.right.z * (setback + 1.5) * side;
    if ((bx>132 && bz<7 && bz>-227) || Math.abs(bz - CROSS_TOWN_Z)<11) continue;
    const yaw = Math.atan2(f.tangent.x, f.tangent.z);

    const mast = new THREE.CylinderGeometry(0.17, 0.34, h, 8);
    mast.translate(bx, h / 2, bz);
    steel.push(mast.toNonIndexed());
    const frame2 = new THREE.BoxGeometry(3.4, 0.25, 1.0);
    frame2.rotateY(yaw);
    frame2.translate(bx, h + 0.2, bz);
    steel.push(frame2.toNonIndexed());

    // Four lamps on the head: three cyan and one amber, matching the palette.
    for (let i = 0; i < 4; i++) {
      const ox = (i - 1.5) * 0.85;
      const head = new THREE.BoxGeometry(0.66, 0.44, 0.3);
      head.rotateX(0.42);
      head.rotateY(yaw);
      head.translate(bx + Math.cos(yaw) * ox, h + 0.52, bz - Math.sin(yaw) * ox);
      (i === 3 ? amberHeads : heads).push(head.toNonIndexed());
    }

    const pool = new THREE.PlaneGeometry(64, 64);
    pool.rotateX(-Math.PI / 2);
    pool.translate(bx - f.right.x * 9 * side, 0.055, bz - f.right.z * 9 * side);
    pools.push(pool.toNonIndexed());
  }

  out.add(new THREE.Mesh(mergeAll(steel)!, new THREE.MeshStandardMaterial({
    color: 0x24282f, roughness: 0.74, metalness: 0.5,
  })));
  out.add(new THREE.Mesh(mergeAll(heads)!, new THREE.MeshStandardMaterial({
    color: 0x0a1016, emissive: PALETTE.cyan, emissiveIntensity: 5.5, roughness: 0.3,
  })));
  out.add(new THREE.Mesh(mergeAll(amberHeads)!, new THREE.MeshStandardMaterial({
    color: 0x14100a, emissive: PALETTE.amber, emissiveIntensity: 5.0, roughness: 0.3,
  })));
  const poolMesh = new THREE.Mesh(mergeAll(pools)!, new THREE.MeshBasicMaterial({
    map: glow, color: PALETTE.cyan, transparent: true, opacity: 0.07,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  poolMesh.renderOrder = 1;
  out.add(poolMesh);
  return out;
}

function frameAt(frames: Frame[], distance: number): Frame | null {
  for (let i = 0; i < frames.length - 1; i++) {
    if (frames[i + 1].distance >= distance) return frames[i];
  }
  return null;
}
