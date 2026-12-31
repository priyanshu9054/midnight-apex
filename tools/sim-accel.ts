/**
 * Headless check of the longitudinal model against the design targets.
 * Run with: npm run sim
 */
import { CarPhysics, type DriverInput } from '../src/car/CarPhysics';
import { live, MS_TO_KMH } from '../src/config/tuning';

const DT = 1 / live.sim.hz;

function runStraightLine(nitro: boolean) {
  const car = new CarPhysics();
  car.setSpawn(0, 0, 0);
  const input: DriverInput = { steer: 0, throttle: 1, brake: 0, handbrake: false, nitro };
  if (nitro) car.nitroCharge = 1e9;

  const marks = new Map<number, number>();
  const targets = [60, 100, 160, 200, 260, 300];
  let t = 0;
  let topSpeed = 0;

  for (let i = 0; i < live.sim.hz * 90; i++) {
    car.step(DT, input, null);
    t += DT;
    if (nitro) car.nitroCharge = 1e9;
    const kmh = car.speedKmh;
    topSpeed = Math.max(topSpeed, kmh);
    for (const target of targets) {
      if (!marks.has(target) && kmh >= target) marks.set(target, t);
    }
  }
  return { marks, topSpeed, distance: car.z };
}

function runBraking() {
  const car = new CarPhysics();
  car.setSpawn(0, 0, 0);
  const go: DriverInput = { steer: 0, throttle: 1, brake: 0, handbrake: false, nitro: false };
  while (car.speedKmh < 100) car.step(DT, go, null);
  const startZ = car.z;
  const stop: DriverInput = { steer: 0, throttle: 0, brake: 1, handbrake: false, nitro: false };
  let t = 0;
  while (car.speedKmh > 1 && t < 20) {
    car.step(DT, stop, null);
    t += DT;
  }
  return { time: t, distance: car.z - startZ };
}

function runSkidpad(steerInput: number) {
  const car = new CarPhysics();
  car.setSpawn(0, 0, 0);
  const warm: DriverInput = { steer: 0, throttle: 1, brake: 0, handbrake: false, nitro: false };
  while (car.speedKmh < 80) car.step(DT, warm, null);
  const turn: DriverInput = { steer: steerInput, throttle: 0.30, brake: 0, handbrake: false, nitro: false };
  for (let i = 0; i < live.sim.hz * 6; i++) car.step(DT, turn, null);
  const radius = Math.abs(car.yawRate) > 1e-3 ? car.speed / Math.abs(car.yawRate) : Infinity;
  // Steady-state lateral acceleration is v * yawRate, not d(vLat)/dt, which is ~0 once settled.
  const lateralG = (car.speed * Math.abs(car.yawRate)) / 9.81;
  return { radius, lateralG, slipDeg: (car.slipAngle * 180) / Math.PI, kmh: car.speedKmh };
}

const base = runStraightLine(false);
const boost = runStraightLine(true);
const brake = runBraking();
const pad = runSkidpad(0.5);

const fmt = (v: number | undefined, unit = 's') => (v === undefined ? '  never' : `${v.toFixed(2)}${unit}`);

console.log('=== MIDNIGHT APEX — longitudinal model ===');
console.log(`physics rate        ${live.sim.hz} Hz`);
console.log('');
console.log('standing start, no nitro');
console.log(`  0-60  km/h        ${fmt(base.marks.get(60))}`);
console.log(`  0-100 km/h        ${fmt(base.marks.get(100))}   (target 3.50s)`);
console.log(`  0-160 km/h        ${fmt(base.marks.get(160))}`);
console.log(`  0-200 km/h        ${fmt(base.marks.get(200))}`);
console.log(`  0-260 km/h        ${fmt(base.marks.get(260))}`);
console.log(`  top speed @90s    ${base.topSpeed.toFixed(1)} km/h   (target 260)`);
console.log('');
console.log('standing start, nitro held');
console.log(`  0-100 km/h        ${fmt(boost.marks.get(100))}`);
console.log(`  0-300 km/h        ${fmt(boost.marks.get(300))}`);
console.log(`  top speed @90s    ${boost.topSpeed.toFixed(1)} km/h   (target 310)`);
console.log('');
console.log('braking');
console.log(`  100-0 km/h        ${brake.time.toFixed(2)}s over ${brake.distance.toFixed(1)} m`);
console.log('');
console.log('steady-state cornering, full lock');
console.log(`  radius            ${pad.radius.toFixed(1)} m @ ${pad.kmh.toFixed(0)} km/h`);
console.log(`  lateral           ${pad.lateralG.toFixed(2)} g`);
console.log(`  body slip         ${pad.slipDeg.toFixed(1)} deg`);
console.log('');
console.log(`reference top speed config: ${(live.engine.maxSpeed * MS_TO_KMH).toFixed(0)} / ${(live.engine.nitroMaxSpeed * MS_TO_KMH).toFixed(0)} km/h`);
