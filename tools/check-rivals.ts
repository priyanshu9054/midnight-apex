/** Checks what the rivals say and what is remembered about them, without a browser. Run with `npm run check:rivals`. */
import { ROSTER, lineup } from '../src/core/roster';
import { VOICES, clipOf, spoken } from '../src/core/talk';
import { RANKS, fresh, hair, opening, rankOf, readStanding, settle, type Outcome, type Standing } from '../src/core/standing';

declare const process: { exit(code: number): never; getBuiltinModule(name: 'node:fs'): { existsSync(path: string): boolean; readdirSync(path: string, options: { recursive: true }): string[] } };

let failed = 0;
const need = (ok: boolean, what: string) => { if (!ok) { failed++; console.log('  FAILED ' + what); } };
const dice = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

// Everybody has something to say, short enough to read in three seconds, and never the same thing twice.
const rivals = ROSTER.slice(1).map(r => r.name), said = new Set<string>();
need(Object.keys(VOICES).sort().join() === [...rivals].sort().join(), 'the voices belong to exactly the rivals who race');
let longest = '';
for (const [name, voice] of Object.entries(VOICES)) for (const line of Object.values(voice).flat()) {
  need(line.length <= 68, `${name} talks too long: ${line}`);
  need(!said.has(line), `two people say: ${line}`);
  need(!line.includes("'"), `straight quote: ${line}`);
  said.add(line);
  if (line.length > longest.length) longest = line;
}
// What is said after a race is heard, so there is a recording of every such line and none of anything else.
const { existsSync, readdirSync } = process.getBuiltinModule('node:fs');
const clips = Object.entries(VOICES).flatMap(([name, voice]) => spoken(voice).map(line => clipOf(name, line)));
for (const clip of clips) need(existsSync(`public/${clip}`), `no recording: ${clip}`);
const kept = readdirSync('public/voices', { recursive: true }).filter(f => f.endsWith('.m4a'));
need(kept.length === clips.length, `${kept.length} recordings for ${clips.length} lines`);
console.log(`${said.size} lines from ${rivals.length} rivals, the longest ${longest.length} characters, ${clips.length} of them out loud`);

const race = (names: string[], gaps: number[], more: Partial<Outcome> = {}): Outcome => ({ level: 'medium', duel: names.length === 1, drag: false, seconds: 120, clean: true, near: 0, chain: 0, drift: 0,
  rivals: names.map((name, i) => ({ name, gap: gaps[i], hit: false })), ...more });
const luck = () => .5;
const sorted = (s: Standing) => JSON.stringify({ ...s, rivals: Object.entries(s.rivals).sort(([a], [b]) => a < b ? -1 : 1) }), same = (a: Standing, b: Standing) => sorted(a) === sorted(b);

// One rival from the first meeting on: the words follow the record.
let s = fresh();
const before = () => opening(s, ['Kai'], luck)!.line, { Kai } = VOICES;
need(before() === Kai.hello, 'strangers introduce themselves');
let report = settle(s, race(['Kai'], [4]), luck);
need(s.rivals.Kai.won === 1 && s.rivals.Kai.run === 1 && s.wins === 1, 'a win is written down');
need(Kai.beaten.includes(report.words!.line) && !report.rematch, 'a beaten rival says so');
need(Kai.sore.includes(before()), 'a beaten rival comes back sore');
report = settle(s, race(['Kai'], [-4]), luck);
need(s.rivals.Kai.lost === 1 && s.rivals.Kai.run === -1 && Kai.ahead.includes(report.words!.line) && Kai.smug.includes(before()), 'so does one who won, in another mood');
report = settle(s, race(['Kai'], [3]), luck);
need(report.parts.some(p => p.label === 'Scores settled'), 'beating whoever beat you last is worth more');
settle(s, race(['Kai'], [3]), luck);
need(settle(s, race(['Kai'], [3]), luck).words!.line === Kai.respect, 'three in a row earn respect');
settle(s, race(['Kai'], [3], { rivals: [{ name: 'Kai', gap: 3, hit: true }] }), luck);
need(before() === Kai.knocked, 'being run into is not forgotten');

// A rematch: asked for, remembered, run, and over.
for (const gap of [.05, -.05]) {
  s = fresh();
  report = settle(s, race(['Jun', 'Kai', 'Tess'], [-9, gap, 8]), luck);
  need(report.rematch === 'Kai' && report.words!.line === Kai.close && s.wants?.name === 'Kai', 'nothing in it, so they want another');
  need(opening(s, ['Jun', 'Kai', 'Tess'], luck)!.line === Kai.again, 'whoever asked speaks first');
  for (let seed = 1; seed < 40; seed++) { const field = lineup('r34', '', dice(seed), undefined, 'Kai'); need(field.length === 8 && field[1].name === 'Kai' && new Set(field.map(r => r.name)).size === 8, 'whoever asked turns up, once'); }
  s = readStanding(JSON.stringify(s));
  need(s.wants?.name === 'Kai', 'the request survives a visit');
  report = settle(s, race(['Kai'], [5]), luck);
  need(!s.wants && report.parts.some(p => p.label === 'Rematch'), 'the rematch is paid once and then over');
}
s = fresh();
settle(s, race(['Kai'], [.05]), luck);
for (let i = 0; i < 3; i++) settle(s, race(['Jun'], [9]), luck);
need(!s.wants, 'a request nobody answers is let go');

// What a race is worth: more for a better place, and for better rivals, and never less than nothing.
const earn = (o: Outcome) => settle(fresh(), o, luck).gained, field = rivals.slice(0, 7);
const grid = Array.from({ length: 8 }, (_, place) => earn(race(field, field.map((_, i) => i < place ? -5 - i : 5 + i))));
need(grid.every((n, i) => n > 0 && (!i || n < grid[i - 1])), 'a better place is worth more: ' + grid);
const levels = (['easy', 'medium', 'hard'] as const).map(level => earn(race(field, field.map(() => 5), { level })));
need(levels[0] < levels[1] && levels[1] < levels[2], 'better rivals are worth more');
const quick = earn(race(['Kai'], [5], { drag: true, seconds: 12 }));
console.log(`first to last on medium: ${grid.join(', ')}; a win on easy, medium, hard: ${levels.join(', ')}; a quarter mile: ${quick}`);
need(RANKS.every((r, i) => !i || r.from > RANKS[i - 1].from) && rankOf(0).title === 'Unknown' && rankOf(1e9).share === 1, 'ranks climb');
need([12, 40, 120, 300].every((t, i, all) => !i || hair(t) >= hair(all[i - 1])), 'longer races allow more');

// A hundred seasons of ordinary results: the books balance and the parts add up.
for (let seed = 1; seed <= 100; seed++) {
  const roll = dice(seed), all: Standing = fresh();
  for (let n = 0; n < 60; n++) {
    const names = lineup('supra', '', roll, undefined, all.wants?.name).slice(1).map(r => r.name).slice(0, [7, 7, 3, 1][Math.floor(roll() * 4)]);
    const words = opening(all, names, roll);
    need(!!words && names.includes(words.name), 'somebody on the grid speaks');
    const r = settle(all, race(names, names.map(() => (roll() - .5) * 12), { level: (['easy', 'medium', 'hard'] as const)[Math.floor(roll() * 3)], clean: roll() < .5, near: Math.floor(roll() * 20), chain: 3, drift: roll() * 4000 }), roll);
    need(r.parts.reduce((sum, p) => sum + p.points, 0) === r.gained && r.after - r.before === r.gained && r.gained > 0, 'the parts add up');
    need(!!r.words && names.includes(r.words.name), 'somebody who raced speaks afterwards');
  }
  need(all.races === 60 && same(readStanding(JSON.stringify(all)), all), 'what is kept comes back the same');
}
// Whatever is in the browser's store, the game starts.
for (const junk of [null, '', '{', '[]', '7', '"x"', '{"rivals":4}', '{"rivals":{"Kai":null,"Zed":{"won":1}},"reputation":-5,"wants":{"name":"Zed","left":2}}', '{"reputation":1e999,"races":"2","wants":{"name":"Kai"}}']) {
  const kept = readStanding(junk);
  need(kept.reputation === 0 && !kept.wants && !kept.rivals.Zed && !!opening(kept, ['Kai'], luck), 'nonsense is ignored: ' + junk);
}
console.log(failed ? `${failed} checks failed` : 'All checks passed');
process.exit(failed ? 1 : 0);
