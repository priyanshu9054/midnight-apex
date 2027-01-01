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
}

export const LEVELS: Level[] = [
  { id: 'easy', title: 'Easy', about: 'Rivals brake early and wait for you', corner: .755, brake: .755, power: .755, error: .10, reaction: .35, wait: .22, push: .02 },
  { id: 'medium', title: 'Medium', about: 'A fair fight', corner: .885, brake: .885, power: .885, error: .05, reaction: .14, wait: .06, push: .025 },
  { id: 'hard', title: 'Hard', about: 'Every rival at full pace', corner: 1, brake: 1, power: 1, error: 0, reaction: 0, wait: .025, push: .025 },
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
  error: style.error + level.error, reaction: style.reaction + level.reaction, attack: style.attack * (.4 + .6 * level.corner), wait: level.wait, push: level.push,
});
