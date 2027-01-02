import { live, MS_TO_KMH } from '../config/tuning';
import { angleDelta, clamp, clamp01, lerp, moveTowards, sign, smoothstep } from '../util/math';
import { SPECS, torqueAt, type CarSpec, type Drivetrain } from './specs';

export type { Drivetrain } from './specs';

export interface DriverInput {
  /** -1 = full right, +1 = full left. Raw, unsmoothed. */
  steer: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
  nitro: boolean;
}

/** Everything the renderer needs. Two of these are kept so frames can interpolate. */
export interface CarSnapshot {
  x: number;
  z: number;
  yaw: number;
  roll: number;
  pitch: number;
  heave: number;
  steerAngle: number;
  wheelSpin: number;
  speed: number;
  /** Height of the road the car is on, for maps where roads cross. */
  deck: number;
  /** In the air, or a wreck: it lies as `y`, `tip` and `lean` say instead of standing on the road. */
  free: boolean;
  y: number;
  tip: number;
  lean: number;
  /** Suspension compression at each wheel in metres: FL, FR, RL, RR. */
  travel: [number, number, number, number];
}

export interface CollisionWorld {
  /**
   * Resolve the car body against static geometry.
   * Returns the surface normal of the deepest contact, or null when clear.
   */
  resolve(
    x: number,
    z: number,
    yaw: number,
    halfLength: number,
    halfWidth: number,
    out: { nx: number; nz: number; depth: number },
    /** Height of the road the car is on, for maps where one road crosses another. */
    level?: number,
  ): boolean;
  /**
   * How much of the way from a to b is free of walls, 0 to 1. Keeps the camera on the same side of them as the car.
   */
  sight?(ax: number, az: number, bx: number, bz: number, level?: number): number;
}

/** How a race can end before the finish. */
export type Wreck = 'fall' | 'train';

const TWO_PI = Math.PI * 2;
const G = 9.81;
/** Height of a car's middle above its wheels' contact with the road. */
export const MIDDLE = .55;
/** Left is +X in car space, so the front left wheel is index 0. */
const SIDE = [1, -1, 1, -1];

/**
 * A four-wheel car. Each step works outwards from the engine:
 * torque curve and gearing give wheel torque, the sprung body gives each tyre
 * its load, load gives grip, and the grip is shared between driving, braking
 * and turning. The car then moves by the sum of what the tyres managed.
 */
export class CarPhysics {
  manual = false;
  draft = 0;
  /** Surface multiplier supplied by the race: puddles, painted lines, the verge. */
  traction = 1;
  /** Rise over run ahead of the car, extra rolling drag in m/s², and how loose the surface is, 0 to 1. */
  slope = 0;
  rolling = 0;
  loose = 0;
  /** Height of the road under the car, on maps where one road crosses another. 0 on the others. */
  deck = 0;
  /** Seconds of exhaust flame left to show. */
  backfire = 0;
  /** 0 is a raw car, 1 has full traction and stability help. */
  assist = 1;
  readonly spec: CarSpec;

  constructor(spec: CarSpec | Drivetrain = SPECS.r34) {
    this.spec = typeof spec === 'string' ? (spec === 'AWD' ? SPECS.r34 : spec === 'RWD' ? SPECS.supra : SPECS.lancer) : spec;
  }

  get drive(): Drivetrain { return this.spec.drive; }

  // --- integrated state -------------------------------------------------
  x = 0;
  z = 0;
  yaw = 0;
  vx = 0;
  vz = 0;
  yawRate = 0;

  // --- derived, read by HUD / audio / camera ----------------------------
  vLong = 0;
  vLat = 0;
  speed = 0;
  aLong = 0;
  aLat = 0;
  gear = 1;
  rpm = 0;
  nitroCharge = 0.45;
  nitroActive = false;
  nitroBlend = 0;
  slipAngle = 0;
  /** Which way a drift is going: 1 left, -1 right, 0 when the tyres are gripping. */
  driftDir = 0;
  /** How far the nose points into the turn while drifting, in radians. */
  driftAngle = 0;
  /** Points of the drift under way. */
  driftScore = 0;
  driftCombo = 0;
  driftTimer = 0;
  /** How the last drift ended, for whoever shows it. `driftEnds` counts up with each one. */
  driftEnd: 'banked' | 'lost' = 'banked';
  driftEnds = 0;
  driftWon = 0;
  rearGripMul = 1;
  /** What a rival's own strength adds: shares of the engine's pull, of the tyres' hold and of the nitro a slide earns. Always 1 for the player. */
  pull = 1;
  hold = 1;
  bottle = 1;
  frontLoad = 0.5;
  rearLoad = 0.5;
  lastImpact = 0;
  /** Metres of air under the wheels, on tracks where a car can leave the ground, how long it has been up there and its speed upwards. */
  lift = 0;
  airTime = 0;
  vy = 0;
  /** How hard the last landing was, 0 to 1, dying away. */
  thump = 0;
  /** What ended this car's race. From then on it only tumbles. */
  wrecked?: Wreck;
  /** The last real knock: where on the body it landed (left, ahead), how hard, whether it was a wall, and how many there have been. */
  readonly blow = { x: 0, z: 0, force: 0, wall: false, count: 0 };
  private sinceBlow = 1;
  onThrottle = 0;
  /** Turbo pressure, 0 to 1. */
  boost = 0;
  /** Pulses to 1 when the valve dumps pressure on a lift or a shift. */
  blowoff = 0;
  /** How far past its limit each tyre is, 0 to 1. Feeds smoke, marks and squeal. */
  readonly slip = [0, 0, 0, 0];
  /** How much rubber each tyre is leaving on the road, 0 to 1: when it slides, and when it is braked right up to its limit. */
  readonly rub = [0, 0, 0, 0];
  /** Vertical load on each tyre in newtons. */
  readonly load = [0, 0, 0, 0];
  readonly travel: [number, number, number, number] = [0, 0, 0, 0];

  // --- internals ----------------------------------------------------------
  private steerSmoothed = 0;
  private steerAngle = 0;
  private shiftCutTimer = 0;
  private gearHold = 0;
  private spawnX = 0;
  private spawnZ = 0;
  private spawnYaw = 0;
  private popTimer = 0;
  /** 1 in a drift, 0 when gripping, in between while one becomes the other. */
  private slide = 0;
  /** Seconds of spinning round still to come after a drift went too far. */
  private spinning = 0;
  private slideAge = 0;
  /** Seconds left in which another drift still adds to the same chain. */
  private driftRest = 0;
  /** Sprung body: height, pitch (nose down positive) and roll (left side up positive). */
  private heave = 0;
  private pitch = 0;
  private roll = 0;
  private heaveVel = 0;
  private pitchVel = 0;
  private rollVel = 0;
  private aLatTyres = 0;
  private readonly squash = [0, 0, 0, 0];
  private wheelSpin = 0;
  /** Height of the wheels above sea level, and how the car is tipped (nose down positive) and leans (left side up positive), while it is off the road. */
  private altitude = 0;
  private tip = 0;
  private lean = 0;
  private tipRate = 0;
  private leanRate = 0;
  /** The last landing is still being ridden out. */
  private landing = 0;
  private readonly contact = { nx: 0, nz: 0, depth: 0 };

  setSpawn(x: number, z: number, yaw: number): void {
    this.spawnX = x;
    this.spawnZ = z;
    this.spawnYaw = yaw;
    this.reset();
  }

  reset(): void {
    this.x = this.spawnX;
    this.z = this.spawnZ;
    this.yaw = this.spawnYaw;
    this.vx = this.vz = this.yawRate = this.vLong = this.vLat = this.speed = 0;
    this.aLong = this.aLat = this.aLatTyres = 0;
    this.gear = 1;
    this.rpm = this.spec.idle;
    this.backfire = this.shiftCutTimer = this.gearHold = this.lastImpact = this.draft = this.slipAngle = 0;
    this.steerSmoothed = this.steerAngle = this.onThrottle = this.wheelSpin = this.boost = this.blowoff = this.slide = this.spinning = 0;
    this.nitroActive = false;
    this.nitroCharge = 0.45;
    this.nitroBlend = 0;
    this.rearGripMul = 1;
    this.driftScore = this.driftCombo = this.driftTimer = this.driftDir = this.driftAngle = this.driftEnds = this.driftWon = 0;
    this.heave = this.pitch = this.roll = this.heaveVel = this.pitchVel = this.rollVel = 0;
    this.frontLoad = this.rearLoad = .5;
    this.lift = this.airTime = this.vy = this.thump = this.tip = this.lean = this.tipRate = this.leanRate = this.landing = 0;
    this.altitude = this.deck;
    this.wrecked = undefined;
    this.slip.fill(0);
    this.rub.fill(0);
    this.squash.fill(0);
    this.travel.fill(0);
    for (let i = 0; i < 4; i++) this.load[i] = this.staticLoad(i);
  }

  get speedKmh(): number {
    return this.speed * MS_TO_KMH;
  }

  snapshot(out: CarSnapshot): CarSnapshot {
    const b = live.body;
    out.x = this.x;
    out.z = this.z;
    out.yaw = this.yaw;
    // Real cars lean less than a chase camera needs to read, so the pose is exaggerated a little.
    out.roll = this.roll * b.rollScale;
    out.pitch = this.pitch * b.pitchScale;
    out.heave = this.heave;
    out.steerAngle = this.steerAngle;
    out.wheelSpin = this.wheelSpin;
    out.speed = this.speed;
    out.deck = this.deck;
    out.free = !!this.wrecked || this.lift > 0 || this.landing > 0;
    out.y = this.altitude;
    out.tip = this.tip;
    out.lean = this.lean;
    for (let i = 0; i < 4; i++) out.travel[i] = clamp(this.travel[i], -b.wheelTravel, b.wheelTravel);
    return out;
  }

  shift(direction: number): void {
    if (!this.manual || this.shiftCutTimer > 0) return;
    const next = clamp(this.gear + direction, 1, this.spec.gears.length);
    if (next === this.gear || (direction < 0 && this.rpmIn(next, this.vLong) > this.spec.limiter * 1.03)) return;
    this.changeGear(next);
  }

  /** Engine speed if the wheels were locked to the road in this gear. */
  private rpmIn(gear: number, v: number): number {
    return Math.abs(v) / this.spec.tyreRadius * this.spec.gears[Math.max(0, gear - 1)] * this.spec.final * 60 / TWO_PI;
  }

  private changeGear(next: number): void {
    const up = next > this.gear;
    this.gear = next;
    this.shiftCutTimer = live.engine.shiftCutTime;
    this.gearHold = .32;
    if (up && this.rpm > this.spec.shiftUp * .62) this.backfire = .13;
    if (up && this.boost > .5) this.blowoff = 1;
  }

  private staticLoad(i: number): number {
    const { mass, frontAxle: a, rearAxle: b } = this.spec;
    return mass * G * (i < 2 ? b : a) / (a + b) / 2;
  }

  /** Largest road-wheel angle the steering allows at the present speed. */
  maxSteer(): number {
    const s = live.steering;
    return lerp(s.maxAngleLowSpeed, s.maxAngleHighSpeed, Math.pow(clamp01(this.speed / s.falloffSpeed), s.falloffExponent));
  }

  /** How much the wheel is measured from where the front tyres are travelling instead of from straight ahead. */
  private get trailing(): number { return this.assist * smoothstep(5, 14, this.vLong); }

  /** Direction the front tyres are moving in, seen from the car. */
  private get flow(): number { return this.vLong > 2 ? Math.atan2(this.vLat + this.yawRate * this.spec.frontAxle, this.vLong) : 0; }

  /** The steering input that puts the front wheels at a given angle. For drivers who think in angles. */
  steerFor(angle: number): number {
    const k = this.trailing;
    return clamp((angle - k * this.flow) / lerp(this.maxSteer(), live.grip.frontPeakSlip * live.steering.usefulSlip, k), -1, 1);
  }

  /** Clutch in on the grid: the engine revs, the car does not move. */
  idle(dt: number, throttle: number): void {
    const { idle, limiter } = this.spec;
    this.backfire = Math.max(0, this.backfire - dt);
    this.blowoff = Math.max(0, this.blowoff - dt * 4);
    const cut = this.rpm > limiter * .985;
    if (cut && throttle > .8 && this.backfire <= 0 && Math.random() < dt * 9) this.backfire = .1;
    if (this.onThrottle > .5 && throttle < .2 && this.rpm > limiter * .55) { this.backfire = .2; this.blowoff = 1; }
    this.onThrottle = throttle;
    const target = throttle > .05 ? lerp(idle, limiter * 1.04, throttle) : idle;
    this.rpm += (target - this.rpm) * (1 - Math.exp(-(throttle > .05 ? 5.2 : 2.4) * dt));
    if (cut) this.rpm -= 420 * Math.random();
    this.boost = moveTowards(this.boost, throttle * clamp01((this.rpm - 2500) / 3500) * .6, dt * 1.6);
    // The body rocks against the engine's torque.
    this.updateBody(dt, 0, throttle * clamp01(this.rpm / limiter) * .55 * Math.sin(this.rpm * .02));
  }

  /** Turn the wheels as they would over so many metres, for a car that is moved by hand. */
  coast(metres: number): void { this.wheelSpin += metres / this.spec.tyreRadius; }

  step(dt: number, input: DriverInput, world: CollisionWorld | null): void {
    const spec = this.spec, eng = live.engine, st = live.steering, gr = live.grip;
    const throttle = clamp01(input.throttle), brake = clamp01(input.brake);

    // ---- frame transform: forward = (sin yaw, cos yaw), left = (cos yaw, -sin yaw)
    const cs = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    this.vLong = this.vx * sn + this.vz * cs;
    this.vLat = this.vx * cs - this.vz * sn;
    this.speed = Math.hypot(this.vx, this.vz);
    const absLong = Math.abs(this.vLong);
    this.slipAngle = this.speed > 1.2 ? Math.atan2(this.vLat, Math.max(absLong, .8)) : 0;
    const sliding = Math.abs(this.slipAngle);
    this.updateSlide(dt, input);

    // ---- steering: winds on slower than it returns
    const target = clamp(input.steer, -1, 1);
    const easing = target === 0 || (Math.abs(target) < Math.abs(this.steerSmoothed) && target * this.steerSmoothed >= 0);
    // In a slide the wheel is always quick; turning in gets gentler with speed.
    const attack = lerp(lerp(st.attackTime, st.attackTimeFast, clamp01((this.speed - 8) / 37)), st.attackTime, this.slide);
    this.steerSmoothed = moveTowards(this.steerSmoothed, target, dt / Math.max(easing ? st.releaseTime : attack, 1e-4));
    // At speed the wheel asks the front tyres for a share of their grip, measured from the way they are already going.
    // Let go and they trail behind the car like castors, so it straightens up at once. In a drift they keep pulling
    // it round the bend while the driver adds or takes away.
    const most = gr.frontPeakSlip * st.usefulSlip;
    const ask = lerp(this.steerSmoothed, this.driftDir * st.driftPull + this.steerSmoothed * (1 - st.driftPull), this.slide);
    const full = st.maxAngleLowSpeed + st.counterSteerBonus;
    this.steerAngle = lerp(this.steerSmoothed * this.maxSteer(), clamp(this.flow + ask * most, -full, full), this.trailing);

    // ---- nitro
    const wantNitro = input.nitro && this.nitroCharge > (this.nitroActive ? 0 : live.nitro.minToEngage);
    if (wantNitro && !this.nitroActive) this.backfire = .2;
    // The bottle shuts, and what is left of the gas goes off in the pipes.
    const shut = !wantNitro && this.nitroActive && this.nitroBlend > .5;
    this.nitroActive = wantNitro;
    this.nitroBlend = moveTowards(this.nitroBlend, wantNitro ? 1 : 0, dt / Math.max(wantNitro ? live.nitro.spoolUp : live.nitro.spoolDown, 1e-4));
    if (wantNitro) this.nitroCharge = Math.max(0, this.nitroCharge - live.nitro.drainPerSecond * dt);

    // ---- engine
    const reversing = this.vLong < .4 && brake > 0 && throttle <= .01;
    this.updateGearbox(dt, throttle, reversing);
    const lifted = this.onThrottle > .55 && throttle < .2;
    if (lifted && this.boost > .45) this.blowoff = 1;
    this.blowoff = Math.max(0, this.blowoff - dt * 3.4);
    this.backfire = Math.max(0, this.backfire - dt);
    // Unburnt fuel pops in the pipes on a closed throttle at high revs.
    this.popTimer = lifted ? .75 : shut ? .6 : Math.max(0, this.popTimer - dt);
    if (shut) this.backfire = .16;
    if (this.popTimer > 0 && this.rpm > spec.shiftUp * .55 && this.backfire <= 0 && Math.random() < dt * 7) this.backfire = .075;
    this.onThrottle = throttle;
    const pressure = throttle * smoothstep(1500, 3900, this.rpm);
    this.boost += (pressure - this.boost) * (1 - Math.exp(-dt / (pressure > this.boost ? spec.spool : .16)));

    let wheelForce = 0;
    const ratio = this.gear > 0 ? spec.gears[this.gear - 1] * spec.final : spec.gears[0] * spec.final;
    if (reversing) {
      if (-this.vLong < eng.reverseMaxSpeed) wheelForce = -brake * spec.mass * 3.6;
    } else if (throttle > 0 && this.gear > 0) {
      const cut = this.shiftCutTimer > 0 ? eng.shiftCutMul : 1;
      const hitLimiter = this.rpm > spec.limiter ? 0 : 1;
      const air = .46 + .54 * this.boost;
      const torque = torqueAt(spec, this.rpm) * eng.powerScale * this.pull * air * lerp(1, eng.nitroTorque, this.nitroBlend);
      wheelForce = throttle * torque * ratio * eng.driveline / spec.tyreRadius * cut * hitLimiter;
    }
    if (throttle < .05 && !reversing && this.gear > 0) {
      const drag = (28 + this.rpm * .0145) * ratio / spec.tyreRadius * eng.engineBrake;
      wheelForce -= sign(this.vLong) * drag * clamp01(absLong / 2);
    }

    // ---- what each tyre can hold
    const a = spec.frontAxle, b = spec.rearAxle, base = a + b;
    const downforce = .5 * 1.2 * eng.liftArea * this.speed * this.speed;
    const vRef = Math.max(this.speed, 2.5);
    const surface = gr.surfaceGrip * this.traction * this.hold;
    const rearSlipNow = Math.max(this.slip[2], this.slip[3]);
    // Active split: the AWD cars send torque forward the moment the back lets go.
    // It leaves the back alone while the driver is holding a slide on the throttle.
    const holding = this.slide > .5 && throttle > .4;
    const split = spec.drive === 'AWD' ? lerp(spec.rearSplit, holding ? .68 : .5, clamp01(rearSlipNow * 1.6)) : spec.rearSplit;
    const brakeForce = reversing ? 0 : brake * eng.brakeDecel * spec.mass * sign(this.vLong || 1);
    if (input.handbrake) this.rearGripMul = gr.handbrakeRearMul;
    else this.rearGripMul = moveTowards(this.rearGripMul, 1, dt / Math.max(gr.recoveryTime, 1e-4));

    // In a drift the angle sets the line.
    const hang = lerp(live.drift.gripWide, live.drift.gripTight, smoothstep(live.drift.minAngle, live.drift.sweetTo, this.driftAngle));

    // At parking speed slip angles mean nothing: moving off, either way, with the wheel turned must not feel like dragging an anchor.
    const scrub = reversing ? smoothstep(eng.reverseMaxSpeed * .5, eng.reverseMaxSpeed, this.speed) : smoothstep(1.5, 7, this.speed);
    let forceLong = 0, forceLat = 0, moment = 0, front = 0, rear = 0;
    const flying = this.lift > .05;
    const cosSteer = Math.cos(this.steerAngle), sinSteer = Math.sin(this.steerAngle);
    for (let i = 0; i < 4; i++) {
      const isFront = i < 2;
      const lz = isFront ? a : -b, lx = SIDE[i] * spec.track / 2;
      const load = this.load[i] + downforce / 4;
      if (isFront) front += load; else rear += load;
      // Tyres give back less than they are given: a loaded tyre has a lower coefficient.
      const sensitivity = 1 - gr.loadSensitivity * (load / this.staticLoad(i) - 1);
      const capacity = Math.max(60, load * (isFront ? spec.frontGrip : spec.rearGrip) * surface * clamp(sensitivity, .7, 1.12));

      const vSide = this.vLat + this.yawRate * lz;
      const heading = this.vLong < -.5 ? -1 : 1;
      const alpha = Math.atan2(vSide, Math.max(vRef * .72, Math.abs(this.vLong - this.yawRate * lx))) - (isFront ? this.steerAngle * heading : 0);
      const peak = isFront ? gr.frontPeakSlip : gr.rearPeakSlip;

      // Spinning wheels waste part of the power, and a car on opposite lock leans on the whole of its tyres.
      let drive = wheelForce * lerp(1, live.drift.drive, this.slide) * (isFront ? 1 - split : split) / 2;
      // A limited-slip differential feeds the loaded wheel of the pair.
      const pair = isFront ? this.load[0] + this.load[1] : this.load[2] + this.load[3];
      if (pair > 0) drive *= lerp(1, 2 * this.load[i] / pair, .7);
      let stop = -brakeForce * (isFront ? spec.brakeBias : 1 - spec.brakeBias) / 2;
      // ABS holds the tyre just short of locking, and eases off further to leave grip for the corner.
      const most = lerp(.96, st.brakeTurn, this.assist * smoothstep(.15, .7, Math.abs(this.steerSmoothed)) * smoothstep(6, 14, this.speed));
      stop = clamp(stop, -capacity * most, capacity * most);

      let spin = 0;
      let demand = drive + stop;
      if (drive > 0 && !input.handbrake) {
        // Traction control trims most, not all, of the excess. A committed slide gets more rope.
        const cornering = 1 - st.cornerFirst * this.assist * (1 - this.slide) * smoothstep(.25, 1, Math.abs(alpha) * scrub / peak);
        const allowed = capacity * cornering * lerp(1.5, lerp(.86, .93, clamp01(sliding * 3)), this.assist);
        if (drive > allowed) { spin = clamp01((drive / capacity - .9) * .75); demand = allowed + stop; }
      }
      let use = demand / capacity;
      if (Math.abs(use) > 1) { spin = Math.max(spin, clamp01((Math.abs(use) - 1) * 1.4 + .35)); use = sign(use) * gr.slideGrip; }
      let grip = Math.sqrt(Math.max(.06, 1 - use * use * gr.combinedSlip));
      let fLong = use * capacity;
      if (input.handbrake && !isFront) {
        // Locked rears drag against the direction of travel and barely steer.
        fLong = -sign(this.vLong) * capacity * .52 * clamp01(absLong / 1.5);
        spin = clamp01(this.speed / 9);
      }
      if (!isFront) grip *= lerp(this.rearGripMul, 1, this.slide);
      grip *= lerp(1, hang, this.slide);
      const fSide = tyreCurve(alpha, peak, isFront ? gr.frontFalloff : gr.rearFalloff) * capacity * grip;

      const fx = isFront ? fLong * cosSteer - fSide * sinSteer * scrub : fLong;
      const fy = isFront ? fSide * cosSteer + fLong * sinSteer : fSide;
      forceLong += fx;
      forceLat += fy;
      moment += fy * lz - fx * lx;
      const lateralSlip = clamp01((Math.abs(alpha) / peak - 1.15) * .55) * clamp01(this.speed / 6);
      this.slip[i] += ((flying ? 0 : Math.max(spin * clamp01(.35 + this.speed / 4), lateralSlip)) - this.slip[i]) * (1 - Math.exp(-14 * dt));
      // A tyre held just short of locking still scrubs rubber off, the more the harder it is pressed down. For show only.
      const scrubbed = brakeForce ? smoothstep(.70, .97, Math.abs(stop) / capacity) * smoothstep(3, 9, this.speed) * (isFront ? .85 : .6) : 0;
      this.rub[i] += ((flying ? 0 : Math.max(this.slip[i], scrubbed)) - this.rub[i]) * (1 - Math.exp(-20 * dt));
    }
    const total = Math.max(1, front + rear);
    this.frontLoad = front / total;
    this.rearLoad = rear / total;

    // ---- air and rolling drag. Tucking in behind another car cuts the pressure.
    forceLong -= .5 * 1.2 * spec.dragArea * eng.dragScale * this.vLong * absLong * (1 - live.nitro.slipstream * this.draft);
    forceLong -= eng.rollingResistance * spec.mass * G * clamp01(absLong / 2) * sign(this.vLong);

    let aLong = forceLong / spec.mass - G * this.slope / Math.hypot(1, this.slope) - sign(this.vLong) * Math.min(1, absLong) * this.rolling;
    const aSide = forceLat / spec.mass;
    if (absLong < .25 && throttle <= .01 && brake <= .01) aLong = -this.vLong / Math.max(dt, 1e-4) * .5;

    // ---- integrate, blending to simple geometry at parking speed where slip angles mean nothing
    const blend = smoothstep(0, gr.lowSpeedBlend, this.speed);
    const yawGeometric = this.vLong * Math.tan(this.steerAngle) / base;
    let yawRate = lerp(yawGeometric, this.yawRate + moment / spec.inertia * dt, blend);
    let vLat = lerp(0, this.vLat + (aSide - this.yawRate * this.vLong - gr.lateralDrag * this.vLat) * dt, blend);

    // ---- stability help while the tyres grip. `turn` is how fast the car's path is really bending.
    const turn = (aSide * Math.cos(this.slipAngle) - aLong * Math.sin(this.slipAngle)) / Math.max(6, this.speed);
    const gripping = this.assist * blend * (1 - this.slide) * (this.spinning > 0 || input.handbrake ? .1 : 1) * smoothstep(0, 3, this.vLong);
    if (gripping > 0) {
      // The nose may lead the path into a bend, but less and less as it nears the angle where the back would let go.
      const most = spec.drive === 'RWD' ? st.slipLimitRear : st.slipLimit, lead = (side: number) => Math.max(-1.5, (most + side * this.slipAngle) * st.noseLead);
      yawRate += (clamp(yawRate, turn - lead(-1), turn + lead(1)) - yawRate) * (1 - Math.exp(-st.noseDamping * gripping * dt));
      // With the wheel let go the nose swings back to where the car is going, and stops there.
      const free = 1 - Math.min(1, Math.abs(this.steerSmoothed) * 1.5);
      yawRate += (turn + this.slipAngle * st.selfAlign - yawRate) * free * (1 - Math.exp(-st.settle * gripping * dt));
    }

    // ---- a drift. The tyres still decide where the car goes; the driver decides how far round the nose hangs.
    if (this.slide > 0 && this.driftDir) {
      const rate = turn + this.driftDir * this.swing(input, throttle);
      yawRate += (rate - yawRate) * this.slide * blend * (1 - Math.exp(-live.drift.response * dt));
    } else if (this.spinning > 0) yawRate += (sign(yawRate) * 2.6 * this.spinning - yawRate) * (1 - Math.exp(-4 * dt));
    yawRate = clamp(yawRate, -4.2, 4.2);
    vLat = clamp(vLat, -45, 45);

    this.aLong = aLong;
    this.aLatTyres += (aSide * blend - this.aLatTyres) * (1 - Math.exp(-30 * dt));
    this.aLat = this.aLatTyres;
    const vLong = clamp(this.vLong + (aLong + this.yawRate * this.vLat * blend) * dt, -eng.reverseMaxSpeed * 1.2, eng.nitroMaxSpeed * 1.1);
    this.yawRate = yawRate;
    this.yaw += yawRate * dt;
    if (this.yaw > Math.PI) this.yaw -= TWO_PI;
    else if (this.yaw < -Math.PI) this.yaw += TWO_PI;
    this.vLong = vLong;
    this.vLat = vLat;
    // Both components were carried into the turned frame above, so resolve them with the new heading.
    const newCos = Math.cos(this.yaw), newSin = Math.sin(this.yaw);
    this.vx = vLong * newSin + vLat * newCos;
    this.vz = vLong * newCos - vLat * newSin;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.speed = Math.hypot(this.vx, this.vz);
    this.lastImpact = Math.max(0, this.lastImpact - dt * 4);
    this.sinceBlow += dt;
    if (world) this.resolveCollision(world);

    this.wheelSpin = (this.wheelSpin + this.vLong / spec.tyreRadius * (1 + .5 * rearSlipNow * throttle) * dt) % TWO_PI;
    this.updateDrift(dt);
    this.updateBody(dt, aLong, this.aLatTyres);
  }

  // -------------------------------------------------------------------------

  private updateGearbox(dt: number, throttle: number, reversing: boolean): void {
    const spec = this.spec, top = spec.gears.length;
    this.shiftCutTimer = Math.max(0, this.shiftCutTimer - dt);
    this.gearHold = Math.max(0, this.gearHold - dt);
    // Rolling back with the foot down takes first: the clutch slips until the car is going forward again.
    if (reversing || (throttle <= .01 && this.vLong < -.3 && Math.abs(this.vLat) < Math.abs(this.vLong))) this.gear = 0;
    else if (this.gear === 0) this.gear = 1;

    if (!this.manual && this.gear > 0 && this.gearHold <= 0) {
      // Wheelspin carries the engine past the road speed, so shift on what the engine is doing.
      const flare = 1 + .2 * throttle * Math.max(...this.slip);
      const now = this.rpmIn(this.gear, this.vLong) * flare;
      const sliding = Math.abs(this.slipAngle) > .22;
      if (this.gear < top && now > spec.shiftUp && !sliding) this.changeGear(this.gear + 1);
      // Hold the lowest gear that leaves room to pull, more eagerly with the foot down.
      else if (this.gear > 1 && this.rpmIn(this.gear - 1, this.vLong) * flare < spec.shiftUp * (throttle > .6 ? .84 : .66)) this.changeGear(this.gear - 1);
    }

    const rolling = this.gear > 0 ? this.rpmIn(this.gear, this.vLong) : -this.vLong / live.engine.reverseMaxSpeed * 5200;
    const spinning = Math.max(this.slip[2], this.slip[3], this.slip[0], this.slip[1]) * throttle;
    // The clutch slips off the line, and spinning wheels let the engine run ahead of the road.
    const launch = this.gear === 1 ? spec.idle + throttle * 3300 : spec.idle;
    let target = Math.max(launch, rolling * (1 + .2 * spinning));
    if (this.shiftCutTimer > 0) target *= .93;
    if (target > spec.limiter) target = spec.limiter + 40 - 260 * Math.random();
    this.rpm += (target - this.rpm) * (1 - Math.exp(-(this.gear === 1 && rolling < launch ? 9 : 22) * dt));
  }

  private resolveCollision(world: CollisionWorld): void {
    const ch = live.chassis, col = live.collision;
    for (let iter = 0; iter < 3; iter++) {
      if (!world.resolve(this.x, this.z, this.yaw, ch.halfLength, ch.halfWidth, this.contact, this.deck + this.lift)) break;
      const { nx, nz, depth } = this.contact;
      this.x += nx * (depth + col.separationBias);
      this.z += nz * (depth + col.separationBias);
      const vn = this.vx * nx + this.vz * nz;
      if (vn >= 0) continue; // already moving away

      // Split into normal and tangent. The normal part bounces a little; the tangent part loses
      // only what friction takes, so leaning on a rail slides along it instead of sticking.
      const tx = -nz, tz = nx;
      const vt = this.vx * tx + this.vz * tz;
      const slide = sign(vt) * Math.max(0, Math.abs(vt) + vn * col.wallFriction);
      this.vx = -nx * vn * col.restitution + tx * slide;
      this.vz = -nz * vn * col.restitution + tz * slide;

      // The corner that hit is pushed away, turning the nose along the wall.
      const along = Math.abs(vt) > .4 ? sign(vt) : sign(Math.sin(this.yaw) * tx + Math.cos(this.yaw) * tz) || 1;
      const turn = clamp(angleDelta(this.yaw, Math.atan2(tx * along, tz * along)), -.6, .6);
      this.yawRate = this.yawRate * (1 - col.yawScrub) + turn * col.wallAlign * clamp01(-vn / 6);
      this.lastImpact = Math.max(this.lastImpact, clamp01(-vn / 13 + .04));
      this.struck(nx, nz, clamp01(-vn / 13 + .04), true);

      const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      this.vLong = this.vx * s + this.vz * c;
      this.vLat = this.vx * c - this.vz * s;
      this.speed = Math.hypot(this.vx, this.vz);
    }
  }

  /** Note a knock. The normal points away from whatever was hit. For show only: nothing about the driving depends on it. */
  struck(nx: number, nz: number, force: number, wall: boolean): void {
    const b = this.blow;
    if (force < .12 || (this.sinceBlow < .16 && force < b.force * 1.2)) return;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), left = -(nx * c - nz * s), ahead = -(nx * s + nz * c);
    // Glancing along a wall it is the leading corner that takes it.
    const lead = Math.abs(this.vLong) > 1 ? sign(this.vLong) : 1;
    b.x = clamp(left * 1.25, -1, 1) * .88;
    b.z = clamp(ahead + lead * .62 * (1 - Math.abs(ahead)), -1, 1) * 2.15;
    b.force = force;
    b.wall = wall;
    b.count++;
    this.sinceBlow = 0;
  }

  /** Starts, keeps and ends drifts. */
  private updateSlide(dt: number, input: DriverInput): void {
    const d = live.drift;
    this.spinning = Math.max(0, this.spinning - dt);
    const turning = Math.abs(this.steerSmoothed) > .3;
    if (!this.driftDir && input.handbrake && turning && this.speed > d.minSpeed && this.vLong > 0 && this.spinning <= 0) {
      this.driftDir = sign(this.steerSmoothed);
      this.slideAge = 0;
    }
    if (this.driftDir) {
      this.slideAge += dt;
      this.driftAngle = -this.slipAngle * this.driftDir;
      const over = this.driftAngle > d.maxAngle || this.vLong < 0;
      // A flick to the other side on the handbrake carries the drift over.
      const caught = this.slideAge > .6 && !input.handbrake && this.driftAngle < d.endAngle;
      const swapped = input.handbrake && turning && this.driftAngle < d.endAngle && this.steerSmoothed * this.driftDir < 0;
      if (over) { this.spinning = d.spinTime; this.endDrift(false); }
      else if (swapped) { this.driftDir = -this.driftDir; this.slideAge = 0; }
      else if (caught || this.speed < d.minSpeed * .6) this.driftDir = 0;
    }
    this.slide = moveTowards(this.slide, this.driftDir ? 1 : 0, dt / (this.driftDir ? .10 : this.spinning > 0 ? .05 : .30));
    if (!this.driftDir) this.driftAngle = 0;
  }

  /** How fast the driver is swinging the nose further into the drift, in rad/s. Negative brings it back. */
  private swing(input: DriverInput, throttle: number): number {
    const d = live.drift, into = this.steerSmoothed * this.driftDir;
    // Balanced at one angle only: deeper wants to go deeper still, shallower wants to grip again.
    let rate = (this.driftAngle - d.balance) * d.instability;
    rate += into > 0 ? into * d.steerIn : into * d.steerOut;
    // The handbrake throws the back out, less and less the further round it is.
    if (input.handbrake) return rate + d.kick * clamp01(1.25 - this.driftAngle / d.sweetTo);
    // The throttle keeps it out; lifting lets the tyres bite.
    return rate + lerp(-d.lift, this.spec.drive === 'RWD' ? d.power : d.power * .6, smoothstep(.1, .8, throttle));
  }

  /** Points for holding an angle. They count once the car is straight again, and are lost in a spin or a crash. */
  private updateDrift(dt: number): void {
    const d = live.drift, angle = this.driftAngle;
    if (this.driftDir && angle > d.minAngle && this.speed > 8) {
      this.driftTimer += dt;
      const quality = angle > d.sweetFrom && angle < d.sweetTo ? 1 : .4;
      this.driftCombo = Math.min(5, 1 + this.driftTimer * .45);
      this.driftScore += quality * this.speed * this.driftCombo * dt * 3.2;
      this.nitroCharge = Math.min(live.nitro.capacity, this.nitroCharge + d.nitroPerSecond * quality * this.bottle * dt);
      this.driftRest = d.linkTime;
      // A brush along the rail is forgiven, a hit is not.
      if (this.lastImpact > .5) this.endDrift(false);
    } else if (this.driftCombo > 0) {
      // A short straight between two drifts keeps the chain alive.
      this.driftRest -= dt;
      if (this.driftRest <= 0) this.endDrift(true);
    }
  }

  private endDrift(won: boolean): void {
    if (this.driftScore > 0) {
      this.driftEnd = won ? 'banked' : 'lost';
      this.driftEnds++;
      this.driftWon = this.driftScore;
    }
    this.driftDir = this.driftScore = this.driftCombo = this.driftTimer = 0;
  }

  /** `worth` is how brave it was: 1 for an ordinary one. */
  addNearMiss(worth = 1): void {
    this.nitroCharge = Math.min(live.nitro.capacity, this.nitroCharge + live.drift.nitroPerNearMiss * worth);
  }

  /**
   * For tracks with something to jump off: stay on the ground, whose height under the car is `floor`, or leave it where it
   * falls away faster than a car can follow. Returns how fast the car came down when it lands, 0 otherwise.
   */
  follow(dt: number, floor: number): number {
    this.thump = Math.max(0, this.thump - dt * 3.2);
    this.landing = Math.max(0, this.landing - dt);
    const up = this.lift > 0, vy = this.vy - G * dt, y = this.altitude + vy * dt;
    if (y > floor + (up ? 0 : .015)) {
      this.vy = vy;
      this.altitude = y;
      this.lift = y - floor;
      this.airTime += dt;
      // The nose follows the way the car is flying, a little late.
      const aim = clamp(-Math.atan2(vy, Math.max(8, this.vLong)), -.35, .4);
      this.tip += (aim - this.tip) * (1 - Math.exp(-1.5 * dt));
      return 0;
    }
    const climb = up ? this.slope * this.vLong : (floor - this.altitude) / dt, down = up ? climb - vy : 0, flown = this.airTime;
    // Uneven joints in the road must not throw a car about, so the speed it leaves with is an average.
    this.vy = up ? climb : lerp(this.vy, clamp(climb, -14, 14), .35);
    this.altitude = floor;
    this.lift = this.airTime = 0;
    this.tip += (-Math.atan(this.slope) - this.tip) * (1 - Math.exp(-(this.landing > 0 ? 11 : 30) * dt));
    if (flown < .12) return 0;
    const hard = clamp01((down - 1) / 11);
    this.landing = .4;
    this.thump = Math.max(this.thump, .25 + .75 * hard);
    this.heaveVel = -Math.min(1.5, down * .2);
    this.vx *= 1 - .07 * hard;
    this.vz *= 1 - .07 * hard;
    return down;
  }

  /** The end of this car's race. It leaves with the speed given, turning over as it goes. */
  wreck(how: Wreck, speed: { x: number; y: number; z: number }, turn: { tip: number; lean: number; yaw: number }): void {
    if (!this.lift) this.altitude = this.deck;
    this.wrecked = how;
    this.vx = speed.x; this.vy = speed.y; this.vz = speed.z;
    this.tipRate = turn.tip; this.leanRate = turn.lean; this.yawRate = turn.yaw;
    this.tip = -Math.atan(this.slope);
    this.lift = Math.max(this.lift, .1);
    this.onThrottle = this.boost = this.draft = this.slide = this.driftDir = this.driftAngle = 0;
    this.nitroActive = false;
    this.driftScore = this.driftCombo = 0;
    this.slip.fill(0);
    this.rub.fill(0);
  }

  /** How high its wheels are, wherever it is flying or lying. */
  get height() { return this.altitude; }

  /** A wreck falls, bounces off the ground below and rolls until it has had enough. */
  tumble(dt: number, floor: (x: number, z: number) => number): void {
    this.lastImpact = Math.max(0, this.lastImpact - dt * 4);
    this.sinceBlow += dt;
    this.nitroBlend = moveTowards(this.nitroBlend, 0, dt * 3);
    this.backfire = Math.max(0, this.backfire - dt);
    this.rpm = Math.max(0, this.rpm - this.rpm * 1.4 * dt);
    this.vy -= G * dt;
    this.x += this.vx * dt; this.z += this.vz * dt; this.altitude += this.vy * dt;
    this.yaw += this.yawRate * dt; this.tip += this.tipRate * dt; this.lean += this.leanRate * dt;
    this.wheelSpin = (this.wheelSpin + this.speed / this.spec.tyreRadius * dt * .6) % TWO_PI;
    // How far the lowest corner hangs below the car's middle, the way it lies now.
    const ct = Math.cos(this.tip), reach = MIDDLE * Math.abs(ct * Math.cos(this.lean)) + .88 * Math.abs(ct * Math.sin(this.lean)) + 1.9 * Math.abs(Math.sin(this.tip));
    const ground = floor(this.x, this.z), under = this.altitude + MIDDLE - reach - ground;
    this.lift = Math.max(.1, this.altitude - ground);
    if (under < 0) {
      this.altitude -= under;
      const e = .9, sx = (floor(this.x + e, this.z) - floor(this.x - e, this.z)) / (2 * e), sz = (floor(this.x, this.z + e) - floor(this.x, this.z - e)) / (2 * e);
      const n = 1 / Math.hypot(sx, 1, sz), nx = -sx * n, nz = -sz * n, into = this.vx * nx + this.vy * n + this.vz * nz;
      if (into < 0) {
        // Take out the speed into the ground, give a third of it back, and scrape along.
        const hit = -into, bite = hit > 1.2 ? .84 : Math.exp(-1.7 * dt);
        this.vx = (this.vx - nx * into) * bite + nx * hit * .32;
        this.vy = (this.vy - n * into) * bite + n * hit * .32;
        this.vz = (this.vz - nz * into) * bite + nz * hit * .32;
        if (hit > 2.2) {
          const force = clamp01(hit / 13), s = Math.sin(this.yaw), c = Math.cos(this.yaw);
          this.lastImpact = Math.max(this.lastImpact, force);
          this.struck(-Math.sign(this.vx * c - this.vz * s || 1) * c, Math.sign(this.vx * c - this.vz * s || 1) * s, Math.max(.3, force), true);
          // Rolling the way it is going, as far as the knock lets it.
          const along = this.vx * s + this.vz * c, across = this.vx * c - this.vz * s;
          this.tipRate = this.tipRate * .55 + along * .16;
          this.leanRate = this.leanRate * .5 - across * .42;
          this.yawRate *= .6;
        }
      }
      if (Math.hypot(this.vx, this.vy, this.vz) < 3.2) {
        // Nearly done: it comes to rest on its wheels or its roof.
        const rest = (now: number, to: number) => (to - now) * (1 - Math.exp(-5 * dt)), still = Math.exp(-4 * dt);
        this.lean += rest(this.lean, Math.round(this.lean / Math.PI) * Math.PI);
        this.tip += rest(this.tip, Math.round(this.tip / TWO_PI) * TWO_PI + Math.atan(-(sx * Math.sin(this.yaw) + sz * Math.cos(this.yaw))));
        this.tipRate *= still; this.leanRate *= still; this.yawRate *= still; this.vx *= still; this.vz *= still;
      }
    }
    const limit = Math.exp(-.12 * dt);
    this.tipRate = clamp(this.tipRate, -7, 7) * limit; this.leanRate = clamp(this.leanRate, -9, 9) * limit; this.yawRate = clamp(this.yawRate, -4, 4) * limit;
    this.speed = Math.hypot(this.vx, this.vz);
    this.vLong = this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw);
    this.vLat = this.slipAngle = 0;
  }

  /**
   * The body rides on four sprung, damped corners tied together by anti-roll bars.
   * The forces in those springs are the tyre loads used by the next step.
   */
  private updateBody(dt: number, aLong: number, aSide: number): void {
    const { mass, frontAxle: a, rearAxle: b, track, comHeight, ride } = this.spec;
    const body = live.body;
    if (this.lift > .05) {
      // Nothing to stand on: the wheels hang down and carry no weight.
      const ease = 1 - Math.exp(-9 * dt);
      for (let i = 0; i < 4; i++) { this.load[i] = 0; this.squash[i] += (-.085 - this.squash[i]) * ease; this.travel[i] = this.squash[i]; }
      this.heave += (.05 - this.heave) * ease; this.pitch -= this.pitch * ease; this.roll -= this.roll * ease;
      this.heaveVel = this.pitchVel = this.rollVel = 0;
      return;
    }
    const omega = TWO_PI * ride * body.stiffness;
    const share = mass / 4;
    const k = share * omega * omega;
    const bump = 2 * share * omega * body.bump, rebound = 2 * share * omega * body.rebound;
    const rough = this.traction < .8 ? body.vergeBumps : body.roadBumps;
    const cs = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    let lift = 0, pitchMoment = 0, rollMoment = 0;
    for (let i = 0; i < 4; i++) {
      const lz = i < 2 ? a : -b, lx = SIDE[i] * track / 2;
      const wx = this.x + lz * sn + lx * cs, wz = this.z + lz * cs - lx * sn;
      const ground = roadNoise(wx, wz) * rough * clamp01(this.speed / 5);
      const squash = ground - (this.heave - this.pitch * lz + this.roll * lx);
      const rate = clamp((squash - this.squash[i]) / dt, -1.6, 1.6);
      this.squash[i] = squash;
      const spring = this.staticLoad(i) + k * squash + (rate > 0 ? bump : rebound) * rate;
      this.travel[i] = squash;
      this.load[i] = Math.max(0, spring);
    }
    const bar = k * body.antiRoll;
    for (const [l, r] of [[0, 1], [2, 3]]) {
      const twist = bar * (this.squash[l] - this.squash[r]) * (l === 0 ? 1.15 : .85);
      this.load[l] = Math.max(0, this.load[l] + twist);
      this.load[r] = Math.max(0, this.load[r] - twist);
    }
    for (let i = 0; i < 4; i++) {
      const lz = i < 2 ? a : -b, lx = SIDE[i] * track / 2;
      lift += this.load[i];
      pitchMoment -= this.load[i] * lz;
      rollMoment += this.load[i] * lx;
    }
    this.heaveVel += (lift / mass - G) * dt;
    this.pitchVel += (pitchMoment - mass * aLong * comHeight) / (mass * 1.55) * dt;
    this.rollVel += (rollMoment + mass * aSide * comHeight) / (mass * .42) * dt;
    this.heave = clamp(this.heave + this.heaveVel * dt, -.12, .12);
    this.pitch = clamp(this.pitch + this.pitchVel * dt, -.09, .09);
    this.roll = clamp(this.roll + this.rollVel * dt, -.12, .12);
  }
}

/**
 * Normalised tyre curve. Rises to 1.0 at the peak slip angle, then decays
 * gradually toward `falloff` so the car slides progressively instead of
 * letting go all at once. Returns a signed value in roughly [-1, 1].
 */
function tyreCurve(slip: number, peakSlip: number, falloff: number): number {
  const x = slip / Math.max(peakSlip, 1e-4);
  const ax = Math.abs(x);
  const n = ax <= 1 ? ax * (2 - ax) : 1 - (1 - falloff) * clamp01((ax - 1) / 2.2);
  return -Math.sign(x) * n;
}

/** Smooth, repeatable unevenness in roughly [-1, 1], cheap enough to sample per wheel. */
function roadNoise(x: number, z: number): number {
  return .5 * Math.sin(x * .83 + z * .61) * Math.sin(z * 1.27 - x * .35)
    + .32 * Math.sin(z * 3.1 + x * 1.9) + .18 * Math.sin(z * 6.7 - x * 4.3);
}
