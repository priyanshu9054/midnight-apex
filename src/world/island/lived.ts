import * as THREE from 'three';
import { Clutter, CLOTH, COATS, DRINKS, DRUMS, type Thing } from '../clutter';
import type { Spectator } from '../Crowd';
import { outdoors } from './air';
import { Faces, beside, tone } from './build';
import { dice } from './dice';
import { HALF, bends, islandHeight } from './terrain';
import { houses, STREET } from './village';

/** The paddock that a race brings to Aoba, and what stands about in the village every day. */
export function liveOnIsland(people: Spectator[], poles: readonly { x: number; y: number; z: number; yaw: number; town: boolean }[]) {
  const things = new Clutter(), rng = dice(2112), PI = Math.PI;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)], between = (a: number, b: number) => a + rng() * (b - a);
  const put = (thing: Thing, x: number, z: number, yaw: number, tint?: THREE.ColorRepresentation, up = 0) => things.put(thing, x, islandHeight(x, z) + up, z, yaw, tint);
  const litter = (x: number, z: number, n: number, spread: number) => { for (let k = 0; k < n; k++) put(pick(['cup', 'cup_fallen', 'can', 'can_crushed', 'bottle', 'bag', 'papers'] as const), x + (rng() - .5) * spread, z + (rng() - .5) * spread, rng() * 6.3, pick(DRINKS), .012); };

  const cloth = new Faces(), TEAMS = [[tone(.55, .03, .03), tone(.75, .74, .70)], [tone(.02, .12, .42), tone(.75, .74, .70)], [tone(.03, .03, .035), tone(.62, .30, .02)], [tone(.02, .26, .20), tone(.72, .72, .68)]];
  /** A pop-up tent, three metres square. */
  const tent = (x: number, z: number, [main, trim]: THREE.Color[]) => {
    const R = 1.5, foot = islandHeight(x, z), corner = [[-R, -R], [R, -R], [R, R], [-R, R]], at = (i: number, y: number, r = 1) => new THREE.Vector3(x + corner[i % 4][0] * r, foot + y, z + corner[i % 4][1] * r);
    for (let i = 0; i < 4; i++) {
      const c = at(i, 0), low = islandHeight(c.x, c.z) - foot - .03;
      cloth.tube([at(i, low), at(i, 2.3)], .022, tone(.5, .5, .5), 5);
      // The cloth sags a little between its edge and its peak.
      cloth.quad([at(i, 2.34), at(i + 1, 2.34), at(i + 1, 2.74, .5), at(i, 2.74, .5)], 1, 1, i % 2 ? trim : main, .88, 1); cloth.quad([at(i, 2.74, .5), at(i + 1, 2.74, .5), at(i + 1, 3.3, .02), at(i, 3.3, .02)], 1, 1, i % 2 ? trim : main);
      cloth.quad([at(i, 2.08, 1.005), at(i + 1, 2.08, 1.005), at(i + 1, 2.34, 1.005), at(i, 2.34, 1.005)], 1, 1, i % 2 ? main : trim, .9, 1);
    }
  };
  const windows: { side: number; z: number }[] = [];
  // Behind the crowd on both sides of the grid, where the teams have set up.
  for (const side of [-1, 1]) {
    const set = (thing: Thing, out: number, z: number, turn = 0, tint?: THREE.ColorRepresentation, up = 0) => put(thing, side * out, z, -side * PI / 2 + turn, tint, up);
    for (const [k, z] of [-13, 1, 15, 29].entries()) {
      tent(side * 14.3, z + .1, TEAMS[(k + (side > 0 ? 1 : 0)) % 4]); windows.push({ side, z });
      if ((k + (side > 0 ? 1 : 0)) % 2) {
        set('chest', 14.6, z, .1); set('tyres', 14.8, z + 1.1); set('tyres', 14.7, z + 1.85, 1); set('wheel', 14.2, z + 1.5, .1); set('jack', 13.2, z - 1.0, 1.4); set('toolbox', 13.5, z - .2, .5); set('stands', 13.3, z + .7, .3); set('jerry', 14.1, z - 1.2, .2, 0xa81c12); set('drum', 15.2, z - 1.4, 0, pick(DRUMS)); set('worklight', 14.3, z + 2.8, -.3);
      } else {
        set('generator', 15.1, z, .2, 0xb8281a); set('speaker', 13.6, z + 1.2, -.1); set('cooler', 13.9, z - .6, .3, pick([0xb4202a, 0x1c5aa8])); set('chair', 14.3, z - 1.4, .3, pick(CLOTH)); set('chair', 14.3, z - 2.3, -.2, pick(CLOTH));
        for (let j = 0; j < 3; j++) set(j % 2 ? 'roadster' : 'sportbike', 14.1, z + 2.9 + j * 1.05, between(-.2, .2), pick(COATS));
      }
      litter(side * 13.2, z, 6, 4);
    }
    set('desk', 13.4, -4.4, PI); set('chair', 14.1, -4.3, 0, CLOTH[0]); set('bin', 13.2, 8.6, 0, 0x1f5a34); set('sack', 13.3, 9.4); set('sack', 13.7, 9.9, 2); set('bin', 13.2, 22.6, 0, 0x2a4f8c);
    for (let z = -17; z < 33; z += 3.4) litter(side * between(9.6, 12), z, 2, 2.6);
  }

  // The main street: bikes by the door, bins out, deliveries nobody has carried in yet.
  const open = (x: number, z: number, r: number) => houses.every(h => { const c = Math.cos(h.yaw), s = Math.sin(h.yaw), dx = x - h.x, dz = z - h.z; return Math.abs(dx * c - dz * s) > h.w / 2 + r || Math.abs(dx * s + dz * c) > h.d / 2 + r; });
  for (const side of [-1, 1]) for (let along = STREET[0] + 4; along < STREET[1]; along += between(5, 11)) {
    const n = Math.floor(rng() * 6), near = (out: number, on = 0) => { const p = beside(along + on, side * (HALF + out)); return { ...p, face: p.yaw - side * PI / 2 }; };
    const set = (thing: Thing, out: number, on: number, turn = 0, tint?: THREE.ColorRepresentation, up = 0) => { const p = near(out, on); if (open(p.x, p.z, .45) && Math.abs(p.y - p.road) < 1.2) put(thing, p.x, p.z, p.face + turn, tint, up + .01); };
    if (n === 0) { set(rng() < .5 ? 'roadster' : 'sportbike', 2.7, 0, between(-.5, .5), pick(COATS)); if (rng() < .5) set('roadster', 2.7, 2, -.2, pick(COATS)); }
    else if (n === 1) { set('bin', 2.9, 0, .1, pick([0x1f5a34, 0x2a4f8c])); set('sack', 2.9, 1); set('sack', 3.2, 2, 2); }
    else if (n === 2) { set('pallet', 3.0, 0); set('carton', 3.0, 0, .1, undefined, .146); set('carton_open', 2.8, 2, .5); }
    else if (n === 3) { set('jerry', 2.8, 0, .3, 0xa81c12); set('bucket', 2.9, 0 + 2); set('tyre', 3.1, 4); }
    else if (n === 4) { set('chair', 3.0, 0, .2, pick(CLOTH)); set('cooler', 3.0, 2, 0, 0x2c6b3a); }
    else { set('drum', 3.0, 0, 0, pick(DRUMS)); set('carton', 2.9, 2, .3); }
    const p = near(1.2); if (rng() < .7) litter(p.x, p.z, 2, 1.6);
  }

  // Where people wait at the bends.
  bends.forEach((b, i) => {
    if (b.radius >= 100 || i % 2) return;
    for (let k = 0; k < 3; k++) { const p = beside((b.from + b.to) / 2 + (k - 1) * 5 + rng() * 2, -b.side * (HALF + 4.4)), face = p.yaw + b.side * PI / 2; if (Math.abs(p.y - p.road) > 3) continue; put(pick(['cooler', 'chair', 'roadster', 'chair'] as const), p.x, p.z, face, pick(k % 2 ? CLOTH : COATS)); litter(p.x, p.z, 3, 3); }
  });
  // Meters and boxes strapped to the power poles, and a camera on those in the village.
  poles.forEach((p, i) => {
    const look = p.yaw - PI / 2, at = (r: number) => [p.x + Math.sin(look) * r, p.z + Math.cos(look) * r] as const;
    if (i % 2 === 0) { const [x, z] = at(.172); things.put(i % 6 === 4 ? 'junction_open' : 'junction', x, p.y + 1.95, z, look, undefined, { size: .9 }); }
    if (p.town && i % 2) { const [x, z] = at(.155); things.put('camera', x, p.y + 4.4, z, look); }
  });
  // Nobody stands in a prop, and the crowd leaves a way through to each tent.
  for (let i = people.length - 1; i >= 0; i--) { const { x, z } = people[i]; if (!things.clear(x, z) || windows.some(w => x * w.side > 0 && Math.abs(x) < 16 && Math.abs(z - w.z) < 1.15)) people.splice(i, 1); }
  return things.finish((material, patch, key) => outdoors(material, key, patch)).then(made => { made.group.add(cloth.mesh(outdoors(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, side: THREE.DoubleSide }), 'plain'))); return made; });
}
