import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { seeded } from './cityTextures';

export interface Spectator { x: number; y: number; z: number; yaw: number; /** 0 calm to 1 wild. */ mood: number }

const POSES = ['filmHigh', 'filmTwo', 'cheer', 'fist', 'crossed', 'clap', 'hooded', 'womanFilm', 'womanCheer', 'womanWatch'] as const;
const WILD = [0, 1, 2, 3, 5, 7, 8], CALM = [1, 4, 6, 7, 9, 5];
const SKIN = [0xf0c4a0, 0xe5b088, 0xd69c72, 0xb97b52, 0x8c5a3a, 0x5f3b28];
const TOP = [0x0e0f13, 0x15171e, 0x1d2230, 0x262626, 0x3a3d44, 0x5b1620, 0x7e1c22, 0x173a63, 0x2b3a2c, 0x8a8a8a, 0xbdb8ae, 0x4a3a2c, 0x35204a, 0xa85a1c];
const BOTTOM = [0x10131c, 0x182238, 0x1f2a44, 0x0c0c0e, 0x2a2724, 0x39352e];
const HAIR = [0x0b0908, 0x130e0b, 0x1f140d, 0x2f1c10, 0x5a3818, 0x8a6a3a];
const NEAR = 15;

export interface CrowdModels { geometry(name: string, level: 0 | 1): THREE.BufferGeometry }

let pending: Promise<CrowdModels> | undefined;
export function loadCrowdModels(): Promise<CrowdModels> {
  return pending ??= (async () => {
    const draco = new DRACOLoader().setDecoderPath('draco/');
    const { scene } = await new GLTFLoader().setDRACOLoader(draco).loadAsync('models/crowd.glb');
    draco.dispose();
    const found = new Map<string, THREE.BufferGeometry>();
    const c = new THREE.Color();
    scene.traverse(o => {
      if (!(o as THREE.Mesh).isMesh) return;
      const g = (o as THREE.Mesh).geometry, from = g.attributes.color, data = new Float32Array(from.count * 3);
      // The file stores the garment index and occlusion as a linear colour; undo that curve.
      for (let i = 0; i < from.count; i++) {
        c.setRGB(from.getX(i), from.getY(i), 0).convertLinearToSRGB();
        data[i * 3] = (Math.floor(c.r * 8) + .5) / 8;
        data[i * 3 + 1] = c.g;
      }
      g.setAttribute('color', new THREE.BufferAttribute(data, 3));
      found.set(o.name, g);
    });
    return { geometry(name, level) {
      const g = found.get(`${name}_LOD${level}`);
      if (!g) throw new Error(`crowd.glb has no ${name} at level ${level}`);
      return g;
    } };
  })();
}

/**
 * Every spectator on the lap in one draw. Clothes and colouring come from a
 * small lookup texture, poses and detail levels from the batch.
 */
export class Crowd {
  readonly mesh: THREE.BatchedMesh;
  private readonly ids: { near: number; far: number }[];
  private readonly level: Uint8Array;
  private readonly pose: number[];
  private wait = 0;
  /** Daylight on the crowd. The defaults leave the night street as it is. */
  readonly day = {
    uDay: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunLight: { value: new THREE.Color(0, 0, 0) },
    uSkyLight: { value: new THREE.Color(0, 0, 0) }, uGroundLight: { value: new THREE.Color(0, 0, 0) },
  };
  private readonly uniforms = {
    uTime: { value: 0 }, uHype: { value: .5 }, uLook: { value: null as THREE.DataTexture | null },
  };

  constructor(models: CrowdModels, private readonly people: Spectator[]) {
    const rng = seeded(4242);
    const pick = <T,>(list: readonly T[]) => list[Math.floor(rng() * list.length)];
    const shapes = POSES.map(p => [models.geometry(p, 0), models.geometry(p, 1)]);
    const vertices = shapes.flat().reduce((n, g) => n + g.attributes.position.count, 0);
    const indices = shapes.flat().reduce((n, g) => n + g.index!.count, 0);
    const mesh = this.mesh = new THREE.BatchedMesh(people.length, vertices, indices, this.material());
    mesh.name = 'crowd';
    mesh.sortObjects = false;
    this.ids = shapes.map(([near, far]) => ({ near: mesh.addGeometry(near), far: mesh.addGeometry(far) }));
    this.level = new Uint8Array(people.length).fill(1);

    const look = new Uint8Array(1024 * 4 * 4);
    const paint = (row: number, i: number, hex: number, gain: number, alpha: number) => {
      const c = new THREE.Color(hex), at = (row * 1024 + i) * 4;
      look[at] = Math.min(255, c.r * gain * 255); look[at + 1] = Math.min(255, c.g * gain * 255); look[at + 2] = Math.min(255, c.b * gain * 255); look[at + 3] = alpha * 255;
    };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    this.pose = people.map((p, i) => {
      const pose = pick(rng() < p.mood ? WILD : CALM);
      mesh.addInstance(this.ids[pose].far);
      const s = .94 + rng() * .1;
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw + (rng() - .5) * .5), new THREE.Vector3(s, s, s)));
      paint(0, i, pick(SKIN), .9, rng());
      paint(1, i, pick(TOP), .8 + rng() * .5, rng());
      paint(2, i, pick(BOTTOM), .8 + rng() * .5, p.mood);
      paint(3, i, pick(HAIR), 1, rng());
      return pose;
    });
    const texture = new THREE.DataTexture(look, 1024, 4);
    texture.needsUpdate = true;
    this.uniforms.uLook.value = texture;
  }

  /** `hype` runs from 0 to 1 and drives how hard everyone jumps and waves. */
  update(dt: number, eye: THREE.Vector3, hype: number): void {
    this.uniforms.uTime.value += dt;
    this.uniforms.uHype.value += (hype - this.uniforms.uHype.value) * Math.min(1, dt * 2);
    if ((this.wait -= dt) > 0) return;
    this.wait = .15;
    this.people.forEach((p, i) => {
      const d = Math.hypot(p.x - eye.x, p.z - eye.z);
      const level = d < NEAR + (this.level[i] ? 0 : 2) ? 0 : 1;
      if (level === this.level[i]) return;
      this.level[i] = level;
      this.mesh.setGeometryIdAt(i, this.ids[this.pose[i]][level ? 'far' : 'near']);
    });
  }

  private material(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      fog: true,
      uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), this.uniforms, this.day),
      vertexShader: `
        #include <common>
        #include <batching_pars_vertex>
        #include <fog_pars_vertex>
        attribute vec3 color;
        uniform sampler2D uLook; uniform float uTime, uHype;
        varying vec3 vTint, vN, vWorld, vLocal, vAhead; varying vec3 vMisc;
        void main() {
          #include <batching_vertex>
          float who = getIndirectIndex(gl_DrawID);
          int id = int(who + .5), region = int(floor(color.r * 8.));
          vec4 skin = texelFetch(uLook, ivec2(id, 0), 0), top = texelFetch(uLook, ivec2(id, 1), 0),
               bottom = texelFetch(uLook, ivec2(id, 2), 0), hair = texelFetch(uLook, ivec2(id, 3), 0);
          float phase = skin.a * 6.283, mood = bottom.a;
          vTint = region == 0 ? skin.rgb : region == 1 ? top.rgb : region == 2 ? bottom.rgb : region == 3 ? hair.rgb
            : region == 4 ? vec3(hair.a > .5 ? .42 : .03) : region == 5 ? vec3(.012) : region == 6 ? vec3(1.) : vec3(.7);
          vMisc = vec3(float(region), color.g, top.a);
          vec3 at = position;
          vLocal = at;
          // Weight shifting from foot to foot, jumping, and arms that pump when the noise builds.
          float beat = uTime * (3.4 + skin.a * 1.4) + phase, lively = mood * uHype;
          float high = smoothstep(.2, 1.5, at.y), arms = smoothstep(1.42, 1.85, at.y) * smoothstep(.10, .26, abs(at.x));
          at.x += sin(uTime * .9 + phase) * .035 * high + sin(beat * .5) * .03 * lively * high;
          at.y += max(0., sin(beat)) * .085 * lively;
          at.z += (sin(beat) * .13 * lively + sin(uTime * 1.3 + phase * 2.) * .012) * arms;
          at.y += sin(beat + .6) * .055 * lively * arms;
          vec4 world = modelMatrix * batchingMatrix * vec4(at, 1.);
          vWorld = world.xyz;
          vN = mat3(modelMatrix) * mat3(batchingMatrix) * normal;
          vAhead = normalize(mat3(modelMatrix) * mat3(batchingMatrix) * vec3(0., 0., 1.));
          vec4 mvPosition = viewMatrix * world;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        uniform float uTime, uDay; uniform vec3 uSunDir, uSunLight, uSkyLight, uGroundLight;
        varying vec3 vTint, vN, vWorld, vLocal, vAhead; varying vec3 vMisc;
        void main() {
          vec3 n = normalize(vN), eye = normalize(cameraPosition - vWorld);
          float ao = vMisc.y, back = dot(n, -vAhead), rim = pow(1. - max(dot(n, eye), 0.), 3.);
          vec3 base = vTint;
          // A chest print on some shirts.
          if (vMisc.x > .5 && vMisc.x < 1.5 && vMisc.z > .52) {
            float print = step(abs(vLocal.x), .085) * step(abs(vLocal.y - 1.29), .045) * step(.06, vLocal.z);
            base = mix(base, vec3(.62) * (vMisc.z > .8 ? vec3(1., .12, .14) : vec3(1.)), print * .8);
          }
          // Shop windows behind, street lamps above, neon and headlights in front.
          vec3 light = vec3(.030, .038, .075) * (.65 + .35 * n.y);
          light += vec3(1., .60, .30) * (max(back, 0.) * .34 + rim * smoothstep(-.35, .5, back) * .95);
          light += vec3(1., .66, .38) * pow(max(n.y * .75 + .25, 0.), 1.5) * .30;
          float side = fract(vWorld.z * .031);
          vec3 neon = mix(vec3(1., .10, .52), vec3(.20, .42, 1.), smoothstep(.35, .65, side));
          light += neon * max(-back, 0.) * .20 * (1.25 - .45 * smoothstep(.2, 1.7, vLocal.y));
          vec3 open = uSunLight * max(dot(n, uSunDir), 0.) + mix(uGroundLight, uSkyLight, n.y * .5 + .5);
          vec3 lit = base * mix(light, open, uDay) * mix(.22, 1., ao);
          if (vMisc.x > 5.5 && vMisc.x < 6.5) {
            // Screens glow; now and then a flash goes off.
            float shot = step(.988, fract(sin(floor(uTime * 7. + vMisc.z * 40.) * 12.9898 + vMisc.z * 78.233) * 43758.5453));
            lit = vec3(.72, .86, 1.) * (dot(n, vAhead) > .4 ? .8 + shot * 26. : 1.5) * mix(1., .35, uDay);
          }
          gl_FragColor = vec4(lit, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
  }
}
