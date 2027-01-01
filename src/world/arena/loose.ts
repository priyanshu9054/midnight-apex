import * as THREE from 'three';
import type { CarPhysics } from '../../car/CarPhysics';
import { mergeAll } from '../roadkit';
import { dice, type Lamps } from './kit';
import { branchAt, branchLength, offRoad, spot, warehouse } from './layout';

/** Cones and crates that fly when a car goes through them. They never slow anybody down, and are set up again once the player is out of sight. */

interface Thing { home: THREE.Vector3; turn: THREE.Quaternion; at: THREE.Vector3; spin: THREE.Quaternion; v: THREE.Vector3; w: THREE.Vector3; /** Height of its middle when it lies still. */ rest: number; state: 'home' | 'flying' | 'lying' }
const GRAVITY = 15, AGAIN = 130;

class Pile {
  readonly mesh: THREE.InstancedMesh;
  private readonly things: Thing[];
  private readonly m = new THREE.Matrix4();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly dq = new THREE.Quaternion();
  private readonly rng = dice(7);

  constructor(shape: THREE.BufferGeometry, material: THREE.Material, places: { x: number; y: number; z: number; yaw: number }[], private readonly lying: number) {
    this.things = places.map(p => {
      const home = new THREE.Vector3(p.x, p.y, p.z), turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.yaw, 0));
      return { home, turn, at: home.clone(), spin: turn.clone(), v: new THREE.Vector3(), w: new THREE.Vector3(), rest: p.y, state: 'home' };
    });
    this.mesh = new THREE.InstancedMesh(shape, material, places.length);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.layers.enable(1);
    this.things.forEach((_, i) => this.put(i));
    this.mesh.computeBoundingSphere();
    // They may be thrown some way from where they stood.
    this.mesh.boundingSphere!.radius += 40;
  }

  private put(i: number): void {
    const t = this.things[i];
    this.mesh.setMatrixAt(i, this.m.compose(t.at, t.spin, this.one));
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, cars: readonly CarPhysics[], eye: THREE.Vector3): void {
    this.things.forEach((t, i) => {
      if (t.state !== 'home' && (eye.x - t.home.x) ** 2 + (eye.z - t.home.z) ** 2 > AGAIN ** 2) {
        t.at.copy(t.home); t.spin.copy(t.turn); t.state = 'home';
        this.put(i);
        return;
      }
      for (const car of cars) {
        const dx = t.at.x - car.x, dz = t.at.z - car.z;
        if (Math.abs(dx) > 4 || Math.abs(dz) > 4 || t.at.y > car.deck + 1.6 || car.deck > 3) continue;
        const sin = Math.sin(car.yaw), cos = Math.cos(car.yaw), ahead = dx * sin + dz * cos, left = dx * cos - dz * sin;
        if (Math.abs(ahead) > 2.6 || Math.abs(left) > 1.25) continue;
        const speed = Math.hypot(car.vx, car.vz), r = this.rng;
        if (speed < 1.2) continue;
        // Thrown forward and off to the side it was hit on, tumbling.
        const aside = (Math.sign(left || 1) * (.12 + r() * .22)) * speed;
        t.v.set(car.vx * (1 + r() * .25) + cos * aside, 1.5 + speed * (.06 + r() * .09), car.vz * (1 + r() * .25) - sin * aside);
        t.w.set((r() - .5) * 14, (r() - .5) * 10, (r() - .5) * 14);
        t.state = 'flying';
      }
      if (t.state !== 'flying') return;
      t.v.y -= GRAVITY * dt;
      t.at.addScaledVector(t.v, dt);
      const turn = t.w.length() * dt;
      if (turn > 1e-5) t.spin.premultiply(this.dq.setFromAxisAngle(t.w.clone().normalize(), turn));
      if (t.at.y < this.lying) {
        t.at.y = this.lying;
        t.v.y = Math.abs(t.v.y) * .34;
        const drag = Math.exp(-dt * 2.4) * (t.v.y > .5 ? .72 : 1);
        t.v.x *= drag; t.v.z *= drag; t.w.multiplyScalar(t.v.y > .5 ? .6 : Math.exp(-dt * 5));
        if (t.v.lengthSq() < .05) t.state = 'lying';
      }
      // Barriers stop them too.
      if (t.at.y < 1 && offRoad(t.at.x, t.at.z) > .1) { t.v.x *= -.3; t.v.z *= -.3; t.at.addScaledVector(t.v, dt * 2); }
      this.put(i);
    });
  }
}

function tinted(parts: [THREE.BufferGeometry, number][]): THREE.BufferGeometry {
  return mergeAll(parts.map(([g, hex]) => {
    const flat = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), rgb = new Float32Array(flat.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i);
    flat.deleteAttribute('uv');
    return flat.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  }))!;
}

export function buildLoose(lamps: Lamps) {
  const cones: { x: number; y: number; z: number; yaw: number }[] = [], crates: typeof cones = [], rng = dice(303);
  const at = (d: number, aside: number, y = 0) => { const p = spot(branchAt(d), aside); return { x: p.x, y, z: p.z, yaw: p.yaw + (rng() - .5) * .5 }; };
  // Cones down both edges of the way in and the way out, a gate of them before each door, and a few more inside.
  for (let d = 26; d < branchLength - 24; d += 6.5) { if (d > warehouse.from - 3 && d < warehouse.to + 3) continue; cones.push(at(d, d % 13 < 6.5 ? 3.55 : -3.55)); }
  for (const d of [warehouse.from - 5, warehouse.to + 5]) for (const aside of [-3.5, -2.6, 2.6, 3.5]) cones.push(at(d, aside));
  for (const [d, aside] of [[warehouse.from + 5, -3.2], [warehouse.from + 15, 3.2], [warehouse.to - 6, -3.1]] as const) for (const [a, b, k] of [[0, 0, 0], [.02, .92, 0], [-.9, .1, 0], [.05, .45, 1]] as const) crates.push(at(d + a, aside + b * -Math.sign(aside), .41 + k * .82));
  const cone = tinted([
    [new THREE.BoxGeometry(.44, .05, .44).translate(0, -.33, 0), 0x17181b],
    [new THREE.CylinderGeometry(.03, .16, .66, 14).translate(0, .01, 0), 0xe2500c],
    [new THREE.CylinderGeometry(.085, .118, .13, 14).translate(0, .06, 0), 0xe9ecef],
  ]);
  const slats: [THREE.BufferGeometry, number][] = [[new THREE.BoxGeometry(.76, .76, .76), 0x1f150b]];
  for (const s of [-1, 1]) for (const t of [-.3, 0, .3]) {
    slats.push([new THREE.BoxGeometry(.82, .2, .03).translate(0, t, s * .395), 0x66391b], [new THREE.BoxGeometry(.03, .2, .82).translate(s * .395, t, 0), 0x5a3218], [new THREE.BoxGeometry(.2, .03, .82).translate(t, s * .395, 0), 0x66391b]);
  }
  const paint = (rough: number) => lamps.light(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, emissive: 0xffffff, emissiveIntensity: 0 }));
  const piles = [new Pile(cone, paint(.5), cones.map(c => ({ ...c, y: .36 })), .17), new Pile(tinted(slats), paint(.8), crates, .41)];
  const group = new THREE.Group();
  group.name = 'loose_props';
  group.add(...piles.map(p => p.mesh));
  return { group, count: cones.length + crates.length, update(dt: number, cars: readonly CarPhysics[], eye: THREE.Vector3): void { piles.forEach(p => p.update(Math.min(dt, .05), cars, eye)); } };
}
