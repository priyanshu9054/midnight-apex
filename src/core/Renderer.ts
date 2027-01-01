import * as THREE from 'three';
import { damp } from '../util/math';
import { PostFx } from './PostFx';

export type QualityPreset = 'low' | 'medium' | 'high';

export interface QualitySettings {
  pixelRatio: number;
  /** The resolution may fall to this share of `pixelRatio` when the GPU cannot keep up. */
  floor: number;
  samples: number;
  bloom: boolean;
  bloomStrength: number;
  shadows: boolean;
  anisotropy: number;
  /** Width of the road's mirror image in pixels. 0 turns it off. */
  mirror: number;
  /** Live reflections on bodywork. */
  probe: boolean;
  /** Smoke, spray and spark budget. */
  particles: number;
}

export const QUALITY: Record<QualityPreset, QualitySettings> = {
  low: { pixelRatio: 1.0, floor: .6, samples: 0, bloom: false, bloomStrength: 0, shadows: false, anisotropy: 2, mirror: 0, probe: false, particles: 120 },
  medium: { pixelRatio: 1.0, floor: .7, samples: 4, bloom: true, bloomStrength: .15, shadows: true, anisotropy: 4, mirror: 512, probe: true, particles: 260 },
  high: { pixelRatio: 1.5, floor: .55, samples: 4, bloom: true, bloomStrength: .17, shadows: true, anisotropy: 8, mirror: 800, probe: true, particles: 420 },
};

/**
 * Film response shared by the composer and the no-composer path. A plain
 * per-channel curve turns bright reds orange and blues violet; blending in a
 * version that scales all channels together keeps tail lights red.
 */
const FILM = `
  vec3 filmCurve(vec3 x) { return clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.); }
  vec3 filmTone(vec3 color) {
    float peak = max(max(color.r, color.g), max(color.b, 1e-5));
    vec3 split = filmCurve(color);
    vec3 joined = color / peak * filmCurve(vec3(peak)).r;
    joined = mix(joined, vec3(filmCurve(vec3(peak)).r), smoothstep(2.2, 16., peak) * .62);
    return mix(split, joined, .72);
  }`;
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `${FILM}\nvec3 CustomToneMapping( vec3 color ) { return filmTone(color * toneMappingExposure); }`,
);

/** Everything between the HDR frame and the screen, in one pass. */
const FinishShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tGlow: { value: null as THREE.Texture | null },
    uGlow: { value: .1 },
    uExposure: { value: 1 },
    uTime: { value: 0 },
    uAspect: { value: 1.78 },
    /** 0 parked, 1 flat out. */
    uSpeed: { value: 0 },
    uNitro: { value: 0 },
    uImpact: { value: 0 },
    /** 1 for the night grade, 0 for open daylight: less vignette, softer shadows. */
    uNight: { value: 1 },
    /** Screen position of the point the car is travelling towards. */
    uFocus: { value: new THREE.Vector2(.5, .56) },
    /** Centre and radii of the player's car on screen, kept sharp. */
    uCar: { value: new THREE.Vector4(.5, .3, .2, .2) },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `
    uniform sampler2D tDiffuse, tGlow; uniform float uGlow, uExposure, uTime, uAspect, uSpeed, uNitro, uImpact, uNight; uniform vec2 uFocus; uniform vec4 uCar;
    varying vec2 vUv;
    ${FILM}
    float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    void main() {
      vec2 away = vUv - uFocus;
      float reach = length(away * vec2(uAspect, 1.));
      float sharp = smoothstep(.75, 1.25, length((vUv - uCar.xy) / uCar.zw));
      float blur = (uSpeed * uSpeed * .062 + uNitro * .022) * smoothstep(.10, .85, reach) * sharp;
      vec3 color;
      if (blur > .0012) {
        color = vec3(0.);
        float jitter = hash(gl_FragCoord.xy + fract(uTime) * 61.) ;
        for (int i = 0; i < 9; i++) color += texture2D(tDiffuse, vUv - away * blur * (float(i) + jitter - 1.) / 9. * 2.).rgb;
        color /= 9.;
      } else color = texture2D(tDiffuse, vUv).rgb;
      // The lens splits colour a little at the edge of frame, more under nitro or a hit.
      float split = (.0006 + .0026 * uNitro + .006 * uImpact) * smoothstep(.35, 1.1, reach);
      if (split > .0008) {
        color.r = mix(color.r, texture2D(tDiffuse, vUv + away * split * 2.).r, .85);
        color.b = mix(color.b, texture2D(tDiffuse, vUv - away * split * 2.).b, .85);
      }
      color += texture2D(tGlow, vUv).rgb * uGlow;
      color *= uExposure * (1. - mix(.24, .58, uNight) * smoothstep(.42, 1.18, length((vUv - .5) * vec2(uAspect * .82, 1.12))));
      color = filmTone(color);
      // Grade: near-neutral shadows, warm highlights, a firm toe.
      float luma = dot(color, vec3(.2126, .7152, .0722));
      color = mix(color, color * vec3(.955, .985, 1.065), (1. - smoothstep(0., .34, luma)) * .8);
      color = mix(color, color * vec3(1.045, 1.0, .955), smoothstep(.4, .95, luma));
      color = mix(vec3(luma), color, mix(1.14, 1.07, uNight));
      color = mix(color, color * color * (3. - 2. * color), mix(.12, .26, uNight));
      color = pow(max(color, 0.), vec3(1. / 2.2));
      color += (hash(gl_FragCoord.xy + fract(uTime * 7.) * 97.) - .5) * .018;
      gl_FragColor = vec4(color, 1.);
    }`,
};

export interface Motion { speed: number; nitro: number; impact: number; chase: boolean }

export class RendererCore {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** Called when the preset changes so other systems can follow. */
  onQuality?: (settings: QualitySettings) => void;
  /** Set to false to hold the resolution still, for captures and measurements. */
  adaptive = true;

  private post: PostFx | null = null;
  private preset: QualityPreset = 'high';
  private scale = 1;
  private slow = 0;
  private fast = 0;
  private frame = 1 / 60;
  /** Frame time before the last cut, and how long to leave the resolution alone if a cut did nothing. */
  private before = 0;
  private hold = 0;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      // The post chain resolves its own multisampled target.
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.CustomToneMapping;
    this.renderer.toneMappingExposure = .92;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // With post-processing, each pass resets the counters. Accumulate across the
    // whole frame instead so the draw-call readout means something.
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.2, 2600);

    this.setQuality('high');
    window.addEventListener('resize', this.onResize);
  }

  get settings(): QualitySettings { return QUALITY[this.preset]; }

  setQuality(preset: QualityPreset): void {
    this.preset = preset;
    const q = QUALITY[preset];
    this.scale = 1;
    this.slow = this.fast = 0;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
    this.renderer.shadowMap.enabled = q.shadows;

    this.post?.dispose();
    this.post = null;

    if (q.bloom) {
      this.post = new PostFx(this.renderer, q.samples, new THREE.ShaderMaterial({
        ...FinishShader, uniforms: THREE.UniformsUtils.clone(FinishShader.uniforms), depthTest: false, depthWrite: false, toneMapped: false,
      }));
      this.post.finish.uniforms.uGlow.value = q.bloomStrength;
      this.resizePost();
    }
    this.onQuality?.(q);
  }

  /**
   * Draw everything once, including what is hidden or behind the camera, so the
   * driver builds every shader and uploads every texture before the race and not during it.
   */
  prewarm(): void {
    const seen: [THREE.Object3D, boolean, boolean][] = [];
    const lit = new Set<THREE.Object3D>();
    this.scene.traverseVisible(o => { if ((o as THREE.Light).isLight) lit.add(o); });
    this.scene.traverse(o => {
      seen.push([o, o.visible, o.frustumCulled]);
      // The number of lights is compiled into the shaders, so that has to stay as it will be.
      o.visible = (o as THREE.Light).isLight ? lit.has(o) : true;
      o.frustumCulled = false;
    });
    const layers = this.camera.layers.mask;
    this.camera.layers.enable(1);
    if (this.post) this.post.render(this.scene, this.camera);
    else this.renderer.render(this.scene, this.camera);
    this.camera.layers.mask = layers;
    for (const [o, visible, culled] of seen) { o.visible = visible; o.frustumCulled = culled; }
  }

  get quality(): QualityPreset {
    return this.preset;
  }

  /** How much of the night grade to use. */
  night = 1;

  /** `dt` is the real time since the last frame. */
  render(dt = 1 / 60, motion?: Motion): void {
    if (this.adaptive) this.adapt(dt);
    this.renderer.info.reset();
    if (this.post) {
      const u = this.post.finish.uniforms;
      u.uTime.value = (u.uTime.value + dt) % 64;
      u.uExposure.value = this.renderer.toneMappingExposure;
      u.uAspect.value = this.camera.aspect;
      u.uNight.value = this.night;
      if (motion) {
        u.uSpeed.value = damp(u.uSpeed.value, motion.speed, 5, dt);
        u.uNitro.value = damp(u.uNitro.value, motion.nitro, 7, dt);
        u.uImpact.value = motion.impact;
        // The chase car fills the lower middle; from the bonnet only the car's own nose stays sharp.
        if (motion.chase) u.uCar.value.set(.5, .27, .25, .30); else u.uCar.value.set(.5, 0, .5, .24);
      }
      this.post.render(this.scene, this.camera);
    } else this.renderer.render(this.scene, this.camera);
  }

  /** Trade resolution for frame rate, slowly, and only when frames are really being missed. */
  private adapt(dt: number): void {
    if (dt > .2 || document.hidden) return;
    this.frame = this.frame * .94 + dt * .06;
    this.hold = Math.max(0, this.hold - dt);
    if (this.frame <= 1 / 52) this.before = 0;
    this.slow = this.frame > 1 / 52 ? this.slow + dt : 0;
    this.fast = this.frame < 1 / 58 ? this.fast + dt : 0;
    const { floor, pixelRatio } = this.settings;
    let next = this.scale;
    if (this.slow > 1.4) {
      if (this.before && this.frame > this.before * .95) {
        // Fewer pixels did not help, so something else sets the pace: a 30 Hz cap or the processor. Take the sharp picture back.
        next = Math.min(1, this.scale / .86);
        this.before = 0;
        this.hold = 45;
      } else if (this.hold > 0) this.slow = 0;
      else {
        next = Math.max(floor, this.scale * .86);
        this.before = this.frame;
      }
    }
    else if (this.fast > 14 && this.scale < 1) next = Math.min(1, this.scale * 1.08);
    if (next === this.scale) return;
    this.scale = next;
    this.slow = this.fast = 0;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatio) * next);
    this.resizePost();
  }

  get resolutionScale(): number { return this.scale; }

  get info() {
    return this.renderer.info;
  }

  private onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.resizePost();
  };

  private resizePost(): void {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post?.setSize(size.x, size.y);
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.post?.dispose();
    this.renderer.dispose();
  }
}
