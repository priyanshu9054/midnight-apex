import * as THREE from 'three';
import { clamp01, lerp, smoothstep } from '../../util/math';
import { lattice, pressed } from './build';
import { dice } from './dice';
import { KEYAKI, KONARA, PINE, SHRUB } from './growth';

/** Leafy twigs and bark, painted once when the island loads. A twig on a card is a metre or so long. */
const N = 512;
type Ink = [number, number, number];
const css = ([r, g, b]: Ink, k = 1) => `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
const mix = (a: Ink, b: Ink, t: number): Ink => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

interface Broad { leaf: number; slim: number; gap: number; deep: Ink; fresh: Ink; gloss: number }
const BROAD: Record<number, Broad> = {
  [KONARA]: { leaf: 37, slim: .25, gap: 15, deep: [44, 66, 24], fresh: [112, 136, 50], gloss: .10 },
  [KEYAKI]: { leaf: 31, slim: .24, gap: 12.5, deep: [47, 72, 27], fresh: [122, 146, 56], gloss: .06 },
  [SHRUB]: { leaf: 42, slim: .28, gap: 16, deep: [36, 60, 25], fresh: [98, 128, 48], gloss: .22 },
};

/** One leaf from its stalk at the origin towards +x, folded a little along the middle. */
function leaf(c: CanvasRenderingContext2D, x: number, y: number, turn: number, long: number, wide: number, tone: Ink, light: number, gloss: number): void {
  c.save();
  c.translate(x, y); c.rotate(turn);
  const half = (s: number) => {
    c.beginPath(); c.moveTo(0, 0);
    c.bezierCurveTo(long * .22, s * wide * 1.25, long * .68, s * wide * 1.15, long, 0);
    c.closePath(); c.fill();
  };
  c.fillStyle = css(tone, light); half(1);
  c.fillStyle = css(mix(tone, [225, 235, 205], gloss), light * 1.16); half(-1);
  c.strokeStyle = css(mix(tone, [205, 214, 140], .45), light); c.lineWidth = 1;
  c.beginPath(); c.moveTo(0, 0); c.lineTo(long * .9, 0); c.stroke();
  c.restore();
}

function broadleaf(c: CanvasRenderingContext2D, o: Broad, rng: () => number): void {
  // Three sprays one over the other: shaded ones behind, the sunlit one in front. Each has gaps and
  // uneven shoots, so that a crown built from many of them has a ragged edge and lets the sky through.
  for (let layer = 0; layer < 3; layer++) {
    const light = [.56, .78, 1][layer], stems: [number, number, number][] = [];
    c.save();
    c.translate(N / 2 + [-14, 16, 0][layer], N - 4); c.rotate([-.34, .36, .02][layer]);
    const reach = N * [.70, .62, .88][layer];
    for (let k = 0; k < 9; k++) {
      const t = .10 + k * .10, side = k % 2 ? 1 : -1;
      for (const s of [side, -side]) {
        const length = 186 * (1 - .62 * Math.abs(t - .30) - .28 * t) * (.50 + rng() * .62);
        if (rng() > .22) stems.push([t + (s === side ? 0 : .045), s * (1.02 - t * .30 + (rng() - .5) * .45), length]);
      }
    }
    const middle = (t: number) => Math.sin(t * 2.4 + layer) * 12;
    c.strokeStyle = css([86, 72, 44], light); c.lineCap = 'round'; c.lineWidth = 4.5;
    c.beginPath(); c.moveTo(0, 0); for (let t = .1; t <= 1; t += .1) c.lineTo(middle(t), -reach * t); c.stroke();
    const along = (x: number, y: number, turn: number, length: number) => {
      c.strokeStyle = css([92, 84, 46], light); c.lineWidth = 2;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(turn) * length, y + Math.sin(turn) * length); c.stroke();
      const n = Math.max(2, Math.round(length / o.gap));
      for (let i = 1; i <= n; i++) {
        const f = i / n, s = i % 2 ? 1 : -1, size = o.leaf * (.72 + rng() * .5) * (f > .9 ? .85 : 1);
        const tone = mix(o.deep, o.fresh, clamp01(rng() * .75 + f * .22 + (layer - 1) * .12));
        leaf(c, x + Math.cos(turn) * length * f, y + Math.sin(turn) * length * f, turn + (i === n ? 0 : s * (.75 + rng() * .45)), size, size * o.slim * (.8 + rng() * .45), tone, light * (.86 + rng() * .24), o.gloss);
      }
    };
    for (const [t, turn, length] of stems) along(middle(t), -reach * t, -Math.PI / 2 + turn, length);
    along(middle(.86), -reach * .86, -Math.PI / 2, reach * .12);
    c.restore();
  }
}

/** Cedar: cords of short curved needles that fan out from a hanging bough. */
function cedar(c: CanvasRenderingContext2D, rng: () => number): void {
  const deep: Ink = [30, 50, 28], fresh: Ink = [92, 120, 58];
  const cord = (x: number, y: number, turn: number, length: number, bend: number, light: number, age: number) => {
    const n = Math.round(length / 4.6);
    for (const shade of [0, 1]) {
      // Needles drawn together, dark ones first, so that a cord is two strokes and not two hundred.
      c.beginPath();
      let px = x, py = y, a = turn;
      for (let i = 0; i <= n; i++) {
        const f = i / n, size = (12.5 - 5 * f) * (.85 + rng() * .3);
        for (const s of [-1, 1]) {
          if ((i + (s > 0 ? 1 : 0)) % 2 === shade) continue;
          const b = a + s * (.62 - .25 * f), e = b - s * .32;
          c.moveTo(px, py); c.quadraticCurveTo(px + Math.cos(b) * size * .6, py + Math.sin(b) * size * .6, px + Math.cos(b) * size * .5 + Math.cos(e) * size * .55, py + Math.sin(b) * size * .5 + Math.sin(e) * size * .55);
        }
        a += bend / n; px += Math.cos(a) * length / n; py += Math.sin(a) * length / n;
      }
      c.strokeStyle = css(mix(deep, fresh, clamp01(age + (shade ? .28 : 0))), light); c.lineWidth = 2.5; c.stroke();
    }
  };
  c.lineCap = 'round';
  for (let layer = 0; layer < 3; layer++) {
    const light = [.52, .76, 1][layer];
    c.save(); c.translate(N / 2 + [-12, 14, 0][layer], N - 4); c.rotate([-.40, .42, 0][layer]);
    const reach = N * [.60, .54, .80][layer];
    c.strokeStyle = css([88, 62, 38], light); c.lineWidth = 5; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -reach * .8); c.stroke();
    for (let k = 0; k < 15; k++) {
      const t = .08 + .060 * k, s = k % 2 ? 1 : -1, y = -reach * t, length = 190 * (1 - .60 * t) * (.55 + rng() * .55), turn = -Math.PI / 2 + s * (1.02 - .42 * t);
      cord(0, y, turn, length, -s * .42, light * (.9 + rng() * .2), .12 + rng() * .25);
      for (let i = 1; i < 4; i++) {
        const f = i / 4.2, q = turn - s * .42 * f;
        for (const o of [-1, 1]) cord(Math.cos(turn - s * .21 * f) * length * f, y + Math.sin(turn - s * .21 * f) * length * f, q + o * (.62 + rng() * .2), length * .40 * (1.1 - f * .5), -o * .35, light * (.84 + rng() * .26), .22 + rng() * .42);
      }
    }
    cord(0, -reach * .78, -Math.PI / 2, reach * .24, .1, light, .4);
    c.restore();
  }
}

/** Pine: bursts of long needles at the ends of short shoots. */
function needles(c: CanvasRenderingContext2D, rng: () => number): void {
  const deep: Ink = [30, 54, 34], fresh: Ink = [104, 132, 70];
  c.lineCap = 'round';
  for (let layer = 0; layer < 3; layer++) for (let k = 0; k < 11; k++) {
    const light = [.50, .76, 1][layer], x = N * (.16 + .68 * rng()), y = N * (.97 - .56 * rng() * (1 - Math.abs(x / N - .5) * .9)), lean = (x / N - .5) * 1.3 + (rng() - .5) * .5;
    c.strokeStyle = css([104, 74, 46], light); c.lineWidth = 4;
    c.beginPath(); c.moveTo(lerp(N / 2, x, .55), Math.min(N, y + 90)); c.lineTo(x, y); c.stroke();
    for (const shade of [0, 1, 2]) {
      c.beginPath();
      for (let i = 0; i < 24; i++) {
        const a = -Math.PI / 2 + lean + (rng() + rng() - 1) * 1.75, size = 70 * (.72 + rng() * .4), s = rng() * 16;
        const ox = x - Math.sin(lean) * s, oy = y + Math.cos(lean) * s;
        c.moveTo(ox, oy); c.lineTo(ox + Math.cos(a) * size, oy + Math.sin(a) * size);
      }
      c.strokeStyle = css(mix(deep, fresh, shade * .36 + rng() * .2), light); c.lineWidth = 2.1; c.stroke();
    }
  }
}

export function leafTexture(kind: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = N;
  const c = canvas.getContext('2d', { willReadFrequently: true })!, rng = dice(900 + kind * 31);
  if (BROAD[kind]) broadleaf(c, BROAD[kind], rng);
  else if (kind === PINE) needles(c, rng);
  else cedar(c, rng);
  // Fill the see-through parts with the average leaf colour, so the edges do not turn grey further away.
  const image = c.getImageData(0, 0, N, N), d = image.data, sum = [0, 0, 0, 0];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { sum[3]++; for (let k = 0; k < 3; k++) sum[k] += d[i + k]; }
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { for (let k = 0; k < 3; k++) d[i + k] = sum[k] / sum[3]; d[i + 3] = 1; }
  c.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Bark as brightness and relief. Kind 0 is furrowed, 1 smooth with flakes, 2 in long strips. */
export function barkTexture(kind: number): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  const rng = dice(77 + kind * 13), noise = (across: number, down: number) => lattice(rng, across, down);
  const bend = noise(4, 6), broad = noise(6, 5), fine = noise(64, 90), speck = noise(110, 200);
  const strips = noise(22, 5), threads = noise(70, 12), cracks = noise(9, 7), cracks2 = noise(17, 16), flakes = noise(9, 13);
  return pressed(256, 512, [9, 4, 9][kind], (u, w) => {
    const warp = (bend(u, w) - .5) * .10;
    let h: number;
    if (kind === 2) {
      const ridge = Math.abs(strips(u + warp * .7, w) * 2 - 1), thread = Math.abs(threads(u + warp * .7, w) * 2 - 1);
      h = smoothstep(.02, .42, ridge) * .62 + smoothstep(0, .7, thread) * .26 + fine(u, w) * .12;
    } else if (kind === 0) {
      const a = Math.abs(cracks(u + warp, w) * 2 - 1), b = Math.abs(cracks2(u - warp, w) * 2 - 1);
      h = smoothstep(.02, .36, a) * smoothstep(0, .28, b) * .72 + fine(u, w) * .20 + speck(u, w) * .08;
    } else {
      h = .58 + broad(u, w) * .16 - smoothstep(.60, .63, flakes(u + warp, w)) * .20 + fine(u, w) * .14 + speck(u, w) * .12;
    }
    const tone = kind === 1 ? .55 + h * .5 : .26 + h * .80, warm = kind === 1 ? smoothstep(.55, .40, h) * .25 : (1 - h) * .22;
    return { high: h, tone: [tone * (1 + warm), tone, tone * (1 - warm * .5)] };
  });
}
