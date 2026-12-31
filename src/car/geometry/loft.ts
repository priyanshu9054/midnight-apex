import * as THREE from 'three';
import { lerp } from '../../util/math';

export interface Station {
  /** Position along the car's length. +Z is the nose. */
  z: number;
  /** Section extents in Y. */
  yBottom: number;
  yTop: number;
  /** Half-width at the widest point of the section. */
  width: number;
  /** Width multiplier at the shoulder (top) and rocker (bottom). */
  topTaper?: number;
  bottomTaper?: number;
  /** 2 = ellipse, 4-6 = increasingly square. Controls how crisp the body is. */
  squareness?: number;
}

export interface LoftOptions {
  /** Points around each section. Must be a multiple of 4 for clean symmetry. */
  segments?: number;
  capFront?: boolean;
  capBack?: boolean;
  /**
   * Optional per-quad material assignment. Receives the normalised position
   * around the ring (0 = +X side, 0.25 = top, 0.5 = -X side, 0.75 = bottom)
   * and the station index, and returns a material group index.
   */
  materialFor?: (ringT: number, stationIndex: number, z: number) => number;
  groupCount?: number;
}

/**
 * Builds a closed tube by lofting superelliptical sections along Z. This is how
 * the bodywork gets continuous curvature instead of looking like welded boxes.
 */
export function loftBody(stations: Station[], options: LoftOptions = {}): THREE.BufferGeometry {
  const segments = options.segments ?? 32;
  const rings: THREE.Vector3[][] = [];

  for (const st of stations) {
    const n = st.squareness ?? 4;
    const topTaper = st.topTaper ?? 1;
    const bottomTaper = st.bottomTaper ?? 1;
    const cy = (st.yTop + st.yBottom) * 0.5;
    const h = (st.yTop - st.yBottom) * 0.5;
    const ring: THREE.Vector3[] = [];

    for (let i = 0; i < segments; i++) {
      const th = (i / segments) * Math.PI * 2;
      const ct = Math.cos(th);
      const sn = Math.sin(th);
      const sx = Math.sign(ct) * Math.pow(Math.abs(ct), 2 / n);
      const sy = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n);
      const taper = sy >= 0 ? lerp(1, topTaper, sy) : lerp(1, bottomTaper, -sy);
      ring.push(new THREE.Vector3(st.width * taper * sx, cy + h * sy, st.z));
    }
    rings.push(ring);
  }

  const positions: number[] = [];
  const groups: { start: number; count: number; material: number }[] = [];
  const groupCount = options.groupCount ?? 1;
  const buckets: number[][] = Array.from({ length: groupCount }, () => []);

  const push = (bucket: number[], a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    bucket.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };

  for (let s = 0; s < rings.length - 1; s++) {
    const r0 = rings[s];
    const r1 = rings[s + 1];
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      const ringT = i / segments;
      const mat = options.materialFor ? options.materialFor(ringT, s, stations[s].z) : 0;
      const bucket = buckets[Math.min(mat, groupCount - 1)];
      // Wound so the outward normal faces away from the body axis. Get this
      // backwards and the car renders inside-out: you see straight through the
      // near panel to the inside of the far one.
      push(bucket, r0[i], r1[j], r1[i]);
      push(bucket, r0[i], r0[j], r1[j]);
    }
  }

  const capRing = (ring: THREE.Vector3[], flip: boolean) => {
    const centre = new THREE.Vector3();
    for (const p of ring) centre.add(p);
    centre.multiplyScalar(1 / ring.length);
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      if (flip) push(buckets[0], centre, ring[j], ring[i]);
      else push(buckets[0], centre, ring[i], ring[j]);
    }
  };
  if (options.capFront ?? true) capRing(rings[rings.length - 1], false);
  if (options.capBack ?? true) capRing(rings[0], true);

  let offset = 0;
  for (let m = 0; m < groupCount; m++) {
    const b = buckets[m];
    if (b.length === 0) continue;
    positions.push(...b);
    groups.push({ start: offset, count: b.length / 3, material: m });
    offset += b.length / 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  for (const g of groups) geo.addGroup(g.start, g.count, g.material);
  geo.computeVertexNormals();
  return geo;
}
