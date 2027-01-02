import * as THREE from 'three';
import { live } from '../config/tuning';
import type { CarSnapshot } from '../car/CarPhysics';
import { eyesOf } from '../car/garage';
import { clamp, clamp01, damp, dampAngle, lerp, smoothstep } from '../util/math';

const modes = ['chase', 'hood', 'bumper', 'cockpit'] as const;
/** Metres of air the camera keeps between itself and a wall. */
const MARGIN = .55;
export type CameraMode = typeof modes[number];

export interface CameraState {
  slipAngle: number;
  nitro: number;
  impact: number;
  /** Forward acceleration in m/s². Pushes the camera back and pulls it in under braking. */
  aLong: number;
  /** 0 on tarmac to 1 on grass: loose ground makes the view tremble a little. */
  rough: number;
}

/**
 * Chase rig with deliberate lag. The look direction is blended between where
 * the car points and where it is actually travelling, so the camera turns into
 * a corner and keeps looking down the road through a drift.
 */
export class ChaseCamera {
  mode: CameraMode = 'chase';
  /** Where the onboard cameras sit in the car being driven. */
  eyes = eyesOf('r34');

  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private yaw = 0;
  private fov = live.camera.fovBase;
  private shake = 0;
  private knock = 0;
  /** Impact as it was a frame ago. */
  private felt = 0;
  /** Lie of the land under the camera, smoothed. */
  readonly land = { set: false, height: 0, target: 0, pitch: 0 };
  private stretch = 0;
  /** Share of the way from the car to where the camera wants to be that it may use. 1 in the open. */
  private room = 1;
  /** Finds walls between two points, at the height of the road the car is on. */
  sight?: (ax: number, az: number, bx: number, bz: number) => number;
  private tilt = 0;
  private time = 0;
  /** How far the view is thrown back right now, 0 to 1, how long ago that began and how hard it was. */
  private kick = 0;
  private sinceKick = 9;
  private kickShare = 0;
  private boosted = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  toggle(): CameraMode {
    this.velocity.set(0, 0, 0);
    this.mode = modes[(modes.indexOf(this.mode) + 1) % modes.length];
    return this.mode;
  }

  /** Throw the view back for a moment: the nitro opening, or the lights going green. */
  jolt(share: number): void {
    this.sinceKick = 0;
    this.kickShare = share;
  }

  reset(snapshot: CarSnapshot): void {
    this.leaving = false;
    this.sinceKick = 9;
    this.kick = this.boosted = 0;
    this.velocity.set(0, 0, 0);
    this.yaw = snapshot.yaw;
    this.room = 1;
    this.stretch = this.tilt = this.knock = this.shake = this.felt = 0;
    this.land.set = false;
    const { distance, height, lookAhead, lookHeight } = live.camera;
    const sx = Math.sin(this.yaw);
    const sz = Math.cos(this.yaw);
    this.pos.set(snapshot.x - sx * distance, height, snapshot.z - sz * distance);
    this.look.set(snapshot.x + sx * lookAhead, lookHeight, snapshot.z + sz * lookAhead);
    this.fov = live.camera.fovBase;
  }

  update(dt: number, s: CarSnapshot, state: CameraState): void {
    const c = live.camera;
    const speedT = clamp01(s.speed / live.engine.maxSpeed);
    this.time += dt;
    // Only a fresh blow rocks the view. Leaning on a wall or a rival for a while does not keep it rocking.
    this.knock = Math.max(damp(this.knock, 0, 6, dt), state.impact > this.felt + .05 ? state.impact : 0);
    this.felt = state.impact;
    this.tilt = damp(this.tilt, s.roll * .35 + Math.sin(state.slipAngle) * c.driftTilt, 5, dt);
    // The bottle opens: thrown back in a tenth of a second, and caught again over the next one.
    if (state.nitro > .02 && this.boosted <= .02 && this.sinceKick > .9) this.jolt(1);
    this.boosted = state.nitro;
    this.sinceKick += dt;
    this.kick = this.kickShare * smoothstep(0, .13, this.sinceKick) * (1 - smoothstep(.22, 1.05, this.sinceKick));

    if (this.mode !== 'chase') {
      this.updateOnboard(dt, s, speedT, state);
      return;
    }

    // Turn the rig into the direction of travel, not just the car's heading.
    const travelYaw = s.yaw + state.slipAngle * c.slipLook;
    this.yaw = dampAngle(this.yaw, travelYaw, c.rotationLag, dt);

    // Weight on the camera: it falls behind under power and closes up under the brakes.
    const pull = clamp(state.aLong * c.accelLag, -.75, .7) + state.nitro * .55;
    this.stretch = damp(this.stretch, pull, state.nitro > .1 ? 5 : 3.2, dt);
    const dist = c.distance + c.speedPullback * speedT + this.stretch + this.kick * c.kickBack;
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);

    this.tmp.set(s.x - sy * dist, c.height - .16 * speedT + s.heave * 0.5, s.z - cy * dist);
    // Analytic critically damped spring with forward velocity compensation.
    const omega = c.positionLag * 2.5;
    const decay = Math.exp(-omega * dt);
    for (const axis of ['x', 'y', 'z'] as const) {
      const motion = axis === 'y' ? 0 : (axis === 'x' ? sy : cy) * s.speed;
      const error = this.pos[axis] - this.tmp[axis] + motion * dt;
      const impulse = this.velocity[axis] - motion + omega * error;
      this.pos[axis] = this.tmp[axis] + (error + impulse * dt) * decay;
      this.velocity[axis] = motion + (this.velocity[axis] - motion - omega * impulse * dt) * decay;
    }

    // Look at a point ahead of the car along the travel direction.
    this.tmp.set(s.x + sy * c.lookAhead, c.lookHeight, s.z + cy * c.lookAhead);
    this.look.lerp(this.tmp, 1 - Math.exp(-c.rotationLag * 1.6 * dt));

    this.camera.position.copy(this.pos);
    this.makeRoom(dt, s);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.look);
    // A touch of camera roll sells the cornering load.
    this.camera.rotateZ(this.tilt);
    this.applyShake(dt, speedT, state, 1);

    this.setFov(dt, lerp(c.fovBase, c.fovMax, easeFov(speedT, state.nitro)));
  }

  /** How far along the line from the car to this point the camera may stand, clear of any wall by a hand's width or two. */
  private clear(s: CarSnapshot, x: number, z: number): number {
    const length = Math.hypot(x - s.x, z - s.z);
    if (!this.sight || length < .5) return 1;
    // Looking a little further than the camera stands finds a wall it is about to touch.
    const reach = (length + MARGIN) / length;
    return clamp01(this.sight(s.x, s.z, s.x + (x - s.x) * reach, s.z + (z - s.z) * reach) * reach - MARGIN / length);
  }

  /**
   * Where a wall, a pillar or a trunk comes between the camera and the car, close up and rise a little, as a
   * cameraman would. In at once, out again slowly, so the view never bounces off a row of them.
   */
  private makeRoom(dt: number, s: CarSnapshot): void {
    const p = this.camera.position, dx = p.x - s.x, dz = p.z - s.z;
    const straight = this.clear(s, p.x, p.z);
    // Glances to either side see a wall coming before it is in the way.
    const sides = Math.min(...[-.24, .24].map(a => this.clear(s, s.x + dx * Math.cos(a) + dz * Math.sin(a), s.z + dz * Math.cos(a) - dx * Math.sin(a))));
    const free = Math.min(straight, lerp(straight, sides, .6));
    // Never faster than a quick step, so a trunk flying past nudges the view instead of snapping it.
    this.room = free < this.room ? Math.max(damp(this.room, free, 15, dt), this.room - 2.1 * dt) : damp(this.room, free, 2.4, dt);
    const share = Math.max(this.room, 1.9 / Math.max(2, Math.hypot(dx, dz)));
    if (share > .995) return;
    p.x = s.x + dx * share;
    p.z = s.z + dz * share;
    p.y += (1 - share) * .85;
  }

  /**
   * The walk around the grid before the lights: low past the player's nose,
   * along the front row at wheel height, then up and over into the chase view.
   * `t` runs 0 to 1.
   */
  introduction(s: CarSnapshot, t: number, duel = false, scene = '', crossing?: number): void {
    const c = live.camera;
    const put = (x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number, roll = 0) => {
      const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      const px = s.x + x * cos + z * sin, pz = s.z - x * sin + z * cos, free = this.clear(s, px, pz);
      this.camera.position.set(s.x + (px - s.x) * free, y, s.z + (pz - s.z) * free);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(s.x + tx * cos + tz * sin, ty, s.z - tx * sin + tz * cos);
      this.camera.rotateZ(roll);
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    };
    if (crossing && t >= .34 && t < .66) {
      // Seen from the stopping lane, the first engine passes behind the falling signals.
      const k = smoothstep(.34,.66,t);
      put(7.8-s.x,lerp(1.35,2.1,k),crossing-25,lerp(-5,7,k)-s.x,2.4,crossing,48);
    } else if (scene === 'street' && t < .34 && !duel) {
      // Looking down the rows of cars before cutting to wheel height.
      const k = smoothstep(0,.34,t);
      put(lerp(6.8,4.5,k),lerp(4.85,2.35,k),lerp(-22,-11,k),0,1.2,8,53);
    } else if (duel && t < .66) {
      // Both cars share the line. Track across their noses, then pull back behind the exhausts.
      if (t < .34) {
        const k = smoothstep(0, .34, t);
        put(lerp(1.1, 3.3, k), .63, 5.5, lerp(1.9, 2.5, k), .72, .9, 58);
      } else {
        const k = smoothstep(.34, .66, t);
        put(2.2, lerp(.42, 1.15, k), lerp(-4.8, -7, k), 2.2, .72, -.8, 54);
      }
    } else if (t < .34) {
      const k = smoothstep(-.1, 1.1, t / .34);
      put(lerp(-2.9, -1.5, k), lerp(.42, .62, k), lerp(4.4, 4.9, k), lerp(.2, -.1, k), .62, lerp(1.1, .4, k), 38, lerp(.05, .02, k));
    } else if (t < .66) {
      const k = smoothstep(-.1, 1.1, (t - .34) / .32);
      put(lerp(7.1, -5.7, k), .55, lerp(-2.4, -1.5, k), lerp(4.6, -4.4, k), .72, 5.2, 46);
    } else {
      const k = smoothstep(0, 1, (t - .66) / .34);
      const h = lerp(4.9, c.height, k);
      put(lerp(3.2, 0, k), h, lerp(-10.5, -c.distance, k), 0, lerp(1.6, c.lookHeight, k), c.lookAhead, lerp(58, c.fovBase, k));
    }
  }

  /** A wreck: the camera stops following where it is, rises a little and looks after the car as it goes. `time` is since it happened. */
  watch(dt: number, s: CarSnapshot, time: number): void {
    const { position } = this.camera;
    if (!this.leaving) {
      this.leaving = true;
      this.pos.copy(position);
      this.velocity.set(Math.sin(s.yaw), .25, Math.cos(s.yaw)).multiplyScalar(Math.min(16, s.speed * .55));
      this.camera.getWorldDirection(this.look).multiplyScalar(8).add(position);
    }
    this.velocity.multiplyScalar(Math.exp(-2.4 * dt));
    this.pos.addScaledVector(this.velocity, dt);
    this.pos.y += dt * 1.1 * Math.exp(-time * .5);
    position.copy(this.pos);
    this.tmp.set(s.x, s.y + .7, s.z);
    this.look.lerp(this.tmp, 1 - Math.exp(-9 * dt));
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.look);
    const far = position.distanceTo(this.tmp);
    this.setFov(dt, lerp(62, 26, smoothstep(9, 70, far)));
  }
  private leaving = false;

  /** Slow orbit behind the results sheet. */
  celebrate(dt: number, s: CarSnapshot, time: number): void {
    const a = s.yaw + 2.5 + time * .16, want = 5.6 + Math.sin(time * .21) * .7;
    const ways = [-.35, 0, .35].map(d => this.clear(s, s.x + Math.sin(a + d) * want, s.z + Math.cos(a + d) * want));
    this.room = damp(this.room, Math.min(...ways), 1.6, dt);
    const r = want * Math.max(.42, Math.min(this.room, ways[1] + .03));
    this.camera.position.set(s.x + Math.sin(a) * r, 1.05 + .35 * Math.sin(time * .17) + (1 - r / want) * .9, s.z + Math.cos(a) * r);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(s.x, .72, s.z);
    this.camera.fov = 46;
    this.camera.updateProjectionMatrix();
  }

  private updateOnboard(dt: number, s: CarSnapshot, speedT: number, state: CameraState): void {
    const c = live.camera;
    const sy = Math.sin(s.yaw);
    const cy = Math.cos(s.yaw);
    const [ox, oy, oz] = this.eyes[this.mode as keyof typeof this.eyes];
    // The driver's head sways against the car; a camera bolted to the bumper does not.
    const sway = this.mode === 'cockpit' ? 1 : 0;
    this.stretch = damp(this.stretch, clamp(-state.aLong * .006, -.06, .07) * sway, 6, dt);
    this.pos.set(s.x + sy * (oz + this.stretch) + cy * ox, oy + s.heave, s.z + cy * (oz + this.stretch) - sy * ox);
    this.yaw = s.yaw;

    const aim = s.yaw + s.steerAngle * .22 * sway + state.slipAngle * .25;
    this.tmp.set(this.pos.x + Math.sin(aim) * 30, oy + s.heave - (s.pitch * 9 + .55), this.pos.z + Math.cos(aim) * 30);
    if (this.look.distanceTo(this.tmp) > 20) this.look.copy(this.tmp);
    this.look.lerp(this.tmp, 1 - Math.exp(-18 * dt));

    this.camera.position.copy(this.pos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.look);
    this.camera.rotateZ(s.roll * 0.9 + this.tilt * .4);
    this.applyShake(dt, speedT, state, .45);
    this.setFov(dt, lerp(c.hoodFovBase, c.hoodFovMax, easeFov(speedT, state.nitro)));
  }

  /** Small rotations read as vibration without the car sliding about in frame. */
  private applyShake(dt: number, speedT: number, state: CameraState, scale: number): void {
    const c = live.camera;
    const target = c.shakeNitro * state.nitro + c.shakeSpeed * speedT ** 2.4 + c.shakeRough * state.rough * clamp01(speedT * 3);
    this.shake = damp(this.shake, target, 10, dt);
    const t = this.time, k = this.shake * scale, hit = this.knock * this.knock * scale;
    if (k + hit < 1e-4) return;
    const n = (f: number, p: number) => Math.sin(t * f + p) * .6 + Math.sin(t * f * 1.73 + p * 2.1) * .4;
    this.camera.rotateX(n(31, 0) * k * .075 + n(21, 1) * hit * .018);
    this.camera.rotateY(n(26, 2) * k * .05 + n(17, 4) * hit * .018);
    this.camera.rotateZ(n(22, 5) * k * .04 + n(14, 3) * hit * .022);
    this.camera.position.y += n(34, 1) * k * .10 + n(23, 2) * hit * .05;
  }

  /**
   * Lift and tip the view with the land. `height` is under the camera and `pitch` under the car. The slope the car is
   * already climbing is followed exactly; whatever comes as a surprise, such as a verge or a bump, is eased into.
   */
  settle(dt: number, height: number, pitch: number, speed: number): void {
    const l = this.land;
    if (!l.set) { l.set = true; l.target = l.height = height; l.pitch = pitch; }
    const surprise = height - l.target + Math.tan(pitch) * speed * dt;
    l.height = height + (l.height - l.target - surprise) * Math.exp(-9 * dt);
    l.target = height;
    l.pitch = damp(l.pitch, pitch, 7, dt);
    this.camera.position.y += l.height;
    this.camera.rotateX(l.pitch);
  }

  private setFov(dt: number, target: number): void {
    this.fov = damp(this.fov, target, live.camera.fovLag, dt);
    const wide = this.fov + this.kick * live.camera.kickFov;
    if (Math.abs(this.camera.fov - wide) > 0.01) {
      this.camera.fov = wide;
      this.camera.updateProjectionMatrix();
    }
  }
}

/** FOV ramps late so the sense of speed arrives with the top end. */
function easeFov(speedT: number, nitroBlend: number): number {
  return clamp01(Math.pow(speedT, 1.6) * .82 + nitroBlend * 0.32);
}
