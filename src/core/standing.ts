import type { LevelId } from './level';
import { BOSS } from './roster';
import { VOICES, type Voice } from './talk';

/** What is remembered between races: how you stand with each rival, and your name on the street. Nothing here touches the page. */

/** You and one rival, in every race you have both been in. */
export interface Bond {
  /** Times the player finished ahead of them, and behind. */
  won: number;
  lost: number;
  /** Wins in a row: the player's above zero, theirs below. */
  run: number;
  /** The player ran into them last time. */
  hit: boolean;
  /** They have spoken before. */
  met: boolean;
}

export interface Standing {
  reputation: number;
  races: number;
  wins: number;
  rivals: Record<string, Bond>;
  /** Somebody wants another go, and will keep asking for so many more races. */
  wants?: { name: string; left: number };
}

export const RANKS = [
  { title: 'Unknown', from: 0 }, { title: 'Newcomer', from: 200 }, { title: 'Regular', from: 600 },
  { title: 'Contender', from: 1400 }, { title: 'Feared', from: 3000 }, { title: 'Legend', from: 6000 },
];
/** The title that much reputation has earned, and how far it is to the next. */
export function rankOf(reputation: number) {
  const at = RANKS.filter(r => reputation >= r.from).length - 1, { title, from } = RANKS[at], next = RANKS[at + 1];
  return { at, title, next: next && { title: next.title, from: next.from }, share: next ? (reputation - from) / (next.from - from) : 1 };
}

/** How a race went, as the player crossed the line. */
export interface Outcome {
  level: LevelId;
  duel: boolean;
  /** A quarter mile is over before it starts, so it is worth less. */
  drag: boolean;
  seconds: number;
  /** Everybody else in the order they were running. `gap` is how many seconds behind the player, less than zero for those ahead. */
  rivals: { name: string; gap: number; hit: boolean; out?: boolean }[];
  /** The player never saw the finish. */
  out?: boolean;
  /** Without running into anybody or anything. */
  clean: boolean;
  near: number;
  chain: number;
  drift: number;
}

export interface Words { name: string; line: string }

/** What a race changed, for the results. */
export interface Report {
  gained: number;
  parts: { label: string; points: number }[];
  before: number;
  after: number;
  /** A title earned just now. */
  promoted?: string;
  words?: Words;
  /** Who wants another go. */
  rematch?: string;
}

const STRANGER: Bond = { won: 0, lost: 0, run: 0, hit: false, met: false };
export const bondWith = (standing: Standing, name: string): Bond => standing.rivals[name] ?? STRANGER;
export const fresh = (): Standing => ({ reputation: 0, races: 0, wins: 0, rivals: {} });

/** Races a rival keeps asking for before letting it go. */
const PATIENCE = 3;
const WORTH: Record<LevelId, number> = { easy: .7, medium: 1, hard: 1.3 };

const say = (name: string, pick: (voice: Voice) => string): Words | undefined => VOICES[name] && { name, line: pick(VOICES[name]) };
/** The second of two lines every other time. */
const turn = (pair: [string, string], { won, lost }: Bond) => pair[(won + lost) % 2];

/** Who speaks up on the grid, and what they say: whoever has the most to say to you. */
export function opening(standing: Standing, rivals: string[], luck: () => number = Math.random): Words | undefined {
  const asked = standing.wants?.name;
  let best: string | undefined, most = -1;
  for (const name of rivals) {
    const bond = bondWith(standing, name);
    const weight = (name === asked ? 100 : 0) + (bond.hit ? 5 : 0) + (bond.met ? 0 : 2) + Math.min(3, Math.abs(bond.run)) + 3 * luck();
    if (weight > most) { most = weight; best = name; }
  }
  if (!best) return undefined;
  const bond = bondWith(standing, best);
  return say(best, v => best === asked ? v.again : !bond.met || !bond.run ? v.hello : bond.hit ? v.knocked : turn(bond.run > 0 ? v.sore : v.smug, bond));
}

/** Seconds between two cars that still count as nothing in it. */
export const hair = (seconds: number) => Math.min(.6, Math.max(.2, seconds * .007));

/** Write down how a race went. Changes `standing`. */
export function settle(standing: Standing, race: Outcome, luck: () => number = Math.random): Report {
  const { rivals } = race, beaten = rivals.filter(r => r.gap > 0), share = rivals.length ? beaten.length / rivals.length : 0, first = share === 1 && !race.out;
  const before = standing.reputation, asked = standing.wants?.name;
  const parts: Report['parts'] = [], add = (label: string, points: number) => { if (Math.round(points) > 0) parts.push({ label, points: Math.round(points) }); };
  const most = race.drag ? 30 : race.duel ? 50 : rivals.length < 5 ? 80 : 100;
  // Nothing for a race that ended in the valley or under a train, whoever else did no better.
  if (!race.out) add(first ? 'Win' : 'Finish', 10 + (most - 10) * share ** 1.3);
  if (race.clean) add('Clean', race.drag ? 5 : 20);
  add('Near misses', Math.min(60, race.near * 3 + Math.max(0, race.chain - 1) * 2));
  add('Drift', Math.min(40, race.drift / 50));
  // Getting ahead of somebody who got the better of you last time.
  add('Scores settled', Math.min(45, beaten.filter(r => bondWith(standing, r.name).run < 0).length * 15));
  if (asked && race.duel && beaten.some(r => r.name === asked)) add('Rematch', 25);
  if (race.level === 'hard' && !race.drag && beaten.some(r => r.name === BOSS && !r.out)) add(`Beat ${BOSS}`, 40);
  const sum = parts.reduce((n, p) => n + p.points, 0), gained = Math.round(sum * WORTH[race.level]);
  if (gained !== sum) parts.push({ label: gained > sum ? 'Hard rivals' : 'Easy rivals', points: gained - sum });

  // The word afterwards goes to whoever it was closest with, or whoever has something to get off their chest.
  const close = hair(race.seconds);
  let speaker: Outcome['rivals'][number] | undefined, loudest = -99;
  for (const r of rivals) {
    const was = bondWith(standing, r.name), up = r.gap > 0, run = up ? Math.max(0, was.run) + 1 : Math.min(0, was.run) - 1, gap = Math.abs(r.gap);
    standing.rivals[r.name] = { ...was, won: was.won + +up, lost: was.lost + +!up, run, hit: r.hit };
    // Somebody at the bottom of a ravine has other things on their mind.
    const weight = (r.out ? -20 : 0) + (r.name === asked ? 6 : 0) + (gap < close ? 8 : 0) + (run === 3 ? 5 : 0) + 4 / (1 + gap) + 2 * luck();
    if (weight > loudest) { loudest = weight; speaker = r; }
  }
  standing.races++;
  if (first) standing.wins++;
  standing.reputation += gained;

  // Whoever asked has had their race once it has been just the two of you.
  const { wants } = standing;
  if (wants) {
    if (race.duel && rivals.some(r => r.name === wants.name)) standing.wants = undefined;
    else if (--wants.left <= 0) standing.wants = undefined;
  }
  let words: Words | undefined, rematch: string | undefined;
  if (speaker) {
    const { name, gap } = speaker, bond = standing.rivals[name];
    // One request at a time.
    const again = Math.abs(gap) < close && (!standing.wants || standing.wants.name === name);
    if (again) { rematch = name; standing.wants = { name, left: PATIENCE }; }
    words = say(name, v => again ? v.close : bond.run > 0 && bond.run % 3 === 0 ? v.respect : turn(gap > 0 ? v.beaten : v.ahead, bond));
    if (words) bond.met = true;
  }
  const from = rankOf(before), to = rankOf(standing.reputation);
  return { gained, parts, before, after: standing.reputation, promoted: to.at > from.at ? to.title : undefined, words, rematch };
}

const STORE = 'midnight-apex.standing';
const count = (n: unknown) => typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;

/** Whatever was kept, as far as it still makes sense. */
export function readStanding(text: string | null): Standing {
  const standing = fresh();
  let kept: Partial<Standing> | null = null;
  try { kept = JSON.parse(text ?? 'null'); } catch { /* not ours, or cut short */ }
  if (!kept || typeof kept !== 'object') return standing;
  standing.reputation = count(kept.reputation);
  standing.races = count(kept.races);
  standing.wins = Math.min(standing.races, count(kept.wins));
  for (const name of Object.keys(VOICES)) {
    const bond = kept.rivals?.[name];
    if (!bond || typeof bond !== 'object') continue;
    standing.rivals[name] = { won: count(bond.won), lost: count(bond.lost), run: Number.isFinite(bond.run) ? Math.round(bond.run) : 0, hit: bond.hit === true, met: bond.met === true };
  }
  if (kept.wants && VOICES[kept.wants.name] && count(kept.wants.left)) standing.wants = { name: kept.wants.name, left: Math.min(PATIENCE, count(kept.wants.left)) };
  return standing;
}

export function recallStanding(): Standing {
  try { return readStanding(localStorage.getItem(STORE)); } catch { return fresh(); }
}
export function keepStanding(standing: Standing): void {
  try { localStorage.setItem(STORE, JSON.stringify(standing)); } catch { /* a private window forgets it again */ }
}
