import * as THREE from 'three';
import { seeded } from './cityTextures';
import { CLIPS, MEN, PEOPLE, clipOf, peopleLight, peopleUniforms, peopleWatch, poseGLSL, shadeGLSL, type Clip, type PeopleModels } from './People';

export interface Spectator { x: number; y: number; z: number; yaw: number; /** 0 calm to 1 wild. */ mood: number }

/** What the player is doing that is worth watching. */
export interface Show { x: number; y: number; z: number; /** 0 to 1: revving, sliding, flames, sheer speed. */ thrill: number }

const WATCHING: Clip[] = ['idle', 'idle', 'look', 'text', 'film', 'film', 'high'];
const WILD: Clip[] = ['cheer', 'cheer', 'arms', 'arms', 'dance', 'clap', 'wave', 'film', 'high'];
const DYES = [0x15171e, 0x202632, 0x5b1620, 0x173a63, 0x2b3a2c, 0x8a8a8a, 0xbdb8ae, 0x4a3a2c, 0x35204a, 0x96541f, 0x0f5f63];
/** Whole bodies up to here, then a quarter of the detail, and beyond that little more than an outline. */
const NEAR = [11, 42];
const WIDE = 1024;

/**
 * Every spectator on the lap in one draw: sixteen people, each in three levels of detail, moved by
 * recorded motion in the vertex shader. They watch the player go by, and what the player does gets them going.
 */
export class Crowd {
  private readonly excitement = { value: 0 };
  readonly mesh: THREE.BatchedMesh;
  readonly group = new THREE.Group();
  private readonly ids: number[][];
  private readonly level: Uint8Array;
  private readonly body: number[];
  /** Three rows for each person: who and what they do, when and how, and the colour of their clothes. */
  private readonly notes = new Float32Array(WIDE * 3 * 4);
  private readonly picture: THREE.DataTexture;
  private readonly calm: number[];
  private readonly wild: number[];
  private readonly nerve: Float32Array;
  private readonly heat: Float32Array;
  private readonly busy = new Set<number>();
  private wait = 0;
  private hype = .5;

  constructor(models: PeopleModels, private readonly people: Spectator[], options: { hall?: boolean; flat?: boolean } = {}) {
    if (people.length > WIDE) people.length = WIDE;
    const rng = seeded(4242), pick = <T,>(list: readonly T[]) => list[Math.floor(rng() * list.length)];
    const shapes = Array.from({ length: PEOPLE }, (_, p) => ([0, 1, 2] as const).map(level => models.geometry(p, level)));
    const vertices = shapes.flat().reduce((n, g) => n + g.attributes.position.count, 0), indices = shapes.flat().reduce((n, g) => n + g.index!.count, 0);
    this.picture = new THREE.DataTexture(this.notes, WIDE, 3, THREE.RGBAFormat, THREE.FloatType);
    const mesh = this.mesh = new THREE.BatchedMesh(people.length, vertices, indices, this.material(models, !!options.hall));
    mesh.name = 'crowd';
    mesh.sortObjects = false;
    this.ids = shapes.map(levels => levels.map(g => mesh.addGeometry(g)));
    this.level = new Uint8Array(people.length).fill(2);
    this.nerve = new Float32Array(people.length); this.heat = new Float32Array(people.length);
    this.calm = []; this.wild = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), size = new THREE.Vector3(), at = new THREE.Vector3(), dye = new THREE.Color();
    const shade = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.15, .95).rotateX(-Math.PI / 2), shadow(), people.length);
    this.body = people.map((p, i) => {
      // Two men to every woman, and nobody next to their own double.
      let who = 0; const taken = people.slice(Math.max(0, i - 3), i).map((_, k) => this.noted(Math.max(0, i - 3) + k));
      for (let t = 0; t < 8; t++) { who = rng() < .6 ? Math.floor(rng() * MEN) : MEN + Math.floor(rng() * (PEOPLE - MEN)); if (!taken.includes(who)) break; }
      mesh.addInstance(this.ids[who][2]);
      const s = .95 + rng() * .09;
      q.setFromAxisAngle(up, p.yaw + (rng() - .5) * .5);
      mesh.setMatrixAt(i, m.compose(at.set(p.x, p.y, p.z), q, size.set(s * (.96 + rng() * .1), s, s)));
      shade.setMatrixAt(i, m.compose(at.set(p.x, p.y + .022, p.z), q, size.setScalar(1)));
      this.calm.push(clipOf(pick(WATCHING))); this.wild.push(clipOf(pick(WILD)));
      // How much it takes before this one joins in.
      this.nerve[i] = .25 + rng() * .8 - p.mood * .35;
      dye.set(pick(DYES));
      this.notes.set([who, this.calm[i], this.calm[i], 0], i * 4);
      this.notes.set([rng(), .85 + rng() * .3, p.mood, 2], (WIDE + i) * 4);
      this.notes.set([dye.r, dye.g, dye.b, rng() < .45 ? 0 : .55 + rng() * .35], (WIDE * 2 + i) * 4);
      return who;
    });
    this.picture.needsUpdate = true;
    this.group.add(mesh);
    shade.computeBoundingSphere();
    shade.name = 'crowd_shade';
    if (options.flat) this.group.add(shade);
  }

  private noted(i: number): number { return this.notes[i * 4]; }

  /** `hype` runs from 0 to 1 for the race as a whole; `show` is what the player is up to. */
  update(dt: number, eye: THREE.Vector3, hype: number, show?: Show): void {
    peopleWatch.uTime.value += dt;
    this.hype += (hype - this.hype) * Math.min(1, dt * 2);
    this.excitement.value += ((show?.thrill ?? 0) - this.excitement.value) * Math.min(1, dt * 5);
    if (show) peopleWatch.uFocus.value.set(show.x, show.y + .9, show.z);
    const { notes } = this;
    // Whoever is going over from one thing to another.
    for (const i of this.busy) {
      const o = i * 4, w = Math.min(1, notes[o + 3] + dt * 2.6);
      notes[o + 3] = w;
      if (w === 1) { notes[o + 1] = notes[o + 2]; notes[o + 3] = 0; this.busy.delete(i); }
    }
    if (this.busy.size) this.picture.needsUpdate = true;
    if ((this.wait -= dt) > 0) return;
    const gone = .15 - this.wait;
    this.wait = .15;
    this.people.forEach((p, i) => {
      const d = Math.hypot(p.x - eye.x, p.z - eye.z), now = this.level[i];
      const level = d < NEAR[0] + (now === 0 ? 1.5 : 0) ? 0 : d < NEAR[1] + (now < 2 ? 4 : 0) ? 1 : 2;
      if (level !== now) {
        this.level[i] = level;
        this.mesh.setGeometryIdAt(i, this.ids[this.body[i]][level]);
        notes[(WIDE + i) * 4 + 3] = level; this.picture.needsUpdate = true;
      }
      if (!show) return;
      // The closer it happens, the more it does to you. It takes a while to calm down again.
      const near = Math.hypot(p.x - show.x, p.z - show.z), feel = this.hype * .55 + show.thrill * Math.max(0, 1 - near / 48) * 1.1;
      this.heat[i] = feel > this.heat[i] ? this.heat[i] + (feel - this.heat[i]) * Math.min(1, gone * 5) : this.heat[i] + (feel - this.heat[i]) * Math.min(1, gone * .45);
      const o = i * 4, excited = notes[o + 2] === this.wild[i] && this.wild[i] !== this.calm[i];
      const want = this.heat[i] > this.nerve[i] + (excited ? -.1 : .06) ? this.wild[i] : this.calm[i];
      if (want !== notes[o + 2] && !this.busy.has(i)) { notes[o + 1] = notes[o + 2]; notes[o + 2] = want; notes[o + 3] = 0; this.busy.add(i); }
    });
  }

  private material(models: PeopleModels, hall: boolean): THREE.ShaderMaterial {
    this.picture.needsUpdate = true;
    const arms = clipOf('arms'), still = `a == ${clipOf('text')}`;
    return new THREE.ShaderMaterial({
      fog: true, side: THREE.DoubleSide,
      uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), peopleUniforms(models), { uNotes: { value: this.picture }, uExcitement: this.excitement }),
      vertexShader: `
        #include <common>
        #include <batching_pars_vertex>
        #include <fog_pars_vertex>
        ${poseGLSL(models)}
        uniform sampler2D uNotes;
        varying vec2 vUv; varying vec3 vN, vWorld, vAhead; varying float vTall; flat varying vec4 vDye; flat varying vec2 vWho;
        void main() {
          #include <batching_vertex>
          int id = int(getIndirectIndex(gl_DrawID) + .5);
          vec4 role = texelFetch(uNotes, ivec2(id, 0), 0), way = texelFetch(uNotes, ivec2(id, 1), 0); vDye = texelFetch(uNotes, ivec2(id, 2), 0);
          int who = int(role.x + .5), a = int(role.y + .5), b = int(role.z + .5), detail = int(way.w + .5);
          // From afar one of the two will do.
          if (detail > 1 && role.w > .5) a = b;
          mat3x4 m = posed(who, a, beat(who, a, way.y, way.x), detail);
          if (detail < 2 && role.w > .01 && a != b) m = m * (1. - role.w) + posed(who, b, beat(who, b, way.y, way.x), detail) * role.w;
          vec3 at = vec4(position, 1.) * m, n = vec4(normal, 0.) * m;
          mat4 place = modelMatrix * batchingMatrix; mat3 turn = mat3(place);
          if (detail < 2) {
            vec3 d = (vec4(uFocus, 1.) - place[3]).xyz; vec3 ahead = vec3(dot(d, turn[0]), 0., dot(d, turn[2]));
            glance(who, joint(who, a, int(fract(beat(who, a, way.y, way.x)) * ${models.frames}.), 5), ahead, (${still} ? .0 : .85) * smoothstep(75., 45., length(d)), at, n);
          }
          // Those with both arms up cannot keep their feet still.
          at.y += max(0., sin(uTime * (7.4 + way.x * 1.6) + way.x * 20.)) * .075 * way.z * float(b == ${arms}) * (a == b ? 1. : role.w);
          vUv = uv; vTall = at.y; vWho = vec2(float(who), way.x);
          vec4 world = place * vec4(at, 1.); vWorld = world.xyz; vN = turn * n; vAhead = normalize(turn[2]);
          vec4 mvPosition = viewMatrix * world; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        ${shadeGLSL(hall)}
        uniform vec3 uFocus;
        uniform float uExcitement;
        varying vec2 vUv; varying vec3 vN, vWorld, vAhead; varying float vTall; flat varying vec4 vDye; flat varying vec2 vWho;
        void main() {
          vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.), eye = normalize(cameraPosition - vWorld), lit;
          if (vUv.x > 1.) {
            // A phone: dark, with the road on its screen, and now and then a flash.
            float attention = (1. - smoothstep(12., 48., distance(vWorld, uFocus))) * uExcitement;
            float shot = step(.988 - .055 * attention, fract(sin(floor(uTime * 7. + vWho.y * 40.) * 12.9898 + vWho.y * 78.233) * 43758.5453));
            vec2 s = (vUv - vec2(1.5, .5)) / vec2(.2, .9) + .5; float screen = step(vUv.x, 1.72);
            vec3 picture = mix(vec3(.10, .13, .20), vec3(.95, .55, .30), smoothstep(.30, .42, s.y) * smoothstep(.62, .46, s.y)) + vec3(.35, .6, 1.) * smoothstep(.55, .9, s.y) * .5;
            lit = mix(vec3(.012), picture * (gl_FrontFacing ? 1.1 : .0), screen) + vec3(1., .95, .9) * shot * (1. - screen) * max(0., dot(n, vAhead)) * 30.;
            lit *= mix(1., .45, uDay);
          } else {
            vec4 c = wornAt(vUv, vWho.x, vDye.rgb, vDye.a); if (c.a < .45) discard;
            lit = litPerson(c.rgb, n, vWorld, eye, vAhead, vTall, .88 + .24 * vWho.y);
          }
          gl_FragColor = vec4(lit, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
  }
}

/** The soft dark place under a pair of shoes. */
function shadow(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, uniforms: { uDay: peopleLight.uDay },
    vertexShader: `varying vec2 vAt; varying float vFar; void main() { vAt = uv * 2. - 1.; vec4 v = modelViewMatrix * instanceMatrix * vec4(position, 1.); vFar = -v.z; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `varying vec2 vAt; varying float vFar; void main() {
      float feet = exp(-dot((abs(vAt) - vec2(.20, 0.)) * vec2(4.2, 3.2), (abs(vAt) - vec2(.20, 0.)) * vec2(4.2, 3.2))), wide = pow(max(0., 1. - dot(vAt, vAt)), 2.);
      gl_FragColor = vec4(0., 0., 0., (feet * .6 + wide * .34) * smoothstep(70., 35., vFar)); }`,
  });
}

export { CLIPS };
