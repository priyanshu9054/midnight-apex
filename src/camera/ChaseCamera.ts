import * as THREE from 'three';
import { live } from '../config/tuning';
import type { CarSnapshot } from '../car/CarPhysics';
import { clamp01, damp, dampAngle, lerp } from '../util/math';

export type CameraMode = 'chase' | 'hood';

/**
 * Chase rig with deliberate lag. The look direction is blended between where
 * the car points and where it is actually travelling, so the camera turns into
 * a corner and keeps looking down the road through a drift.
 */
export class ChaseCamera {
  mode: CameraMode = 'chase';

  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private yaw = 0;
  private fov = live.camera.fovBase;
  private shake = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  toggle(): CameraMode {
    this.mode = this.mode === 'chase' ? 'hood' : 'chase';
    return this.mode;
  }

  reset(snapshot: CarSnapshot): void {
    this.yaw = snapshot.yaw;
    this.pos.set(snapshot.x, 2, snapshot.z);
    this.look.set(snapshot.x, 1, snapshot.z);
    this.fov = live.camera.fovBase;
  }

  update(dt: number, s: CarSnapshot, slipAngle: number, nitroBlend: number, impact: number): void {
    const c = live.camera;
    const speedT = clamp01(s.speed / live.engine.maxSpeed);

    if (this.mode === 'hood') {
      this.updateHood(dt, s, speedT, nitroBlend, impact);
      return;
    }

    // Turn the rig into the direction of travel, not just the car's heading.
    const travelYaw = s.yaw + slipAngle * c.slipLook;
    this.yaw = dampAngle(this.yaw, travelYaw, c.rotationLag, dt);

    const dist = c.distance + c.speedPullback * speedT;
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);

    this.tmp.set(s.x - sy * dist, c.height + s.heave * 0.5, s.z - cy * dist);
    const posRate = c.positionLag * (1 + speedT * 0.4);
    this.pos.x = damp(this.pos.x, this.tmp.x, posRate, dt);
    this.pos.y = damp(this.pos.y, this.tmp.y, posRate * 1.5, dt);
    this.pos.z = damp(this.pos.z, this.tmp.z, posRate, dt);

    // Look at a point ahead of the car along the travel direction.
    const lsy = Math.sin(this.yaw);
    const lcy = Math.cos(this.yaw);
    this.tmp.set(s.x + lsy * c.lookAhead, c.lookHeight, s.z + lcy * c.lookAhead);
    this.look.lerp(this.tmp, 1 - Math.exp(-c.rotationLag * 1.6 * dt));

    this.applyShake(dt, speedT, nitroBlend, impact);

    this.camera.position.copy(this.pos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.look);
    // A touch of camera roll sells the cornering load.
    this.camera.rotateZ(s.roll * 0.35);

    this.setFov(dt, lerp(c.fovBase, c.fovMax, easeFov(speedT, nitroBlend)));
  }

  private updateHood(
    dt: number,
    s: CarSnapshot,
    speedT: number,
    nitroBlend: number,
    impact: number,
  ): void {
    const c = live.camera;
    const sy = Math.sin(s.yaw);
    const cy = Math.cos(s.yaw);
    const [ox, oy, oz] = c.hoodOffset;

    this.pos.set(s.x + sy * oz + cy * ox, oy + s.heave, s.z + cy * oz - sy * ox);
    this.yaw = s.yaw;

    this.tmp.set(s.x + sy * 30, oy + s.pitch * 14, s.z + cy * 30);
    this.look.lerp(this.tmp, 1 - Math.exp(-18 * dt));

    this.applyShake(dt, speedT, nitroBlend, impact);

    this.camera.position.copy(this.pos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.look);
    this.camera.rotateZ(s.roll * 0.9);
    this.setFov(dt, lerp(c.hoodFovBase, c.hoodFovMax, easeFov(speedT, nitroBlend)));
  }

  private applyShake(dt: number, speedT: number, nitroBlend: number, impact: number): void {
    const c = live.camera;
    const target = c.shakeNitro * nitroBlend + c.shakeSpeed * speedT * speedT + impact * 0.35;
    this.shake = damp(this.shake, target, 12, dt);
    if (this.shake < 1e-4) return;
    const t = performance.now() * 0.001;
    this.pos.x += Math.sin(t * 47.3) * this.shake;
    this.pos.y += Math.sin(t * 61.7) * this.shake * 0.7;
    this.pos.z += Math.sin(t * 53.1) * this.shake;
  }

  private setFov(dt: number, target: number): void {
    this.fov = damp(this.fov, target, live.camera.fovLag, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }
}

/** FOV ramps late so the sense of speed arrives with the top end. */
function easeFov(speedT: number, nitroBlend: number): number {
  return clamp01(speedT * speedT * 0.9 + nitroBlend * 0.35);
}
