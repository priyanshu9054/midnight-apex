import * as THREE from 'three';
import type { CarSnapshot } from './CarPhysics';
import { CarEffects, type CarEffectState } from './CarEffects';
import { CarModel, loadCarTemplate, type CarId, type CarLook } from './CarModel';
import { GARAGE, SEATS } from './garage';

/** Helmet, chest, shoulders and upper arms, as centre from the seat and radii. The hands stay on the wheel. */
const DRIVER = [
  [0, .60, 0, .16, .16, .17], [0, .27, -.03, .24, .29, .18],
  [-.20, .36, 0, .11, .12, .11], [.20, .36, 0, .11, .12, .11],
  [-.21, .27, .14, .08, .11, .18], [.21, .27, .14, .08, .11, .18],
];

/** The same mesh less the parts of the driver you would be looking out of. */
function withoutDriver(full: THREE.BufferGeometry, [sx, sy, sz]: readonly number[]): THREE.BufferGeometry {
  const at = full.attributes.position, index = full.index!, kept: number[] = [];
  const inside = (i: number) => DRIVER.some(([x, y, z, rx, ry, rz]) =>
    ((at.getX(i) - sx - x) / rx) ** 2 + ((at.getY(i) - sy - y) / ry) ** 2 + ((at.getZ(i) - sz - z) / rz) ** 2 < 1);
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    if (!(inside(a) && inside(b) && inside(c))) kept.push(a, b, c);
  }
  const cut = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(full.attributes)) cut.setAttribute(name, attribute);
  cut.setIndex(kept);
  cut.boundingSphere = full.boundingSphere;
  return cut;
}

/**
 * The player's car. Beyond what every car shows it carries real lights:
 * one headlight cone and one lamp at the tail for brakes and flames.
 */
export class PlayerCar {
  readonly model: CarModel;
  readonly effects: CarEffects;
  private inside = false;
  private cabin?: THREE.Mesh;
  private full?: THREE.BufferGeometry;
  private empty?: THREE.BufferGeometry;
  private readonly beam: THREE.SpotLight;
  private readonly tailLight = new THREE.PointLight(0xff1408, 0, 7, 2);
  private readonly fire = new THREE.Color(0xff8a3a);
  private readonly jet = new THREE.Color(0x6a7bff);

  private constructor(model: CarModel) {
    this.model = model;
    this.effects = new CarEffects(model, 0x00a8ff, 1, 2.3);
    const beam = this.beam = new THREE.SpotLight(0xdce9ff, 60, 85, .42, .9, 1.55);
    beam.position.set(0, .72, 2.35);
    beam.target.position.set(0, -.9, 24);
    model.body.add(beam, beam.target);
    this.tailLight.position.set(0, .34, -3.1);
    model.body.add(this.tailLight);
  }

  static async create(id: CarId = 'r34', look?: Partial<CarLook>): Promise<PlayerCar> {
    return new PlayerCar(new CarModel(await loadCarTemplate(id), { ...GARAGE[id], ...look }));
  }

  /** Take the driver's seat, or give it back. */
  setInside(inside: boolean): void {
    if (this.inside === inside) return;
    this.inside = inside;
    if (!this.cabin) {
      const part = this.model.template.body[0].find(p => p.role === 'solid')!;
      this.model.body.traverse(o => { if (o instanceof THREE.Mesh && o.geometry === part.geometry) this.cabin = o; });
      if (!this.cabin) return;
      this.full = part.geometry;
      this.empty = withoutDriver(part.geometry, SEATS[this.model.template.id].driver);
    }
    this.cabin.geometry = inside ? this.empty! : this.full!;
  }

  apply(dt: number, s: CarSnapshot, state: CarEffectState): void {
    const m = this.model;
    m.group.position.set(s.x, 0, s.z);
    m.group.rotation.set(0, s.yaw, 0);
    m.body.rotation.set(s.pitch, 0, s.roll);
    m.body.position.y = s.heave;
    for (let i = 0; i < 4; i++) m.setWheel(i, s.steerAngle, s.wheelSpin, s.travel[i]);
    m.setWheelBlur(s.speed);
    this.effects.update(dt, state, true);
    this.beam.intensity = 60 * CarEffects.dark;
    const burn = this.effects.burning;
    if (burn > .05) {
      this.tailLight.color.copy(state.nitro > .3 ? this.jet : this.fire);
      this.tailLight.intensity = 7 * burn * (.75 + .5 * Math.random());
    } else {
      this.tailLight.color.setHex(0xff1408);
      this.tailLight.intensity = (.12 + (state.brake > .04 ? .5 : 0)) * CarEffects.dark;
    }
  }
}
