import * as THREE from 'three';
import type { CarPhysics } from '../car/CarPhysics';
import { clamp01, lerp, smoothstep } from '../util/math';
import { streetHeight } from './height';
import { puddleAt } from './puddles';

const SMOKE = 0, SPRAY = 1, SPARK = 2, DUST = 3, DROP = 4, RING = 5, BIT = 6;
/** How each kind is drawn: a soft puff, a streak along its flight, a ring lying on the water, or a hard little scrap. */
const DRAWN = [0, 0, 1, 0, 1, 2, 3];
/** Pieces of rubber on the road: so many are kept for the player's own car, the rest is for everybody else. The oldest goes first. */
const OWN = 3200, MARKS = 8200;

/**
 * Tyre smoke and rubber, spray, splashes and ripples, sparks, debris, exhaust vapour and skid marks for every car near the player.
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
  /** The road under each of them, so that what falls on the bridge stays on the bridge. */
  private readonly floor: Float32Array;
  private level = .03;
  private readonly size: Float32Array;
  private next = 0;
  budget: number;
  /** How wet the road is, 0 to 1, and how brightly smoke, dust and spray are lit. */
  wet = 1;
  strip = false;
  readonly light = new THREE.Color(1, 1, 1);

  private readonly marks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly markPos: THREE.BufferAttribute;
  private readonly markTint: THREE.BufferAttribute;
  private readonly markUv: THREE.BufferAttribute;
  private readonly markAt = [0, OWN];
  /** Where each tyre last left rubber, the two edges of it, how dark it was and which piece it was. */
  private readonly trails = new Map<CarPhysics, { x: number; z: number; on: boolean; edge: number[]; dark: number; along: number; piece: number }[]>();
  private readonly owed = new Map<CarPhysics, number>();
  /** Knocks already answered with debris, and how wet each car's wheels were a moment ago. */
  private readonly knocked = new Map<CarPhysics, number>();
  private readonly soaked = new Map<CarPhysics, number[]>();
  /** How hard the car asked for last is ploughing through standing water, 0 to 1. For the sound. */
  splash = 0;

  constructor(scene: THREE.Scene, max = 640) {
    this.max = this.budget = max;
    this.life = new Float32Array(max);
    this.span = new Float32Array(max).fill(1);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.kind = new Uint8Array(max);
    this.floor = new Float32Array(max);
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
          if (spark > 2.5) {
            // A scrap tumbles: turn it, and narrow it as it shows its edge.
            float a = aPush.x; mat2 turn = mat2(cos(a), -sin(a), sin(a), cos(a));
            view.xy += turn * (position.xy * vec2(1., .25 + .75 * abs(sin(a * 1.7)))) * aPlace.w;
          } else if (spark > 1.5) view = viewMatrix * vec4(aPlace.x + position.x * aPlace.w, aPlace.y, aPlace.z + position.y * aPlace.w, 1.);
          else if (spark > .5) {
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
          if (spark > 2.5) {
            vec2 at = abs(q - .5);
            float solid = step(at.x + at.y * .7, .42) * tint.a;
            gl_FragColor = vec4(tint.rgb * solid, solid);
          } else if (spark > 1.5) {
            float r = length(q - .5) * 2., ring = exp(-pow((r - .8) / .09, 2.)) + .5 * exp(-pow((r - .5) / .07, 2.));
            gl_FragColor = vec4(tint.rgb * ring * tint.a, 0.);
          } else if (spark > .5) {
            float w = (1. - abs(q.x * 2. - 1.)) * smoothstep(0., .5, q.y);
            gl_FragColor = vec4(tint.rgb * w * tint.a, 0.);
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
    this.markUv = new THREE.BufferAttribute(new Float32Array(MARKS * 8), 2).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    const index = new Uint32Array(MARKS * 6);
    for (let i = 0; i < MARKS; i++) index.set([0, 1, 2, 2, 1, 3].map(v => v + i * 4), i * 6);
    geo.setAttribute('position', this.markPos);
    geo.setAttribute('color', this.markTint);
    geo.setAttribute('uv', this.markUv);
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    this.marks = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      map: rubberTexture(), side: THREE.DoubleSide,
      vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }));
    this.marks.frustumCulled = false;
    // After the wet road and its mirror, or they would shine through.
    this.marks.renderOrder = 3;
    scene.add(this.marks);
  }

  private spawn(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, seconds: number, r: number, g: number, b: number, a: number): void {
    const i = this.next;
    this.next = (this.next + 1) % Math.min(this.max, this.budget);
    this.kind[i] = kind;
    this.life[i] = this.span[i] = seconds;
    this.size[i] = size;
    this.vel.set([vx, vy, vz], i * 3);
    this.floor[i] = this.level;
    this.place.setXYZW(i, x, y, z, size);
    this.look.setXYZW(i, r, g, b, a);
    this.push.setXYZW(i, DRAWN[kind] === 1 ? vx : Math.random() * 6.28, vy, vz, DRAWN[kind]);
  }

  /** Answer a blow with debris, once. */
  private knock(car: CarPhysics, h: number): void {
    const { blow } = car;
    if (blow.count === this.knocked.get(car)) return;
    if (this.knocked.has(car) && blow.force > .2) this.debris(car, blow.x, blow.z, blow.force, blow.wall, h);
    this.knocked.set(car, blow.count);
  }

  /** Scraps and dust flying off a place on the body, `x` to its left and `z` ahead. */
  private debris(car: CarPhysics, x: number, z: number, force: number, wall: boolean, h: number): void {
    const sin = Math.sin(car.yaw), cos = Math.cos(car.yaw), px = car.x + sin * z + cos * x, pz = car.z + cos * z - sin * x, l = this.light;
    for (let n = Math.round(5 + force * 20); n > 0; n--) {
      // Concrete from a wall, and dark plastic and paint off the car.
      const own = !wall || Math.random() < .45, shade = own ? .015 + Math.random() * .05 : .11 + Math.random() * .12;
      this.spawn(BIT, px + (Math.random() - .5) * .4, h + .3 + Math.random() * .5, pz + (Math.random() - .5) * .4,
        car.vx * .45 + (Math.random() - .5) * 8, 1 + Math.random() * 4.2, car.vz * .45 + (Math.random() - .5) * 8,
        .03 + Math.random() ** 2 * .10, .8 + Math.random() * .9, shade * l.r, shade * l.g, shade * l.b * 1.05, 1);
    }
    if (wall) for (let n = Math.round(1 + force * 5); n > 0; n--) this.spawn(DUST, px, h + .4 + Math.random() * .3, pz,
      car.vx * .25 + (Math.random() - .5) * 2.5, .4 + Math.random(), car.vz * .25 + (Math.random() - .5) * 2.5, .35 + Math.random() * .4, .7 + Math.random() * .6,
      .13 * l.r, .13 * l.g, .135 * l.b, .20 + .2 * force);
  }

  /** A lamp goes: splinters of glass that catch the light. */
  glass(car: CarPhysics, at: THREE.Vector3): void {
    const sin = Math.sin(car.yaw), cos = Math.cos(car.yaw), h = streetHeight(car.x, car.z), red = at.z < 0;
    for (let n = 0; n < 22; n++) this.spawn(BIT, car.x + sin * at.z + cos * at.x, h + at.y, car.z + cos * at.z - sin * at.x,
      car.vx * .6 + (Math.random() - .5) * 6, .6 + Math.random() * 3.2, car.vz * .6 + (Math.random() - .5) * 6,
      .016 + Math.random() * .04, .6 + Math.random() * .7, red ? .9 : .7, red ? .05 : .8, red ? .04 : .95, .9);
  }

  /** Shed whatever this car's tyres and bodywork are throwing up. `glow` tints smoke with its underglow; `pipes` are its exhausts; `own` is the player's. */
  emit(car: CarPhysics, dt: number, glow: THREE.Color, pipes?: readonly THREE.Vector3[], own = false): void {
    // Nothing touches the road up there.
    if (car.lift > .05 || car.wrecked) {
      this.trails.get(car)?.forEach(t => this.lift(t));
      this.splash = 0;
      if (car.wrecked) { this.level = car.height - .2; this.knock(car, car.height); }
      return;
    }
    const s = car.spec, sin = Math.sin(car.yaw), cos = Math.cos(car.yaw), h = streetHeight(car.x, car.z);
    this.level = h + .03;
    let trail = this.trails.get(car);
    if (!trail) this.trails.set(car, trail = Array.from({ length: 4 }, () => ({ x: 0, z: 0, on: false, edge: [0, 0, 0, 0, 0, 0], dark: 0, along: 0, piece: 0 })));
    let owed = (this.owed.get(car) ?? 0);
    const tarmac = 1 - car.loose, l = this.light;
    let soaked = this.soaked.get(car), water = 0;
    if (!soaked) this.soaked.set(car, soaked = [0, 0, 0, 0]);
    for (let i = 0; i < 4; i++) {
      const lz = i < 2 ? s.frontAxle : -s.rearAxle, lx = (i % 2 ? -1 : 1) * s.track / 2;
      const x = car.x + sin * lz + cos * lx, z = car.z + cos * lz - sin * lx, slip = car.slip[i];
      // ---- rubber on the road: wheelspin, a slide, or brakes near the limit
      const t = trail[i], rub = car.rub[i];
      if (rub > (t.on ? .06 : .12) && car.speed > 1) {
        const far = Math.hypot(x - t.x, z - t.z);
        if (!t.on || far > 6) {
          this.lift(t);
          t.on = true; t.x = x; t.z = z; t.dark = 0; t.along = Math.random() * 9; t.piece = -1;
        } else if (far > Math.min(1.1, .34 + car.speed * .018)) {
          // A tyre that goes sideways leaves a broader band than one that is braked, and needs less to leave a dark one.
          const dx = (x - t.x) / far, dz = (z - t.z) / far, across = Math.abs(dx * cos - dz * sin);
          this.mark(t, x, z, dx, dz, far, .125 + .085 * across, smoothstep(.05, lerp(.55, .30, across), rub) * (1 - .06 * across), tarmac, own);
        }
      } else this.lift(t);
      // Fresh rubber hangs in the sun behind a hard launch on the dry strip.
      if (this.strip && i >= 2 && car.z < 23 && car.z > -18 && Math.abs(car.x)<11 &&
          car.onThrottle > .75 && car.speed > .7 && car.speed < 15 && Math.random() < 19 * dt) {
        const strength = 1 - smoothstep(6,15,car.speed);
        this.spawn(SMOKE,x,h+.17,z,Math.sign(lx)*(.45+Math.random()),.45+Math.random()*.68,-.6+Math.random(),
          .69+Math.random()*.4,1.28+Math.random()*.55,.86,.78,.69,strength*.31);
      }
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
      // ---- a hard slide tears crumbs of rubber off the tread
      if (slip > .5 && car.speed > 3 && Math.random() < dt * slip * 15 * tarmac) {
        const out = (Math.random() - .5) * 3.4;
        this.spawn(BIT, x, h + .06, z, -car.vx * .12 + cos * out, .5 + Math.random() * 1.5, -car.vz * .12 - sin * out, .018 + Math.random() * .03, .5 + Math.random() * .5, .006, .006, .007, 1);
      }
      // ---- standing water: a sheet thrown out to the side of each wheel, drops above it and rings left behind
      const deep = this.wet > .2 && tarmac > .5 ? puddleAt(x, z) * this.wet : 0, entered = deep > .4 && soaked[i] <= .4;
      soaked[i] = deep;
      if (deep > .3 && car.speed > 2.5) {
        const pace = Math.min(1, car.speed / 32), outward = Math.sign(lx), strength = deep * (i < 2 ? 1 : .55);
        water = Math.max(water, deep * pace);
        let n = dt * strength * (10 + 62 * pace) + (entered ? 3 + 7 * pace : 0);
        while (n > 0 && Math.random() < n--) {
          const aside = outward * (1.1 + Math.random() * 2.2 + pace * 4.2), ahead = .30 + Math.random() * .42;
          this.spawn(SPRAY, x + cos * outward * .16, h + .07, z - sin * outward * .16,
            car.vx * ahead + cos * aside, .7 + Math.random() * .9 + pace * 2.5, car.vz * ahead - sin * aside,
            .36 + Math.random() * .36, .24 + Math.random() * .26 + pace * .24, .25 * l.r, .28 * l.g, .34 * l.b, .19 + .20 * pace);
          if (Math.random() < .8) this.spawn(DROP, x + cos * outward * .2, h + .1, z - sin * outward * .2,
            car.vx * ahead + cos * aside * 1.3, 1.2 + Math.random() * 2 + pace * 2.8, car.vz * ahead - sin * aside * 1.3, .018, .4 + Math.random() * .45, .95 * l.r, 1.05 * l.g, 1.25 * l.b, .7);
        }
        if (Math.random() < dt * (3 + car.speed * .5)) this.spawn(RING, x, h + .022, z, 0, 0, 0, .35, .7 + Math.random() * .5, .10 * l.r, .12 * l.g, .15 * l.b, .5 * deep);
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
    this.splash = water;
    // ---- a knock worth the name leaves something on the road
    this.knock(car, h);
    // ---- warm breath of the exhausts in the night air, thicker when the engine is revved
    if (pipes && car.speed < 15 && !car.nitroActive) for (const p of pipes) {
      const puff = .25 + .75 * clamp01(car.rpm / car.spec.limiter) * (.4 + .6 * car.onThrottle);
      if (Math.random() > dt * 15 * puff) continue;
      this.spawn(SMOKE, car.x + sin * p.z + cos * p.x, h + p.y, car.z + cos * p.z - sin * p.x,
        car.vx * .5 - sin * (.7 + 2.2 * puff) + (Math.random() - .5) * .3, .12 + Math.random() * .3, car.vz * .5 - cos * (.7 + 2.2 * puff) + (Math.random() - .5) * .3,
        .07 + Math.random() * .05, .6 + Math.random() * .6, .11 * l.r, .115 * l.g, .13 * l.b, (.07 + .13 * puff) * (1 - car.speed / 15));
    }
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

  /** One more piece of a tyre's track. It begins with the edge the last one ended on, so that bends have no gaps. */
  private mark(t: { x: number; z: number; edge: number[]; dark: number; along: number; piece: number }, x: number, z: number, dx: number, dz: number, far: number, half: number, dark: number, tarmac: number, own: boolean): void {
    const ring = own ? 0 : 1, i = this.markAt[ring], nx = dz * half, nz = -dx * half;
    this.markAt[ring] = i + 1 < (own ? OWN : MARKS) ? i + 1 : ring * OWN;
    const ends = (px: number, pz: number) => [px - nx, streetHeight(px - nx, pz - nz) + .026, pz - nz, px + nx, streetHeight(px + nx, pz + nz) + .026, pz + nz];
    const from = t.piece < 0 ? ends(t.x, t.z) : t.edge, to = ends(x, z), next = t.along + far / 1.6, tint = this.markTint.array as Float32Array;
    (this.markPos.array as Float32Array).set([...from, ...to], i * 12);
    (this.markUv.array as Float32Array).set([0, t.along, 1, t.along, 0, next, 1, next], i * 8);
    // Black on tarmac. On earth the tyre only digs up what is darker and damper below.
    for (let k = 0; k < 4; k++) tint.set([.0035 + .022 * (1 - tarmac), .0034 + .014 * (1 - tarmac), .0036 + .007 * (1 - tarmac), (k < 2 ? t.dark : dark) * (.90 - .25 * (1 - tarmac))], (i * 4 + k) * 4);
    Object.assign(t, { x, z, edge: to, dark, along: next, piece: i });
    for (const [a, n] of [[this.markPos, 12], [this.markUv, 8], [this.markTint, 16]] as const) { a.addUpdateRange(i * n, n); a.needsUpdate = true; }
  }

  /** The tyre grips again: its track fades out instead of ending in a straight edge. */
  private lift(t: { on: boolean; piece: number }): void {
    if (t.on && t.piece >= 0) {
      const tint = this.markTint.array as Float32Array, at = t.piece * 16;
      tint[at + 11] = tint[at + 15] = 0;
      this.markTint.addUpdateRange(at, 16);
      this.markTint.needsUpdate = true;
    }
    t.on = false;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    let live = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (this.place.getW(i) !== 0) this.place.setW(i, 0); continue; }
      live++;
      this.life[i] -= dt;
      const t = 1 - Math.max(0, this.life[i]) / this.span[i], k = this.kind[i], v = i * 3;
      const falls = k === SPARK || k === DROP || k === BIT, drag = Math.exp(-(falls ? .6 : 2.6) * dt);
      this.vel[v] *= drag; this.vel[v + 2] *= drag;
      this.vel[v + 1] = falls ? this.vel[v + 1] - 9.8 * dt : k === RING ? 0 : this.vel[v + 1] * drag + (k === SPRAY ? -4.6 * dt : .5 * dt);
      const y = this.place.getY(i) + this.vel[v + 1] * dt, floor = this.floor[i];
      if (falls && y < floor && this.vel[v + 1] < 0) {
        if (k === DROP) this.life[i] = 0;
        this.vel[v + 1] *= -.38;
        if (k === BIT) { this.vel[v] *= .55; this.vel[v + 2] *= .55; }
      }
      const grown = k === BIT ? this.size[i] * Math.min(1, (1 - t) * 5) : falls ? this.size[i] * (1 - t) : k === RING ? this.size[i] + t * 1.5 : this.size[i] * (1 + t * (k === SMOKE ? 4.2 : k === DUST ? 5.4 : 2.6));
      this.place.setXYZW(i, this.place.getX(i) + this.vel[v] * dt, Math.max(y, floor), this.place.getZ(i) + this.vel[v + 2] * dt, this.life[i] > 0 ? grown : 0);
      if (k === SPARK || k === DROP) this.push.setXYZ(i, this.vel[v], this.vel[v + 1], this.vel[v + 2]);
      else if (k === BIT) this.push.setX(i, this.push.getX(i) + dt * Math.hypot(this.vel[v], this.vel[v + 1], this.vel[v + 2]) * 3);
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
    this.knocked.clear();
  }
}

/** What a tyre leaves behind: two dark shoulders, the grooves of the tread between them, and stone that shows through. */
function rubberTexture(): THREE.CanvasTexture {
  const W = 64, H = 512, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!, image = g.createImageData(W, H);
  let seed = 91;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const lines = Array.from({ length: W }, () => rnd()), rows = Array.from({ length: 32 }, () => .82 + .18 * rnd());
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x + .5) / W * 2 - 1, edge = 1 - smoothstep(.74, 1, Math.abs(u)), groove = [-.42, 0, .42].reduce((n, at) => n * (1 - .42 * Math.exp(-(((u - at) / .07) ** 2))), 1);
    const r = y / H * 32, row = rows[Math.floor(r)] + (rows[(Math.floor(r) + 1) % 32] - rows[Math.floor(r)]) * (r % 1), stone = rnd() < .13 ? .55 : 1;
    image.data.set([255, 255, 255, 255 * edge * groove * (.80 + .20 * Math.abs(u)) * (.78 + .22 * lines[x]) * row * stone], (y * W + x) * 4);
  }
  g.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(c);
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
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
