import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { mergeAll } from '../roadkit';
import { FAULTY, HALL, HALL_GAIN, HALL_GLSL, LIGHT_MAX, hallUniforms } from './hall';
import { clouds, dice } from './kit';

/**
 * The inside of the underground garage: twelve copies of one bay that was modelled and lit in Blender
 * (art/scripts/build_garage.py). Its light is a picture, so hundreds of pipes and beams cost next to nothing.
 */

const P = HALL.pitch.toFixed(5);

/** Everything here works in the hall's own axes. `tubeNear` gives the light fitting that matters most at a place. */
const SHARED = `
  ${HALL_GLSL}
  uniform sampler2D uClouds; uniform vec3 uBeamAt, uBeamTo; uniform float uBeam;
  varying vec3 vAt, vN, vEye; varying vec4 vTint;
  void tubeNear(vec3 at, out vec3 a, out vec3 b) {
    float far = step(14., abs(at.x)), z = (floor(at.z / ${P}) + .5) * ${P}, half_ = mix(1.5, .75, far);
    vec3 m = vec3((at.x < 0. ? -1. : 1.) * mix(4.25, 20.2, far), mix(${(HALL.top - .74).toFixed(2)}, ${(HALL.top - .46).toFixed(2)}, far), z);
    a = m - vec3(0., 0., half_); b = m + vec3(0., 0., half_);
  }
  /** The player's headlights, as the real lamp would throw them. */
  vec3 headlights(vec3 at, vec3 n) {
    vec3 d = at - uBeamAt; float l = length(d); d /= l;
    return vec3(.72, .82, 1.) * uBeam * pow(l, -1.55) * smoothstep(.913, .999, dot(d, uBeamTo)) * max(0., -dot(n, d)) * .318;
  }`;

const VERTEX = `
  attribute vec4 color;
  varying vec3 vAt, vN, vEye; varying vec4 vTint;
  #ifdef SHEET
    attribute vec2 uv1; varying vec2 vUv, vUv1;
  #else
    attribute vec3 _light; varying vec3 vLight;
  #endif
  uniform vec3 uEyeIn;
  #ifdef PRINTS
    flat varying float vPick;
  #endif
  #include <fog_pars_vertex>
  void main() {
    vec4 at = instanceMatrix * vec4(position, 1.);
    vAt = at.xyz; vN = normal; vTint = color; vEye = uEyeIn;
    #ifdef SHEET
      vUv = uv; vUv1 = uv1;
      #ifdef PRINTS
        vUv.y = 1. - uv.y;
      #endif
    #else
      vLight = _light;
    #endif
    #ifdef PRINTS
      float n = floor(at.z / ${P} + 6.02);
      // Bays are lettered in order; every other print is drawn by lot.
      vPick = uv.y < .125 ? min(3., floor(n / 13. * 4.)) : floor(fract(color.a * 7.13 + sin(n * 12.9898) * 437.5) * 4.);
    #endif
    vec4 mvPosition = modelViewMatrix * at;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const END = `
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

const CONCRETE = `
  #include <common>
  #include <fog_pars_fragment>
  ${SHARED}
  uniform sampler2D uSkin, uRelief, uLight; varying vec2 vUv, vUv1;
  void main() {
    vec3 n = normalize(vN), size = abs(n);
    vec3 skin = texture2D(uSkin, vUv).rgb, relief = texture2D(uRelief, vUv).rgb; vec2 slope = relief.rg * 2. - 1.;
    vec3 across = size.y > .7 || size.z > size.x ? vec3(1., 0., 0.) : vec3(0., 0., 1.), up = size.y > .7 ? vec3(0., 0., 1.) : vec3(0., 1., 0.);
    vec3 m = normalize(n + (across * slope.x + up * slope.y) * 2.2);
    vec3 a, b; tubeNear(vAt, a, b);
    vec3 d = normalize(vec3(a.xy, clamp(vAt.z, a.z, b.z)) - vAt);
    vec3 stored = texture2D(uLight, vUv1).rgb, light = stored * stored * hallTube(vAt.xz) * ${(LIGHT_MAX * HALL_GAIN).toFixed(2)};
    light *= clamp((dot(m, d) + .5) / (max(dot(n, d), -.1) + .5), .35, 1.9);
    float soil = texture2D(uClouds, vec2(vAt.x + vAt.z, vAt.y * .6) * .11).r, fine = texture2D(uClouds, (vAt.xy + vAt.zz) * .55).r;
    vec3 base = skin * 1.5;
    // Paint that has been knocked and scraped for twenty years, most of all where bumpers reach.
    float wear = smoothstep(.57, .68, fine * .55 + soil * .45 + .10 * (1. - smoothstep(.3, .9, abs(vAt.y - .62))) + (.5 - skin.g) * .3);
    float paint = vTint.a * (1. - wear);
    base = mix(base, vTint.rgb * (.55 + skin.g * 1.1), paint);
    // Dirt gathers low down, and damp comes up from the floor.
    float low = 1. - smoothstep(0., .55 + .8 * soil, vAt.y);
    base *= mix(1., .34, low * (1. - size.y)) * (.78 + .44 * soil);
    vec3 v = normalize(vEye - vAt), h = normalize(d + v);
    float gloss = mix(.05, .30, paint), shine = pow(max(dot(m, h), 0.), mix(14., 46., paint)) * gloss;
    vec3 beam = headlights(vAt, m) + hallColour(vAt, m);
    gl_FragColor = vec4(base * (light + beam) + light * shine, 1.);
    ${END}`;

const METAL = `
  #include <common>
  #include <fog_pars_fragment>
  ${SHARED}
  varying vec3 vLight;
  void main() {
    vec3 n = normalize(vN), v = normalize(vEye - vAt), r = reflect(-v, n), light = vLight * hallTube(vAt.xz) * ${HALL_GAIN.toFixed(2)} + vec3(.020, .018, .020);
    float zinc = smoothstep(.7, .95, vTint.a), rubber = 1. - min(1., abs(vTint.a - .5) * 5.);
    float soil = texture2D(uClouds, vec2(vAt.x * .7 + vAt.y, vAt.z) * .23).r, spangle = texture2D(uClouds, vec2(vAt.x + vAt.y * 1.3, vAt.z) * 1.9).r;
    vec3 base = vTint.rgb * (.62 + .6 * soil) * mix(1., .72 + .56 * spangle, zinc);
    float rough = mix(mix(.34, .30 + .22 * spangle, zinc), .62, rubber) + .16 * soil;
    vec3 a, b; tubeNear(vAt, a, b);
    // The point of the tube that this spot mirrors best.
    vec3 p = a - vAt, q = b - a; float rq = dot(r, q), t = clamp((dot(r, p) * rq - dot(p, q)) / max(dot(q, q) - rq * rq, 1e-3), 0., 1.);
    vec3 l = p + q * t; float away = length(l); l /= away;
    float nh = max(dot(n, normalize(l + v)), 0.), k = rough * rough, e = nh * nh * (k * k - 1.) + 1.;
    float peak = k * k / (3.14 * e * e), seen = clamp(dot(light, vec3(.33)) * 2.2, .04, 1.);
    vec3 tone = mix(vec3(.045), vTint.rgb * 1.1, zinc), edge = tone + (1. - tone) * pow(1. - max(dot(n, v), 0.), 5.) * (1. - rough);
    vec3 glint = vec3(1., .66, .36) * peak * max(dot(n, l), 0.) * 2.6 / (1. + away * away * .35) * seen;
    // The rest of the hall, in the mirror of the metal: a lit floor below, a dark ceiling above.
    vec3 round = mix(vec3(.30, .19, .11), vec3(.05, .05, .06), smoothstep(-.7, .5, r.y)) * seen * 2.;
    vec3 beam = headlights(vAt, n) + hallColour(vAt, n);
    gl_FragColor = vec4(base * (light + beam) * mix(1., .30, zinc) + edge * (glint + round + light * .25 * zinc), 1.);
    ${END}`;

const PRINTS = `
  #include <common>
  #include <fog_pars_fragment>
  ${SHARED}
  uniform sampler2D uPrints, uLight; varying vec2 vUv, vUv1; flat varying float vPick;
  void main() {
    vec4 ink = texture2D(uPrints, vec2(vUv.x + vPick * .25, vUv.y));
    if (ink.a < .012) discard;
    vec3 stored = texture2D(uLight, vUv1).rgb, n = normalize(vN);
    gl_FragColor = vec4(ink.rgb * (stored * stored * hallTube(vAt.xz) * ${(LIGHT_MAX * HALL_GAIN).toFixed(2)} + headlights(vAt, n) + hallColour(vAt, n)), ink.a);
    ${END}`;

/** The same prints laid flat on the road, lit by the picture of the floor. */
const FLOOR_PRINTS = `
  #include <common>
  #include <fog_pars_fragment>
  ${HALL_GLSL}
  uniform sampler2D uPrints; varying vec2 vUv; varying vec3 vWorld; varying float vShare;
  void main() {
    vec4 ink = texture2D(uPrints, vUv);
    gl_FragColor = vec4(ink.rgb * hallLight(vWorld, vec3(0., 1., 0.)), ink.a * vShare);
    ${END}`;

/** The stalls: sealed concrete, damp in places, with painted bays and the lights of the hall lying in the wet. */
const FLOOR = `
  #include <common>
  #include <fog_pars_fragment>
  ${SHARED}
  uniform sampler2D uSkin; varying vec3 vWorld;
  float line(float d, float w) { float f = fwidth(d) * .8; return 1. - smoothstep(w - f, w + f, abs(d)); }
  void main() {
    float side = abs(vAt.x), z = mod(vAt.z + ${(HALL.half).toFixed(2)}, ${P}) - ${(HALL.pitch / 2).toFixed(5)};
    vec3 skin = texture2D(uSkin, vAt.zx * .137 + .2).rgb; float soil = texture2D(uClouds, vAt.xz * .083).r, fine = texture2D(uClouds, vAt.zx * .47).r;
    float damp = smoothstep(.50, .64, soil * .7 + texture2D(uClouds, vAt.xz * .021 + .4).r * .3);
    vec3 base = skin * skin * (1.5 + 1.1 * soil);
    // Bays two to a pitch, a walkway along the barrier, and hatching in front of the columns.
    float stall = step(16.9, side) * step(side, 22.4), rubbed = smoothstep(.34, .52, fine * .6 + soil * .4);
    float paint = stall * max(line(z, .055), line(abs(z) - ${(HALL.pitch / 2 - .42).toFixed(3)}, .055)) + line(side - 16.9, .055);
    float walk = step(10.2, side) * step(side, 11.9), hatch = walk * line(fract((vAt.z + vAt.x * sign(vAt.x)) / 1.1) * 1.1 - .55, .13) * (1. - smoothstep(.1, .5, fwidth(vAt.z)));
    base = mix(base, vec3(.52, .50, .45), clamp(paint, 0., 1.) * rubbed * .8);
    base = mix(base, vec3(.55, .28, .03), (hatch + line(side - 10.2, .05) + line(side - 11.9, .05)) * rubbed * .8);
    // A gutter under its grating, all along the foot of the barrier.
    float slot = line(side - 10.06, .095), bars = smoothstep(.30, .42, abs(fract(vAt.z * 18.) - .5)) * (1. - smoothstep(.2, .6, fwidth(vAt.z * 18.))) + .35 * smoothstep(.2, .6, fwidth(vAt.z * 18.));
    base = mix(base, vec3(.055) * (.3 + bars), slot); base = mix(base, vec3(.11), line(abs(side - 10.06) - .105, .010));
    vec3 up = vec3(0., 1., 0.), light = hallLight(vWorld, up), v = normalize(vEye - vAt);
    vec2 wave = vec2(fine - .5, texture2D(uClouds, vAt.zx * .53 + .3).r - .5) * mix(.10, .03, damp);
    vec3 n = normalize(vec3(wave.x, 1., wave.y)), r = reflect(-v, n);
    // Every tube and every cold strip on the columns, repeated down the hall, as the wet floor would show them.
    vec3 sheen = vec3(0.); float blur = mix(.20, .07, damp);
    for (int k = 0; k < 2; k++) {
      float h = k == 0 ? ${(HALL.top - .46).toFixed(2)} : ${(HALL.top - .74).toFixed(2)}, t = h / max(r.y, .02); vec3 p = vAt + r * t; float w = blur * (1. + t * .16);
      float across = k == 0 ? abs(abs(p.x) - 20.2) : abs(abs(p.x) - 4.25), along = abs(mod(p.z + ${(HALL.half).toFixed(2)}, ${P}) - ${(HALL.pitch / 2).toFixed(5)}) - (k == 0 ? .75 : 1.5);
      sheen += vec3(1., .62, .30) * (k == 0 ? 2.4 : 5.) * hallTube(p.xz) * hallTube(p.xz) * exp(-across * across / (w * w * 9.)) * smoothstep(w * 5., 0., along) / (1. + w * 9.);
    }
    float fresnel = .035 + .965 * pow(1. - max(dot(n, v), 0.), 5.), wet = mix(.35, 1., damp);
    gl_FragColor = vec4(base * mix(1., .55, damp) * (light + headlights(vAt, up)) + (sheen * .9 + light * .10 + vec3(.006, .008, .016)) * fresnel * wet, 1.);
    ${END}`;

const ROWS = ['number', 'notice', 'poster', 'crack', 'drip', 'oil', 'tyre', 'arrow'] as const;
type Row = typeof ROWS[number];

/** Eight rows of four pictures, each 512 by 256. Every name on them is made up for this game. */
function paintPrints(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d')!, rng = dice(2207);
  canvas.width = canvas.height = 2048;
  const each = (row: Row, draw: (i: number) => void) => {
    for (let i = 0; i < 4; i++) { c.save(); c.translate(i * 512, ROWS.indexOf(row) * 256); c.beginPath(); c.rect(2, 2, 508, 252); c.clip(); draw(i); c.restore(); }
  };
  const heavy = (px: number) => `900 ${px}px "Arial Black", Impact, sans-serif`, plain = (px: number, w = 700) => `${w} ${px}px "Helvetica Neue", Arial, sans-serif`;
  /** Rubs holes in whatever has been painted so far. */
  const wear = (n: number, most: number) => {
    c.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < n; k++) { c.globalAlpha = .25 + rng() * .7; c.beginPath(); c.ellipse(rng() * 512, rng() * 256, rng() * most, rng() * most * .4, rng() * 3, 0, 7); c.fill(); }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  };
  c.textAlign = 'center'; c.textBaseline = 'middle';
  each('number', i => {
    c.fillStyle = ['#1f5fae', '#b8341f', '#c98a12', '#1d7d55'][i]; c.beginPath(); c.roundRect(20, 20, 472, 216, 26); c.fill();
    c.fillStyle = '#e9e6dc'; c.font = heavy(190); c.fillText('ABCD'[i], 150, 138); c.font = heavy(84); c.fillText('B1', 360, 98); c.font = plain(40); c.fillText('LEVEL', 360, 172);
    wear(160, 9);
  });
  each('notice', i => {
    const [ground, ink, top, low] = [['#e8c21a', '#15130c', 'CAUTION', 'LOW CEILING'], ['#b3221a', '#f3eee4', 'FIRE HOSE', 'KEEP CLEAR'], ['#dedbd0', '#a3201a', 'NO IDLING', 'EXTRACTOR OUT OF ORDER'], ['#1c4f8e', '#eef3fa', 'EXIT RAMP', 'PIER 8']][i];
    c.fillStyle = ground; c.fillRect(14, 14, 484, 228); c.strokeStyle = ink; c.lineWidth = 8; c.strokeRect(28, 28, 456, 200);
    c.fillStyle = ink; c.font = heavy(74); c.fillText(top, 256, 106, 420); c.font = plain(36); c.fillText(low, 256, 182, 410);
    wear(120, 7);
  });
  each('poster', i => {
    // Painted upright on its side: across the sheet is up the wall.
    c.translate(0, 256); c.rotate(-Math.PI / 2);
    const [dark, hue, big, small] = [['#0b0d16', '#ff2d6f', 'DEAD\nCALM', 'LIVE AT PIER 8'], ['#07151c', '#25c8ff', 'NIGHT\nTIDE', 'MEET EVERY FRIDAY'], ['#170a06', '#ff8a1c', 'REDLINE\nCLUB', 'DOORS 01:00'], ['#101407', '#c8e63a', 'LOW\nORBIT', 'NEW RECORD OUT NOW']][i];
    c.fillStyle = dark; c.fillRect(10, 10, 236, 492);
    const g = c.createLinearGradient(0, 80, 0, 420); g.addColorStop(0, hue); g.addColorStop(1, `${hue}00`);
    c.fillStyle = g;
    if (i === 0) { c.beginPath(); c.arc(128, 190, 92, 0, 7); c.fill(); }
    else if (i === 1) for (let k = 0; k < 9; k++) { c.beginPath(); c.moveTo(10, 120 + k * 30); c.bezierCurveTo(90, 80 + k * 30, 160, 160 + k * 30, 246, 110 + k * 30); c.lineWidth = 9; c.strokeStyle = hue; c.globalAlpha = 1 - k * .1; c.stroke(); c.globalAlpha = 1; }
    else if (i === 2) { c.lineWidth = 26; c.strokeStyle = hue; c.beginPath(); c.arc(128, 210, 84, 2.4, 6.9); c.stroke(); c.lineWidth = 9; c.beginPath(); c.moveTo(128, 210); c.lineTo(188, 158); c.stroke(); }
    else for (let k = 0; k < 6; k++) { c.beginPath(); c.ellipse(128, 200, 100 - k * 15, 34 + k * 8, k * .5, 0, 7); c.lineWidth = 5; c.strokeStyle = hue; c.stroke(); }
    c.fillStyle = '#f2efe6'; c.font = heavy(50); big.split('\n').forEach((line, k) => c.fillText(line, 128, 352 + k * 50, 212)); c.font = plain(19); c.fillText(small, 128, 462, 210);
    // Torn corners and the paste showing through.
    c.globalCompositeOperation = 'destination-out';
    for (const [x, y] of [[10, 10], [246, 10], [246, 502], [10, 502]]) if (rng() < .6) { c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 6; k++) c.lineTo(x + (x < 99 ? 1 : -1) * rng() * 66, y + (y < 99 ? 1 : -1) * rng() * 66); c.fill(); }
    c.globalCompositeOperation = 'source-over';
  });
  each('crack', () => {
    const run = (x: number, y: number, a: number, w: number, steps: number): void => {
      for (let k = 0; k < steps; k++) {
        const nx = x + Math.cos(a) * 9, ny = y + Math.sin(a) * 9; c.lineWidth = w * (.5 + rng() * .9); c.strokeStyle = `rgba(6,6,8,${.55 + rng() * .4})`; c.beginPath(); c.moveTo(x, y); c.lineTo(nx, ny); c.stroke();
        x = nx; y = ny; a += (rng() - .5) * .9;
        if (w > 1.1 && rng() < .09) run(x, y, a + (rng() < .5 ? -1 : 1) * (.6 + rng() * .6), w * .6, steps * .45);
      }
    };
    c.lineCap = 'round'; run(20, 90 + rng() * 80, (rng() - .5) * .3, 2.6, 52); wear(40, 5);
  });
  each('drip', () => {
    // Lying on its side as well: water has come down from the left end of the picture.
    for (let k = 0; k < 26; k++) {
      const y = 128 + (rng() - .5) * 170 * (.3 + rng() * .7), far = 130 + rng() * 360, w = 3 + rng() * 15, pale = rng() < .25, g = c.createLinearGradient(0, 0, far, 0);
      const tone = pale ? '150,146,134' : rng() < .3 ? '52,26,12' : '14,13,13'; g.addColorStop(0, `rgba(${tone},0)`); g.addColorStop(.06, `rgba(${tone},.34)`); g.addColorStop(1, `rgba(${tone},0)`);
      c.fillStyle = g; c.fillRect(0, y - w / 2, far, w);
    }
  });
  each('oil', () => {
    for (let k = 0; k < 15; k++) {
      const big = k < 3, x = 256 + (rng() - .5) * (big ? 120 : 380), y = 128 + (rng() - .5) * (big ? 50 : 170), r = big ? 50 + rng() * 46 : 4 + rng() * 15, g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(7,6,6,.82)'); g.addColorStop(.7, 'rgba(10,8,8,.55)'); g.addColorStop(1, 'rgba(12,10,10,0)'); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    }
  });
  each('tyre', i => {
    // Two black lines, from a launch or from a car that came round too fast.
    const bow = [0, 46, -70, 24][i];
    for (const s of [-1, 1]) for (let k = 0; k < 9; k++) {
      c.strokeStyle = `rgba(6,6,7,${.10 + rng() * .17})`; c.lineWidth = 3 + rng() * 9; c.beginPath(); const y = 128 + s * 74 + (rng() - .5) * 22;
      c.moveTo(14 + rng() * 60, y); c.quadraticCurveTo(256, y + bow, 498 - rng() * 130, y + (rng() - .5) * 8); c.stroke();
    }
    c.globalCompositeOperation = 'destination-in'; const g = c.createLinearGradient(0, 0, 512, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.1, '#000'); g.addColorStop(.6, 'rgba(0,0,0,.8)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 512, 256); c.globalCompositeOperation = 'source-over';
  });
  each('arrow', i => {
    c.fillStyle = '#cfcabb';
    if (i < 2) { c.beginPath(); c.moveTo(40, 104); c.lineTo(330, 104); c.lineTo(330, 50); c.lineTo(478, 128); c.lineTo(330, 206); c.lineTo(330, 152); c.lineTo(40, 152); c.fill(); }
    else { c.font = heavy(122); c.fillText(i === 2 ? 'SLOW' : 'EXIT', 256, 134, 440); }
    wear(240, 11);
  });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Marks that appear once, where cars line up and leave. Left, along, width, length, turn, and which of the four. */
const MARKS: [Row, number, number, number, number, number, number][] = (() => {
  const out: [Row, number, number, number, number, number, number][] = [], rng = dice(63);
  // Everyone who ever launched from the grid, and a few who spun on the way out.
  for (const [left, along] of [[0, 2], [4.7, 6], [-4.7, 6], [0, 15], [4.6, -4], [-4.6, -4], [0, -10], [4.7, -13], [-4.5, -14]]) out.push(['tyre', left + (rng() - .5) * .8, along + rng() * 3, 2.1, 6.5 + rng() * 4, (rng() - .5) * .07, Math.floor(rng() * 4)]);
  out.push(['tyre', 2.4, 27, 3, 13, .32, 1], ['tyre', -3.4, 34, 3, 12, -.26, 2], ['tyre', -1.5, -30, 3, 12, .2, 3]);
  for (let k = 0; k < 15; k++) out.push(['crack', (rng() - .5) * 15, -44 + k * 6.1, 2.4 + rng() * 1.6, 3.5 + rng() * 3, rng() * 6.3, Math.floor(rng() * 4)]);
  for (let k = 0; k < 9; k++) out.push(['oil', (rng() - .5) * 13, -40 + k * 9 + rng() * 4, .7 + rng(), 1.4 + rng() * 1.6, rng() * 6.3, Math.floor(rng() * 4)]);
  for (const left of [-4.6, 4.6]) { out.push(['arrow', left, -36, 1.3, 3.2, 0, 2], ['arrow', left, 42, 1.2, 3.6, 0, 0]); }
  return out;
})();

function roadMarks(prints: THREE.Texture): THREE.Mesh {
  const parts = MARKS.map(([row, left, along, w, l, turn, pick], k) => {
    const g = new THREE.PlaneGeometry(1, 1), at = g.attributes.position, uv = g.attributes.uv, r = ROWS.indexOf(row);
    for (let i = 0; i < 4; i++) {
      // Along the picture is along the road.
      const a = at.getX(i) * l, b = -at.getY(i) * w, c = Math.cos(turn), s = Math.sin(turn);
      at.setXYZ(i, left + b * c + a * s, .007 + k * .00006, along - b * s + a * c);
      uv.setXY(i, (pick + .004 + uv.getX(i) * .992) / 4, 1 - (r + .008 + (1 - uv.getY(i)) * .984) / 8);
    }
    return g;
  });
  const mesh = new THREE.Mesh(mergeAll(parts)!, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...hallUniforms, uPrints: { value: prints } },
    vertexShader: `varying vec2 vUv; varying vec3 vWorld; varying float vShare;
      #include <fog_pars_vertex>
      void main() { vUv = uv; vWorld = (modelMatrix * vec4(position, 1.)).xyz; vShare = .92; vec4 mvPosition = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: FLOOR_PRINTS,
  }));
  mesh.name = 'hall_marks';
  mesh.renderOrder = 2;
  return mesh;
}

/** Everything that shines by itself. Near the two worn-out tubes it follows them. */
function tubes(): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color().setScalar(7) });
  material.onBeforeCompile = shader => {
    shader.uniforms.uTube = hallUniforms.uTube;
    const near = ([x, z]: readonly [number, number]) => `step(length(vec2(tube.x - ${x.toFixed(2)}, (tube.z - ${z.toFixed(2)}) * .6)), 1.1)`;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uTube;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 tube = (instanceMatrix * vec4(position, 1.)).xyz; float high = step(4.6, tube.y);
      vColor.rgb *= 1. - high * (${near(FAULTY[0])} * (1. - uTube.x) + ${near(FAULTY[1])} * (1. - uTube.y)) * .985;`);
  };
  material.customProgramCacheKey = () => 'hall-tubes';
  return material;
}

/** A worn tube: steady for a while, then a bout of stuttering, and sometimes dark for a breath. */
function stutter(t: number, seed: number): number {
  const bout = Math.sin(t * .61 + seed) + Math.sin(t * .237 + seed * 2.3);
  if (bout < .35) return .97 + .03 * Math.sin(t * 90 + seed);
  const k = Math.floor(t * 17 + seed * 31), r = Math.abs(Math.sin(k * 127.1 + seed * 311.7) * 43758.5453) % 1;
  return bout > 1.55 ? .04 : r < .42 ? .06 : r < .55 ? .45 : 1;
}

function stalls(material: THREE.ShaderMaterial): THREE.Mesh {
  const wide = HALL.side - 9.9, parts = [-1, 1].map(s => new THREE.PlaneGeometry(wide, HALL.half * 2).rotateX(-Math.PI / 2).translate(s * (9.9 + wide / 2), .003, 0));
  const mesh = new THREE.Mesh(mergeAll(parts)!, material);
  mesh.name = 'hall_floor';
  return mesh;
}

export async function loadHall() {
  const draco = new DRACOLoader().setDecoderPath('draco/'), textures = new THREE.TextureLoader();
  const picture = (name: string, colour = false) => textures.loadAsync(`textures/${name}.jpg`).then(t => { if (colour) t.colorSpace = THREE.SRGBColorSpace; return t; });
  const [{ scene }, light, floor, skin, relief] = await Promise.all([
    new GLTFLoader().setDRACOLoader(draco).loadAsync('models/garage.glb'), picture('garage-light'), picture('garage-floor'), picture('concrete', true), picture('concrete-relief')]);
  draco.dispose();
  // Light came out of the baker with its first row at the bottom, and model files count rows from the top.
  light.flipY = skin.flipY = relief.flipY = false;
  for (const t of [skin, relief]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  light.anisotropy = 4;
  floor.wrapT = THREE.RepeatWrapping; floor.generateMipmaps = false; floor.minFilter = THREE.LinearFilter;
  hallUniforms.uHall.value = floor;

  const group = new THREE.Group(), prints = paintPrints();
  group.name = 'garage_hall';
  group.position.set(HALL.x, 0, HALL.z);
  group.rotation.y = HALL.yaw;
  const common = { uClouds: { value: clouds() }, uEyeIn: { value: new THREE.Vector3() }, uBeamAt: { value: new THREE.Vector3() }, uBeamTo: { value: new THREE.Vector3(0, 0, 1) }, uBeam: { value: 0 } };
  const make = (fragmentShader: string, defines: Record<string, string>, extra: Record<string, THREE.IUniform>, more: Partial<THREE.ShaderMaterialParameters> = {}) => new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader, defines, fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...common, ...hallUniforms, ...extra }, ...more });
  const sheet = { uLight: { value: light } };
  const materials: Record<string, THREE.Material> = {
    concrete: make(CONCRETE, { SHEET: '' }, { ...sheet, uSkin: { value: skin }, uRelief: { value: relief } }),
    metal: make(METAL, {}, {}),
    decal: make(PRINTS, { SHEET: '', PRINTS: '' }, { ...sheet, uPrints: { value: prints } }, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }),
    glow: tubes(),
  };
  const fine: THREE.Object3D[] = [], m = new THREE.Matrix4();
  for (const node of scene.children as THREE.Mesh[]) {
    const [set, kind] = node.name.split('_'), count = HALL.bays + (set === 'frame' ? 1 : 0), mesh = new THREE.InstancedMesh(node.geometry, materials[kind], count);
    for (let i = 0; i < count; i++) mesh.setMatrixAt(i, m.makeTranslation(0, 0, -HALL.half + i * HALL.pitch));
    mesh.name = `hall_${node.name}`;
    mesh.computeBoundingSphere();
    // The mirror on the wet road shows the big shapes and the lights; pipes would be lost in the ripples.
    if (kind === 'concrete' || kind === 'glow') mesh.layers.enable(1);
    if (kind === 'metal' || kind === 'decal') fine.push(mesh);
    if (kind === 'decal') mesh.renderOrder = 2;
    group.add(mesh);
  }
  const floorMaterial = new THREE.ShaderMaterial({
    fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...common, ...hallUniforms, uSkin: { value: skin } }, fragmentShader: FLOOR,
    vertexShader: `uniform vec3 uEyeIn; varying vec3 vAt, vN, vEye, vWorld; varying vec4 vTint;
      #include <fog_pars_vertex>
      void main() { vAt = position; vN = normal; vTint = vec4(0.); vEye = uEyeIn; vWorld = (modelMatrix * vec4(position, 1.)).xyz; vec4 mvPosition = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
  });
  group.add(stalls(floorMaterial));
  const marks = roadMarks(prints);
  fine.push(marks);
  group.add(marks);

  const s = Math.sin(HALL.yaw), c = Math.cos(HALL.yaw), inside = (x: number, y: number, z: number, to: THREE.Vector3) => to.set((x - HALL.x) * c - (z - HALL.z) * s, y, (x - HALL.x) * s + (z - HALL.z) * c);
  const eye = new THREE.Vector3();
  let clock = 0;
  for (const mesh of group.children as THREE.Mesh[]) mesh.onBeforeRender = (_r, _s, camera) => { eye.setFromMatrixPosition(camera.matrixWorld); inside(eye.x, eye.y, eye.z, common.uEyeIn.value); const own = (mesh.material as THREE.ShaderMaterial); if (own.isShaderMaterial) own.uniformsNeedUpdate = true; };
  return {
    group,
    /** `lit` is how bright the player's headlights are. */
    update(car: { x: number; z: number; yaw: number }, lit: number, dt = 0): void {
      clock += dt; hallUniforms.uTube.value.set(stutter(clock, 1.7), stutter(clock, 5.2));
      const far = Math.hypot(car.x - HALL.x, car.z - HALL.z);
      for (const o of fine) o.visible = far < 190;
      inside(car.x + Math.sin(car.yaw) * 2.35, .72, car.z + Math.cos(car.yaw) * 2.35, common.uBeamAt.value);
      const turn = car.yaw - HALL.yaw;
      common.uBeamTo.value.set(Math.sin(turn), -.0746, Math.cos(turn)).normalize();
      common.uBeam.value = far < 190 ? lit : 0;
    },
  };
}
export type Hall = Awaited<ReturnType<typeof loadHall>>;
