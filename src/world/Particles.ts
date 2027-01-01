import * as THREE from 'three';
import type { CarPhysics } from '../car/CarPhysics';
import { clamp01 } from '../util/math';
import { streetHeight } from './height';

const SMOKE = 0, SPRAY = 1, SPARK = 2, DUST = 3;
const MARKS = 900;

/**
 * Tyre smoke, road spray, sparks and skid marks for every car near the player.
 * All airborne particles are one instanced draw, all marks another.
 */
export class Particles {
  private readonly max: number;
  private readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly place: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly push: THREE.InstancedBufferAttribute;
  private readonly life: Float32Array;
  private readonly span: Float32Array;
  private readonly vel: Float32Array;
  private readonly kind: Uint8Array;
  private readonly size: Float32Array;
  private next = 0;
  budget: number;
  /** How wet the road is, 0 to 1, and how brightly smoke, dust and spray are lit. */
  wet = 1;
  readonly light = new THREE.Color(1, 1, 1);

  private readonly marks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly markPos: THREE.BufferAttribute;
  private readonly markTint: THREE.BufferAttribute;
  private markAt = 0;
  private readonly trails = new Map<CarPhysics, { x: number; z: number; on: boolean }[]>();
  private readonly owed = new Map<CarPhysics, number>();

  constructor(scene: THREE.Scene, max = 420) {
    this.max = this.budget = max;
    this.life = new Float32Array(max);
    this.span = new Float32Array(max).fill(1);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.kind = new Uint8Array(max);
    const geometry = new THREE.PlaneGeometry(1, 1);
    const attribute = () => new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.place = attribute();
    this.look = attribute();
    this.push = attribute();
    geometry.setAttribute('aPlace', this.place);
    geometry.setAttribute('aLook', this.look);
    geometry.setAttribute('aPush', this.push);
    this.mesh = new THREE.InstancedMesh(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uPuff: { value: puffTexture() } },
      vertexShader: `
        attribute vec4 aPlace, aLook, aPush;
        varying vec2 q; varying vec4 tint; varying float spark;
        void main() {
          spark = aPush.w; q = uv; tint = aLook;
          vec4 view = viewMatrix * vec4(aPlace.xyz, 1.);
          if (spark > .5) {
            // Sparks are streaks: stretch them along the way they fly.
            vec3 flight = (viewMatrix * vec4(aPush.xyz, 0.)).xyz * .028;
            vec2 dir = normalize(flight.xy + vec2(1e-4));
            view.xyz += flight * (position.y);
            view.xy += vec2(-dir.y, dir.x) * position.x * aPlace.w;
          } else {
            float a = aPush.x; mat2 turn = mat2(cos(a), -sin(a), sin(a), cos(a));
            view.xy += turn * position.xy * aPlace.w;
          }
          gl_Position = projectionMatrix * view;
          if (spark < .5) {
            // Judge depth from the front of the puff, so the road does not cut it off in a straight line.
            vec4 front = projectionMatrix * (view + vec4(0., 0., min(aPlace.w * .9, -view.z * .5), 0.));
            gl_Position.z = front.z / front.w * gl_Position.w;
          }
          // Fade out before clipping into the camera.
          tint *= smoothstep(.6, 2.6, -view.z);
        }`,
      fragmentShader: `
        uniform sampler2D uPuff; varying vec2 q; varying vec4 tint; varying float spark;
        void main() {
          if (spark > .5) {
            float w = (1. - abs(q.x * 2. - 1.)) * smoothstep(0., .5, q.y);
            gl_FragColor = vec4(tint.rgb * w, 0.);
          } else {
            float puff = texture2D(uPuff, q).a * tint.a;
            gl_FragColor = vec4(tint.rgb * puff, puff);
          }
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    scene.add(this.mesh);

    const geo = new THREE.BufferGeometry();
    this.markPos = new THREE.BufferAttribute(new Float32Array(MARKS * 12), 3).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    this.markTint = new THREE.BufferAttribute(new Float32Array(MARKS * 16), 4).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    const index = new Uint32Array(MARKS * 6);
    for (let i = 0; i < MARKS; i++) index.set([0, 1, 2, 2, 1, 3].map(v => v + i * 4), i * 6);
    geo.setAttribute('position', this.markPos);
    geo.setAttribute('color', this.markTint);
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    this.marks = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.marks.frustumCulled = false;
    this.marks.renderOrder = 1;
    scene.add(this.marks);
  }

  private spawn(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, seconds: number, r: number, g: number, b: number, a: number): void {
    const i = this.next;
    this.next = (this.next + 1) % Math.min(this.max, this.budget);
    this.kind[i] = kind;
    this.life[i] = this.span[i] = seconds;
    this.size[i] = size;
    this.vel.set([vx, vy, vz], i * 3);
    this.place.setXYZW(i, x, y, z, size);
    this.look.setXYZW(i, r, g, b, a);
    this.push.setXYZW(i, kind === SPARK ? vx : Math.random() * 6.28, vy, vz, kind === SPARK ? 1 : 0);
  }

  /** Shed whatever this car's tyres and bodywork are throwing up. `glow` tints smoke with its underglow. */
  emit(car: CarPhysics, dt: number, glow: THREE.Color): void {
    const s = car.spec, sin = Math.sin(car.yaw), cos = Math.cos(car.yaw), h = streetHeight(car.x, car.z);
    let trail = this.trails.get(car);
    if (!trail) this.trails.set(car, trail = Array.from({ length: 4 }, () => ({ x: 0, z: 0, on: false })));
    let owed = (this.owed.get(car) ?? 0);
    for (let i = 0; i < 4; i++) {
      const lz = i < 2 ? s.frontAxle : -s.rearAxle, lx = (i % 2 ? -1 : 1) * s.track / 2;
      const x = car.x + sin * lz + cos * lx, z = car.z + cos * lz - sin * lx, slip = car.slip[i];
      // ---- skid marks
      const t = trail[i];
      if (slip > .32 && car.speed > 1.5) {
        if (!t.on) { t.on = true; t.x = x; t.z = z; }
        else if (Math.hypot(x - t.x, z - t.z) > .45) { this.mark(t.x, t.z, x, z, clamp01(slip * .75)); t.x = x; t.z = z; }
      } else t.on = false;
      // ---- smoke
      if (slip > .22) {
        owed += slip * dt * (i < 2 ? 16 : 34);
        while (owed > 1) {
          owed--;
          const drift = .4 + Math.random() * .5, warm = .5 + Math.random() * .25;
          this.spawn(SMOKE, x + (Math.random() - .5) * .3, h + .16, z + (Math.random() - .5) * .3,
            car.vx * drift * .45 + (Math.random() - .5) * 1.6, .55 + Math.random() * .9, car.vz * drift * .45 + (Math.random() - .5) * 1.6,
            .55 + Math.random() * .4, 1.0 + Math.random() * .9,
            (.20 * warm) * this.light.r + glow.r * .10, (.20 * warm) * this.light.g + glow.g * .10, (.23 * warm) * this.light.b + glow.b * .10, .34 * clamp01(slip * 1.2) * (1 - .7 * car.loose));
        }
      }
      // ---- spray off a wet road, mostly from the driven rear tyres
      if (i > 1 && car.speed > 16 && Math.random() < dt * Math.min(24, car.speed * .42) * this.wet) {
        this.spawn(SPRAY, x, h + .12, z, car.vx * .55 + (Math.random() - .5) * 2, .7 + Math.random() * 1.1, car.vz * .55 + (Math.random() - .5) * 2,
          .5 + Math.random() * .5, .38 + Math.random() * .3, .10 * this.light.r, .115 * this.light.g, .15 * this.light.b, .07 + .07 * clamp01(car.speed / 60));
      }
      // ---- dust off a dry earth road, mud off a wet one
      if (i > 1 && car.loose > .3 && car.speed > 4) {
        let n = dt * car.loose * Math.min(40, 5 + car.speed * .8 + slip * 26);
        while (n > 0 && Math.random() < n--) {
          const dry = 1 - this.wet, shade = .8 + Math.random() * .35;
          this.spawn(dry > .4 ? DUST : SPRAY, x + (Math.random() - .5) * .5, h + .15, z + (Math.random() - .5) * .5,
            car.vx * .30 + (Math.random() - .5) * 2.4, .5 + Math.random() * 1.1 + (1 - dry) * 1.4, car.vz * .30 + (Math.random() - .5) * 2.4,
            .5 + Math.random() * .5, dry > .4 ? 1.1 + Math.random() * 1.2 : .4 + Math.random() * .3,
            .125 * shade * this.light.r, .092 * shade * this.light.g, .060 * shade * this.light.b, dry > .4 ? .22 + .12 * clamp01(slip) : .30);
        }
      }
    }
    this.owed.set(car, Math.min(owed, 3));
    // ---- sparks: hard knocks, and a low car bottoming out at speed
    const bang = car.lastImpact > .12 && car.speed > 5 ? car.lastImpact : 0;
    if (bang && Math.random() < dt * 60 * bang) {
      for (let n = 0; n < 5; n++) {
        const side = Math.random() < .5 ? -1 : 1, along = (Math.random() - .5) * 3.6;
        this.spawn(SPARK, car.x + sin * along + cos * side * .95, h + .25 + Math.random() * .35, car.z + cos * along - sin * side * .95,
          car.vx * .6 + (Math.random() - .5) * 7, 1.2 + Math.random() * 3.6, car.vz * .6 + (Math.random() - .5) * 7, .028, .3 + Math.random() * .45, 9, 4.2, 1.1, 1);
      }
    }
    if (car.speed > 52 && Math.random() < dt * 7) {
      this.spawn(SPARK, car.x - sin * 2 + cos * (Math.random() - .5), h + .1, car.z - cos * 2 - sin * (Math.random() - .5),
        car.vx * .5, .8 + Math.random() * 1.4, car.vz * .5, .022, .25 + Math.random() * .2, 8, 3.4, .8, 1);
    }
  }

  private mark(x0: number, z0: number, x1: number, z1: number, strength: number): void {
    const i = this.markAt;
    this.markAt = (i + 1) % MARKS;
    const d = Math.hypot(x1 - x0, z1 - z0) || 1, nx = (z1 - z0) / d * .115, nz = -(x1 - x0) / d * .115;
    const y0 = streetHeight(x0, z0) + .032, y1 = streetHeight(x1, z1) + .032;
    const p = this.markPos.array as Float32Array;
    p.set([x0 - nx, y0, z0 - nz, x0 + nx, y0, z0 + nz, x1 - nx, y1, z1 - nz, x1 + nx, y1, z1 + nz], i * 12);
    for (let k = 0; k < 4; k++) (this.markTint.array as Float32Array).set([.004, .004, .005, .62 * strength], (i * 4 + k) * 4);
    this.markPos.addUpdateRange(i * 12, 12);
    this.markTint.addUpdateRange(i * 16, 16);
    this.markPos.needsUpdate = this.markTint.needsUpdate = true;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    let live = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (this.place.getW(i) !== 0) this.place.setW(i, 0); continue; }
      live++;
      this.life[i] -= dt;
      const t = 1 - Math.max(0, this.life[i]) / this.span[i], k = this.kind[i], v = i * 3;
      const drag = Math.exp(-(k === SPARK ? .6 : 2.6) * dt);
      this.vel[v] *= drag; this.vel[v + 2] *= drag;
      this.vel[v + 1] = k === SPARK ? this.vel[v + 1] - 9.8 * dt : this.vel[v + 1] * drag + (k === SPRAY ? -1.6 * dt : .5 * dt);
      const y = this.place.getY(i) + this.vel[v + 1] * dt;
      if (k === SPARK && y < .03) this.vel[v + 1] *= -.4;
      const grown = k === SPARK ? this.size[i] * (1 - t) : this.size[i] * (1 + t * (k === SMOKE ? 4.2 : k === DUST ? 5.4 : 2.6));
      this.place.setXYZW(i, this.place.getX(i) + this.vel[v] * dt, Math.max(y, .03), this.place.getZ(i) + this.vel[v + 2] * dt, this.life[i] > 0 ? grown : 0);
      if (k === SPARK) this.push.setXYZ(i, this.vel[v], this.vel[v + 1], this.vel[v + 2]);
      else {
        this.push.setX(i, this.push.getX(i) + dt * .5);
        this.look.setW(i, this.look.getW(i) * (1 - dt * (1.1 + t * 2.4)));
      }
    }
    this.mesh.visible = live > 0;
    if (live) this.place.needsUpdate = this.look.needsUpdate = this.push.needsUpdate = true;
  }

  /** Clear the road for a restart. */
  reset(): void {
    this.life.fill(0);
    (this.markTint.array as Float32Array).fill(0);
    this.markTint.clearUpdateRanges();
    this.markTint.needsUpdate = true;
    this.trails.clear();
  }
}

/** One soft, lumpy cloud. */
function puffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 60; i++) {
    const a = rnd() * 6.28, d = rnd() * 34, r = 9 + rnd() * 20, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d;
    const f = g.createRadialGradient(x, y, 0, x, y, r);
    f.addColorStop(0, 'rgba(255,255,255,.17)');
    f.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = f;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return new THREE.CanvasTexture(c);
}
