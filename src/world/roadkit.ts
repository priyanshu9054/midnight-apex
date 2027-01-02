import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { addPass, lampless } from '../core/passes';
import { ROOFS_GLSL, roofs } from './roofs';

export interface Frame {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  distance: number;
}

/** Evenly spaced frames along a closed or open centreline. */
export function sampleFrames(curve: THREE.Curve<THREE.Vector3>, divisions: number, closed: boolean): Frame[] {
  const frames: Frame[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  let distance = 0;
  let prev: THREE.Vector3 | null = null;
  const count = closed ? divisions : divisions + 1;

  for (let i = 0; i < count; i++) {
    const t = i / divisions;
    const pos = curve.getPointAt(Math.min(t, 1));
    const tangent = curve.getTangentAt(Math.min(t, 1)).setY(0).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    if (prev) distance += pos.distanceTo(prev);
    prev = pos;
    frames.push({ pos, tangent, right, distance });
  }
  return frames;
}

/**
 * Flat ribbon following the centreline, UV-tiled along its length.
 * Winding matters: get it backwards and the whole road is backface-culled.
 */
export function buildRibbon(
  frames: Frame[],
  half: number,
  y: number,
  totalLength: number,
  closed = true,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const vScale = totalLength / (half * 2);
  const last = closed ? frames.length : frames.length - 1;

  for (let i = 0; i < last; i++) {
    const a = frames[i];
    const b = frames[(i + 1) % frames.length];
    const bDist = closed && i === frames.length - 1 ? totalLength : b.distance;

    const al = [a.pos.x - a.right.x * half, y, a.pos.z - a.right.z * half];
    const ar = [a.pos.x + a.right.x * half, y, a.pos.z + a.right.z * half];
    const bl = [b.pos.x - b.right.x * half, y, b.pos.z - b.right.z * half];
    const br = [b.pos.x + b.right.x * half, y, b.pos.z + b.right.z * half];

    const va = (a.distance / totalLength) * vScale;
    const vb = (bDist / totalLength) * vScale;

    positions.push(...al, ...br, ...bl, ...al, ...ar, ...br);
    uvs.push(0, va, 1, vb, 0, vb, 0, va, 1, va, 1, vb);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export function wallQuad(ax: number, az: number, bx: number, bz: number, y0: number, y1: number) {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az],
      3,
    ),
  );
  // UVs are not used by every caller, but mergeGeometries refuses to combine
  // geometries with different attribute sets, so every quad carries them.
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  g.computeVertexNormals();
  return g;
}

/** Box helper in world space, used for kerbs, buildings and props. */
export function box(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotY = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

/**
 * Merge a pile of geometries, reconciling their attribute sets first.
 *
 * mergeGeometries() fails outright if one geometry has a UV set and another
 * does not, and the failure surfaces far away as a null geometry, so the
 * normalisation happens here rather than at every call site.
 */
export function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (!parts.length) return null;

  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const optional = ['uv', 'uv1', 'uv2', 'color', 'tangent'];
  for (const name of optional) {
    const some = flat.some((g) => g.getAttribute(name));
    const all = flat.every((g) => g.getAttribute(name));
    if (some && !all) {
      for (const g of flat) g.deleteAttribute(name);
    }
  }
  for (const g of flat) if (!g.getAttribute('normal')) g.computeVertexNormals();

  const merged = mergeGeometries(flat, false);
  if (!merged) {
    console.warn('[roadkit] mergeAll failed; attributes still mismatched');
    return flat[0];
  }
  return merged;
}

/**
 * Radial falloff written into RGB, with alpha left at 1.
 *
 * makeRadialGlow() paints white at a falling alpha, so its colour channels are
 * white everywhere and only its alpha varies. That is fine for an additive
 * pool, but as an alphaMap (three.js reads the green channel) it is fully
 * opaque, and as a colour map on a reflective material it produces a
 * hard-edged mirror slab on the road. Masks need the falloff in RGB.
 */
export function makeSoftMask(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.4, '#c8c8c8');
  g.addColorStop(0.72, '#3c3c3c');
  g.addColorStop(1, '#000000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

/** Soft radial falloff, used for fake light pools and puddle glow. */
export function makeRadialGlow(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.4)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let grit: THREE.DataTexture | undefined;
/** Fine random stones, shared by the asphalt, its mirror and the road paint. */
export function roadGrit(): THREE.DataTexture {
  if (grit) return grit;
  grit = new THREE.DataTexture(Uint8Array.from({ length: 256 * 256 }, () => Math.random() * 256), 256, 256, THREE.RedFormat);
  grit.wrapS = grit.wrapT = THREE.RepeatWrapping;
  grit.magFilter = THREE.LinearFilter;
  grit.minFilter = THREE.LinearMipmapLinearFilter;
  grit.generateMipmaps = true;
  grit.repeat.set(5, 5);
  grit.needsUpdate = true;
  return grit;
}

/** Ribbon UVs already measure distance in road widths. One tile spans two widths. */
export function makeAsphaltMaterial() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 2048;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#121214';
  ctx.fillRect(0, 0, 1024, 2048);
  for (let i = 0; i < 80; i++) {
    const x = Math.random() * 1024;
    const y = Math.random() * 2048;
    ctx.fillStyle = i % 2 ? '#0a091518' : '#96969010';
    ctx.fillRect(x, y, 25 + Math.random() * 210, 25 + Math.random() * 380);
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 1; k < 18; k++) ctx.lineTo(x + k * 4, y + Math.random() * 9 + k * 2);
    ctx.strokeStyle = '#11101580';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  for (const lane of [174, 398, 626, 850]) {
    for (const x of [lane - 46, lane + 46]) {
      const rubber = ctx.createLinearGradient(x - 24, 0, x + 24, 0);
      rubber.addColorStop(0, '#11121700');
      rubber.addColorStop(0.5, '#11121766');
      rubber.addColorStop(1, '#11121700');
      ctx.fillStyle = rubber;
      ctx.fillRect(x - 24, 0, 48, 2048);
    }
  }
  ctx.fillStyle = '#a5a29a';
  for (const x of [118, 898]) ctx.fillRect(x, 0, 8, 2048);
  for (const x of [312, 508, 704]) {
    for (let y = 0; y < 2048; y += 512) ctx.fillRect(x, y, 8, 190);
  }
  // Tyres have scrubbed the paint thin.
  for (const x of [118, 312, 508, 704, 898]) for (let i = 0; i < 1500; i++) {
    ctx.fillStyle = i % 3 ? '#121214b0' : '#121214';
    ctx.fillRect(x - 1 + Math.random() * 9, Math.random() * 2048, .6 + Math.random() * 1.6, 1 + Math.random() ** 3 * 15);
  }
  // Tar-filled cracks and square patches where the road has been dug up.
  ctx.lineCap = 'round';
  for (let i = 0; i < 15; i++) {
    let x = Math.random() * 1024, y = Math.random() * 2048, a = Math.random() * 6.3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 26; k++) { a += (Math.random() - .5) * 1.1; x += Math.cos(a) * 15; y += Math.sin(a) * 24; ctx.lineTo(x, y); }
    ctx.strokeStyle = '#050508d0';
    ctx.lineWidth = 2 + Math.random() * 3;
    ctx.stroke();
  }
  for (let i = 0; i < 7; i++) {
    const w = 90 + Math.random() * 150, h = 160 + Math.random() * 420, x = Math.random() * (1024 - w), y = Math.random() * (2048 - h);
    ctx.fillStyle = '#0b0c0fb8';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#040407';
    ctx.lineWidth = 4;
    ctx.strokeRect(x, y, w, h);
  }

  for (let y = 0; y < 2048; y += 256) {
    for (const x of [15, 951]) {
      ctx.fillStyle = '#15181c';
      ctx.fillRect(x, y, 58, 31);
      ctx.fillStyle = '#56585b';
      for (let i = 2; i < 58; i += 5) ctx.fillRect(x + i, y + 2, 2, 27);
    }
  }
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const grain = (Math.random() + Math.random() - 1) * 20;
    const wear = Math.random() < 0.14 ? 0.39 : 1;
    for (let c = 0; c < 3; c++) pixels[i+c] = pixels[i+c] * wear + grain;
  }
  ctx.putImageData(image, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.y = 0.5;
  map.anisotropy = 16;
  map.colorSpace = THREE.SRGBColorSpace;

  const grit = roadGrit();
  const material = new THREE.MeshStandardMaterial({
    map, bumpMap: grit, bumpScale: 0.003, roughness: 0.36,
    metalness: 0.0, envMapIntensity: 0.10,
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.uGrit = { value: grit };
    shader.uniforms.uSoak = downpour.uSoak;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoad;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = (modelMatrix * vec4(position, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uGrit; varying vec3 vRoad;\n${POOLS}`)
      .replace('#include <roughnessmap_fragment>', `
        float pool = roadPool(uGrit, vRoad.xz);
        float roadNear = 1. - smoothstep(6., 34., length(vViewPosition));
        // Each stone catches a lamp or misses it, so highlights break into grain up close.
        float stone = roadStone(uGrit, vMapUv);
        float glint = mix(.62, smoothstep(.34, .80, stone) * 1.9, roadNear * (1. - .55 * pool));
        float roughnessFactor = mix(.40, .24, pool);
        diffuseColor.rgb *= mix(1., .55, pool);`)
      .replace('#include <aomap_fragment>', `
        // Keep the bright core of a lamp's reflection and drop the haze round it.
        reflectedLight.directSpecular = max(reflectedLight.directSpecular * glint * mix(.80, 1.1, pool) - vec3(.016), 0.);
        reflectedLight.indirectDiffuse *= .6;`);
  };
  material.customProgramCacheKey = () => 'wet-asphalt';
  return material;
}

/** How hard it rains on the city and the docks, 0 to 1, and a clock for the drops. */
export const downpour = { uSoak: { value: 0 }, uRainTime: { value: 0 } };
/** How much less it takes for water to stand when it pours. */
export const SOAK = .065;

/** Where water stands: broad patches along the wheel tracks. Shared by the asphalt and its mirror. */
const POOLS = `
  uniform float uSoak;
  float roadPool(sampler2D grit, vec2 at) {
    float wet = texture2D(grit, at * .0021).r * .62 + texture2D(grit, at * .013).r * .38;
    return smoothstep(.50, .62, wet + uSoak * ${SOAK});
  }
  /** The road's grain, drawn out along the lane by years of tyres. */
  float roadStone(sampler2D grit, vec2 lane) {
    return texture2D(grit, lane * vec2(7.9, 4.3)).r * .38 + texture2D(grit, lane.yx * vec2(2.9, 13.) + .37).r * .32
      + texture2D(grit, lane * vec2(23., 11.) + .61).r * .30;
  }`;

/** Road paint that has been driven over: thin, chipped and dirty. */
export function wornPaint(color: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color, roughness: .55, envMapIntensity: .15, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  material.onBeforeCompile = shader => {
    shader.uniforms.uGrit = { value: roadGrit() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoad;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = (modelMatrix * vec4(position, 1.)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uGrit; varying vec3 vRoad;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float broad = texture2D(uGrit, vRoad.xz * .008).r, chip = texture2D(uGrit, vRoad.xz * .11).r * .6 + texture2D(uGrit, vRoad.zx * vec2(.05, .23)).r * .4;
        diffuseColor.a *= .42 + .52 * smoothstep(.24, .52, chip * .62 + broad * .38);
        diffuseColor.rgb *= .62 + .5 * broad;`);
  };
  material.customProgramCacheKey = () => 'worn-paint';
  return material;
}

/** Project a reduced-resolution mirror view only onto the asphalt ribbon. */
export function wetRoad(road: THREE.BufferGeometry) {
  const geometry = road.clone().rotateX(Math.PI / 2);
  const mirror = new Reflector(geometry, {
    textureWidth: 640, textureHeight: 360, multisample: 0, clipBias: 0.0002,
    shader: {
      uniforms: { tDiffuse: { value: null }, textureMatrix: { value: null },
        color: { value: null }, grit: { value: null } },
      vertexShader: `
        uniform mat4 textureMatrix;
        varying vec4 projected;
        varying vec3 world;
        varying vec2 lane;
        void main() {
          lane = uv * vec2(1., .5);
          projected = textureMatrix * vec4(position, 1.);
          vec4 at = modelMatrix * vec4(position, 1.);
          world = at.xyz;
          gl_Position = projectionMatrix * viewMatrix * at;
        }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform sampler2D grit;
        varying vec4 projected;
        varying vec3 world;
        varying vec2 lane;
        ${POOLS}
        float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
        ${ROOFS_GLSL}
        uniform float uRainTime;
        /** How the rings of falling drops bend the image. One drop at a time to each small square, in two sizes. */
        vec2 rings(vec2 at) {
          vec2 sum = vec2(0.);
          for (int k = 0; k < 2; k++) {
            vec2 p = at * (k == 0 ? 2.3 : 3.7) + float(k) * 17.3, cell = floor(p);
            float t = uRainTime * (k == 0 ? 1.7 : 2.3) + hash(cell + .5) * 9., beat = floor(t), life = t - beat;
            vec2 d = p - cell - (.3 + .4 * vec2(hash(cell + beat * .37), hash(cell.yx + beat * .71 + 3.)));
            float r = length(d), wave = (r - .28 * life) * 34.;
            sum += d / max(r, .02) * exp(-wave * wave * .22) * cos(wave) * (1. - life) * (1. - life);
          }
          return sum;
        }
        void main() {
          vec2 uv = projected.xy / projected.w;
          float away = distance(cameraPosition, world);
          float pool = roadPool(grit, world.xz);
          float fine = 1. - smoothstep(12., 55., away);
          vec2 ripple = (vec2(texture2D(grit, world.xz * .47).r, texture2D(grit, world.zx * .39 + .5).r) - .5) * fine;
          uv += ripple * vec2(.030, .055) * mix(1., .16, pool);
          float near = 1. - smoothstep(7., 26., away);
          if (uSoak * near > .01 && !sheltered(world)) uv += rings(world.xz) * uSoak * near * mix(.022, .050, pool);
          // Rough wet stone stretches a light towards you, so blur mostly up and down the screen.
          float streak = mix(.16, .022, pool) * (.55 + .45 * smoothstep(3., 30., away));
          // Sample close to the mirror image more often. Pair opposite taps to
          // keep the centre of a distant light steady over rough ground.
          float jitter = .18 + .64 * hash(gl_FragCoord.xy);
          vec3 reflection = vec3(0.);
          float total = 0.;
          for (int i = 0; i < 8; i++) {
            float offset = (floor(float(i) * .5) + jitter) * .25;
            float t = offset * offset * (i % 2 == 0 ? 1. : -1.);
            float w = (.48 + offset) * exp(-t * t * 2.6);
            vec2 at = uv + vec2(t * .034 * sin(float(i) * 2.4), t) * streak;
            reflection += min(texture2D(tDiffuse, at).rgb, vec3(4.5)) * w;
            total += w;
          }
          // Wet stone hides faint haze and keeps the lamps: trim the floor, keep the peaks.
          reflection = max(reflection / total - vec3(.030, .028, .036), 0.) * 1.55;
          float facing = clamp(normalize(cameraPosition - world).y, 0., 1.);
          float fresnel = .035 + .965 * pow(1. - facing, 4.2);
          float strength = fresnel * mix(.62, 1.05, pool) * (1. - smoothstep(110., 230., away));
          // Between the pools only the tops of the stones are wet.
          float stone = roadStone(grit, lane);
          strength *= mix(1., mix(.45 + 1.1 * smoothstep(.36, .72, stone), 1., pool), fine);
          gl_FragColor = vec4(reflection * strength, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    },
  });
  // A dedicated reflection layer skips the road, hero mesh and detail below the kerb.
  const renderMirror = mirror.onBeforeRender;
  mirror.onBeforeRender = () => { /* drawn ahead of the main picture */ };
  addPass(mirror, (renderer, camera) => {
    let scene: THREE.Object3D = mirror;
    while (scene.parent) scene = scene.parent;
    mirror.getReflectionCamera(camera).layers.set(1);
    lampless(scene as THREE.Scene, () => renderMirror.call(mirror, renderer, scene as THREE.Scene, camera, mirror.geometry, mirror.material as THREE.Material, null as unknown as THREE.Group));
  });
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = 0.001;
  const material = mirror.material as THREE.ShaderMaterial;
  material.uniforms.grit.value = roadGrit();
  Object.assign(material.uniforms, downpour, roofs);
  material.transparent = true;
  material.blending = THREE.AdditiveBlending;
  material.depthWrite = false;
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  material.polygonOffsetUnits = -1;
  return mirror;
}
