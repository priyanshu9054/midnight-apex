import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { DepthFx, type HazeLamp } from './DepthFx';

const LEVELS = 6;
const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

/**
 * HDR frame, glow and finishing pass. The scene is drawn into one multisampled
 * target that is resolved exactly once; everything after that is single-sampled.
 */
export class PostFx {
  private readonly scene: THREE.WebGLRenderTarget;
  private readonly mips: THREE.WebGLRenderTarget[] = [];
  private readonly quad = new FullScreenQuad();
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  /** Shading and haze from the depth of the picture, where the quality setting pays for it. */
  readonly depth?: DepthFx;

  constructor(private readonly renderer: THREE.WebGLRenderer, samples: number, readonly finish: THREE.ShaderMaterial, deep = false) {
    this.scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    if (deep) {
      this.scene.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
      this.depth = new DepthFx(this.scene.depthTexture);
      finish.uniforms.tShade.value = this.depth.shade;
      finish.uniforms.tHaze.value = this.depth.haze;
    }
    for (let i = 0; i < LEVELS; i++) this.mips.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    const base = { vertexShader, depthTest: false, depthWrite: false, toneMapped: false };
    this.down = new THREE.ShaderMaterial({
      ...base,
      uniforms: { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 }, uThreshold: { value: 1 } },
      fragmentShader: `
        uniform sampler2D tMap; uniform vec2 uTexel; uniform float uFirst, uThreshold; varying vec2 vUv;
        vec3 tap(float x, float y) { return min(texture2D(tMap, vUv + uTexel * vec2(x, y)).rgb, vec3(24.)); }
        // Weighting each block by its brightness stops single hot pixels from flickering.
        vec3 block(vec3 a, vec3 b, vec3 c, vec3 d) {
          vec3 m = (a + b + c + d) * .25;
          return uFirst > .5 ? m / (1. + max(m.r, max(m.g, m.b)) * .35) : m;
        }
        void main() {
          vec3 a = tap(-2., -2.), b = tap(0., -2.), c = tap(2., -2.), d = tap(-2., 0.), e = tap(0., 0.), f = tap(2., 0.),
               g = tap(-2., 2.), h = tap(0., 2.), i = tap(2., 2.), j = tap(-1., -1.), k = tap(1., -1.), l = tap(-1., 1.), m = tap(1., 1.);
          vec3 color = block(j, k, l, m) * .5 + (block(a, b, d, e) + block(b, c, e, f) + block(d, e, g, h) + block(e, f, h, i)) * .125;
          if (uFirst > .5) {
            float peak = max(color.r, max(color.g, color.b));
            float knee = clamp(peak - uThreshold + .3, 0., .6);
            color *= max(peak - uThreshold, knee * knee / 1.2) / max(peak, 1e-4);
          }
          gl_FragColor = vec4(color, 1.);
        }`,
    });
    this.up = new THREE.ShaderMaterial({
      ...base, blending: THREE.AdditiveBlending, transparent: true,
      uniforms: { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } },
      fragmentShader: `
        uniform sampler2D tMap; uniform vec2 uTexel; uniform float uGain; varying vec2 vUv;
        vec3 tap(float x, float y) { return texture2D(tMap, vUv + uTexel * vec2(x, y)).rgb; }
        void main() {
          vec3 c = tap(0., 0.) * 4. + (tap(-1., 0.) + tap(1., 0.) + tap(0., -1.) + tap(0., 1.)) * 2.
            + tap(-1., -1.) + tap(1., -1.) + tap(-1., 1.) + tap(1., 1.);
          gl_FragColor = vec4(c / 16. * uGain, 1.);
        }`,
    });
    finish.uniforms.tDiffuse.value = this.scene.texture;
    finish.uniforms.tGlow.value = this.mips[0].texture;
  }

  setSize(width: number, height: number): void {
    const w = Math.max(2, Math.round(width)), h = Math.max(2, Math.round(height));
    this.scene.setSize(w, h);
    this.depth?.setSize(w, h);
    this.mips.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, lamps: readonly HazeLamp[] = []): void {
    const r = this.renderer, clear = r.autoClear;
    r.setRenderTarget(this.scene);
    r.render(scene, camera);
    r.autoClear = false;
    if (this.depth) { this.depth.aim(camera, lamps); this.depth.render(r, this.quad); this.finish.uniforms.uHaze.value = this.depth.hazy ? 1 : 0; }
    // ---- glow: shrink six times, then add each level back into the one above
    this.quad.material = this.down;
    let from: THREE.WebGLRenderTarget = this.scene;
    this.mips.forEach((to, i) => {
      this.down.uniforms.tMap.value = from.texture;
      this.down.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
      this.down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      r.setRenderTarget(to);
      this.quad.render(r);
      from = to;
    });
    this.quad.material = this.up;
    for (let i = LEVELS - 1; i > 0; i--) {
      this.up.uniforms.tMap.value = this.mips[i].texture;
      this.up.uniforms.uTexel.value.set(1 / this.mips[i].width, 1 / this.mips[i].height);
      this.up.uniforms.uGain.value = .82;
      r.setRenderTarget(this.mips[i - 1]);
      this.quad.render(r);
    }
    this.quad.material = this.finish;
    r.setRenderTarget(null);
    this.quad.render(r);
    r.autoClear = clear;
  }

  dispose(): void {
    this.scene.depthTexture?.dispose();
    this.scene.dispose();
    this.depth?.dispose();
    this.mips.forEach(t => t.dispose());
    this.down.dispose();
    this.up.dispose();
    this.finish.dispose();
    this.quad.dispose();
  }
}
