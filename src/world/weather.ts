import * as THREE from 'three';
import { RAIN_GRIP } from '../core/Race';
import { lerp } from '../util/math';
import type { NightEnvironment } from './Environment';
import { AURORA_GLSL, air } from './island/air';
import { Rain } from './island/Rain';
import { downpour } from './roadkit';
import { lookFromAbove } from './roofs';

/** One kind of night. The first is how the city and the docks were built to look. */
interface Night { name: string; rain: number; aurora: number }
export const NIGHTS: Night[] = [
  { name: 'Clear night', rain: 0, aurora: 0 },
  { name: 'Heavy rain', rain: 1, aurora: 0 },
  { name: 'Northern lights', rain: 0, aurora: 1 },
];

/** Low cloud, lit from below by a whole city. */
const CLOUD = new THREE.Color(.040, .036, .052);
/** What the northern lights add to the light from above. */
const GREEN = new THREE.Color(.16, .62, .46);

/** The weather over the tracks that are always at night. The island has days of its own, in `island/air.ts`. */
export class NightWeather {
  private readonly rain = new Rain(11000, new THREE.Color(.46, .51, .62));
  private readonly uniforms = { uAurora: { value: 0 }, uCloud: { value: CLOUD }, uCover: { value: 0 }, uTime: air.uTime, uNoise: air.uNoise };
  private readonly fog: THREE.FogExp2;
  private readonly clear: { fog: THREE.Color; thick: number; above: THREE.Color; fill: number };
  private readonly above: THREE.HemisphereLight;
  private readonly now = { rain: 0, aurora: 0 };
  private from = { rain: 0, aurora: 0 };
  private blend = 1;
  private kind = 0;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, private readonly env: NightEnvironment, place: THREE.Object3D, road: readonly { x: number; z: number }[]) {
    this.fog = scene.fog as THREE.FogExp2;
    this.above = env.lights.find(l => (l as THREE.HemisphereLight).isHemisphereLight) as THREE.HemisphereLight;
    this.clear = { fog: this.fog.color.clone(), thick: this.fog.density, above: this.above.color.clone(), fill: this.above.intensity };
    const box = new THREE.Box2();
    for (const p of road) box.expandByPoint(new THREE.Vector2(p.x, p.z));
    lookFromAbove(renderer, scene, place, box.expandByScalar(40));

    const sky = env.sky.material as THREE.MeshBasicMaterial;
    sky.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vDir;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDir = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vDir; uniform vec3 uCloud; uniform float uAurora, uCover, uTime; uniform sampler2D uNoise;\n${AURORA_GLSL}`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
          vec3 dir = normalize(vDir); float up = max(dir.y, 0.);
          if (uAurora > .005) gl_FragColor.rgb += curtains(dir, up) * uAurora;
          if (uCover > .005) {
            vec2 at = dir.xz / (up + .16) * .10 + uTime * vec2(.0011, .0005);
            float body = texture2D(uNoise, at).r * .62 + texture2D(uNoise, at * 2.7 + .3).g * .38;
            gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uCloud * .8, uCloud * (.45 + 1.1 * body), smoothstep(.02, .30, up)), uCover * .94);
          }`);
    };
    sky.customProgramCacheKey = () => 'night-sky';
    sky.needsUpdate = true;
    scene.add(this.rain.mesh);
    // Shown while the shaders are being prepared, so that the first shower does not stop the picture.
    this.rain.mesh.visible = true;
  }

  get name(): string { return NIGHTS[this.kind].name; }
  /** How hard it is raining and how bright the northern lights are, 0 to 1. */
  get current(): Readonly<{ rain: number; aurora: number }> { return this.now; }
  /** What is left of a tyre's hold. */
  get grip(): number { return lerp(1, RAIN_GRIP, this.now.rain); }

  /** Move on to the next kind of night. */
  next(): string {
    this.from = { ...this.now };
    this.kind = (this.kind + 1) % NIGHTS.length;
    this.blend = 0;
    return this.name;
  }

  update(dt: number, camera: THREE.Camera): void {
    air.uTime.value += dt;
    air.uEye.value.copy(camera.position);
    const { now, from, clear } = this;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 2.4);
      const t = this.blend ** 2 * (3 - 2 * this.blend), to = NIGHTS[this.kind];
      now.rain = lerp(from.rain, to.rain, t);
      now.aurora = lerp(from.aurora, to.aurora, t);
      this.fog.color.copy(clear.fog).lerp(CLOUD, .55 * now.rain);
      this.fog.density = clear.thick * (1 + .75 * now.rain - .2 * now.aurora);
      this.above.color.copy(clear.above).lerp(GREEN, .55 * now.aurora);
      this.above.intensity = clear.fill * (1 + .9 * now.aurora);
      this.uniforms.uAurora.value = now.aurora;
      this.uniforms.uCover.value = now.rain;
      // The wet road mirrors the sky only when there is something in it to see.
      if (now.aurora > .01) this.env.sky.layers.enable(1); else this.env.sky.layers.disable(1);
      downpour.uSoak.value = now.rain;
    }
    downpour.uRainTime.value = air.uTime.value % 600;
    this.rain.update(now.rain);
  }
}
