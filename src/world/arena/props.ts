import { GARAGE } from './hall';
import * as THREE from 'three';
import { containerGeometry, containerPaint, LONG, SHORT } from '../dockyard';
import { mergeAll } from '../roadkit';
import { AMBER, CYAN, dice, type Kit, type Lamps } from './kit';
import { onLand, ship } from './harbor';
import type { Glows } from './lights';
import { bends, branch, crossing, island, leaves, length, offRoad, rejoins, sectionAt, sections, spot, warehouse, branchAt, wallAt, zoneAt, step, COUNT, type Section } from './layout';
import { onDeck } from './road';
import type { Wall } from '../graffiti';

/** What stands beside the road: lamp posts, fences, stacked containers, cranes and floodlights. */

/** Light as it falls on things: paler than the lamp itself. */
export const WARM = 0xffa557, COLD = 0x59c2ff;

/** Places that are already taken, as circles. */
export class Taken {
  private readonly list: [number, number, number][] = [];
  add(x: number, z: number, r: number): void { this.list.push([x, z, r]); }
  free(x: number, z: number, r: number): boolean { return this.list.every(([a, b, c]) => (a - x) ** 2 + (b - z) ** 2 > (c + r) ** 2); }
}

/** The garage covers this much of the lap; it has lamps of its own. */
export { GARAGE } from './hall';

// ---------------------------------------------------------------- lamp posts

function postGeometry(tall: number, arm: number) {
  const pole = new THREE.CylinderGeometry(.075, .15, tall - .5, 8).translate(0, (tall - .5) / 2, 0);
  const foot = new THREE.CylinderGeometry(.24, .28, .5, 8).translate(0, .25, 0);
  const bow = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, tall - .55, 0), new THREE.Vector3(0, tall + .25, 0), new THREE.Vector3(arm, tall + .12, 0)), 8, .055, 6);
  const head = new THREE.BoxGeometry(1.15, .17, .42).translate(arm + .3, tall + .1, 0);
  const steel = mergeAll([pole, foot, bow, head].map(g => { g.deleteAttribute('uv'); return g.toNonIndexed(); }))!;
  const lens = new THREE.BoxGeometry(.95, .07, .34).translate(arm + .32, tall - .01, 0);
  return { steel, lens };
}

export function lampPosts(lamps: Lamps, glows: Glows, taken: Taken): THREE.Group {
  const group = new THREE.Group(), high: THREE.Matrix4[] = [], low: THREE.Matrix4[] = [], m = new THREE.Matrix4();
  group.name = 'lamp_posts';
  const TALL = 9.4, ARM = 3.1, DECK_TALL = 7.6;
  const put = (s: Section, side: number, aside: number, deck: boolean) => {
    const p = spot(s, aside * side), tall = deck ? DECK_TALL : TALL;
    // The arm reaches back over the road; local +X is the driver's left.
    const turn = p.yaw + (side > 0 ? 0 : Math.PI);
    (deck ? low : high).push(m.clone().makeRotationY(turn).setPosition(p.x, p.y, p.z));
    const head = spot(s, (aside - ARM - .3) * side);
    lamps.add(head.x, p.y + tall, head.z, WARM, deck ? 250 : 330, true);
    glows.halo(head.x, p.y + tall - .05, head.z, AMBER, 3.4, .5);
    taken.add(p.x, p.z, .5);
  };
  let next = GARAGE.to + 10, side = 1;
  for (const s of sections) {
    const d = s.distance;
    if (d < next || d > length - 6) continue;
    const bend = Math.abs(s.bend) > 1 / 200, deck = onDeck(s), high = s.pos.y > .4;
    next = d + (bend ? 15 : 27);
    side = -side;
    // Not under the bridge, and not where the shortcut opens.
    if (zoneAt(d).tag === 'drag_straight' && Math.abs(d - crossing.straight) < 16) continue;
    // On a tight bend the outside is lit, where the eye goes.
    if (Math.abs(s.bend) > 1 / 60) side = s.bend > 0 ? 1 : -1;
    for (const way of [side, -side]) {
      const aside = wallAt(s, way) + (high ? .34 : 1.25), p = spot(s, aside * way);
      if (!high && (offRoad(p.x, p.z, p.y) < .8 || !taken.free(p.x, p.z, .6))) continue;
      put(s, way, aside, deck);
      break;
    }
  }
  // Two more on the divider, and low ones through the shortcut outside the warehouse.
  for (const d of [island.from + 14, island.to - 12]) put(sectionAt(d), 1, 0, false);
  for (const [i, s] of branch.entries()) {
    const d = s.distance;
    if (i % 8 !== 4 || (d > warehouse.from - 5 && d < warehouse.to + 5)) continue;
    const way = i % 16 === 4 ? 1 : -1, aside = wallAt(s, way) + 1.1, p = spot(s, aside * way);
    if (offRoad(p.x, p.z) > .7) put(s, way, aside, false);
  }
  for (const [list, tall] of [[high, TALL], [low, DECK_TALL]] as const) {
    const { steel, lens } = postGeometry(tall, ARM);
    const posts = new THREE.InstancedMesh(steel, lamps.light(new THREE.MeshStandardMaterial({ color: 0x3a3f49, roughness: .55, metalness: .5 })), list.length);
    const glass = new THREE.InstancedMesh(lens, new THREE.MeshBasicMaterial({ color: new THREE.Color(AMBER).multiplyScalar(5) }), list.length);
    list.forEach((at, i) => { posts.setMatrixAt(i, at); glass.setMatrixAt(i, at); });
    glass.layers.enable(1); posts.layers.enable(1);
    posts.computeBoundingSphere(); glass.computeBoundingSphere();
    group.add(posts, glass);
  }
  return group;
}

// ---------------------------------------------------------------- fence

/** Chain-link behind the barriers on level ground. */
export function fence(kit: Kit): THREE.Mesh {
  const at: number[] = [], uv: number[] = [], TOP = 2.7, OUT = 2.1;
  for (const side of [1, -1]) for (let i = 0; i < COUNT; i++) {
    const s = sections[i], t = sections[(i + 1) % COUNT], tag = zoneAt(s.distance).tag;
    if (tag !== 'drag_straight' && tag !== 'dockyard' && !(tag === 'garage' && s.distance > GARAGE.to + 4)) continue;
    const p = spot(s, (wallAt(s, side) + OUT) * side), q = spot(t, (wallAt(t, side) + OUT) * side);
    if (offRoad(p.x, p.z, 0) < 1.6 || offRoad(q.x, q.z, 0) < 1.6) continue;
    const a = s.distance, b = a + step;
    at.push(p.x, 0, p.z, q.x, 0, q.z, q.x, TOP, q.z, p.x, 0, p.z, q.x, TOP, q.z, p.x, TOP, p.z);
    uv.push(a, 0, b, 0, b, TOP, a, 0, b, TOP, a, TOP);
    if (i % 2 === 0) kit.box('steel', [.07, TOP + .1, .07], p.x, TOP / 2, p.z, p.yaw, 0x5c636e);
    kit.beam('steel', new THREE.Vector3(p.x, TOP, p.z), new THREE.Vector3(q.x, TOP, q.z), .05, .05, 0x6b727e);
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  c.strokeStyle = '#fff'; c.lineWidth = 7;
  for (let k = -128; k < 256; k += 32) { c.beginPath(); c.moveTo(k, 0); c.lineTo(k + 128, 128); c.moveTo(k + 128, 0); c.lineTo(k, 128); c.stroke(); }
  const wire = new THREE.CanvasTexture(canvas);
  wire.wrapS = wire.wrapT = THREE.RepeatWrapping; wire.repeat.set(2.6, 2.6); wire.anisotropy = 4;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x59524c, alphaMap: wire, transparent: true, opacity: .8, depthWrite: false, side: THREE.DoubleSide }));
  mesh.name = 'fence';
  return mesh;
}

// ---------------------------------------------------------------- containers

interface Box { x: number; y: number; z: number; yaw: number; long: boolean; tint: THREE.Color }
const PAINT = [0x9c3326, 0x1d5f6b, 0x234a85, 0xb5641c, 0x4f5660, 0x2c6b4a, 0x7a2f3e, 0x8a8f96, 0x1b4f9c, 0xa33b22, 0xc07a24];

/** Are all four corners of a box, and its middle, clear of every road by `room` metres? */
function clear(x: number, z: number, yaw: number, long: number, wide: number, room: number): boolean {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  for (const a of [-.5, 0, .5]) for (const b of [-.5, .5]) {
    const u = a * long, v = b * wide, px = x + u * cos + v * sin, pz = z - u * sin + v * cos;
    if (offRoad(px, pz) < room || !onLand(px, pz)) return false;
  }
  return true;
}

/** Metres to the nearest stretch of road, near enough. */
function toRoad(x: number, z: number): number {
  let least = Infinity;
  for (let i = 0; i < COUNT; i += 4) least = Math.min(least, (sections[i].pos.x - x) ** 2 + (sections[i].pos.z - z) ** 2);
  return Math.sqrt(least);
}

export function containers(kit: Kit, lamps: Lamps, taken: Taken, walls: Wall[]): { group: THREE.Group; count: number } {
  const rng = dice(2024), paint = dice(17), boxes: Box[] = [], tint = () => new THREE.Color(PAINT[Math.floor(rng() * PAINT.length)]);
  const stack = (x: number, z: number, yaw: number, long: boolean, tall: number, base = 0) => {
    for (let k = 0; k < tall; k++) boxes.push({ x: x + (rng() - .5) * .12, y: base + k * LONG.h, z: z + (rng() - .5) * .08, yaw: yaw + (rng() - .5) * .008, long, tint: tint() });
  };
  // Along both sides of the dockyard, end to end, so that the road runs between coloured walls.
  for (const side of [1, -1]) {
    let next = 724;
    for (const s of sections) {
      const d = s.distance;
      if (d < next || d > 1292) continue;
      next = d + 2;
      const long = rng() < .7 && Math.abs(s.bend) < 1 / 45, size = long ? LONG : SHORT, aside = (wallAt(s, side) + 4.6 + rng() * .5) * side, p = spot(s, aside, size.l / 2), yaw = p.yaw + Math.PI / 2;
      if (rng() < .1 || !clear(p.x, p.z, yaw, size.l, size.w, 1.9) || !taken.free(p.x, p.z, size.l * .36)) continue;
      const tall = 2 + Math.floor(rng() * 2);
      stack(p.x, p.z, yaw, long, tall);
      if (long && paint() < .34) { const o = side * (size.w / 2 + .07); walls.push({ x: p.x + Math.cos(p.yaw) * o, y: 1.34, z: p.z - Math.sin(p.yaw) * o, yaw: p.yaw + side * Math.PI / 2, w: size.l, h: 2.5 }); }
      for (const u of [-.3, 0, .3]) { const q = spot(s, aside, size.l * (.5 + u)); taken.add(q.x, q.z, 1.5); }
      next = d + size.l + .5;
    }
  }
  // The terminal itself: blocks of stacks on a grid, with lanes between them and the circuit cut through.
  for (let bx = 168; bx < 505; bx += 33) for (let bz = 128; bz < 448; bz += 24) for (let i = 0; i < 2; i++) for (let j = 0; j < 6; j++) {
    const x = bx + i * 12.7 + 6.3, z = bz + j * 2.62;
    if (x > 486 || rng() < .12 || toRoad(x, z) > 95 || !clear(x, z, 0, LONG.l, LONG.w, 3.4) || !taken.free(x - 4, z, 1.6) || !taken.free(x + 4, z, 1.6) || !taken.free(x, z, 1.6)) continue;
    stack(x, z, 0, true, 1 + Math.floor(rng() * 3) + (toRoad(x, z) > 48 ? 1 : 0));
    taken.add(x - 4, z, 1.2); taken.add(x, z, 1.2); taken.add(x + 4, z, 1.2);
  }
  // Two ships alongside.
  for (const b of [...ship(kit, 548, 230, 0, 330, 40), ...ship(kit, -222, -160, Math.PI, 150, 22).map(b => b)]) boxes.push({ ...b, long: true, tint: tint() });
  const group = new THREE.Group();
  group.name = 'containers';
  const map = containerPaint(), material = lamps.light(new THREE.MeshStandardMaterial({ map, roughness: .5, metalness: .25, envMapIntensity: .55 }), undefined, 'container');
  const blocks = new Map<string, Box[]>();
  for (const b of boxes) { const k = `${b.long},${Math.floor(b.x / 130)},${Math.floor(b.z / 130)}`; const held = blocks.get(k); if (held) held.push(b); else blocks.set(k, [b]); }
  const shapes = { true: containerGeometry(LONG), false: containerGeometry(SHORT) }, m = new THREE.Matrix4();
  for (const list of blocks.values()) {
    const mesh = new THREE.InstancedMesh(shapes[`${list[0].long}`], material, list.length);
    list.forEach((b, i) => { mesh.setMatrixAt(i, m.makeRotationY(b.yaw).setPosition(b.x, b.y, b.z)); mesh.setColorAt(i, b.tint); });
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    mesh.layers.enable(1);
    group.add(mesh);
  }
  return { group, count: boxes.length };
}

// ---------------------------------------------------------------- cranes and floodlights

/** Ship-to-shore cranes along the east quay, booms out over the ship. */
export function cranes(kit: Kit, lamps: Lamps, glows: Glows, taken: Taken): void {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const crane = (x: number, z: number, color: number, raised: boolean) => {
    const W = 18, D = 15, H = 34, box = (size: [number, number, number], a: number, y: number, b: number, c = color) => kit.box('steel', size, x + a, y, z + b, 0, c);
    for (const a of [-W / 2, W / 2]) for (const b of [-D / 2, D / 2]) { box([1.5, H, 1.5], a, H / 2, b); box([2.6, 1.5, 5.4], a, .8, b, 0x23262c); taken.add(x + a, z + b, 3.4); }
    for (const a of [-W / 2, W / 2]) { box([1.3, 1.6, D], a, 12.5, 0); box([1.3, 1.8, D], a, H - 1, 0); for (const s of [-1, 1]) kit.beam('steel', v(x + a, 13, z + s * D / 2), v(x + a, H - 2, z), .6, .6, color); }
    for (const b of [-D / 2, D / 2]) { box([W, 1.5, 1.2], 0, 12.5, b); box([W, 1.5, 1.2], 0, H - 1, b); kit.beam('steel', v(x - W / 2, 13, z + b), v(x + W / 2, H - 2, z + b), .6, .6, color); }
    // Back reach over the yard, boom over the water, and the mast that holds both up.
    for (const b of [-2.6, 2.6]) {
      kit.beam('steel', v(x - W / 2 - 17, H + 1, z + b), v(x + W / 2, H + 1, z + b), 1, 1.7, color);
      kit.beam('steel', v(x + W / 2, H + 1, z + b), raised ? v(x + W / 2 + 19, H + 42, z + b) : v(x + W / 2 + 46, H + 1, z + b), 1, 1.6, color);
      kit.beam('steel', v(x + W / 2 - 1, H, z + b), v(x + W / 2 - 3, H + 19, z + b), .9, .9, color);
      kit.beam('steel', v(x + W / 2 - 3, H + 19, z + b), v(x - W / 2 - 14, H + 2, z + b), .28, .28, color);
      if (!raised) kit.beam('steel', v(x + W / 2 - 3, H + 19, z + b), v(x + W / 2 + 40, H + 2, z + b), .28, .28, color);
      for (let k = 0; k < 7; k++) kit.box('glow', [1.2, .14, .14], x - W / 2 - 14 + k * 5.8, H - .05, z + b, 0, CYAN, 2.6);
    }
    box([7, 4, 6.4], -W / 2 - 4, H + 4.2, 0, 0x8d949e); box([3, 2.8, 3], W / 2 - 4, H - 3.2, 0, 0xc6ccd4);
    kit.box('glow', [3.1, .9, 2], x + W / 2 - 4, H - 3, z, 0, 0xffd9a0, 1.2);
    kit.box('glow', [.8, .8, .8], x + W / 2 - 3, H + 19.8, z, 0, 0xff2211, 6); glows.halo(x + W / 2 - 3, H + 19.8, z, 0xff2211, 4, .5);
    for (const b of [-D / 2, D / 2]) { kit.box('glow', [2.2, .3, .7], x - W / 2, H - 2.4, z + b, 0, AMBER, 5); lamps.add(x - W / 2 - 4, H - 2.5, z + b, WARM, 1500); glows.halo(x - W / 2, H - 2.6, z + b, AMBER, 6, .5); }
  };
  for (const [i, z] of [22, 108, 196, 284, 372].entries()) crane(504, z, i % 2 ? 0x2a4f86 : 0x9a3a1c, i === 3);
  crane(-264, -128, 0x9a3a1c, true); crane(-264, -208, 0x2a4f86, false);
}

/** Tall masts of floodlights over the dockyard, each with shafts of light in the damp air. */
export function floodMasts(kit: Kit, lamps: Lamps, glows: Glows, taken: Taken): void {
  const mast = (x: number, z: number, tall: number, face: number, color = WARM, lens = AMBER) => {
    kit.add('steel', new THREE.CylinderGeometry(.16, .42, tall, 10).translate(x, tall / 2, z), 0x454b55); kit.box('concrete', [1.6, .9, 1.6], x, .4, z, face, 0x6b6e75);
    kit.box('steel', [5, .3, .5], x, tall, z, face, 0x454b55); kit.box('steel', [5, .3, .5], x, tall - 1.5, z, face, 0x454b55);
    const sin = Math.sin(face), cos = Math.cos(face);
    for (const row of [0, 1]) for (let i = 0; i < 4; i++) { const a = (i - 1.5) * 1.2; kit.box('glow', [.95, .7, .25], x + cos * a + sin * .35, tall - row * 1.5, z - sin * a + cos * .35, face, lens, 7, .5); }
    const head = new THREE.Vector3(x + sin * .5, tall - .8, z + cos * .5), hit = new THREE.Vector3(x + sin * 15, 0, z + cos * 15);
    lamps.add(x + sin * 11, tall * .86, z + cos * 11, color, tall * tall * 5.2);
    glows.halo(head.x, head.y, head.z, lens, 11, .75);
    for (const s of [-1, 1]) glows.shaft(head, hit.clone().add(new THREE.Vector3(cos * 9 * s, 0, -sin * 9 * s)), 9.5, lens, .11);
    taken.add(x, z, 1.4);
  };
  const near = (d: number, side: number, tall: number) => {
    const s = sectionAt(d);
    for (const way of [side, -side]) for (const out of [3.4, 6, 9]) {
      const aside = wallAt(s, way) + out, p = spot(s, aside * way);
      if (offRoad(p.x, p.z) < 2.6 || !taken.free(p.x, p.z, 1.6) || (d > leaves - 10 && d < rejoins + 10 && way > 0 && offRoad(p.x, p.z) < 3)) continue;
      mast(p.x, p.z, tall, p.yaw + (way > 0 ? Math.PI / 2 : -Math.PI / 2)); return;
    }
  };
  // On the inside of each bend of the dockyard, looking across it, and two more where the braking starts.
  near(640, 1, 20); near(706, -1, 22);
  for (const b of bends) if (b.from > 720 && b.to < 1300) near((b.from + b.to) / 2, b.side > 0 ? -1 : 1, 23);
  // One pair of cold ones at the warehouse, to tell the shortcut from everything else.
  for (const d of [warehouse.from - 9, warehouse.to + 9]) { const s = branchAt(d), p = spot(s, (wallAt(s, -1) + 4.2) * -1); if (offRoad(p.x, p.z) > 2 && taken.free(p.x, p.z, 1.4)) mast(p.x, p.z, 15, p.yaw + Math.PI / 2 + Math.PI, COLD, CYAN); }
}
