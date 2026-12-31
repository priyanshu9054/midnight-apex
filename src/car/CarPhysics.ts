import { live, MS_TO_KMH } from '../config/tuning';
import { clamp, clamp01, lerp, moveTowards, sign, smoothstep } from '../util/math';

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
  /** Visual-only chassis attitude. */
  roll: number;
  pitch: number;
  heave: number;
  steerAngle: number;
  wheelSpin: number;
  speed: number;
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
  ): boolean;
}

const TWO_PI = Math.PI * 2;

export class CarPhysics {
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
  driftScore = 0;
  driftCombo = 0;
  driftTimer = 0;
  rearGripMul = 1;
  frontLoad = 0.5;
  rearLoad = 0.5;
  lastImpact = 0;
  onThrottle = 0;

  // --- smoothed input ---------------------------------------------------
  private steerSmoothed = 0;
  private shiftCutTimer = 0;
  private spawnX = 0;
  private spawnZ = 0;
  private spawnYaw = 0;

  // --- visual body state (spring) ---------------------------------------
  private rollVel = 0;
  private roll = 0;
  private pitchVel = 0;
  private pitch = 0;
  private heave = 0;
  private wheelSpin = 0;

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
    this.vx = 0;
    this.vz = 0;
    this.yawRate = 0;
    this.vLong = 0;
    this.vLat = 0;
    this.speed = 0;
    this.aLong = 0;
    this.aLat = 0;
    this.steerSmoothed = 0;
    this.rearGripMul = 1;
    this.nitroCharge = 0.45;
    this.nitroBlend = 0;
    this.driftScore = 0;
    this.driftCombo = 0;
    this.driftTimer = 0;
    this.roll = this.rollVel = this.pitch = this.pitchVel = this.heave = 0;
    this.wheelSpin = 0;
  }

  get speedKmh(): number {
    return this.speed * MS_TO_KMH;
  }

  snapshot(out: CarSnapshot): CarSnapshot {
    out.x = this.x;
    out.z = this.z;
    out.yaw = this.yaw;
    out.roll = this.roll;
    out.pitch = this.pitch;
    out.heave = this.heave;
    out.steerAngle = this.steerSmoothed * this.currentMaxSteer();
    out.wheelSpin = this.wheelSpin;
    out.speed = this.speed;
    return out;
  }

  private currentMaxSteer(): number {
    const s = live.steering;
    const t = Math.pow(clamp01(this.speed / s.falloffSpeed), s.falloffExponent);
    return lerp(s.maxAngleLowSpeed, s.maxAngleHighSpeed, t);
  }

  step(dt: number, input: DriverInput, world: CollisionWorld | null): void {
    const ch = live.chassis;
    const eng = live.engine;
    const st = live.steering;
    const gr = live.grip;

    // ---- frame transform ------------------------------------------------
    const cs = Math.cos(this.yaw);
    const sn = Math.sin(this.yaw);
    // forward = (sin yaw, cos yaw), lateral axis = local +X = (cos yaw, -sin yaw)
    this.vLong = this.vx * sn + this.vz * cs;
    this.vLat = this.vx * cs - this.vz * sn;
    this.speed = Math.hypot(this.vx, this.vz);

    const absLong = Math.abs(this.vLong);
    this.slipAngle = this.speed > 1.2 ? Math.atan2(this.vLat, Math.max(absLong, 0.8)) : 0;

    // ---- steering input smoothing --------------------------------------
    // Separate attack and release so the wheel snaps back faster than it winds on.
    const target = clamp(input.steer, -1, 1);
    const toCentre = Math.abs(target) < Math.abs(this.steerSmoothed) && target * this.steerSmoothed >= 0;
    const windTime = toCentre || target === 0 ? st.releaseTime : st.attackTime;
    this.steerSmoothed = moveTowards(this.steerSmoothed, target, dt / Math.max(windTime, 1e-4));

    let maxSteer = this.currentMaxSteer();
    // Allow extra lock when the driver is catching a slide.
    if (this.steerSmoothed * this.slipAngle < 0) {
      const slideAmount = clamp01(Math.abs(this.slipAngle) / live.drift.maxAngle);
      maxSteer += st.counterSteerBonus * slideAmount;
    }
    const steerAngle = this.steerSmoothed * maxSteer;

    // ---- nitro ----------------------------------------------------------
    const wantNitro = input.nitro && this.nitroCharge > live.nitro.minToEngage;
    this.nitroActive = wantNitro;
    const spool = wantNitro ? live.nitro.spoolUp : live.nitro.spoolDown;
    this.nitroBlend = moveTowards(this.nitroBlend, wantNitro ? 1 : 0, dt / Math.max(spool, 1e-4));
    if (wantNitro) {
      this.nitroCharge = Math.max(0, this.nitroCharge - live.nitro.drainPerSecond * dt);
    }

    // ---- longitudinal ----------------------------------------------------
    const vmax = lerp(eng.maxSpeed, eng.nitroMaxSpeed, this.nitroBlend);
    this.shiftCutTimer = Math.max(0, this.shiftCutTimer - dt);
    const shiftCut = this.shiftCutTimer > 0 ? eng.shiftCutMul : 1;

    let aLong = 0;
    const throttle = clamp01(input.throttle);
    const brake = clamp01(input.brake);
    this.onThrottle = throttle;

    const reversing = this.vLong < 0.4 && brake > 0 && throttle <= 0.01;

    if (throttle > 0 && !reversing) {
      const ratio = clamp01(this.vLong / vmax);
      const curve = Math.max(0, 1 - Math.pow(ratio, eng.powerFalloff));
      const boost = lerp(1, eng.nitroAccelMul, this.nitroBlend);
      aLong += throttle * eng.accelForce * curve * boost * shiftCut;
    }

    if (reversing) {
      if (-this.vLong < eng.reverseMaxSpeed) {
        aLong -= brake * eng.accelForce * eng.reverseAccelMul;
      }
    } else if (brake > 0) {
      aLong -= brake * eng.brakeDecel * sign(this.vLong || 1);
    }

    if (input.handbrake) {
      aLong -= sign(this.vLong) * eng.handbrakeDecel * clamp01(absLong / 1.5);
    }

    if (throttle <= 0.01 && brake <= 0.01) {
      aLong -= sign(this.vLong) * eng.engineBrake * clamp01(absLong / 1.5);
    }
    aLong -= eng.rollingResistance * this.vLong;

    // Stop cleanly instead of creeping back and forth around zero.
    if (Math.abs(this.vLong) < 0.25 && throttle <= 0.01 && brake <= 0.01) {
      aLong = -this.vLong / Math.max(dt, 1e-4) * 0.5;
    }

    // ---- axle loads -------------------------------------------------------
    const wheelbase = ch.frontAxle + ch.rearAxle;
    const staticFront = ch.rearAxle / wheelbase;
    const staticRear = ch.frontAxle / wheelbase;
    const transfer = clamp((gr.loadTransfer * aLong) / 9.81, -0.55, 0.55);
    this.frontLoad = clamp(staticFront - transfer * 0.5, 0.08, 1.4);
    this.rearLoad = clamp(staticRear + transfer * 0.5, 0.08, 1.4);

    // ---- rear grip modifiers ---------------------------------------------
    let rearTarget = 1;
    if (input.handbrake) rearTarget = gr.handbrakeRearMul;
    else if (throttle > 0.65 && Math.abs(this.slipAngle) > live.drift.minAngle * 0.5) {
      rearTarget = lerp(1, gr.throttleRearMul, (throttle - 0.65) / 0.35);
    }
    if (rearTarget < this.rearGripMul) {
      this.rearGripMul = rearTarget; // grip is lost instantly ...
    } else {
      // ... and comes back gradually, so the car never snaps straight.
      this.rearGripMul = moveTowards(this.rearGripMul, rearTarget, dt / Math.max(gr.recoveryTime, 1e-4));
    }

    // ---- bicycle model ----------------------------------------------------
    // Reference speed for slip angles. Uses total speed, not just the
    // longitudinal component: during a spin vLong passes through zero while the
    // car is still travelling fast, and a small denominator makes the explicit
    // integrator blow up.
    const vRef = Math.max(this.speed, 2.5);
    const slipFront = Math.atan2(this.vLat + this.yawRate * ch.frontAxle, vRef) - steerAngle;
    const slipRear = Math.atan2(this.vLat - this.yawRate * ch.rearAxle, vRef);

    // Friction ellipse: longitudinal demand eats into available lateral grip.
    const longDemand = clamp01(Math.abs(aLong) / (eng.brakeDecel * 1.1));
    const ellipse = Math.sqrt(Math.max(0, 1 - longDemand * longDemand * 0.55));

    const surface = gr.surfaceGrip;
    const fyFront =
      tyreForce(slipFront, gr.frontPeakSlip, gr.frontFalloff) *
      gr.frontPeak *
      surface *
      9.81 *
      this.frontLoad *
      ellipse;
    const fyRear =
      tyreForce(slipRear, gr.rearPeakSlip, gr.rearFalloff) *
      gr.rearPeak *
      surface *
      9.81 *
      this.rearLoad *
      this.rearGripMul *
      ellipse;

    // Accelerations (force / mass already folded in — fy* are in m/s^2 at unit load).
    const aLatDyn =
      fyFront * Math.cos(steerAngle) + fyRear
      - this.yawRate * this.vLong
      - gr.lateralDrag * this.vLat;
    const yawAccelDyn =
      ((fyFront * Math.cos(steerAngle) * ch.frontAxle - fyRear * ch.rearAxle) * ch.mass) / ch.inertia;

    // Below walking pace the slip-angle model is meaningless, so blend to a
    // kinematic steer. Without this the car jitters when parking.
    const blend = smoothstep(0, gr.lowSpeedBlend, this.speed);
    const yawKinematic = (this.vLong * Math.tan(steerAngle)) / wheelbase;

    let newYawRate = lerp(yawKinematic, this.yawRate + yawAccelDyn * dt, blend);
    let newVLat = lerp(0, this.vLat + aLatDyn * dt, blend);

    // Light counter-steer assist: nudge the yaw rate toward what the steering
    // angle alone would give. Backed off on throttle and handbrake so the
    // player keeps authority over a deliberate drift.
    const assistScale = input.handbrake ? 0.15 : 1 - 0.6 * throttle;
    const assistGain = st.counterSteerAssist * 3.0 * assistScale * blend;
    newYawRate += (yawKinematic - newYawRate) * clamp01(assistGain * dt);

    newYawRate = clamp(newYawRate, -5, 5);
    newVLat = clamp(newVLat, -45, 45);

    this.aLat = (newVLat - this.vLat) / dt;
    this.aLong = aLong;
    this.yawRate = newYawRate;
    this.vLat = newVLat;
    this.vLong = clamp(this.vLong + aLong * dt, -eng.reverseMaxSpeed * 1.2, eng.nitroMaxSpeed * 1.08);

    // ---- integrate --------------------------------------------------------
    this.yaw += this.yawRate * dt;
    if (this.yaw > Math.PI) this.yaw -= TWO_PI;
    else if (this.yaw < -Math.PI) this.yaw += TWO_PI;

    const ncs = Math.cos(this.yaw);
    const nsn = Math.sin(this.yaw);
    this.vx = this.vLong * nsn + this.vLat * ncs;
    this.vz = this.vLong * ncs - this.vLat * nsn;

    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.speed = Math.hypot(this.vx, this.vz);

    if (world) this.resolveCollision(world, dt);

    this.updateDrivetrain(dt, vmax);
    this.updateDrift(dt);
    this.updateBody(dt);
  }

  // -------------------------------------------------------------------------

  private resolveCollision(world: CollisionWorld, dt: number): void {
    const ch = live.chassis;
    const col = live.collision;
    this.lastImpact = Math.max(0, this.lastImpact - dt * 4);

    for (let iter = 0; iter < 3; iter++) {
      if (!world.resolve(this.x, this.z, this.yaw, ch.halfLength, ch.halfWidth, this.contact)) break;

      const { nx, nz, depth } = this.contact;
      this.x += nx * (depth + col.separationBias);
      this.z += nz * (depth + col.separationBias);

      const vn = this.vx * nx + this.vz * nz;
      if (vn >= 0) continue; // already moving away

      // Split into normal and tangent. The normal part bounces a little, the
      // tangent part survives almost intact so grazes become slides.
      const tx = -nz;
      const tz = nx;
      const vt = this.vx * tx + this.vz * tz;

      // 0 = dead on, 1 = perfectly parallel
      const grazing = this.speed > 0.5 ? clamp01(Math.abs(vt) / this.speed) : 1;
      const keep = lerp(col.headOnSpeedKeep, col.grazeSpeedKeep, grazing * grazing);

      const newVn = -vn * col.restitution;
      const newVt = vt * keep;

      this.vx = nx * newVn + tx * newVt;
      this.vz = nz * newVn + tz * newVt;

      // Scrub some yaw so hitting a barrier unsettles the car instead of
      // leaving it perfectly straight.
      this.yawRate *= 1 - col.yawScrub * (1 - grazing);
      this.lastImpact = Math.max(this.lastImpact, clamp01((-vn / 18) * (1 - grazing) + 0.1));

      const c2 = Math.cos(this.yaw);
      const s2 = Math.sin(this.yaw);
      this.vLong = this.vx * s2 + this.vz * c2;
      this.vLat = this.vx * c2 - this.vz * s2;
      this.speed = Math.hypot(this.vx, this.vz);
    }
  }

  private updateDrivetrain(dt: number, vmax: number): void {
    const gb = live.gearbox;
    const topGear = gb.ratios.length - 1;
    const ratio = clamp01(this.vLong / vmax);

    // Pick the gear whose band contains the current speed ratio.
    let gear = 1;
    for (let g = 1; g <= topGear; g++) {
      if (ratio <= gb.ratios[g]) {
        gear = g;
        break;
      }
      gear = g;
    }
    // Reverse only when the car is genuinely travelling backwards. In a big
    // drift vLong dips below zero while the car is still going forwards, and
    // flashing "R" at the driver mid-slide is just wrong.
    if (this.vLong < -0.3 && Math.abs(this.vLat) < Math.abs(this.vLong)) gear = 0;

    if (gear > this.gear) this.shiftCutTimer = live.engine.shiftCutTime;
    this.gear = gear;

    const lo = gb.ratios[Math.max(0, gear - 1)];
    const hi = gb.ratios[Math.min(topGear, gear)];
    const within = hi > lo ? clamp01((ratio - lo) / (hi - lo)) : 0;
    const targetRpm = lerp(gb.shiftDownRpm, gb.shiftUpRpm, within);
    this.rpm = lerp(
      this.rpm || gb.idleRpm,
      Math.max(gb.idleRpm, Math.min(gb.maxRpm, targetRpm)),
      1 - Math.exp(-14 * dt),
    );

    const wheelCirc = Math.PI * 2 * 0.34;
    this.wheelSpin = (this.wheelSpin + (this.vLong / wheelCirc) * dt * Math.PI * 2) % (Math.PI * 2);
  }

  private updateDrift(dt: number): void {
    const d = live.drift;
    const abs = Math.abs(this.slipAngle);
    const drifting = abs > d.minAngle && abs < d.maxAngle && this.speed > 8;

    if (drifting) {
      this.driftTimer += dt;
      const quality = Math.sin((clamp01((abs - d.minAngle) / (d.maxAngle - d.minAngle)) * Math.PI));
      this.driftCombo = Math.min(5, 1 + this.driftTimer * 0.45);
      this.driftScore += quality * this.speed * this.driftCombo * dt * 3.2;
      this.nitroCharge = Math.min(
        live.nitro.capacity,
        this.nitroCharge + d.nitroPerSecond * quality * dt,
      );
    } else {
      this.driftTimer = Math.max(0, this.driftTimer - dt * 2.5);
      if (this.driftTimer <= 0) this.driftCombo = 0;
    }
  }

  addNearMiss(): void {
    this.nitroCharge = Math.min(live.nitro.capacity, this.nitroCharge + live.drift.nitroPerNearMiss);
  }

  /** Visual-only chassis spring. Physics never reads these back. */
  private updateBody(dt: number): void {
    const b = live.body;
    const omega = Math.PI * 2 * b.frequency;
    const targetRoll = clamp(-this.aLat / 9.81, -1.6, 1.6) * b.rollPerG;
    const targetPitch = clamp(-this.aLong / 9.81, -1.6, 1.6) * b.pitchPerG;
    const targetHeave = clamp(this.aLong / 9.81, -1.2, 1.2) * -b.squatPerG;

    this.rollVel += (targetRoll - this.roll) * omega * omega * dt;
    this.rollVel *= Math.exp(-2 * b.damping * omega * dt);
    this.roll += this.rollVel * dt;

    this.pitchVel += (targetPitch - this.pitch) * omega * omega * dt;
    this.pitchVel *= Math.exp(-2 * b.damping * omega * dt);
    this.pitch += this.pitchVel * dt;

    this.heave = lerp(this.heave, targetHeave, 1 - Math.exp(-10 * dt));
  }
}

/**
 * Normalised tyre curve. Rises to 1.0 at the peak slip angle, then decays
 * gradually toward `falloff` so the car slides progressively instead of
 * letting go all at once. Returns a signed value in roughly [-1, 1].
 */
function tyreForce(slip: number, peakSlip: number, falloff: number): number {
  const x = slip / Math.max(peakSlip, 1e-4);
  const ax = Math.abs(x);
  let n: number;
  if (ax <= 1) {
    n = ax * (2 - ax); // parabola, peaks at 1.0 with zero slope
  } else {
    n = 1 - (1 - falloff) * clamp01((ax - 1) / 2.2);
  }
  return -Math.sign(x) * n;
}
