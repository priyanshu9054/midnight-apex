import * as THREE from 'three';
import { clamp01, lerp } from '../../util/math';
import { dice } from './dice';
import { frames, islandHeight, length } from './terrain';

/** Shared tools for things built beside the road. */
export const step = length / frames.length;

/** A point beside the road. A positive offset is to the left of the way you drive. */
export function beside(along: number, offset: number) {
  const f = frames[(Math.round(along / step) % frames.length + frames.length) % frames.length];
  const x = f.pos.x - f.right.x * offset, z = f.pos.z - f.right.z * offset;
  return { x, z, y: islandHeight(x, z), yaw: Math.atan2(f.tangent.x, f.tangent.z), road: f.pos.y };
}

export const tone = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

/** Flat faces gathered by finish, each in one draw. */
export class Faces {
  readonly position: number[] = []; readonly uv: number[] = []; readonly color: number[] = []; readonly index: number[] = [];

  /** Corners go round from bottom left. `low` and `high` dim the two bottom and the two top corners. */
  quad(p: THREE.Vector3[], u: number, v: number, tint: THREE.Color, low = 1, high = 1): void {
    const base = this.position.length / 3;
    p.forEach((q, i) => {
      const k = i > 1 ? high : low;
      this.position.push(q.x, q.y, q.z);
      this.uv.push(i === 1 || i === 2 ? u : 0, i > 1 ? v : 0);
      this.color.push(tint.r * k, tint.g * k, tint.b * k);
    });
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** As `quad`, with a part of a picture: left, bottom, width and height from 0 to 1. */
  picture(p: THREE.Vector3[], part: readonly [number, number, number, number], tint = WHITE): void {
    const start = this.uv.length, [x, y, w, h] = part;
    this.quad(p, w, h, tint);
    for (let i = start; i < this.uv.length; i += 2) { this.uv[i] += x; this.uv[i + 1] += y; }
  }

  /** A round bar through some points. */
  tube(at: THREE.Vector3[], r: number | number[], tint: THREE.Color, sides = 5): void {
    const u = new THREE.Vector3(1, 0, 0), w = new THREE.Vector3(), axis = new THREE.Vector3();
    let before: THREE.Vector3[] | undefined;
    at.forEach((p, i) => {
      axis.copy(at[Math.min(at.length - 1, i + 1)]).sub(at[Math.max(0, i - 1)]).normalize();
      if (!i && Math.abs(axis.x) > .8) u.set(0, 0, 1);
      u.addScaledVector(axis, -u.dot(axis)).normalize(); w.crossVectors(axis, u);
      const ring = Array.from({ length: sides }, (_, s) => {
        const a = s / sides * Math.PI * 2, thick = typeof r === 'number' ? r : r[i];
        return p.clone().addScaledVector(u, Math.cos(a) * thick).addScaledVector(w, Math.sin(a) * thick);
      });
      if (before) for (let s = 0; s < sides; s++) { const n = (s + 1) % sides; this.quad([before[s], before[n], ring[n], ring[s]], 1, 1, tint); }
      before = ring;
    });
  }

  mesh(material: THREE.Material, shadows = true): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setIndex(this.index);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = shadows; mesh.receiveShadow = true;
    mesh.layers.enable(1);
    return mesh;
  }
}
export const WHITE = tone(1, 1, 1);

export function paint(width: number, height: number, draw: (c: CanvasRenderingContext2D, rng: () => number) => void, repeat = true): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d')!, dice(width * 7 + height));
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** A surface worked out point by point: its brightness or colour, and the relief that light catches on, with its height in the alpha channel. Repeats both ways. */
export function pressed(W: number, H: number, deep: number, at: (u: number, v: number) => { high: number; tone: number | [number, number, number] }): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  const high = new Float32Array(W * H), map = new Uint8Array(W * H * 4), relief = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, p = at((x + .5) / W, (y + .5) / H), [r, g, b] = typeof p.tone === 'number' ? [p.tone, p.tone, p.tone] : p.tone;
    high[i] = p.high;
    map.set([clamp01(r) * 255, clamp01(g) * 255, clamp01(b) * 255, 255], i * 4);
  }
  let low = Infinity, top = -Infinity;
  for (const h of high) { low = Math.min(low, h); top = Math.max(top, h); }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = high[y * W + (x + 1) % W] - high[y * W + (x + W - 1) % W], dy = high[((y + 1) % H) * W + x] - high[((y + H - 1) % H) * W + x];
    const nx = -dx * deep * .5, ny = -dy * deep * .5, l = Math.hypot(nx, ny, 1);
    relief.set([(nx / l * .5 + .5) * 255, (ny / l * .5 + .5) * 255, (1 / l * .5 + .5) * 255, (high[y * W + x] - low) / (top - low || 1) * 255], (y * W + x) * 4);
  }
  // Both hold plain numbers: the brightness multiplies the colour of each part.
  const finish = (data: Uint8Array) => {
    const t = new THREE.DataTexture(data, W, H);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  };
  return { map: finish(map), normalMap: finish(relief) };
}

/** Noise that repeats at the edges, with as many cells across and down as asked for. */
export function lattice(rng: () => number, across: number, down: number): (x: number, y: number) => number {
  const grid = Float32Array.from({ length: across * down }, rng);
  return (x, y) => {
    const u = ((x % 1) + 1) % 1 * across, w = ((y % 1) + 1) % 1 * down, i = Math.floor(u) % across, j = Math.floor(w) % down;
    let a = u - Math.floor(u), b = w - Math.floor(w); a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
    const i1 = (i + 1) % across, j1 = (j + 1) % down;
    return lerp(lerp(grid[j * across + i], grid[j * across + i1], a), lerp(grid[j1 * across + i], grid[j1 * across + i1], a), b);
  };
}
