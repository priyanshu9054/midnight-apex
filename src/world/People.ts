import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { HALL_GLSL, hallUniforms } from './arena/hall';

/**
 * Sixteen people from the Microsoft Rocketbox library, built by art/scripts/import_people.py.
 * They share one skeleton, so any of them can play any clip: every joint of every clip on every
 * body is worked out once, kept in one picture, and read by the shader for as many people as stand about.
 */
export const CLIPS = ['idle', 'look', 'text', 'cheer', 'arms', 'dance', 'clap', 'wave', 'film', 'high', 'flag'] as const;
export type Clip = typeof CLIPS[number];
export const clipOf = (name: Clip): number => CLIPS.indexOf(name);
/** The first ten are men, the rest women. */
export const PEOPLE = 16, MEN = 10;
const SHEET = 1024;

interface Info {
  bones: number; parents: number[]; frames: number; hand: number; head: number;
  rest: [number, number]; hips: [number, number]; sit: [number, number]; turns: [number, number]; drive: [number, number];
  /** The cars there are seats for, and how far the wheel is turned in the outer poses. */
  cars: string[]; lock: number;
  seconds: number[][]; phones: (number[] | null)[][];
}

export interface PeopleModels {
  geometry(person: number, level: 0 | 1 | 2): THREE.BufferGeometry;
  readonly skins: THREE.DataArrayTexture;
  readonly moves: THREE.DataTexture;
  /** Seconds each clip lasts, men then women. */
  readonly seconds: Float32Array;
  /** Where the right hand is in a clip, `t` from 0 to 1, in the person's own axes. */
  hand(person: number, clip: Clip, t: number, to: THREE.Matrix4): THREE.Matrix4;
  /** Joints, with the phone as the last. */
  readonly joints: number;
  readonly frames: number;
  readonly neck: THREE.Vector3[];
  /** One person in the seat of one car, from full left lock to full right in `SEAT_ROWS` rows, and the turn of the wheel in the last. */
  seat(person: number, car: string): { moves: THREE.DataTexture; lock: number };
}
const SEAT_ROWS = 9;

async function sheets(size: number): Promise<THREE.DataArrayTexture> {
  const data = new Uint8Array(size * size * 4 * PEOPLE), canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const images = await Promise.all(Array.from({ length: PEOPLE }, (_, i) => new THREE.ImageLoader().loadAsync(`textures/people/${i}.webp`)));
  const x0 = size * 5 / 8, y0 = size * 5 / 8, tall = size * 3 / 16;
  images.forEach((image, i) => {
    g.drawImage(image, 0, 0, size, size);
    const px = g.getImageData(0, 0, size, size).data;
    // Under the hair lies a grey copy that says where it is see-through.
    for (let y = y0; y < y0 + tall; y++) for (let x = x0; x < size; x++) px[(y * size + x) * 4 + 3] = px[((y + tall) * size + x) * 4];
    data.set(px, i * size * size * 4);
  });
  const t = new THREE.DataArrayTexture(data, size, size, PEOPLE);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Every joint of every clip on every body, as the three rows of what moves a point from rest to there. */
function choreograph(info: Info, bin: ArrayBuffer) {
  const J = info.bones, F = info.frames, K = J + 1, C = CLIPS.length, wide = K * 3 * C;
  const floats = (k: 'rest' | 'hips' | 'sit') => new Float32Array(bin, info[k][0], info[k][1]), shorts = (k: 'turns' | 'drive') => new Int16Array(bin, info[k][0], info[k][1]);
  const rest = floats('rest'), hips = floats('hips'), sit = floats('sit'), turns = shorts('turns'), drive = shorts('drive');
  const out = new Uint16Array(wide * F * PEOPLE * 4), half = THREE.DataUtils.toHalfFloat;
  const offset = new Float32Array(J * 3), world = new Float32Array(J * 16), local = new Float32Array(J * 4), m = new THREE.Matrix4(), a = new THREE.Matrix4(), b = new THREE.Matrix4(), hands = new Map<number, Float32Array>();
  const row = (into: Uint16Array, at: number, r0: number, r1: number, r2: number, r3: number) => { into[at] = half(r0); into[at + 1] = half(r1); into[at + 2] = half(r2); into[at + 3] = half(r3); };
  /** Where each joint hangs on the one before it, seen from there. */
  const hang = (p: number) => {
    const mine = p * J * 16;
    for (let j = 1; j < J; j++) {
      const q = mine + info.parents[j] * 16, o = mine + j * 16, d = [0, 1, 2].map(k => rest[o + 12 + k] - rest[q + 12 + k]);
      for (let k = 0; k < 3; k++) offset[j * 3 + k] = rest[q + k * 4] * d[0] + rest[q + k * 4 + 1] * d[1] + rest[q + k * 4 + 2] * d[2];
    }
  };
  /** One pose of the person last hung, from the turns in `local`, written from texel `at` on. */
  const pose = (p: number, hx: number, hy: number, hz: number, into: Uint16Array, at: number) => {
    const mine = p * J * 16;
    for (let j = 0; j < J; j++) {
      const x = local[j * 4], y = local[j * 4 + 1], z = local[j * 4 + 2], w = local[j * 4 + 3], o = j * 16;
      const r0 = 1 - 2 * (y * y + z * z), r1 = 2 * (x * y + z * w), r2 = 2 * (x * z - y * w), r4 = 2 * (x * y - z * w), r5 = 1 - 2 * (x * x + z * z), r6 = 2 * (y * z + x * w), r8 = 2 * (x * z + y * w), r9 = 2 * (y * z - x * w), r10 = 1 - 2 * (x * x + y * y);
      const u = info.parents[j] * 16;
      if (j === 0) {
        world[0] = r0; world[1] = r1; world[2] = r2; world[4] = r4; world[5] = r5; world[6] = r6; world[8] = r8; world[9] = r9; world[10] = r10;
        world[12] = hx; world[13] = hy; world[14] = hz;
      } else for (let k = 0; k < 3; k++) {
        const A = world[u + k], B = world[u + 4 + k], D = world[u + 8 + k];
        world[o + k] = A * r0 + B * r1 + D * r2; world[o + 4 + k] = A * r4 + B * r5 + D * r6; world[o + 8 + k] = A * r8 + B * r9 + D * r10;
        world[o + 12 + k] = A * offset[j * 3] + B * offset[j * 3 + 1] + D * offset[j * 3 + 2] + world[u + 12 + k];
      }
      // From rest to here: this joint's matrix after the undoing of its rest.
      const r = mine + j * 16, tx = rest[r + 12], ty = rest[r + 13], tz = rest[r + 14];
      for (let k = 0; k < 3; k++) {
        const A = world[o + k], B = world[o + 4 + k], D = world[o + 8 + k];
        const s0 = A * rest[r] + B * rest[r + 4] + D * rest[r + 8], s1 = A * rest[r + 1] + B * rest[r + 5] + D * rest[r + 9], s2 = A * rest[r + 2] + B * rest[r + 6] + D * rest[r + 10];
        row(into, (at + j * 3 + k) * 4, s0, s1, s2, world[o + 12 + k] - s0 * tx - s1 * ty - s2 * tz);
      }
    }
  };
  for (let p = 0; p < PEOPLE; p++) {
    const sex = p < MEN ? 0 : 1, high = rest[p * J * 16 + 13];
    hang(p);
    for (let c = 0; c < C; c++) {
      const phone = info.phones[sex][c], keep = new Float32Array(F * 16);
      hands.set(p * C + c, keep);
      for (let f = 0; f < F; f++) {
        const q = ((sex * C + c) * F + f) * J * 4, h = ((sex * C + c) * F + f) * 3, at = (p * F + f) * wide + c * K * 3;
        for (let i = 0; i < J * 4; i++) local[i] = turns[q + i] / 32767;
        pose(p, hips[h] * high, hips[h + 1] * high, hips[h + 2] * high, out, at);
        keep.set(world.subarray(info.hand * 16, info.hand * 16 + 15), f * 16); keep[f * 16 + 15] = 1;
        // The phone rides in the right hand, or is folded up to nothing.
        if (phone) {
          const e = m.multiplyMatrices(a.fromArray(keep, f * 16), b.fromArray(phone)).elements;
          for (let k = 0; k < 3; k++) row(out, (at + J * 3 + k) * 4, e[k], e[4 + k], e[8 + k], e[12 + k]);
        } else for (let k = 0; k < 3; k++) row(out, (at + J * 3 + k) * 4, 0, 0, 0, k === 1 ? .9 : 0);
      }
    }
  }
  const moves = new THREE.DataTexture(out, wide, F * PEOPLE, THREE.RGBAFormat, THREE.HalfFloatType);
  moves.needsUpdate = true;
  const neck = Array.from({ length: PEOPLE }, (_, p) => new THREE.Vector3().fromArray(rest, (p * J + info.head) * 16 + 12));
  const seat = (p: number, car: string) => {
    const mine = (Math.max(0, info.cars.indexOf(car)) * PEOPLE + p), rows = new Uint16Array(K * 3 * SEAT_ROWS * 4);
    hang(p);
    for (let f = 0; f < SEAT_ROWS; f++) {
      // The file has three poses; the ones between are turned there joint by joint, which keeps arms as long as they are.
      const t = f / (SEAT_ROWS - 1) * 2, from = Math.min(1, Math.floor(t)), k = t - from, q = (mine * 3 + from) * J * 4;
      for (let j = 0; j < J; j++) {
        let dot = 0, size = 0;
        for (let i = 0; i < 4; i++) dot += drive[q + j * 4 + i] * drive[q + (J + j) * 4 + i];
        for (let i = 0; i < 4; i++) { const v = local[j * 4 + i] = drive[q + j * 4 + i] * (1 - k) + drive[q + (J + j) * 4 + i] * k * Math.sign(dot || 1); size += v * v; }
        for (let i = 0; i < 4; i++) local[j * 4 + i] /= Math.sqrt(size);
      }
      pose(p, sit[mine * 3], sit[mine * 3 + 1], sit[mine * 3 + 2], rows, f * K * 3);
      for (let k = 0; k < 3; k++) row(rows, ((f * K + J) * 3 + k) * 4, 0, 0, 0, k === 1 ? .5 : 0);
    }
    const t = new THREE.DataTexture(rows, K * 3, SEAT_ROWS, THREE.RGBAFormat, THREE.HalfFloatType);
    t.needsUpdate = true;
    return { moves: t, lock: info.lock };
  };
  return { moves, neck, seat, hand: (p: number, clip: Clip, t: number, to: THREE.Matrix4) => to.fromArray(hands.get(p * C + clipOf(clip))!, Math.floor((t - Math.floor(t)) * F) * 16) };
}

let pending: Promise<PeopleModels> | undefined;
export function loadPeople(): Promise<PeopleModels> {
  return pending ??= (async () => {
    const draco = new DRACOLoader().setDecoderPath('draco/');
    const files = new THREE.FileLoader();
    const small = matchMedia('(pointer: coarse)').matches;
    const [{ scene }, info, bin, skins] = await Promise.all([
      new GLTFLoader().setDRACOLoader(draco).loadAsync('models/people.glb'),
      files.loadAsync('models/people.json').then(t => JSON.parse(t as string) as Info),
      new THREE.FileLoader().setResponseType('arraybuffer').loadAsync('models/people.bin') as Promise<ArrayBuffer>,
      sheets(small ? SHEET / 2 : SHEET),
    ]);
    draco.dispose();
    const found = new Map<string, THREE.BufferGeometry>();
    scene.traverse(o => {
      if (!(o as THREE.Mesh).isMesh) return;
      const from = (o as THREE.Mesh).geometry, g = new THREE.BufferGeometry();
      for (const [name, key] of [['position', 'position'], ['normal', 'normal'], ['uv', 'uv'], ['bones', '_bones'], ['weights', '_weights']] as const) g.setAttribute(name, from.attributes[key]);
      g.setIndex(from.index);
      // People lift their arms and jump, further than they reach at rest.
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.05, 0), 1.35);
      g.boundingBox = new THREE.Box3(new THREE.Vector3(-.9, -.1, -.7), new THREE.Vector3(.9, 2.3, .8));
      found.set(o.name, g);
    });
    return {
      geometry(person, level) {
        const g = found.get(`p${person}_${level}`);
        if (!g) throw new Error(`people.glb has no person ${person} at level ${level}`);
        return g;
      },
      skins, seconds: new Float32Array(info.seconds.flat()), joints: info.bones + 1, frames: info.frames, ...choreograph(info, bin),
    } satisfies PeopleModels;
  })();
}

/** Light for people, shared by everybody on a map. The defaults are the night street. */
export const peopleLight = {
  uDay: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunLight: { value: new THREE.Color(0, 0, 0) },
  uSkyLight: { value: new THREE.Color(0, 0, 0) }, uGroundLight: { value: new THREE.Color(0, 0, 0) },
};
/** What everybody is watching: the player's car. */
export const peopleWatch = { uFocus: { value: new THREE.Vector3(0, -999, 0) }, uTime: { value: 0 } };

/** Posing in the vertex shader: `pose(...)` gives the point and the normal in the person's own axes. */
const poseGLSL = (m: PeopleModels, seated = false) => `
  attribute vec3 bones, weights;
  uniform sampler2D uMoves; uniform float uSeconds[${CLIPS.length * 2}]; uniform vec3 uNeck[${PEOPLE}]; uniform vec3 uFocus; uniform float uTime;
  /** The three rows of one joint in one frame of one clip. */
  mat3x4 joint(int who, int clip, int f, int j) {
    ivec2 at = ${seated ? 'ivec2(j * 3, f)' : `ivec2((clip * ${m.joints} + j) * 3, who * ${m.frames} + f)`};
    return mat3x4(texelFetch(uMoves, at, 0), texelFetch(uMoves, at + ivec2(1, 0), 0), texelFetch(uMoves, at + ivec2(2, 0), 0));
  }
  mat3x4 posed(int who, int clip, float t, int detail) {
    float f = ${seated ? `clamp(t, 0., 1.) * ${SEAT_ROWS - 1}.001` : `fract(t) * ${m.frames}.`}; int a = int(f), b = ${seated ? `min(a + 1, ${SEAT_ROWS - 1})` : `(a + 1) % ${m.frames}`};
    float k = fract(f); mat3x4 sum = mat3x4(0.);
    for (int i = 0; i < (detail > 1 ? 1 : 3); i++) {
      float w = detail > 1 ? 1. : weights[i]; if (w < .01) continue; int j = int(bones[i] + .5);
      sum += joint(who, clip, a, j) * (w * (detail > 1 ? 1. : 1. - k)); if (detail < 2) sum += joint(who, clip, b, j) * (w * k);
    }
    return sum;
  }
  float beat(int who, int clip, float pace, float phase) { return uTime * pace / uSeconds[(who < ${MEN} ? 0 : ${CLIPS.length}) + clip] + phase; }
  float weightOf(float j) { return dot(weights, step(abs(bones - j), vec3(.5))); }
  /** Turn a head towards the player, as far as a neck goes. \`ahead\` is where that is, in the person's axes. */
  void glance(int who, mat3x4 head, vec3 ahead, float keen, inout vec3 at, inout vec3 n) {
    float w = weightOf(5.) + weightOf(4.) * .45; if (w < .02 || keen < .02) return;
    vec3 pivot = vec4(uNeck[who], 1.) * head; float a = clamp(atan(ahead.x, ahead.z), -1.15, 1.15) * keen * w, c = cos(a), s = sin(a); vec3 d = at - pivot;
    at = pivot + vec3(c * d.x + s * d.z, d.y, c * d.z - s * d.x); n = vec3(c * n.x + s * n.z, n.y, c * n.z - s * n.x);
  }`;

const shadeGLSL = (hall: boolean) => `
  uniform sampler2DArray uSkins; uniform float uTime, uDay; uniform vec3 uSunDir, uSunLight, uSkyLight, uGroundLight;
  ${hall ? HALL_GLSL : ''}
  /** What a person looks like at a place of their sheet. \`wardrobe\` changes the clothes of the next one who shares the sheet. */
  vec4 wornAt(vec2 uv, float who, vec3 wardrobe, float dyed) {
    vec4 c = texture(uSkins, vec3(uv, who));
    if (uv.y < .625 && dyed > 0.) {
      float light = dot(c.rgb, vec3(.3, .6, .1)), bare = smoothstep(.16, .30, (c.r - c.b) / (c.r + .04)) * smoothstep(.02, .06, c.r - c.g * .8);
      c.rgb = mix(c.rgb, (light * .9 + .01) * wardrobe, dyed * (1. - bare));
    }
    return c;
  }
  vec3 litPerson(vec3 base, vec3 n, vec3 at, vec3 eye, vec3 ahead, float tall, float fresh) {
    // Shop windows behind, street lamps above, neon and headlights in front.
    float back = dot(n, -ahead), rim = pow(1. - max(dot(n, eye), 0.), 3.);
    vec3 light = vec3(.030, .038, .075) * (.65 + .35 * n.y);
    light += vec3(1., .60, .30) * (max(back, 0.) * .34 + rim * smoothstep(-.35, .5, back) * .95);
    light += vec3(1., .66, .38) * pow(max(n.y * .75 + .25, 0.), 1.5) * .30;
    vec3 neon = mix(vec3(1., .10, .52), vec3(.20, .42, 1.), smoothstep(.35, .65, fract(at.z * .031)));
    light += neon * max(-back, 0.) * .20 * (1.25 - .45 * smoothstep(.2, 1.7, tall));
    // What comes back off the wet road, and the lamps of the cars.
    light += vec3(.52, .47, .55) * pow(max(.35 - back * .65, 0.), 1.4) * .62;
    vec3 open = uSunLight * max(dot(n, uSunDir), 0.) + mix(uGroundLight, uSkyLight, n.y * .5 + .5);
    light = mix(light, open, uDay);
    ${hall ? `float inside = hallShare(at);
    if (inside > 0.) light = mix(light, (hallLight(at, n) * .62 + hallLight(at, vec3(0., 1., 0.)) * .36) * 1.05 + vec3(.085, .095, .125) + vec3(1., .74, .5) * rim * .22, inside);` : ''}
    // Under the chin, between the arms and down by the feet less of it arrives.
    return base * light * mix(1., .55 + .45 * smoothstep(0., .5, tall), .8) * fresh;
  }`;

export interface PeopleUniforms { [name: string]: THREE.IUniform }
export const peopleUniforms = (m: PeopleModels): PeopleUniforms => ({
  uMoves: { value: m.moves }, uSkins: { value: m.skins }, uSeconds: { value: m.seconds }, uNeck: { value: m.neck }, ...peopleLight, ...peopleWatch, ...hallUniforms,
});
export { poseGLSL, shadeGLSL };

/** Someone on their own: the starter, a driver. The same bodies and clips as the crowd. */
export class Figure {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly who = { value: new THREE.Vector4() };
  private readonly how = { value: new THREE.Vector4(0, 1, 1, 0) };
  private readonly here = { value: 1 };
  private readonly seated?: { moves: THREE.DataTexture; lock: number };
  private clip = 0;
  private clock = 0;

  constructor(private readonly models: PeopleModels, readonly person: number, level: 0 | 1 | 2 = 0, clip: Clip = 'idle', options: { hall?: boolean; /** The car they sit in. */ seat?: string; /** Which shoulder the belt comes over: 1 left, -1 right. */ belt?: number } = {}) {
    const seat = options.seat === undefined ? undefined : models.seat(person, options.seat);
    this.seated = seat;
    this.mesh = new THREE.Mesh(models.geometry(person, level), new THREE.ShaderMaterial({
      fog: true, side: THREE.DoubleSide, transparent: false,
      defines: seat ? { SEATED: '', BELT: (options.belt ?? 1).toFixed(1) } : {},
      uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), peopleUniforms(models), { uWho: this.who, uHow: this.how, uHere: this.here, ...(seat && { uMoves: { value: seat.moves } }) }),
      vertexShader: `
        #include <common>
        #include <fog_pars_vertex>
        ${poseGLSL(models, !!seat)}
        uniform vec4 uWho, uHow;
        varying vec2 vUv; varying vec3 vN, vWorld, vAhead; varying float vTall, vHead;
        #ifdef SEATED
          varying vec3 vStood;
        #endif
        void main() {
          #ifdef SEATED
            vStood = position;
          #endif
          int who = int(uWho.x + .5), a = int(uWho.y + .5), b = int(uWho.z + .5);
          mat3x4 m = posed(who, a, uHow.x, 0); if (uWho.w > .01 && a != b) m = m * (1. - uWho.w) + posed(who, b, uHow.x, 0) * uWho.w;
          vec3 at = vec4(position, 1.) * m, n = vec4(normal, 0.) * m;
          vec3 ahead = (inverse(modelMatrix) * vec4(uFocus, 1.)).xyz; glance(who, joint(who, a, ${seat ? SEAT_ROWS >> 1 : `int(fract(uHow.x) * ${models.frames}.)`}, 5), ahead, uHow.w, at, n);
          vUv = uv; vTall = at.y; vHead = weightOf(5.) + weightOf(4.);
          vec4 world = modelMatrix * vec4(at, 1.); vWorld = world.xyz; vN = mat3(modelMatrix) * n; vAhead = normalize(mat3(modelMatrix) * vec3(0., 0., 1.));
          vec4 mvPosition = viewMatrix * world; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        ${shadeGLSL(!!options.hall)}
        uniform vec4 uWho, uHow; uniform float uHere;
        varying vec2 vUv; varying vec3 vN, vWorld, vAhead; varying float vTall, vHead;
        #ifdef SEATED
          varying vec3 vStood;
        #endif
        void main() {
          if (uHere < 1. && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) >= uHere) discard;
          // From inside the car you look out of this head, so it is not drawn.
          if (uHow.y < .5 && vHead > .3) discard;
          if (vUv.x > 1.) discard;
          vec4 c = wornAt(vUv, uWho.x, vec3(1.), 0.); if (c.a < .45) discard;
          vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.);
          #ifdef SEATED
            // In a car: a little of the street through the glass, the glow of the dials on the chest and hands.
            // The belt, from the door-side shoulder down to the buckle and across the lap. Cut from where the cloth is on someone standing.
            float drop = (1.50 - vStood.y) / .52, lie = abs(vStood.x - BELT * mix(.125, -.165, drop)) * .86, lap = abs(vStood.y - .965 - .35 * vStood.x * vStood.x);
            float band = abs(vStood.x) < .22 && vHead < .1 ? max((1. - smoothstep(.021, .024, lie)) * step(0., drop) * step(drop, 1.) * step(-.02, vStood.z), (1. - smoothstep(.019, .022, lap)) * step(0., vStood.z)) : 0.;
            c.rgb = mix(c.rgb, vec3(.030, .031, .035) * (.8 + .2 * sin(vStood.y * 2400.)) * (1. + .9 * smoothstep(.014, .020, lie) * step(lie, .024)), band);
            vec3 eye = normalize(cameraPosition - vWorld); float rim = pow(1. - max(dot(n, eye), 0.), 3.);
            vec3 light = mix(vec3(.050, .055, .085), (uSkyLight + uGroundLight) * .5, uDay * .8) * (.7 + .5 * n.y) + vec3(.35, .24, .15) * (1. - uDay) * rim
              + vec3(.05, .09, .16) * (1. - uDay * .7) * max(0., dot(n, vAhead)) + uSunLight * uDay * max(0., dot(n, uSunDir)) * .35;
            ${options.hall ? 'light = mix(light, hallLight(vWorld, vec3(0., 1., 0.)) * .16 * (.7 + .5 * n.y) + vec3(.02, .03, .05) + vec3(.5, .36, .24) * rim * .4, hallShare(vWorld));' : ''}
            vec3 lit = c.rgb * light * uHow.z;
          #else
            vec3 lit = litPerson(c.rgb, n, vWorld, normalize(cameraPosition - vWorld), vAhead, vTall, uHow.z);
          #endif
          gl_FragColor = vec4(lit, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.who.value.set(person, clipOf(clip), clipOf(clip), 0);
    this.clip = clipOf(clip);
    if (seat) this.how.value.x = .5;
  }

  /** Go over to another clip, in about a third of a second. */
  play(clip: Clip): void {
    const next = clipOf(clip);
    if (next === this.clip) return;
    this.who.value.y = this.clip; this.who.value.z = this.clip = next; this.who.value.w = 0;
  }
  /** `keen` is how closely the head follows the player. */
  update(dt: number, keen = 0): void {
    const w = this.who.value, h = this.how.value;
    if (w.w < 1 && w.y !== w.z) { w.w = Math.min(1, w.w + dt * 3); if (w.w === 1) { w.y = w.z; w.w = 0; } }
    this.clock += dt;
    h.x = this.clock / this.models.seconds[(this.person < MEN ? 0 : CLIPS.length) + this.clip];
    h.w += (keen - h.w) * Math.min(1, dt * 4);
  }
  /** Hands on a wheel that is turned this far, in radians, left positive. Gives how far the hands went with it. */
  steer(turn: number): number {
    const lock = this.seated!.lock, t = THREE.MathUtils.clamp(turn, -lock, lock);
    this.how.value.x = .5 - t / lock * .5;
    return t;
  }
  set headless(on: boolean) { this.how.value.y = on ? 0 : 1; }
  set fade(here: number) { this.here.value = here; this.mesh.visible = here > 0; }
  set light(level: number) { this.how.value.z = level; }
  /** Where the right hand is now, in the figure's own axes. */
  hand(to: THREE.Matrix4): THREE.Matrix4 { return this.models.hand(this.person, CLIPS[this.clip], this.how.value.x, to); }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.material.dispose(); this.seated?.moves.dispose(); }
}
