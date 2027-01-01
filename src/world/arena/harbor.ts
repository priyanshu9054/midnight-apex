import * as THREE from 'three';
import { makeTowerTexture } from '../cityTextures';
import { mergeAll } from '../roadkit';
import { clouds, dice, NIGHT, type Kit, type Lamps } from './kit';

/** The ground the arena stands on, the water round it and the city across the water. */

/** Edge of the quay, going round with the land on the left. Everything beyond it is harbour. */
export const SHORE: [number, number][] = [
  [-190, -900], [-190, -338], [-236, -292], [-246, -230], [-246, -88], [-206, -44], [-60, -40], [250, -40], [522, -40], [522, 462], [-40, 462], [-120, 540], [-120, 1100],
];
const FAR = 1500, WATER = -2.6;

/** Is there quay under this spot? */
export function onLand(x: number, z: number): boolean {
  const ring = [...SHORE, [-FAR, 1100], [-FAR, -900]];
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function buildGround(kit: Kit, lamps: Lamps): THREE.Mesh {
  const shape = new THREE.Shape([...SHORE, [-FAR, 1100], [-FAR, -900]].map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, -.045, 0);
  const material = lamps.light(new THREE.MeshStandardMaterial({ color: 0x2a2d35, roughness: 1, envMapIntensity: .6, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 60 }), shader => {
    shader.uniforms.uClouds = { value: clouds() };
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uClouds;')
      .replace('#include <color_fragment>', `
        vec2 at = vLampAt.xz; float wide = texture2D(uClouds, at * .0061).r, mid = texture2D(uClouds, at * .047).r, fine = texture2D(uClouds, at * .37).r;
        // Poured in squares six metres wide, each a shade of its own, with tar in the joints.
        vec2 slab = abs(fract(at / 6.) - .5) * 6.; float joint = smoothstep(2.9, 2.97, max(slab.x, slab.y)) * (1. - smoothstep(60., 160., length(vViewPosition)));
        float shade = fract(sin(dot(floor(at / 6.), vec2(12.99, 78.23))) * 43758.5);
        float pool = smoothstep(.56, .66, wide * .6 + mid * .4);
        diffuseColor.rgb *= (.55 + .5 * wide + .4 * (fine - .5) + .16 * shade) * (1. - .6 * joint) * mix(1., .5, pool);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.74 - .2 * mid, .14, pool);');
  }, 'quay');
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'quay';
  mesh.receiveShadow = true;
  // The quay wall, its coping stone and the rubber fenders ships lie against.
  for (let i = 0; i < SHORE.length - 1; i++) {
    const [ax, az] = SHORE[i], [bx, bz] = SHORE[i + 1], long = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bx - ax, bz - az), n = Math.ceil(long / 60);
    for (let k = 0; k < n; k++) {
      const t = (k + .5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      kit.box('concrete', [1.2, 3.4, long / n + .05], x, -1.66, z, yaw, 0x3a3d44);
      kit.box('concrete', [.5, .42, long / n + .05], x, .2, z, yaw, 0x8a8468);
    }
    for (let d = 8; d < Math.min(long, 560); d += 14) {
      const x = ax + Math.sin(yaw) * d, z = az + Math.cos(yaw) * d;
      for (const s of [-1, 1]) kit.box('steel', [.5, 1.7, 1.1], x + Math.cos(yaw) * .8 * s, -1.2, z - Math.sin(yaw) * .8 * s, yaw, 0x08090b);
    }
  }
  return mesh;
}

export function buildWater() {
  const time = { value: 0 };
  const material = new THREE.MeshStandardMaterial({ color: 0x04070d, roughness: .13, metalness: .1, envMapIntensity: 1.5 });
  material.onBeforeCompile = shader => {
    shader.uniforms.uClouds = { value: clouds() };
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSea;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSea = (modelMatrix * vec4(position, 1.)).xz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uClouds; uniform float uTime; varying vec2 vSea;')
      .replace('#include <normal_fragment_maps>', `
        vec2 a = vSea * .021 + uTime * vec2(.006, .004), b = vSea.yx * .057 - uTime * vec2(.008, .011);
        vec2 e = vec2(.004, 0.);
        float h = texture2D(uClouds, a).r + texture2D(uClouds, b).r * .6;
        vec2 swell = vec2(texture2D(uClouds, a + e.xy).r + texture2D(uClouds, b + e.yx).r * .6 - h, texture2D(uClouds, a + e.yx).r + texture2D(uClouds, b + e.xy).r * .6 - h);
        normal = normalize((viewMatrix * vec4(normalize(vec3(swell.x * 1.5, 1., swell.y * 1.5)), 0.)).xyz);`);
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2).translate(0, WATER, 0), material);
  mesh.name = 'water';
  return { mesh, time };
}

/** City on every side, thickest across the water. It fades into the haze but never quite goes dark. */
export function buildSkyline(): THREE.Group {
  const group = new THREE.Group(), rng = dice(818);
  group.name = 'skyline';
  const walls: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, c: THREE.Color) => { const rgb = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i); g.setAttribute('color', new THREE.BufferAttribute(rgb, 3)); return g; };
  const tower = (x: number, z: number, w: number, h: number) => {
    const tint = new THREE.Color().setHSL(rng() < .55 ? .6 : .09, .25, .5 + rng() * .4), u = Math.floor(rng() * 64) / 64, v = Math.floor(rng() * 128) / 128, yaw = rng() * .5;
    let y = WATER, side = w;
    for (let i = 0, steps = h > 120 ? 3 : h > 70 ? 2 : 1; i < steps; i++) {
      const part = i === steps - 1 ? h - y : (h - y) * (.55 + rng() * .2), g = new THREE.BoxGeometry(side, part, side * .9), uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) k >= 8 && k < 16 ? uv.setXY(k, .0005, .0005) : uv.setXY(k, u + uv.getX(k) * Math.round(side / 2.4) / 64, v + (y + uv.getY(k) * part) / 4 / 128);
      walls.push(paint(g.rotateY(yaw).translate(x, y + part / 2, z), tint));
      y += part;
      if (i === steps - 1) {
        if (rng() < .5) glow.push(paint(new THREE.BoxGeometry(side + .8, 1.1, side * .9 + .8).rotateY(yaw).translate(x, y - 2, z), new THREE.Color(rng() < .6 ? 0x00a8ff : 0xff8c00).multiplyScalar(1.5)));
        if (h > 90) { walls.push(paint(new THREE.BoxGeometry(1, h * .16, 1).translate(x, y + h * .08, z), new THREE.Color(.1, .1, .1))); glow.push(paint(new THREE.BoxGeometry(2, 2, 2).translate(x, y + h * .16, z), new THREE.Color(3.4, .12, .08))); }
      }
      side *= .74;
    }
  };
  // The far shore to the north and east, the docklands to the south and the old town behind the sweeper.
  for (let i = 0; i < 64; i++) tower(-170 + i * 15 + rng() * 9, -640 - rng() * 190, 24 + rng() * 20, 50 + rng() * 130 * (1 - Math.abs(i / 32 - 1) * .55));
  for (let i = 0; i < 40; i++) tower(840 + rng() * 190, -560 + i * 29 + rng() * 9, 24 + rng() * 22, 34 + rng() * 105);
  for (let i = 0; i < 34; i++) tower(-90 + i * 28 + rng() * 12, 720 + rng() * 170, 24 + rng() * 22, 30 + rng() * 90);
  for (let i = 0; i < 52; i++) tower(-545 - rng() * 190, -560 + i * 23 + rng() * 8, 24 + rng() * 18, 36 + rng() * 120);
  for (let i = 0; i < 22; i++) tower(-500 + i * 19 + rng() * 9, 250 + rng() * 130 + (i > 14 ? 90 : 0), 20 + rng() * 14, 26 + rng() * 66);
  for (let i = 0; i < 18; i++) tower(-520 + i * 17 + rng() * 8, -560 - rng() * 120, 24 + rng() * 16, 40 + rng() * 90);
  const hazy = (m: THREE.MeshBasicMaterial) => {
    m.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', `
        float haze = 1. - exp(-fogDensity * fogDensity * .14 * vFogDepth * vFogDepth);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * 1.3, haze * .9);`);
    };
    return m;
  };
  for (const [list, m] of [[walls, new THREE.MeshBasicMaterial({ map: makeTowerTexture(), vertexColors: true, color: new THREE.Color(.8, .8, .8) })], [glow, new THREE.MeshBasicMaterial({ vertexColors: true })]] as const) {
    const mesh = new THREE.Mesh(mergeAll([...list])!, hazy(m));
    mesh.layers.enable(1);
    group.add(mesh);
  }
  void NIGHT;
  return group;
}

/** A loaded container ship, its bow along `yaw`. Returns where its boxes stand. */
export function ship(kit: Kit, x: number, z: number, yaw: number, long: number, wide: number) {
  const at = (ahead: number, aside: number) => [x + Math.sin(yaw) * ahead + Math.cos(yaw) * aside, z + Math.cos(yaw) * ahead - Math.sin(yaw) * aside] as const, half = long / 2;
  // Hull: a straight body with a raked bow, red below the waterline.
  const plan = (w: number, bow: number) => new THREE.Shape([[-w, -half], [w, -half], [w, half - 34], [w * .62, half - 12], [0, half + bow], [-w * .62, half - 12], [-w, half - 34]].map(([a, b]) => new THREE.Vector2(a, b)));
  const slab = (shape: THREE.Shape, from: number, to: number, color: number) => kit.add('steel', new THREE.ExtrudeGeometry(shape, { depth: to - from, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, to, 0).rotateY(yaw).translate(x, 0, z), color);
  slab(plan(wide / 2 - .6, -4), WATER - .5, -1.1, 0x5a1712); slab(plan(wide / 2, 0), -1.1, 8.5, 0x10213a); slab(plan(wide / 2 + .15, .6), 8.5, 9.5, 0xb9bec6);
  // Bridge tower at the stern, every deck lit.
  const [bx, bz] = at(-half + 26, 0);
  kit.box('steel', [wide * .86, 27, 12], bx, 22, bz, yaw, 0xaab0ba); kit.box('steel', [wide + 7, 3.2, 7], bx, 36.4, bz, yaw, 0xc6cbd2);
  for (let k = 0; k < 7; k++) for (const s of [-1, 1]) { const [wx, wz] = at(-half + 26 + s * 6.05, 0); kit.box('glow', [wide * .74, .8, .1], wx, 12.5 + k * 3.3, wz, yaw, 0xffc98a, k % 3 ? .5 : 1.1); }
  { const [wx, wz] = at(-half + 29.6, 0); kit.box('glow', [wide + 5, 1.1, .1], wx, 36.7, wz, yaw, 0x8fd4ff, .8); }
  const [fx, fz] = at(-half + 14, 0);
  kit.box('steel', [7, 11, 7], fx, 30, fz, yaw, 0x8c1d1a); kit.box('glow', [1, 1, 1], bx, 41, bz, yaw, 0xff2211, 5);
  const boxes: { x: number; y: number; z: number; yaw: number }[] = [];
  for (let ahead = -half + 44; ahead < half - 40; ahead += 13.4) for (let row = 0; row < Math.floor((wide - 1) / 2.5); row++) {
    const tall = 3 + Math.round(1.5 + Math.sin(ahead * .09) * 1.4), edge = row === 0 || row === Math.floor((wide - 1) / 2.5) - 1;
    for (let k = edge ? 0 : tall - 1; k < tall; k++) { const [cx, cz] = at(ahead, -wide / 2 + 1.7 + row * 2.5); boxes.push({ x: cx, y: 9.5 + k * 2.6, z: cz, yaw: yaw + Math.PI / 2 }); }
  }
  return boxes;
}
