import * as THREE from 'three';
import { air, outdoors } from './air';
import { dice } from './dice';
import { KEYAKI, KEYAKI_B, KONARA, KONARA_B, LONE_SUGI, OTHER, PINE, PINE_B, SHRUB, SPECIES, SUGI, type Flora, type Model } from './growth';
import { readGround } from './ground';
import { CELL, SEA, SIDE, SOUTH, WEST, islandHeight, plain, slopeAt, woods } from './terrain';
import { roadEdge, type Post } from './stage';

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

interface Tree { x: number; y: number; z: number; kind: number; size: number; turn: number; tint: [number, number, number] }
/** Trees are drawn in full up to `uSwap`'s inner reach, thinned out up to this many metres, and as pictures beyond. */
const NEAR = 118;
/** Most of one kind that can stand within each reach. */
const MOST = [150, 420];
/** Side of one picture of a distant tree, and how many sides each kind is seen from. */
const PICTURE = 384, VIEWS = 2;

const foliageLight = `
  float through = pow(max(dot(normalize(-vViewPosition), uSunView), 0.), 4.);
  totalEmissiveRadiance += diffuseColor.rgb * uSunColour * through * .22;`;
/** Trees lean with the wind, more so towards the top. */
const sway = `
  float gust = sin(uTime * 1.3 + instanceMatrix[3].x * .31 + position.y * .35) + .5 * sin(uTime * 3.1 + position.y * .9 + instanceMatrix[3].z);
  transformed.xz += gust * .0011 * position.y * position.y * vec2(.8, .5);`;

/** Every tree on the island: modelled near the road you are on, pictures of the same models further off. */
export class Trees {
  readonly group = new THREE.Group();
  readonly trunks: Post[] = [];
  readonly count: number;
  /** How far out trees are drawn in full. Set lower on slower machines. */
  reach = 50;
  private readonly cells = new Map<number, Tree[]>();
  /** For each kind, the full and the thinned trees now in view. */
  private readonly near: { wood: THREE.InstancedMesh; leaves: THREE.InstancedMesh }[][] = [];
  private readonly last = new THREE.Vector3(1e9, 0, 0);
  private readonly models: Model[];
  private readonly uSwap = { value: new THREE.Vector4(1e9, 0, 0, NEAR) };

  /** `gardens` are shrubs people have planted. */
  constructor(renderer: THREE.WebGLRenderer, { models, barks, leaves }: Flora, keepClear: (x: number, z: number) => boolean, gardens: { x: number; y: number; z: number; size: number }[]) {
    this.group.name = 'trees';
    this.models = models;
    const all = plant(keepClear);
    for (const g of gardens) all.push({ ...g, kind: SHRUB, turn: g.x * 7 + g.z, tint: tintOf(SHRUB, g.x, g.z, 1) });
    this.count = all.length;
    for (const t of all) {
      const key = this.key(Math.floor(t.x / 64), Math.floor(t.z / 64)), list = this.cells.get(key);
      if (list) list.push(t); else this.cells.set(key, [t]);
      if (t.kind !== SHRUB) this.trunks.push({ x: t.x, z: t.z, r: .34 * t.size });
    }
    const woods = barks.map(bark => outdoors(new THREE.MeshLambertMaterial({ ...bark, vertexColors: true }), bark.normalMap ? 'bark' : 'bark-flat', shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + sway);
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(1.32, .70, uWet);');
    }));
    const leafs = leaves.map(map => this.leafMaterial(map)), shapes = leaves.map(map => new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: .35, side: THREE.DoubleSide }));
    models.forEach(model => {
      const leaf = leafs[model.leaf], shape = shapes[model.leaf];
      this.near.push([model.full, model.light].map((level, l) => {
        const wood = new THREE.InstancedMesh(level.wood, woods[model.bark], MOST[l]), leaves = new THREE.InstancedMesh(level.leaves, leaf, MOST[l]);
        leaves.customDepthMaterial = shape;
        for (const mesh of [wood, leaves]) {
          mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          this.group.add(mesh);
        }
        return { wood, leaves };
      }));
    });
    this.group.add(this.distant(all, this.portraits(renderer, leaves, barks.map(b => b.map))));
  }

  private key(i: number, j: number): number { return (i + 512) * 1024 + j + 512; }

  private leafMaterial(map: THREE.Texture): THREE.Material {
    return outdoors(new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, alphaTest: .30, alphaToCoverage: true }), 'leaf', shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float shade; varying float vShade;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShade = shade;' + sway);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vShade;')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          // Averaging thins the leaves with distance; put the weight back.
          vec2 texel = fwidth(vMapUv) * vec2(textureSize(map, 0));
          diffuseColor.a = clamp(diffuseColor.a * (1. + .22 * max(0., log2(max(texel.x, texel.y)))), 0., 1.);`)
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vShade * mix(1.32, .86, uWet);')
        .replace('#include <emissivemap_fragment>', foliageLight);
    });
  }

  /** Photograph each model from two sides, unlit: its colours and its outline. */
  private portraits(renderer: THREE.WebGLRenderer, maps: THREE.Texture[], barks: THREE.Texture[]): THREE.Texture {
    const S = PICTURE, target = new THREE.WebGLRenderTarget(S * SPECIES, S * VIEWS, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace });
    const before = renderer.getRenderTarget(), tone = renderer.toneMapping, clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(target);
    renderer.setClearColor(new THREE.Color(.05, .085, .02), 0);
    renderer.clear();
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    const flat = (map: THREE.Texture, attribute: string, colour: string) => new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { map: { value: map } },
      vertexShader: `attribute ${attribute}; varying vec3 s; varying vec2 v; void main() { s = vec3(${colour}); v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: 'uniform sampler2D map; varying vec3 s; varying vec2 v; void main() { vec4 c = texture2D(map, v); if (c.a < .35) discard; gl_FragColor = vec4(c.rgb * s * 1.32, 1.); }',
    });
    this.models.forEach((model, k) => {
      const tree = new THREE.Group().add(new THREE.Mesh(model.full.wood, flat(barks[model.bark], 'vec3 color', 'color')), new THREE.Mesh(model.full.leaves, flat(maps[model.leaf], 'float shade', 'shade')));
      const stage = new THREE.Scene().add(tree), camera = new THREE.OrthographicCamera(-model.half, model.half, model.high, -.02, .1, 60);
      camera.position.z = 30;
      for (let view = 0; view < VIEWS; view++) {
        tree.rotation.y = view * 1.9;
        target.viewport.set(k * S, view * S, S, S);
        target.scissor.set(k * S, view * S, S, S);
        target.scissorTest = true;
        renderer.setRenderTarget(target);
        renderer.render(stage, camera);
      }
    });
    target.viewport.set(0, 0, S * SPECIES, S * VIEWS);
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
    g.setAttribute('extent', new THREE.InstancedBufferAttribute(Float32Array.from(all.flatMap(t => [this.models[t.kind].half * t.size, this.models[t.kind].high * t.size])), 2));
    g.setAttribute('tint', new THREE.InstancedBufferAttribute(Float32Array.from(all.flatMap(t => t.tint)), 3));
    g.instanceCount = all.length;
    const material = outdoors(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, alphaToCoverage: true }), 'distant', shader => {
      shader.uniforms.uPicture = { value: picture };
      shader.uniforms.uSwap = this.uSwap;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 place; attribute vec2 extent; attribute vec3 tint; uniform vec4 uSwap; varying vec2 vCard; varying vec2 vPage; varying vec3 vLook; varying vec3 vSide;`)
        .replace('#include <begin_vertex>', `
          vec2 to = normalize(uEye.xz - place.xz);
          float shown = step(uSwap.w, distance(place.xz, uSwap.xz));
          vec3 across = vec3(to.y, 0., -to.x);
          // Every other one is a mirror image, and half are seen from another side.
          float flip = fract(place.x * 7.3) > .5 ? -1. : 1.;
          vCard = vec2(position.x * .5 + .5, position.y); vPage = vec2(place.w, step(.5, fract(place.z * 3.7))); vLook = tint;
          vSide = normalize(across * position.x * flip + vec3(to.x, 0., to.y) * .75 + vec3(0., position.y * 1.1 - .15, 0.));
          vec3 transformed = place.xyz + (across * position.x * flip * extent.x + vec3(0., position.y * extent.y, 0.)) * shown;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uPicture; varying vec2 vCard; varying vec2 vPage; varying vec3 vLook; varying vec3 vSide;')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(vSide, 0.)).xyz); vec3 nonPerturbedNormal = normal;')
        .replace('#include <color_fragment>', `
          vec2 card = (floor(vPage + .5) + clamp(vCard, .004, .996)) / vec2(${SPECIES}., ${VIEWS}.);
          vec4 seen = texture2D(uPicture, card);
          // Averaging thins the outline with distance; put the weight back.
          vec2 texel = fwidth(card) * vec2(${PICTURE * SPECIES}., ${PICTURE * VIEWS}.);
          float a = clamp(seen.a * (1. + .35 * max(0., log2(max(texel.x, texel.y)))), 0., 1.);
          if (a < .3) discard;
          vec3 own = seen.rgb / max(seen.a, .2);
          // Only what is green takes on the colour of the leaves; trunks keep their own.
          diffuseColor = vec4(own * mix(vLook.ggg, vLook, smoothstep(-.005, .015, own.g - own.r)) * mix(1., .72, uWet), a);`)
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
    const counts = this.near.map(() => [0, 0]), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), tint = new THREE.Color();
    for (let i = Math.floor((eye.x - NEAR) / 64); i <= Math.floor((eye.x + NEAR) / 64); i++) for (let j = Math.floor((eye.z - NEAR) / 64); j <= Math.floor((eye.z + NEAR) / 64); j++) {
      for (const t of this.cells.get(this.key(i, j)) ?? []) {
        const far = (t.x - eye.x) ** 2 + (t.z - eye.z) ** 2;
        if (far >= NEAR * NEAR) continue;
        const level = far < this.reach ** 2 && counts[t.kind][0] < MOST[0] ? 0 : 1;
        if (counts[t.kind][level] >= MOST[level]) continue;
        const n = counts[t.kind][level]++, { wood, leaves } = this.near[t.kind][level];
        m.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.turn), s.setScalar(t.size));
        wood.setMatrixAt(n, m); leaves.setMatrixAt(n, m);
        leaves.setColorAt(n, tint.setRGB(...t.tint));
      }
    }
    this.near.forEach((levels, k) => levels.forEach(({ wood, leaves }, l) => {
      wood.count = leaves.count = counts[k][l];
      // Nothing is drawn for a kind that does not grow here.
      wood.visible = leaves.visible = counts[k][l] > 0;
      wood.instanceMatrix.needsUpdate = leaves.instanceMatrix.needsUpdate = true;
      if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    }));
  }
}

/** The leaf colour of one tree: no two quite alike, and now and then one that has turned early. */
function tintOf(kind: number, x: number, z: number, shade: number): [number, number, number] {
  const a = (Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1, luck = Math.abs(a), b = Math.abs((luck * 97.13) % 1);
  const turned = kind === KEYAKI || kind === KEYAKI_B ? .09 : kind === KONARA || kind === KONARA_B ? .035 : 0;
  if (luck < turned) return [shade * (1.9 + b * .9), shade * (.80 + b * .22), shade * .62];
  const warm = (b - .5) * (kind === SUGI || kind === LONE_SUGI || kind === PINE || kind === PINE_B ? .22 : .40);
  return [shade * (1 + warm), shade, shade * (1 - warm * .8)];
}

/** Decide where everything grows: woods on the hills, lone trees on field edges, bushes along the verge. */
function plant(keepClear: (x: number, z: number) => boolean): Tree[] {
  const rng = dice(4242), out: Tree[] = [];
  const add = (x: number, z: number, kind: number, size: number, open = false) => {
    const y = islandHeight(x, z), turn = rng() * 6.283, shade = .82 + rng() * .36, dune = Math.abs(Math.sin(x * 3.7 + z * 1.9));
    // Pines take over by the sea, and a cedar with nothing round it keeps its lower boughs.
    if (kind < 2 && dune < 1 - THREE.MathUtils.smoothstep(y, SEA + 7, SEA + 24)) kind = PINE;
    if (kind === SUGI && open) kind = LONE_SUGI;
    if (OTHER[kind] !== undefined && Math.abs(Math.sin(x * 9.1 + z * 4.7)) > .6) kind = OTHER[kind];
    out.push({ x, y: y - .12, z, kind, size, turn, tint: tintOf(kind, x, z, shade) });
  };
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
      add(px, pz, cedar ? SUGI : pick > .62 ? KEYAKI : KONARA, cedar ? .72 + size * .5 : .70 + size * .52, dense < .42);
    } else if (edge < 26 && luck > .955 - .05 * (1 - farm)) {
      add(px, pz, edge < 5.4 || pick < .55 ? SHRUB : pick < .85 ? KONARA : KEYAKI, edge < 5.4 ? .55 + size * .5 : .7 + size * .5);
    } else if (farm < .6 && luck > .985) add(px, pz, pick < .4 ? SHRUB : KONARA, .7 + size * .6);
    else if (farm >= .6 && edge > 30 && luck > .9955) add(px, pz, pick < .5 ? KONARA : KEYAKI, .75 + size * .4);
  }
  return out;
}

export { air };
