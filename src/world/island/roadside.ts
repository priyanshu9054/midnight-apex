import * as THREE from 'three';
import type { Spectator } from '../Crowd';
import { mergeAll } from '../roadkit';
import { lerp } from '../../util/math';
import { outdoors } from './air';
import { dice } from './flora';
import { HALF, bends, curvature, frames, islandHeight, length } from './terrain';
import { RAIL_AT, flare, flareAt, rails, roadEdge, type Post } from './stage';

const step = length / frames.length;
/** A point beside the road. A positive offset is to the left of the way you drive. */
function beside(along: number, offset: number) {
  const f = frames[(Math.round(along / step) % frames.length + frames.length) % frames.length];
  const x = f.pos.x - f.right.x * offset, z = f.pos.z - f.right.z * offset;
  return { x, z, y: islandHeight(x, z), yaw: Math.atan2(f.tangent.x, f.tangent.z), road: f.pos.y };
}
const railed = (along: number, side: number, slack = 0) => rails.some(r => r.side === side && along > r.from - slack && along < r.to + slack);
/** The start line set has its own furniture. */
const atStart = (along: number) => along < 230 || along > length - 20;

/** Flat faces gathered by finish, each in one draw. */
class Faces {
  readonly position: number[] = []; readonly uv: number[] = []; readonly color: number[] = []; readonly index: number[] = [];

  quad(p: THREE.Vector3[], u: number, v: number, tint: THREE.Color): void {
    const base = this.position.length / 3;
    p.forEach((q, i) => {
      this.position.push(q.x, q.y, q.z);
      this.uv.push(i === 1 || i === 2 ? u : 0, i > 1 ? v : 0);
      this.color.push(tint.r, tint.g, tint.b);
    });
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  mesh(material: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setIndex(this.index);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.enable(1);
    return mesh;
  }
}

function paint(width: number, height: number, draw: (c: CanvasRenderingContext2D, rng: () => number) => void, repeat = true): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext('2d')!, dice(width * 7 + height));
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const planks = () => paint(256, 256, (c, rng) => {
  for (let i = 0; i < 8; i++) {
    const l = 178 + rng() * 60;
    c.fillStyle = `rgb(${l},${l * .97},${l * .93})`;
    c.fillRect(0, i * 32, 256, 32);
    for (let k = 0; k < 26; k++) { c.fillStyle = `rgba(30,20,12,${.05 + rng() * .1})`; c.fillRect(rng() * 256, i * 32 + rng() * 30, 30 + rng() * 120, 1); }
    c.fillStyle = 'rgba(0,0,0,.55)'; c.fillRect(0, i * 32, 256, 3);
  }
});
const tiles = () => paint(256, 256, (c, rng) => {
  for (let r = 0; r < 8; r++) for (let i = 0; i < 8; i++) {
    const l = 150 + rng() * 75, x = i * 32, g = c.createLinearGradient(x, 0, x + 32, 0);
    g.addColorStop(0, `rgb(${l * .45},${l * .46},${l * .5})`); g.addColorStop(.45, `rgb(${l},${l},${l * 1.04})`); g.addColorStop(1, `rgb(${l * .55},${l * .56},${l * .6})`);
    c.fillStyle = g; c.fillRect(x, r * 32, 32, 32);
    c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(x, r * 32, 32, 4);
  }
});
const windows = () => paint(256, 192, (c, rng) => {
  c.fillStyle = '#2b2522'; c.fillRect(0, 0, 256, 192);
  for (let i = 0; i < 2; i++) {
    const x = 9 + i * 121, g = c.createLinearGradient(0, 10, 0, 182);
    g.addColorStop(0, '#ffdca0'); g.addColorStop(1, '#d9964f');
    c.fillStyle = g; c.fillRect(x, 10, 117, 172);
    c.fillStyle = 'rgba(255,248,230,.55)'; c.fillRect(x, 10, 26 + rng() * 26, 172);
    c.fillStyle = '#3a302a';
    for (let k = 1; k < 3; k++) c.fillRect(x + k * 39 - 1, 10, 3, 172);
    c.fillRect(x, 94, 117, 4);
  }
}, false);

const SIGNS: [string, string, string, string][] = [
  ['青葉商店', 'AOBA STORE', '#c8201c', '#fff4e2'], ['らーめん', 'RAMEN', '#f0e6cf', '#b3150f'], ['酒', 'SAKE', '#17335f', '#ffffff'],
  ['自動車整備', 'GARAGE', '#f2b417', '#151515'], ['喫茶 峠', 'CAFE TOUGE', '#2c5a3a', '#f7efdc'], ['釣具', 'FISHING', '#1c6fa8', '#ffffff'],
];
const signSheet = () => paint(1024, 1152, c => SIGNS.forEach(([jp, en, ground, ink], i) => {
  c.fillStyle = ground; c.fillRect(0, i * 192, 1024, 192);
  c.strokeStyle = ink; c.lineWidth = 7; c.strokeRect(12, i * 192 + 12, 1000, 168);
  c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = '900 116px "Hiragino Sans","Noto Sans JP",sans-serif'; c.fillText(jp, 400, i * 192 + 100, 700);
  c.font = 'italic 800 44px Rajdhani,Arial,sans-serif'; c.fillText(en, 880, i * 192 + 100, 220);
}), false);

interface House { x: number; z: number; yaw: number; w: number; d: number; shop: number; style: number }

function settle(): House[] {
  const rng = dice(5150), out: House[] = [];
  const free = (x: number, z: number, r: number) => out.every(h => Math.hypot(h.x - x, h.z - z) > r);
  // The main street: houses shoulder to shoulder, shops nearest the middle.
  const from = frames.findIndex(f => Math.hypot(f.pos.x - 446, f.pos.z - 1088) < 6) * step - 40;
  for (const side of [1, -1]) for (let along = from + (side > 0 ? 0 : 8); along < from + 390; along += 15.5 + rng() * 5) {
    const w = 9.5 + rng() * 3.2, d = 7.4 + rng() * 1.6, p = beside(along, side * (HALF + 5.4 + d / 2 + rng() * 2.6));
    if (roadEdge(p.x, p.z) < d / 2 + 1.5 || !free(p.x, p.z, 13)) continue;
    const middle = Math.abs(along - from - 190) < 105;
    out.push({ x: p.x, z: p.z, yaw: p.yaw - side * Math.PI / 2, w, d, shop: middle && rng() < .72 ? out.length % SIGNS.length : -1, style: rng() });
  }
  // A second row behind it, and farms out on the plain.
  for (let i = 0; i < 26; i++) {
    const p = beside(from + rng() * 390, (rng() < .5 ? 1 : -1) * (HALF + 30 + rng() * 34));
    if (roadEdge(p.x, p.z) > 14 && free(p.x, p.z, 16)) out.push({ x: p.x, z: p.z, yaw: rng() * 6.283, w: 9 + rng() * 3, d: 7.5 + rng(), shop: -1, style: rng() });
  }
  for (const [along, offset] of [[150, 46], [262, -38], [330, 30], [395, -56], [5160, 34], [5260, -42], [5390, 48], [5520, -36], [5610, 58], [4210, 22], [3020, -24], [3380, 26]]) {
    const p = beside(along, offset);
    out.push({ x: p.x, z: p.z, yaw: p.yaw - Math.sign(offset) * Math.PI / 2 + (rng() - .5) * .3, w: 11 + rng() * 3, d: 8 + rng(), shop: -1, style: rng() });
  }
  return out;
}

/** Everything people have put beside the road. */
export class Roadside {
  readonly group = new THREE.Group();
  readonly posts: Post[] = [];
  readonly people: Spectator[] = [];
  private readonly houses = settle();
  private readonly glass: THREE.MeshStandardMaterial;
  private readonly lamps: THREE.MeshStandardMaterial;
  private readonly boards: THREE.MeshStandardMaterial;

  constructor() {
    this.group.name = 'roadside';
    const map = windows();
    this.glass = outdoors(new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, color: 0x5a5a5a, roughness: .22 }), 'plain');
    this.lamps = outdoors(new THREE.MeshStandardMaterial({ color: 0xffc27a, emissive: 0xffa04a, roughness: .5 }), 'plain');
    const signs = signSheet();
    this.boards = outdoors(new THREE.MeshStandardMaterial({ map: signs, emissiveMap: signs, emissive: 0xffffff, roughness: .55 }), 'plain');
    this.village();
    this.power();
    this.guard();
    this.flags();
    this.arrows();
    this.crowds();
  }

  /** Keep trees off roofs, yards and wires. */
  readonly keepClear = (x: number, z: number): boolean => this.houses.some(h => (h.x - x) ** 2 + (h.z - z) ** 2 < 150);

  /** Lamps and windows come up as the light goes. */
  light(dark: number): void {
    this.glass.emissiveIntensity = .05 + 1.5 * dark;
    this.lamps.emissiveIntensity = 7 * dark;
    this.boards.emissiveIntensity = .05 + 1.1 * dark;
  }

  private village(): void {
    const timber = new Faces(), render = new Faces(), roof = new Faces(), glass = new Faces(), board = new Faces(), rng = dice(81);
    const wood = [new THREE.Color(.150, .080, .042), new THREE.Color(.235, .130, .066), new THREE.Color(.075, .050, .038), new THREE.Color(.30, .195, .115)];
    const plaster = [new THREE.Color(.72, .62, .46), new THREE.Color(.80, .74, .62), new THREE.Color(.56, .43, .28)];
    const slate = [new THREE.Color(.105, .115, .135), new THREE.Color(.085, .095, .110), new THREE.Color(.260, .085, .045), new THREE.Color(.060, .130, .150)];
    const white = new THREE.Color(1, 1, 1);
    for (const h of this.houses) {
      const sin = Math.sin(h.yaw), cos = Math.cos(h.yaw);
      let base = Infinity;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) base = Math.min(base, islandHeight(h.x + cos * sx * h.w / 2 + sin * sz * h.d / 2, h.z - sin * sx * h.w / 2 + cos * sz * h.d / 2));
      const top = islandHeight(h.x, h.z), floor = Math.max(top, base + .1) + .25;
      // Local axes: x along the front, z out of the front door.
      const at = (x: number, y: number, z: number) => new THREE.Vector3(h.x + cos * x + sin * z, floor + y, h.z - sin * x + cos * z);
      const block = (f: Faces, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, tint: THREE.Color, scale = 2.4) => {
        f.quad([at(x0, y0, z1), at(x1, y0, z1), at(x1, y1, z1), at(x0, y1, z1)], (x1 - x0) / scale, (y1 - y0) / scale, tint);
        f.quad([at(x1, y0, z0), at(x0, y0, z0), at(x0, y1, z0), at(x1, y1, z0)], (x1 - x0) / scale, (y1 - y0) / scale, tint);
        f.quad([at(x1, y0, z1), at(x1, y0, z0), at(x1, y1, z0), at(x1, y1, z1)], (z1 - z0) / scale, (y1 - y0) / scale, tint);
        f.quad([at(x0, y0, z0), at(x0, y0, z1), at(x0, y1, z1), at(x0, y1, z0)], (z1 - z0) / scale, (y1 - y0) / scale, tint);
        f.quad([at(x0, y1, z1), at(x1, y1, z1), at(x1, y1, z0), at(x0, y1, z0)], (x1 - x0) / scale, (z1 - z0) / scale, tint);
      };
      const slab = (x0: number, x1: number, zEave: number, yEave: number, zRidge: number, yRidge: number, inset: number, tint: THREE.Color) => {
        const p = [at(x0, yEave, zEave), at(x1, yEave, zEave), at(x1 - inset, yRidge, zRidge), at(x0 + inset, yRidge, zRidge)];
        const run = Math.hypot(zEave - zRidge, yRidge - yEave) / 2.4;
        roof.quad(zEave > zRidge ? p : [p[1], p[0], p[3], p[2]], (x1 - x0) / 2.4, run, tint);
      };
      const body = wood[Math.floor(h.style * 4)], wall = plaster[Math.floor(rng() * 3)], tile = slate[Math.floor(rng() * 4)], trim = wood[2];
      const X = h.w / 2, Z = h.d / 2, low = 2.9, tall = h.style > .18 ? 5.5 : 3.1;
      block(timber, -X - .2, X + .2, -2.6, 0, -Z - .2, Z + .2, new THREE.Color(.19, .18, .17), 6);
      const plain = h.shop < 0;
      block(plain ? render : timber, -X, X, 0, low, -Z, Z, plain ? wall : body);
      // Rendered houses stand in a timber skirt with dark corner posts.
      if (plain) {
        block(timber, -X - .03, X + .03, 0, .62, -Z - .03, Z + .03, body);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(timber, sx * X - .09, sx * X + .09, 0, low, sz * Z - .09, sz * Z + .09, trim);
        block(timber, -X - .02, X + .02, low - .22, low, -Z - .02, Z + .02, trim);
      }
      if (tall > 4) {
        const pale = h.style > .55 || (plain && h.style > .3);
        block(pale ? render : timber, -X + .5, X - .5, low, tall, -Z + .5, Z - .7, pale ? wall : body);
        // A skirt roof between the floors.
        slab(-X - .7, X + .7, Z + 1.0, low - .12, Z - .7, low + .62, .3, tile);
        slab(-X - .7, X + .7, -Z - .9, low - .12, -Z + .5, low + .55, .3, tile);
      }
      const e = tall > 4 ? { x: X + .25, z: Z + .15 } : { x: X + .8, z: Z + .8 }, ridge = tall + 1.15 + h.d * .16, hip = h.style > .5 ? h.w * .26 : .0;
      slab(-e.x, e.x, e.z, tall - .12, 0, ridge, hip, tile);
      slab(-e.x, e.x, -e.z, tall - .12, 0, ridge, hip, tile);
      for (const s of [-1, 1]) {
        const a = at(s * e.x, tall - .12, s * e.z), b = at(s * e.x, tall - .12, -s * e.z), c = at(s * (e.x - hip), ridge, 0);
        (hip ? roof : timber).quad([a, b, c, c.clone()], h.d / 2.4, 1.2, hip ? tile : body);
      }
      block(roof, -e.x + hip, e.x - hip, ridge - .08, ridge + .14, -.16, .16, trim);
      // Eaves seen from below.
      timber.quad([at(-e.x, tall - .14, -e.z), at(e.x, tall - .14, -e.z), at(e.x, tall - .14, e.z), at(-e.x, tall - .14, e.z)], h.w / 2.4, h.d / 2.4, trim);
      const pane = (x: number, y: number, z: number, w: number, high: number, side: number) => {
        const p = side === 0 ? [at(x - w / 2, y, z), at(x + w / 2, y, z), at(x + w / 2, y + high, z), at(x - w / 2, y + high, z)]
          : [at(x, y, z + side * w / 2), at(x, y, z - side * w / 2), at(x, y + high, z - side * w / 2), at(x, y + high, z + side * w / 2)];
        const level = rng() < .72 ? .55 + rng() * .5 : .10;
        glass.quad(p, 1, 1, new THREE.Color(level, level, level));
      };
      if (h.shop >= 0) {
        pane(-X * .42, .25, Z + .03, X * .9, 2.0, 0); pane(X * .5, .25, Z + .03, X * .8, 2.0, 0);
        const y0 = low + .72, y1 = y0 + 1.02, w = Math.min(X - .7, 3.6), v0 = 1 - (h.shop + 1) / SIGNS.length;
        const start = board.uv.length;
        board.quad([at(-w, y0, Z + .12), at(w, y0, Z + .12), at(w, y1, Z + .12), at(-w, y1, Z + .12)], 1, 1 / SIGNS.length, white);
        for (let i = start + 1; i < board.uv.length; i += 2) board.uv[i] += v0;
      } else {
        pane(-X * .48, .75, Z + .07, 2.5, 1.45, 0); pane(X * .45, .1, Z + .07, 1.9, 2.1, 0);
      }
      if (tall > 4) for (const x of [-X * .52, X * .06, X * .60]) if (!(h.shop >= 0 && Math.abs(x) < X)) pane(x, low + .85, Z - .67, 1.9, 1.25, 0);
      for (const s of [-1, 1]) { pane(s * (X + .07), .8, .2, 2.2, 1.35, s); if (tall > 4) pane(s * (X - .47), low + .85, -.4, 2.0, 1.2, s); }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const c = at(sx * (X - 1), 0, sz * (Z - 1));
        this.posts.push({ x: c.x, z: c.z, r: 1.35 });
      }
      for (let k = -1; k <= 1; k++) for (const sz of [-1, 1]) { const c = at(k * (X - 2), 0, sz * (Z - 1)); this.posts.push({ x: c.x, z: c.z, r: 1.35 }); }
    }
    const grain = planks(), shingle = tiles();
    this.group.add(
      timber.mesh(outdoors(new THREE.MeshStandardMaterial({ map: grain, vertexColors: true, roughness: .88 }), 'plain')),
      render.mesh(outdoors(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .93 }), 'plain')),
      roof.mesh(outdoors(new THREE.MeshStandardMaterial({ map: shingle, vertexColors: true, roughness: .62, side: THREE.DoubleSide }), 'plain')),
      glass.mesh(this.glass), board.mesh(this.boards));
    this.glass.vertexColors = true;
    // Lit windows differ from house to house.
    const first = this.glass.onBeforeCompile;
    this.glass.onBeforeCompile = (shader, renderer) => {
      first(shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;');
    };
    this.glass.customProgramCacheKey = () => 'island-glass';
  }

  /** Poles and sagging wires along one side, with a lamp on every second pole in the village. */
  private power(): void {
    const solid: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [], wire: number[] = [];
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number, sides = 6) => {
      const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r * .8, r, d.length(), sides);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
      solid.push(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2));
    };
    let before: THREE.Vector3[] | undefined, n = 0;
    for (let along = 240; along < length - 40; along += 37) {
      // The line changes sides rather than run through a bend's inside, and leaves out the earth road.
      const offset = HALF + 3.1, p = beside(along, offset);
      if (along > 4040 && along < 4900 || Math.abs(p.y - p.road) > 4.5 || this.houses.some(h => Math.hypot(h.x - p.x, h.z - p.z) < 6)) { before = undefined; continue; }
      const foot = new THREE.Vector3(p.x, p.y - .5, p.z), head = foot.clone().setY(p.y + 8.9), across = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
      rod(foot, head, .16, 8);
      const ends: THREE.Vector3[] = [];
      for (const [down, half] of [[.35, 1.05], [1.15, .8]]) {
        const c = head.clone(); c.y -= down;
        rod(c.clone().addScaledVector(across, -half), c.clone().addScaledVector(across, half), .055, 4);
        for (const s of [-1, 1]) {
          const e = c.clone().addScaledVector(across, s * half * .92);
          solid.push(new THREE.CylinderGeometry(.05, .07, .22, 6).translate(e.x, e.y + .15, e.z));
          ends.push(e.setY(e.y + .27));
        }
      }
      if (n % 3 === 1) solid.push(new THREE.CylinderGeometry(.27, .27, .85, 9).translate(p.x + across.x * .42, head.y - 2.1, p.z + across.z * .42));
      if (n % 2 === 0 && this.houses.some(h => Math.hypot(h.x - p.x, h.z - p.z) < 26)) {
        const c = foot.clone().setY(p.y + 5.4), e = c.clone().addScaledVector(across, -1.7); e.y += .35;
        rod(c, e, .045, 5);
        glow.push(new THREE.BoxGeometry(.62, .10, .26).rotateY(p.yaw).translate(e.x, e.y - .06, e.z));
      }
      this.posts.push({ x: p.x, z: p.z, r: .2 });
      if (before) ends.forEach((b, i) => {
        const a = before![i], S = 7;
        for (let k = 0; k < S; k++) {
          const q = (t: number) => { const v = a.clone().lerp(b, t); v.y -= 4 * t * (1 - t) * .75; return v; };
          const u = q(k / S), w = q((k + 1) / S), T = .017;
          for (const [dx, dy] of [[0, T], [T, 0]]) wire.push(u.x - dx, u.y - dy, u.z, w.x - dx, w.y - dy, w.z, w.x + dx, w.y + dy, w.z, u.x - dx, u.y - dy, u.z, w.x + dx, w.y + dy, w.z, u.x + dx, u.y + dy, u.z);
        }
      });
      before = ends;
      n++;
    }
    const poles = new THREE.Mesh(mergeAll(solid)!, outdoors(new THREE.MeshStandardMaterial({ color: new THREE.Color(.235, .215, .19), roughness: .85 }), 'plain'));
    poles.castShadow = poles.receiveShadow = true;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
    g.computeVertexNormals();
    this.group.add(poles, new THREE.Mesh(g, outdoors(new THREE.MeshBasicMaterial({ color: 0x0b0b0d, side: THREE.DoubleSide }), 'wire', shader => {
      // Unlit materials do not carry the view position that the haze needs.
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vViewPosition;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvViewPosition = -mvPosition.xyz;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vViewPosition;');
    })), new THREE.Mesh(mergeAll(glow) ?? new THREE.BufferGeometry(), this.lamps));
  }

  /** Steel rail exactly where cars are stopped, and marker posts where there is none. */
  private guard(): void {
    const beam: [number, number][] = [[0, .40], [.05, .46], [.05, .54], [0, .60], [0, .64], [.05, .70], [.05, .78], [0, .84]];
    const position: number[] = [], posts: THREE.BufferGeometry[] = [], studs: THREE.BufferGeometry[] = [], markers: THREE.BufferGeometry[] = [];
    for (const rail of rails) for (let i = Math.round(rail.from / step); i <= Math.round(rail.to / step); i++) {
      const a = frames[i % frames.length], b = frames[(i + 1) % frames.length], yaw = Math.atan2(a.tangent.x, a.tangent.z);
      const at = (f: typeof a, out: number, y: number) => {
        const away = flare(rail, (f === a ? i : i + 1) * step), w = rail.side * (RAIL_AT + .08 - out + away), x = f.pos.x - f.right.x * w, z = f.pos.z - f.right.z * w;
        // Where it leaves the road it follows the ground.
        return [x, lerp(f.pos.y, islandHeight(x, z), Math.min(1, away)) - .03 + y, z];
      };
      if (i < Math.round(rail.to / step)) for (let k = 1; k < beam.length; k++) {
        const p = at(a, ...beam[k - 1]), q = at(b, ...beam[k - 1]), r = at(b, ...beam[k]), s = at(a, ...beam[k]);
        position.push(...(rail.side > 0 ? [...p, ...r, ...q, ...p, ...s, ...r] : [...p, ...q, ...r, ...p, ...r, ...s]));
      }
      const [x, y, z] = at(a, -.08, 0);
      posts.push(new THREE.BoxGeometry(.11, 1.3, .13).rotateY(yaw).translate(x, y + .2, z));
      if (i % 3 === 0) { const [sx, sy, sz] = at(a, .06, .9); studs.push(new THREE.BoxGeometry(.05, .08, .1).rotateY(yaw).translate(sx, sy, sz)); }
    }
    for (let along = 236; along < length - 30; along += 24) for (const side of [1, -1]) {
      if (railed(along, side, 8)) continue;
      const p = beside(along, side * (HALF + .95));
      markers.push(new THREE.BoxGeometry(.11, .95, .05).rotateY(p.yaw).translate(p.x, p.road + .42, p.z));
      studs.push(new THREE.BoxGeometry(.075, .13, .062).rotateY(p.yaw).translate(p.x, p.road + .76, p.z));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.computeVertexNormals();
    const steel = new THREE.Mesh(g, outdoors(new THREE.MeshStandardMaterial({ color: new THREE.Color(.52, .54, .56), roughness: .42, metalness: .55, side: THREE.DoubleSide }), 'plain'));
    const legs = new THREE.Mesh(mergeAll(posts)!, outdoors(new THREE.MeshStandardMaterial({ color: new THREE.Color(.30, .31, .32), roughness: .6, metalness: .4 }), 'plain'));
    const white = new THREE.Mesh(mergeAll(markers)!, outdoors(new THREE.MeshStandardMaterial({ color: new THREE.Color(.72, .72, .70), roughness: .6 }), 'plain'));
    const amber = new THREE.Mesh(mergeAll(studs)!, outdoors(new THREE.MeshStandardMaterial({ color: new THREE.Color(.9, .28, .03), emissive: new THREE.Color(.9, .28, .03), emissiveIntensity: .35, roughness: .4 }), 'plain'));
    for (const mesh of [steel, legs, white]) { mesh.castShadow = mesh.receiveShadow = true; mesh.layers.enable(1); }
    this.group.add(steel, legs, white, amber);
  }

  /** Tall event flags in pairs along the course. */
  private flags(): void {
    const map = paint(256, 1024, c => {
      for (const [x, ground, ink] of [[0, '#ee5a16', '#fff7ea'], [128, '#f1efe8', '#14181d']] as const) {
        c.fillStyle = ground; c.fillRect(x, 0, 128, 1024);
        for (let r = 0; r < 5; r++) for (let i = 0; i < 4; i++) { c.fillStyle = (r + i) % 2 ? '#101216' : '#f7f4ec'; c.fillRect(x + i * 32, r * 32, 32, 32); }
        c.save();
        c.translate(x + 64, 610); c.rotate(-Math.PI / 2);
        c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = 'italic 900 118px Rajdhani,"Arial Black",sans-serif'; c.fillText('APEX', 60, 6, 560);
        c.font = '700 34px "Hiragino Sans",sans-serif'; c.fillText('青葉島ラリー', -270, 4, 240);
        c.restore();
        c.fillStyle = 'rgba(0,0,0,.22)'; c.fillRect(x, 0, 7, 1024);
      }
    }, false);
    const cloth: number[] = [], uv: number[] = [], normal: number[] = [], poles: THREE.BufferGeometry[] = [];
    let n = 0;
    for (let along = 330; along < length - 90; along += length / 24) {
      n++;
      for (const side of [1, -1]) {
        const p = beside(along, side * (RAIL_AT + 1.05 + flareAt(along, side))), y = Math.max(p.y, p.road - 1), W = .92, H = 4.3, foot = 1.15, tone = n % 2 ? 0 : .5;
        poles.push(new THREE.CylinderGeometry(.03, .045, foot + H + (p.road - y) + .3, 6).translate(p.x, (y + p.road + foot + H) / 2, p.z));
        this.posts.push({ x: p.x, z: p.z, r: .12 });
        const ax = Math.cos(p.yaw) * side, az = -Math.sin(p.yaw) * side, S = 8;
        for (let k = 0; k < S; k++) {
          const v0 = k / S, v1 = (k + 1) / S;
          for (const [u, v] of [[0, v0], [1, v0], [1, v1], [0, v0], [1, v1], [0, v1]]) {
            cloth.push(p.x + ax * u * W, p.road + foot + v * H, p.z + az * u * W);
            uv.push(tone + (side > 0 ? 1 - u : u) * .5, v);
            normal.push(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(cloth, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const flag = new THREE.Mesh(g, outdoors(new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide }), 'flag', shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float loose = abs(fract(uv.x * 2. + .0001) - .5) * uv.y;
        transformed += normal * sin(uTime * 4.2 + position.y * 1.7 + position.x) * .10 * loose;`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * uSunColour * pow(max(dot(normalize(-vViewPosition), uSunView), 0.), 3.) * .25;');
    }));
    const stick = new THREE.Mesh(mergeAll(poles)!, outdoors(new THREE.MeshStandardMaterial({ color: 0x23252a, roughness: .5 }), 'plain'));
    flag.castShadow = stick.castShadow = true;
    flag.layers.enable(1);
    this.group.add(flag, stick);
  }

  /** Yellow arrow boards on the outside of the tighter bends. */
  private arrows(): void {
    const map = paint(128, 128, c => {
      c.fillStyle = '#f4bd12'; c.fillRect(0, 0, 128, 128);
      c.strokeStyle = '#17150f'; c.lineWidth = 6; c.strokeRect(5, 5, 118, 118);
      c.lineWidth = 27; c.lineJoin = 'miter'; c.beginPath(); c.moveTo(84, 22); c.lineTo(44, 64); c.lineTo(84, 106); c.stroke();
    }, false);
    const faces = new Faces(), legs: THREE.BufferGeometry[] = [], white = new THREE.Color(1, 1, 1);
    for (const b of bends) {
      if (b.radius > 128) continue;
      for (let along = b.from - 4; along < b.to + 6; along += 13) {
        if (atStart(along)) continue;
        const p = beside(along, -b.side * (RAIL_AT + 1.0 + flareAt(along, -b.side))), yaw = p.yaw + Math.PI + b.side * .38, sin = Math.sin(yaw), cos = Math.cos(yaw);
        const y = p.road + 1.05, S = .56;
        const at = (x: number, h: number) => new THREE.Vector3(p.x + cos * x, y + h, p.z - sin * x);
        // Drawn pointing left; turned over for right-hand bends.
        const q = [at(-S, 0), at(S, 0), at(S, 2 * S), at(-S, 2 * S)];
        faces.quad(q, 1, 1, white);
        if (b.side < 0) for (let i = faces.uv.length - 8; i < faces.uv.length; i += 2) faces.uv[i] = 1 - faces.uv[i];
        legs.push(new THREE.BoxGeometry(.07, 2.4 + Math.max(0, p.road - p.y), .07).translate(p.x - sin * .06, (p.y + y + 1.1) / 2 - .1, p.z - cos * .06));
        this.posts.push({ x: p.x, z: p.z, r: .12 });
      }
    }
    const back = outdoors(new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: .10, roughness: .5 }), 'plain');
    this.group.add(faces.mesh(back), new THREE.Mesh(mergeAll(legs)!, outdoors(new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: .6 }), 'plain')));
  }

  /** People at the start, on the outside of the good corners and in the village. */
  private crowds(): void {
    const rng = dice(616);
    for (const side of [-1, 1]) for (let row = 0; row < 4; row++) for (let z = -18; z < 33; z += .62 + row * .1 + rng() * .3) {
      if (row > 1 && rng() < .3) continue;
      const x = side * (9.05 + row * .68 + rng() * .28);
      this.people.push({ x, y: islandHeight(x, z), z, yaw: -side * Math.PI / 2 + (rng() - .5) * .7, mood: .92 - row * .18 });
    }
    const group = (along: number, offset: number, n: number) => {
      for (let i = 0; i < n; i++) {
        const p = beside(along + (rng() - .5) * n * .9, offset + Math.sign(offset) * rng() * 2.6);
        if (Math.abs(p.y - p.road) > 5 || this.houses.some(h => Math.hypot(h.x - p.x, h.z - p.z) < 6.6)) continue;
        this.people.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw - Math.sign(offset) * Math.PI / 2 + (rng() - .5) * .8, mood: .4 + rng() * .5 });
      }
    };
    bends.forEach((b, i) => { if (b.radius < 100 && i % 2 === 0) group((b.from + b.to) / 2, -b.side * (HALF + 5.4), 16 + Math.floor(rng() * 14)); });
    const middle = frames.findIndex(f => Math.hypot(f.pos.x - 556, f.pos.z - 952) < 6) * step;
    for (let k = -4; k < 5; k++) for (const side of [-1, 1]) group(middle + k * 21 + rng() * 8, side * (HALF + 3.2), 2 + Math.floor(rng() * 5));
    void curvature;
  }
}
