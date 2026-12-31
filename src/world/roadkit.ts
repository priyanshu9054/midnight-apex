import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeNoiseTexture } from '../car/geometry/textures';

export interface Frame {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  distance: number;
}

/** Evenly spaced frames along a closed or open centreline. */
export function sampleFrames(curve: THREE.Curve<THREE.Vector3>, divisions: number, closed: boolean): Frame[] {
  const frames: Frame[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  let distance = 0;
  let prev: THREE.Vector3 | null = null;
  const count = closed ? divisions : divisions + 1;

  for (let i = 0; i < count; i++) {
    const t = i / divisions;
    const pos = curve.getPointAt(Math.min(t, 1));
    const tangent = curve.getTangentAt(Math.min(t, 1)).setY(0).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    if (prev) distance += pos.distanceTo(prev);
    prev = pos;
    frames.push({ pos, tangent, right, distance });
  }
  return frames;
}

/**
 * Flat ribbon following the centreline, UV-tiled along its length.
 * Winding matters: get it backwards and the whole road is backface-culled.
 */
export function buildRibbon(
  frames: Frame[],
  half: number,
  y: number,
  totalLength: number,
  closed = true,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const vScale = totalLength / (half * 2);
  const last = closed ? frames.length : frames.length - 1;

  for (let i = 0; i < last; i++) {
    const a = frames[i];
    const b = frames[(i + 1) % frames.length];
    const bDist = closed && i === frames.length - 1 ? totalLength : b.distance;

    const al = [a.pos.x - a.right.x * half, y, a.pos.z - a.right.z * half];
    const ar = [a.pos.x + a.right.x * half, y, a.pos.z + a.right.z * half];
    const bl = [b.pos.x - b.right.x * half, y, b.pos.z - b.right.z * half];
    const br = [b.pos.x + b.right.x * half, y, b.pos.z + b.right.z * half];

    const va = (a.distance / totalLength) * vScale;
    const vb = (bDist / totalLength) * vScale;

    positions.push(...al, ...br, ...bl, ...al, ...ar, ...br);
    uvs.push(0, va, 1, vb, 0, vb, 0, va, 1, va, 1, vb);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export function wallQuad(ax: number, az: number, bx: number, bz: number, y0: number, y1: number) {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az],
      3,
    ),
  );
  // UVs are not used by every caller, but mergeGeometries refuses to combine
  // geometries with different attribute sets, so every quad carries them.
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  g.computeVertexNormals();
  return g;
}

/** Box helper in world space, used for kerbs, buildings and props. */
export function box(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotY = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

/**
 * Merge a pile of geometries, reconciling their attribute sets first.
 *
 * mergeGeometries() fails outright if one geometry has a UV set and another
 * does not, and the failure surfaces far away as a null geometry, so the
 * normalisation happens here rather than at every call site.
 */
export function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (!parts.length) return null;

  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const optional = ['uv', 'uv1', 'uv2', 'color', 'tangent'];
  for (const name of optional) {
    const some = flat.some((g) => g.getAttribute(name));
    const all = flat.every((g) => g.getAttribute(name));
    if (some && !all) {
      for (const g of flat) g.deleteAttribute(name);
    }
  }
  for (const g of flat) if (!g.getAttribute('normal')) g.computeVertexNormals();

  const merged = mergeGeometries(flat, false);
  if (!merged) {
    console.warn('[roadkit] mergeAll failed; attributes still mismatched');
    return flat[0];
  }
  return merged;
}

/**
 * Radial falloff written into RGB, with alpha left at 1.
 *
 * makeRadialGlow() paints white at a falling alpha, so its colour channels are
 * white everywhere and only its alpha varies. That is fine for an additive
 * pool, but as an alphaMap (three.js reads the green channel) it is fully
 * opaque, and as a colour map on a reflective material it produces a
 * hard-edged mirror slab on the road. Masks need the falloff in RGB.
 */
export function makeSoftMask(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.4, '#c8c8c8');
  g.addColorStop(0.72, '#3c3c3c');
  g.addColorStop(1, '#000000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

/** Soft radial falloff, used for fake light pools and puddle glow. */
export function makeRadialGlow(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.4)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Wet asphalt. Lane markings are baked into the colour map; a separate noise
 * map varies roughness so the sheen breaks up instead of looking like plastic.
 */
export function makeAsphaltMaterial(totalLength: number, roadWidth: number, dashed = true) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // WET ASPHALT #1A1C22, lifted a little so lane markings still read.
  ctx.fillStyle = '#2a2d35';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 26000; i++) {
    const v = 30 + Math.random() * 30;
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1.6, 1.6);
  }
  // Patchwork repairs and tyre-polished lanes: real streets are never uniform.
  for (let i = 0; i < 9; i++) {
    const w = 40 + Math.random() * 150;
    const h = 30 + Math.random() * 120;
    ctx.fillStyle = `rgba(${22 + Math.random() * 20},${24 + Math.random() * 20},${30 + Math.random() * 22},0.55)`;
    ctx.fillRect(Math.random() * size, Math.random() * size, w, h);
  }
  ctx.fillStyle = 'rgba(70,74,82,0.22)';
  ctx.fillRect(size * 0.2, 0, size * 0.13, size);
  ctx.fillRect(size * 0.67, 0, size * 0.13, size);

  ctx.fillStyle = '#d7dde6';
  ctx.fillRect(size * 0.025, 0, size * 0.015, size);
  ctx.fillRect(size * 0.96, 0, size * 0.015, size);
  // Worn warm white, not saturated amber. A saturated yellow marking reads
  // yellow-green under this district's cyan key light, which is what made the
  // centre line look like a striped green patch behind the car.
  ctx.fillStyle = '#cdc6b6';
  if (dashed) {
    for (let y = 0; y < size; y += size / 4) ctx.fillRect(size * 0.492, y, size * 0.015, size / 8);
  } else {
    ctx.fillRect(size * 0.478, 0, size * 0.012, size);
    ctx.fillRect(size * 0.506, 0, size * 0.012, size);
  }
  // Chip the markings so they read as painted-and-worn, not printed on.
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 420; i++) {
    const r = 1 + Math.random() * 3.5;
    ctx.beginPath();
    ctx.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(0,0,0,${0.25 + Math.random() * 0.5})`;
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, totalLength / roadWidth);
  map.anisotropy = 16;
  map.colorSpace = THREE.SRGBColorSpace;

  const rough = makeNoiseTexture(256, 4, 1.5);
  rough.repeat.set(3, (totalLength / roadWidth) * 0.37);
  rough.anisotropy = 16;

  return new THREE.MeshStandardMaterial({
    map,
    roughnessMap: rough,
    roughness: 0.3,
    metalness: 0.2,
    envMapIntensity: 1.9,
  });
}
