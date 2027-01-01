import * as THREE from 'three';
import { sectionAt } from './layout';

/** Where the underground garage stands and how bright it is inside. Sizes match art/scripts/build_garage.py. */

export const GARAGE = { from: 10, to: 104 };
const middle = sectionAt((GARAGE.from + GARAGE.to) / 2);

export const HALL = {
  /** Half its length, half its width, the underside of its ceiling and the two rows of columns. */
  half: (GARAGE.to - GARAGE.from) / 2, side: 24.35, top: 5.86, inner: 10.75, outer: 17.95,
  bays: 12, pitch: (GARAGE.to - GARAGE.from) / 12,
  x: middle.pos.x, z: middle.pos.z, yaw: Math.atan2(middle.tangent.x, middle.tangent.z),
};
const WALL_FOOT = '9.35';
/** The brightest light the baked pictures can hold; they store the square root of its share. */
export const LIGHT_MAX = 4;

/** To the driver's left, up and along the hall, to a place in the world. Everything in the hall is measured this way. */
export function inHall(left: number, y: number, along: number): THREE.Vector3 {
  const s = Math.sin(HALL.yaw), c = Math.cos(HALL.yaw);
  return new THREE.Vector3(HALL.x + left * c + along * s, y, HALL.z - left * s + along * c);
}

/** 1 well inside the hall, 0 outside, with the last metres by each mouth in between. */
export function indoors(x: number, z: number, soft = 9): number {
  const s = Math.sin(HALL.yaw), c = Math.cos(HALL.yaw), dx = x - HALL.x, dz = z - HALL.z;
  const along = Math.abs(dx * s + dz * c), right = Math.abs(dx * c - dz * s);
  return right > HALL.side ? 0 : THREE.MathUtils.smoothstep(HALL.half + soft * .4 - along, 0, soft);
}

const dark = new THREE.DataTexture(new Uint8Array([60, 48, 40, 255]), 1, 1);
dark.needsUpdate = true;

/** Two tubes that should have been changed long ago, one over the road and one over the stalls: left, along. */
export const FAULTY = [[4.25, HALL.pitch * 2.5], [-20.4, HALL.pitch * 1.5]] as const;
/** Lamps that somebody has brought: left, up, along. */
const WORK = [[-20.9, 1.85, HALL.pitch * 2.5 - 3.4], [10.7, 1.85, 1.6], [-10.7, 1.85, 12.6]] as const;

/** How much brighter the hall is in the game than the lamps were when it was baked. */
export const HALL_GAIN = 2.6;

/** Shared by everything that can stand in the hall. The picture arrives with the model. */
export const hallUniforms = {
  uHall: { value: dark as THREE.Texture },
  /** How well two worn-out tubes are burning, 1 when they are. Where they hang is in FAULTY. */
  uTube: { value: new THREE.Vector2(1, 1) },
  /** How hard the two flares by the start are burning. */
  uFlare: { value: 0 },
  uHallAt: { value: new THREE.Vector4(HALL.x, HALL.z, Math.cos(HALL.yaw), Math.sin(HALL.yaw)) },
};

/** `hallShare` says how far inside a place is; `hallLight` how much light reaches a face there. */
export const HALL_GLSL = `
  uniform sampler2D uHall; uniform vec4 uHallAt; uniform float uFlare; uniform vec2 uTube;
  /** What is left of the light at a place while a tube near it stutters. */
  float hallTube(vec2 at) {
    vec2 a = at - vec2(${FAULTY[0].map(v => v.toFixed(3)).join(', ')}), b = at - vec2(${FAULTY[1].map(v => v.toFixed(3)).join(', ')});
    return 1. - (1. - uTube.x) * .72 * exp(-dot(a, a) * .055) - (1. - uTube.y) * .80 * exp(-dot(b, b) * .06);
  }
  vec3 hallWork(vec3 at, vec3 n, vec3 from) { vec3 d = from - at; float l = dot(d, d); return vec3(1.5, 1.12, .68) * max(0., .25 + .75 * dot(n, d) * inversesqrt(l)) / (.35 + l); }
  /** Coloured light in the hall: the flares at the start, and violet lamps at the feet of every other outer column. Takes the hall's own axes. */
  vec3 hallColour(vec3 at, vec3 n) {
    vec3 a = vec3(-9.66, 1.5, 12.) - at, b = vec3(9.66, 1.5, 10.7) - at; float la = dot(a, a), lb = dot(b, b);
    vec3 light = uFlare * (vec3(3.2, .10, 1.5) * (.35 + .65 * max(0., dot(n, a) * inversesqrt(la))) / (.6 + la) + vec3(3.4, .08, .26) * (.35 + .65 * max(0., dot(n, b) * inversesqrt(lb))) / (.6 + lb)) * 2.2;
    float z = at.z - floor(at.z / ${(HALL.pitch * 2).toFixed(5)} + .5) * ${(HALL.pitch * 2).toFixed(5)}; vec2 c = vec2(abs(at.x) - ${HALL.outer}, z);
    float near = max(0., 1. - dot(c, c) / 9.);
    light += ${WORK.map(w => `hallWork(at, n, vec3(${w.map(v => v.toFixed(2)).join(', ')}))`).join(' + ')};
    return light + vec3(.62, .05, 1.) * near * near * exp(-at.y * .62) * (.9 - .5 * n.y);
  }
  vec2 hallPlace(vec2 at) { at -= uHallAt.xy; return vec2(at.x * uHallAt.z - at.y * uHallAt.w, at.x * uHallAt.w + at.y * uHallAt.z); }
  float hallShare(vec3 at) {
    vec2 p = hallPlace(at.xz);
    return (1. - smoothstep(${(HALL.half - 2).toFixed(2)}, ${(HALL.half + 5).toFixed(2)}, abs(p.y))) * step(abs(p.x), ${(HALL.side + .3).toFixed(2)}) * step(at.y, ${(HALL.top + .1).toFixed(2)});
  }
  vec3 hallLight(vec3 at, vec3 n) {
    vec2 p = hallPlace(at.xz), q = vec2(n.x * uHallAt.z - n.z * uHallAt.w, n.x * uHallAt.w + n.z * uHallAt.z);
    vec2 seen = p + q * 1.1;
    vec3 stored = textureLod(uHall, vec2(seen.x / ${(HALL.side * 2).toFixed(2)} + .5, (seen.y + ${HALL.half.toFixed(2)}) / ${HALL.pitch.toFixed(5)}), 0.).rgb;
    // What falls on the floor under a place lights its sides less, and its underside only by the bounce.
    vec3 light = stored * stored * hallTube(p) * ${(LIGHT_MAX * HALL_GAIN).toFixed(2)} * (n.y > 0. ? mix(.55, 1., n.y) : mix(.55, .14, -n.y));
    // Wet tar drinks light; what makes a road bright is what lies mirrored in it.
    if (n.y > .9 && abs(p.x) < ${WALL_FOOT}) light *= .62;
    // The cold strips along the foot of the barriers.
    float foot = ${WALL_FOOT} - abs(p.x);
    light += hallColour(vec3(p.x, at.y, p.y), vec3(q.x, n.y, q.y));
    return light + vec3(.01, .30, .75) * step(0., foot) * exp(-foot * 1.5 - at.y * 2.5);
  }`;
