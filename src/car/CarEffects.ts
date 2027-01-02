import * as THREE from 'three';
import { roadGrit } from '../world/roadkit';
import { streetHeight, streetPitch, streetRoll } from '../world/height';
import { clamp01, damp } from '../util/math';
import { RINGS, type CarModel } from './CarModel';

export interface CarEffectState {
  brake: number;
  /** Seconds of exhaust flame left. */
  backfire: number;
  nitro: number;
  reverse: boolean;
  speed: number;
  rpm?: number;
}

const ROWS = 11;
/** The lit patch of road reaches from behind the bumper to the end of the headlight throw. */
const PATCH = { half: 4.6, back: -8, front: 25 };

/**
 * Everything a car throws on the world around it: its contact shadow, underglow,
 * headlight and brake light on the road, lamp glare and exhaust flame.
 * One draw for the road, one for the glare, one for the flame.
 */
export class CarEffects {
  private readonly road: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly glare: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly flame: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private brakeMix = 0;
  private heat = 0;
  private time = Math.random() * 20;
  /** 0 in full daylight, when neon and lamps no longer show on the road, 1 at night. Shared by every car. */
  static dark = 1;
  /** 1 on a soaked road that mirrors the lamps, 0 on a dry one. */
  static wet = 1;
  private readonly level: { glow: number; beam: number };
  /** Current flame strength, for lights and sound. */
  burning = 0;

  constructor(private readonly car: CarModel, underglow: THREE.ColorRepresentation | null, beams = 1, glow = 1) {
    const t = car.template;
    const lampY = t.headlights[0]?.y ?? .6;
    this.level = { glow: underglow === null ? 0 : glow, beam: beams };
    this.road = new THREE.Mesh(
      new THREE.PlaneGeometry(PATCH.half * 2, PATCH.front - PATCH.back, 1, ROWS - 1)
        .rotateX(-Math.PI / 2).translate(0, 0, (PATCH.front + PATCH.back) / 2),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, fog: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
        uniforms: {
          uGlow: { value: new THREE.Color(underglow ?? 0) }, uGlowLevel: { value: underglow === null ? 0 : glow },
          uBrake: { value: 0 }, uBeam: { value: beams }, uFire: { value: 0 }, uWet: { value: 1 }, uDark: { value: 1 },
          uLamp: { value: new THREE.Vector2(Math.abs(t.headlights[0]?.x ?? .6), t.headlights[0]?.z ?? 1.9) },
          uTail: { value: new THREE.Vector3() },
          uAxles: { value: new THREE.Vector4(Math.abs(t.hubs[0].x), t.hubs[0].z, Math.abs(t.hubs[2].x), t.hubs[2].z) },
          uPaving: { value: roadGrit() },
          uLamps: car.damage.uniforms.uLamps,
        },
        vertexShader: `
          varying vec2 p; varying vec2 w; varying vec3 eye;
          void main() {
            p = position.xz;
            eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz;
            vec4 at = modelMatrix * vec4(position, 1.);
            w = at.xz;
            gl_Position = projectionMatrix * viewMatrix * at;
          }`,
        fragmentShader: `
          uniform vec3 uGlow; uniform float uGlowLevel, uBrake, uBeam, uFire, uWet, uDark; uniform vec2 uLamp;
          uniform vec3 uTail; uniform vec4 uLamps, uAxles; uniform sampler2D uPaving;
          varying vec2 p; varying vec2 w; varying vec3 eye;
          float contact(vec2 axle) {
            vec2 offset = (vec2(abs(p.x), p.y) - axle) * vec2(4.8, 3.1);
            return exp(-dot(offset, offset));
          }
          void main() {
            vec2 q = abs(p) - vec2(.62, 1.85);
            float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.);
            float shadow = 1. - smoothstep(-.12, .52, d);
            float tire = contact(uAxles.xy) + contact(uAxles.zw);
            shadow = mix(shadow, 1., tire);
            // Both scales stay anchored to the pavement as a car slides across it.
            float grain = texture2D(uPaving, w * .29).r - .5;
            float ripple = texture2D(uPaving, w * .083 + .36).r - .5;
            float grit = 1. + .72 * grain + .44 * ripple;
            // Neon tubes along the sills: brightest just outside the shadow.
            float ring = exp(-max(d - .12, 0.) * 3.6) * smoothstep(-.55, .18, d);
            vec3 light = uGlow * uGlowLevel * ring * .082 * (1. - tire);
            vec3 toEye = eye - vec3(p.x, 0., p.y);
            vec2 sight = normalize(toEye.xz);
            toEye = normalize(toEye);
            for (float s = -1.; s < 2.; s += 2.) {
              vec2 h = p - vec2(s * uLamp.x, uLamp.y);
              float width = .42 + max(h.y, 0.) * .17;
              float spread = (h.x - s * h.y * .03) / width;
              float beam = exp(-spread * spread) * smoothstep(.5, 4.5, h.y) / (1. + h.y * h.y * .012) * (1. - smoothstep(14., 23., h.y));
              light += vec3(.72, .84, 1.) * beam * uBeam * .035 * (s > 0. ? uLamps.x : uLamps.y);
              float lit = s > 0. ? uLamps.z : uLamps.w;
              vec2 r = p - vec2(s * uTail.x, uTail.z);
              float red = exp(-abs(r.x) * 2.6) * (1. - smoothstep(-.5, .1, r.y)) * exp(min(0., r.y) * .54);
              light += vec3(1., .018, .012) * lit * red * (.05 + .15 * uBrake) * uDark;
              // The lamp mirrored in the film of water, smeared towards whoever is looking.
              vec3 halfway = toEye + normalize(vec3(-r.x, uTail.y, -r.y - .06));
              vec2 slope = halfway.xz / max(halfway.y, .02);
              float across = dot(slope, vec2(-sight.y, sight.x)) + .06 * ripple;
              float down = dot(slope, sight) + .11 * grain;
              // A sharp red core surrounded by a much wider, rough reflection.
              float lobe = across * across * 235. + down * down * 9.;
              float smear = (.70 * exp(-lobe) + .17 * exp(-lobe * .17)) * (1. - smoothstep(-.32, 0., r.y));
              float sheen = .32 + .68 * pow(clamp(1. - toEye.y, 0., 1.), 3.);
              light += vec3(1., .035, .018) * lit * smear * sheen * (1. + .86 * grain) * (.82 + .94 * uBrake) * uWet;
            }
            float fire = exp(-dot(p - vec2(.4, -3.), p - vec2(.4, -3.)) * .55);
            light += mix(vec3(1., .42, .1), vec3(.3, .35, 1.), clamp(uFire - 1., 0., 1.)) * fire * min(uFire, 1.4) * .22;
            // Nothing may still be bright where the patch ends, or its outline shows on a dark road.
            light *= (1. - smoothstep(${(PATCH.half - .9).toFixed(2)}, ${PATCH.half.toFixed(2)}, abs(p.x))) * smoothstep(${PATCH.back.toFixed(2)}, ${(PATCH.back + 1.2).toFixed(2)}, p.y);
            gl_FragColor = vec4(light * grit, shadow * .93);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.road.renderOrder = 2;
    this.road.frustumCulled = false;
    car.group.add(this.road);

    // ---- lamp glare: camera-facing quads that dim as the lamp turns away
    const at: number[] = [], corner: number[] = [], kind: number[] = [], index: number[] = [];
    const quad = (p: THREE.Vector3, type: number) => {
      const base = kind.length;
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { at.push(p.x, p.y, p.z); corner.push(u, v); kind.push(type); }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const mirrored = (points: THREE.Vector3[]) => {
      const p = points[0] ?? new THREE.Vector3(.6, .6, 2);
      return [p, new THREE.Vector3(-p.x, points[1]?.y ?? p.y, points[1]?.z ?? p.z)];
    };
    const tail = t.id === 'r34' ? [new THREE.Vector3(.59, .835, -2.22), new THREE.Vector3(-.59, .835, -2.22)] : mirrored(t.taillights);
    // Lamps modelled as rings glow from their own centre, not from the middle of the whole cluster.
    const rings = t.id === 'r34' ? undefined : RINGS[t.id];
    if (rings) tail.forEach((p, i) => {
      p.x = (i ? -1 : 1) * rings.reduce((sum, r) => sum + r[0], 0) / rings.length;
      p.y = rings.reduce((sum, r) => sum + r[1], 0) / rings.length;
    });
    this.road.material.uniforms.uTail.value.set(Math.abs(tail[0].x), tail[0].y, tail[0].z);
    for (const p of tail) quad(p, 0);
    for (const p of mirrored(t.headlights)) quad(new THREE.Vector3(p.x, lampY, p.z + .05), 1);
    const glareGeo = new THREE.BufferGeometry();
    glareGeo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    glareGeo.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
    glareGeo.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 1));
    glareGeo.setIndex(index);
    this.glare = new THREE.Mesh(glareGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uBrake: { value: 0 }, uHead: { value: beams }, uLamps: car.damage.uniforms.uLamps },
      vertexShader: `
        attribute vec2 corner; attribute float kind; uniform float uBrake, uHead; uniform vec4 uLamps;
        varying vec2 q; varying vec3 tint;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.);
          vec3 facing = normalize((modelViewMatrix * vec4(0., 0., kind > .5 ? 1. : -1., 0.)).xyz);
          float aim = max(dot(facing, normalize(-view.xyz)), 0.);
          float distance = -view.z;
          float size = kind > .5 ? .34 + distance * .021 : .26 + distance * .010 + uBrake * .12;
          float level = kind > .5 ? uHead * pow(aim, 5.) * .85 : pow(aim, 1.6) * (.15 + .5 * uBrake);
          level *= kind > .5 ? (position.x > 0. ? uLamps.x : uLamps.y) : (position.x > 0. ? uLamps.z : uLamps.w);
          tint = (kind > .5 ? vec3(.80, .9, 1.) : vec3(1., .03, .015)) * level;
          view.xyz *= 1. - min(.35, distance * .05) / max(distance, .5);
          view.xy += corner * size * step(.01, level);
          q = corner;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        varying vec2 q; varying vec3 tint;
        void main() {
          float r = length(q);
          float glow = exp(-r * r * 9.) * .7 + exp(-r * 4.2) * .5;
          float streak = exp(-abs(q.y) * 26.) * exp(-abs(q.x) * 2.6) * .35;
          gl_FragColor = vec4(tint * (glow + streak) * (1. - smoothstep(.75, 1., r)), 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.glare.renderOrder = 6;
    this.glare.frustumCulled = false;
    this.glare.layers.enable(1);
    car.body.add(this.glare);

    // ---- exhaust flame: a strip per pipe that turns to face the camera about its own axis
    const along: number[] = [], pipe: number[] = [], strip: number[] = [];
    t.exhausts.forEach(p => {
      const base = along.length / 2;
      for (let i = 0; i <= 6; i++) for (const s of [-1, 1]) { along.push(i / 6, s); pipe.push(p.x, p.y, p.z); }
      for (let i = 0; i < 6; i++) { const k = base + i * 2; strip.push(k, k + 1, k + 3, k, k + 3, k + 2); }
    });
    const flameGeo = new THREE.BufferGeometry();
    flameGeo.setAttribute('position', new THREE.Float32BufferAttribute(pipe, 3));
    flameGeo.setAttribute('along', new THREE.Float32BufferAttribute(along, 2));
    flameGeo.setIndex(strip);
    this.flame = new THREE.Mesh(flameGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { uTime: { value: 0 }, uPower: { value: 0 }, uNitro: { value: 0 } },
      vertexShader: `
        attribute vec2 along; uniform float uTime, uPower, uNitro;
        varying vec2 q; varying float seed;
        void main() {
          float reach = mix(.62, 1.05, uNitro) * (.55 + .5 * uPower) * (.88 + .2 * sin(uTime * 61. + position.x * 40.));
          vec3 p = position + vec3(.10 * along.x * along.x * sin(uTime * 23. + position.x * 9.), .10 * along.x * along.x, -along.x * reach - .01);
          vec4 view = modelViewMatrix * vec4(p, 1.);
          vec3 axis = normalize((modelViewMatrix * vec4(0., 0., -1., 0.)).xyz);
          vec3 wide = cross(axis, normalize(-view.xyz));
          // Seen end on the strip would vanish, so it opens into a disc.
          float endOn = 1. - smoothstep(.12, .5, length(wide));
          wide = normalize(wide + vec3(1e-4, 0., 0.));
          float half_ = mix(.085, .20, smoothstep(0., .55, along.x)) * (.7 + .5 * uPower);
          view.xyz += wide * along.y * half_;
          view.y += endOn * (along.x - .4) * .34;
          q = along; seed = position.x * 13.;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        uniform float uTime, uPower, uNitro; varying vec2 q; varying float seed;
        float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
        void main() {
          vec2 flow = vec2(q.x * 3.4 - uTime * 13., q.y * 1.9 + seed);
          float n = noise(flow) * .6 + noise(flow * 2.3 + 7.) * .4;
          float edge = 1. - abs(q.y) - (n - .25) * mix(.35, 1.15, q.x);
          float body = smoothstep(0., .5, edge) * (1. - smoothstep(.45, 1., q.x + (n - .5) * .5));
          float core = smoothstep(.25, .95, edge) * (1. - smoothstep(.05, .5, q.x + (n - .5) * .3));
          vec3 hot = mix(vec3(1., .40, .07), vec3(1., .82, .5), core);
          vec3 cool = vec3(.30, .20, 1.);
          vec3 color = mix(hot, cool, smoothstep(mix(.30, .02, uNitro), mix(.72, .30, uNitro), q.x + (n - .5) * .25));
          color = mix(color, vec3(.72, .82, 1.), core * uNitro * .8);
          gl_FragColor = vec4(color * (body * 1.1 + core * 2.6) * uPower, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.flame.renderOrder = 7;
    this.flame.frustumCulled = false;
    this.flame.visible = false;
    this.flame.layers.enable(1);
    if (t.exhausts.length) car.body.add(this.flame);
  }

  /** Keep the lit patch on the road surface where the street climbs or leans. */
  private drape(x: number, z: number, yaw: number): void {
    const position = this.road.geometry.attributes.position as THREE.BufferAttribute;
    const base = streetHeight(x, z), sin = Math.sin(yaw), cos = Math.cos(yaw);
    let changed = false;
    // The car is tilted to the ground after this runs, so undo the tilt it is about to get.
    const pitch = streetPitch(x, z, yaw), roll = streetRoll(x, z, yaw);
    const fromSide = Math.cos(pitch) * Math.sin(roll), fromUp = Math.cos(pitch) * Math.cos(roll), fromAhead = -Math.sin(pitch);
    for (let i = 0; i < position.count; i++) {
      const lx = position.getX(i), lz = position.getZ(i);
      const want = (streetHeight(x + sin * lz + cos * lx, z + cos * lz - sin * lx) - base + .034 - fromSide * lx - fromAhead * lz) / fromUp;
      if (Math.abs(position.getY(i) - want) > .002) { position.setY(i, want); changed = true; }
    }
    if (changed) position.needsUpdate = true;
  }

  update(dt: number, state: CarEffectState, near: boolean): void {
    this.time += dt;
    this.brakeMix = damp(this.brakeMix, state.brake > .04 ? 1 : 0, 20, dt);
    const pop = clamp01(state.backfire * 9);
    const wanted = Math.max(state.nitro, pop);
    this.burning = wanted > this.burning ? wanted : damp(this.burning, wanted, 18, dt);
    this.heat = damp(this.heat, state.nitro > .2 ? 1 : 0, 9, dt);

    this.car.taillight.emissiveIntensity = 1.25 + 2.3 * this.brakeMix;
    this.car.reverse.emissiveIntensity = state.reverse ? 2.6 : 0;
    this.road.visible = near;
    if (near) {
      const u = this.road.material.uniforms, g = this.car.group;
      u.uBrake.value = this.brakeMix * (.25 + .75 * CarEffects.dark);
      u.uGlowLevel.value = this.level.glow * CarEffects.dark;
      u.uBeam.value = this.level.beam * CarEffects.dark;
      u.uWet.value = CarEffects.wet;
      u.uDark.value = CarEffects.dark;
      u.uFire.value = this.burning * (1 + this.heat) * (.8 + .4 * Math.random());
      this.drape(g.position.x, g.position.z, g.rotation.y);
    }
    this.glare.material.uniforms.uBrake.value = this.brakeMix;
    this.glare.material.uniforms.uHead.value = this.level.beam * (.25 + .75 * CarEffects.dark);
    this.flame.visible = this.burning > .04 && dt >= 0;
    if (this.flame.visible) {
      const u = this.flame.material.uniforms;
      u.uTime.value = this.time;
      u.uPower.value = this.burning * (.85 + .3 * Math.random());
      u.uNitro.value = this.heat;
    }
  }

  hide(hidden: boolean): void { this.road.visible = this.glare.visible = !hidden; }

  dispose(): void {
    for (const mesh of [this.road, this.glare, this.flame]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); }
  }

  setUnderglow(color: THREE.ColorRepresentation): void {
    this.road.material.uniforms.uGlow.value.set(color);
    this.level.glow = 1;
  }
}
