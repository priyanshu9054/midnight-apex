import * as THREE from 'three';
import { dice } from './arena/kit';
import { distanceAtZ, frameAt, type Circuit } from './circuit';
import { cable, Clutter, CLOTH, COATS, DRINKS, DRUMS, hanging, type Lighting, type Thing } from './clutter';
import { buildDrips, type Leak, type Seep } from './drips';
import { alleyLight, crossings, tunnelEnd, tunnelStart } from './expressway';
import { Graffiti } from './graffiti';
import { streetHeight } from './height';
import { mergeAll } from './roadkit';

/** What a city leaves on its pavements, in its side streets and along a tunnel that nobody has repainted in years. */

const PI = Math.PI, PAVE = .16, CENTRE = 122;
/** Lit by the lamps of the scene, and those in the side streets. */
const plain: Lighting = (material, patch, key) => { material.onBeforeCompile = shader => { patch(shader); alleyLight(shader); }; material.customProgramCacheKey = () => `street-${key}`; return material; };

export function streetLife(circuit: Circuit) {
  const things = new Clutter(), paint = new Graffiti(), leaks: Leak[] = [], seeps: Seep[] = [], wires: THREE.BufferGeometry[] = [], rng = dice(733), { frames, boulevardEnd, spawn, length } = circuit;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)], between = (a: number, b: number) => a + rng() * (b - a), tag = () => ({ tag: Math.floor(rng() * 8) });
  /** A spot beside the road: metres from its middle on one side, and the yaw that looks back at it. */
  const kerb = (d: number, side: number, out: number, along = 0) => { const f = frameAt(frames, d); return { x: f.pos.x + f.right.x * side * out + f.tangent.x * along, z: f.pos.z + f.right.z * side * out + f.tangent.z * along, yaw: Math.atan2(-f.right.x * side, -f.right.z * side), straight: Math.abs(f.right.z) < .02 }; };
  const litter = (x: number, y: number, z: number, n: number, spread: number) => { for (let k = 0; k < n; k++) things.put(pick(['cup', 'cup_fallen', 'can', 'can_crushed', 'bottle', 'bag', 'papers'] as const), x + (rng() - .5) * spread, y, z + (rng() - .5) * spread, rng() * 6.3, pick(DRINKS)); };

  // ---------------------------------------------------------------- pavements
  const planter = (z: number, side: number) => { const d = z - frames[0].pos.z - 17 - (side < 0 ? 9 : 0); return Math.abs(d - Math.round(d / 24) * 24) < 2.8; };
  for (const side of [-1, 1]) for (let d = 22; d < boulevardEnd - 14; d += between(7, 15)) {
    const p = kerb(d, side, 12.35);
    if (!p.straight || crossings.some(c => Math.abs(c - p.z) < 9)) continue;
    const near = Math.abs(p.z - spawn.z) < 36, n = Math.floor(rng() * 6), put = (thing: Thing, out: number, along: number, turn = 0, tint?: THREE.ColorRepresentation, y = 0) => { const q = kerb(d, side, out, along); things.put(thing, q.x, PAVE + y, q.z, q.yaw + turn, tint); };
    if (n === 0) { put('bin', 12.45, 0, .05, pick([0x1f5a34, 0x2a4f8c])); put('sack', 12.3, .75); put('sack', 11.9, 1.15, 2); if (rng() < .6) put('carton', 12.1, -.8, .3); }
    else if (n === 1 && !near) { for (let k = 0; k < 2 + Math.floor(rng() * 2); k++) put(rng() < .5 ? 'sportbike' : 'roadster', 11.5, k * 1.05, between(-.35, -.15), pick(COATS)); }
    else if (n === 2) { put('pallet', 12.2, 0, .04); put('carton', 12.1, -.25, .1, undefined, .146); put('carton', 12.3, .28, -.1, undefined, .146); put('carton', 12.2, 0, .2, undefined, .466); }
    else if (n === 3) { put('carton_open', 12.4, 0, .4); put('carton', 12.45, .7, 0); put('jerry', 12.3, 1.3, .2, 0xa81c12); }
    else if (n === 4) { put('chair', 12.1, 0, .2, pick(CLOTH)); put('chair', 12.1, .85, -.25, pick(CLOTH)); put('cooler', 12.3, 1.5, 0, 0x1c5aa8); }
    else { put('tyre', 12.3, 0); put('toolbox', 12.2, .8, .4); put('bucket', 12.4, -.6); }
    if (!planter(p.z, side)) litter(kerb(d, side, 10.6).x, PAVE, p.z + 2, 5, 3);
  }
  for (const side of [-1, 1]) for (let d = 14; d < length; d += between(3, 9)) { const p = kerb(d, side, between(9.15, 9.7)); if (p.z > 266 || (p.x > 100 && p.z < tunnelStart + 8 && p.z > -228)) continue; litter(p.x, PAVE, p.z, 1, .5); }

  // ---------------------------------------------------------------- side streets: paint on the walls, and somebody at work in front of each garage
  crossings.forEach((z, i) => {
    for (const side of [-1, 1]) {
      for (const edge of [-1, 1]) {
        const wall = z + edge * 5.69, yaw = edge > 0 ? PI : 0, flat = (x: number, y: number) => ({ x: side * x, y, z: wall, yaw });
        paint.add({ piece: i * 2 + (side > 0 ? 1 : 0) + (edge > 0 ? 3 : 0) }, flat(18.6, 2.25), 5.6, between(-.03, .03), .010);
        paint.add({ piece: i + (edge > 0 ? 2 : 5) }, flat(28.5, 2.1), 5.0, 0, .010);
        for (const x of [22.8, 24.4, 33]) paint.add(tag(), flat(x, between(1.1, 2.0)), between(1, 1.5), between(-.2, .2), .012);
        for (const [thing, x, y] of [['junction', 15.3, 1.7], ['junction_open', 23.5, 1.65], ['vent', 25.2, 3.1], ['fan', 21.9, 5.6], ['fan', 31.5, 5.7], ['camera', 14.75, 4.9], ['extinguisher', 32.1, 1.0], ['extinguisher_sign', 32.1, 1.95]] as [Thing, number, number][]) { if (rng() < .82) things.put(thing, side * x, y, wall - edge * .004, yaw); }
        for (const x of [14.9, 26.3, 37]) { const back = wall - edge * .40; things.put('bin', side * x, .02, back, yaw, pick([0x1f5a34, 0x2a4f8c, 0x3a3c42])); things.put('sack', side * (x + .75), .02, back, rng() * 6); if (rng() < .6) things.put('sack', side * (x + 1.3), .02, back, rng() * 6, undefined, { size: .9 }); }
        litter(side * 17, .03, z + edge * 2.2, 6, 5);
        wires.push(cable(hanging(new THREE.Vector3(side * 15.3, 2.0, wall - edge * .05), new THREE.Vector3(side * 23.5, 1.96, wall - edge * .05), -2.1), .013));
      }
      // Three shutters, each with its own paint, and a bay that is open for business.
      const g = z + 14.2, face = side * (12.88 - .188), yaw = -side * PI / 2;
      [-1, 0, 1].forEach((lane, k) => { if ((i + k + (side > 0 ? 1 : 0)) % 3 !== 2) paint.add({ piece: i * 2 + k + (side > 0 ? 3 : 0) }, { x: face, y: 1.95, z: g + lane * 4.94, yaw }, 3.9, between(-.04, .04), .014); else for (const o of [-.8, .9]) paint.add(tag(), { x: face, y: 1.5 + o * .3, z: g + lane * 4.94 + o, yaw }, 1.3, between(-.15, .15), .014); });
      const set = (thing: Thing, x: number, along: number, turn = 0, tint?: THREE.ColorRepresentation) => things.put(thing, side * x, PAVE, g + along, yaw + turn, tint);
      if (Math.abs(g - spawn.z) > 38) { set('chest', 12.3, -6.9, 0); set('tyres', 12.25, 2.45); set('tyres', 12.2, 3.18, 1); set('wheel', 12.05, 2.45 - .8, .05); set('jack', 11.2, -5.4, 1.2); set('toolbox', 11.6, -6.1, .5); set('drum', 12.3, 7.3, 0, pick(DRUMS)); set('worklight', 11.4, 6.3, -.5); set('jerry', 11.9, 6.9, .4, 0xa81c12); set(rng() < .5 ? 'sportbike' : 'roadster', 11.3, -2.5, .3, pick(COATS)); }
      things.put('camera', side * 12.0, 5.05, g + 7.6, yaw);
    }
  });

  // ---------------------------------------------------------------- the tunnel
  const wallAt = 9.765;
  for (let z = tunnelEnd + 4, k = 0; z < tunnelStart - 3; z += 4, k++) for (const s of [-1, 1]) {
    // Between one rib and the next. Each side works through its own list, so the walls never match.
    const x = CENTRE + s * wallAt, yaw = -s * PI / 2, y = streetHeight(CENTRE, z), n = (k * (s > 0 ? 3 : 5) + (s > 0 ? 0 : 2)) % 8, put = (thing: Thing, up: number, along: number, size = 1) => things.put(thing, x - s * .002, y + up, z + along, yaw, undefined, { size });
    if (n === 0 || n === 3) paint.add({ piece: k + (s > 0 ? 0 : 3) }, { x, y: y + 4.05, z, yaw }, 3.3, between(-.03, .03), .010);
    else if (n === 1) { put('junction_open', 3.75, -.9); put('junction', 3.75, -.2); put('vent', 4.0, .95); }
    else if (n === 2) { put('fan', 4.15, 0, 1.1); paint.add(tag(), { x, y: y + 3.55, z: z + 1.25, yaw }, .95, between(-.1, .1), .010); }
    else if (n === 4) { put('camera', 4.5, -.6); paint.add(tag(), { x, y: y + 3.8, z: z + .5, yaw }, 1.5, between(-.15, .15), .010); paint.add(tag(), { x, y: y + 4.5, z: z - .5, yaw }, 1.2, .1, .011); }
    else if (n === 5) seeps.push({ x, y: y + 5.2, z: z + .3, yaw, w: 1.2, h: 2.1 });
    else if (n === 6) { put('junction', 3.8, .4); put('camera', 4.55, 1.2); }
    if (k % 3 === (s > 0 ? 0 : 1)) { put('extinguisher', 1.28, -.7); put('extinguisher_sign', 2.16, -.2, .6); }
    else if (rng() < .7) paint.add(tag(), { x, y: y + 1.78, z: z + between(-.6, .6), yaw }, 1.05, between(-.08, .08), .010);
    for (const o of [0, .09]) wires.push(cable(hanging(new THREE.Vector3(CENTRE + s * (9.5 - o), y + 5.02, z - 2), new THREE.Vector3(CENTRE + s * (9.5 - o), streetHeight(CENTRE, z + 4) + 5.02, z + 2), .12 + rng() * .32, 6), .014 + o * .07));
    if (rng() < .5) litter(CENTRE + s * 8.9, y + .03, z, 1, .6);
  }
  for (const [dx, z, every] of [[-3.1, -18, .8], [2.6, -37, 1.1], [-.8, -49, .6], [4.4, -58, .9], [-4.6, -71, .7], [1.2, -83, 1.2], [3.8, -96, .8], [-2.4, -103, 1.0]]) { const y = streetHeight(CENTRE, z); leaks.push({ x: CENTRE + dx, y: y + 5.75, z, floor: y + .03, every }); }
  for (const x of [102, 142]) for (const side of [-1, 1]) paint.add({ piece: x + (side > 0 ? 2 : 0) }, { x: x + side * 1.7, y: 2.4, z: 30, yaw: side * PI / 2 }, 4.9, 0, .012);

  // ---------------------------------------------------------------- the docks
  const dockFrom = distanceAtZ(frames, 250, true) + 44, dockTo = length - 70;
  for (const side of [-1, 1]) for (let d = dockFrom; d < dockTo; d += between(8, 17)) {
    const p = kerb(d, side, 11.6);
    if (p.x > 100 && p.z < 16 && p.z > -230) continue;
    const put = (thing: Thing, out: number, along: number, y = 0, tint?: THREE.ColorRepresentation) => { const q = kerb(d, side, out, along); things.put(thing, q.x, PAVE + y, q.z, q.yaw + between(-.2, .2), tint); }, n = Math.floor(rng() * 4);
    if (n === 0) for (const [o, a] of [[11.7, 0], [12.1, .7], [11.4, .8]]) put('drum', o, a, 0, pick(DRUMS));
    else if (n === 1) { for (let k = 0; k < 4; k++) put('pallet', 11.9, 0, k * .145); put('pallet', 11.7, 1.4); put('carton', 11.6, 1.2, .146); put('carton', 11.8, 1.65, .146); }
    else if (n === 2) { put('tyres', 11.8, 0); put('tyres', 11.9, .75); put('tyre', 11.1, .3); }
    else { put('cable_drum', 11.8, 0); put('carton_open', 11.3, 1.0); put('sack', 12.3, 1.5); }
  }

  const group = new THREE.Group(), drips = buildDrips(leaks, seeps);
  group.name = 'street_life';
  const walls = paint.finish(plain);
  if (walls) group.add(walls);
  group.add(drips.group, new THREE.Mesh(mergeAll(wires)!, new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: .6 })));
  let mesh: Awaited<ReturnType<Clutter['finish']>> | undefined;
  return {
    group,
    /** Whether a spectator has room to stand there. */
    clear: (x: number, z: number) => things.clear(x, z),
    async load(): Promise<void> { mesh = await things.finish(plain); group.add(mesh.group); },
    update(dt: number, eye: THREE.Vector3): void { mesh?.update(dt, eye); drips.update(dt); drips.group.visible = eye.x > 95 && eye.z < 40 && eye.z > -150; },
  };
}
