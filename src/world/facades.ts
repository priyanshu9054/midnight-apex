import * as THREE from 'three';
import { seeded } from './cityTextures';

/**
 * Building fronts with real depth: concrete frames, balconies, fins and ledges
 * around windows whose rooms are traced in the fragment shader.
 */

/** Surface finishes understood by the wall material. */
const METAL = 0, CONCRETE = 1, TILE = 2;
type Finish = typeof METAL | typeof CONCRETE | typeof TILE;

/** What is behind a window: open-plan office, flat, small office or lit stairwell. */
type Look = 0 | 1 | 2 | 3;

export interface FrontParts { walls: THREE.BufferGeometry[]; windows: THREE.BufferGeometry[] }

export interface Front {
  width: number;
  height: number;
  /** 0 concrete offices, 1 flats with balconies, 2 tiled mid-rise, 3 curtain wall. */
  style: number;
  seed: number;
  /** Moves a part built at the origin, facing +Z, onto the building. */
  put: (g: THREE.BufferGeometry, along: number, y: number, proud: number) => THREE.BufferGeometry;
  strip: (along: number, y: number, proud: number, w: number, h: number, deep: number, colour: number, gain?: number) => void;
}

/** Shops and their name boards fill everything below this. */
const FIRST_FLOOR = 4.5;
const PALETTE: [number, Finish][][] = [
  [[0x6d675d, CONCRETE], [0x5b5d61, CONCRETE], [0x776a5a, CONCRETE]],
  [[0x83796a, CONCRETE], [0x6c7078, CONCRETE], [0x7b6654, TILE]],
  [[0x6b4735, TILE], [0x77726a, TILE], [0x414c5a, TILE]],
  [[0x20252d, METAL], [0x2b2a2c, METAL], [0x1a2530, METAL]],
];

export function buildFront(f: Front, parts: FrontParts): void {
  const rng = seeded(f.seed);
  const { width, height, put } = f;
  const [tint, finish] = PALETTE[f.style][Math.floor(rng() * 3)];
  const floors = Math.max(1, Math.round((height - FIRST_FLOOR - .5) / 3.25));
  const storey = (height - FIRST_FLOOR - .5) / floors;

  /** A box between two heights, reaching from `back` to `front` metres out from the building line. */
  const block = (x: number, y0: number, y1: number, back: number, front: number, w: number, colour = tint, kind: Finish = finish) => {
    const g = new THREE.BoxGeometry(w, y1 - y0, front - back);
    const uv = g.attributes.uv, at = g.attributes.position;
    // uv.x carries the finish; uv.y darkens the part of a ledge that runs into the wall.
    for (let i = 0; i < uv.count; i++) uv.setXY(i, kind, at.getZ(i) > 0 ? 1 : 0);
    const c = new THREE.Color(colour), rgb = new Float32Array(uv.count * 3);
    for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i);
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    parts.walls.push(put(g, x, (y0 + y1) / 2, (back + front) / 2));
  };
  const glass = (x: number, y0: number, y1: number, proud: number, w: number, bays: number, look: Look, share: number, sill: number) => {
    const g = new THREE.PlaneGeometry(w, y1 - y0);
    const uv = g.attributes.uv;
    const pane = new Float32Array(uv.count * 4), room = new Float32Array(uv.count * 3), seed = rng();
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * w, uv.getY(i) * (y1 - y0));
      pane.set([w, y1 - y0, bays, seed], i * 4);
      room.set([look, share, sill], i * 3);
    }
    g.setAttribute('aPane', new THREE.BufferAttribute(pane, 4));
    g.setAttribute('aRoom', new THREE.BufferAttribute(room, 3));
    parts.windows.push(put(g, x, (y0 + y1) / 2, proud));
  };
  const cooler = (x: number, y: number, back: number) => {
    block(x, y, y + .62, back, back + .32, .82, 0xa7a59e, METAL);
    block(x - .12, y + .08, y + .54, back + .32, back + .335, .46, 0x24262a, METAL);
  };
  const dark = 0x191b20;

  if (f.style === 0) {
    const bays = Math.max(6, Math.round(width / 1.35));
    for (let i = 0; i < floors; i++) {
      const y = FIRST_FLOOR + i * storey;
      block(0, y - .3, y + .92, 0, .34, width);
      block(0, y + .92, y + .99, 0, .44, width, dark, METAL);
      glass(0, y + .99, y + storey - .3, .04, width, bays, 0, rng() < .34 ? .92 : rng() < .5 ? .3 : .05, .99);
    }
    const posts = Math.max(3, Math.round(width / 5.6));
    for (let i = 0; i <= posts; i++) block((i / posts - .5) * (width - .56), FIRST_FLOOR - .3, height, 0, .5, .56);
    // Tube lamps hang in broken runs under the first ledge.
    const colour = rng() < .6 ? 0xffa040 : 0x54b4ff;
    for (let x = -width / 2 + 1.6; x < width / 2 - 2; x += 3.1) if (rng() < .74) f.strip(x + 1, FIRST_FLOOR + .52, .43, 2.2, .07, .07, colour, 3.6);
  } else if (f.style === 1) {
    const units = Math.max(3, Math.round(width / 5)), w = width / units, solid = rng() < .55;
    block(0, FIRST_FLOOR - .2, height, -.12, .02, width);
    for (let i = 0; i < floors; i++) {
      const y = FIRST_FLOOR + i * storey;
      block(0, y - .18, y, 0, 1.2, width);
      if (solid) block(0, y, y + .98, 1.08, 1.2, width - .1);
      else for (const h of [.18, .38, .58, .78, 1]) block(0, y + h - .02, y + h + (h === 1 ? .05 : .015), 1.13, 1.17, width - .1, 0x8d9299, METAL);
      for (let k = 0; k <= units; k++) block((k / units - .5) * (width - .14), y, y + storey - .18, 0, 1.1, .14);
      for (let k = 0; k < units; k++) {
        const x = (k + .5) * w - width / 2, flip = rng() < .5 ? -1 : 1;
        glass(x + flip * w * .1, y + .06, y + 2.3, .05, w * .6, 3, 1, .46, .06);
        if (rng() < .7) cooler(x - flip * w * .33, y + .04, .3);
        // Washing left out on the line.
        if (rng() < .3) for (let n = 0; n < 3; n++) block(x + (n - 1) * .62, y + 1.05, y + 1.75 + rng() * .2, .84, .86, .44, [0xb9b4aa, 0x5d6f8a, 0x8e4a44, 0x4c5a50][Math.floor(rng() * 4)], METAL);
      }
    }
  } else if (f.style === 2) {
    const stair = width > 18 ? 2.9 : 0, end = rng() < .5 ? -1 : 1;
    const run = width - stair, middle = -end * stair / 2, bays = Math.max(4, Math.round(run / 2.7)), w = run / bays;
    for (let i = 0; i < floors; i++) {
      const y = FIRST_FLOOR + i * storey;
      block(middle, y - .55, y + .95, 0, .26, run);
      block(middle, y + .95, y + 1.02, 0, .37, run, 0x8a867d, CONCRETE);
      glass(middle, y + 1.02, y + storey - .55, .04, run, bays, 2, .36, 1.02);
      for (let k = 0; k < bays; k++) if (rng() < .2) cooler(middle + (k + .5) * w - run / 2, y + .1, .28);
      if (stair) {
        const x = end * (width - stair) / 2;
        glass(x, y + .02, y + storey - .18, .04, stair, 1, 3, 1, .02);
        block(x, y - .18, y + .02, 0, .34, stair, 0x77746d, CONCRETE);
        block(x, y + .02, y + .95, .24, .30, stair, 0x3b4047, METAL);
      }
    }
    for (let k = 0; k <= bays; k++) block(middle + (k / bays - .5) * run, FIRST_FLOOR - .3, height, 0, .33, k % bays ? .92 : .6);
  } else {
    const bays = Math.max(8, Math.round(width / 1.5));
    for (let i = 0; i < floors; i++) {
      const y = FIRST_FLOOR + i * storey;
      block(0, y - .22, y + .24, 0, .12, width);
      glass(0, y + .24, y + storey - .22, .03, width, bays, 0, rng() < .3 ? .85 : rng() < .5 ? .22 : .04, .24);
    }
    for (let k = 0; k <= bays; k++) block((k / bays - .5) * (width - .08), FIRST_FLOOR - .2, height, 0, k % 4 ? .2 : .42, k % 4 ? .06 : .12, 0x39404a, METAL);
  }
  block(0, height - .5, height + .15, 0, .55, width);
}

// ---------------------------------------------------------------------------
// materials
// ---------------------------------------------------------------------------

/** Red: cast concrete, with joints, tie holes and stains. Green: ceramic tile. One sheet covers 4.8 m. */
function makeMasonry(size = 1024): THREE.CanvasTexture {
  const rng = seeded(88);
  const layer = () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = '#a4a4a4';
    g.fillRect(0, 0, size, size);
    return g;
  };
  const cast = layer(), tile = layer();
  const blotch = (g: CanvasRenderingContext2D, n: number, light: number) => {
    for (let i = 0; i < n; i++) {
      const x = rng() * size, y = rng() * size, r = 30 + rng() * 150, v = rng() < light ? 255 : 0;
      for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
        if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue;
        const s = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        s.addColorStop(0, `rgba(${v},${v},${v},.10)`);
        s.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = s;
        g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  };
  blotch(cast, 120, .4);
  for (let i = 0; i < 130; i++) {
    // Rain draws soot down from every ledge.
    const x = rng() * size, y = rng() * size * .6, h = 120 + rng() * 420, s = cast.createLinearGradient(0, y, 0, y + h);
    s.addColorStop(0, 'rgba(0,0,0,.26)');
    s.addColorStop(1, 'rgba(0,0,0,0)');
    cast.fillStyle = s;
    cast.fillRect(x, y, 2 + rng() * 11, h);
  }
  cast.fillStyle = 'rgba(0,0,0,.45)';
  for (let i = 0; i < 4; i++) { cast.fillRect(0, i * size / 4, size, 3); if (i % 2) cast.fillRect(i * size / 4, 0, 3, size); }
  for (let x = 0; x < 4; x++) for (let y = 0; y < 8; y++) { cast.beginPath(); cast.arc((x + .5) * size / 4, (y + .5) * size / 8, 4, 0, 7); cast.fill(); }
  const rows = 80, cols = 48;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const v = 128 + rng() * 92 | 0;
    tile.fillStyle = `rgb(${v},${v},${v})`;
    tile.fillRect(x * size / cols, y * size / rows, size / cols + 1, size / rows + 1);
  }
  tile.fillStyle = 'rgb(46,46,46)';
  for (let y = 0; y < rows; y++) tile.fillRect(0, y * size / rows, size, 2);
  for (let x = 0; x < cols; x++) tile.fillRect(x * size / cols, 0, 2, size);
  blotch(tile, 60, .3);
  const a = cast.getImageData(0, 0, size, size), b = tile.getImageData(0, 0, size, size).data;
  for (let i = 0; i < b.length; i += 4) {
    const grain = (rng() - .5) * 26;
    a.data[i] += grain;
    a.data[i + 1] = b[i];
    a.data[i + 2] = 0;
  }
  cast.putImageData(a, 0, 0);
  const t = new THREE.CanvasTexture(cast.canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Light thrown up onto the walls by shopfronts and signs, warm in one place and neon in the next. */
const STREET_GLOW = `
  vec3 streetGlow(vec3 at, vec3 n) {
    float a = .5 + .5 * sin(at.z * .11 + at.x * .07), b = .5 + .5 * sin(at.z * .067 + 2.1 + at.x * .13);
    vec3 tone = mix(vec3(1., .60, .32), mix(vec3(.95, .20, .50), vec3(.22, .50, 1.), smoothstep(.3, .7, b)), smoothstep(.45, .95, a) * .72);
    float up = .30 + .95 * max(-n.y, 0.) + .16 * (1. - abs(n.y));
    return tone * up * (exp(-max(at.y - 3., 0.) / 6.5) * .95 + .055);
  }`;

export function wallMaterial(): THREE.MeshStandardMaterial {
  const masonry = makeMasonry();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, metalness: 0, envMapIntensity: .55 });
  material.defines = { USE_UV: '' };
  material.onBeforeCompile = shader => {
    shader.uniforms.uMasonry = { value: masonry };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt; varying vec3 vOut; varying vec2 vFinish;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vAt = (modelMatrix * vec4(position, 1.)).xyz; vOut = mat3(modelMatrix) * normal; vFinish = uv;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uMasonry; varying vec3 vAt; varying vec3 vOut; varying vec2 vFinish;
        float wallGrain = .64;
        ${STREET_GLOW}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 lie = abs(vOut);
        vec2 wallUv = lie.y > .6 ? vAt.xz : lie.x > lie.z ? vAt.zy : vAt.xy;
        if (vFinish.x > .5) {
          vec2 grain = texture2D(uMasonry, wallUv / 4.8).rg;
          float broad = texture2D(uMasonry, wallUv / 23.).r;
          wallGrain = (vFinish.x > 1.5 ? grain.g : grain.r) * (.55 + .7 * broad);
          diffuseColor.rgb *= wallGrain * 1.55;
        }
        // Ledges are darkest where they meet the wall.
        diffuseColor.rgb *= mix(.34, 1., smoothstep(0., .9, vFinish.y));`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = vFinish.x < .5 ? .42 : vFinish.x > 1.5 ? .30 + .35 * wallGrain : .92 - .2 * wallGrain;`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.directDiffuse *= .34;
        reflectedLight.indirectDiffuse += diffuseColor.rgb * streetGlow(vAt, normalize(vOut));`);
  };
  material.customProgramCacheKey = () => 'city-wall';
  return material;
}

export function windowMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: 0x06070a, roughness: .09, metalness: 0, emissive: 0xffffff, envMapIntensity: 1.1 });
  material.defines = { USE_UV: '' };
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aPane; attribute vec3 aRoom; varying vec4 vPane; varying vec3 vRoom; varying vec2 vAt; varying vec3 vWorld; varying vec3 vOut;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPane = aPane; vRoom = aRoom; vAt = uv; vWorld = (modelMatrix * vec4(position, 1.)).xyz; vOut = mat3(modelMatrix) * normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vPane; varying vec3 vRoom; varying vec2 vAt; varying vec3 vWorld; varying vec3 vOut;
        float paneHash(vec2 p) { return fract(sin(dot(p, vec2(41.7, 289.3))) * 43758.5453); }
        float stripe(float v, float width, float soft) { return 1. - smoothstep(width, width + soft, abs(v)); }
        /** What a ray entering the window at 'at' meets in a room W wide. */
        vec3 room(vec2 at, vec3 ray, float W, vec3 light, float id, float look, float soft) {
          float H = 2.8, D = look == 1. ? 3.2 : look == 3. ? 1.7 : 4. + 5. * fract(id * 7.31);
          vec3 slope = vec3(abs(ray.x) < 1e-3 ? 1e-3 : ray.x, abs(ray.y) < 1e-3 ? 1e-3 : ray.y, max(ray.z, 1e-3));
          float tx = ((slope.x > 0. ? W : 0.) - at.x) / slope.x, ty = ((slope.y > 0. ? H : 0.) - at.y) / slope.y, tz = D / slope.z;
          float t = min(tz, min(tx, ty));
          vec3 p = vec3(at, 0.) + ray * t, c;
          if (t == ty && ray.y > 0.) {
            float lamp = look == 1.
              ? 1. - smoothstep(.26, .34 + soft, length(p.xz - vec2(W * .5, D * .45)))
              : stripe(fract(p.x / 1.9) - .5, .085, .03 + soft) * stripe(fract(p.z / 1.7 + .2) - .5, .36, .03 + soft);
            c = light * (.20 + (look == 1. ? 3.2 : 2.7) * lamp);
          } else if (t == ty) c = light * .09;
          else if (t == tz) {
            // Shelves, cabinets and door frames against the far wall.
            float slot = floor(p.x * 1.15), tall = .7 + 1.5 * paneHash(vec2(slot, id));
            float goods = paneHash(vec2(slot * 3. + floor(p.x * 5.), floor(p.y * 3.2) + id));
            c = light * mix(.40, .09 + .20 * goods, step(p.y, tall) * step(.3, paneHash(vec2(slot, id + 4.))));
          } else c = light * .27 * (.7 + .3 * step(.5, fract(p.z * .7)));
          if (look == 3.) {
            // Flights of stairs behind the landing rail.
            float rise = fract(id * 5.) < .5 ? p.x : W - p.x;
            c *= 1. - .75 * stripe(p.y - .25 - rise * .82, .16, .02 + soft);
          }
          return c * (.62 + .38 * p.y / H) * exp(-p.z * .075);
        }`)
      .replace('#include <emissivemap_fragment>', `
        vec3 wallOut = normalize(vOut), along = normalize(cross(vec3(0., 1., 0.), wallOut)), gaze = normalize(vWorld - cameraPosition);
        vec3 ray = vec3(dot(gaze, along), gaze.y, -dot(gaze, wallOut));
        float away = distance(vWorld, cameraPosition), look = floor(vRoom.x + .5);
        float bay = vPane.x / vPane.z, column = min(floor(vAt.x / bay), vPane.z - 1.), inBay = vAt.x - column * bay;
        float span = look == 0. ? 3. : look == 2. ? 1. : vPane.z;
        float rooms = max(1., floor(vPane.z / span)), W = vPane.x / rooms, r = min(floor(vAt.x / W), rooms - 1.);
        float id = paneHash(vec2(r + 1., vPane.w * 91.)), mood = fract(id * 13.7);
        float px = fwidth(vAt.x), py = fwidth(vAt.y);
        vec3 light = look == 3. ? vec3(.74, 1., .90)
          : look == 1. ? (mood < .72 ? vec3(1., .70, .40) : mood < .9 ? vec3(1., .90, .74) : vec3(.55, .70, 1.05))
          : (mood < .62 ? vec3(.80, .95, 1.06) : mood < .9 ? vec3(1., .86, .66) : vec3(.62, .95, .95));
        float lit = step(fract(id * 3.9 + .13), vRoom.y) * (.55 + .45 * fract(id * 29.));
        float detail = 1. - smoothstep(70., 170., away);
        vec3 seen = vec3(.0016, .0021, .0034);
        if (lit > 0.) {
          vec3 flatRoom = light * .36;
          vec3 inside = detail > 0. ? room(vec2(vAt.x - r * W, vRoom.z + vAt.y), ray, W, light, id, look, min(away * .0035, .25)) : flatRoom;
          float covered = 0.;
          vec3 cloth = light * .2;
          float q = paneHash(vec2(column + 7., vPane.w * 57.));
          if (look == 1.) {
            float shut = .12 + .38 * fract(id * 17.);
            covered = 1. - smoothstep(shut, shut + .01, abs(abs(vAt.x / vPane.x - .5) - .5));
            if (mood > .8) covered = 1.;
            cloth = light * vec3(.92, .84, .78) * (.24 + .07 * sin(vAt.x * 34.) * detail);
          } else if (look != 3. && q < .34) {
            covered = step(vPane.y * (1. - 2.6 * q), vAt.y);
            cloth = light * (.24 + .08 * step(.5, fract(vAt.y * 15.)) * detail);
          }
          seen = mix(mix(flatRoom, inside, detail), cloth, covered) * lit;
        }
        // Steel frames: one per bay, a transom, and the opening's own edge.
        float edge = min(inBay, bay - inBay), rim = min(vAt.y, vPane.y - vAt.y);
        float bar = look == 0. ? stripe(vAt.y - vPane.y * .74, .018, py) : 0.;
        float frame = max(max(1. - smoothstep(.032, .032 + px, edge), 1. - smoothstep(.05, .05 + py, rim)), bar);
        // Two panes of the same size hide much of the room at a shallow angle.
        seen *= 1. - frame;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.030, .032, .038), frame);
        totalEmissiveRadiance = seen * .92;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness;');
  };
  material.customProgramCacheKey = () => 'city-window';
  return material;
}
