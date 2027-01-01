import * as THREE from 'three';
import { lerp, smoothstep } from '../../util/math';
import { outdoors } from './air';
import { Faces, WHITE, beside, lattice, paint, pressed, step, tone } from './build';
import { deepen } from '../surfaces';
import { dice } from './dice';
import { yard } from './ground';
import { HALF, frames, islandHeight } from './terrain';
import { roadEdge, type Post } from './stage';

/**
 * The village and the farms round it. Houses follow the old post towns of the
 * mountains: dark boards, lattice over the windows, deep tiled eaves on rafters,
 * balconies, gutters, and a shop front where there is trade.
 */
export interface House { x: number; z: number; yaw: number; w: number; d: number; shop: number; style: number; street?: { along: number; offset: number; side: number } }

/** The pavement beside the road at some distance from its middle. It starts level with the kerb and ends on the ground. */
const PAVED = [.30, .95, 2, 3.1, 4.2, 5.3].map(o => HALF + o);
const paved = (ground: number, road: number, offset: number): number => offset < PAVED[2] + .01 ? road - .012 - .03 * (offset - HALF + .4) : Math.max(ground + .07, road - .30 - (offset - PAVED[3]) * .27);

const SIGNS: [string, string, string, string][] = [
  ['青葉商店', 'AOBA STORE', '#c8201c', '#fff4e2'], ['らーめん', 'RAMEN', '#f0e6cf', '#b3150f'], ['酒', 'SAKE', '#17335f', '#ffffff'],
  ['自動車整備', 'GARAGE', '#f2b417', '#151515'], ['喫茶 峠', 'CAFE TOUGE', '#2c5a3a', '#f7efdc'], ['釣具', 'FISHING', '#1c6fa8', '#ffffff'],
];
const FONT = '"Hiragino Sans","Noto Sans JP",sans-serif', BRUSH = '"Hiragino Mincho ProN","Noto Serif JP",serif';
const from = frames.findIndex(f => Math.hypot(f.pos.x - 446, f.pos.z - 1088) < 6) * step - 40;
/** Where the main street starts and ends, in metres along the road. */
export const STREET = [from - 6, from + 398] as const;

function settle(): House[] {
  const rng = dice(5150), out: House[] = [];
  const free = (x: number, z: number, r: number) => out.every(h => Math.hypot(h.x - x, h.z - z) > r);
  // The main street: houses shoulder to shoulder, shops nearest the middle.
  for (const side of [1, -1]) for (let along = from + (side > 0 ? 0 : 8); along < from + 390; along += 15.5 + rng() * 5) {
    const w = 9.5 + rng() * 3.2, d = 7.4 + rng() * 1.6, offset = HALF + 5.4 + d / 2 + rng() * 2.6, p = beside(along, side * offset);
    if (roadEdge(p.x, p.z) < d / 2 + 1.5 || !free(p.x, p.z, 13)) continue;
    const middle = Math.abs(along - from - 190) < 105;
    out.push({ x: p.x, z: p.z, yaw: p.yaw - side * Math.PI / 2, w, d, shop: middle && rng() < .72 ? out.length % SIGNS.length : -1, style: rng(), street: { along, offset, side } });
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
export const houses = settle();

// ---------------------------------------------------------------- surfaces

/** Overlapping boards, eight to the sheet, each with its own weathering. */
function boards() {
  const rng = dice(31), grain = lattice(rng, 5, 120), long = lattice(rng, 3, 40), wear = Array.from({ length: 8 }, () => rng()), joint = Array.from({ length: 8 }, () => rng());
  return pressed(256, 256, 5, (u, v) => {
    const row = Math.floor(v * 8), f = v * 8 - row, gap = smoothstep(0, .07, f), end = smoothstep(.002, .008, Math.abs(u - joint[row])), g = grain(u + joint[row], v) * .6 + long(u, v) * .4;
    const t = (.62 + wear[row] * .30) * (.74 + .40 * g) * lerp(.30, 1, gap) * lerp(.55, 1, end);
    return { high: f * -.55 + gap * .7 + g * .10 + end * .12, tone: [t, t * .985, t * (.95 + wear[row] * .04)] };
  });
}

/** Clay tiles with a roll along one side, each row lying over the one below. */
function tiles() {
  const rng = dice(32), fire = Array.from({ length: 64 }, () => rng()), stain = lattice(rng, 6, 5);
  return pressed(256, 256, 7, (u, v) => {
    const col = Math.floor(u * 8), row = Math.floor(v * 8), a = u * 8 - col, b = v * 8 - row;
    const roll = Math.exp(-(((a - .84) / .13) ** 2)) + Math.exp(-(((a + .16) / .13) ** 2)), trough = -.22 * Math.sin(Math.min(1, a / .72) * Math.PI), lip = smoothstep(0, .09, b);
    const t = (.60 + .26 * fire[row * 8 + col]) * (.82 + .30 * stain(u, v)) * lerp(.34, 1, lip) * (1 + roll * .16 + trough * .9);
    return { high: roll * .75 + trough + lip * .5 - b * .55, tone: [t, t * 1.005, t * 1.03] };
  });
}

/** Lime plaster: nearly even, with faint cloudiness and hairlines. */
function plasterwork() {
  const rng = dice(33), cloud = lattice(rng, 4, 4), fine = lattice(rng, 60, 60), line = lattice(rng, 7, 7), drip = lattice(rng, 30, 3);
  return pressed(256, 256, 1.6, (u, v) => {
    const crack = 1 - .16 * smoothstep(.018, .002, Math.abs(line(u, v) - .5)), t = (.80 + .12 * cloud(u, v) + .05 * fine(u, v) - .10 * smoothstep(.66, .9, drip(u, v))) * crack;
    return { high: fine(u, v) * .5 + cloud(u, v) * .3, tone: [t, t * .985, t * .955] };
  });
}

/** The pavement: lids of a roadside drain along the kerb, then poured slabs. Five metres across and four along. */
function paving() {
  const rng = dice(34), cloud = lattice(rng, 5, 6), fine = lattice(rng, 90, 72), oil = lattice(rng, 11, 9), tint = Array.from({ length: 16 }, () => rng());
  return pressed(256, 256, 5, (u, v) => {
    const drain = u < .115, cells = drain ? 8 : 2, row = Math.floor(v * cells), f = v * cells - row, seam = smoothstep(0, drain ? .035 : .010, Math.min(f, 1 - f)) * smoothstep(0, .008, Math.abs(u - .115));
    const mid = drain || smoothstep(.002, .006, Math.abs(u - .56)), slot = drain && Math.abs(u - .057) < .022 && Math.abs(f - .5) < .06 ? .25 : 1;
    const t = (drain ? .86 : .70 + tint[row + (u > .56 ? 4 : 0)] * .12) * (.80 + .26 * cloud(u, v) + .12 * (fine(u, v) - .5)) * lerp(.42, 1, seam) * lerp(.55, 1, Number(mid)) * slot * (1 - .22 * smoothstep(.72, .9, oil(u, v)));
    return { high: seam * .6 + Number(mid) * .3 + fine(u, v) * .05 + (slot < 1 ? -.5 : 0), tone: [t, t * .985, t * .95] };
  });
}

/** What shows behind the glass, four kinds side by side: curtains, paper screens, a lit shop and a room with a lamp. */
const ROOMS = 4;
const interiors = () => paint(1024, 256, (c, rng) => {
  const room = (i: number, top: string, low: string) => { const g = c.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, top); g.addColorStop(1, low); c.fillStyle = g; c.fillRect(i * 256, 0, 256, 256); };
  room(0, '#8a6a44', '#d9a868');
  for (const [x, w] of [[0, 92], [164, 92]]) for (let k = 0; k < w; k += 7) { const l = 196 + 46 * Math.sin(k * .9) + rng() * 10; c.fillStyle = `rgb(${l},${l * .90},${l * .74})`; c.fillRect(x + k, 0, 8, 256); }
  room(1, '#ffe2b0', '#f0c080');
  c.fillStyle = 'rgba(88,56,30,.85)';
  for (let k = 0; k <= 6; k++) c.fillRect(256 + k * 42.6 - 1.5, 0, 3, 256);
  for (let k = 1; k < 6; k++) c.fillRect(256, k * 42.6, 256, 3);
  room(2, '#fff2d2', '#a8743c');
  for (let r = 0; r < 3; r++) { c.fillStyle = '#5a3c22'; c.fillRect(512, 96 + r * 56, 256, 6); for (let x = 2; x < 250;) { const w = 9 + rng() * 15, h = 20 + rng() * 24; c.fillStyle = `hsl(${Math.floor(rng() * 360)},${14 + rng() * 30}%,${30 + rng() * 34}%)`; c.fillRect(512 + x, 96 + r * 56 - h, w, h); x += w + 2 + rng() * 4; } }
  c.fillStyle = '#fffbe8'; c.fillRect(530, 12, 90, 8); c.fillRect(660, 12, 90, 8);
  room(3, '#a87a4a', '#6a4526');
  const glow = c.createRadialGradient(900, 62, 4, 900, 62, 150); glow.addColorStop(0, '#fff6da'); glow.addColorStop(.15, '#ffdf9c'); glow.addColorStop(1, 'rgba(255,190,110,0)');
  c.fillStyle = glow; c.fillRect(768, 0, 256, 256);
  c.fillStyle = '#4a2f1a'; c.fillRect(780, 150, 78, 106); c.fillRect(930, 176, 82, 80);
}, false);

const signSheet = () => paint(1024, 1152, c => SIGNS.forEach(([jp, en, ground, ink], i) => {
  c.fillStyle = ground; c.fillRect(0, i * 192, 1024, 192);
  c.strokeStyle = ink; c.lineWidth = 7; c.strokeRect(12, i * 192 + 12, 1000, 168);
  c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `900 116px ${FONT}`; c.fillText(jp, 400, i * 192 + 100, 700);
  c.font = 'italic 800 44px Rajdhani,Arial,sans-serif'; c.fillText(en, 880, i * 192 + 100, 220);
}), false);

/** Upright signs, drinks machines, a paper lantern and a plain lamp, all of which light up at night. */
const LIT = { upright: (i: number) => [i * 150 / 1024, 1 - 600 / 1024, 146 / 1024, 600 / 1024] as const, machine: (i: number) => [i * 212 / 1024, 0, 208 / 1024, 420 / 1024] as const, lantern: [904 / 1024, 1 - 280 / 1024, 116 / 1024, 200 / 1024] as const, lamp: [912 / 1024, 1 - 60 / 1024, 100 / 1024, 50 / 1024] as const };
const litSheet = () => paint(1024, 1024, (c, rng) => {
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const words = ['青葉商店', 'らーめん', '地酒', '車検整備', '珈琲峠', '釣具氷']; // shops in the order of the long signs
  words.forEach((word, i) => {
    const x = i * 150, dark = i % 2 === 0, ground = dark ? '#1c1511' : '#f4ead2', ink = dark ? '#f6ead0' : ['', '#a8160f', '', '#1b1b1b', '', '#124a78'][i];
    c.fillStyle = ground; c.fillRect(x, 0, 146, 600);
    c.strokeStyle = dark ? '#6a4a2a' : ink; c.lineWidth = 6; c.strokeRect(x + 7, 7, 132, 586);
    c.fillStyle = ink; c.font = `800 ${Math.min(118, 520 / word.length)}px ${BRUSH}`;
    [...word].forEach((w, k) => c.fillText(w, x + 73, 40 + (520 / word.length) * (k + .5)));
  });
  ([['#c41a1c', '#ffffff', 'DRINK'], ['#1450a8', '#ffffff', 'COLD'], ['#eef0ee', '#136a48', 'お茶'], ['#15171b', '#f0b41e', 'COFFEE']] as const).forEach(([body, ink, word], i) => {
    const x = i * 212, y = 604;
    c.fillStyle = body; c.fillRect(x, y, 208, 420);
    c.fillStyle = '#f7fbff'; c.fillRect(x + 12, y + 46, 184, 196);
    for (let r = 0; r < 3; r++) for (let k = 0; k < 9; k++) {
      const h = `hsl(${[2, 210, 120, 42, 24, 190, 330][Math.floor(rng() * 7)]},${52 + rng() * 36}%,${34 + rng() * 26}%)`;
      c.fillStyle = h; c.fillRect(x + 19 + k * 19.4, y + 58 + r * 62, 13, 38); c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(x + 21 + k * 19.4, y + 58 + r * 62, 3, 38);
      c.fillStyle = k % 3 ? '#1b62c0' : '#d0301c'; c.fillRect(x + 19 + k * 19.4, y + 101 + r * 62, 13, 7);
    }
    c.fillStyle = ink; c.font = `900 34px Rajdhani,${FONT}`; c.fillText(word, x + 104, y + 25);
    c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(x + 148, y + 256, 44, 74); c.fillStyle = '#0c0d10'; c.fillRect(x + 20, y + 346, 168, 46);
    c.fillStyle = ink; c.globalAlpha = .9; c.beginPath(); c.arc(x + 74, y + 294, 34, 0, 6.3); c.fill(); c.globalAlpha = 1;
  });
  // Lantern: ribs across red paper.
  const g = c.createLinearGradient(904, 0, 1020, 0); g.addColorStop(0, '#8e1009'); g.addColorStop(.5, '#ff5a36'); g.addColorStop(1, '#8e1009');
  c.fillStyle = g; c.fillRect(904, 80, 116, 200); c.fillStyle = 'rgba(60,0,0,.35)'; for (let y = 84; y < 280; y += 12) c.fillRect(904, y, 116, 2);
  c.fillStyle = '#180604'; c.font = `900 74px ${BRUSH}`; c.fillText('酒', 962, 180);
  c.fillStyle = '#ffdca0'; c.fillRect(904, 0, 120, 72);
}, false);

/** Curtains over shop doors, one under the other: a dyed cloth in four strips with a word across it. */
const clothSheet = () => paint(512, 768, c => [['#8e1b16', '商店'], ['#a8160f', 'らーめん'], ['#1d3458', '酒'], ['#2a2a2c', '整備'], ['#284c38', '珈琲'], ['#1f5a80', '釣具']].forEach(([dye, word], i) => {
  const y = i * 128;
  c.fillStyle = dye; c.fillRect(0, y, 512, 128);
  c.fillStyle = '#f2e9d6'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `800 84px ${BRUSH}`;
  [...word].forEach((w, k) => c.fillText(w, 512 / word.length * (k + .5), y + 66));
  for (let k = 0; k < 4; k++) { const g = c.createLinearGradient(k * 128, 0, k * 128 + 128, 0); g.addColorStop(0, 'rgba(0,0,0,.30)'); g.addColorStop(.3, 'rgba(255,255,255,.07)'); g.addColorStop(1, 'rgba(0,0,0,.18)'); c.fillStyle = g; c.fillRect(k * 128, y, 128, 128); }
  c.fillStyle = 'rgba(8,6,5,.9)'; for (let k = 1; k < 4; k++) c.fillRect(k * 128 - 2, y + 20, 4, 108);
}), false);

// ---------------------------------------------------------------- building

const WOOD = [tone(.285, .160, .090), tone(.420, .245, .130), tone(.150, .108, .084), tone(.345, .262, .190)];
const PLASTER = [tone(.84, .75, .58), tone(.88, .84, .74), tone(.62, .50, .34)];
const CLAY = [tone(.155, .168, .192), tone(.125, .138, .158), tone(.330, .118, .066), tone(.095, .165, .180)];
const TRIM = tone(.062, .045, .036), STONE = tone(.30, .29, .27), COPPER = tone(.150, .078, .050), STEEL = tone(.42, .43, .43), PALE = tone(.66, .65, .60), DARK = tone(.030, .030, .032);

/** A flat side of a house: metres along it to the right as you face it, up, and out from it. */
type Side = (a: number, y: number, out: number) => THREE.Vector3;

export class Village {
  readonly group = new THREE.Group();
  readonly posts: Post[] = [];
  /** Spots for garden shrubs: place and size. */
  readonly gardens: { x: number; y: number; z: number; size: number }[] = [];
  /** Light that shop fronts throw on the pavement: where, how high, how strong, and its colour. */
  private readonly spills: { x: number; y: number; z: number; power: number; tint: readonly [number, number, number] }[] = [];
  private readonly night = { value: 0 };
  private readonly timber = new Faces(); private readonly plaster = new Faces(); private readonly roof = new Faces(); private readonly painted = new Faces();
  private readonly glass = new Faces(); private readonly sign = new Faces(); private readonly lit = new Faces(); private readonly cloth = new Faces();
  private readonly rng = dice(81);
  private readonly lights: { material: THREE.MeshStandardMaterial; day: number; night: number }[] = [];

  constructor() {
    this.group.name = 'village';
    for (const h of houses) this.house(h);
    this.pavement();
    const wood = boards(), clay = tiles(), lime = plasterwork();
    const matte = (o: THREE.MeshStandardMaterialParameters) => outdoors(new THREE.MeshStandardMaterial({ vertexColors: true, ...o }), 'plain');
    const glowing = (map: THREE.Texture, o: THREE.MeshStandardMaterialParameters, day: number, night: number) => {
      const material = outdoors(new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, vertexColors: true, ...o }), 'plain');
      // Each pane has its own brightness: a lit room, a dim one, nobody at home.
      const first = material.onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        first(shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;');
      };
      material.customProgramCacheKey = () => 'island-glass';
      this.lights.push({ material, day, night });
      return material;
    };
    this.group.add(
      this.timber.mesh(matte({ ...wood, roughness: .86 })), this.plaster.mesh(matte({ ...lime, roughness: .94 })),
      this.roof.mesh(matte({ ...clay, roughness: .46 })), this.painted.mesh(matte({ roughness: .55, side: THREE.DoubleSide })),
      this.glass.mesh(glowing(interiors(), { color: 0x4c4c4c, roughness: .10 }, .05, 1.5), false), this.sign.mesh(glowing(signSheet(), { roughness: .5 }, .05, 1.1)),
      this.lit.mesh(glowing(litSheet(), { roughness: .4 }, .10, 1.7)), this.cloth.mesh(matte({ map: clothSheet(), roughness: .95, side: THREE.DoubleSide })));
  }

  /** Windows, signs and machines come up as the light goes. */
  light(dark: number): void { for (const { material, day, night } of this.lights) material.emissiveIntensity = day + night * dark; this.night.value = dark; }

  /** A bar standing out from a wall. The side against the wall is left out. */
  private bar(f: Faces, at: Side, a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, tint: THREE.Color, scale = 2.4): void {
    const u = (a1 - a0) / scale, v = (y1 - y0) / scale, w = (d1 - d0) / scale;
    f.quad([at(a0, y0, d1), at(a1, y0, d1), at(a1, y1, d1), at(a0, y1, d1)], u, v, tint);
    f.quad([at(a0, y0, d0), at(a0, y0, d1), at(a0, y1, d1), at(a0, y1, d0)], w, v, tint);
    f.quad([at(a1, y0, d1), at(a1, y0, d0), at(a1, y1, d0), at(a1, y1, d1)], w, v, tint);
    f.quad([at(a0, y1, d1), at(a1, y1, d1), at(a1, y1, d0), at(a0, y1, d0)], u, w, tint);
    f.quad([at(a0, y0, d0), at(a1, y0, d0), at(a1, y0, d1), at(a0, y0, d1)], u, w, tint);
  }

  /** A wall, darker at the foot where rain splashes and under the eaves. */
  private wall(f: Faces, at: Side, half: number, y0: number, y1: number, tint: THREE.Color): void {
    const a = y0 + (y1 - y0) * .22, b = y0 + (y1 - y0) * .72;
    for (const [low, high, dim0, dim1] of [[y0, a, .62, .95], [a, b, .95, 1], [b, y1, 1, .58]])
      f.quad([at(-half, low, 0), at(half, low, 0), at(half, high, 0), at(-half, high, 0)], half / 1.2, (high - low) / 2.4, tint, dim0, dim1);
  }

  private window(at: Side, a: number, y: number, w: number, h: number, o: { frame: THREE.Color; room: number; level: number; lattice?: boolean; shutter?: boolean; balcony?: boolean }): void {
    const x0 = a - w / 2, x1 = a + w / 2, n = Math.max(2, Math.round(w / .85)), T = .055, r = this.painted, level = tone(o.level, o.level, o.level);
    for (let i = 0; i < n; i++) {
      // Each sash slides behind the next, so they stand a little apart.
      const s0 = lerp(x0, x1, i / n), s1 = lerp(x0, x1, (i + 1) / n), out = i % 2 ? .03 : .012;
      this.glass.picture([at(s0, y, out), at(s1, y, out), at(s1, y + h, out), at(s0, y + h, out)], [(o.room + i / n * .96 + .02) / ROOMS, 0, .96 / n / ROOMS, 1], level);
      if (i) this.bar(r, at, s0 - .024, s0 + .024, y, y + h, 0, .062, o.frame);
    }
    if (h > 1.7) this.bar(r, at, x0, x1, y + .78, y + .84, 0, .055, o.frame);
    this.bar(r, at, x0 - T, x0, y - T, y + h + T, 0, .085, o.frame); this.bar(r, at, x1, x1 + T, y - T, y + h + T, 0, .085, o.frame);
    this.bar(r, at, x0, x1, y + h, y + h + T, 0, .085, o.frame); this.bar(r, at, x0 - .09, x1 + .09, y - T, y, 0, .13, o.frame);
    if (o.lattice) {
      for (let k = x0 + .05; k < x1; k += .115) this.bar(r, at, k, k + .034, y - .04, y + h + .04, .10, .14, TRIM);
      for (const q of [y - .04, y + h * .52, y + h]) this.bar(r, at, x0 - .04, x1 + .04, q, q + .05, .085, .15, TRIM);
    }
    if (o.shutter) this.bar(this.timber, at, x1 + T, x1 + T + .72, y - .05, y + h + .06, 0, .15, WOOD[0]);
    if (o.balcony) {
      const b0 = x0 - .35, b1 = x1 + .35;
      this.bar(this.timber, at, b0, b1, y - .34, y - .24, 0, .62, WOOD[2]);
      for (const q of [y - .14, y + .30, y + .58]) this.bar(r, at, b0, b1, q, q + .05, .55, .60, TRIM);
      for (let k = b0; k <= b1 + .01; k += (b1 - b0) / Math.round((b1 - b0) / .17)) this.bar(r, at, k - .016, k + .016, y - .24, y + .58, .56, .59, TRIM);
      for (const k of [b0, b1]) this.bar(r, at, k - .05, k + .05, y - .30, y + .74, .52, .62, TRIM);
    }
  }

  /** One slope of a roof that sags a little between eave and ridge, with its thickness, rafters and gutter. */
  private slope(at: Side, half: number, eave: { y: number; out: number }, ridge: { y: number; out: number }, inset: number, clay: THREE.Color, o: { rafters?: boolean; gutter?: boolean }): void {
    const R = 4, run = Math.hypot(eave.out - ridge.out, ridge.y - eave.y), sag = run * .035;
    const row = (t: number, down = 0) => { const y = lerp(eave.y, ridge.y, t) - Math.sin(t * Math.PI) * sag - down, out = lerp(eave.out, ridge.out, t), x = half - inset * t; return [at(-x, y, out), at(x, y, out)]; };
    for (let i = 0; i < R; i++) {
      const [a, b] = row(i / R), [d, c] = row((i + 1) / R), start = this.roof.uv.length;
      this.roof.quad([a, b, c, d], half / 1.2, run / R / 2.4, clay, i ? 1 : .86, 1);
      // Tiles run on from one strip to the next, and narrow strips keep them upright.
      for (let k = start + 1; k < this.roof.uv.length; k += 2) this.roof.uv[k] += i * run / R / 2.4;
      for (const [k, t] of [[0, i], [1, i], [2, i + 1], [3, i + 1]]) this.roof.uv[start + k * 2] += (k === 0 || k === 3 ? 1 : -1) * inset * (t / R) / 2.4;
      const [e, f] = row(i / R, .13), [h, g] = row((i + 1) / R, .13);
      this.timber.quad([f, e, h, g], half / 1.2, run / R / 2.4, TRIM);
      if (!inset) { this.painted.quad([e, a, d, h], 1, 1, TRIM); this.painted.quad([b, f, g, c], 1, 1, TRIM); }
    }
    const [a, b] = row(0), [e, f] = row(0, .13);
    this.painted.quad([e, f, b, a], 1, 1, clay, .5, .9);
    // Round ends of the tile rolls along the eave.
    for (let k = -half + .25; k < half; k += .6) this.bar(this.painted, at, k - .06, k + .06, eave.y - .075, eave.y + .035, eave.out - .02, eave.out + .025, clay);
    if (o.rafters) for (let k = -half + .3; k < half - .1; k += .48) {
      const reach = Math.min(1.25, (eave.out - ridge.out) * .8) / (eave.out - ridge.out), y = (t: number) => lerp(eave.y, ridge.y, t) - Math.sin(t * Math.PI) * sag - .13, out = (t: number) => lerp(eave.out, ridge.out, t);
      const p = [at(k, y(.02) - .07, out(.02)), at(k + .07, y(.02) - .07, out(.02)), at(k + .07, y(reach) - .07, out(reach)), at(k, y(reach) - .07, out(reach))], up = v(0, .07, 0);
      this.painted.quad([p[1], p[0], p[3], p[2]], 1, 1, WOOD[0]); this.painted.quad([p[0], p[1], p[1].clone().add(up), p[0].clone().add(up)], 1, 1, WOOD[1]);
      this.painted.quad([p[0], p[0].clone().add(up), p[3].clone().add(up), p[3]], 1, 1, WOOD[0]); this.painted.quad([p[1].clone().add(up), p[1], p[2], p[2].clone().add(up)], 1, 1, WOOD[0]);
    }
    if (o.gutter) this.painted.tube([at(-half + inset * .02, eave.y - .09, eave.out + .06), at(half - inset * .02, eave.y - .09, eave.out + .06)], .065, COPPER, 6);
  }

  private house(h: House): void {
    const { timber, plaster, painted, rng } = this, sin = Math.sin(h.yaw), cos = Math.cos(h.yaw);
    let base = Infinity;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) base = Math.min(base, islandHeight(h.x + cos * sx * h.w / 2 + sin * sz * h.d / 2, h.z - sin * sx * h.w / 2 + cos * sz * h.d / 2));
    const top = islandHeight(h.x, h.z), road = h.street ? beside(h.street.along, 0).road : 0;
    /** The ground or pavement at a spot. */
    const surface = (x: number, z: number) => { const y = islandHeight(x, z), o = h.street ? h.street.offset - ((x - h.x) * sin + (z - h.z) * cos) : Infinity; return o < PAVED[5] + .2 ? paved(y, road, o) : y; };
    const doorstep = surface(h.x + sin * (h.d / 2 + .5), h.z + cos * (h.d / 2 + .5));
    const floor = h.street ? Math.max(doorstep + .30, top - .30) : Math.max(top, base + .1) + .25;
    /** How far below the floor the ground is at some point, as a height. */
    const foot = (p: THREE.Vector3) => surface(p.x, p.z) - floor;
    // Local axes: x along the front, z out of the front door.
    const at = (x: number, y: number, z: number) => v(h.x + cos * x + sin * z, floor + y, h.z - sin * x + cos * z);
    const X = h.w / 2, Z = h.d / 2, low = 2.9, tall = h.style > .18 ? 5.5 : 3.1, shop = h.shop >= 0, plain = !shop;
    const body = WOOD[Math.floor(h.style * 4)], lime = PLASTER[Math.floor(rng() * 3)], clay = CLAY[Math.floor(rng() * 4)], frame = plain && rng() < .45 ? STEEL : TRIM;
    /** The four sides of a box of some half width, front and back. */
    const sides = (x: number, front: number, back: number): [Side, Side, Side, Side] => [
      (a, y, o) => at(a, y, front + o), (a, y, o) => at(x + o, y, -a + (front - back) / 2), (a, y, o) => at(-a, y, -back - o), (a, y, o) => at(-x - o, y, a + (front - back) / 2)];
    const lower = sides(X, Z, Z), upper = sides(X - .5, Z - .7, Z - .5), deep = (Z - .7 + Z - .5) / 2, halves = [X, Z, X, Z], halves2 = [X - .5, deep, X - .5, deep];

    // Stone footing, walls, posts.
    sides(X + .12, Z + .12, Z + .12).forEach((s, i) => { this.wall(plaster, s, [X + .12, Z + .12][i % 2], -2.6, .02, STONE); });
    plaster.quad([at(-X - .12, .02, Z + .12), at(X + .12, .02, Z + .12), at(X + .12, .02, -Z - .12), at(-X - .12, .02, -Z - .12)], h.w / 2.4, h.d / 2.4, STONE);
    lower.forEach((s, i) => {
      this.wall(plain ? plaster : timber, s, halves[i], 0, low, plain ? lime : body);
      if (plain) this.bar(timber, s, -halves[i], halves[i], 0, .72, 0, .035, body);
      // Battens over boards, or posts and beams in plaster.
      const gap = plain ? 1.85 : .62, n = Math.max(2, Math.round(halves[i] * 2 / gap));
      if (i !== 2) for (let k = 1; k < n; k++) { const a = lerp(-halves[i], halves[i], k / n); this.bar(painted, s, a - (plain ? .055 : .022), a + (plain ? .055 : .022), plain ? .72 : .05, low, 0, .04, plain ? TRIM : body.clone().multiplyScalar(.72)); }
      for (const a of [-halves[i], halves[i]]) this.bar(painted, s, a - .08, a + .08, 0, low, -.06, .07, TRIM);
      this.bar(painted, s, -halves[i], halves[i], low - .22, low - .04, 0, .07, TRIM);
    });
    const two = tall > 4, pale = h.style > .55 || (plain && h.style > .3);
    if (two) {
      upper.forEach((s, i) => {
        this.wall(pale ? plaster : timber, s, halves2[i], low, tall, pale ? lime : body);
        const n = Math.max(2, Math.round(halves2[i] * 2 / (pale ? 1.9 : .62)));
        if (i !== 2) for (let k = 1; k < n; k++) { const a = lerp(-halves2[i], halves2[i], k / n); this.bar(painted, s, a - (pale ? .05 : .022), a + (pale ? .05 : .022), low, tall, 0, .035, pale ? TRIM : body.clone().multiplyScalar(.72)); }
        for (const a of [-halves2[i], halves2[i]]) this.bar(painted, s, a - .07, a + .07, low, tall, -.05, .06, TRIM);
        this.bar(painted, s, -halves2[i], halves2[i], tall - .2, tall - .04, 0, .06, TRIM);
      });
      // A skirt roof between the floors.
      this.slope((a, y, o) => at(a, y, o), X + .7, { y: low - .08, out: Z + 1.05 }, { y: low + .66, out: Z - .7 }, 0, clay, { rafters: true, gutter: true });
      this.slope((a, y, o) => at(-a, y, -o), X + .7, { y: low - .08, out: Z + .9 }, { y: low + .58, out: Z - .5 }, 0, clay, {});
    }

    // The main roof.
    const e = two ? { x: X + .35, z: Z + .30 } : { x: X + .8, z: Z + .85 }, ridge = tall + 1.15 + h.d * .16, hip = h.style > .5 ? h.w * .26 : 0, eave = tall - .10;
    this.slope((a, y, o) => at(a, y, o), e.x, { y: eave, out: e.z }, { y: ridge, out: 0 }, hip, clay, { rafters: true, gutter: true });
    this.slope((a, y, o) => at(-a, y, -o), e.x, { y: eave, out: e.z }, { y: ridge, out: 0 }, hip, clay, { gutter: true });
    for (const s of [-1, 1]) {
      if (hip) {
        this.slope((a, y, o) => at(s * o, y, -s * a), e.z, { y: eave, out: e.x }, { y: ridge, out: e.x - hip }, e.z, clay, {});
        for (const z of [-1, 1]) painted.tube(Array.from({ length: 5 }, (_, i) => { const t = i / 4; return at(s * (e.x - hip * t), lerp(eave, ridge, t) - Math.sin(t * Math.PI) * Math.hypot(e.z, ridge - eave) * .035 + .05, z * e.z * (1 - t)); }), .095, clay, 6);
      } else {
        // The gable, its boards and the end of the ridge beam.
        const wallX = (two ? X - .5 : X) * s, rise = ridge - .16, foot = tall - .05, zEnd = two ? Z - .6 : Z, half = (q: number) => zEnd * (1 - q);
        for (let i = 0; i < 3; i++) { const a = i / 3, b = (i + 1) / 3, y0 = lerp(foot, rise, a), y1 = lerp(foot, rise, b), q = [at(wallX, y0, half(a) * s), at(wallX, y0, -half(a) * s), at(wallX, y1, -half(b) * s), at(wallX, y1, half(b) * s)]; (pale ? plaster : timber).quad(q, half(a) / 1.2, (y1 - y0) / 2.4, pale ? lime : body); }
        for (const z of [-1, 1]) painted.tube(Array.from({ length: 4 }, (_, i) => { const t = i / 3; return at(s * (e.x - .03), lerp(eave, ridge, t) - Math.sin(t * Math.PI) * Math.hypot(e.z, ridge - eave) * .035 - .10, z * e.z * (1 - t)); }), .085, TRIM, 4);
        this.bar(painted, (a, y, o) => at(s * o, y, -s * a), -.09, .09, rise - .36, rise - .08, Math.abs(wallX), e.x + .06, TRIM);
      }
    }
    // Ridge: courses of flat tiles under a round one, with a shield at each end.
    const R = e.x - hip;
    for (const [half, y0, y1, wide] of [[R, ridge - .10, ridge + .06, .17], [R + .02, ridge + .06, ridge + .15, .13], [R + .05, ridge + .15, ridge + .20, .16]] as const) this.bar(painted, (a, y, o) => at(a, y, o), -half, half, y0, y1, -wide, wide, clay);
    painted.tube([at(-R - .08, ridge + .23, 0), at(R + .08, ridge + .23, 0)], .085, clay, 6);
    for (const s of [-1, 1]) this.bar(painted, (a, y, o) => at(s * (R + .03 + o), y, -s * a), -.23, .23, ridge - .14, ridge + .40, -.05, .10, clay.clone().multiplyScalar(.8));

    // Windows, doors and what goes with them.
    const level = () => rng() < .72 ? .55 + rng() * .5 : .10, front = lower[0];
    const doorAt = shop ? X * .48 : X * (h.style > .5 ? .5 : -.5), side = -Math.sign(doorAt);
    this.door(front, doorAt, shop ? 1.9 : 1.7, frame, shop ? 2 : 1, shop ? .9 : level(), shop, clay, foot);
    this.window(front, side * X * .44, shop ? .55 : .80, X * .86, shop ? 1.75 : 1.45, { frame, room: shop ? 2 : rng() < .5 ? 0 : 1, level: shop ? 1 : level(), lattice: shop ? h.style < .6 : h.style < .5 });
    if (two) {
      const spans = shop ? [-X * .62, X * .62] : [-X * .46, X * .46], balcony = h.style > .6 || (shop && h.style > .3);
      spans.forEach((a, i) => this.window(upper[0], a, low + .98, shop ? 1.5 : Math.min(2.5, X * .62), 1.22, { frame, room: rng() < .5 ? 0 : 3, level: level(), balcony: balcony && !shop, shutter: !balcony && !shop && i === 1, lattice: shop && h.style < .4 }));
    }
    for (const i of [1, 3]) {
      this.window(lower[i], -.3, .95, 1.9, 1.15, { frame, room: rng() < .5 ? 0 : 3, level: level(), lattice: h.style < .3 });
      if (two) this.window(upper[i], .3, low + 1.0, 1.7, 1.1, { frame, room: rng() < .5 ? 0 : 1, level: level() });
    }
    this.fittings(h, at, lower, foot, { X, Z, low, ridge, R, two });
    if (shop) this.trade(h, at, front, foot, { X, Z, low, doorAt });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const c = at(sx * (X - 1), 0, sz * (Z - 1)); this.posts.push({ x: c.x, z: c.z, r: 1.35 }); }
    for (let k = -1; k <= 1; k++) for (const sz of [-1, 1]) { const c = at(k * (X - 2), 0, sz * (Z - 1)); this.posts.push({ x: c.x, z: c.z, r: 1.35 }); }
    // Grass gives way to a trodden yard.
    yard(h.x, h.z, 14, (x, z) => {
      const dx = x - h.x, dz = z - h.z, a = Math.abs(dx * cos - dz * sin) - X, b = Math.abs(dx * sin + dz * cos) - Z;
      return Math.hypot(Math.max(0, a), Math.max(0, b)) - 2.4;
    });
  }

  /** A sliding door of two leaves in a frame, with a step, a lamp and, on a house, a small roof of its own. */
  private door(at: Side, a: number, w: number, frame: THREE.Color, room: number, level: number, shop: boolean, clay: THREE.Color, foot: (p: THREE.Vector3) => number): void {
    const H = 2.08, x0 = a - w / 2, shade = tone(level, level, level), r = this.painted;
    for (let i = 0; i < 2; i++) {
      const s0 = x0 + i * w / 2, s1 = s0 + w / 2, out = i ? .035 : .012, sill = shop ? .32 : .78;
      this.glass.picture([at(s0, sill, out), at(s1, sill, out), at(s1, H, out), at(s0, H, out)], [(room + i * .48 + .02) / ROOMS, 0, .48 / ROOMS, 1], shade);
      this.bar(this.timber, at, s0, s1, .06, sill, 0, out + .02, WOOD[1]);
      for (const k of [s0, s1 - .07]) this.bar(r, at, k, k + .07, .06, H, 0, out + .04, frame);
      for (const q of [sill - .03, H - .08]) this.bar(r, at, s0, s1, q, q + .07, 0, out + .035, frame);
      if (!shop) for (let k = 1; k < 5; k++) this.bar(r, at, s0 + k * w / 10 - .012, s0 + k * w / 10 + .012, sill, H, 0, out + .025, frame);
    }
    for (const k of [x0 - .11, x0 + w]) this.bar(r, at, k, k + .11, 0, H + .14, 0, .13, TRIM);
    this.bar(r, at, x0 - .2, x0 + w + .2, H, H + .15, 0, .14, TRIM);
    // Steps down to the ground.
    const drop = -foot(at(a, 0, .9)), steps = Math.max(1, Math.round(drop / .19));
    for (let i = 0; i < steps; i++) this.bar(this.plaster, at, x0 - .25, x0 + w + .25, -drop - .5, -.01 - i * drop / steps, .1, .55 + i * .30, STONE);
    if (!shop) this.slope((q, y, o) => at(a + q, y, o), w / 2 + .45, { y: H + .22, out: .95 }, { y: H + .52, out: 0 }, 0, clay, {});
    const k = x0 + w + .28;
    this.bar(r, at, k, k + .16, 1.62, 1.90, 0, .05, DARK);
    this.lit.picture([at(k + .02, 1.64, .11), at(k + .14, 1.64, .11), at(k + .14, 1.86, .11), at(k + .02, 1.86, .11)], LIT.lamp);
  }

  /** The things that collect on real houses: pipes, an air conditioner, gas bottles, an aerial, pots by the door. */
  private fittings(h: House, at: (x: number, y: number, z: number) => THREE.Vector3, lower: Side[], foot: (p: THREE.Vector3) => number, o: { X: number; Z: number; low: number; ridge: number; R: number; two: boolean }): void {
    const { painted, rng } = this, { X, Z, low, two } = o;
    for (const s of [-1, 1]) {
      const z = two ? Z + 1.11 : Z + .91, x = s * (X + (two ? .55 : .6)), y = two ? low - .17 : 3.1 - .19;
      painted.tube([at(x, y, z), at(x, y - .14, z - .02), at(s * (X - .12), y - .55, Z + .09), at(s * (X - .12), .05, Z + .09)], .042, COPPER, 5);
      if (two) painted.tube([at(s * (X + .25), 5.31, Z + .36), at(s * (X + .25), 5.14, Z + .30), at(s * (X - .62), 4.7, Z - .62), at(s * (X - .62), low + .62, Z - .62)], .038, COPPER, 5);
    }
    const s = rng() < .5 ? 1 : 3, wall = lower[s];
    // Air conditioner on a pair of brackets, with its pipe.
    const a = Z * .58;
    this.bar(painted, wall, a - .40, a + .40, .30, .88, .10, .40, PALE);
    painted.tube(Array.from({ length: 13 }, (_, i) => wall(a - .10 + Math.cos(i * .5236) * .22, .59 + Math.sin(i * .5236) * .22, .41)), .012, DARK, 3);
    for (let k = -3; k < 4; k++) this.bar(painted, wall, a - .10 + k * .065 - .006, a - .10 + k * .065 + .006, .38, .80, .40, .412, DARK);
    painted.tube([wall(a + .40, .60, .20), wall(a + .50, .62, .12), wall(a + .52, .80, .07), wall(a + .52, low - .5, .07)], .028, PALE, 5);
    for (const k of [-.3, .3]) this.bar(painted, wall, a + k - .02, a + k + .02, .24, .30, .02, .42, DARK);
    const other = lower[4 - s];
    for (const k of [0, .42]) {
      const b = Z * .5 + k, bottle = [[.0, .17], [.95, .18], [1.06, .13], [1.10, .05], [1.22, .05]], y0 = Math.max(-1.2, foot(other(b, 0, .28)));
      painted.tube(bottle.map(([y]) => other(b, y0 + y, .28)), bottle.map(([, r]) => r), tone(.40, .41, .40), 8);
    }
    this.bar(painted, other, Z * .5 - .9, Z * .5 - .62, 1.35, 1.75, 0, .12, PALE);
    if (rng() < .6) {
      const x = o.R * (rng() - .5), y = o.ridge;
      painted.tube([at(x, y, 0), at(x, y + 2.0, 0)], .022, STEEL, 4);
      for (const [q, r, n] of [[1.9, .55, 6], [1.45, .42, 4]]) { painted.tube([at(x - .6, y + q, 0), at(x + .6, y + q, 0)], .014, STEEL, 3); for (let k = 0; k < n; k++) painted.tube([at(x - .55 + k * 1.1 / (n - 1), y + q, -r * .5), at(x - .55 + k * 1.1 / (n - 1), y + q, r * .5)], .009, STEEL, 3); }
    }
    // Pots and shrubs in front, a garden behind.
    for (let k = 0; k < 4; k++) {
      const x = (rng() < .5 ? -1 : 1) * X * (.76 + rng() * .18), p = at(x, 0, Z + .42), y = foot(p), pot = rng() < .5 ? tone(.34, .13, .07) : tone(.12, .15, .20);
      if (k > 1) continue;
      painted.tube([at(x, y - .05, Z + .42), at(x, y + .26, Z + .42), at(x, y + .24, Z + .42)], [.12, .18, .02], pot, 9);
      this.gardens.push({ x: p.x, y: p.y + y + .20, z: p.z, size: .17 + rng() * .07 });
    }
    if (!h.street) for (let k = 0; k < 6; k++) { const q = at((rng() - .5) * (h.w + 5), 0, -Z - 1.8 - rng() * 2.2); this.gardens.push({ x: q.x, y: islandHeight(q.x, q.z) - .05, z: q.z, size: .45 + rng() * .35 }); }
  }

  /** A shop's long board, upright sign, door curtain, drinks machine and lanterns. */
  private trade(h: House, at: (x: number, y: number, z: number) => THREE.Vector3, front: Side, foot: (p: THREE.Vector3) => number, o: { X: number; Z: number; low: number; doorAt: number }): void {
    const { X, Z, low, doorAt } = o, { painted, rng } = this, kind = h.shop, y0 = low + .76, y1 = y0 + 1.02, w = Math.min(X - .7, 3.4);
    const board: Side = (a, y, out) => at(a, y, Z + .16 + out);
    this.bar(painted, board, -w - .06, w + .06, y0 - .06, y1 + .06, -.10, -.01, DARK);
    this.sign.picture([board(-w, y0, 0), board(w, y0, 0), board(w, y1, 0), board(-w, y1, 0)], [0, 1 - (kind + 1) / SIGNS.length, 1, 1 / SIGNS.length]);
    for (const k of [-w * .7, w * .7]) painted.tube([at(k, y1, Z + .1), at(k, y1 + .1, Z - .68)], .018, DARK, 4);
    this.spill(front(-Math.sign(doorAt) * X * .44 - X * .2, 1.4, .3), 2.2, [1, .80, .50]); this.spill(front(-Math.sign(doorAt) * X * .44 + X * .2, 1.4, .3), 2.2, [1, .80, .50]); this.spill(front(doorAt, 1.2, .3), 2.4, [1, .80, .50]);
    // Curtain in four strips that hang a little unevenly.
    const c0 = doorAt - .92, part = [0, 1 - (kind + 1) / 6, 1, 1 / 6] as const;
    for (let k = 0; k < 4; k++) {
      const a = c0 + k * .46, sway = .20 + (rng() - .5) * .07, p = [front(a, 1.42, sway), front(a + .455, 1.42, sway + .01), front(a + .455, 2.06, .17), front(a, 2.06, .17)];
      this.cloth.picture(p, [part[0] + k / 4, part[1] + .004, .25, part[3] - .008], WHITE);
    }
    painted.tube([front(c0 - .1, 2.07, .17), front(c0 + 1.94, 2.07, .17)], .018, WOOD[1], 5);
    // Upright sign that faces the traffic.
    const sx = -Math.sign(doorAt) * (X - .05), hang = (side: number): Side => (a, y, out) => at(sx + side * (.06 + out), y, Z + 1.42 - side * a * -1);
    for (const side of [-1, 1]) { const q = hang(side); this.lit.picture(side > 0 ? [q(.27, 1.05, 0), q(-.27, 1.05, 0), q(-.27, 2.72, 0), q(.27, 2.72, 0)] : [q(.27, 1.05, 0), q(-.27, 1.05, 0), q(-.27, 2.72, 0), q(.27, 2.72, 0)], LIT.upright(kind), tone(.8, .8, .8)); }
    this.bar(painted, (a, y, out) => at(sx + a, y, Z + out), -.055, .055, 1.02, 2.76, 1.12, 1.72, DARK);
    for (const q of [1.15, 2.62]) painted.tube([at(sx, q, Z), at(sx, q, Z + 1.14)], .02, DARK, 4);
    // Drinks machines beside the window, lanterns under the eaves of places to eat and drink.
    if (kind !== 1 && kind !== 2) for (let k = 0; k < (kind === 0 || kind === 3 ? 2 : 1); k++) {
      const a = -Math.sign(doorAt) * (X * .44 - .52 + k * 1.06), m = (kind + k) % 4, tint = [tone(.50, .018, .016), tone(.016, .070, .36), PALE, tone(.02, .022, .026)][m];
      const y = foot(front(a, 0, .5)) + .05;
      this.bar(painted, front, a - .5, a + .5, y, y + 1.86, .16, .80, tint); this.bar(painted, front, a - .46, a + .46, y - .25, y, .20, .76, DARK);
      this.lit.picture([front(a - .48, y + .04, .806), front(a + .48, y + .04, .806), front(a + .48, y + 1.84, .806), front(a - .48, y + 1.84, .806)], LIT.machine(m));
      this.spill(front(a, y + 1.1, 1.0), 1.5, [.80, .92, 1]);
    } else for (const a of [-1.35, 1.35]) {
      const cx = doorAt + a, rings = [[1.50, .07], [1.56, .16], [1.74, .20], [1.92, .16], [1.98, .07]], S = 10;
      for (let i = 0; i < 4; i++) for (let s = 0; s < S; s++) {
        const q = (j: number, t: number) => front(cx + Math.cos(t / S * 6.283) * rings[j][1], rings[j][0], .55 - Math.sin(t / S * 6.283) * rings[j][1] * -1), [x, y, wide, tallness] = LIT.lantern;
        this.lit.picture([q(i, s + 1), q(i, s), q(i + 1, s), q(i + 1, s + 1)], [x + ((s + 1) % 5) / 5 * wide, y + i / 4 * tallness, -wide / 5 * .98, tallness / 4]);
      }
      painted.tube([front(cx, 1.98, .55), front(cx, 2.62, .55)], .008, DARK, 3);
      this.spill(front(cx, 1.7, .8), .9, [1, .34, .16]);
    }
    const stack = foot(front(Math.sign(doorAt) * (X - .55), 0, .62)) + .08;
    if (kind === 3) for (let k = 0; k < 4; k++) painted.tube(Array.from({ length: 11 }, (_, i) => front(Math.sign(doorAt) * (X - .55) + Math.cos(i * .6283) * .25, stack + k * .17, .62 + Math.sin(i * .6283) * .25)), .085, DARK, 6);
  }

  private spill(p: THREE.Vector3, power: number, tint: readonly [number, number, number]): void { this.spills.push({ x: p.x, y: p.y, z: p.z, power, tint }); }

  /** A paved strip with a covered drain along both sides of the main street, lit by the shops at night. */
  private pavement(): void {
    const f = new Faces(), a = Math.round(STREET[0] / step), b = Math.round(STREET[1] / step), lamp: number[] = [], wide = PAVED[5] - PAVED[0];
    for (const side of [1, -1]) {
      let before: THREE.Vector3[] | undefined;
      for (let i = a; i <= b; i++) {
        const row = PAVED.map(o => { const p = beside(i * step, side * o); return v(p.x, paved(p.y, p.road, o), p.z); });
        if (before) for (let k = 0; k + 1 < row.length; k++) {
          const u0 = (PAVED[k] - PAVED[0]) / 5, u1 = (PAVED[k + 1] - PAVED[0]) / 5, start = f.uv.length;
          f.quad(side > 0 ? [before[k + 1], before[k], row[k], row[k + 1]] : [before[k], before[k + 1], row[k + 1], row[k]], 1, step / 4, tone(.37, .36, .335));
          for (let q = 0; q < 4; q++) {
            const u = (side > 0 ? q === 0 || q === 3 : q === 1 || q === 2) ? u1 : u0;
            f.uv[start + q * 2] = u; f.uv[start + q * 2 + 1] += (i - a) * step / 4;
            lamp.push((i - a - (q < 2 ? 1 : 0)) / (b - a), .5 + side * (.02 + u * 5 / wide * .46));
          }
        }
        before = row;
        const m = beside(i * step, side * (HALF + 2.9));
        yard(m.x, m.z, 9, (x, z) => Math.hypot(x - m.x, z - m.z) - 3.2);
      }
    }
    // Light from windows, machines and lanterns, worked out once for every spot: 40 cm along by 25 cm across.
    const W = 1024, H = 48, light = new Uint8Array(W * H * 4);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const t = ((j + .5) / H - .5) * 2, o = PAVED[0] + Math.max(0, (Math.abs(t) - .04) / .92) * wide, p = beside(0, 0), along = lerp(a, b, (i + .5) / W), k = Math.floor(along), q = beside(k * step, Math.sign(t) * o), r = beside((k + 1) * step, Math.sign(t) * o), m = along - k;
      p.x = lerp(q.x, r.x, m); p.z = lerp(q.z, r.z, m); p.y = paved(lerp(q.y, r.y, m), lerp(q.road, r.road, m), o);
      const sum = [0, 0, 0];
      for (const s of this.spills) {
        const dx = s.x - p.x, dz = s.z - p.z, flat = dx * dx + dz * dz;
        if (flat > 90) continue;
        const up = Math.max(.25, s.y - p.y), e = s.power * up / Math.pow(flat + up * up + .35, 1.5) * (1 - flat / 90);
        for (let c = 0; c < 3; c++) sum[c] += s.tint[c] * e;
      }
      for (let c = 0; c < 3; c++) light[(j * W + i) * 4 + c] = Math.min(255, 255 * Math.sqrt(sum[c] / 3));
      light[(j * W + i) * 4 + 3] = 255;
    }
    const uSpill = { value: new THREE.DataTexture(light, W, H) };
    uSpill.value.magFilter = uSpill.value.minFilter = THREE.LinearFilter; uSpill.value.needsUpdate = true;
    const mesh = f.mesh(outdoors(new THREE.MeshStandardMaterial({ ...paving(), vertexColors: true, roughness: .9 }), 'pave', shader => {
      Object.assign(shader.uniforms, { uSpill, uNight: this.night });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 lamp;\nvarying vec2 vLamp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLamp = lamp;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uSpill;\nuniform float uNight;\nvarying vec2 vLamp;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(1., .55, uWet);')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.9, .42, uWet);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nvec3 spill = texture2D(uSpill, vLamp).rgb;\ntotalEmissiveRadiance += diffuseColor.rgb * spill * spill * uNight * 4.5;');
      deepen(shader, .035);
    }), false);
    mesh.geometry.setAttribute('lamp', new THREE.Float32BufferAttribute(lamp, 2));
    this.group.add(mesh);
  }
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
