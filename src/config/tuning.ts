/**
 * Every number that shapes how the car feels lives in this file.
 * Nothing else in the codebase is allowed to hard-code a handling value.
 *
 * Units are SI unless a name says otherwise:
 *   distance m, speed m/s, mass kg, force N, angle rad, time s.
 * Speeds that are easier to reason about in km/h are written as KMH(x).
 */

export const KMH = (kmh: number) => kmh / 3.6;
export const MS_TO_KMH = 3.6;
export const DEG = (deg: number) => (deg * Math.PI) / 180;

export const tuning = {
  sim: {
    /** Physics runs at a fixed rate; rendering interpolates between states. */
    hz: 120,
    /** Guard against the spiral of death after a tab stall. */
    maxStepsPerFrame: 8,
  },

  chassis: {
    mass: 1560,
    /** Yaw inertia. Lower = the car rotates more eagerly. */
    inertia: 2050,
    /** Distance from centre of mass to each axle. */
    frontAxle: 1.33,
    rearAxle: 1.33,
    trackWidth: 1.57,
    /** Collision capsule half-extents used against the barriers. */
    halfLength: 2.30,
    halfWidth: 0.89,
    rideHeight: 0.0,
    /** Centre of mass height, drives weight transfer. */
    comHeight: 0.46,
  },

  engine: {
    /** Peak longitudinal acceleration at a standstill, m/s^2. */
    accelForce: 8.62,
    /** Asymptotic top speed with the throttle pinned. */
    maxSpeed: KMH(292),
    nitroMaxSpeed: KMH(344),
    /** Extra acceleration multiplier while nitro is held. */
    nitroAccelMul: 1.55,
    /** Shape of the power falloff: accel = accelForce * (1 - (v/vmax)^p). */
    powerFalloff: 2.6,
    reverseMaxSpeed: KMH(45),
    reverseAccelMul: 0.45,
    /** Deceleration from the brake pedal. */
    brakeDecel: 13.2,
    /** Coasting deceleration with no throttle and no brake. */
    engineBrake: 3.4,
    /** Rolling resistance, proportional to speed. */
    rollingResistance: 0.012,
    /** Longitudinal deceleration added while the handbrake is held. */
    handbrakeDecel: 9.0,
    /** Brief torque cut on an upshift, purely for character. */
    shiftCutTime: 0.07,
    shiftCutMul: 0.55,
  },

  gearbox: {
    /** Display/audio only — drive force comes from the curve above. */
    ratios: [0.0, 0.082, 0.148, 0.232, 0.345, 0.49, 0.68, 1.0],
    idleRpm: 950,
    maxRpm: 8200,
    shiftUpRpm: 7600,
    shiftDownRpm: 3100,
  },

  steering: {
    /** Maximum road-wheel angle at a crawl and at top speed. */
    maxAngleLowSpeed: DEG(32),
    maxAngleHighSpeed: DEG(6),
    /** Speed at which the high-speed limit is fully reached. */
    falloffSpeed: KMH(240),
    /** Curve of the falloff. >1 keeps more angle through the midrange. */
    falloffExponent: 0.85,
    /** Seconds from centre to full lock, and back to centre. */
    attackTime: 0.15,
    releaseTime: 0.1,
    /** Extra lock allowed while the car is already sideways. */
    counterSteerBonus: DEG(9),
    /** How strongly the car self-centres out of a slide. 0 = off. */
    counterSteerAssist: 0.35,
  },

  grip: {
    /** Peak lateral force per axle as a multiple of its static load (g), dry. */
    frontPeak: 1.62,
    rearPeak: 1.58,
    /**
     * Surface multiplier on both peaks. The art direction calls for a
     * post-rain road at 0.68 of dry grip; that is what this is, kept separate
     * so a dry or damp variant is one number rather than a re-tune.
     */
    surfaceGrip: 0.68,
    /**
     * Drag on sideways velocity, 1/s. A car travelling broadside has enormous
     * drag, and without this a big slide has nothing bleeding it off: the
     * lateral velocity just climbs until it hits the safety clamp and the car
     * never recovers from a spin.
     */
    lateralDrag: 0.85,
    /** Slip angle at which an axle reaches peak grip. */
    frontPeakSlip: DEG(8.5),
    rearPeakSlip: DEG(10.0),
    /** Grip retained once an axle is well past peak slip (0..1). */
    frontFalloff: 0.74,
    rearFalloff: 0.70,
    /** Rear grip multiplier while the handbrake is held. */
    handbrakeRearMul: 0.3,
    /** Rear grip multiplier at full throttle in a slide (power oversteer). */
    throttleRearMul: 0.78,
    /** Seconds for an unloaded rear axle to recover full grip. */
    recoveryTime: 0.55,
    /** Longitudinal load transfer scaling under accel/braking. */
    loadTransfer: 0.38,
    /** Below this speed the bicycle model is blended out to a kinematic one. */
    lowSpeedBlend: KMH(14),
  },

  drift: {
    /** Slip angle at which a drift is considered to have started. */
    minAngle: DEG(12),
    /** Beyond this the car is spinning, not drifting. */
    maxAngle: DEG(72),
    /** Nitro gained per second of clean drift. */
    nitroPerSecond: 0.16,
    /** Nitro gained per near miss. */
    nitroPerNearMiss: 0.1,
  },

  nitro: {
    capacity: 1.0,
    drainPerSecond: 0.34,
    /** Nitro will not engage below this charge. */
    minToEngage: 0.08,
    /** Seconds for the boost to spool in and out. */
    spoolUp: 0.25,
    spoolDown: 0.5,
  },

  collision: {
    /** How much speed survives a dead-on impact (0..1). */
    headOnSpeedKeep: 0.18,
    /** How much speed survives a grazing impact (0..1). */
    grazeSpeedKeep: 0.94,
    /** Bounce away from the wall. Kept low so the car never pinballs. */
    restitution: 0.12,
    /** Push the car this far clear of the wall to stop it sticking. */
    separationBias: 0.015,
    /** Yaw kick when a corner of the car catches a barrier. */
    yawScrub: 0.45,
  },

  body: {
    /** Visual-only chassis motion. None of this feeds back into physics. */
    rollPerG: DEG(4.6),
    pitchPerG: DEG(1.9),
    squatPerG: 0.035,
    /** Spring response of the body relative to the chassis. */
    frequency: 2.6,
    damping: 0.72,
    /** Suspension travel shown at the wheels. */
    wheelTravel: 0.09,
  },

  camera: {
    /** Chase camera rig, in car-local metres. */
    distance: 7.4,
    height: 2.62,
    lookAhead: 7.0,
    lookHeight: 0.95,
    /** Extra distance at top speed. */
    speedPullback: 2.1,
    /** Position/rotation lag. Higher = snappier. */
    positionLag: 7.5,
    rotationLag: 5.2,
    /** How far the camera turns into the direction of travel (0..1). */
    slipLook: 0.55,
    fovBase: 60,
    fovMax: 80,
    fovLag: 3.0,
    shakeNitro: 0.085,
    shakeSpeed: 0.03,
    /** Hood camera offset in car-local metres. */
    hoodOffset: [0, 1.26, 0.18] as [number, number, number],
    hoodFovBase: 68,
    hoodFovMax: 88,
  },

  input: {
    /** Gamepad stick deadzone. */
    deadzone: 0.14,
    /** Analogue triggers below this read as released. */
    triggerThreshold: 0.08,
  },
};

export type Tuning = typeof tuning;

/** Mutable working copy — the live tuning panel writes into this. */
export const live: Tuning = structuredClone(tuning);

export function resetTuning(): void {
  const fresh = structuredClone(tuning);
  for (const key of Object.keys(fresh) as (keyof Tuning)[]) {
    Object.assign(live[key] as object, fresh[key] as object);
  }
}
