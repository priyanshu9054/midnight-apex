import * as THREE from 'three';
import { clamp, clamp01, damp, lerp } from '../util/math';
import type { CarPhysics } from './CarPhysics';

const DENTS = 8;
/** How deep the worst dent gets, in metres. Deeper, and the cabin behind the panel would show through. */
const DEEPEST = .085;

/** Read by the paint and lamp shaders of one car. */
export interface WearUniforms {
  /** Place on the body and depth of each dent. */
  uDent: { value: THREE.Vector4[] };
  /** Brightness of each lamp: head left, head right, tail left, tail right. */
  uLamps: { value: THREE.Vector4 };
}

export const DENT_GLSL = `
  uniform vec4 uDent[${DENTS}];
  /** Push the skin in where it was hit, crumpled rather than smooth. Returns how battered the place is. */
  float dent(inout vec3 at, inout vec3 n) {
    float worst = 0.;
    for (int i = 0; i < ${DENTS}; i++) {
      vec4 d = uDent[i];
      if (d.w <= 0.) continue;
      float reach = .30 + d.w * 4.6, away = length((at - d.xyz) * vec3(1., .85, 1.)) / reach;
      if (away >= 1.) continue;
      float k = 1. - away * away; k *= k;
      vec2 end = vec2(d.x / .88, d.z / 2.15); end *= abs(end) * abs(end);
      vec3 push = -normalize(vec3(end.x, .08, end.y));
      float crease = sin(at.z * 23. + d.z * 9. + at.y * 11.) * sin(at.y * 31. + at.x * 17. + d.x * 5.);
      at += push * d.w * k * (.78 + .42 * crease);
      n = normalize(n + k * (d.w * 11.) * (push * .25 + vec3(cos(at.x * 29. + at.y * 13.), sin(at.y * 27. + at.z * 9.), cos(at.z * 25.)) * .55));
      worst = max(worst, k * min(1., d.w * 20.));
    }
    return worst;
  }`;

/**
 * What a race does to one car: dents where it was hit, lamps that flicker and die, and brakes that glow.
 * It follows the car's own physics and is only ever looked at, so a battered car drives like a fresh one.
 */
export class Damage {
  readonly uniforms: WearUniforms = {
    uDent: { value: Array.from({ length: DENTS }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uLamps: { value: new THREE.Vector4(1, 1, 1, 1) },
  };
  /** Heat of the front and rear discs, 0 cold to 1 orange. */
  readonly heat = [0, 0];
  /** Set for one frame when something broke: the lamp's place on the body. */
  shattered?: THREE.Vector3;
  private seen = 0;
  /** Knocks each corner's lamp has had, and the seconds since it gave out. */
  private readonly worn = [0, 0, 0, 0];
  private readonly out = [-1, -1, -1, -1];
  private time = Math.random() * 50;

  follow(dt: number, car: CarPhysics, brake: number): void {
    this.time += dt;
    this.shattered = undefined;
    const { blow } = car;
    if (blow.count !== this.seen) {
      if (blow.count > this.seen) this.take(blow.x, blow.z, blow.force, blow.wall);
      this.seen = blow.count;
    }
    // ---- discs: a stop from high speed heats them through, and the wind takes it away again
    const work = brake * clamp01((car.speed - 4) / 26) ** 1.2;
    [1, .62].forEach((share, i) => {
      this.heat[i] = clamp01(this.heat[i] + work * share * dt * .95);
      this.heat[i] = damp(this.heat[i], 0, work > .1 ? .06 : .30 + car.speed * .006, dt);
    });
    // ---- a broken lamp stutters for a second or two; some of them never quite go out
    const lamps = this.uniforms.uLamps.value;
    for (let i = 0; i < 4; i++) {
      if (this.out[i] < 0) continue;
      this.out[i] += dt;
      const t = this.out[i], stutter = Math.sin(this.time * 47 + i) * Math.sin(this.time * 31.7 + i * 2.1) > .1 ? 1 : .05;
      const rest = i % 2 ? .03 : (Math.sin(this.time * 2.3 + i) * Math.sin(this.time * 17) > .82 ? .55 : .03);
      lamps.setComponent(i, t < 1.6 ? lerp(stutter, rest, t / 1.6) : rest);
    }
  }

  private take(x: number, z: number, force: number, wall: boolean): void {
    if (force > .2) {
      const list = this.uniforms.uDent.value, depth = clamp((force - .12) * (wall ? .085 : .065), .008, DEEPEST);
      const near = list.find(d => d.w > 0 && Math.hypot(d.x - x, d.z - z) < .5);
      const slot = near ?? list.find(d => d.w <= 0) ?? list.reduce((a, b) => a.w < b.w ? a : b);
      if (near) near.w = Math.min(DEEPEST, near.w + depth * .55);
      else slot.set(x, .46 + Math.random() * .22, z, depth);
    }
    if (Math.abs(z) < 1.45 || force < .22) return;
    const i = (z > 0 ? 0 : 2) + (x > 0 ? 0 : 1);
    this.worn[i] += force * (Math.abs(x) > .3 ? 1 : .6);
    if (this.worn[i] > .85 && this.out[i] < 0) {
      this.out[i] = 0;
      this.shattered = new THREE.Vector3(Math.sign(x) * .62, .66, Math.sign(z) * 2.15);
    }
  }

  /** Straight from the body shop. */
  repair(): void {
    this.uniforms.uDent.value.forEach(d => d.set(0, 0, 0, 0));
    this.uniforms.uLamps.value.set(1, 1, 1, 1);
    this.worn.fill(0);
    this.out.fill(-1);
    this.heat.fill(0);
  }
}
