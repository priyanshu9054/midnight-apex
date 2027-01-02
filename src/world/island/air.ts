import * as THREE from 'three';
import { clamp01, lerp } from '../../util/math';

/** One kind of day. Colours are linear light. */
interface Day {
  name: string;
  /** Compass bearing and height of the sun or moon, in degrees. Bearing 0 is +Z, 90 is +X. */
  bearing: number; height: number;
  sun: THREE.Color; top: THREE.Color; middle: THREE.Color; horizon: THREE.Color;
  /** Colour the haze takes on towards the sun. */
  glow: THREE.Color;
  cloudLit: THREE.Color; cloudShade: THREE.Color; fillSky: THREE.Color; fillGround: THREE.Color;
  cover: number; haze: number; exposure: number;
  /** Strength of the image-based light. */
  bounce: number;
  wet: number; rain: number; aurora: number;
  /** 1 when lamps, neon and headlights matter, 0 in full daylight. */
  dark: number;
  disc: number;
}

const rgb = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

export const DAYS: Day[] = [
  {
    name: 'Clear evening', bearing: 128, height: 17, sun: rgb(4.6, 3.05, 1.72),
    top: rgb(.115, .185, .33), middle: rgb(.40, .43, .50), horizon: rgb(.80, .66, .55), glow: rgb(1.75, 1.12, .60),
    cloudLit: rgb(1.45, 1.10, .84), cloudShade: rgb(.40, .37, .42), fillSky: rgb(.44, .50, .64), fillGround: rgb(.20, .17, .11),
    cover: .60, haze: .00026, exposure: .82, bounce: .55, wet: 0, rain: 0, aurora: 0, dark: 0, disc: 1,
  },
  {
    name: 'Heavy rain', bearing: 128, height: 38, sun: rgb(.42, .46, .50),
    top: rgb(.17, .20, .235), middle: rgb(.24, .275, .31), horizon: rgb(.345, .385, .415), glow: rgb(.40, .435, .455),
    cloudLit: rgb(.36, .40, .44), cloudShade: rgb(.13, .15, .18), fillSky: rgb(.46, .53, .60), fillGround: rgb(.13, .14, .12),
    cover: .96, haze: .0021, exposure: .95, bounce: .85, wet: 1, rain: 1, aurora: 0, dark: .45, disc: 0,
  },
  {
    name: 'Northern lights', bearing: 205, height: 42, sun: rgb(.15, .21, .34),
    top: rgb(.0035, .0065, .022), middle: rgb(.007, .017, .050), horizon: rgb(.013, .032, .072), glow: rgb(.018, .042, .078),
    cloudLit: rgb(.022, .036, .062), cloudShade: rgb(.005, .009, .020), fillSky: rgb(.040, .092, .125), fillGround: rgb(.012, .018, .020),
    cover: .22, haze: .00042, exposure: 1.02, bounce: .9, wet: .12, rain: 0, aurora: 1, dark: 1, disc: 0,
  },
  {
    name: 'Morning', bearing: 70, height: 33, sun: rgb(4.3, 3.75, 3.0),
    top: rgb(.085, .20, .46), middle: rgb(.30, .45, .66), horizon: rgb(.68, .74, .78), glow: rgb(1.12, 1.0, .82),
    cloudLit: rgb(1.45, 1.38, 1.30), cloudShade: rgb(.50, .56, .65), fillSky: rgb(.46, .60, .82), fillGround: rgb(.19, .19, .12),
    cover: .40, haze: .00024, exposure: .76, bounce: .55, wet: 0, rain: 0, aurora: 0, dark: 0, disc: 1,
  },
];

/** Values every island material reads. */
export const air = {
  uTime: { value: 0 },
  uWet: { value: 0 },
  uGlow: { value: rgb(1, 1, 1) },
  uSunView: { value: new THREE.Vector3(0, 1, 0) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColour: { value: rgb(1, 1, 1) },
  uEye: { value: new THREE.Vector3() },
  uDark: { value: 0 },
  uNoise: { value: null as THREE.Texture | null },
};

/** Repeating noise: broad, medium, fine and speckled, one per channel. */
function noiseTexture(): THREE.DataTexture {
  const N = 256, data = new Uint8Array(N * N * 4);
  const make = (cells: number, octaves: number, seed: number) => {
    const out = new Float32Array(N * N);
    let level = 1, total = 0, s = seed;
    for (let o = 0; o < octaves; o++, level *= .55) {
      const c = Math.min(N, cells << o), lattice = Float32Array.from({ length: c * c }, () => (s = (s * 48271) % 2147483647) / 2147483647);
      total += level;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const u = x * c / N, v = y * c / N, i = Math.floor(u), j = Math.floor(v);
        let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
        const i1 = (i + 1) % c, j1 = (j + 1) % c;
        out[y * N + x] += level * lerp(lerp(lattice[j * c + i], lattice[j * c + i1], a), lerp(lattice[j1 * c + i], lattice[j1 * c + i1], a), b);
      }
    }
    let lo = Infinity, hi = -Infinity;
    for (const v of out) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return out.map(v => (v - lo) / (hi - lo));
  };
  [make(4, 6, 11), make(8, 5, 523), make(24, 4, 977), make(128, 2, 3301)].forEach((layer, c) => layer.forEach((v, i) => { data[i * 4 + c] = v * 255; }));
  const texture = new THREE.DataTexture(data, N, N);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
air.uNoise.value = noiseTexture();

/** One channel of the island's noise picture, as a shader reads it at this place of the texture. */
export function noiseAt(u: number, v: number, channel: number): number {
  const { data, width } = (air.uNoise.value as THREE.DataTexture).image as { data: Uint8Array; width: number };
  const x = u * width - .5, y = v * width - .5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, m = width - 1;
  const at = (p: number, q: number) => data[((q & m) * width + (p & m)) * 4 + channel];
  return ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b) / 255;
}

type Shader = THREE.WebGLProgramParametersWithUniforms;
/** Gives a stock material the island's haze, and whatever else `more` adds. */
export function outdoors<T extends THREE.Material>(material: T, key: string, more?: (shader: Shader) => void): T {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, air);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uGlow, uSunView, uSunDir, uSunColour, uEye; uniform float uTime, uWet, uDark; uniform sampler2D uNoise;`)
      .replace('#include <fog_fragment>', `
        float fogFactor = 1. - exp(-pow(fogDensity * vFogDepth, 1.25));
        float toSun = max(dot(normalize(-vViewPosition), uSunView), 0.);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, uGlow, pow(toSun, 9.) * .7), fogFactor);
        // Triangles seen exactly edge-on can come out as not-a-number, which blur and bloom would spread.
        // Tested by its bits, since compilers are free to assume ordinary comparisons never meet one.
        uvec3 bits = floatBitsToUint(gl_FragColor.rgb) & 0x7f800000u;
        if (bits.r == 0x7f800000u || bits.g == 0x7f800000u || bits.b == 0x7f800000u) gl_FragColor = vec4(fogColor * .5, 1.);`);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime, uWet; uniform vec3 uEye;');
    more?.(shader);
  };
  material.customProgramCacheKey = () => `island-${key}`;
  return material;
}

/** The northern lights: `curtains(dir, up)`, for a shader with `uTime` and `uNoise`. */
export const AURORA_GLSL = `
  // Curtains: thin folded sheets, bright at the hem and fading upwards from green to violet.
  vec3 curtains(vec3 d, float up) {
    vec3 c = vec3(0.);
    for (int i = 0; i < 3; i++) {
      float k = float(i), alt = 1. + k * .22;
      vec2 p = d.xz / (up + .16) * alt;
      float fold = texture2D(uNoise, vec2(p.x * .050 + k * .31 + uTime * .0011, p.y * .018 + k * .17)).r;
      float line = p.y * .34 + (fold - .5) * 3.4 + k * .75 - .7;
      float sheet = exp(-pow(line * (line > 0. ? 1.05 : 4.2), 2.));
      float rays = .45 + .75 * texture2D(uNoise, vec2(p.x * .19 + fold * .9 + uTime * .004, .13 * k)).g;
      vec3 tint = mix(vec3(.05, 1., .42), vec3(.42, .16, .85), smoothstep(.15, 1.15, line));
      c += tint * sheet * rays * rays * .30 * smoothstep(.02, .20, up) * (1. - .22 * k);
    }
    return c;
  }`;

const skyFragment = `
  uniform vec3 uTop, uMiddle, uHorizon, uGlow, uSunDir, uSunColour, uCloudLit, uCloudShade, uBelow;
  uniform float uTime, uCover, uAurora, uDisc, uLow, uThick; uniform sampler2D uNoise;
  varying vec3 vDir;
  ${AURORA_GLSL}
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float cloud(vec2 p) {
    return texture2D(uNoise, p).r * .60 + texture2D(uNoise, p * 2.7 + .3).g * .28 + texture2D(uNoise, p * 7.1 - .2).b * .12;
  }
  void main() {
    vec3 d = normalize(vDir);
    float up = max(d.y, 0.), s = max(dot(d, uSunDir), 0.);
    vec3 c = mix(uHorizon, uMiddle, smoothstep(0., .24, up));
    c = mix(c, uTop, smoothstep(.10, .72, up));
    c = mix(c, uGlow, pow(s, 11.) * .62 * (1. - smoothstep(.0, .42, up)));
    if (uAurora > 0.) {
      vec2 g = d.xz / max(d.y, .05) * 90.; vec2 id = floor(g);
      float star = step(.9955, hash(id)) * smoothstep(.42, .05, length(fract(g) - .5)) * smoothstep(.03, .3, up);
      c += vec3(.75, .85, 1.) * star * (.35 + .65 * hash(id + 7.)) * uAurora * .8;
      c += curtains(d, up) * uAurora;
    }
    if (uDisc > 0.) c += uSunColour * (pow(s, 6000.) * 14. + pow(s, 260.) * .16 + pow(s, 24.) * .05) * uDisc;
    vec2 p = d.xz / (up + .16) * .055 + vec2(uTime * .00022, uTime * .0001);
    float n = cloud(p), m = cloud(p + uSunDir.xz * .017 + .001);
    float edge = 1. - uCover, body = smoothstep(edge, edge + .16, n * 1.12 - .02);
    float lit = clamp(.52 + (n - m) * 4.2, 0., 1.) * (1. - .45 * smoothstep(edge + .10, edge + .42, n));
    vec3 puff = mix(uCloudShade, uCloudLit, lit) + uGlow * pow(s, 8.) * .55 * (1. - body * .7) * uDisc;
    // In thick weather the cloud sinks into the haze, so a far mountain fades into the sky and not against it.
    c = mix(c, puff, body * smoothstep(.015 + .12 * uThick, .17 + .38 * uThick, up) * .92);
    c = mix(c, uHorizon, uThick * (1. - smoothstep(.08, .42, up)));
    c = mix(c, uBelow, uLow * smoothstep(.0, -.06, d.y));
    gl_FragColor = vec4(c, 1.);
  }`;

/** Sky, sun, haze and fill light, and the change from one kind of day to another. */
export class Air {
  readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  private readonly fill = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  private readonly maps: THREE.Texture[];
  private readonly from: Day;
  private readonly now: Day;
  private blend = 1;
  private readonly side = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  day = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, first: number, private readonly days = DAYS) {
    this.day = first;
    this.now = cloneDay(this.days[first]);
    this.from = cloneDay(this.days[first]);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(3600, 40, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uTime: air.uTime, uNoise: air.uNoise, uGlow: air.uGlow, uSunDir: air.uSunDir, uSunColour: air.uSunColour,
        uTop: { value: this.now.top }, uMiddle: { value: this.now.middle }, uHorizon: { value: this.now.horizon },
        uCloudLit: { value: this.now.cloudLit }, uCloudShade: { value: this.now.cloudShade }, uBelow: { value: rgb(0, 0, 0) },
        uCover: { value: 0 }, uAurora: { value: 0 }, uDisc: { value: 0 }, uLow: { value: 0 }, uThick: { value: 0 },
      },
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: skyFragment,
    }));
    this.sky.name = 'sky';
    this.sky.renderOrder = -1;
    this.sky.frustumCulled = false;
    this.sky.layers.enable(1);
    scene.fog = new THREE.FogExp2(0xffffff, .0004);
    scene.background = null;

    // Light from the whole sky, one map per kind of day.
    const pmrem = new THREE.PMREMGenerator(renderer), stage = new THREE.Scene(), tone = renderer.toneMapping;
    stage.add(this.sky);
    renderer.toneMapping = THREE.NoToneMapping;
    const u = this.sky.material.uniforms;
    u.uLow.value = 1;
    this.maps = this.days.map(day => {
      Object.assign(this.now, cloneDay(day), { top: this.now.top.copy(day.top), middle: this.now.middle.copy(day.middle), horizon: this.now.horizon.copy(day.horizon), cloudLit: this.now.cloudLit.copy(day.cloudLit), cloudShade: this.now.cloudShade.copy(day.cloudShade) });
      this.publish();
      u.uDisc.value = 0;
      u.uBelow.value.copy(day.fillGround).multiplyScalar(.75);
      return pmrem.fromScene(stage, 0, 1, 5000).texture;
    });
    u.uLow.value = 0;
    renderer.toneMapping = tone;
    pmrem.dispose();

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -58, right: 58, top: 58, bottom: -58, near: 1, far: 420 });
    this.sun.shadow.bias = -.0004;
    this.sun.shadow.normalBias = .06;
    scene.add(this.sky, this.fill, this.sun, this.sun.target);
    this.set(first, true);
  }

  get name(): string { return this.days[this.day].name; }
  get current(): Readonly<Day> { return this.now; }

  set(day: number, atOnce = false): void {
    mixDays(this.from, this.now, this.now, 0);
    this.day = day;
    this.blend = atOnce ? 1 : 0;
    mixDays(this.now, this.from, this.days[day], this.blend);
    this.scene.environment = this.maps[day];
    this.publish();
  }

  private publish(): void {
    const d = this.now, u = this.sky.material.uniforms, a = d.bearing * Math.PI / 180, h = d.height * Math.PI / 180;
    air.uSunDir.value.set(Math.sin(a) * Math.cos(h), Math.sin(h), Math.cos(a) * Math.cos(h));
    air.uSunColour.value.copy(d.sun);
    air.uGlow.value.copy(d.glow);
    air.uWet.value = d.wet;
    air.uDark.value = d.dark;
    u.uThick.value = d.rain;
    u.uCover.value = d.cover; u.uAurora.value = d.aurora; u.uDisc.value = d.disc;
    this.sun.color.copy(d.sun);
    this.fill.color.copy(d.fillSky);
    this.fill.groundColor.copy(d.fillGround);
    this.scene.environmentIntensity = d.bounce;
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(d.horizon);
    fog.density = d.haze;
    this.renderer.toneMappingExposure = d.exposure;
  }

  update(dt: number, camera: THREE.Camera): void {
    air.uTime.value += dt;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 2.4);
      const t = this.blend;
      mixDays(this.now, this.from, this.days[this.day], t * t * (3 - 2 * t));
      this.publish();
    }
    this.sky.position.copy(camera.position);
    air.uEye.value.copy(camera.position);
    air.uSunView.value.copy(air.uSunDir.value).transformDirection(camera.matrixWorldInverse);
    // The shadow map covers the road ahead. It moves in whole texels so edges stay still.
    const step = 116 / 2048, dir = air.uSunDir.value;
    camera.getWorldDirection(this.aim).setY(0).normalize().multiplyScalar(40).add(camera.position);
    this.side.set(dir.z, 0, -dir.x).normalize();
    const up = new THREE.Vector3().crossVectors(dir, this.side);
    const a = this.aim.dot(this.side), b = this.aim.dot(up);
    this.aim.addScaledVector(this.side, Math.round(a / step) * step - a).addScaledVector(up, Math.round(b / step) * step - b);
    this.sun.target.position.copy(this.aim);
    this.sun.position.copy(this.aim).addScaledVector(dir, 200);
  }
}

function cloneDay(day: Day): Day {
  const out = { ...day } as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(day)) if (value instanceof THREE.Color) out[key] = value.clone();
  return out as unknown as Day;
}

function mixDays(out: Day, a: Day, b: Day, t: number): void {
  const o = out as unknown as Record<string, unknown>, x = a as unknown as Record<string, unknown>, y = b as unknown as Record<string, unknown>;
  for (const key of Object.keys(o)) {
    if (o[key] instanceof THREE.Color) (o[key] as THREE.Color).lerpColors(x[key] as THREE.Color, y[key] as THREE.Color, t);
    else if (typeof o[key] === 'number') o[key] = lerp(x[key] as number, y[key] as number, clamp01(t));
  }
  out.name = b.name;
}
