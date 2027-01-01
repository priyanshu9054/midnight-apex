import * as THREE from 'three';
import { clamp, clamp01, smoothstep } from '../../util/math';
import { air, outdoors } from './air';
import { CELL, HALF, SEA, SIDE, SOUTH, WEST, dirtAt, frames, heights, islandHeight, length, plain, roadside, woods } from './terrain';

const CHUNK = 32, CHUNKS = SIDE / CHUNK;

/** Trees, farmland and earth road at every grid point, worked out once and shared. */
const cover = new Uint8Array(SIDE * SIDE * 4);
for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
  const k = j * SIDE + i, x = WEST + i * CELL, z = SOUTH + j * CELL;
  cover[k * 4] = 255 * clamp01((roadside[k] + 4) / 64);
  if (heights[k] < SEA - 4) continue;
  cover[k * 4 + 1] = 255 * woods(x, z);
  cover[k * 4 + 2] = 255 * plain(x, z);
}

/** Distance to the nearest bare ground: the road, and the yards laid out below. Only for looks; cars use `roadside`. */
const bare = new Float32Array(roadside);
/** Trodden gravel instead of grass wherever `far` gives no distance, fading out over the next metre or so. Call before the land is built. */
export function yard(x: number, z: number, reach: number, far: (x: number, z: number) => number): void {
  const i0 = Math.max(0, Math.floor((x - reach - WEST) / CELL)), i1 = Math.min(SIDE - 1, Math.ceil((x + reach - WEST) / CELL));
  const j0 = Math.max(0, Math.floor((z - reach - SOUTH) / CELL)), j1 = Math.min(SIDE - 1, Math.ceil((z + reach - SOUTH) / CELL));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const k = j * SIDE + i, d = Math.max(0, far(WEST + i * CELL, SOUTH + j * CELL));
    if (d >= bare[k]) continue;
    bare[k] = d;
    cover[k * 4] = 255 * clamp01((d + 4) / 64);
  }
}

/** Height, distance to the road, farmland and trees for shaders that place things on the ground. */
export function groundTexture(): THREE.DataTexture {
  const data = new Float32Array(SIDE * SIDE * 4);
  for (let k = 0; k < SIDE * SIDE; k++) data.set([heights[k], bare[k], cover[k * 4 + 2] / 255, cover[k * 4 + 1] / 255], k * 4);
  const texture = new THREE.DataTexture(data, SIDE, SIDE, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  return texture;
}

/** GLSL that reads the texture above anywhere in the world. */
export const readGround = `
  uniform sampler2D uGround;
  vec4 groundAt(vec2 p) {
    vec2 g = clamp((p - vec2(${WEST.toFixed(1)}, ${SOUTH.toFixed(1)})) / ${CELL.toFixed(1)}, 0., ${(SIDE - 2).toFixed(1)});
    ivec2 i = ivec2(g); vec2 f = g - vec2(i);
    return mix(mix(texelFetch(uGround, i, 0), texelFetch(uGround, i + ivec2(1, 0), 0), f.x),
      mix(texelFetch(uGround, i + ivec2(0, 1), 0), texelFetch(uGround, i + ivec2(1, 1), 0), f.x), f.y);
  }`;

const surface = outdoors(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), 'land', shader => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 mask; varying vec4 vMask; varying vec3 vAt;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vMask = mask;
      #ifdef USE_BATCHING
        vAt = (batchingMatrix * vec4(position, 1.)).xyz;
      #else
        vAt = position;
      #endif`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      varying vec4 vMask; varying vec3 vAt;
      float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      float edge = vMask.x * 64. - 4., reach = length(vViewPosition);
      vec4 broad = texture2D(uNoise, vAt.xz * .0021), mid = texture2D(uNoise, vAt.xz * .017), fine = texture2D(uNoise, vAt.xz * .19);
      float speck = mix(texture2D(uNoise, vAt.xz * .83).a, .5, smoothstep(20., 90., reach));
      float dry = smoothstep(.36, .74, mid.r * .62 + broad.g * .46 + .10 * (1. - smoothstep(0., 9., edge)));
      vec3 land = mix(vec3(.050, .083, .017), vec3(.225, .168, .055), dry * .78);
      land = mix(land, vec3(.030, .040, .014), vMask.y * .75);
      // Fields: long strips of different crops with a path between them.
      vec2 f = mat2(.985, -.174, .174, .985) * vAt.xz / vec2(66., 37.), cell = floor(f), inside = abs(fract(f) - .5);
      float crop = hash21(cell), rows = .5 + .5 * sin(f.y * 37. / .62 * 6.2832);
      rows = mix(rows, .5, smoothstep(24., 80., reach));
      vec3 field = crop < .52 ? mix(vec3(.040, .098, .016), vec3(.088, .155, .026), crop * 1.9)
        : crop < .80 ? vec3(.285, .205, .062) : vec3(.088, .057, .035);
      field *= .78 + .44 * rows;
      field = mix(field, vec3(.125, .108, .055), smoothstep(.475, .490, max(inside.x, inside.y + (inside.y > .4 ? .006 : 0.))));
      land = mix(land, field, smoothstep(.55, .8, vMask.z) * smoothstep(11., 15., edge));
      land *= .70 + .62 * mix(fine.g, speck, .55);
      vec3 up = normalize((vec4(normalize(vNormal), 0.) * viewMatrix).xyz);
      float steep = 1. - up.y;
      vec3 rock = mix(vec3(.105, .098, .092), vec3(.215, .20, .185), mid.g) * (.6 + .8 * fine.b);
      land = mix(land, rock, smoothstep(.20, .34, steep + (fine.r - .5) * .12) );
      land = mix(land, rock * .9, smoothstep(120., 190., vAt.y + mid.r * 60.));
      land = mix(land, vec3(.62, .66, .72), smoothstep(215., 262., vAt.y + (mid.r - .5) * 90. - steep * 130.));
      land = mix(land, vec3(.30, .245, .16) * (.8 + .4 * speck), 1. - smoothstep(${(SEA + 1.8).toFixed(1)}, ${(SEA + 4.2).toFixed(1)}, vAt.y + mid.g * 1.4));
      // A gravel edge where tarmac meets grass, and churned soil beside the earth road.
      vec3 grit = mix(vec3(.150, .135, .115), vec3(.115, .072, .040), vMask.w) * (.55 + .9 * speck);
      land = mix(land, grit, (1. - smoothstep(.35, 1.5 + vMask.w * 1.6, edge + (fine.r - .5) * 1.6)));
      diffuseColor.rgb = land * mix(1., .66, uWet);`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(1., .72, uWet);');
});

/** The land, cut into tiles that are drawn in fine or coarse steps by distance. */
export class Land {
  readonly mesh: THREE.BatchedMesh;
  private readonly tiles: { fine: number; coarse: number; x: number; z: number; near: boolean }[] = [];

  constructor() {
    const steps = [{ step: 1, n: CHUNK }, { step: 4, n: CHUNK / 4 }];
    const wanted: [number, number][] = [];
    for (let cz = 0; cz < CHUNKS; cz++) for (let cx = 0; cx < CHUNKS; cx++) {
      let top = -Infinity;
      for (let j = 0; j <= CHUNK; j += 2) for (let i = 0; i <= CHUNK; i += 2) top = Math.max(top, heights[Math.min(SIDE - 1, cz * CHUNK + j) * SIDE + Math.min(SIDE - 1, cx * CHUNK + i)]);
      if (top > SEA - 2.5) wanted.push([cx, cz]);
    }
    const size = (n: number) => ({ v: (n + 1) ** 2 + (n + 1) * 4, i: n * n * 6 + n * 4 * 6 });
    const a = size(steps[0].n), b = size(steps[1].n);
    this.mesh = new THREE.BatchedMesh(wanted.length * 2, wanted.length * (a.v + b.v), wanted.length * (a.i + b.i), surface);
    this.mesh.name = 'land';
    this.mesh.sortObjects = false;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.layers.enable(1);
    const identity = new THREE.Matrix4();
    for (const [cx, cz] of wanted) {
      const [fine, coarse] = steps.map(({ step, n }) => {
        const id = this.mesh.addInstance(this.mesh.addGeometry(tile(cx * CHUNK, cz * CHUNK, step, n)));
        this.mesh.setMatrixAt(id, identity);
        this.mesh.setVisibleAt(id, step > 1);
        return id;
      });
      this.tiles.push({ fine, coarse, x: WEST + (cx + .5) * CHUNK * CELL, z: SOUTH + (cz + .5) * CHUNK * CELL, near: false });
    }
  }

  update(eye: THREE.Vector3): void {
    for (const t of this.tiles) {
      const near = Math.hypot(t.x - eye.x, t.z - eye.z) < (t.near ? 470 : 440);
      if (near === t.near) continue;
      t.near = near;
      this.mesh.setVisibleAt(t.fine, near);
      this.mesh.setVisibleAt(t.coarse, !near);
    }
  }
}

/** Under the road the land dips out of sight; the road mesh brings its own shoulders. */
const drawn = (k: number) => heights[k] - .55 * (1 - smoothstep(3.2, 7.4, roadside[k]));

function tile(x0: number, z0: number, step: number, n: number): THREE.BufferGeometry {
  const w = n + 1, rim = w * 4, count = w * w + rim;
  const position = new Float32Array(count * 3), normal = new Int8Array(count * 4), mask = new Uint8Array(count * 4), index: number[] = [];
  const put = (v: number, i: number, j: number, drop: number) => {
    const gx = clamp(x0 + i * step, 0, SIDE - 1), gz = clamp(z0 + j * step, 0, SIDE - 1), k = gz * SIDE + gx;
    position.set([WEST + gx * CELL, drawn(k) - drop, SOUTH + gz * CELL], v * 3);
    const e = heights[gz * SIDE + Math.min(SIDE - 1, gx + 1)] - heights[gz * SIDE + Math.max(0, gx - 1)];
    const s = heights[Math.min(SIDE - 1, gz + 1) * SIDE + gx] - heights[Math.max(0, gz - 1) * SIDE + gx];
    const l = Math.hypot(e, 2 * CELL, s);
    normal.set([-e / l * 127, 2 * CELL / l * 127, -s / l * 127, 0], v * 4);
    mask.set(cover.subarray(k * 4, k * 4 + 4), v * 4);
  };
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) put(j * w + i, i, j, 0);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * w + i;
    index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
  }
  // A skirt hides the seams between fine and coarse neighbours.
  const sides: ((i: number) => [number, number])[] = [i => [i, 0], i => [n, i], i => [n - i, n], i => [0, n - i]];
  sides.forEach((at, s) => {
    const base = w * w + s * w;
    for (let i = 0; i < w; i++) {
      const [x, z] = at(i);
      put(base + i, x, z, 3 * step);
      if (i === n) continue;
      const [x1, z1] = at(i + 1), a = z * w + x, b = z1 * w + x1;
      index.push(a, b, base + i, b, base + i + 1, base + i);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  g.setAttribute('mask', new THREE.BufferAttribute(mask, 4, true));
  g.setIndex(index);
  return g;
}

/** Tarmac, painted lines and packed earth, with grassy shoulders down to the land on both sides. */
export function buildRoad(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'island_road';
  const ribbon = (offsets: number[], drop: (o: number, x: number, z: number, y: number) => number, uvScale = 1) => {
    const position: number[] = [], uv: number[] = [], mask: number[] = [], index: number[] = [];
    const w = offsets.length;
    for (let i = 0; i <= frames.length; i++) {
      const f = frames[i % frames.length], along = i === frames.length ? length : f.distance;
      for (const o of offsets) {
        // `right` points to -X when heading +Z, so a positive offset is to the left.
        const x = f.pos.x - f.right.x * o, z = f.pos.z - f.right.z * o;
        position.push(x, drop(o, x, z, f.pos.y), z);
        uv.push(o * uvScale, along);
        mask.push(clamp01((Math.abs(o) - HALF + 4) / 64), 0, 0, dirtAt(along));
      }
      if (i < frames.length) for (let k = 0; k < w - 1; k++) {
        const a = i * w + k;
        index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('mask', new THREE.Float32BufferAttribute(mask, 4));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  };
  const road = new THREE.Mesh(ribbon([-HALF, -HALF / 2, 0, HALF / 2, HALF], (_o, _x, _z, y) => y), roadMaterial());
  road.name = 'road';
  const shoulder = (o: number, x: number, z: number, y: number) => Math.abs(o) <= HALF + 2 ? y - .02 - .03 * (Math.abs(o) - HALF + .4)
    : islandHeight(x, z) - (Math.abs(o) > HALF + 6.5 ? .28 : .06);
  const left = [HALF - .4, HALF + 2, HALF + 3.3, HALF + 4.6, HALF + 7], right = left.map(o => -o).reverse();
  for (const side of [left, right]) {
    const mesh = new THREE.Mesh(ribbon(side, shoulder), surface);
    mesh.receiveShadow = true;
    mesh.layers.enable(1);
    group.add(mesh);
  }
  road.receiveShadow = true;
  road.layers.enable(1);
  group.add(road);
  return group;
}

function roadMaterial() {
  return outdoors(new THREE.MeshStandardMaterial({ roughness: .9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 'road', shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 mask; varying float vDirt; varying vec2 vRoad; varying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDirt = mask.w; vRoad = uv; vAt = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vDirt; varying vec2 vRoad; varying vec3 vAt; float puddle; float mud;
        float stripe(float x, float half_) { float s = max(fwidth(x), .004); return 1. - smoothstep(half_ - s, half_ + s, abs(x)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float reach = length(vViewPosition), o = vRoad.x, side = abs(o);
        vec4 broad = texture2D(uNoise, vAt.xz * .011), mid = texture2D(uNoise, vAt.xz * .071), fine = texture2D(uNoise, vAt.xz * .47);
        float speck = mix(texture2D(uNoise, vAt.xz * 1.9).a, .5, smoothstep(8., 46., reach));
        float along = mod(vRoad.y, 4096.);
        // Tarmac: pale stones, darker where wheels run, patched and cracked here and there.
        float wheel = exp(-pow((side - 1.75) / .42, 2.)) + exp(-pow((side - 3.95) / .42, 2.));
        vec3 tar = vec3(.070, .070, .074) * (.72 + .5 * broad.r) * (.70 + .62 * speck);
        tar *= 1. - .16 * wheel * (.5 + mid.g);
        vec2 cell = vec2(floor(o / 3.), floor(along / 11.));
        float patched = step(.90, fract(sin(dot(cell, vec2(12.9, 78.2))) * 43758.5)) * step(.12, fract(o / 3.)) * step(.05, fract(along / 11.));
        tar = mix(tar, tar * .62, patched);
        float crack = 1. - smoothstep(.006, .022, abs(texture2D(uNoise, vAt.xz * .16).g - .5));
        tar *= 1. - .30 * crack * step(.55, broad.b) * (1. - smoothstep(18., 60., reach));
        float worn = smoothstep(.28, .62, mid.b * .7 + fine.r * .5);
        float paint = stripe(side - 5.62, .075) + stripe(o, .065) * step(fract(along / 10.), .5);
        tar = mix(tar, vec3(.62, .61, .56) * (.75 + .3 * speck), clamp(paint, 0., 1.) * worn);
        tar = mix(tar, vec3(.135, .115, .085), smoothstep(5.55, 6., side + (fine.g - .5) * .9) * .75);
        // Packed earth with two pairs of ruts and loose stones.
        float rut = exp(-pow((side - 1.55 - (mid.r - .5) * .7) / .34, 2.)) + .6 * exp(-pow((side - 3.6 - (mid.g - .5) * .9) / .5, 2.));
        vec3 earth = mix(vec3(.140, .086, .048), vec3(.215, .145, .085), mid.r) * (.62 + .75 * mix(fine.b, speck, .6));
        earth *= 1. - .42 * clamp(rut, 0., 1.);
        mud = smoothstep(.35, .65, vDirt + (mid.g - .5) * .55 * step(.02, vDirt) * step(vDirt, .98));
        diffuseColor.rgb = mix(tar, earth, mud);
        // Rain fills the low places first.
        float low = smoothstep(.50, .66, broad.g * .55 + mid.r * .35 + wheel * .10 + rut * mud * .30);
        puddle = clamp(low * smoothstep(.35, 1., uWet), 0., 1.);
        diffuseColor.rgb *= mix(1., mix(.52, .30, puddle), min(1., uWet * 1.4));`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(mix(.88, .97, mud), mix(mix(.34, .62, mud), .045, puddle), min(1., uWet * 1.4));`);
  });
}

/** Open water out to the horizon. */
export function buildSea(): THREE.Mesh {
  const g = new THREE.RingGeometry(1, 5200, 64, 12).rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(g, outdoors(new THREE.MeshStandardMaterial({ color: new THREE.Color(.012, .040, .055), roughness: .16, metalness: 0 }), 'sea', shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 a = texture2D(uNoise, vAt.xz * .021 + uTime * vec2(.006, .003)).rg - .5, b = texture2D(uNoise, vAt.zx * .0053 - uTime * vec2(.0012, .002)).gr - .5;
        float calm = 1. - smoothstep(60., 1500., length(vViewPosition));
        normal = normalize(normal + (viewMatrix * vec4((a.x * .5 + b.x) * .5 * (.15 + calm), 0., (a.y * .5 + b.y) * .5 * (.15 + calm), 0.)).xyz);`);
  }));
  sea.name = 'sea';
  sea.position.set(100, SEA, 400);
  sea.layers.enable(1);
  return sea;
}

export { air };
