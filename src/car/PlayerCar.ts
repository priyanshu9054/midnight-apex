import * as THREE from 'three';
import type { CarPhysics, CarSnapshot } from './CarPhysics';
import { CarEffects, type CarEffectState } from './CarEffects';
import { CarModel, loadCarTemplate, type CarId, type CarLook } from './CarModel';
import { GARAGE, NEON } from './garage';

/**
 * The player's car. Beyond what every car shows it carries real lights:
 * one headlight cone and one lamp at the tail for brakes and flames.
 */
export class PlayerCar {
  readonly model: CarModel;
  readonly effects: CarEffects;
  private inside = false;
  private readonly beam: THREE.SpotLight;
  private readonly tailLight = new THREE.PointLight(0xff1408, 0, 7, 2);
  private readonly fire = new THREE.Color(0xff8a3a);
  private readonly jet = new THREE.Color(0x6a7bff);

  private constructor(model: CarModel) {
    this.model = model;
    this.effects = new CarEffects(model, NEON[model.template.id] ?? 0x00a8ff, 1, 2.3);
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

  /** Dents, broken lamps and hot brakes. */
  wear(dt: number, car: CarPhysics, brake: number): void {
    this.model.damage.follow(dt, car, brake);
    this.model.glowBrakes();
  }

  /** Take the driver's seat, or give it back. */
  setInside(inside: boolean): void {
    if (this.inside === inside) return;
    this.inside = inside;
    this.model.inside = inside;
  }

  apply(dt: number, s: CarSnapshot, state: CarEffectState): void {
    const m = this.model;
    m.group.position.set(s.x, 0, s.z);
    m.group.rotation.set(0, s.yaw, 0);
    m.body.rotation.set(s.pitch, 0, s.roll);
    m.body.position.y = s.heave;
    for (let i = 0; i < 4; i++) m.setWheel(i, s.steerAngle, s.wheelSpin, s.travel[i]);
    m.setWheelBlur(s.speed);
    m.steer(s.steerAngle);
    m.cool(dt, state.rpm ?? 0);
    m.setGauges(s.speed * 3.6, state.rpm ?? 0);
    this.effects.update(dt, state, true);
    const lamps = m.damage.uniforms.uLamps.value;
    this.beam.intensity = 60 * CarEffects.dark * (lamps.x + lamps.y) / 2;
    // With one lamp gone the light comes from the other side.
    this.beam.position.x = (lamps.x - lamps.y) * .6;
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
