/**
 * Measures Harbor Eight against its brief and draws the plan. Run with: npm run check:arena
 * Add -- svg to write docs/arena-map.svg as well. Fails if any rule is broken.
 */
import { arenaHeight, bends, blocked, branch, branchBends, branchLength, crossing, curve, island, length, offRoad, opens, rejoins, leaves, sections, spawn, spot, start, step, wallAt, walls, zoneAt, zones, COUNT, WALL_GAP } from '../src/world/arena/layout';
import { DECK } from '../src/world/arena/stage';
import type { BufferGeometry } from 'three';
import { barrier, deckSkin, roadRibbon } from '../src/world/arena/road';
import { drawMap } from './arena-map';

declare const process: { argv: string[]; getBuiltinModule(name: 'node:fs'): { writeFileSync(path: string, text: string): void } };
const problems: string[] = [];
const need = (ok: boolean, what: string) => { if (!ok) problems.push(what); };
const say = (name: string, value: string) => console.log(`${name.padEnd(30)} ${value}`);
const f = (v: number, n = 1) => v.toFixed(n);
const between = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

// ---- length and closure
say('lap length', `${f(length)} m`);
need(Math.abs(length - 3000) < 120, 'the lap is not about 3.0 km');
const end = curve.getPoint(.999999), first = curve.getPoint(0), gap = end.distanceTo(first);
const turn = Math.acos(Math.min(1, sections[COUNT - 1].tangent.dot(sections[0].tangent))) * 180 / Math.PI;
say('loop closure', `${f(gap * 1000, 1)} mm apart, ${f(turn, 2)} degrees`);
need(gap < .02 && turn < .2, 'the loop does not close');
let worst = 0, kink = 0;
for (let i = 0; i < COUNT; i++) {
  const a = sections[i], b = sections[(i + 1) % COUNT];
  worst = Math.max(worst, Math.abs(Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z) - step));
  kink = Math.max(kink, Math.abs(b.bend - a.bend));
}
say('spacing of slices', `${f(step, 3)} m, off by at most ${f(worst * 1000, 1)} mm`);
need(worst < .02, 'slices are unevenly spaced');
say('sharpest change of bend', `${f(kink * 1000, 2)} per km per slice`);

// ---- widths, radii and grades by sector
const rules: Record<string, { width: [number, number]; radius: number }> = {
  garage: { width: [16, 18], radius: 28 }, drag_straight: { width: [16, 26], radius: 28 }, dockyard: { width: [14, 26], radius: 14 },
  bridge: { width: [14, 22], radius: 28 }, sweeper: { width: [14, 18], radius: 28 },
};
for (const z of zones) {
  if (z.from === undefined) continue;
  const mine = sections.filter(s => zoneAt(s.distance) === z);
  const widths = mine.map(s => s.half * 2), heights = mine.map(s => s.pos.y), grades = mine.map(s => Math.abs(s.grade));
  const inner = Math.min(...mine.filter(s => Math.abs(s.bend) > 1e-3).map(s => 1 / Math.abs(s.bend) - s.half)), rule = rules[z.tag];
  say(`sector ${z.id} ${z.tag}`, `${f(z.to! - z.from, 0)} m, width ${f(Math.min(...widths))} to ${f(Math.max(...widths))}, height ${f(mine[0].pos.y)} > ${f(Math.max(...heights))} > ${f(mine.at(-1)!.pos.y)}, tightest inner radius ${f(inner)}, steepest ${f(Math.max(...grades) * 100)}%`);
  need(Math.min(...widths) >= rule.width[0] - .01 && Math.max(...widths) <= rule.width[1] + .01, `${z.tag} is the wrong width`);
  need(inner >= rule.radius, `${z.tag} has an inner radius of ${f(inner)} m`);
}
const tight = Math.min(...branch.filter(s => Math.abs(s.bend) > 1e-3).map(s => 1 / Math.abs(s.bend) - s.half));
say('sector 4 warehouse_shortcut', `${f(branchLength)} m in place of ${f(rejoins - leaves)} m, width ${f(branch[0].half * 2)}, tightest inner radius ${f(tight)}`);
need(tight >= 14, 'the shortcut is too tight');
const ends = [spot(branch[0], 0), spot(branch.at(-1)!, 0)].map((p, k) => { const s = sections[Math.round([leaves, rejoins][k] / step)]; return [between(p, s.pos), Math.acos(Math.min(1, s.tangent.dot(k ? branch.at(-1)!.tangent : branch[0].tangent))) * 180 / Math.PI]; });
say('shortcut joins the circuit', ends.map(([d, a]) => `${f(d, 2)} m off line at ${f(a, 1)} degrees`).join(', '));
need(ends.every(([d, a]) => d < 1.1 && a < 3), 'the shortcut does not run into the circuit smoothly');
const steep = Math.max(...sections.map(s => Math.abs(s.grade)));
let jolt = 0;
for (let i = 0; i < COUNT; i++) jolt = Math.max(jolt, Math.abs(sections[(i + 1) % COUNT].grade - sections[i].grade) / step);
say('steepest grade', `${f(steep * 100)}%, tightest crest or dip ${f(1 / jolt, 0)} m radius`);
need(steep < .09 && 1 / jolt > 400, 'the road changes height too abruptly');

// ---- the bridge over the straight
let clear = Infinity;
for (const a of sections) if (zoneAt(a.distance).tag === 'drag_straight') for (const b of sections) {
  if (b.pos.y < 2 || between(a.pos, b.pos) > a.half + b.half + 1) continue;
  clear = Math.min(clear, b.pos.y - DECK - a.pos.y);
}
say('bridge clearance', `${f(clear, 2)} m from the straight to the underside of the deck`);
need(clear >= crossing.clearance && Number.isFinite(clear), 'the bridge is too low');
const over = sections[Math.round(crossing.bridge / step)].pos, under = arenaHeight(over.x, over.z, 0), up = arenaHeight(over.x, over.z, 12);
say('two levels at the crossing', `${f(under)} m and ${f(up)} m`);
need(under === 0 && Math.abs(up - 12) < .05, 'the crossing does not have two levels');

// ---- roads keep clear of each other
let close = Infinity;
for (const a of sections) for (const b of sections) {
  const along = Math.abs(a.distance - b.distance);
  if (Math.min(along, length - along) < 120 || Math.abs(a.pos.y - b.pos.y) > 5) continue;
  close = Math.min(close, between(a.pos, b.pos) - a.half - b.half);
}
say('closest two roads', `${f(close)} m apart`);
need(close > 8, 'two parts of the circuit touch');

// ---- walls: every loop closed, no gap, no sharp corner, all on the right side of the road
let pieces = 0;
for (const loop of walls) {
  let longest = 0, bend = 0, where = { x: 0, z: 0 }, round = 0;
  const n = loop.points.length;
  for (let i = 0; i < n; i++) {
    const a = loop.points[i], b = loop.points[(i + 1) % n], c = loop.points[(i + 2) % n], d = between(a, b);
    if (d < 1e-4) { problems.push(`${loop.name} wall has an empty piece`); continue; }
    pieces++; round += d; longest = Math.max(longest, d);
    let w = Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z);
    w = Math.abs(Math.atan2(Math.sin(w), Math.cos(w))) * 180 / Math.PI;
    if (w > bend) { bend = w; where = b; }
  }
  say(`wall "${loop.name}"`, `${n} pieces, ${f(round, 0)} m round, longest ${f(longest, 2)} m, sharpest corner ${f(bend)} degrees at ${f(where.x, 0)}, ${f(where.z, 0)}`);
  need(longest < 3.2, `${loop.name} wall has a gap`);
  need(bend < (loop.name === 'between' || loop.name === 'island' ? 30 : 12), `${loop.name} wall has a sharp corner`);
}
say('colliders', `${pieces} wall pieces in ${walls.length} closed loops`);
// Nothing may stand inside the road: every wall point is beside every road at its own level.
let inside = 0;
for (const loop of walls) if (loop.name !== 'island') for (const p of loop.points) if (offRoad(p.x, p.z, p.y) < -.12) inside++;
need(inside === 0, `${inside} wall points stand in the road`);
const narrow = Math.min(...sections.map(s => wallAt(s, 1) + wallAt(s, -1) - 2 * WALL_GAP));
say('narrowest road', `${f(narrow)} m on the circuit, ${f(branch[0].half * 2)} m in the shortcut`);
const by = sections[Math.round((island.from + island.to) / 2 / step)];
say('beside the divider', `${f(by.half - island.width / 2)} m each side`);

// ---- the meshes built from all this: no holes, nothing inside out
/** Weld corners by place and look at every edge: used twice is joined, once is a rim, more is a fold. */
function inspect(g: BufferGeometry) {
  const p = g.attributes.position, index = g.index?.array, n = index?.length ?? p.count, ids = new Map<string, number>(), edges = new Map<string, number>();
  const faces: { x: number; y: number; z: number; nx: number; ny: number; nz: number }[] = [];
  const id = (i: number) => { const k = [p.getX(i), p.getY(i), p.getZ(i)].map(v => Math.round(v * 500)).join(); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k)!; };
  for (let t = 0; t < n; t += 3) {
    const [a, b, c] = [0, 1, 2].map(k => index ? index[t + k] : t + k), v = [id(a), id(b), id(c)];
    const ux = p.getX(b) - p.getX(a), uy = p.getY(b) - p.getY(a), uz = p.getZ(b) - p.getZ(a), vx = p.getX(c) - p.getX(a), vy = p.getY(c) - p.getY(a), vz = p.getZ(c) - p.getZ(a);
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, size = Math.hypot(nx, ny, nz);
    if (size < 1e-6) continue;
    faces.push({ x: (p.getX(a) + p.getX(b) + p.getX(c)) / 3, y: (p.getY(a) + p.getY(b) + p.getY(c)) / 3, z: (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3, nx: nx / size, ny: ny / size, nz: nz / size });
    for (const [q, r] of [[v[0], v[1]], [v[1], v[2]], [v[2], v[0]]]) { const k = q < r ? `${q}_${r}` : `${r}_${q}`; edges.set(k, (edges.get(k) ?? 0) + 1); }
  }
  let rim = 0, folds = 0;
  for (const count of edges.values()) { if (count === 1) rim++; else if (count > 2) folds++; }
  return { faces, rim, folds };
}
const loopMesh = inspect(roadRibbon(sections, true)), shortMesh = inspect(roadRibbon(branch, false));
// A closed ribbon has two rims and nothing else; an open one also has its two ends, four edges each.
const holes = loopMesh.rim - 2 * COUNT, holes2 = shortMesh.rim - 2 * (branch.length - 1) - 8;
const down = [...loopMesh.faces, ...shortMesh.faces].filter(q => q.ny < .9).length;
say('road mesh', `${loopMesh.faces.length + shortMesh.faces.length} faces, ${holes + holes2} open edges beyond the rims, ${loopMesh.folds + shortMesh.folds} folds, ${down} faces not facing up`);
need(!holes && !holes2 && !loopMesh.folds && !shortMesh.folds && !down, 'the road mesh is damaged');
let wrong = 0, torn = 0, made = 0, off = 0;
for (const loop of walls) {
  const g = barrier(loop), { faces, rim, folds } = inspect(g), n = loop.points.length;
  made += faces.length;
  torn += Math.abs(rim - 2 * n) + folds;
  // Each piece of wall lists its faces from the road side over the top to the back.
  const deep = faces.length / n, dir = loop.roadRight ? 1 : -1;
  need(deep === Math.round(deep), `${loop.name} barrier has empty faces`);
  faces.forEach((q, k) => {
    const i = Math.floor(k / deep), a = loop.points[i], b = loop.points[(i + 1) % n], long = between(a, b);
    const toRoad = ((a.z - b.z) * q.nx + (b.x - a.x) * q.nz) * dir / long, j = Math.floor(k % deep / 2), rows = deep / 2;
    // The top is the one row that is level; on the low kerb of the divider it is a separate lid.
    const top = rows === 9 && j === 4;
    if (top ? q.ny < .9 : rows === 9 && j > 4 ? toRoad > -.1 : toRoad < .1) wrong++;
  });
  const at = g.attributes.position;
  for (let i = 0; i < at.count; i++) if (loop.name !== 'island' && offRoad(at.getX(i), at.getZ(i), at.getY(i)) < -.16) off++;
}
say('barrier mesh', `${made} faces in ${walls.length} unbroken loops, ${torn} tears, ${wrong} faces inside out, ${off} corners over the road`);
need(!torn && !wrong && !off, 'a barrier mesh is damaged');
const skin = inspect(deckSkin()), under2 = skin.faces.filter(q => Math.abs(q.ny) > .7), tunnel = under2.filter(q => q.ny > 0).length;
say('bridge skin', `${skin.faces.length} faces, ${under2.length} underneath, ${tunnel} of them inside out`);
need(!tunnel && under2.length > 100, 'the bridge is inside out');

// ---- start
const first8 = [[0, 0], [4.7, 4.6], [-4.7, 4.6], [0, 13], [4.6, -6], [-4.6, -6], [0, -12], [4.7, -15]];
const s0 = sections[Math.round(start / step)];
const room = Math.min(...first8.map(([side, ahead]) => { const p = spot(s0, -side, ahead); return -offRoad(p.x, p.z) - 1; }));
say('spawn', `${f(spawn.x)}, ${f(spawn.y)}, ${f(spawn.z)} facing ${f(spawn.yaw, 3)}; ${f(between(spawn, s0.pos), 2)} m from the line, ${f(room)} m from a car's flank to the wall on the tightest grid spot`);
need(room > 1.5 && between(spawn, s0.pos) < 1.2, 'the grid does not fit');
say('bends called out', `${bends.length} on the circuit, ${branchBends.length} in the shortcut, ${bends.filter(b => b.inner < 28).length + branchBends.filter(b => b.inner < 28).length} need chevron boards`);
need(blocked((island.from + island.to) / 2) > 2 && blocked(island.from - 200) === 0, 'drivers are not warned of the divider');
say('shortcut opens', `at ${f(between(opens.leave, sections[Math.round(leaves / step)].pos), 0)} m and closes ${f(between(opens.join, sections[Math.round(rejoins / step)].pos), 0)} m before the joins`);

if (process.argv.includes('svg')) { process.getBuiltinModule('node:fs').writeFileSync('docs/arena-map.svg', drawMap()); console.log('wrote docs/arena-map.svg'); }
if (problems.length) throw new Error('arena check failed\n  ' + problems.join('\n  '));
console.log('arena check passed');
