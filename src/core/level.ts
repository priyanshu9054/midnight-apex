import type { Style } from './roster';

/** How hard the rivals make it. The road, the cars and the player's own handling are the same at every level. */

export type LevelId = 'easy' | 'medium' | 'hard';
export interface Level {
  id: LevelId;
  title: string;
  about: string;
  /** Shares of the cornering grip and braking each rival would use at their best. */
  corner: number;
  brake: number;
  /** Share of the throttle they use, so they are slower on the straights as well. */
  power: number;
  /** Added to the chance of getting a corner wrong, and to the time they take to react to green. */
  error: number;
  reaction: number;
  /** How far a rival changes pace to stay near the player: once well ahead they ease off by this share, once behind they push by `push`. */
  wait: number;
  push: number;
  /** How much of each rival's own strength counts, how ready they are to use the car as a tool, and whether the one to beat always comes. */
  gift: number;
  rough: number;
  boss: boolean;
  /** How much traffic there is when a race goes through it, 1 being the usual amount. */
  busy: number;
}

export const LEVELS: Level[] = [
  { id: 'easy', title: 'Easy', about: 'Rivals brake early and wait for you', corner: .755, brake: .755, power: .755, error: .10, reaction: .35, wait: .22, push: .02, gift: .1, rough: 0, boss: false, busy: .75 },
  { id: 'medium', title: 'Medium', about: 'A fair fight', corner: .865, brake: .87, power: .86, error: .05, reaction: .14, wait: .06, push: .025, gift: .2, rough: 0, boss: false, busy: 1 },
  { id: 'hard', title: 'Hard', about: 'They shove, they block, and Marlow always comes', corner: 1, brake: 1, power: 1, error: 0, reaction: 0, wait: .025, push: .025, gift: 1, rough: 1, boss: true, busy: 1.15 },
];
const STORE = 'midnight-apex.level';
export const levelById = (id: string | null): Level => LEVELS.find(l => l.id === id) ?? LEVELS[1];

/** The level picked last time. An address can name one for a single visit. */
export function recallLevel(): Level {
  const asked = new URLSearchParams(location.search).get('level');
  try { return levelById(asked ?? localStorage.getItem(STORE)); } catch { return levelById(asked); }
}
export function keepLevel(id: LevelId): void {
  try { localStorage.setItem(STORE, id); } catch { /* a private window forgets it again */ }
}

/** The same driver on an easier or a harder day. */
export const atLevel = (style: Style, level: Level): Style => ({
  ...style, corner: style.corner * level.corner, brake: style.brake * level.brake, power: level.power,
  error: style.error + level.error, reaction: style.reaction + level.reaction, attack: style.attack * (.4 + .6 * level.corner), // The one to beat is never far: he finds more when behind, and would rather be seen winning than win alone.
  wait: style.boss && level.boss ? .045 : level.wait, push: style.boss && level.boss ? .07 : level.push,
  pull: (style.pull ?? 0) * level.gift, hold: (style.hold ?? 0) * level.gift, bottle: (style.bottle ?? 0) * level.gift, rough: (style.rough ?? 0) * level.rough,
});
