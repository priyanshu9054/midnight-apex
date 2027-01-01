/**
 * Headless check of the car model against the design targets.
 * Run with: npm run sim
 */
import { CarPhysics, type DriverInput } from '../src/car/CarPhysics';
import { SPECS, type CarSpec } from '../src/car/specs';
import { CARS } from '../src/car/garage';
import { live } from '../src/config/tuning';

const DT = 1 / live.sim.hz;
const input = (over: Partial<DriverInput>): DriverInput => ({ steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false, ...over });
const fresh = (spec: CarSpec) => { const car = new CarPhysics(spec); car.setSpawn(0, 0, 0); return car; };
const deg = (r: number) => r * 180 / Math.PI;
const wild = input({});
const failures: string[] = [];
const expect = (ok: boolean, what: string) => { if (!ok) failures.push(what); };

function straight(spec: CarSpec, nitro: boolean) {
  const car = fresh(spec), marks = new Map<number, number>();
  let top = 0, spin = 0, t = 0;
  for (let i = 0; i < live.sim.hz * 60; i++) {
    if (nitro) car.nitroCharge = 1;
    car.step(DT, input({ throttle: 1, nitro }), null);
    t += DT;
    top = Math.max(top, car.speedKmh);
    if (t < 2) spin = Math.max(spin, ...car.slip);
    for (const v of [100, 200, 300]) if (!marks.has(v) && car.speedKmh >= v) marks.set(v, t);
  }
  return { marks, top, spin, gear: car.gear };
}

function braking(spec: CarSpec) {
  const car = fresh(spec);
  while (car.speedKmh < 100) car.step(DT, input({ throttle: 1 }), null);
  const from = car.z;
  let t = 0, dive = 0;
  while (car.speedKmh > 1 && t < 20) { car.step(DT, input({ brake: 1 }), null); t += DT; dive = Math.max(dive, car.travel[0]); }
  return { t, distance: car.z - from, dive };
}

/** Hold speed and wind the lock on until the car stops turning tighter. */
function skidpad(spec: CarSpec, kmh: number) {
  let best = 0, slip = 0, lean = 0;
  for (const steer of [.25, .4, .55, .7, .85, 1]) {
    const car = fresh(spec);
    while (car.speedKmh < kmh) car.step(DT, input({ throttle: 1 }), null);
    let sum = 0, n = 0;
    for (let i = 0; i < live.sim.hz * 4; i++) {
      const { vx, vz } = car;
      car.step(DT, input({ steer, throttle: Math.max(0, Math.min(1, (kmh - car.speedKmh) * .12 + .25)) }), null);
      if (i > live.sim.hz * 2) { // Curvature of the path, not the spin of the body.
        sum += Math.abs(vx * car.vz - vz * car.vx) / Math.max(car.speed, 1) / DT / 9.81; n++; }
    }
    if (sum / n > best) { best = sum / n; slip = deg(car.slipAngle); lean = car.travel[1] - car.travel[0]; }
  }
  return { g: best, slip, lean };
}

/** A key held down in a bend: how soon the car turns, how far it hangs out, and how soon it is straight after letting go. */
function bend(spec: CarSpec, kmh: number, pedal: 'hold' | 'gas' | 'brake') {
  const car = fresh(spec), path: number[] = [];
  while (car.speedKmh < kmh) car.step(DT, input({ throttle: 1 }), null);
  const steady = () => Math.max(0, Math.min(1, (kmh - car.speedKmh) * .12 + .3));
  let slip = 0, settled = 0;
  for (let i = 0; i < live.sim.hz * 1.5; i++) {
    const { vx, vz } = car;
    car.step(DT, input({ steer: 1, throttle: pedal === 'gas' ? 1 : pedal === 'hold' ? steady() : 0, brake: pedal === 'brake' ? 1 : 0 }), null);
    path.push((vz * car.vx - vx * car.vz) / Math.max(car.speed, 1));
    if (car.speed > 8) slip = Math.max(slip, Math.abs(deg(car.slipAngle)));
  }
  const full = path.slice(-60).reduce((a, b) => a + b, 0) / 60, turnIn = path.findIndex(v => v > full * .9) * DT;
  for (let i = 1; i <= live.sim.hz * 1.5; i++) {
    car.step(DT, input({ throttle: steady() }), null);
    if (Math.abs(car.yawRate) > .04 || Math.abs(deg(car.slipAngle)) > 1) settled = i * DT;
  }
  return { turnIn, slip, settled };
}

/** What a keyboard does with a drift: whole keys, and for `balance` eyes that are a fifth of a second late. */
function keys(spec: CarSpec, habit: 'balance' | 'turn held' | 'let go') {
  const car = fresh(spec), seen: number[] = [];
  while (car.speedKmh < 90) car.step(DT, input({ throttle: 1 }), null);
  let good = 0, key = 0, t = 0;
  for (let i = 0; i < live.sim.hz * 6; i++, t += DT) {
    seen.push(deg(car.driftAngle));
    const now = seen[Math.max(0, i - 24)], rate = (now - seen[Math.max(0, i - 36)]) / .1;
    if (i % 6 === 0) key = now + rate * .15 > 37 ? -1 : now + rate * .15 < 27 ? 1 : 0;
    const start = t < .35;
    car.step(DT, input({ steer: start || habit === 'turn held' ? 1 : habit === 'balance' ? key : 0, throttle: start || habit !== 'let go' ? 1 : 0, handbrake: start }), null);
    if (car.driftAngle > live.drift.sweetFrom && car.driftAngle < live.drift.sweetTo) good += DT;
    if (car.driftEnds || (t > 1 && !car.driftDir)) break;
  }
  return { lasted: t, good, lost: car.driftEnds > 0 && car.driftEnd === 'lost' };
}

/** Flick with the handbrake, then hold the slide on throttle and countersteer like a player would. */
function drift(spec: CarSpec) {
  const car = fresh(spec);
  while (car.speedKmh < 95) car.step(DT, input({ throttle: 1 }), null);
  let held = 0, peak = 0, spun = false;
  for (let i = 0; i < live.sim.hz * 4; i++) {
    const t = i * DT, angle = car.slipAngle;
    const wheel = t < .45 ? 1 : Math.max(-1, Math.min(1, (angle + .56) * 4));
    car.step(DT, input({ steer: wheel, throttle: t < .3 ? 0 : .9, handbrake: t < .42 }), null);
    if (Math.abs(angle) > live.drift.minAngle) held += DT;
    peak = Math.max(peak, Math.abs(deg(angle)));
    if (car.vLong < 0) spun = true;
  }
  // Let go: the car must straighten itself out.
  for (let i = 0; i < live.sim.hz * 2.2; i++) car.step(DT, input({ throttle: .4 }), null);
  return { held, peak, spun, exit: car.speedKmh, settled: Math.abs(deg(car.slipAngle)) };
}

/** Full throttle with half a turn of lock in second gear, all help off: how far round does each layout get in a second? */
function power(spec: CarSpec) {
  const car = fresh(spec);
  car.assist = 0;
  while (car.speedKmh < 55) car.step(DT, input({ throttle: 1 }), null);
  let balance = 0;
  for (let i = 0; i < live.sim.hz * .95; i++) {
    car.step(DT, input({ steer: .5, throttle: 1 }), null);
    balance = Math.max(balance, Math.abs(deg(car.slipAngle)));
  }
  return balance;
}

console.log('car      drive  0-100  0-200   top  nitro | 100-0      | corner g 80/160 | drift: held peak exit settle | power slide');
for (const spec of Object.values(SPECS)) {
  const run = straight(spec, false), fast = straight(spec, true), stop = braking(spec), low = skidpad(spec, 80), high = skidpad(spec, 160), slide = drift(spec), push = power(spec);
  const f = (v: number | undefined, d = 2, w = 5) => (v === undefined ? 'never' : v.toFixed(d)).padStart(w);
  console.log(`${spec.id.padEnd(8)} ${spec.drive}   ${f(run.marks.get(100))}  ${f(run.marks.get(200))}  ${f(run.top, 0, 4)}  ${f(fast.top, 0, 4)}  | ${f(stop.t)}s ${f(stop.distance, 1)}m | ${f(low.g)} ${f(high.g)}      | ${f(slide.held)}s ${f(slide.peak, 0, 3)}° ${f(slide.exit, 0, 3)}km/h ${f(slide.settled, 1, 4)}° ${slide.spun ? 'SPUN' : ''} | ${f(push, 1)}°`);
  expect(!!run.marks.get(100) && run.marks.get(100)! < 5.6, `${spec.id}: 0-100 is too slow`);
  expect(run.top > 225 && run.top < 285, `${spec.id}: top speed ${run.top.toFixed(0)} is out of range`);
  expect(fast.top > run.top + 20, `${spec.id}: nitro adds too little speed`);
  expect(stop.distance < 40, `${spec.id}: braking distance ${stop.distance.toFixed(1)} m`);
  expect(low.g > .95 && low.g < 1.6, `${spec.id}: cornering ${low.g.toFixed(2)} g`);
  expect(slide.settled < 6, `${spec.id}: still sliding ${slide.settled.toFixed(0)}° after release`);
  expect(!slide.spun, `${spec.id}: spun out of an assisted drift`);
  for (const kmh of [80, 150]) {
    const turn = bend(spec, kmh, 'hold');
    expect(turn.turnIn < .32, `${spec.id}: takes ${turn.turnIn.toFixed(2)} s to turn in at ${kmh}`);
    expect(turn.settled < .8, `${spec.id}: takes ${turn.settled.toFixed(2)} s to straighten up at ${kmh}`);
    for (const pedal of ['hold', 'gas', 'brake'] as const) {
      const { slip } = bend(spec, kmh, pedal);
      expect(slip < 12, `${spec.id}: hangs out ${slip.toFixed(0)}° in a plain bend at ${kmh} (${pedal})`);
    }
  }
  const balanced = keys(spec, 'balance'), greedy = keys(spec, 'turn held'), quit = keys(spec, 'let go');
  console.log(`         drift on the keys: balanced ${balanced.lasted.toFixed(1)}s (${balanced.good.toFixed(1)}s at the best angle), turn held ${greedy.lasted.toFixed(1)}s ${greedy.lost ? 'then spins' : ''}, let go ${quit.lasted.toFixed(1)}s`);
  expect(balanced.lasted > 5.9 && balanced.good > 3.5, `${spec.id}: a drift cannot be balanced on the keyboard`);
  expect(greedy.lost && greedy.lasted > 1.2, `${spec.id}: holding the turn should spin the car, but not at once`);
  expect(!quit.lost && quit.lasted < 1.6, `${spec.id}: letting go should end the drift`);
  // The garage screen quotes these figures, so they have to stay true.
  const card = CARS.find(c => c.id === spec.id);
  if (card) for (const [what, shown, real, slack] of [['0-100', card.zero, run.marks.get(100) ?? 99, .06], ['top speed', card.top, run.top, 1], ['grip', card.grip, high.g, .006], ['slide', card.slide, push, .6]] as const)
    expect(Math.abs(shown - real) <= slack, `${spec.id}: the garage shows ${what} ${shown}, the car does ${real.toFixed(2)}`);
  if (spec.drive !== 'FWD') expect(slide.held > 1, `${spec.id}: could only hold a drift for ${slide.held.toFixed(1)} s`);
}

const hero = straight(SPECS.r34, false).marks.get(100)!, dive = braking(SPECS.r34).dive;
console.log(`\nR34 0-100 ${hero.toFixed(2)} s (target 3.50), brake dive ${(dive * 1000).toFixed(0)} mm`);
expect(Math.abs(hero - 3.5) < .35, `R34 0-100 ${hero.toFixed(2)} s misses the 3.50 s target`);
expect(power(SPECS.supra) > power(SPECS.r34) && power(SPECS.r34) > power(SPECS.lancer) - .5, 'drive layouts do not differ as they should');
// Nothing may blow up under wild input.
for (const spec of Object.values(SPECS)) {
  const car = fresh(spec);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < live.sim.hz * 60; i++) {
    if (i % 20 === 0) Object.assign(wild, input({ steer: rnd() * 2 - 1, throttle: rnd(), brake: rnd() < .2 ? 1 : 0, handbrake: rnd() < .15, nitro: rnd() < .3 }));
    car.step(DT, wild, null);
    if (![car.x, car.z, car.yaw, car.vLong, car.vLat, car.rpm, ...car.load].every(Number.isFinite) || Math.abs(car.vLat) > 44) { expect(false, `${spec.id}: unstable at step ${i}`); break; }
  }
}
// After bouncing off something the throttle has to pull the car forward again, not let it roll on backwards.
for (const spec of Object.values(SPECS)) {
  const car = new CarPhysics(spec);
  car.setSpawn(0, 0, 0);
  car.vz = car.vLong = -5.5;
  let t = 0;
  while (car.vLong < 5 && t < 4) { car.step(1 / 120, { steer: 0, throttle: 1, brake: 0, handbrake: false, nitro: false }, null); t += 1 / 120; }
  expect(t < 2, `${spec.id}: still not under way ${t.toFixed(1)} s after rolling back at 20 km/h`);
}

console.log(failures.length ? '\nFAILED\n  ' + failures.join('\n  ') : '\nall checks passed');
if (failures.length) throw new Error('physics targets missed');
