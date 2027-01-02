import { clamp01 } from '../util/math';
import { SOAK, downpour, roadGrit } from './roadkit';

/**
 * How deep a wheel stands in water at a place, 0 to 1, read from the very same picture the road shaders paint their
 * puddles with. So water flies where water is drawn.
 */
type Water = (x: number, z: number) => number;

/** One stone of the grit picture, blended with its neighbours as the graphics card does it. */
function grit(u: number, v: number): number {
  const { data, width } = roadGrit().image as { data: Uint8Array; width: number };
  const x = u * width - .5, y = v * width - .5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, m = width - 1;
  const at = (p: number, q: number) => data[(q & m) * width + (p & m)];
  return ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b) / 255;
}

/** The pools of the city and the docks: `roadPool` in the shaders. */
const pools: Water = (x, z) => {
  const t = clamp01((grit(x * .0021, z * .0021) * .62 + grit(x * .013, z * .013) * .38 + downpour.uSoak.value * SOAK - .50) / .12);
  return t * t * (3 - 2 * t);
};

let water: Water = pools;
/** A map with puddles of its own brings its own rule. */
export function usePuddles(rule: Water): void { water = rule; }
export const puddleAt: Water = (x, z) => water(x, z);
