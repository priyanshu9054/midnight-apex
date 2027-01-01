import * as THREE from 'three';
import type { Spectator } from '../Crowd';
import type { ParkingSpot } from '../parked';
import { cable, Clutter, CLOTH, COATS, DRINKS, DRUMS, hanging, type Thing } from '../clutter';
import type { Leak, Seep } from '../drips';
import { Graffiti, type Wall } from '../graffiti';
import { HALL } from './hall';
import { dice, type Kit } from './kit';
import { offRoad, sectionAt, spot, wallAt } from './layout';
import { onLand } from './harbor';
import type { Taken } from './props';

/**
 * Signs of life in Harbor Eight. The garage is a working car park that racers have borrowed for the night: someone is
 * changing tyres in one stall, bikes stand in another, the roof leaks, and no two columns carry the same things.
 */

const PI = Math.PI, v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
type Scene = 'pit' | 'bikes' | 'den' | 'sound' | 'store' | 'rubbish';
/** Stalls that hold something other than a show car: which bay, which side, and which half of it. */
const SCENES: [number, 1 | -1, 1 | -1, Scene][] = [
  [8, 1, -1, 'pit'], [9, 1, 1, 'bikes'], [10, 1, -1, 'store'], [6, 1, 1, 'den'], [3, 1, -1, 'rubbish'], [1, 1, 1, 'bikes'],
  [8, -1, -1, 'sound'], [7, -1, 1, 'bikes'], [10, -1, 1, 'den'], [5, -1, -1, 'pit'], [2, -1, 1, 'store'], [0, -1, -1, 'rubbish'],
];
export const stallTaken = (bay: number, side: number, half: number): boolean => SCENES.some(([k, e, o]) => k === bay && e === side && o === half);

export interface Shed { at: (right: number, y: number, ahead: number) => THREE.Vector3; yaw: number; left: number; right: number; half: number; door: number }
interface Put { kit: Kit; taken: Taken; people: Spectator[]; cars: ParkingSpot[]; walls: Wall[]; shed?: Shed }

export function liveIn({ kit, taken, people, cars, walls, shed }: Put) {
  const things = new Clutter(), paint = new Graffiti(), leaks: Leak[] = [], seeps: Seep[] = [], bulbs: THREE.Vector3[] = [], rng = dice(1188);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)], between = (a: number, b: number) => a + rng() * (b - a);
  const wire = (points: THREE.Vector3[], colour: number, r = .011) => kit.add('steel', cable(points, r), colour);

  // ---------------------------------------------------------------- the garage, in metres right, up and ahead of its middle
  const s = Math.sin(HALL.yaw), c = Math.cos(HALL.yaw), at = (r: number, y: number, a: number) => v3(HALL.x - r * c + a * s, y, HALL.z + r * s + a * c);
  const put = (thing: Thing, r: number, y: number, a: number, turn: number, tint?: THREE.ColorRepresentation, more?: { size?: number; pitch?: number; roll?: number }) => { const p = at(r, y, a); things.put(thing, p.x, p.y, p.z, HALL.yaw + turn, tint, more); };
  const mark = (print: { piece: number } | { tag: number }, r: number, y: number, a: number, turn: number, wide: number, roll = 0, off = .004) => { const p = at(r, y, a); paint.add(print, { x: p.x, y: p.y, z: p.z, yaw: HALL.yaw + turn }, wide, roll, off); };
  const litter = (r: number, a: number, spread: number, n: number) => {
    for (let k = 0; k < n; k++) put(pick(['cup', 'cup_fallen', 'can', 'can_crushed', 'can_crushed', 'bottle', 'bag', 'papers'] as const), r + (rng() - .5) * spread, 0, a + (rng() - .5) * spread, rng() * 6.3, pick(DRINKS));
  };

  for (const [bay, e, half, scene] of SCENES) {
    const a0 = -HALL.half + (bay + .5) * HALL.pitch + half * 1.95, face = e * PI / 2;
    // Out from the road, along it, and turned from facing the road.
    const set = (thing: Thing, out: number, along: number, turn = 0, tint?: THREE.ColorRepresentation, y = 0, more?: { size?: number; pitch?: number; roll?: number }) => put(thing, e * (19.6 + out), y, a0 + along, face + turn, tint, more);
    if (scene === 'pit') {
      set('chest', 2.7, -.75, .15); set('tyres', 3.1, .55); set('tyres', 2.9, 1.28, 1); set('tyre', 1.0, 1.35, 0); set('wheel', 2.35, 1.0, .1); set('wheel', 2.42, .45, -.15);
      set('jack', -.6, .3, 1.9); set('stands', -.1, -.9, .4); set('toolbox', .55, -.45, .6); set('worklight', 1.3, -1.45, -.5); set('drum', 3.3, -1.6, 0, pick(DRUMS)); set('jerry', .9, -1.0, .8, 0xa81c12); set('jerry', 1.05, -.72, 1.4, 0x2c4a2a); set('carton_open', .2, 1.3, .3); litter(e * 20, a0, 2.6, 5);
    } else if (scene === 'bikes') {
      for (let k = 0; k < 3; k++) set(k === 1 ? 'roadster' : 'sportbike', between(-.3, .3), -1.15 + k * 1.15, between(-.16, .16), COATS[(bay * 3 + k) % COATS.length]);
      set('toolbox', 1.7, .5, 1.1); set('can', 1.5, .2, 0, pick(DRINKS));
    } else if (scene === 'den') {
      set('cable_drum', .3, 0); for (const [out, along, turn] of [[-.9, -.5, 2.5], [1.3, -.75, .7], [1.3, .85, -.5]]) set('chair', out, along, turn, pick(CLOTH));
      set('cooler', -.5, 1.25, .5, 0xb4202a); set('bag', .25, -.2, 1, 0xffffff, .57); set('carton', 2.9, -1.2, .2); set('sack', 3.0, 1.3, 1); litter(e * 20, a0, 2.8, 9);
    } else if (scene === 'sound') {
      set('generator', 2.4, .9, .3, 0xb8281a); set('speaker', -1.9, -1.25, .08); set('speaker', -1.9, 1.25, -.08); set('cooler', .1, .1, .2, 0x1c5aa8); set('chair', .7, -1.1, .2, pick(CLOTH)); set('chair', .9, 1.0, -.3, pick(CLOTH)); set('jerry', 2.6, .2, .5, 0xa81c12); set('worklight', .2, 1.75, .3);
      for (const along of [-1.0, 1.1]) wire([at(e * 21.9, .02, a0 + .75), at(e * 21.2, .02, a0 + .5 * along), at(e * 19.6, .02, a0 + along * 1.4), at(e * 18.4, .02, a0 + along * 1.35), at(e * 18.05, .05, a0 + along * 1.25)], 0xc24a10);
      litter(e * 19.4, a0, 2.6, 7);
    } else if (scene === 'store') {
      for (let k = 0; k < 4; k++) set('pallet', 2.4, -.9, between(-.05, .05), undefined, k * .145);
      set('pallet', .5, -.8, .1); for (const [o, l, y] of [[.25, -1.05, .146], [.68, -1.02, .146], [.3, -.58, .146], [.48, -.85, .466]]) set('carton', o, l, between(-.12, .12), undefined, y);
      [[2.6, .55], [3.2, .9], [2.7, 1.25], [2.0, 1.1]].forEach(([o, l], i) => set('drum', o, l, rng() * 6, DRUMS[(bay + i * 2) % DRUMS.length])); set('carton_open', -.5, .6, .5); set('bucket', 1.5, .35, 1);
    } else {
      set('bin', 3.1, -1.0, .05, 0x1f5a34); set('bin', 3.0, -.2, -.1, 0x2a4f8c); for (const [o, l] of [[2.4, .7], [2.9, 1.15], [2.1, 1.35], [1.9, .25]]) set('sack', o, l, rng() * 6, undefined, 0, { size: between(.85, 1.15) });
      set('carton', 1.3, -.9, .7); set('carton_open', 1.0, .9, 2); set('pallet', 3.55, -1.9, 0, undefined, .58, { pitch: -1.28 }); set('tyre', 1.0, -.2, 0); litter(e * 20.6, a0, 3, 12);
    }
  }

  // Columns: what hangs on each of them is drawn by lot, but never the same as on the one before it.
  let before = -1;
  for (let k = 0; k <= HALL.bays; k++) for (const e of [-1, 1]) {
    const a = -HALL.half + k * HALL.pitch, front = a - .394, r = e * HALL.inner;
    let n = Math.floor(rng() * 6);
    if (n === before) n = (n + 1) % 6;
    before = n;
    if (n === 0 || n === 5) { put('extinguisher', r - e * .19, 1.0, front, PI); put('extinguisher_sign', r - e * .19, 1.92, front, PI); }
    else if (n === 1) {
      put('junction_open', r - e * .16, 1.72, front, PI);
      // Somebody took power from it: a lead goes up to the tray and another comes down to the floor.
      wire([at(r - e * .1, 1.62, front - .1), at(r - e * .25, 1.1, front - .16), at(r - e * .34, .3, front - .2), at(r - e * .2, .015, front - .5), at(r + e * .9, .015, front - .9)], 0xc24a10);
      if (e > 0) wire(hanging(at(r - .2, 2.0, front - .04), at(7.5, 5.27, front - 1.3), .7), 0x0b0b0d, .014);
    } else if (n === 2) mark({ tag: Math.floor(rng() * 8) }, r - e * .02, 1.86, front, PI, .74, between(-.12, .1));
    else if (n === 3) { put('junction', r - e * .17, 1.75, front, PI); mark({ tag: Math.floor(rng() * 8) }, r, 3.12, front, PI, .70, between(-.1, .1)); }
    else { mark({ tag: Math.floor(rng() * 8) }, r - e * .05, 1.72, front, PI, .6, .12); mark({ tag: Math.floor(rng() * 8) }, r + e * .04, 3.2, front, PI, .66, -.08); }
    if ((k + (e > 0 ? 1 : 0)) % 3 === 0) put('camera', r - e * .2, 4.45, front, PI);
    // The far row: paint low down, fittings the other way about.
    const q = e * HALL.outer;
    if (rng() < .55) mark({ tag: Math.floor(rng() * 8) }, q, 1.9 + rng() * .5, front, PI, .72, between(-.15, .15)); else if (rng() < .5) put('junction', q + e * .1, 1.6, front, PI); else { put('extinguisher', q, .95, front, PI); put('extinguisher_sign', q, 1.9, front, PI); }
    if (rng() < .3) put(pick(['sack', 'carton', 'tyre', 'bucket'] as const), q - e * .1, 0, a + .78, rng() * 6);
    if (rng() < .22) put(pick(['carton', 'sack', 'jerry'] as const), r + e * .75, 0, a + between(-.2, .2), rng() * 6, 0x9c2a18);
  }

  // The closed wall.
  const wall = HALL.side - .002, W = (thing: Thing, y: number, a: number, more?: { size?: number }) => put(thing, wall, y, a, PI / 2, undefined, more);
  for (let k = 0; k < HALL.bays; k++) {
    const a = -HALL.half + k * HALL.pitch;
    if ([1, 4, 6, 8, 9, 11].includes(k)) W('fan', 4.35, a + 1.45, { size: 1.15 });
    if ([2, 7].includes(k)) W('junction_open', 1.62, a + 4.72);
    if ([0, 3, 5, 8, 10].includes(k)) { W('extinguisher', .9, a + 2.05); W('extinguisher_sign', 1.85, a + 2.05); }
    if ([5, 10].includes(k)) W('vent', 1.0, a + 3.3);
    if (k % 4 === 2) put('camera', wall - .5, 4.9, a - .46, PI);
    const piece = [1, undefined, 3, 0, undefined, 5, 2, 4, undefined, 0, 3, 1][k];
    if (piece !== undefined) mark({ piece }, wall, 2.78, a + 3.35, PI / 2, 3.35, between(-.03, .03), .003);
    for (let i = 0; i < 2; i++) if (rng() < .6) mark({ tag: Math.floor(rng() * 8) }, wall, 1.2 + rng() * .5, a + 2.6 + i * 1.6 + rng() * .5, PI / 2, .9, between(-.2, .15), .005);
    if ([1, 4, 7, 9].includes(k)) { const p = at(wall, 5.3, a + 7.25); seeps.push({ x: p.x, y: p.y, z: p.z, yaw: HALL.yaw + PI / 2, w: 1.1, h: 5.1 }); }
    for (const e of [-1, 1]) {
      put('drain', e * 13.4, .004, a + 2.1, rng() < .5 ? 0 : PI / 2);
      litter(e * between(10.6, 15.6), a + rng() * HALL.pitch, 3.2, 4);
      // Blown up against the foot of the barrier, on the road side.
      if (rng() < .6) put(pick(['can_crushed', 'cup_fallen', 'papers', 'bag'] as const), e * between(8.75, 9.2), .006, a + rng() * HALL.pitch, rng() * 6, pick(DRINKS));
    }
    if (k % 3 === 1) { const p = at(-3.1, HALL.top - .30, a + 3.4); things.put('dome', p.x, p.y, p.z, HALL.yaw); }
  }

  // Where the roof leaks. Two buckets have been put out; the rest falls on the road.
  for (const [r, a, every, bucket] of [[3.4, 9.3, 1.1], [-6.7, 5.4, .7], [-2.1, 19, 1.5], [7.4, 14.2, .55], [12.4, 12.4, .8, 1], [-12.7, 17.2, .6, 1], [5.9, -8.6, .9], [-4.3, -20, 1.2], [1.4, 32.5, 1.0], [-7.6, 29, .5], [14.5, 27, .7], [-15, -6, .9], [6.5, -30, .8], [-5.6, 40, .6]] as [number, number, number, number?][]) {
    const p = at(r, HALL.top - .32, a);
    leaks.push({ x: p.x, y: p.y, z: p.z, floor: bucket ? .2 : .012, every });
    if (bucket) put('bucket', r, 0, a, 1);
  }

  // Brought for the night: strings of bulbs from column to column, and the desk where times are kept.
  for (let k = 3; k < 11; k++) for (const e of [-1, 1]) {
    const a = -HALL.half + k * HALL.pitch, line = hanging(at(e * 10.30, 4.62, a), at(e * 10.30, 4.62, a + HALL.pitch), .5 + rng() * .18, 14);
    wire(line, 0x0c0c0e, .009);
    line.forEach((p, i) => { if (i % 14) bulbs.push(p.clone().setY(p.y - .055)); });
    if (k % 2 === 0) { const over = hanging(at(e * 11.15, 4.5, a), at(e * 17.55, 4.5, a), .75, 11); wire(over, 0x0c0c0e, .009); over.forEach((p, i) => { if (i % 11) bulbs.push(p.clone().setY(p.y - .055)); }); }
  }
  put('desk', -11.1, 0, 3.4, PI / 2); put('chair', -12.05, 0, 3.55, -PI / 2, CLOTH[0]); put('speaker', -10.55, 0, 5.9, -PI / 2 + .25); put('speaker', 10.55, 0, 6.3, PI / 2 - .25); put('worklight', -10.7, 0, 1.55, -PI / 2 + .5); put('worklight', 10.7, 0, 12.6, PI / 2 + .6); put('generator', 11.2, 0, 13.9, .2, 0xc49a16);
  // Loops that have come out of the tray over the road.
  for (const a of [-22, -6.5, 4.4, 12.8, 24.5, 36]) for (let i = 0; i < 3; i++) wire(hanging(at(7.25 + i * .16, 5.28, a + i * .3), at(7.3 + i * .12, 5.28, a + 1.3 + rng() * 1.5), .25 + rng() * .75), [0x0b0b0d, 0x5c1410, 0x10131a][i], .010 + rng() * .006);
  for (const e of [-1, 1]) for (const a of [-HALL.half - .12, HALL.half + .12]) put('camera', e * 9.9, 4.9, a, a < 0 ? PI : 0);

  // ---------------------------------------------------------------- along the straight
  for (const car of cars) {
    if (Math.hypot(car.x - HALL.x, car.z - HALL.z) < HALL.half + 9 || rng() > .5) continue;
    // Ahead of its nose, a little to one side.
    const side = rng() < .5 ? 1 : -1, near = (ahead: number, aside: number) => ({ x: car.x + Math.sin(car.yaw) * ahead + Math.cos(car.yaw) * aside * side, z: car.z + Math.cos(car.yaw) * ahead - Math.sin(car.yaw) * aside * side });
    const drop = (thing: Thing, ahead: number, aside: number, turn: number, tint?: THREE.ColorRepresentation) => { const p = near(ahead, aside); if (offRoad(p.x, p.z) > .9) things.put(thing, p.x, 0, p.z, car.yaw + turn, tint); };
    const n = Math.floor(rng() * 4);
    if (n === 0) { drop('chair', 1.7, 1.55, .2, pick(CLOTH)); drop('cooler', 1.5, 2.15, .4, pick([0xb4202a, 0x1c5aa8, 0x2c6b3a])); drop('can', 1.9, 2.0, 0, pick(DRINKS)); }
    else if (n === 1) { drop('toolbox', 1.3, 1.5, .5); drop('wheel', -.4, 1.45, -PI / 2); drop('jack', .5, 1.6, 2.6); }
    else if (n === 2) { drop('jerry', 1.4, 1.5, .4, 0xa81c12); drop('carton', .7, 1.55, .2); drop('bag', 2.0, 1.3, 1); }
    else { drop('tyre', .8, 1.65, 0); drop('cup', 1.8, 1.4, 0, pick(DRINKS)); drop('bottle', 2.1, 1.7, rng() * 6, pick(DRINKS)); }
  }
  for (const side of [-1, 1]) for (let d = 118; d < 690; d += between(7, 15)) {
    const q = sectionAt(d), p = spot(q, (wallAt(q, side) + 4.4) * side), yaw = p.yaw + side * PI / 2;
    if (!onLand(p.x, p.z) || offRoad(p.x, p.z) < 3.2 || !taken.free(p.x, p.z, 1.7)) continue;
    const row = (o: number) => ({ x: p.x + Math.cos(yaw) * o, z: p.z - Math.sin(yaw) * o }), n = Math.floor(rng() * 5);
    if (n < 2) for (const o of [-.6, .6]) { const b = row(o); things.put(rng() < .5 ? 'sportbike' : 'roadster', b.x, 0, b.z, yaw + between(-.15, .15), pick(COATS)); }
    else if (n === 2) { for (const [o, t] of [[-.9, 'generator'], [.2, 'worklight'], [1.2, 'speaker']] as const) { const b = row(o); things.put(t, b.x, 0, b.z, yaw + between(-.2, .2), 0xb8281a); } }
    else if (n === 3) { for (const o of [-.5, .2]) { const b = row(o); things.put('tyres', b.x, 0, b.z, rng() * 6); } const b = row(1.1); things.put('drum', b.x, 0, b.z, 0, pick(DRUMS)); }
    else { const b = row(0); things.put('pallet', b.x, 0, b.z, yaw); for (const o of [-.28, .25]) { const k = row(o); things.put('carton', k.x, .146, k.z, yaw + between(-.2, .2)); } const k = row(1.2); things.put('bin', k.x, 0, k.z, yaw, 0x1f5a34); }
    taken.add(p.x, p.z, 1.5);
  }

  // ---------------------------------------------------------------- the dockyard: what stands between the barrier and the stacks
  for (const side of [-1, 1]) for (let d = 815; d < 1290; d += between(8, 19)) {
    const q = sectionAt(d), group = Math.floor(rng() * 5), items: [Thing, number, number, number][] = group === 0 ? [['drum', 2.2, 0, 0], ['drum', 2.3, .7, 0], ['drum', 1.7, .38, 0]] : group === 1 ? [['pallet', 2.0, 0, 0], ['carton', 1.9, -.2, .146], ['carton', 2.0, .25, .146]] : group === 2 ? [['tyres', 1.9, 0, 0], ['tyres', 2.1, .75, 0], ['tyre', 1.6, -.8, 0]] : group === 3 ? [['bin', 2.2, 0, 0], ['sack', 1.9, .7, 0], ['sack', 2.3, 1.2, 0]] : [['cable_drum', 2.1, 0, 0], ['carton_open', 1.9, .9, 0]];
    for (const [thing, out, along, y] of items) { const p = spot(q, (wallAt(q, side) + out) * side, along); if (Math.abs(p.y) < .2 && onLand(p.x, p.z) && offRoad(p.x, p.z) > 1.1 && taken.free(p.x, p.z, .35)) things.put(thing, p.x, p.y + y, p.z, p.yaw + side * PI / 2 + between(-.2, .2), thing === 'bin' ? 0x2a4f8c : pick(DRUMS)); }
  }

  // ---------------------------------------------------------------- the warehouse
  if (shed) {
    const inside = (thing: Thing, r: number, y: number, a: number, turn: number, tint?: THREE.ColorRepresentation) => { const p = shed.at(r, y, a); things.put(thing, p.x, p.y, p.z, shed.yaw + turn, tint); };
    for (const [dir, w] of [[-1, shed.left], [1, shed.right]] as const) {
      for (const e of [-1, 1]) {
        const a = e * (shed.half - .27), look = e > 0 ? PI : 0;
        inside('extinguisher', dir * (shed.door + .75), 1.0, a, look); inside('extinguisher_sign', dir * (shed.door + .75), 1.95, a, look);
        if (w > shed.door + 1.8) { inside(e * dir > 0 ? 'junction_open' : 'junction', dir * (shed.door + 1.45), 1.7, a, look); inside('fan', dir * (shed.door + 1.4), 6.9, e * (shed.half + .27), look + PI); }
        inside('camera', dir * (shed.door + .3), 4.6, e * (shed.half + .27), look + PI);
      }
      if (w < 9.5) continue;
      const line: Thing[] = ['chest', 'drum', 'pallet', 'tyres', 'stands', 'drum', 'cable_drum', 'toolbox', 'bin', 'pallet', 'tyres', 'chest'];
      line.forEach((thing, i) => { const a = -shed.half + 3.4 + i * (shed.half * 2 - 6.5) / line.length + rng(), r = dir * (w - 3.35); inside(thing, r, 0, a, dir * PI / 2 + between(-.2, .2), pick(DRUMS)); if (thing === 'pallet') for (const o of [-.28, .24]) inside('carton', r, .146, a + o, dir * PI / 2 + between(-.15, .15)); });
    }
  }

  // ---------------------------------------------------------------- paint on whatever is flat and faces the road
  walls.forEach((w, i) => {
    const wide = Math.min(w.w * .78, w.h * 1.5, 6.5);
    if (wide < 1.4) return;
    paint.add({ piece: i * 5 + Math.floor(rng() * 2) }, { ...w, y: w.y }, wide, between(-.04, .04), .012);
    if (rng() < .6) { const o = (rng() < .5 ? -1 : 1) * w.w * .36; paint.add({ tag: Math.floor(rng() * 8) }, { x: w.x + Math.cos(w.yaw) * o, y: w.y - w.h * .28, z: w.z - Math.sin(w.yaw) * o, yaw: w.yaw }, 1.3, between(-.2, .2), .016); }
  });

  // Nobody stands with a foot in a toolbox.
  for (let i = people.length - 1; i >= 0; i--) if (!things.clear(people[i].x, people[i].z)) people.splice(i, 1);
  return { things, paint, leaks, seeps, bulbs };
}
