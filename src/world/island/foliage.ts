import * as THREE from 'three';
import { clamp01, lerp, smoothstep } from '../../util/math';
import { lattice, pressed } from './build';
import { dice } from './dice';

/** The twig and bark of roadside shrubs, painted once when the island loads. A twig on a card is a metre or so long. */
const N = 512;
type Ink = [number, number, number];
const css = ([r, g, b]: Ink, k = 1) => `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
const mix = (a: Ink, b: Ink, t: number): Ink => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

interface Broad { leaf: number; slim: number; gap: number; deep: Ink; fresh: Ink; gloss: number }
const SHRUB: Broad = { leaf: 42, slim: .28, gap: 16, deep: [36, 60, 25], fresh: [98, 128, 48], gloss: .22 };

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

export function leafTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = N;
  const c = canvas.getContext('2d', { willReadFrequently: true })!, rng = dice(993);
  broadleaf(c, SHRUB, rng);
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

/** Smooth bark with flakes, as brightness and relief. */
export function barkTexture(): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  const rng = dice(90), noise = (across: number, down: number) => lattice(rng, across, down);
  const bend = noise(4, 6), broad = noise(6, 5), fine = noise(64, 90), speck = noise(110, 200), flakes = noise(9, 13);
  return pressed(256, 512, 4, (u, w) => {
    const warp = (bend(u, w) - .5) * .10;
    const h = .58 + broad(u, w) * .16 - smoothstep(.60, .63, flakes(u + warp, w)) * .20 + fine(u, w) * .14 + speck(u, w) * .12;
    const tone = .55 + h * .5, warm = smoothstep(.55, .40, h) * .25;
    return { high: h, tone: [tone * (1 + warm), tone, tone * (1 - warm * .5)] };
  });
}
