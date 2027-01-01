import * as THREE from 'three';
import { clamp, smoothstep } from '../../util/math';
import { mergeAll } from '../roadkit';
import { HALL_GLSL, hallUniforms } from './hall';
import { arenaHeight } from './layout';

/** The two colours the arena is lit in. Lamps show them pure; the light they throw is a little paler. */
export const CYAN = 0x00a8ff, AMBER = 0xff8c00, NIGHT = 0x0a0e17, ASPHALT = 0x1a1c22;

/** Repeatable random numbers, so the arena is the same every time. */
export function dice(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- lamps

export interface Lamp { x: number; y: number; z: number; color: THREE.Color; power: number; /** Lit by a real light when the player is near. */ real: boolean }

const WEST = -470, NORTH = -470, WIDE = 980, DEEP = 920;
/** Above this, a surface is on the bridge and lit by the lamps up there. */
const UPPER = 6.9;

/**
 * Every lamp in the arena. Their light is worked out once into a map seen from above, one for the ground and one
 * for the bridge, and every surface reads it from there. So hundreds of lamps cost as much as one.
 */
export class Lamps {
  readonly list: Lamp[] = [];
  readonly uniforms = {
    uLampLow: { value: null as THREE.Texture | null }, uLampHigh: { value: null as THREE.Texture | null },
    uLampBox: { value: new THREE.Vector4(WEST, NORTH, 1 / WIDE, 1 / DEEP) },
  };

  add(x: number, y: number, z: number, color: THREE.ColorRepresentation, power: number, real = false): void {
    this.list.push({ x, y, z, color: new THREE.Color(color), power, real });
  }

  bake(): void {
    const w = WIDE, h = DEEP, low = new Float32Array(w * h * 3), high = new Float32Array(w * h * 3);
    for (const { x, y, z, color, power } of this.list) {
      const rgb = color.toArray(), ground = arenaHeight(x, z, y), rise = Math.max(2.2, y - ground), reach = Math.min(70, rise * 4.2);
      for (let j = Math.max(0, Math.floor(z - NORTH - reach)); j < Math.min(h, z - NORTH + reach); j++) for (let i = Math.max(0, Math.floor(x - WEST - reach)); i < Math.min(w, x - WEST + reach); i++) {
        const dx = i + .5 + WEST - x, dz = j + .5 + NORTH - z, r2 = dx * dx + dz * dz;
        if (r2 > reach * reach) continue;
        const e = power * rise / (rise * rise + r2) ** 1.5 * (1 - smoothstep(reach * .55, reach, Math.sqrt(r2))), at = (j * w + i) * 3;
        // A lamp on the bridge lights the bridge; only a little of it gets past the deck to the ground.
        const up = ground > UPPER - 1 ? 1 : ground > 3 ? .8 : .35, down = ground > UPPER ? .12 : 1;
        for (let c = 0; c < 3; c++) { const v = e * rgb[c]; low[at + c] += v * down; high[at + c] += v * up; }
      }
    }
    const texture = (data: Float32Array) => {
      const half = new Uint16Array(w * h * 4);
      for (let i = 0; i < w * h; i++) { for (let c = 0; c < 3; c++) half[i * 4 + c] = THREE.DataUtils.toHalfFloat(data[i * 3 + c]); half[i * 4 + 3] = 15360; }
      const t = new THREE.DataTexture(half, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      return t;
    };
    this.uniforms.uLampLow.value = texture(low);
    this.uniforms.uLampHigh.value = texture(high);
  }

  /** Let a material see the lamps. `extra` goes in after them, for whatever else it does. */
  light<M extends THREE.Material>(material: M, extra?: (shader: THREE.WebGLProgramParametersWithUniforms) => void, id = 'plain'): M {
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.uniforms, hallUniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
        varying vec3 vLampAt; varying vec3 vLampN;`).replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 lampAt = vec4(transformed, 1.); vec3 lampN = objectNormal;
        #ifdef USE_INSTANCING
          lampAt = instanceMatrix * lampAt; lampN = mat3(instanceMatrix) * lampN;
        #endif
        #ifdef USE_BATCHING
          lampAt = batchingMatrix * lampAt; lampN = mat3(batchingMatrix) * lampN;
        #endif
        vLampAt = (modelMatrix * lampAt).xyz; vLampN = mat3(modelMatrix) * lampN;`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D uLampLow, uLampHigh; uniform vec4 uLampBox; varying vec3 vLampAt; varying vec3 vLampN;
        ${HALL_GLSL}
        vec3 lampLight(vec3 at, vec3 n) {
          // An upright face is lit by what falls on the ground in front of it, less so the higher it goes.
          vec2 uv = (at.xz + n.xz * 2.4 - uLampBox.xy) * uLampBox.zw;
          vec3 light = mix(texture2D(uLampLow, uv).rgb, texture2D(uLampHigh, uv).rgb, smoothstep(${(UPPER - .6).toFixed(1)}, ${(UPPER + .6).toFixed(1)}, at.y));
          float up = clamp(n.y, -1., 1.);
          float facing = up > 0. ? mix(.52, 1., up) : mix(.52, .16, -up);
          light *= facing;
          float inside = hallShare(at);
          if (inside > 0.) light = mix(light, hallLight(at, n), inside);
          return light;
        }`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse += lampLight(vLampAt, normalize(vLampN)) * diffuseColor.rgb;`);
      extra?.(shader);
    };
    material.customProgramCacheKey = () => `arena-${id}`;
    return material;
  }
}

// ---------------------------------------------------------------- building blocks

/** Metres along each side of the blocks that scenery is drawn in. */
const BLOCK = 240;

export type Finish = 'concrete' | 'steel' | 'glow';

/** Collects simple shapes by finish and hands them over as one mesh each. */
export class Kit {
  private readonly parts: Record<Finish, Map<string, THREE.BufferGeometry[]>> = { concrete: new Map(), steel: new Map(), glow: new Map() };

  add(finish: Finish, shape: THREE.BufferGeometry, color: THREE.ColorRepresentation, gain = 1): void {
    const g = shape.index ? shape.toNonIndexed() : shape, c = new THREE.Color(color).multiplyScalar(gain);
    g.deleteAttribute('uv');
    const rgb = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i);
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    // Kept apart by place, so that what is out of sight is not drawn.
    const p = g.attributes.position, cell = `${Math.floor(p.getX(0) / BLOCK)},${Math.floor(p.getZ(0) / BLOCK)}`, held = this.parts[finish].get(cell);
    if (held) held.push(g); else this.parts[finish].set(cell, [g]);
  }

  /** A box by its middle, turned by `yaw` and then tipped along its length by `pitch`. */
  box(finish: Finish, [w, h, d]: [number, number, number], x: number, y: number, z: number, yaw: number, color: THREE.ColorRepresentation, gain = 1, pitch = 0): void {
    const g = new THREE.BoxGeometry(w, h, d);
    if (pitch) g.rotateX(pitch);
    this.add(finish, g.rotateY(yaw).translate(x, y, z), color, gain);
  }

  /** A straight member from one place to another. */
  beam(finish: Finish, a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, color: THREE.ColorRepresentation, gain = 1): void {
    const d = b.clone().sub(a), flat = Math.hypot(d.x, d.z), g = new THREE.BoxGeometry(w, h, d.length());
    g.rotateX(-Math.atan2(d.y, flat)).rotateY(Math.atan2(d.x, d.z)).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    this.add(finish, g, color, gain);
  }

  finish(name: string, lamps: Lamps): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    const put = (finish: Finish, make: () => THREE.Material) => {
      const material = make();
      for (const list of this.parts[finish].values()) {
        const mesh = new THREE.Mesh(mergeAll(list)!, material);
        mesh.name = `${name}_${finish}`;
        mesh.receiveShadow = finish !== 'glow';
        mesh.layers.enable(1);
        group.add(mesh);
      }
    };
    put('concrete', () => lamps.light(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .78, envMapIntensity: .5 }), weathered, 'concrete'));
    put('steel', () => lamps.light(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .46, metalness: .45, envMapIntensity: .8 })));
    put('glow', () => new THREE.MeshBasicMaterial({ vertexColors: true }));
    return group;
  }
}

let noise: THREE.DataTexture | undefined;
/** Soft cloudy noise that repeats, for stains and patches. */
export function clouds(): THREE.DataTexture {
  if (noise) return noise;
  const n = 256, data = new Uint8Array(n * n), rng = dice(41), layers = [4, 8, 16, 32, 64].map(cells => ({ cells, at: Float32Array.from({ length: cells * cells }, rng) }));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let v = 0, share = .5;
    for (const { cells, at } of layers) {
      const u = x / n * cells, w = y / n * cells, i = Math.floor(u), j = Math.floor(w), a = smoothstep(0, 1, u - i), b = smoothstep(0, 1, w - j);
      const p = (k: number, l: number) => at[(l % cells) * cells + k % cells];
      v += share * ((p(i, j) * (1 - a) + p(i + 1, j) * a) * (1 - b) + (p(i, j + 1) * (1 - a) + p(i + 1, j + 1) * a) * b);
      share *= .55;
    }
    data[y * n + x] = clamp((v / 1.06 - .5) * 1.7 + .5, 0, 1) * 255;
  }
  noise = new THREE.DataTexture(data, n, n, THREE.RedFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.anisotropy = 4;
  noise.needsUpdate = true;
  return noise;
}

/** Rain streaks and grime on cast concrete. */
export const weathered = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  shader.uniforms.uClouds = { value: clouds() };
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uClouds;')
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 wn = abs(normalize(vLampN));
      vec2 face = wn.y > .7 ? vLampAt.xz : vec2(wn.x > wn.z ? vLampAt.z : vLampAt.x, vLampAt.y * .35);
      float stain = texture2D(uClouds, face * .045).r, fine = texture2D(uClouds, face * .41 + .3).r;
      diffuseColor.rgb *= .56 + .62 * stain + .26 * (fine - .5);`);
};
