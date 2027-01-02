import { graffitiSheet } from '../shopGlass';
import * as THREE from 'three';
import { clamp, lerp } from '../../util/math';
import { SOAK, downpour, mergeAll, roadGrit, wetRoad } from '../roadkit';
import { branch, island, sections, spot, walls, wallAt, COUNT, type Section, type WallLoop } from './layout';
import { ASPHALT, clouds, type Kit, type Lamps } from './kit';
import { DECK } from './stage';

/** Everything swept along the splines: tarmac, shortcut, bridge deck and the barriers. All of it is DOM-free until a material is asked for. */

/** The shortcut lies a hair lower, so that where the two roads share ground the circuit is what shows. */
const SUNK = .012;

/**
 * Tarmac from wall to wall. Each corner knows how far across and along the road it is and how wide the road is
 * there, in metres, and the paint is worked out from that.
 */
export function roadRibbon(list: Section[], closed: boolean, drop = 0): THREE.BufferGeometry {
  const at: number[] = [], lane: number[] = [], uv: number[] = [], index: number[] = [];
  const rows = closed ? list.length + 1 : list.length, across = 5;
  for (let i = 0; i < rows; i++) {
    const s = list[i % list.length], along = i < list.length ? s.distance : list[list.length - 1].distance + 2;
    for (const aside of [-wallAt(s, -1) - .3, -s.half, 0, s.half, wallAt(s, 1) + .3]) {
      const p = spot(s, aside);
      at.push(p.x, p.y - drop, p.z);
      lane.push(aside, along, s.half);
      uv.push(aside / 18 + .5, along / 18);
    }
  }
  for (let i = 0; i < rows - 1; i++) for (let k = 0; k < across - 1; k++) {
    const a = i * across + k, b = a + across;
    index.push(a, b + 1, b, a, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('lane', new THREE.Float32BufferAttribute(lane, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Cast barrier: [metres back from the face, height]. The lowest point is exactly where cars are stopped. */
const JERSEY: [number, number][] = [[0, 0], [0, .09], [.13, .34], [.205, .88], [.235, .92], [.405, .92], [.435, .88], [.51, .34], [.64, .09], [.64, 0]];
const LOW: [number, number][] = [[0, 0], [0, .1], [.07, .3], [.12, .34]];

/** Sweep a section along a closed loop of wall, without a break anywhere. */
export function barrier(loop: WallLoop, shape = loop.name === 'island' ? LOW : JERSEY): THREE.BufferGeometry {
  const { points, roadRight } = loop, n = points.length, at: number[] = [], uv: number[] = [], index: number[] = [];
  let along = 0;
  for (let i = 0; i <= n; i++) {
    const p = points[i % n], a = points[(i - 1 + n) % n], b = points[(i + 1) % n];
    // Away from the road, square to the bisector of the two pieces that meet here.
    const ux = p.x - a.x, uz = p.z - a.z, vx = b.x - p.x, vz = b.z - p.z, ul = Math.hypot(ux, uz), vl = Math.hypot(vx, vz);
    let nx = uz / ul + vz / vl, nz = -ux / ul - vx / vl;
    const size = Math.hypot(nx, nz), stretch = Math.min(1.6, 2 / size), dir = roadRight ? 1 : -1;
    nx *= dir * stretch / size; nz *= dir * stretch / size;
    if (i) along += ul;
    for (const [back, high] of shape) { at.push(p.x + nx * back, p.y + high - (high ? 0 : .12), p.z + nz * back); uv.push(along, high + back); }
  }
  const k = shape.length;
  for (let i = 0; i < n; i++) for (let j = 0; j < k - 1; j++) {
    const a = i * k + j, b = a + k;
    if (roadRight) index.push(a, b, b + 1, a, b + 1, a + 1); else index.push(a, b + 1, b, a, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  // Flat faces with crisp edges, as cast.
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** The flat top of the divider on the straight. */
export function dividerTop(): THREE.BufferGeometry {
  const loop = walls.find(w => w.name === 'island')!.points, c = { x: 0, z: 0 };
  for (const p of loop) { c.x += p.x / loop.length; c.z += p.z / loop.length; }
  const at: number[] = [];
  loop.forEach((a, i) => { const b = loop[(i + 1) % loop.length]; at.push(c.x, .34, c.z, a.x, .34, a.z, b.x, .34, b.z); });
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(at.length / 3 * 2), 2));
  g.computeVertexNormals();
  return g;
}

/** Is the road up on the bridge here, rather than on a bank of its own? */
export const onDeck = (s: Section) => s.pos.y > 4.2;

/** Deck edges, underside and the banks that carry the two ramps, as one closed skin. */
export function deckSkin(): THREE.BufferGeometry {
  const at: number[] = [], quad = (a: number[], b: number[], c: number[], d: number[]) => at.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < COUNT; i++) {
    const s = sections[i], t = sections[(i + 1) % COUNT];
    if (s.pos.y < .02 && t.pos.y < .02) continue;
    const edge = (q: Section, dir: number, drop: number, out = .62) => { const p = spot(q, (wallAt(q, dir) + out) * dir); return [p.x, Math.max(-.2, p.y - drop), p.z]; };
    const deck = onDeck(s) && onDeck(t), low = deck ? DECK : 20;
    for (const dir of [1, -1]) {
      const a = edge(s, dir, .02), b = edge(t, dir, .02), c = edge(t, dir, low), d = edge(s, dir, low);
      if (dir > 0) quad(a, d, c, b); else quad(a, b, c, d);
    }
    if (deck) quad(edge(s, 1, DECK), edge(s, -1, DECK), edge(t, -1, DECK), edge(t, 1, DECK));
    // Close off the end of each bank where the open deck begins.
    if (onDeck(s) !== onDeck(t)) {
      const q = onDeck(s) ? s : t, a = edge(q, 1, 0), b = edge(q, -1, 0), c = edge(q, -1, 20), d = edge(q, 1, 20);
      if (onDeck(t)) quad(a, b, c, d); else quad(a, d, c, b);
    }
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- materials

/** Where the road is flooded, damp or nearly dry. The mirror image lies over the same pools. */
const SURFACE = `
  uniform sampler2D uGrit, uClouds; uniform float uSoak; varying vec3 vRoad; varying vec3 vLane;
  float roadPool(vec2 at) {
    float wet = texture2D(uGrit, at * .0021).r * .62 + texture2D(uGrit, at * .013).r * .38;
    return smoothstep(.50, .62, wet + uSoak * ${SOAK});
  }
  float band(float d, float half_) { float w = fwidth(d) * .75; return 1. - smoothstep(half_ - w, half_ + w, abs(d)); }`;

/** Dark wet tarmac, from .15 rough in the puddles to .65 where it is only damp, with its own lane paint. */
export function tarmac(lamps: Lamps): THREE.MeshStandardMaterial {
  return lamps.light(new THREE.MeshStandardMaterial({ color: ASPHALT, roughness: 1, metalness: 0, envMapIntensity: .22, bumpMap: roadGrit(), bumpScale: .003 }), shader => {
    shader.uniforms.uGrit = { value: roadGrit() };
    shader.uniforms.uClouds = { value: clouds() };
    shader.uniforms.uSoak = downpour.uSoak;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 lane; varying vec3 vRoad; varying vec3 vLane;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = position; vLane = lane;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${SURFACE}`)
      .replace('#include <color_fragment>', `
        float aside = vLane.x, along = vLane.y, halfWay = vLane.z, pool = roadPool(vRoad.xz);
        float broad = texture2D(uClouds, vRoad.xz * .021).r, mid = texture2D(uClouds, vRoad.xz * .13 + .4).r;
        float stone = texture2D(uGrit, vRoad.xz * .9).r * .6 + texture2D(uGrit, vRoad.zx * 2.3).r * .4;
        float close = 1. - smoothstep(7., 42., length(vViewPosition));
        vec3 tar = diffuseColor.rgb * (.62 + .62 * broad + .3 * (mid - .5)) * (1. + (stone - .5) * 1.1 * close);
        // Years of tyres have left four darker tracks a side and polished them.
        float pair = abs(fract(aside / (halfWay * .5)) - .5), track = smoothstep(.13, .02, abs(pair - .235));
        tar *= 1. - .26 * track;
        // Where roadworks have been: long patches of newer, blacker tar with a sealed seam.
        vec2 plot = floor(vec2(aside / 3.9 + 40., along / 23.)); float luck = fract(sin(dot(plot, vec2(12.99, 78.23))) * 43758.5);
        tar *= luck > .86 ? .62 : 1.;
        bool shortcut = halfWay < 5.;
        bool wide = halfWay > 9.6;
        float edge = band(abs(aside) - (halfWay - .34), .075);
        float dash = step(fract(along / 11.), .36);
        float middle = shortcut ? 0. : band(aside, .065) * dash;
        float lanes = shortcut || wide ? 0. : band(abs(aside) - halfWay * .5, .06) * dash;
        // Diagonal stripes in the run-off beyond the edge line.
        float slant = along + abs(aside) * 1.6, off = step(halfWay + .1, abs(aside)) * band(fract(slant / 8.) * 8. - 4., .4) * (1. - smoothstep(.25, .9, fwidth(slant)));
        float chip = texture2D(uGrit, vRoad.xz * .11).r * .6 + texture2D(uGrit, vRoad.zx * vec2(.05, .23)).r * .4;
        float paint = clamp(edge + middle + lanes + off * .6, 0., 1.) * (.34 + .6 * smoothstep(.26, .52, chip * .62 + mid * .38));
        vec3 ink = shortcut ? vec3(.02, .38, .74) : vec3(.56, .55, .5);
        diffuseColor.rgb = mix(tar * mix(1., .6, pool), ink * (.7 + .4 * broad), paint);`)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = mix(mix(.65, .46, broad) - .12 * track, .15, pool);
        roughnessFactor = mix(roughnessFactor, .5, paint * .6);`)
      .replace('#include <aomap_fragment>', `
        // Up close each stone catches a lamp or misses it, so highlights break into grain.
        float glint = mix(.7, smoothstep(.34, .8, stone) * 1.9, close * (1. - .6 * pool));
        reflectedLight.directSpecular = max(reflectedLight.directSpecular * glint - vec3(.014), 0.);
        // A wet film throws light back at low angles, so lit stretches show from far off.
        vec3 shine = lampLight(vLampAt, vec3(0., 1., 0.));
        float low = pow(1. - clamp(normalize(cameraPosition - vRoad).y, 0., 1.), 5.);
        reflectedLight.indirectDiffuse += shine * diffuseColor.rgb * .9;
        reflectedLight.indirectSpecular += shine * (.0016 + .012 * low) * (1. - .55 * pool) * (.55 + .9 * stone * close + .45 * (1. - close));`);
  }, 'tarmac');
}

/** The mirror image on the wet road. It is true for the height the player is at, and fades on roads above and below. */
export function wetness(road: THREE.BufferGeometry) {
  const mirror = wetRoad(road), material = mirror.material as THREE.ShaderMaterial, plane = { value: 0 };
  material.uniforms.uPlane = plane;
  material.fragmentShader = material.fragmentShader.replace('varying vec2 lane;', 'varying vec2 lane;\nuniform float uPlane;')
    .replace('gl_FragColor = vec4(reflection * strength, 1.);', 'strength *= 1. - smoothstep(.4, 2.6, abs(world.y - uPlane));\ngl_FragColor = vec4(reflection * strength, 1.);');
  return {
    mirror,
    /** Move the plane to a new height while the road stays where it is. */
    level(y: number): void {
      if (Math.abs(y - plane.value) < .002) return;
      mirror.geometry.translate(0, 0, plane.value - y);
      mirror.position.y = y + .001;
      plane.value = y;
    },
  };
}

/** Barrier paint: bare concrete with black and yellow on the divider, and a soiled foot. */
export function barrierMaterial(lamps: Lamps): THREE.MeshStandardMaterial {
  return lamps.light(new THREE.MeshStandardMaterial({ color: 0x7d8087, roughness: .74, envMapIntensity: .5 }), shader => {
    shader.uniforms.uClouds = { value: clouds() };
    shader.uniforms.uTags = { value: graffitiSheet() };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRun;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRun = uv;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uClouds, uTags; varying vec2 vRun;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float stain = texture2D(uClouds, vec2(vRun.x * .05, vRun.y * .22)).r, streak = texture2D(uClouds, vec2(vRun.x * .6, vRun.y * .05)).r;
        diffuseColor.rgb *= (.42 + .7 * stain) * (.72 + .5 * streak) * mix(.45, 1., smoothstep(.02, .4, vRun.y));
        // Joints every four metres, and the marks of everyone who leaned on it.
        float joint = abs(fract(vRun.x / 4.) - .5) * 4.;
        diffuseColor.rgb *= mix(.35, 1., smoothstep(.0, .05, 2. - joint));
        float scuff = smoothstep(.56, .72, texture2D(uClouds, vec2(vRun.x * .021, vRun.y * .9 + .2)).r) * smoothstep(.2, .35, vRun.y) * (1. - smoothstep(.62, .85, vRun.y));
        // In the garage somebody has painted most of them, a length at a time.
        float inHall = hallShare(vLampAt), length_ = floor(vRun.x / 4. + .5), lot = fract(sin(length_ * 78.233) * 43758.5);
        if (inHall > 0. && lot > .22 && vRun.y > .03) {
          float pick = mod(length_ * 3. + floor(lot * 2.3), 8.); vec2 at = vec2(fract(vRun.x / 4. + .5), clamp(vRun.y / 1.16, 0., 1.));
          // Seen from the road, the writing runs the same way on both sides.
          vec2 p = hallPlace(vLampAt.xz); if (p.x < 0.) at.x = 1. - at.x;
          vec3 tag = textureGrad(uTags, vec2((mod(pick, 2.) + .01 + at.x * .98) * .5, 1. - (floor(pick * .5) + 1. - at.y * .985) * .25), dFdx(vRun / vec2(8., 4.6)), dFdy(vRun / vec2(8., 4.6))).rgb;
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(dot(tag, vec3(.3, .55, .15))), tag, .86) * (.30 + .75 * stain) * (.55 + .6 * streak), inHall * (1. - .8 * smoothstep(.60, .72, streak * .5 + stain * .5)));
        }
        diffuseColor.rgb *= 1. - .7 * scuff;`);
  }, 'barrier');
}

/** Where the piers of the bridge may stand: clear of every road below. */
export function buildRoad(kit: Kit, lamps: Lamps) {
  const group = new THREE.Group();
  group.name = 'road_tiles';
  const main = roadRibbon(sections, true), short = roadRibbon(branch, false, SUNK), material = tarmac(lamps);
  for (const [name, g] of [['circuit', main], ['shortcut', short]] as const) {
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  kit.add('concrete', deckSkin(), 0x50545d);
  const both = mergeAll([main.toNonIndexed(), short.toNonIndexed()])!;
  both.deleteAttribute('lane');
  const wet = wetness(both);
  group.add(wet.mirror);
  return { group, wet };
}

export function buildBarriers(lamps: Lamps): THREE.Mesh {
  const mesh = new THREE.Mesh(mergeAll([...walls.map(w => barrier(w)), dividerTop()])!, barrierMaterial(lamps));
  mesh.name = 'barriers';
  mesh.receiveShadow = true;
  mesh.layers.enable(1);
  return mesh;
}

/** A spot on the divider for its lamps and signs. */
export const dividerAt = (share: number) => { const s = sections[Math.round(lerp(island.from, island.to, clamp(share, 0, 1)) / 2)]; return spot(s, 0); };
