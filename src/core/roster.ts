import type { CarLook } from '../car/CarModel';
import type { SpecId } from '../car/specs';
import { NOBODY } from './driver';
import { atLevel, levelById, type Level } from './level';

/** How a rival drives: what they ask of the car, and the one thing they are better at than anybody else. */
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
  /** Share of the throttle they will use. All of it unless said otherwise. */
  power?: number;
  /** Pace given up when well ahead of the player, and found when behind. */
  wait?: number;
  push?: number;
  /** Their strength, as shares on top of what the car has: pulling power, grip, and nitro won by sliding. How much of it counts depends on the level. */
  pull?: number;
  hold?: number;
  bottle?: number;
  /** Keeps that power back for the last part of the race. */
  late?: boolean;
  /** 0 never touches another car on purpose, 1 shoves whoever is in the way. Only on Hard. */
  rough?: number;
  /** Never lets the player get away. */
  boss?: boolean;
}

/** What somebody is known for, as the list on the grid puts it. */
export type Kind = 'straight' | 'corner' | 'drift' | 'late' | 'block' | 'fight' | 'boss';
export const KNOWN_FOR: Record<Kind, string> = { straight: 'Straights', corner: 'Corners', drift: 'Drifts', late: 'Finishes', block: 'Blocks', fight: 'Fights', boss: 'To beat' };
/** The one to beat. On Hard he never misses a race. */
export const BOSS = 'Marlow';

export interface Racer {
  name: string;
  spec: SpecId;
  look?: Partial<CarLook>;
  underglow?: number;
  /** Drives one of the cars from overseas. */
  visitor?: true;
  /** Who of the sixteen in src/world/People.ts sits in the car. */
  person: number;
  style: Style;
  kind?: Kind;
}

/** Entry 0 is the player, the rest is everyone who might turn up. Use `lineup` for an actual race. */
export const ROSTER: Racer[] = [
  { name: NOBODY, person: 8, spec: 'r34', style: { corner: .93, brake: 9, attack: .5, defend: 0, error: 0, reserve: .2, slides: 0, reaction: .2 } },
  { name: 'Kai', person: 0, spec: 'supra', underglow: 0x8ee01a, kind: 'straight', style: { corner: .95, brake: 9.4, attack: .8, defend: .3, error: .10, reserve: .05, slides: .2, reaction: .16, pull: .18, rough: .5 } },
  { name: 'Reina', person: 11, spec: 'evo', underglow: 0x159cff, kind: 'corner', style: { corner: .96, brake: 10.3, attack: .7, defend: .4, error: .05, reserve: .25, slides: 0, reaction: .13, hold: .035, rough: .35 } },
  { name: 'Jun', person: 1, spec: 'rx7', underglow: 0xff7a12, kind: 'corner', style: { corner: .99, brake: 9.8, attack: .5, defend: .2, error: .05, reserve: .3, slides: .1, reaction: .20, hold: .035, rough: .25 } },
  { name: 'Nico', person: 2, spec: 's15', underglow: 0xff7a12, kind: 'drift', style: { corner: .95, brake: 9.0, attack: .7, defend: .2, error: .12, reserve: .1, slides: .95, reaction: .24, bottle: 1.5, pull: .14, hold: .04, rough: .5 } },
  { name: 'Alex', person: 3, spec: 'r32', kind: 'block', style: { corner: .95, brake: 9.3, attack: .3, defend: 1, error: .06, reserve: .35, slides: 0, reaction: .21, hold: .05, pull: .04, rough: .6 } },
  { name: 'Mika', person: 12, spec: 'rx7', look: { paint: 0xdfe3e8, livery: 'split', flake: .3, plate: '足立 300|み|10-73' }, underglow: 0x20e0c0, kind: 'late', style: { corner: .95, brake: 9.4, attack: .35, defend: .3, error: .07, reserve: .55, slides: .2, reaction: .28, pull: .26, late: true, rough: .2 } },
  { name: 'Leon', person: 4, spec: 'lancer', look: { paint: 0x10161f, livery: undefined, flake: .6, plate: '大宮 501|れ|55-21' }, kind: 'fight', style: { corner: .98, brake: 9.9, attack: .95, defend: .5, error: .12, reserve: 0, slides: 0, reaction: .18, hold: .045, pull: .05, rough: .95 } },
  { name: 'Marlow', person: 5, spec: 'charger', visitor: true, underglow: 0xff2a1f, kind: 'boss', style: { corner: .99, brake: 10.2, attack: .95, defend: .8, error: .02, reserve: .05, slides: .1, reaction: .12, pull: .13, hold: .11, rough: 1, boss: true } },
  { name: 'Tess', person: 13, spec: 'mustang', visitor: true, underglow: 0x35d07a, kind: 'drift', style: { corner: .96, brake: 9.4, attack: .75, defend: .3, error: .08, reserve: .1, slides: .9, reaction: .15, bottle: 1.5, pull: .11, hold: .03, rough: .55 } },
  { name: 'Idris', person: 6, spec: 'lykan', visitor: true, underglow: 0xff2440, kind: 'straight', style: { corner: .92, brake: 9.2, attack: .4, defend: .6, error: .06, reserve: .3, slides: 0, reaction: .22, pull: .13, rough: .3 } },
  { name: 'Dax', person: 7, spec: 'daytona', visitor: true, underglow: 0xff5a3c, kind: 'straight', style: { corner: .96, brake: 9.4, attack: .7, defend: .7, error: .10, reserve: .2, slides: .3, reaction: .20, pull: .17, rough: .6 } },
  { name: 'Yuki', person: 14, spec: 's2000', visitor: true, underglow: 0xff4ab0, kind: 'corner', style: { corner: .98, brake: 9.8, attack: .8, defend: .3, error: .07, reserve: .1, slides: .2, reaction: .10, hold: .035, rough: .35 } },
  { name: 'Sol', person: 15, spec: 'eclipse', visitor: true, underglow: 0x4be02a, kind: 'fight', style: { corner: .95, brake: 9.4, attack: 1, defend: .4, error: .09, reserve: .05, slides: .1, reaction: .17, hold: .035, pull: .07, rough: .9 } },
];

/** The R34 when a rival brings it. */
const SPARE: Partial<CarLook> = { paint: 0x0c3fd0, flake: .7, livery: 'pinstripe', plate: '横浜 332|ゆ|20-34' };

/** Cars on the grid, the player's included. */
export const GRID = 8;

const shuffle = <T>(list: T[], luck: () => number): T[] => {
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(luck() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
};

/**
 * The field when the player brings `mine`. More drivers want to race than fit on the grid, so every race draws a fresh
 * mix of the regulars and the visitors. Whoever usually drives the player's car takes the R34, so no two cars look the same.
 * `wanted` is somebody who has business with the player: they are sure to come, and stand first among the rivals.
 * `size` is how many line up, the player included.
 */
export function lineup(mine: SpecId, name = '', luck: () => number = Math.random, level: Level = levelById('hard'), wanted?: string, size = GRID): Racer[] {
  const [me, ...rivals] = ROSTER.map(r => ({ ...r }));
  const twin = rivals.find(r => r.spec === mine);
  if (twin) Object.assign(twin, { spec: 'r34', look: SPARE });
  const regulars = shuffle(rivals.filter(r => !r.visitor), luck), visitors = shuffle(rivals.filter(r => r.visitor), luck);
  const sure = [...regulars.splice(0, 3), ...visitors.splice(0, 3)], last = shuffle([...regulars, ...visitors], luck);
  const field = shuffle([...sure, ...last.slice(0, GRID - 1 - sure.length)], luck), guest = rivals.find(r => r.name === wanted);
  if (guest) field.splice(0, field.length, guest, ...field.filter(r => r !== guest).slice(0, GRID - 2));
  const boss = rivals.find(r => r.name === BOSS)!;
  if (level.boss && guest !== boss && (!guest || size > 2)) {
    // He starts from the front, or as near to it as the field allows.
    const others = field.filter(r => r !== boss), before = Math.max(0, Math.min(2, size - 2));
    field.splice(0, field.length, ...others.slice(0, before), boss, ...others.slice(before));
  }
  return [{ ...me, spec: mine, name: name || NOBODY }, ...field.slice(0, size - 1).map(r => ({ ...r, style: atLevel(r.style, level) }))];
}
