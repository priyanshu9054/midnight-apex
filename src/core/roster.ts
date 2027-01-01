import type { CarLook } from '../car/CarModel';
import type { SpecId } from '../car/specs';
import { NOBODY } from './driver';

/** How a rival drives. Everything is expressed as what they ask of the car, never as extra grip or power. */
export interface Style {
  /** Share of the available cornering grip they are willing to use. */
  corner: number;
  /** Deceleration they plan their braking points around, m/s². Higher brakes later. */
  brake: number;
  /** 0 waits for a clean run, 1 dives for every gap. */
  attack: number;
  /** 0 holds the racing line, 1 covers the inside whenever someone closes up. */
  defend: number;
  /** Chance per corner of getting it wrong. */
  error: number;
  /** Nitro reserve they like to keep back. */
  reserve: number;
  /** Throws the car sideways into slow corners. */
  slides: number;
  /** Seconds after green. */
  reaction: number;
}

export interface Racer {
  name: string;
  spec: SpecId;
  look?: Partial<CarLook>;
  underglow?: number;
  style: Style;
}

/** Entry 0 is the player. The rest line up in this order on the grid. Use `lineup` for an actual race. */
export const ROSTER: Racer[] = [
  { name: NOBODY, spec: 'r34', style: { corner: .93, brake: 9, attack: .5, defend: 0, error: 0, reserve: .2, slides: 0, reaction: .2 } },
  { name: 'Kai', spec: 'supra', underglow: 0xa31bff, style: { corner: .90, brake: 9.4, attack: .8, defend: .3, error: .10, reserve: .05, slides: .2, reaction: .16 } },
  { name: 'Reina', spec: 'evo', underglow: 0x159cff, style: { corner: .97, brake: 10.2, attack: .7, defend: .4, error: .05, reserve: .25, slides: 0, reaction: .13 } },
  { name: 'Jun', spec: 'rx7', underglow: 0xff2440, style: { corner: .99, brake: 9.8, attack: .5, defend: .2, error: .05, reserve: .3, slides: .1, reaction: .20 } },
  { name: 'Nico', spec: 's15', underglow: 0xff36b4, style: { corner: .95, brake: 9.0, attack: .7, defend: .2, error: .14, reserve: .1, slides: .9, reaction: .24 } },
  { name: 'Alex', spec: 'r32', style: { corner: .93, brake: 9.3, attack: .3, defend: .95, error: .06, reserve: .35, slides: 0, reaction: .21 } },
  { name: 'Mika', spec: 'rx7', look: { paint: 0xdfe3e8, livery: 'split', flake: .3, plate: '足立 300|み|10-73' }, underglow: 0x20e0c0, style: { corner: .94, brake: 8.8, attack: .35, defend: .3, error: .07, reserve: .55, slides: .2, reaction: .28 } },
  { name: 'Leon', spec: 'lancer', look: { paint: 0x10161f, livery: undefined, flake: .6, plate: '大宮 501|れ|55-21' }, style: { corner: .98, brake: 9.9, attack: .9, defend: .5, error: .12, reserve: 0, slides: 0, reaction: .18 } },
];

/** The R34 when a rival brings it. */
const SPARE: Partial<CarLook> = { paint: 0x0c3fd0, flake: .7, livery: 'pinstripe', plate: '横浜 332|ゆ|20-34' };

/** The field when the player brings `mine`. Whoever usually drives that car takes the R34, so no two cars look the same. */
export function lineup(mine: SpecId, name = ''): Racer[] {
  const field = ROSTER.map(r => ({ ...r }));
  const twin = field.findIndex((r, i) => i > 0 && r.spec === mine);
  if (twin > 0) Object.assign(field[twin], { spec: 'r34', look: SPARE });
  field[0].spec = mine;
  field[0].name = name || NOBODY;
  return field;
}
