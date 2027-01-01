import * as THREE from 'three';
import { air, outdoors } from './air';
import { readGround } from './ground';
import { CELL, SEA, SIDE, SOUTH, WEST, islandHeight, plain, slopeAt, woods } from './terrain';
import { roadEdge, type Post } from './stage';

export function dice(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

// ---------------------------------------------------------------- grass

/**
 * Grass round the camera. A fixed set of tufts is wrapped about the viewer as
 * they move, so the whole island is covered by one draw.
 */
export class Grass {
  readonly meshes: THREE.Mesh[] = [];

  constructor(ground: THREE.DataTexture) {
    // Near blades, then taller and wider clumps that carry the verge into the distance.
    this.layer(ground, { patch: 92, count: 30000, blades: 6, tall: .56, wide: .030, spread: .34, verge: 0 });
    this.layer(ground, { patch: 250, count: 15000, blades: 7, tall: .92, wide: .070, spread: .62, verge: 1 });
  }

  /** Share of the tufts to draw, for slower machines. */
  set density(share: number) {
    for (const mesh of this.meshes) (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(mesh.userData.count * share);
  }

  private layer(ground: THREE.DataTexture, o: { patch: number; count: number; blades: number; tall: number; wide: number; spread: number; verge: number }): void {
    const rng = dice(77 + o.patch), g = new THREE.InstancedBufferGeometry();
    const position: number[] = [], bend: number[] = [], index: number[] = [];
    for (let b = 0; b < o.blades; b++) {
      const a = rng() * 6.283, r = Math.sqrt(rng()) * o.spread, x = Math.cos(a) * r, z = Math.sin(a) * r, turn = rng() * 6.283, h = .6 + rng() * .4, lean = .18 + rng() * .34;
      const wx = Math.cos(turn) * o.wide, wz = Math.sin(turn) * o.wide, base = position.length / 3;
      for (const [t, w] of [[0, 1], [.55, .72], [1, 0]]) for (const s of t === 1 ? [0] : [-1, 1]) {
        position.push(x + wx * s * w, t * h, z + wz * s * w);
        bend.push(-Math.sin(turn) * lean * t * t, Math.cos(turn) * lean * t * t);
      }
      index.push(base, base + 1, base + 3, base, base + 3, base + 2, base + 2, base + 3, base + 4);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    g.setAttribute('bend', new THREE.Float32BufferAttribute(bend, 2));
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: o.count * 4 }, rng), 4));
    g.setIndex(index);
    g.instanceCount = o.count;
    const material = outdoors(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), `grass${o.verge}`, shader => {
      shader.uniforms.uGround = { value: ground };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          ${readGround} uniform sampler2D uNoise; attribute vec4 seed; attribute vec2 bend; varying vec3 vTint; varying float vTip;`)
        .replace('#include <begin_vertex>', `
          vec2 at = uEye.xz + mod(seed.xy * ${o.patch.toFixed(1)} - uEye.xz + ${(o.patch / 2).toFixed(1)}, ${o.patch.toFixed(1)}) - ${(o.patch / 2).toFixed(1)};
          vec4 here = groundAt(at);
          float off = length(at - uEye.xz) / ${(o.patch / 2).toFixed(1)};
          vec4 broad = textureLod(uNoise, at * .0021, 0.), mid = textureLod(uNoise, at * .017, 0.);
          float dry = smoothstep(.36, .74, mid.r * .62 + broad.g * .46 + .10 * (1. - smoothstep(0., 9., here.y)));
          float keep = (1. - smoothstep(.72, 1., off)) * step(${(SEA + 3).toFixed(1)}, here.x) * (1. - smoothstep(120., 170., here.x));
          float farm = smoothstep(.55, .8, here.z) * smoothstep(11., 15., here.y);
          float edge = here.y - .55 - seed.w * 1.1;
          ${o.verge ? `
            // Clumps like the strip beside the road and the edges of woods, and leave crops alone.
            keep *= step(0., edge - .5) * step(seed.z, .20 + .55 * mid.g + .35 * (1. - smoothstep(4., 16., here.y))) * (1. - farm) * smoothstep(.10, .24, off);
          ` : 'keep *= step(0., edge);'}
          float tall = ${o.tall.toFixed(2)} * (.55 + .75 * seed.z) * mix(1., .62, farm) * (.75 + .5 * mid.b) * smoothstep(0., 2.2, edge + .8);
          float gust = textureLod(uNoise, at * .011 - uTime * vec2(.031, .017), 0.).r - .45;
          vec3 transformed = vec3(position.x + bend.x * tall + gust * .34 * position.y * position.y * tall, position.y * tall, position.z + bend.y * tall + gust * .22 * position.y * position.y * tall) * keep;
          transformed += vec3(at.x, here.x - .05, at.y);
          vTip = position.y;
          vec3 fresh = mix(vec3(.062, .110, .020), vec3(.105, .150, .034), seed.w), straw = mix(vec3(.300, .225, .080), vec3(.420, .310, .120), seed.w);
          vTint = mix(fresh, straw, clamp(dry * .85 + (seed.z - .5) * .5, 0., 1.));
          vTint = mix(vTint, vec3(.070, .140, .022) * (.8 + .5 * seed.w), farm);
          vTint *= mix(1., .55, here.w * .6);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTint; varying float vTip;')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vTint * mix(.42, 1.5, vTip) * mix(1., .72, uWet);')
        // Blades let the low sun through when it is behind them.
        .replace('#include <emissivemap_fragment>', `
          float through = pow(max(dot(normalize(-vViewPosition), uSunView), 0.), 3.);
          totalEmissiveRadiance += diffuseColor.rgb * uSunColour * through * .30 * vTip;`);
    });
    const mesh = new THREE.Mesh(g, material);
    mesh.name = o.verge ? 'verge' : 'grass';
    mesh.userData.count = o.count;
    mesh.frustumCulled = false;
    mesh.receiveShadow = !o.verge;
    this.meshes.push(mesh);
  }
}

// ---------------------------------------------------------------- trees

interface Tree { x: number; y: number; z: number; kind: number; size: number; turn: number; shade: number }
const KINDS = 4, NEAR = 118;
/** Height and half width of each kind as modelled, for the distant pictures. */
const EXTENT = [[9.6, 5.4], [12.4, 4.6], [15.5, 3.5], [2.5, 2.1]];

function leafTexture(kind: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'), N = canvas.width = canvas.height = 256, c = canvas.getContext('2d')!, rng = dice(900 + kind);
  const palettes = [['#4c6b26', '#5f7f2c', '#38551d', '#7a8f3a'], ['#46652a', '#59792f', '#33501f', '#6f8636'], ['#28462a', '#33553a', '#1f3a22', '#3f6142'], ['#5a7a2c', '#6d8a34', '#446322', '#8a953f']];
  const palette = palettes[kind];
  const needle = kind === 2;
  for (let i = 0; i < (needle ? 560 : 330); i++) {
    const a = rng() * 6.283, r = Math.sqrt(rng()) * N * .43, x = N / 2 + Math.cos(a) * r, y = N / 2 + Math.sin(a) * r * (needle ? .72 : 1);
    c.save();
    c.translate(x, y);
    c.rotate(needle ? (rng() - .5) * 1.1 + (x > N / 2 ? .5 : -.5) + 1.57 : rng() * 6.283);
    c.fillStyle = palette[Math.floor(rng() * 4)];
    c.beginPath();
    if (needle) c.ellipse(0, 0, 1.5, 11 + rng() * 9, 0, 0, 6.283);
    else c.ellipse(0, 0, 4.2 + rng() * 2.6, 8 + rng() * 5, 0, 0, 6.283);
    c.fill();
    c.restore();
  }
  // Fill the see-through parts with leaf colour so the edges do not turn grey further away.
  const image = c.getImageData(0, 0, N, N), d = image.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { d[i] = 66; d[i + 1] = needle ? 74 : 92; d[i + 2] = 34; d[i + 3] = 1; }
  c.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** One tree as two meshes: its wood, and cards of leaves whose normals follow the crown. */
function growTree(kind: number): { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry } {
  const rng = dice(311 + kind * 97), wp: number[] = [], wi: number[] = [], lp: number[] = [], ln: number[] = [], lu: number[] = [], lc: number[] = [], li: number[] = [];
  const limb = (a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number) => {
    const axis = b.clone().sub(a).normalize(), u = new THREE.Vector3(axis.y, -axis.x, .01).normalize(), v = new THREE.Vector3().crossVectors(axis, u), base = wp.length / 3, S = 6;
    for (const [p, r] of [[a, ra], [b, rb]] as const) for (let i = 0; i < S; i++) {
      const t = i / S * 6.283;
      wp.push(p.x + (u.x * Math.cos(t) + v.x * Math.sin(t)) * r, p.y + (u.y * Math.cos(t) + v.y * Math.sin(t)) * r, p.z + (u.z * Math.cos(t) + v.z * Math.sin(t)) * r);
    }
    for (let i = 0; i < S; i++) { const n = (i + 1) % S; wi.push(base + i, base + S + i, base + n, base + n, base + S + i, base + S + n); }
  };
  const middle = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), out = new THREE.Vector3();
  const card = (p: THREE.Vector3, facing: THREE.Vector3, w: number, h: number, shade: number, roll = rng() * 6.283) => {
    right.set(facing.z + .001, 0, -facing.x).normalize();
    up.crossVectors(facing, right).normalize();
    const c = Math.cos(roll), s = Math.sin(roll), base = lp.length / 3;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const a = (x * c - y * s) * w, b = (x * s + y * c) * h;
      const q = p.clone().addScaledVector(right, a).addScaledVector(up, b);
      lp.push(q.x, q.y, q.z);
      out.copy(q).sub(middle).normalize(); out.y += .28; out.normalize();
      ln.push(out.x, out.y, out.z);
      lu.push(x * .5 + .5, y * .5 + .5);
      lc.push(shade);
    }
    li.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  if (kind === 2) {
    limb(v(0, -.4, 0), v(0, 14.4, 0), .30, .05);
    middle.set(0, 5.5, 0);
    // Boughs of uneven length in loose whorls, drooping lower down, with gaps that show the trunk.
    for (let k = 0; k < 74; k++) {
      const t = (k + rng()) / 74, y = 2.2 + t * 12.2, r = (3.3 * (1 - t) ** .9 + .22) * (.58 + rng() * .52), a = k * 2.4 + rng() * .8;
      const out = v(Math.cos(a), 0, Math.sin(a)), dir = v(Math.cos(a) * .55, 1, Math.sin(a) * .55).normalize();
      middle.y = y - .5;
      // Each bough is a flat spray seen from above and a hanging one seen from the side.
      card(out.clone().multiplyScalar(r * .56).setY(y - r * .16), dir, .42 + r * .24, r * .58, .50 + .42 * t + rng() * .16, (rng() - .5) * .35);
      card(out.clone().multiplyScalar(r * .60).setY(y - r * .20 - .1), v(-Math.sin(a), .12, Math.cos(a)).normalize(), r * .52, .30 + r * .14, .42 + .42 * t + rng() * .16, (rng() - .5) * .3);
    }
  } else if (kind === 3) {
    middle.set(0, .5, 0);
    for (let i = 0; i < 26; i++) {
      const a = rng() * 6.283, e = rng() * 1.35, d = v(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
      card(d.clone().multiply(v(1.25, 1.25, 1.25)).add(v(0, .45, 0)), d, .72, .66, .55 + .45 * Math.sin(e) + rng() * .1);
    }
  } else {
    const crown = kind === 0 ? { y: 6.1, rx: 4.3, ry: 2.9, base: 2.9, clumps: 13 } : { y: 7.9, rx: 3.3, ry: 4.0, base: 3.4, clumps: 13 };
    const fork = v(.12, crown.base, -.08);
    limb(v(0, -.5, 0), fork, kind ? .27 : .34, .22);
    for (let k = 0; k < crown.clumps; k++) {
      const a = k * 2.4 + rng() * .6, e = -.35 + 1.75 * (k + .5) / crown.clumps, reach = .60 + rng() * .14;
      const c = v(Math.cos(a) * Math.cos(e) * crown.rx * reach, crown.y + Math.sin(e) * crown.ry * reach, Math.sin(a) * Math.cos(e) * crown.rx * reach);
      if (k % 2 === 0) limb(fork, c, .15, .045);
      const size = crown.rx * (.36 + rng() * .11);
      for (let i = 0; i < 15; i++) {
        const b = rng() * 6.283, h = Math.asin(rng() * 1.7 - .7), d = v(Math.cos(b) * Math.cos(h), Math.sin(h), Math.sin(b) * Math.cos(h));
        middle.copy(c).lerp(v(0, crown.y - .6, 0), .45);
        const p = c.clone().addScaledVector(d, size * (.72 + rng() * .3));
        card(p, d, size * (.42 + rng() * .15), size * (.42 + rng() * .15), .48 + .52 * THREE.MathUtils.clamp((p.y - crown.base) / (crown.ry * 2), 0, 1) + rng() * .10 - (d.y < -.1 ? .16 : 0));
      }
    }
  }
  const wood = new THREE.BufferGeometry();
  wood.setAttribute('position', new THREE.Float32BufferAttribute(wp.length ? wp : [0, 0, 0], 3));
  wood.setIndex(wi.length ? wi : [0, 0, 0]);
  wood.computeVertexNormals();
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
  leaves.setAttribute('normal', new THREE.Float32BufferAttribute(ln, 3));
  leaves.setAttribute('uv', new THREE.Float32BufferAttribute(lu, 2));
  leaves.setAttribute('shade', new THREE.Float32BufferAttribute(lc, 1));
  leaves.setIndex(li);
  return { wood, leaves };
}

const foliageLight = `
  float through = pow(max(dot(normalize(-vViewPosition), uSunView), 0.), 4.);
  totalEmissiveRadiance += diffuseColor.rgb * uSunColour * through * .22;`;

/** Every tree on the island: modelled near the road you are on, pictures of the same models further off. */
export class Trees {
  readonly group = new THREE.Group();
  readonly trunks: Post[] = [];
  readonly count: number;
  private readonly cells = new Map<number, Tree[]>();
  private readonly near: { wood: THREE.InstancedMesh; leaves: THREE.InstancedMesh }[] = [];
  private readonly last = new THREE.Vector3(1e9, 0, 0);
  private readonly models = Array.from({ length: KINDS }, (_, k) => growTree(k));
  private readonly uSwap = { value: new THREE.Vector4(1e9, 0, 0, NEAR) };

  constructor(renderer: THREE.WebGLRenderer, keepClear: (x: number, z: number) => boolean) {
    this.group.name = 'trees';
    const all = plant(keepClear);
    this.count = all.length;
    for (const t of all) {
      const key = this.key(Math.floor(t.x / 64), Math.floor(t.z / 64)), list = this.cells.get(key);
      if (list) list.push(t); else this.cells.set(key, [t]);
      if (t.kind !== 3) this.trunks.push({ x: t.x, z: t.z, r: .34 * t.size });
    }
    const bark = outdoors(new THREE.MeshLambertMaterial({ color: new THREE.Color(.085, .062, .045) }), 'bark');
    const maps = this.models.map((_, k) => leafTexture(k));
    this.models.forEach((model, k) => {
      const leaf = this.leafMaterial(maps[k]);
      const wood = new THREE.InstancedMesh(model.wood, bark, 420), leaves = new THREE.InstancedMesh(model.leaves, leaf, 420);
      leaves.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: maps[k], alphaTest: .35, side: THREE.DoubleSide });
      for (const mesh of [wood, leaves]) {
        mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.group.add(mesh);
      }
      this.near.push({ wood, leaves });
    });
    this.group.add(this.distant(all, this.portraits(renderer, maps)));
  }

  private key(i: number, j: number): number { return (i + 512) * 1024 + j + 512; }

  private leafMaterial(map: THREE.Texture): THREE.Material {
    return outdoors(new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, alphaTest: .30, alphaToCoverage: true }), 'leaf', shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float shade; varying float vShade;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vShade = shade;
          float sway = sin(uTime * 1.3 + instanceMatrix[3].x * .31 + position.y * .5) + .5 * sin(uTime * 3.1 + position.x * 1.7 + instanceMatrix[3].z);
          transformed.xz += sway * .012 * position.y * vec2(.8, .5);`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vShade;')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vShade * vShade * mix(1.15, .80, uWet);')
        .replace('#include <emissivemap_fragment>', foliageLight);
    });
  }

  /** Photograph each model once, side on, unlit: its colours and its outline. */
  private portraits(renderer: THREE.WebGLRenderer, maps: THREE.Texture[]): THREE.Texture {
    const S = 384, target = new THREE.WebGLRenderTarget(S * KINDS, S, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace });
    const before = renderer.getRenderTarget(), tone = renderer.toneMapping, clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(target);
    renderer.setClearColor(new THREE.Color(.05, .085, .02), 0);
    renderer.clear();
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    this.models.forEach((model, k) => {
      const stage = new THREE.Scene(), [h, w] = EXTENT[k];
      stage.add(new THREE.Mesh(model.wood, new THREE.MeshBasicMaterial({ color: new THREE.Color(.07, .052, .038) })));
      stage.add(new THREE.Mesh(model.leaves, new THREE.ShaderMaterial({
        side: THREE.DoubleSide, uniforms: { map: { value: maps[k] } },
        vertexShader: 'attribute float shade; varying float s; varying vec2 v; void main() { s = shade; v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: 'uniform sampler2D map; varying float s; varying vec2 v; void main() { vec4 c = texture2D(map, v); if (c.a < .35) discard; gl_FragColor = vec4(c.rgb * s * s * 1.15, 1.); }',
      })));
      const camera = new THREE.OrthographicCamera(-w, w, h, -.02, .1, 60);
      camera.position.z = 30;
      target.viewport.set(k * S, 0, S, S);
      target.scissor.set(k * S, 0, S, S);
      target.scissorTest = true;
      renderer.setRenderTarget(target);
      renderer.render(stage, camera);
    });
    target.viewport.set(0, 0, S * KINDS, S);
    target.scissorTest = false;
    renderer.autoClear = auto;
    renderer.toneMapping = tone;
    renderer.setClearColor(clear, alpha);
    renderer.setRenderTarget(before);
    return target.texture;
  }

  private distant(all: Tree[], picture: THREE.Texture): THREE.Mesh {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('place', new THREE.InstancedBufferAttribute(Float32Array.from(all.flatMap(t => [t.x, t.y, t.z, t.kind])), 4));
    g.setAttribute('look', new THREE.InstancedBufferAttribute(Float32Array.from(all.flatMap(t => [t.size, t.shade])), 2));
    g.instanceCount = all.length;
    const material = outdoors(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, alphaToCoverage: true }), 'distant', shader => {
      shader.uniforms.uPicture = { value: picture };
      shader.uniforms.uSwap = this.uSwap;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 place; attribute vec2 look; uniform vec4 uSwap; varying vec2 vCard; varying float vKind; varying float vLook; varying vec3 vSide;`)
        .replace('#include <begin_vertex>', `
          vec2 size = place.w < .5 ? vec2(${EXTENT[0][1]}, ${EXTENT[0][0]}) : place.w < 1.5 ? vec2(${EXTENT[1][1]}, ${EXTENT[1][0]}) : place.w < 2.5 ? vec2(${EXTENT[2][1]}, ${EXTENT[2][0]}) : vec2(${EXTENT[3][1]}, ${EXTENT[3][0]});
          vec2 to = normalize(uEye.xz - place.xz);
          float shown = step(uSwap.w, distance(place.xz, uSwap.xz));
          vec3 across = vec3(to.y, 0., -to.x);
          // Every other one is a mirror image.
          float flip = fract(place.x * 7.3) > .5 ? -1. : 1.;
          vCard = vec2(position.x * .5 + .5, position.y); vKind = place.w; vLook = look.y;
          vSide = normalize(across * position.x * flip + vec3(to.x, 0., to.y) * .75 + vec3(0., position.y * 1.1 - .15, 0.));
          vec3 transformed = place.xyz + (across * position.x * flip * size.x + vec3(0., position.y * size.y, 0.)) * look.x * shown;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uPicture; varying vec2 vCard; varying float vKind; varying float vLook; varying vec3 vSide;')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(vSide, 0.)).xyz); vec3 nonPerturbedNormal = normal;')
        .replace('#include <color_fragment>', `
          vec2 card = vec2((floor(vKind + .5) + clamp(vCard.x, .004, .996)) / ${KINDS}., vCard.y);
          vec4 seen = texture2D(uPicture, card);
          // Averaging thins the outline with distance; put the weight back.
          vec2 texel = fwidth(card) * vec2(${384 * KINDS}., 384.);
          float a = clamp(seen.a * (1. + .35 * max(0., log2(max(texel.x, texel.y)))), 0., 1.);
          if (a < .3) discard;
          diffuseColor = vec4(seen.rgb / max(seen.a, .2) * vLook * mix(1., .72, uWet), a);`)
        .replace('#include <emissivemap_fragment>', foliageLight);
    });
    const mesh = new THREE.Mesh(g, material);
    mesh.name = 'distant_trees';
    mesh.frustumCulled = false;
    mesh.layers.enable(1);
    return mesh;
  }

  /** Swap pictures for models as the viewer moves. */
  update(eye: THREE.Vector3): void {
    if ((eye.x - this.last.x) ** 2 + (eye.z - this.last.z) ** 2 < 64) return;
    this.last.copy(eye);
    this.uSwap.value.set(eye.x, 0, eye.z, NEAR);
    const counts = new Array<number>(KINDS).fill(0), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), tint = new THREE.Color();
    for (let i = Math.floor((eye.x - NEAR) / 64); i <= Math.floor((eye.x + NEAR) / 64); i++) for (let j = Math.floor((eye.z - NEAR) / 64); j <= Math.floor((eye.z + NEAR) / 64); j++) {
      for (const t of this.cells.get(this.key(i, j)) ?? []) {
        if ((t.x - eye.x) ** 2 + (t.z - eye.z) ** 2 >= NEAR * NEAR || counts[t.kind] >= 420) continue;
        const n = counts[t.kind]++, { wood, leaves } = this.near[t.kind];
        m.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.turn), s.setScalar(t.size));
        wood.setMatrixAt(n, m); leaves.setMatrixAt(n, m);
        leaves.setColorAt(n, tint.setScalar(t.shade));
      }
    }
    this.near.forEach(({ wood, leaves }, k) => {
      wood.count = leaves.count = counts[k];
      wood.instanceMatrix.needsUpdate = leaves.instanceMatrix.needsUpdate = true;
      if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    });
  }
}

/** Decide where everything grows: woods on the hills, lone trees on field edges, bushes along the verge. */
function plant(keepClear: (x: number, z: number) => boolean): Tree[] {
  const rng = dice(4242), out: Tree[] = [];
  const add = (x: number, z: number, kind: number, size: number) => out.push({ x, y: islandHeight(x, z) - .12, z, kind, size, turn: rng() * 6.283, shade: .82 + rng() * .36 });
  for (let z = SOUTH + 40; z < SOUTH + SIDE * CELL - 40; z += 8.5) for (let x = WEST + 40; x < WEST + SIDE * CELL - 40; x += 8.5) {
    const px = x + (rng() - .5) * 7, pz = z + (rng() - .5) * 7, luck = rng(), pick = rng(), size = rng(), y = islandHeight(px, pz);
    if (y < SEA + 3.5 || y > 205) continue;
    const edge = roadEdge(px, pz);
    if (edge < 3.4 || keepClear(px, pz)) continue;
    const dense = woods(px, pz), farm = plain(px, pz);
    if (luck < dense * .60) {
      if (edge < 5.2 || slopeAt(px, pz) > .85) continue;
      // Cedars take over with height and stand together in plantations.
      const cedar = pick < .16 + .5 * THREE.MathUtils.smoothstep(y, 26, 90) + (Math.sin(px * .012) * Math.sin(pz * .015) > .45 ? .5 : 0);
      add(px, pz, cedar ? 2 : pick > .62 ? 1 : 0, cedar ? .72 + size * .5 : .70 + size * .52);
    } else if (edge < 26 && luck > .955 - .05 * (1 - farm)) {
      add(px, pz, edge < 5.4 || pick < .55 ? 3 : pick < .85 ? 0 : 1, edge < 5.4 ? .55 + size * .5 : .7 + size * .5);
    } else if (farm < .6 && luck > .985) add(px, pz, pick < .4 ? 3 : 0, .7 + size * .6);
    else if (farm >= .6 && edge > 30 && luck > .9955) add(px, pz, pick < .5 ? 0 : 1, .75 + size * .4);
  }
  return out;
}

export { air };
