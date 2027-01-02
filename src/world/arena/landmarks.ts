import * as THREE from 'three';
import type { Spectator } from '../Crowd';
import type { ParkingSpot } from '../parked';
import { mergeAll } from '../roadkit';
import { AMBER, CYAN, dice, type Kit, type Lamps } from './kit';
import type { Glows } from './lights';
import { bends, blocked, braking, branch, branchAt, branchBends, crossing, island, leaves, length, offRoad, sectionAt, sections, spot, step, wallAt, warehouse, wrap, zoneAt, COUNT, type Bend, type Section } from './layout';
import { HALL } from './hall';
import { onLand } from './harbor';
import { COLD, GARAGE, WARM, type Taken } from './props';
import { onDeck } from './road';
import type { Wall } from '../graffiti';
import { stallTaken, type Shed } from './lived';
import { Signs, stencil } from './signs';
import { DECK } from './stage';

/** The places people remember: garage, gantry, warehouse, bridge, and the boards that show the way. */

const PI = Math.PI, v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const CONCRETE = 0x6c7078, DARK = 0x23262d, YELLOW = 0xd9921e;
type Put = { kit: Kit; lamps: Lamps; glows: Glows; signs: Signs; taken: Taken; people: Spectator[]; cars: ParkingSpot[]; /** Flat places that invite paint. */ walls: Wall[] };

/** Anything swept across a straight stretch of road is placed in its own frame: right, up, ahead. */
function frame(s: Section) {
  const yaw = Math.atan2(s.tangent.x, s.tangent.z);
  return { yaw, at: (right: number, y: number, ahead: number) => { const p = spot(s, right, ahead); return v3(p.x, s.pos.y + y, p.z); } };
}

const COATS = [0x14161c, 0xb9bcc2, 0x7a1a20, 0x17426e, 0xd9dadc, 0x4b4f58, 0x2c1a4a, 0x0f4a3a, 0xc26a12, 0x090a0c, 0x8a1030, 0x1c5aa8];

/** The start: the ground floor of a car park, with low beams, rows of columns and warm tubes overhead. */
function garage({ kit, lamps, glows, signs, people, cars }: Put): void {
  const s = sectionAt((GARAGE.from + GARAGE.to) / 2), { yaw, at } = frame(s), half = (GARAGE.to - GARAGE.from) / 2, W = Math.max(wallAt(s, 1), wallAt(s, -1)), SIDE = W + 15, ROOF = 5.9, rng = dice(51);
  const box = (f: 'concrete' | 'steel' | 'glow', size: [number, number, number], r: number, y: number, a: number, color: THREE.ColorRepresentation, gain = 1) => { const p = at(r, y, a); kit.box(f, size, p.x, p.y, p.z, yaw, color, gain); };
  // Slabs: the ceiling, then three more floors above it with the gaps a car park has.
  for (let k = 0; k < 4; k++) {
    const y = ROOF + .3 + k * 3.4;
    box('concrete', [SIDE * 2, .6, half * 2], 0, y, 0, k ? 0x565a62 : 0x4c4f56);
    if (k === 3) continue;
    for (const e of [-1, 1]) { box('concrete', [SIDE * 2 + .4, 1.1, .3], 0, y + .8, e * half, CONCRETE); box('concrete', [.3, 1.1, half * 2], e * SIDE, y + .8, 0, CONCRETE); }
    for (let a = -half + 6; a < half; a += 12) for (const e of [-1, 1]) { box('glow', [.14, .1, 2.2], e * (SIDE - 2.4), y + 3.0, a, 0xffb060, 2.4); }
    for (let r = -SIDE + 5; r < SIDE; r += 7.5) for (const e of [-1, 1]) { box('glow', [2, .1, .14], r, y + 3.0, e * (half - 2.2), 0xffb060, 2.4); box('concrete', [.7, 2.8, .7], r + 3.6, y + 1.7, e * (half - 1), 0x565a62); }
  }
  // What is under that ceiling comes from Blender (see garage.ts). Its lamps are listed here for the cars that pass below.
  box('concrete', [.3, ROOF, half * 2], SIDE + .36, ROOF / 2, 0, 0x5b5f67);
  for (let k = 0; k < HALL.bays; k++) for (const r of [-4.25, 4.25]) { const p = at(r, ROOF - .84, -half + (k + .5) * HALL.pitch); const worn = r === -4.25 && k === 8; lamps.add(p.x, p.y, p.z, WARM, 26, !worn); if (!worn) glows.halo(p.x, p.y, p.z, AMBER, 2.2, .2); }
  // Cold strips along the foot of both barriers, and light boxes hung over the walkways where drivers look.
  for (const e of [-1, 1]) {
    for (let i = 1; i < HALL.bays; i++) {
      const a = -half + i * HALL.pitch, r = e * (HALL.inner - .59);
      const tint = i % 3 ? 0xff28af : 0xa552ff;
      box('steel', [.14, 4.75, .27], r, 2.77, a, DARK);
      box('glow', [.07, 4.55, .12], r - e * .11, 2.77, a, tint, 5);
      const p = at(r - e * .27, 3.1, a);
      lamps.add(p.x,p.y,p.z,tint,30,true);
      glows.halo(p.x,p.y,p.z,tint,2.8,.34);
    }
    box('glow', [.03, .05, half * 2], e * (W - .035), .085, 0, CYAN, 2.4);
    (['ad1', 'ad3', 'ad0', 'ad2'] as const).forEach((ad, k) => {
      const a = -half + (k * 3 + (e > 0 ? 1.18 : 2.18)) * HALL.pitch, r = e * (W + 3.5), p = at(r, 4.02, a - .11);
      box('steel', [2.72, 1.42, .16], r, 4.02, a, 0x14161b);
      for (const o of [-1.1, 1.1]) box('steel', [.03, 1.1, .03], r + o, 5.3, a, 0x3a3f48);
      signs.add(ad, 2.56, 1.28, p.x, p.y, p.z, yaw + PI, { gain: 1.25 });
    });
    for (let k = 0; k <= HALL.bays; k += 2) if (k !== 6) box('glow', [.34, .06, .05], e * (HALL.outer - .44), .05, -half + k * HALL.pitch, 0xa030ff, 3);
  }
  // Both mouths: a deep striped beam, the height board and the name of the place.
  for (const e of [-1, 1]) {
    for (let k = 0; k < 24; k++) box('steel', [W * 2 / 24 + .01, .5, .1], -W + (k + .5) * W * 2 / 24, ROOF - .1, e * (half + .1), k % 2 ? 0x121316 : YELLOW);
    box('glow', [W * 2 + 2, .09, .09], 0, ROOF - .42, e * (half + .16), CYAN, 3.2);
    const face = yaw + (e > 0 ? 0 : PI), p = at(0, ROOF + 2.2, e * (half + .55)), q = at(-e * (W + 4), ROOF + .8, e * (half + .4));
    signs.add('garage', 17, 4.2, p.x, p.y, p.z, face, { gain: 1.5 }); signs.add('height', 4.4, 2.2, q.x, q.y, q.z, face, { gain: 1.1 });
    const l = at(0, ROOF + 5.5, e * (half + 9)); lamps.add(l.x, 9, l.z, WARM, 240);
  }
  // The meet: show cars nose out in the bays and everybody who came to see them.
  for (let k = 0; k < HALL.bays; k++) for (const e of [-1, 1]) {
    const a = -half + (k + .5) * HALL.pitch;
    for (const off of [-1.85, 1.85]) if (rng() < .8 && !stallTaken(k, e, Math.sign(off))) { const p = at(e * (W + 9.9), 0, a + off); cars.push({ x: p.x, z: p.z, yaw: yaw + e * PI / 2 + (rng() - .5) * .1, tint: new THREE.Color(COATS[Math.floor(rng() * COATS.length)]) }); }
    for (let i = 0; i < 11; i++) { const r = W + 1.2 + rng() ** 1.4 * 4.6, off = (rng() - .5) * 7.2; if (Math.abs(off) > 3.1 && r < W + 2.3) continue; const p = at(e * r, .0, a + off); people.push({ x: p.x, y: 0, z: p.z, yaw: yaw + e * PI / 2 + (rng() - .5) * .8, mood: .9 - (r - W) * .09 }); }
  }
}

/** A lattice beam from one place to another. */
function lattice(kit: Kit, a: THREE.Vector3, b: THREE.Vector3, tall: number, deep: number, bays: number, color: number, thick = .14): void {
  const along = b.clone().sub(a), side = v3(along.z, 0, -along.x).normalize().multiplyScalar(deep / 2), up = v3(0, tall, 0);
  for (const s of [-1, 1]) {
    const o = side.clone().multiplyScalar(s), p = a.clone().add(o), q = b.clone().add(o);
    kit.beam('steel', p, q, thick, thick, color); kit.beam('steel', p.clone().add(up), q.clone().add(up), thick, thick, color);
    for (let i = 0; i < bays; i++) { const u = p.clone().lerp(q, i / bays), w = p.clone().lerp(q, (i + 1) / bays); if (i % 2) u.add(up); else w.add(up); kit.beam('steel', u, w, thick * .7, thick * .7, color); }
  }
}

/** Over the start of the straight, and again over the divider with an arrow for each side. */
function gantries({ kit, lamps, glows, signs, taken }: Put): void {
  for (const [d, kind] of [[196, 'title'], [island.from - 46, 'split']] as const) {
    const s = sectionAt(d), { yaw, at } = frame(s), L = -wallAt(s, -1) - 1.5, R = wallAt(s, 1) + 1.5, LOW = 7.1;
    for (const r of [L, R]) { for (const a of [-.7, .7]) for (const b of [-.45, .45]) kit.beam('steel', at(r + b, 0, a), at(r + b, LOW + 2.2, a), .17, .17, 0x59606c); for (let k = 0; k < 5; k++) kit.beam('steel', at(r, .3 + k * 1.7, k % 2 ? .7 : -.7), at(r, 2 + k * 1.7, k % 2 ? -.7 : .7), .1, .1, 0x59606c); const p = at(r, 0, 0); kit.box('concrete', [1.9, .8, 2.3], p.x, .4, p.z, yaw, CONCRETE); taken.add(p.x, p.z, 1.6); kit.box('glow', [.1, LOW + 1.6, .1], at(r, 0, -.82).x, (LOW + 1.6) / 2, at(r, 0, -.82).z, yaw, CYAN, 3); }
    lattice(kit, at(L, LOW, 0), at(R, LOW, 0), 2.2, 1.4, 14, 0x59606c);
    for (const y of [LOW - .12, LOW + 2.34]) { const a = at(L, y, -.76), b = at(R, y, -.76); kit.beam('glow', a, b, .08, .08, kind === 'title' ? AMBER : CYAN, 3.6); }
    if (kind === 'title') {
      for (const e of [-1, 1]) { const p = at(0, LOW + 1.1, e * .86); signs.add('title', 15.5, 1.94, p.x, p.y, p.z, yaw + (e > 0 ? 0 : PI), { gain: 1.9 }); }
    } else for (const [r, flip] of [[-5.2, true], [5.2, false]] as const) {
      // `keep` points down and to the left as it is painted.
      for (const o of [-1.5, 1.5]) { const p = at(r + o, LOW + 1.1, -.86); signs.add('keep', 1.9, 1.9, p.x, p.y, p.z, yaw + PI, { gain: 2, flip: !flip }); }
    }
    for (const r of [-6, -2, 2, 6]) { const p = at(r, LOW - .3, .2); kit.box('glow', [.7, .1, .4], p.x, p.y, p.z, yaw, 0xffc98a, 5); lamps.add(p.x, p.y, p.z, WARM, 60, r === 2); glows.halo(p.x, p.y, p.z, AMBER, 1.8, .3); }
  }
  // The divider itself: barrels at the nose, then a lit arrow for each way round it.
  for (const [end, dir] of [[island.from, 1], [island.to, -1]] as const) {
    const s = sectionAt(end), { yaw, at } = frame(s);
    const p = at(0, 0, dir * 3.4); kit.box('steel', [.16, 2.6, .16], p.x, 1.5, p.z, yaw, 0x59606c);
    for (const e of dir > 0 ? [-1] : [1]) for (const o of [-1, 1]) { const q = at(o * .56, 2.5, dir * 3.4 + e * .14); signs.add('amber', 1.05, 1.05, q.x, q.y, q.z, yaw + (e > 0 ? 0 : PI), { gain: 2, flip: o * e < 0 }); }
    for (let k = 0; k < 4; k++) { const q = at(0, .34 + .42, dir * (1 + k * .62)); kit.add('steel', new THREE.CylinderGeometry(.27, .29, .84, 12).translate(q.x, q.y, q.z), k % 2 ? 0x141518 : YELLOW); }
    const g = at(0, 1.4, dir * .9); glows.halo(g.x, g.y, g.z, AMBER, 2.4, .5);
  }
  for (let d = island.from + 4; d < island.to - 3; d += 4) for (const o of [-1, 1]) { const s = sectionAt(d), p = spot(s, o * (blocked(d) - 1.5 - .1)); kit.box('glow', [.05, .09, 1], p.x, .3, p.z, p.yaw, AMBER, 3); }
}

/** The shed the shortcut runs through: open at both ends, framed in cold light. */
function warehouseBay({ kit, lamps, glows, signs, taken, people }: Put): Shed {
  const d = (warehouse.from + warehouse.to) / 2, s = branchAt(d), { yaw, at } = frame(s), half = (warehouse.to - warehouse.from) / 2, rng = dice(88), HIGH = 8.2, DOOR = 6.1, TALL = 5.6;
  // As wide as the circuit beside it allows, each side on its own.
  const room = (dir: number) => { for (let w = 17; w > 8; w -= .5) { let ok = true; for (let a = -half; a <= half; a += 3) { const p = at(w * dir, 0, a); if (offRoad(p.x, p.z) < 1.5 && w > 7) ok = false; } if (ok) return w; } return 8; };
  const L = room(-1), R = room(1);
  const box = (f: 'concrete' | 'steel' | 'glow', size: [number, number, number], r: number, y: number, a: number, color: THREE.ColorRepresentation, gain = 1) => { const p = at(r, y, a); kit.box(f, size, p.x, p.y, p.z, yaw, color, gain); };
  for (const [dir, w] of [[-1, L], [1, R]] as const) {
    box('steel', [.25, HIGH, half * 2], dir * w, HIGH / 2, 0, 0x3a4450);
    for (let a = -half + .6; a < half; a += 1.2) for (const o of [-.16, .16]) box('steel', [.12, HIGH, .5], dir * (w + o), HIGH / 2, a, 0x465261);
    box('glow', [.1, .9, half * 2 - 4], dir * (w - .2), HIGH - 1.4, 0, 0x9fd8ff, .55); box('glow', [.1, .9, half * 2 - 4], dir * (w + .25), HIGH - 1.4, 0, 0xffc27a, .9);
    // End walls beside and above the doors.
    for (const e of [-1, 1]) { box('steel', [w - DOOR, HIGH, .3], dir * (w + DOOR) / 2, HIGH / 2, e * half, 0x3a4450); for (let r = DOOR + .7; r < w; r += 1.2) for (const o of [-.2, .2]) box('steel', [.5, HIGH, .12], dir * r, HIGH / 2, e * half + o, 0x465261); }
    // Racking, loaded. Nothing stands within reach of the road.
    for (let a = -half + 3; a < half - 3; a += 3) for (let k = 0; k < 3; k++) {
      if (w < 9.5) break;
      const r = dir * (w - 1.7); box('steel', [2, .12, 2.9], r, .1 + k * 1.9, a + 1.5, 0xb0561a);
      if (rng() < .8) box('concrete', [1.2 + rng() * .5, .8 + rng() * .8, 1 + rng() * 1.4], r, .7 + k * 1.9, a + 1.5 + (rng() - .5) * .6, [0x8a6a42, 0x6e5434, 0x40566b, 0x7d7f84][Math.floor(rng() * 4)]);
      for (const o of [-1, 1]) if (!k) box('steel', [.1, 5.8, .1], r + o, 2.9, a, 0x24508a);
    }
  }
  const mid = (R - L) / 2, span = R + L;
  box('steel', [span + 1, .3, half * 2 + 1.4], mid, HIGH + .1, 0, 0x2f3742);
  for (const e of [-1, 1]) {
    box('steel', [DOOR * 2, HIGH - TALL, .3], 0, (HIGH + TALL) / 2, e * half, 0x3a4450);
    // The cold frame round each door, inside and out, and a strip on the ground either side of it.
    for (const o of [-.28, .28]) { for (const r of [-DOOR, DOOR]) box('glow', [.26, TALL, .16], r, TALL / 2, e * half + o, CYAN, 4.5); box('glow', [DOOR * 2 + .26, .26, .16], 0, TALL, e * half + o, CYAN, 4.5); }
    const p = at(0, TALL + 1.35, e * (half + .42)); signs.add('warehouse', 7.6, 1.9, p.x, p.y, p.z, yaw + (e > 0 ? 0 : PI), { gain: 1.9 });
    const h = at(0, TALL - .5, e * (half + 1.6)); lamps.add(h.x, h.y, h.z, COLD, 120, true); glows.halo(h.x, h.y, h.z, CYAN, 9, .28);
  }
  for (let a = -half + 4; a < half - 1; a += 7) {
    lattice(kit, at(-L, HIGH - 1.5, a), at(R, HIGH - 1.5, a), 1.3, .5, 10, 0x59606c, .11);
    for (const r of [-3.4, 3.4]) { box('glow', [.16, .08, 3], r, HIGH - 1.7, a + 2, 0xcfeaff, 4.5); const p = at(r, HIGH - 1.8, a + 2); lamps.add(p.x, p.y, p.z, 0x9fd6ff, 46, r > 0); }
  }
  for (let a = -half; a <= half; a += 5) for (const dir of [-1, 1]) { const p = at((dir > 0 ? R : L) * dir * .5, 0, a); taken.add(p.x, p.z, (dir > 0 ? R : L) * .5 + 2); }
  for (let i = 0; i < 16; i++) { const dir = rng() < .5 ? 1 : -1, w = dir > 0 ? R : L, p = at(dir * (5.9 + rng() * Math.min(1.6, w - 9)), 0, (rng() - .5) * (half * 2 - 5)); if (w > 9.5) people.push({ x: p.x, y: 0, z: p.z, yaw: yaw + dir * PI / 2 + (rng() - .5), mood: .8 }); }
  // Cyan along the foot of the walls the whole way through, so the way in can be read from the hairpin.
  for (let i = 1; i < branch.length - 1; i += 1) for (const dir of [-1, 1]) {
    const b = branch[i], p = spot(b, (wallAt(b, dir) + .02) * dir);
    if (offRoad(p.x, p.z) > -.2) kit.box('glow', [.05, .07, 1.5], p.x, .5, p.z, p.yaw, CYAN, 2.6);
  }
  return { at, yaw, left: L, right: R, half, door: DOOR };
}

/** Deck furniture, piers and the three steel arches. */
function bridge({ kit, lamps, glows, taken, walls }: Put): void {
  const STEEL = 0x7b8796;
  // A rail of light along both parapets, and the steel edge beam below.
  for (let i = 0; i < COUNT; i++) {
    const s = sections[i], t = sections[(i + 1) % COUNT];
    if (s.pos.y < .4) continue;
    for (const dir of [-1, 1]) {
      const a = spot(s, (wallAt(s, dir) + .32) * dir), b = spot(t, (wallAt(t, dir) + .32) * dir);
      kit.beam('steel', v3(a.x, a.y + 1.22, a.z), v3(b.x, b.y + 1.22, b.z), .1, .1, STEEL);
      if (i % 2 === 0) kit.box('steel', [.08, .34, .08], a.x, a.y + 1.05, a.z, a.yaw, STEEL);
      if (onDeck(s)) { const p = spot(s, (wallAt(s, dir) + .68) * dir), q = spot(t, (wallAt(t, dir) + .68) * dir); kit.beam('glow', v3(p.x, p.y - .5, p.z), v3(q.x, q.y - .5, q.z), .09, .09, i % 24 < 20 ? CYAN : AMBER, 1.7); }
      if (i % 6 === 0) { const q = spot(s, (wallAt(s, dir) + .06) * dir); kit.box('glow', [.05, .1, .22], q.x, q.y + .62, q.z, q.yaw, AMBER, 4); }
    }
  }
  // Piers. Hammer-headed on the quay and over water alike, and never in a road.
  let next = 0;
  for (const s of sections) {
    if (!onDeck(s) || s.distance < next) continue;
    const { yaw, at } = frame(s), w = (wallAt(s, 1) + wallAt(s, -1)) / 2, foot = [-3.6, 0, 3.6].flatMap(r => [-1.6, 1.6].map(a => at(r, 0, a)));
    if (foot.some(p => offRoad(p.x, p.z, 0) < 2.2)) { next = s.distance + 2; continue; }
    next = s.distance + 32;
    const top = s.pos.y - DECK, base = onLand(s.pos.x, s.pos.z) ? 0 : -3.4, c = at((wallAt(s, 1) - wallAt(s, -1)) / 2, 0, 0);
    kit.box('concrete', [7, top - 1.5 - base, 2.5], c.x, (top - 1.5 + base) / 2, c.z, yaw, CONCRETE);
    kit.box('concrete', [w * 2 - .6, 1.6, 3], c.x, top - .8, c.z, yaw, CONCRETE); kit.box('concrete', [10, .9, 5.5], c.x, base + .3, c.z, yaw, 0x565a62);
    taken.add(c.x, c.z, 5.5);
    if (base === 0) for (const dir of [-1, 1]) walls.push({ x: c.x + s.tangent.x * dir * 1.25, y: 2.3, z: c.z + s.tangent.z * dir * 1.25, yaw: yaw + (dir > 0 ? 0 : PI), w: 7, h: 3.4 });
    for (const a of [-2.3, 2.3]) { const p = at(0, 0, a); kit.box('glow', [5, .12, .12], p.x, base + 1, p.z, yaw, AMBER, 2.6); }
  }
  // Arches: two ribs that stand on the deck's own edge and lean with the road, held together over the traffic.
  for (const [middle, reach, rise] of [[crossing.bridge, 76, 25], [2010, 58, 18], [2178, 58, 18]] as const) {
    const n = Math.round(reach * 2 / 4), rib = (k: number, dir: number, drop = 0) => {
      const u = k / n * 2 - 1, s = sections[wrap(Math.round((middle + u * reach) / step))], h = rise * (1 - u * u), p = spot(s, (wallAt(s, dir) + 1.35) * dir);
      return v3(p.x, s.pos.y - .7 + h * (1 - drop) , p.z);
    };
    for (const dir of [-1, 1]) for (let k = 0; k < n; k++) {
      const a = rib(k, dir), b = rib(k + 1, dir), c = rib(k, dir, .15), e = rib(k + 1, dir, .15);
      kit.beam('steel', a, b, .95, 1.05, STEEL); kit.beam('steel', c, e, .6, .6, STEEL); kit.beam('steel', k % 2 ? a : c, k % 2 ? e : b, .3, .3, STEEL); kit.beam('steel', a, c, .3, .3, STEEL);
      const out = frame(sections[wrap(Math.round((middle + (k / n * 2 - 1) * reach) / step))]).at(dir, 0, 0).sub(sections[wrap(Math.round((middle + (k / n * 2 - 1) * reach) / step))].pos).setY(0).multiplyScalar(.5);
      kit.beam('glow', a.clone().add(out).setY(a.y + .2), b.clone().add(out).setY(b.y + .2), .1, .12, CYAN, 2.4);
      // Hangers from the rib down to the deck.
      if (k > 0) { const s = sections[wrap(Math.round((middle + (k / n * 2 - 1) * reach) / step))]; if (c.y - s.pos.y > 1.6) for (const o of [-.16, .16]) kit.beam('steel', v3(c.x + s.tangent.x * o, s.pos.y - .6, c.z + s.tangent.z * o), v3(c.x + s.tangent.x * o, c.y, c.z + s.tangent.z * o), .07, .07, 0xaab4c0); }
    }
    for (let k = 1; k < n; k++) {
      const a = rib(k, -1), b = rib(k, 1), s = sections[wrap(Math.round((middle + (k / n * 2 - 1) * reach) / step))];
      if (a.y - s.pos.y < 8.5) continue;
      if (k % 2 === 0) { kit.beam('steel', a, b, .5, .5, STEEL); if (rib(k + 2, 1).y - s.pos.y > 8.5) { kit.beam('steel', a, rib(k + 2, 1), .26, .26, STEEL); kit.beam('steel', b, rib(k + 2, -1), .26, .26, STEEL); } }
    }
    for (const k of [0, n]) for (const dir of [-1, 1]) { const p = rib(k, dir), s = sections[wrap(Math.round((middle + (k / n * 2 - 1) * reach) / step))], f = frame(s), q = f.at((wallAt(s, dir) + 1.1) * dir, 0, 0); kit.box('concrete', [1.9, 2.2, 4.4], q.x, s.pos.y - .9, q.z, f.yaw, CONCRETE); glows.halo(p.x, p.y + 1.4, p.z, CYAN, 7, .4); lamps.add(p.x, p.y + 5, p.z, COLD, 60); }
    const crown = rib(n / 2, 1); for (const dir of [-1, 1]) { const p = rib(n / 2, dir); kit.box('glow', [.5, .5, .5], p.x, p.y + .9, p.z, 0, 0xff2211, 6); glows.halo(p.x, p.y + .9, p.z, 0xff2211, 4, .5); } void crown;
  }
  // Light on the straight below, where the deck shuts out the lamps.
  const under = sectionAt(crossing.straight), f = frame(under);
  for (const r of [-5, 0, 5]) { const p = f.at(r, 12 - DECK - .3, 0); kit.box('glow', [.4, .12, 6], p.x, p.y, p.z, f.yaw, AMBER, 5); lamps.add(p.x, 9.6, p.z, WARM, 190, r === 0); }
}

/** Arrow boards along the outside of every tight bend, and the countdown to the hairpin. */
function guidance({ kit, glows, signs }: Put, group: THREE.Group): number {
  let boards = 0;
  const line = (list: Section[], b: Bend, cold: boolean) => {
    const out = b.side > 0 ? 1 : -1, gap = cold ? 5 : 6.5, n = Math.max(3, Math.round((b.to - b.from) / gap)), at = (d: number) => cold ? branchAt(d) : list[wrap(Math.round(d / step))];
    for (let k = 0; k <= n; k++) {
      const s = at(b.from + (b.to - b.from) * k / n), p = spot(s, (wallAt(s, out) + .95) * out);
      if (offRoad(p.x, p.z, p.y) < .35) continue;
      // Turned to face the cars that are still coming.
      const face = p.yaw + PI + out * -.62, size = cold ? 1.15 : 1.55, y = p.y + (cold ? 1.75 : 1.95);
      kit.box('steel', [.1, y - p.y, .1], p.x, p.y + (y - p.y) / 2, p.z, face, 0x3b4049); kit.box('steel', [size + .16, size + .16, .1], p.x, y, p.z, face, 0x14161b);
      signs.add(cold ? 'cyan' : 'amber', size, size, p.x + Math.sin(face) * .08, y, p.z + Math.cos(face) * .08, face, { gain: 2.1, flip: b.side < 0 });
      glows.halo(p.x, y, p.z, cold ? CYAN : AMBER, 2.8, .16);
      boards++;
    }
  };
  for (const b of bends) if (b.inner < 28) line(sections, b, false);
  for (const b of branchBends) line(branch, b, true);
  // The way into the shortcut: three cold arrows side by side on the end of the wall between the two roads.
  { const s = sectionAt(leaves + 20), p = spot(s, 0); void p; }
  // ---- 150, 100, 50: painted across each lane and on boards at both sides
  const marks = stencil(['150', '100', '50']), paint: THREE.BufferGeometry[] = [], bars: THREE.BufferGeometry[] = [];
  braking.marks.forEach((m: number, i: number) => {
    const s = sectionAt(braking.at - m), yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const r of [-s.half * .5, s.half * .5]) {
      const g = new THREE.PlaneGeometry(5, 7), uv = g.attributes.uv, p = spot(s, r, 5.5);
      for (let k = 0; k < 4; k++) uv.setY(k, 1 - (i + 1 - uv.getY(k)) / 3);
      paint.push(g.rotateX(-PI / 2).rotateY(yaw + PI).translate(p.x, .012, p.z));
    }
    for (let k = 0; k <= i; k++) { const p = spot(s, 0, -k * 1.5); bars.push(new THREE.PlaneGeometry(s.half * 2 - 1, .6).rotateX(-PI / 2).rotateY(yaw).translate(p.x, .011, p.z)); }
    for (const dir of [-1, 1]) { const p = spot(s, (wallAt(s, dir) + 1) * dir); kit.box('steel', [.12, 3, .12], p.x, 1.5, p.z, p.yaw, 0x3b4049); kit.box('steel', [1.9, 1.9, .1], p.x, 2.7, p.z, p.yaw, 0x14161b); signs.add((['m150', 'm100', 'm50'] as const)[i], 1.75, 1.75, p.x - s.tangent.x * .08, 2.7, p.z - s.tangent.z * .08, p.yaw + PI, { gain: 2 }); }
  });
  const ink = (mask?: THREE.Texture) => new THREE.MeshStandardMaterial({ color: 0xd48a2e, emissive: 0x7a4408, emissiveIntensity: .55, roughness: .5, transparent: true, opacity: .86, depthWrite: false, alphaMap: mask ?? null, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  for (const [list, mask] of [[paint, marks], [bars, undefined]] as const) { const mesh = new THREE.Mesh(mergeAll([...list])!, ink(mask)); mesh.name = 'braking_marks'; mesh.renderOrder = 1; group.add(mesh); }
  // The start line, and a box for every car on the grid.
  return boards;
}

/** Sheds and billboards beside the straight and the sweeper, and the people parked along it. */
function roadside({ kit, lamps, glows, signs, taken, people, cars, walls }: Put): void {
  const rng = dice(9091);
  for (const side of [-1, 1]) for (let d = 176; d < 700; d += 38 + rng() * 14) {
    const s = sectionAt(d), { yaw, at } = frame(s), deep = 20 + rng() * 10, long = 26 + rng() * 8, r = side * (wallAt(s, side) + 21 + deep / 2), tall = 8 + rng() * 9, c = at(r, 0, 0);
    if (Math.abs(d - crossing.straight) < 46 || !onLand(c.x - 18, c.z - 18) || !onLand(c.x + 18, c.z + 18) || offRoad(c.x, c.z) < 20) continue;
    kit.box('concrete', [deep, tall, long], c.x, tall / 2, c.z, yaw, [0x4a4d55, 0x5a4b42, 0x3d4855, 0x525a5c][Math.floor(rng() * 4)]); kit.box('steel', [deep + .8, .7, long + .8], c.x, tall + .2, c.z, yaw, DARK);
    const front = r - side * (deep / 2 + .08), warm = rng() < .7;
    for (let a = -long / 2 + 3; a < long / 2 - 2; a += 5.4) {
      const door = rng() < .55;
      if (!door && walls.length < 40) { const q = at(front, 2.1, a + 1); walls.push({ x: q.x, y: q.y, z: q.z, yaw: yaw + side * PI / 2, w: 5, h: 3.2 }); }
      const p = at(front, door ? 2.2 : tall - 2, a + 1); if (door) { kit.box('steel', [.14, 4.4, 4.2], p.x, 2.2, p.z, yaw, 0x2b323c); const q = at(front - side * .12, 4.7, a + 1); kit.box('glow', [.1, .12, 1.4], q.x, q.y, q.z, yaw, warm ? 0xffb060 : 0x7fd0ff, 4); }
      for (let y = tall - 2; y > 5.6; y -= 3.1) if (rng() < .62) { const q = at(front, y, a + 1); kit.box('glow', [.1, 1.2, 3.4], q.x, q.y, q.z, yaw, rng() < .75 ? 0xffbf78 : 0x9fd8ff, .25 + rng() * .8); }
    }
    const l = at(front - side * 2.5, 5.2, 0); lamps.add(l.x, 5.6, l.z, warm ? WARM : COLD, 260); glows.halo(l.x + 0, 5, l.z, warm ? AMBER : CYAN, 3, .25);
    taken.add(c.x, c.z, Math.max(deep, long) * .62);
  }
  // Cars of those who came early, tail to the fence, with their owners beside them.
  const row = (from: number, to: number, side: number, out: number, every: number) => {
    for (let d = from; d < to; d += every + rng() * 1.6) {
      const s = sectionAt(d), p = spot(s, (wallAt(s, side) + out) * side);
      if (rng() < .16 || Math.abs(d - crossing.straight) < 14 || offRoad(p.x, p.z) < 3.4 || !taken.free(p.x, p.z, 2.4)) continue;
      cars.push({ x: p.x, z: p.z, yaw: p.yaw + side * PI / 2 + (rng() - .5) * .12, tint: new THREE.Color(COATS[Math.floor(rng() * COATS.length)]) });
      taken.add(p.x, p.z, 2.2);
      for (let k = 0; k < 2; k++) if (rng() < .75) { const q = spot(s, (wallAt(s, side) + 1.25 + rng() * .6) * side, 1.3 + k * .8 + rng() * .5); people.push({ x: q.x, y: 0, z: q.z, yaw: q.yaw + side * PI / 2 + (rng() - .5) * .9, mood: .7 }); }
    }
  };
  for (const side of [-1, 1]) { row(206, 372, side, 5.6, 4.4); row(430, 500, side, 5.6, 5); row(566, 660, side, 5.6, 6); }
  row(GARAGE.to + 12, 176, -1, 5.6, 5);
  // Round the outside of the hairpin, as close as they are let.
  for (let d = 742; d < 806; d += .8) { const s = sectionAt(d), side = s.bend > 0 ? 1 : -1; for (const back of [1.3, 2.3]) { if (rng() < .45) continue; const q = spot(s, (wallAt(s, side) + back + rng() * .4) * side, rng()); if (offRoad(q.x, q.z) > .9) people.push({ x: q.x, y: 0, z: q.z, yaw: q.yaw + side * PI / 2 + (rng() - .5) * .8, mood: .95 }); } }
  // Billboards, the cold light between the amber.
  const board = (d: number, side: number, out: number, sign: 'ad0' | 'ad1' | 'ad2' | 'ad3' | 'ad4', turn = .5, up = 5.2) => {
    const s = sectionAt(d), base = spot(s, (wallAt(s, side) + out) * side), y0 = onLand(base.x, base.z) ? 0 : 99;
    if (y0 || offRoad(base.x, base.z, 0) < 2 || zoneAt(d).tag === 'garage') return;
    const face = base.yaw + PI + side * -turn, W = 13, H = 6.5, x = base.x, z = base.z, sin = Math.sin(face), cos = Math.cos(face);
    for (const o of [-4, 4]) { kit.box('steel', [.5, up + H, .5], x + cos * o - sin * .4, (up + H) / 2, z - sin * o - cos * .4, face, 0x3b4049); taken.add(x + cos * o, z - sin * o, 1); }
    kit.box('steel', [W + .5, H + .5, .4], x - sin * .05, up + H / 2, z - cos * .05, face, 0x14161b);
    signs.add(sign, W, H, x + sin * .18, up + H / 2, z + cos * .18, face, { gain: 1.35 });
    for (const y of [-.32, H + .32]) kit.box('glow', [W + .6, .1, .1], x + sin * .2, up + y, z + cos * .2, face, CYAN, 3);
    lamps.add(x + sin * 6, up + 3, z + cos * 6, COLD, 230); glows.halo(x + sin * 1.5, up + H / 2, z + cos * 1.5, CYAN, 17, .07);
  };
  board(246, 1, 11, 'ad2'); board(338, -1, 11, 'ad0'); board(474, 1, 12, 'ad3'); board(628, -1, 12, 'ad1'); board(706, 1, 9, 'ad4', .2); board(2560, 1, 9, 'ad3', .4, 7); board(2690, 1, 9, 'ad2', .4); board(2800, 1, 9, 'ad0', .4); board(2920, 1, 9, 'ad4', .4); board(1380, 1, 8, 'ad1', .4);
}

export function buildLandmarks(put: Omit<Put, 'signs'>) {
  const signs = new Signs(), group = new THREE.Group(), all = { ...put, signs };
  garage(all); gantries(all);
  const shed = warehouseBay(all);
  bridge(all);
  const boards = guidance(all, group);
  roadside(all);
  void length;
  return { group, signs: signs.finish(), boards, shed };
}
