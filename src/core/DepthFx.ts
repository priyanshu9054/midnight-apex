import * as THREE from 'three';
import type { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** Something that lights the damp air round it. */
export interface HazeLamp { at: THREE.Vector3; color: THREE.Color; /** Where it points. */ aim: THREE.Vector3; /** Cosine of half its cone. -1 shines all round. */ cone: number; power: number }

/** A lamp that hangs over a road or a room. */
export const hanging = (x: number, y: number, z: number, color: THREE.ColorRepresentation, power = 1, cone = .42): HazeLamp => ({ at: new THREE.Vector3(x, y, z), color: new THREE.Color(color), aim: new THREE.Vector3(0, -1, 0), cone, power });

const MAX = 8, vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const DEPTH = `
  uniform sampler2D tDepth; uniform vec2 uTan, uRange, uFull;
  /** How far in front of the camera a depth is, in metres. */
  float ahead(float d) { return uRange.x * uRange.y / (uRange.y - d * (uRange.y - uRange.x)); }
  // Pixels of half the size sit right between four of the full picture, so pick one by name rather than by rounding.
  float deep(vec2 uv) { return texelFetch(tDepth, clamp(ivec2(uv * uFull), ivec2(0), ivec2(uFull) - 1), 0).r; }
  vec3 place(vec2 uv) { float z = ahead(deep(uv)); return vec3(((floor(uv * uFull) + .5) / uFull * 2. - 1.) * uTan * z, -z); }`;

/**
 * What can be worked out from the depth of the picture.
 * `shade`, at half its size: how much light reaches corners and the gaps between things (ambient occlusion).
 * `haze`, at a quarter: the light that damp air scatters on its way to the camera, in front of what is there.
 */
export class DepthFx {
  readonly uniforms = {
    tDepth: { value: null as THREE.Texture | null }, uTan: { value: new THREE.Vector2(1, 1) }, uRange: { value: new THREE.Vector2(.2, 2600) },
    uTexel: { value: new THREE.Vector2() }, uFull: { value: new THREE.Vector2(4, 4) }, uWorld: { value: new THREE.Matrix4() }, uTime: { value: 0 }, uHaze: { value: 0 }, uGround: { value: 0 },
    uLamp: { value: Array.from({ length: MAX }, () => new THREE.Vector4(0, 0, 0, 0)) }, uAim: { value: Array.from({ length: MAX }, () => new THREE.Vector4(0, -1, 0, -1)) }, uTint: { value: Array.from({ length: MAX }, () => new THREE.Vector3()) },
    uCount: { value: 0 },
  };
  private readonly shades = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false }));
  private readonly hazes = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
  private readonly look: THREE.ShaderMaterial;
  private readonly glow: THREE.ShaderMaterial;
  private readonly smooth: THREE.ShaderMaterial;
  private readonly to = new THREE.Vector3();
  private readonly near: { lamp: HazeLamp; worth: number }[] = [];

  constructor(depth: THREE.Texture) {
    const base = { vertexShader, depthTest: false, depthWrite: false, toneMapped: false, uniforms: this.uniforms };
    this.uniforms.tDepth.value = depth;
    // Sixteen different turns, one for each pixel of a block of four by four, which the smoothing pass averages away.
    const turns = `vec2 cell = mod(floor(gl_FragCoord.xy), 4.); float turn = fract(dot(cell, vec2(.25, .0625)) + .5 * mod(cell.x + cell.y, 2.)), stride = fract(dot(cell, vec2(.3125, .5625)));`;
    this.look = new THREE.ShaderMaterial({
      ...base,
      fragmentShader: `
        ${DEPTH}
        uniform vec2 uTexel; varying vec2 vUv;
        void main() {
          vec3 p = place(vUv); float z = -p.z, open = 1.;
          if (z < 60.) {
            ${turns}
            vec3 l = place(vUv - vec2(uTexel.x, 0.)), r = place(vUv + vec2(uTexel.x, 0.)), b = place(vUv - vec2(0., uTexel.y)), t = place(vUv + vec2(0., uTexel.y));
            // The nearer neighbour on each axis is the one on the same surface.
            vec3 across = abs(r.z - p.z) < abs(p.z - l.z) ? r - p : p - l, up = abs(t.z - p.z) < abs(p.z - b.z) ? t - p : p - b;
            vec3 n = normalize(cross(across, up));
            float R = .95, wide = min(R / (z * uTan.y) * .5, .16), hidden = 0.;
            if (wide > uTexel.y * 2.) {
              for (int i = 0; i < 4; i++) {
                float a = (float(i) + turn) * 1.5708; vec2 way = vec2(cos(a) * uTan.y / uTan.x, sin(a)) * wide; float most = 0.;
                for (int k = 0; k < 3; k++) {
                  float s = (float(k) + .25 + .75 * stride) / 3.;
                  vec3 q = place(vUv + way * s * s) - p; float far = length(q);
                  most = max(most, (dot(n, q) / max(far, 1e-4) - .10) * (1. - smoothstep(R * .45, R * 1.15, far)));
                }
                hidden += max(most, 0.);
              }
              open = pow(clamp(1. - hidden / 4. * 1.12, 0., 1.), 1.45);
              open = mix(open, 1., smoothstep(32., 60., z));
            }
          }
          gl_FragColor = vec4(open, z, 0., 1.);
        }`,
    });
    this.glow = new THREE.ShaderMaterial({
      ...base,
      fragmentShader: `
        ${DEPTH}
        uniform mat4 uWorld; uniform float uTime, uHaze, uGround; uniform vec4 uLamp[${MAX}], uAim[${MAX}]; uniform vec3 uTint[${MAX}]; uniform int uCount; varying vec2 vUv;
        void main() {
          ${turns}
          vec3 p = place(vUv), ray = normalize(p), light = vec3(0.); float end = min(length(p), 58.), last = 0.;
          for (int i = 0; i < 10; i++) {
            // Short steps near the camera, long ones far off.
            float s = (float(i) + turn) / 10., at = end * s * (.35 + .65 * s), width = at - last; last = at;
            vec3 q = ray * at, w = (uWorld * vec4(q, 1.)).xyz;
            float thick = exp(-max(w.y - uGround, 0.) * .10) * (.72 + .28 * sin(w.x * .31 + uTime * .21 + 1.7 * sin(w.z * .23 - uTime * .13)) * sin(w.y * .9 + w.z * .17 - uTime * .16));
            vec3 here = vec3(0.);
            for (int k = 0; k < ${MAX}; k++) {
              if (k >= uCount) break;
              vec3 to = uLamp[k].xyz - q; float r2 = dot(to, to), r = sqrt(r2);
              float cone = smoothstep(uAim[k].w, mix(uAim[k].w, 1., .55), dot(-to / r, uAim[k].xyz));
              // Small drops throw most of the light onwards, so a lamp is brightest when it shines at you.
              float onward = max(dot(to / r, ray), 0.), phase = .45 + .9 * onward * onward * onward * onward * onward * onward;
              here += uTint[k] * cone * phase / (1.2 + r2);
            }
            light += here * thick * width;
          }
          // The alpha channel carries the distance, for the smoothing to stop at edges.
          gl_FragColor = vec4(min(light * uHaze, vec3(6.)), -p.z);
        }`,
    });
    this.smooth = new THREE.ShaderMaterial({
      ...base, uniforms: { tMap: { value: null }, uStep: { value: new THREE.Vector2() }, uColour: { value: 0 } },
      fragmentShader: `
        uniform sampler2D tMap; uniform vec2 uStep; uniform float uColour; varying vec2 vUv;
        void main() {
          ivec2 here = ivec2(vUv / uStep), top = textureSize(tMap, 0) - 1; vec4 mid = texelFetch(tMap, here, 0), sum = vec4(0.); float z = uColour > .5 ? mid.a : mid.g, total = 0.;
          for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
            vec4 c = texelFetch(tMap, clamp(here + ivec2(x, y), ivec2(0), top), 0); float w = exp(-abs((uColour > .5 ? c.a : c.g) - z) / (.04 * z + .05)) + 1e-4;
            sum += c * w; total += w;
          }
          gl_FragColor = sum / total;
        }`,
    });
  }

  get shade(): THREE.Texture { return this.shades[1].texture; }
  get haze(): THREE.Texture { return this.hazes[1].texture; }

  setSize(w: number, h: number): void {
    const a = Math.max(2, w >> 1), b = Math.max(2, h >> 1);
    this.shades.forEach(t => t.setSize(a, b)); this.hazes.forEach(t => t.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2)));
    this.uniforms.uTexel.value.set(1 / a, 1 / b);
    this.uniforms.uFull.value.set(w, h);
  }

  /** Pick the lamps that matter for this view. */
  aim(camera: THREE.PerspectiveCamera, lamps: readonly HazeLamp[]): void {
    const u = this.uniforms, e = camera.matrixWorld.elements, near = this.near;
    u.uTan.value.set(Math.tan(camera.fov * Math.PI / 360) / camera.zoom * camera.aspect, Math.tan(camera.fov * Math.PI / 360) / camera.zoom);
    u.uRange.value.set(camera.near, camera.far);
    u.uWorld.value.copy(camera.matrixWorld);
    near.length = 0;
    for (const lamp of lamps) {
      const x = lamp.at.x - e[12], y = lamp.at.y - e[13], z = lamp.at.z - e[14], ahead = -(x * e[8] + y * e[9] + z * e[10]), d = Math.hypot(x, y, z);
      if (ahead < -9 || d > 72) continue;
      // Those near the edge of reach fade, so that none appears from one frame to the next.
      near.push({ lamp, worth: lamp.power * (1 - THREE.MathUtils.smoothstep(d, 44, 72)) * (1 - THREE.MathUtils.smoothstep(-ahead, 0, 9)) / (1 + d * .03) });
    }
    near.sort((a, b) => b.worth - a.worth);
    const n = Math.min(MAX, near.length), cut = near.length > MAX ? near[MAX].worth : 0;
    u.uCount.value = n;
    for (let i = 0; i < n; i++) {
      const { lamp, worth } = near[i], d = lamp.at.distanceTo(this.to.setFromMatrixPosition(camera.matrixWorld)), fade = (1 - THREE.MathUtils.smoothstep(d, 44, 72)) * Math.min(1, (worth - cut) / (cut * .25 + 1e-4));
      this.to.copy(lamp.at).applyMatrix4(camera.matrixWorldInverse); u.uLamp.value[i].set(this.to.x, this.to.y, this.to.z, 1);
      this.to.copy(lamp.aim).transformDirection(camera.matrixWorldInverse); u.uAim.value[i].set(this.to.x, this.to.y, this.to.z, lamp.cone);
      u.uTint.value[i].set(lamp.color.r, lamp.color.g, lamp.color.b).multiplyScalar(lamp.power * Math.max(0, fade));
    }
  }

  render(renderer: THREE.WebGLRenderer, quad: FullScreenQuad): void {
    const smooth = this.smooth.uniforms, pass = (material: THREE.ShaderMaterial, [raw, calm]: THREE.WebGLRenderTarget[], colour: number) => {
      quad.material = material; renderer.setRenderTarget(raw); quad.render(renderer);
      smooth.tMap.value = raw.texture; smooth.uStep.value.set(1 / raw.width, 1 / raw.height); smooth.uColour.value = colour;
      quad.material = this.smooth; renderer.setRenderTarget(calm); quad.render(renderer);
    };
    pass(this.look, this.shades, 0);
    if (this.hazy) pass(this.glow, this.hazes, 1);
  }

  /** Whether there is any haze to draw. */
  get hazy(): boolean { return this.uniforms.uHaze.value > 0 && this.uniforms.uCount.value > 0; }

  dispose(): void { [...this.shades, ...this.hazes].forEach(t => t.dispose()); this.look.dispose(); this.glow.dispose(); this.smooth.dispose(); }
}
