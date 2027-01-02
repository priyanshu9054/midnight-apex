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
    maxStepsPerFrame: 30,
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

  /** Scales applied on top of each car's own numbers in src/car/specs.ts. */
  engine: {
    powerScale: 1.0,
    /** Share of crank torque that reaches the tyres. */
    driveline: 0.86,
    /** Torque multiplier while nitro is held. */
    nitroTorque: 1.7,
    dragScale: 0.98,
    /** Downforce area, m². Keeps the cars planted on the fast sections. */
    liftArea: 0.55,
    /** Reference speeds for the camera and the reverse gear. */
    maxSpeed: KMH(260),
    nitroMaxSpeed: KMH(320),
    reverseMaxSpeed: KMH(45),
    /** Deceleration the brakes ask for at full pedal. The tyres decide what they get. */
    brakeDecel: 14.5,
    /** Closed-throttle drag, as a multiple of a typical six-cylinder. */
    engineBrake: 1.0,
    /** Rolling resistance as a fraction of weight. */
    rollingResistance: 0.014,
    /** Torque cut during a gear change. */
    shiftCutTime: 0.13,
    shiftCutMul: 0.12,
  },

  steering: {
    /** Maximum road-wheel angle at a crawl and at top speed. */
    maxAngleLowSpeed: DEG(32),
    maxAngleHighSpeed: DEG(6),
    /** Speed at which the high-speed limit is fully reached. */
    falloffSpeed: KMH(240),
    /** Curve of the falloff. >1 keeps more angle through the midrange. */
    falloffExponent: 0.85,
    /** Seconds from centre to full lock: at a crawl, and at speed, where a quick wheel makes the car dart. */
    attackTime: 0.16,
    attackTimeFast: 0.32,
    /** Seconds back to centre. */
    releaseTime: 0.14,
    /** Front slip the wheel may ask for, as a share of the angle where the tyres grip best. */
    usefulSlip: 1.05,
    /** Drive held back while a tyre is busy cornering, so the car turns instead of ploughing on. */
    cornerFirst: 0.55,
    /** Extra lock allowed while the car is already sideways. */
    counterSteerBonus: DEG(9),
    /** Share of each tyre's grip the brakes may use while the wheel is turned. The rest keeps the car turning. */
    brakeTurn: 0.6,
    /** Largest angle between the nose and the car's path while gripping, for driven front wheels and without. */
    slipLimit: DEG(5.5),
    slipLimitRear: DEG(7.5),
    /** How eagerly the nose goes to that angle, 1/s, and how firmly it is held to it, 1/s. */
    noseLead: 2.6,
    noseDamping: 24,
    /** Share of the front grip that pulls a drifting car round the bend with the wheel let go. */
    driftPull: 0.7,
    /** How fast a released car comes back into line, and how little it overshoots, 1/s. */
    selfAlign: 6.0,
    settle: 14,
  },

  grip: {
    /** The road is wet. A dry variant is this one number, not a re-tune. */
    surfaceGrip: 0.72,
    /** Friction lost as a tyre is loaded beyond its static share. */
    loadSensitivity: 0.10,
    /** Drag on sideways velocity, 1/s. Bleeds off a slide that would otherwise never end. */
    lateralDrag: 0.10,
    /** Slip angle at peak grip. The rear must peak first or the car wanders at speed. */
    frontPeakSlip: DEG(8.4),
    rearPeakSlip: DEG(7.0),
    /** Grip retained once an axle is well past peak slip (0..1). */
    frontFalloff: 0.80,
    rearFalloff: 0.76,
    /** Grip of a spinning or locked tyre along its own direction. */
    slideGrip: 0.84,
    /** How much driving and braking steal from cornering. 1 is a full friction circle. */
    combinedSlip: 0.86,
    /** Rear cornering grip while the handbrake is held. */
    handbrakeRearMul: 0.34,
    /** Seconds for a released rear axle to recover full grip. */
    recoveryTime: 0.6,
    /** Below this speed the slip model is blended out to simple geometry. */
    lowSpeedBlend: KMH(14),
  },

  /**
   * A drift starts with the handbrake in a turn and lasts while the throttle and the wheel keep it balanced:
   * into the turn opens the angle, against it closes the angle, and left alone it drifts away from the balance.
   */
  drift: {
    /** Slowest speed a drift can start at. */
    minSpeed: KMH(40),
    /** Angle from which points count, below which the tyres grip again, and past which the car spins. */
    minAngle: DEG(12),
    endAngle: DEG(7),
    maxAngle: DEG(60),
    /** The best angles, worth full points and nitro. */
    sweetFrom: DEG(22),
    sweetTo: DEG(42),
    /** The one angle where the car is in balance, and how eagerly it leaves it, 1/s. */
    balance: DEG(30),
    instability: 1.0,
    /** How fast the wheel opens and closes the angle, rad/s. */
    steerIn: 0.40,
    steerOut: 0.8,
    /** What full throttle adds to the angle and lifting off takes away, rad/s. */
    power: 0.09,
    lift: 1.3,
    /** How hard the handbrake throws the back out, rad/s. */
    kick: 1.8,
    /** Cornering grip at a shallow and at a deep angle, as shares of normal: a small angle runs wide, a big one cuts in. */
    gripWide: 0.72,
    gripTight: 1.34,
    /** Engine power that reaches the road in a drift, as a share of normal. */
    drive: 0.62,
    /** How quickly the car follows all of that, 1/s. */
    response: 9,
    /** Seconds the car goes round after a spin starts. */
    spinTime: 1.0,
    /** Seconds of grip allowed between two drifts of one chain. */
    linkTime: 1.1,
    /** Nitro gained per second at the best angles, and per near miss. */
    nitroPerSecond: 0.2,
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
    /** Share of air drag removed when tucked in behind another car. */
    slipstream: 0.42,
  },

  collision: {
    /** Speed rubbed off along a wall, as a share of how hard the car leans on it. */
    wallFriction: 0.32,
    /** Bounce away from the wall. Kept low so the car never pinballs. */
    restitution: 0.12,
    /** Push the car this far clear of the wall to stop it sticking. */
    separationBias: 0.015,
    /** Yaw kick when a corner of the car catches a barrier. */
    yawScrub: 0.45,
    /** Turns the nose along the wall after a hit, rad/s. */
    wallAlign: 1.7,
  },

  body: {
    /** Spring rate relative to each car's own ride frequency. */
    stiffness: 1.0,
    /** Damping ratios for a wheel moving up and coming back down. */
    bump: 0.42,
    rebound: 0.72,
    antiRoll: 0.55,
    /** Road unevenness in metres, on tarmac and off it. */
    roadBumps: 0.0035,
    vergeBumps: 0.016,
    /** How much the visible lean exaggerates the real one. */
    rollScale: 1.35,
    pitchScale: 1.45,
    /** Suspension travel shown at the wheels. */
    wheelTravel: 0.085,
  },

  camera: {
    /** Chase camera rig, in car-local metres. */
    distance: 5.95,
    height: 1.56,
    lookAhead: 7.0,
    lookHeight: 1.06,
    /** Extra distance at top speed. */
    speedPullback: 1.15,
    /** Metres the camera falls back per m/s² of acceleration. */
    accelLag: 0.055,
    /** Camera roll in a full slide, radians. */
    driftTilt: 0.075,
    /** Position/rotation lag. Higher = snappier. */
    positionLag: 7.5,
    rotationLag: 5.2,
    /** How far the camera turns into the direction of travel (0..1). */
    slipLook: 0.55,
    fovBase: 49,
    fovMax: 88,
    fovLag: 3.0,
    /** The jolt as the nitro opens: metres the camera is left behind, and degrees the view widens. */
    kickBack: 0.62,
    kickFov: 5.5,
    /** How much the view trembles, from 0: under nitro, at top speed and on loose ground. Felt rather than seen. */
    shakeNitro: 0.030,
    shakeSpeed: 0.026,
    shakeRough: 0.025,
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
