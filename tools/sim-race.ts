/**
 * Headless race: eight cars, three laps, no graphics. Run with: npm run sim:race, with -- island for the island stage or -- arena for Harbor Eight,
 * and with the name of a car, such as -- supra, to see the field when the player brings that one. A number draws a different set of rivals.
 * The word easy, medium or hard sets how good the rivals are; without one they are at their best. `learner`, `regular` or `expert` puts somebody like that
 * at the wheel of the player's car instead of a rival's equal, to see where such a player would finish.
 * The word traffic runs the race through ordinary traffic on Bayside, and jam puts more of it on the road.
 * drivers=4 lines up that many. On Terminal 47 the word drag runs the quarter mile instead of the circuit.
 * The word rain makes the road as slippery as the weather does.
 * The player's car is driven by the same code as the rivals so the field can be judged as a whole.
 */
import { CarPhysics } from '../src/car/CarPhysics';
import { SPECS } from '../src/car/specs';
import { live } from '../src/config/tuning';
import { RAIN_GRIP, Race } from '../src/core/Race';
import { LEVELS, levelById } from '../src/core/level';
import { lineup } from '../src/core/roster';
import { portStage } from '../src/world/portStage';
import { passStage } from '../src/world/passStage';
import { buildCircuit } from '../src/world/circuit';
import { buildStage } from '../src/world/island/stage';
import { buildStage as buildArena } from '../src/world/arena/stage';

declare const process: { argv: string[] };
const DT = 1 / live.sim.hz;
const circuit = process.argv.includes('port') ? portStage() : process.argv.includes('pass') ? passStage() : process.argv.includes('island') ? buildStage() : process.argv.includes('arena') ? buildArena() : buildCircuit();
const mine = process.argv.slice(2).find((a): a is keyof typeof SPECS => a in SPECS) ?? 'r34';
// The same number always draws the same rivals.
let seed = Number(process.argv.slice(2).find(a => /^\d+$/.test(a)) ?? 1);
const luck = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const level = LEVELS.find(l => process.argv.includes(l.id)) ?? levelById('hard');
const drivers = Number(process.argv.slice(2).find(a => /^drivers=\d$/.test(a))?.slice(8) ?? 8);
const ROSTER = lineup(mine, '', luck, level, undefined, drivers);
// People brake early, take corners below what the tyres would allow, lift where they need not and misjudge every few bends.
const PEOPLE = { learner: { corner: .62, brake: 5.6, power: .86, error: .30, reaction: .55, reserve: .6 }, regular: { corner: .74, brake: 6.8, power: .95, error: .18, reaction: .38, reserve: .35 }, expert: { corner: .88, brake: 8.6, power: 1, error: .06, reaction: .24, reserve: .2 } };
const person = Object.entries(PEOPLE).find(([name]) => process.argv.includes(name))?.[1];
if (person) Object.assign(ROSTER[0].style, { attack: .4, slides: 0, ...person });
const race = new Race(circuit, new CarPhysics(SPECS[mine]), ROSTER, process.argv.includes('jam') ? 1.5 : level.busy);
const idle = { steer: 0, throttle: .62, brake: 0, handbrake: false, nitro: false };
const drive = (race as unknown as { drive(e: unknown, dt: number): typeof idle }).drive.bind(race);
const recovered = ROSTER.map(() => 0), hits = ROSTER.map(() => 0), knock = ROSTER.map(() => 0), top = ROSTER.map(() => 0), nitro = ROSTER.map(() => 0), slides = ROSTER.map(() => 0);
const recover = race.recover.bind(race);
race.recover = entry => { if (entry) recovered[entry.id]++; recover(entry); };
if (process.argv.includes('rain')) { if ('setWet' in circuit) circuit.setWet(1); else race.grip = RAIN_GRIP; }
if (process.argv.includes('duel')) race.restart(false, true);
if (process.argv.includes('traffic')) { race.mode = 'traffic'; race.restart(false, process.argv.includes('duel')); }
if (process.argv.includes('drag')) race.restart(true);
race.luck = luck;
if (race.venue.drops) race.restart(false, race.duel);
if (race.venue.crossing) { race.venue.crossing.train.luck = luck; race.venue.crossing.train.reset(race.drag); }
const jumps = ROSTER.map(() => 0), air = ROSTER.map(() => 0), waited = ROSTER.map(() => 0), smashed = ROSTER.map(() => 0);
const ends: string[] = [];
race.start();
let atFinish = 0;
/** Ordinary cars run into, by whom: whoever was nearest when one left its lane. */
const rammed = ROSTER.map(() => 0), adrift = new Set<number>();
let passes = 0, order = '', t = 0;
const lead = new Set<number>();
while (t < 400 && race.drivers.some(d => d.finish === null && !d.out)) {
  const player = race.drivers[0], broken = race.venue.crossing?.train.broken.slice(), before = race.drivers.map(d => d.out);
  race.step(DT, race.countdown > 0 ? idle : drive(player, DT), circuit.collision);
  if (!atFinish && race.finished) atFinish = player.car.z;
  t += DT;
  race.drivers.forEach((d, i) => {
    top[i] = Math.max(top[i], d.car.speedKmh);
    if (d.car.airTime > .3 && air[i] <= .3) jumps[i]++;
    air[i] = d.car.airTime;
    if (d.waiting && d.car.speed < 3) waited[i] += DT;
    if (d.out && !before[i]) ends.push(`${ROSTER[i].name}: ${d.out} at ${(d.progress * race.stepSize).toFixed(0)} m after ${race.elapsed.toFixed(0)} s, ${d.car.speedKmh.toFixed(0)} km/h`);
    if (d.car.lastImpact > .3 && d.car.lastImpact > knock[i] + .05) hits[i]++;
    knock[i] = d.car.lastImpact;
    if (d.car.nitroActive) nitro[i] += DT;
    if (Math.abs(d.car.slipAngle) > live.drift.minAngle && d.car.speed > 8) slides[i] += DT;
  });
  race.venue.crossing?.train.broken.forEach((b, k) => { if (b && !broken![k]) { const near = race.drivers.map(d => Math.hypot(d.car.x - 2, d.car.z - 546)); smashed[near.indexOf(Math.min(...near))]++; } });
  if (race.mode === 'traffic') for (const c of race.traffic!.cars) {
    if (!c.loose) { adrift.delete(c.id); continue; }
    if (adrift.has(c.id)) continue;
    adrift.add(c.id);
    const away = race.drivers.map(d => Math.hypot(d.car.x - c.x, d.car.z - c.z)), by = away.indexOf(Math.min(...away));
    if (away[by] < 7) rammed[by]++;
  }
  const now = race.view().racers.map(r => r.name).join();
  if (now !== order) { passes++; order = now; }
  lead.add(race.view().racers.findIndex(r => r.player));
}
const problems: string[] = [];
console.log(`${race.pointToPoint ? 'timed distance' : 'lap length'} ${('finishDistance' in circuit ? circuit.finishDistance : circuit.length).toFixed(0)} m, simulated ${t.toFixed(0)} s, ${passes} changes of order`);
race.view().racers.forEach((r, p) => {
  const i = ROSTER.findIndex(x => x.name === r.name);
  console.log(`${p + 1} ${r.name.padEnd(10)} ${ROSTER[i].spec.padEnd(7)} ${(r.finish ?? NaN).toFixed(2)}s  laps ${r.times.map(v => v.toFixed(2)).join(' ')}  top ${top[i].toFixed(0)}  hits ${hits[i]}  reset ${recovered[i]}  nitro ${nitro[i].toFixed(1)}s  sideways ${slides[i].toFixed(1)}s`);
  if (race.venue.crossing) console.log(`    jumps ${jumps[i]}  waited ${waited[i].toFixed(1)} s  barriers ${smashed[i]}${r.out ? '  out: ' + r.out : ''}`);
  if (r.finish === null && !r.out) problems.push(`${r.name} did not finish`);
  if (recovered[i] > 0) problems.push(`${r.name} had to be reset ${recovered[i]} times`);
});
if (ends.length) console.log('out early:\n  ' + ends.join('\n  '));
const times = race.drivers.filter(d => !d.id || !d.out).map(d => d.finish ?? 999), spread = Math.max(...times) - Math.min(...times);
console.log(`spread ${spread.toFixed(1)} s`);
const won = Math.min(...times.slice(1)), me = times[0];
console.log(`player place ${1 + times.slice(1).filter(v => v < me).length}, ${(me - won).toFixed(1)} s from the fastest rival over ${me.toFixed(0)} s`);
if (race.mode === 'traffic') {
  const { close } = race, each = race.drivers.map((_, i) => rammed[i]);
  console.log(`traffic: ${race.traffic!.cars.length} cars, ${close.count} near misses, best chain ${close.best}, run into by each driver: ${each.join(' ')}`);
  if (race.traffic!.cars.some(c => ![c.x, c.z, c.yaw].every(Number.isFinite))) problems.push('a car in the traffic is nowhere');
  if (each.slice(1).reduce((a, b) => a + b, 0) / (each.length - 1) > 3) problems.push('the rivals cannot find a way through');
}
if (race.pointToPoint || race.drag) {
  const result = race.view();
  if (result.racers.length !== (race.duel ? 2 : drivers) || (!result.out && result.remaining > .01)) problems.push('invalid finish');
  if (result.course === 'Drag') {
    console.log('splits', result.splits, 'trap speed', result.trapSpeed);
    if (result.splits.length !== 4 || Math.abs(atFinish - 402.336) > 1 || result.splits.some((s,i) => s <= (result.splits[i-1] ?? 0) || s >= result.elapsed)) problems.push('invalid quarter mile');
  }
}
if (spread > 22 && !person) problems.push(`field spread ${spread.toFixed(1)} s is too wide to race`);
if (passes < Math.min(6, 2 * (drivers - 1)) && !race.duel && !person) problems.push('nobody overtakes');
if (problems.length) throw new Error('race check failed\n  ' + problems.join('\n  '));
console.log('race check passed');
