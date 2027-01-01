import * as THREE from 'three';
import { mergeAll } from './roadkit';

/** Water that gets in: drops that fall from a ceiling, the rings they make, and the wet runs down a wall. */

export interface Leak { x: number; y: number; z: number; /** Where it lands. */ floor: number; /** Seconds between drops. */ every: number }
export interface Seep { x: number; /** Its upper edge. */ y: number; z: number; yaw: number; w: number; h: number }
const GRAVITY = 9.81;

export function buildDrips(leaks: readonly Leak[], seeps: readonly Seep[] = []) {
  const group = new THREE.Group(), time = { value: 0 };
  group.name = 'drips';
  const more = <T extends object>(own: T) => ({ ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: time, ...own });
  if (leaks.length) {
    const from = new Float32Array(leaks.length * 4), beat = new Float32Array(leaks.length * 2);
    leaks.forEach((l, i) => { from.set([l.x, l.y, l.z, l.floor], i * 4); beat.set([l.every, (i * .618) % 1], i * 2); });
    const give = (g: THREE.BufferGeometry) => { const own = new THREE.InstancedBufferGeometry(); own.index = g.index; for (const k of ['position', 'uv']) own.setAttribute(k, g.attributes[k]); own.setAttribute('aFrom', new THREE.InstancedBufferAttribute(from, 4)); own.setAttribute('aBeat', new THREE.InstancedBufferAttribute(beat, 2)); own.instanceCount = leaks.length; return own; };
    // Time since this drop let go, and how long it takes to come down.
    const clock = `attribute vec4 aFrom; attribute vec2 aBeat; uniform float uTime; varying vec2 vUv; varying float vShow;
      float since() { float k = uTime / aBeat.x + aBeat.y; return (k - floor(k)) * aBeat.x; }
      float fall() { return sqrt(2. * (aFrom.y - aFrom.w) / ${GRAVITY.toFixed(2)}); }`;
    const look = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false } as const;
    const drops = new THREE.Mesh(give(new THREE.PlaneGeometry(1, 1)), new THREE.ShaderMaterial({
      ...look, uniforms: { uTime: time },
      vertexShader: `${clock}
        void main() {
          vUv = uv; float t = since(), down = .5 * ${GRAVITY.toFixed(2)} * t * t, v = ${GRAVITY.toFixed(2)} * t; vShow = step(t, fall());
          // Drawn as long as it falls in a sixtieth of a second, and always turned to the eye.
          vec3 at = vec3(aFrom.x, aFrom.y - down, aFrom.z), side = normalize(vec3(cameraPosition.z - at.z, 0., at.x - cameraPosition.x));
          at += side * position.x * .016 + vec3(0., position.y * (.03 + v * .022), 0.);
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
        }`,
      fragmentShader: 'varying vec2 vUv; varying float vShow; void main() { vec2 p = vUv * 2. - 1.; float a = (1. - p.x * p.x) * (1. - p.y * p.y) * vShow; gl_FragColor = vec4(vec3(.55, .62, .72) * a * .55, 1.); }',
    }));
    const rings = new THREE.Mesh(give(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), new THREE.ShaderMaterial({
      ...look, uniforms: { uTime: time }, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -10,
      vertexShader: `${clock}
        void main() {
          // The ring of the last drop goes on spreading while the next one falls.
          vUv = uv * 2. - 1.; float t = since() - fall(); if (t < 0.) t += aBeat.x; vShow = t;
          gl_Position = projectionMatrix * viewMatrix * vec4(aFrom.x + position.x * .95, aFrom.w + .012, aFrom.z + position.z * .95, 1.);
        }`,
      fragmentShader: `varying vec2 vUv; varying float vShow;
        void main() {
          float r = length(vUv), reach = vShow * 1.05, fade = exp(-vShow * 2.6) * smoothstep(1., .7, r), a = 0.;
          for (int k = 0; k < 3; k++) { float d = (r - reach + float(k) * .15) / (.028 + .03 * vShow); a += exp(-d * d) * (1. - float(k) * .3) * step(0., reach - float(k) * .15); }
          // And for a moment, the splash itself.
          a += exp(-r * r * 260.) * exp(-vShow * 16.) * 3.;
          gl_FragColor = vec4(vec3(.42, .50, .62) * a * fade * .42, 1.);
        }`,
    }));
    for (const mesh of [rings, drops]) { mesh.frustumCulled = false; mesh.renderOrder = 5; group.add(mesh); }
    drops.name = 'drops'; rings.name = 'rings';
  }
  if (seeps.length) {
    const parts = seeps.map(s => new THREE.PlaneGeometry(s.w, s.h).translate(0, -s.h / 2, 0).rotateY(s.yaw).translate(s.x + Math.sin(s.yaw) * .010, s.y, s.z + Math.cos(s.yaw) * .010));
    const wet = new THREE.Mesh(mergeAll(parts)!, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8, uniforms: more({}),
      vertexShader: `varying vec2 vUv; varying vec3 vAt;
        #include <fog_pars_vertex>
        void main() { vUv = uv; vAt = position; vec4 mvPosition = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `varying vec2 vUv; varying vec3 vAt; uniform float uTime;
        #include <fog_pars_fragment>
        float hash(float n) { return fract(sin(n * 91.7) * 4375.5); }
        void main() {
          // A fan of thin runs from a crack at the top. Each has its own pace, and a bead of light that slides down it.
          float a = 0., glint = 0., down = 1. - vUv.y, seed = floor(vAt.x * 1.3 + vAt.z * 2.7);
          for (int k = 0; k < 7; k++) {
            float n = float(k) + seed, x = .5 + (hash(n) - .5) * (.25 + .55 * down) + .012 * sin(down * 23. + n * 5.), far = .35 + .65 * hash(n + 3.), w = .010 + .030 * hash(n + 7.);
            float d = abs(vUv.x - x) / w, on = smoothstep(1., .2, d) * smoothstep(far, far - .25, down) * smoothstep(0., .04, down);
            a = max(a, on); float bead = fract(down * (1.2 + hash(n + 1.)) - uTime * (.16 + .22 * hash(n + 5.)) + hash(n));
            glint += smoothstep(.45, 0., d) * on * (smoothstep(.93, 1., bead) * 1.4 + .10);
          }
          float damp = smoothstep(.52, .0, abs(vUv.x - .5)) * smoothstep(1., .3, down) * smoothstep(0., .05, down);
          gl_FragColor = vec4(vec3(.50, .54, .62) * glint * .55 + .004, clamp(a * .55 + damp * .34 + glint * .5, 0., .9));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    }));
    wet.name = 'seeps';
    wet.renderOrder = 3;
    group.add(wet);
  }
  return { group, update(dt: number): void { time.value += dt; } };
}
export type Drips = ReturnType<typeof buildDrips>;
