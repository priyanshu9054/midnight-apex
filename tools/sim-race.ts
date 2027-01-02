/**
 * Headless race: eight cars, three laps, no graphics. Run with: npm run sim:race, with -- island for the island stage or -- arena for Harbor Eight,
 * and with the name of a car, such as -- supra, to see the field when the player brings that one. A number draws a different set of rivals.
 * The word easy, medium or hard sets how good the rivals are; without one they are at their best. `learner`, `regular` or `expert` puts somebody like that
 * at the wheel of the player's car instead of a rival's equal, to see where such a player would finish.
 * The word rain makes the road as slippery as the weather does.
 * The player's car is driven by the same code as the rivals so the field can be judged as a whole.
 */
import { CarPhysics } from '../src/car/CarPhysics';
import { SPECS } from '../src/car/specs';
import { live } from '../src/config/tuning';
import { RAIN_GRIP, Race } from '../src/core/Race';
import { LEVELS, levelById } from '../src/core/level';
import { lineup } from '../src/core/roster';
import { buildCircuit } from '../src/world/circuit';
import { buildStage } from '../src/world/island/stage';
import { buildStage as buildArena } from '../src/world/arena/stage';

declare const process: { argv: string[] };
const DT = 1 / live.sim.hz;
const circuit = process.argv.includes('island') ? buildStage() : process.argv.includes('arena') ? buildArena() : buildCircuit();
const mine = process.argv.slice(2).find((a): a is keyof typeof SPECS => a in SPECS) ?? 'r34';
// The same number always draws the same rivals.
let seed = Number(process.argv.slice(2).find(a => /^\d+$/.test(a)) ?? 1);
const luck = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const level = LEVELS.find(l => process.argv.includes(l.id)) ?? levelById('hard');
const ROSTER = lineup(mine, '', luck, level);
// People brake early, take corners below what the tyres would allow, lift where they need not and misjudge every few bends.
const PEOPLE = { learner: { corner: .62, brake: 5.6, power: .86, error: .30, reaction: .55, reserve: .6 }, regular: { corner: .74, brake: 6.8, power: .95, error: .18, reaction: .38, reserve: .35 }, expert: { corner: .88, brake: 8.6, power: 1, error: .06, reaction: .24, reserve: .2 } };
const person = Object.entries(PEOPLE).find(([name]) => process.argv.includes(name))?.[1];
if (person) Object.assign(ROSTER[0].style, { attack: .4, slides: 0, ...person });
const race = new Race(circuit, new CarPhysics(SPECS[mine]), ROSTER);
const idle = { steer: 0, throttle: .62, brake: 0, handbrake: false, nitro: false };
const drive = (race as unknown as { drive(e: unknown, dt: number): typeof idle }).drive.bind(race);
const recovered = ROSTER.map(() => 0), hits = ROSTER.map(() => 0), knock = ROSTER.map(() => 0), top = ROSTER.map(() => 0), nitro = ROSTER.map(() => 0), slides = ROSTER.map(() => 0);
const recover = race.recover.bind(race);
race.recover = entry => { if (entry) recovered[entry.id]++; recover(entry); };
if (process.argv.includes('rain')) { if ('setWet' in circuit) circuit.setWet(1); else race.grip = RAIN_GRIP; }
race.start();
let passes = 0, order = '', t = 0;
const lead = new Set<number>();
while (t < 400 && race.drivers.some(d => d.finish === null)) {
  const player = race.drivers[0];
  race.step(DT, race.countdown > 0 ? idle : drive(player, DT), circuit.collision);
  t += DT;
  race.drivers.forEach((d, i) => {
    top[i] = Math.max(top[i], d.car.speedKmh);
    if (d.car.lastImpact > .3 && d.car.lastImpact > knock[i] + .05) hits[i]++;
    knock[i] = d.car.lastImpact;
    if (d.car.nitroActive) nitro[i] += DT;
    if (Math.abs(d.car.slipAngle) > live.drift.minAngle && d.car.speed > 8) slides[i] += DT;
  });
  const now = race.view().racers.map(r => r.name).join();
  if (now !== order) { passes++; order = now; }
  lead.add(race.view().racers.findIndex(r => r.player));
}
const problems: string[] = [];
console.log(`lap length ${circuit.length.toFixed(0)} m, simulated ${t.toFixed(0)} s, ${passes} changes of order`);
race.view().racers.forEach((r, p) => {
  const i = ROSTER.findIndex(x => x.name === r.name);
  console.log(`${p + 1} ${r.name.padEnd(10)} ${ROSTER[i].spec.padEnd(7)} ${(r.finish ?? NaN).toFixed(2)}s  laps ${r.times.map(v => v.toFixed(2)).join(' ')}  top ${top[i].toFixed(0)}  hits ${hits[i]}  reset ${recovered[i]}  nitro ${nitro[i].toFixed(1)}s  sideways ${slides[i].toFixed(1)}s`);
  if (r.finish === null) problems.push(`${r.name} did not finish`);
  if (recovered[i] > 0) problems.push(`${r.name} had to be reset ${recovered[i]} times`);
});
const times = race.drivers.map(d => d.finish ?? 999), spread = Math.max(...times) - Math.min(...times);
console.log(`spread ${spread.toFixed(1)} s`);
const won = Math.min(...times.slice(1)), me = times[0];
console.log(`player place ${1 + times.slice(1).filter(v => v < me).length}, ${(me - won).toFixed(1)} s from the fastest rival over ${me.toFixed(0)} s`);
if (spread > 22 && !person) problems.push(`field spread ${spread.toFixed(1)} s is too wide to race`);
if (passes < 6 && !person) problems.push('nobody overtakes');
if (problems.length) throw new Error('race check failed\n  ' + problems.join('\n  '));
console.log('race check passed');
