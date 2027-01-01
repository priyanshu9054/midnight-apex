import * as THREE from 'three';
import type { CarPhysics, CarSnapshot } from './CarPhysics';
import { CarEffects, type CarEffectState } from './CarEffects';
import { CarModel, loadCarTemplate, type CarId, type CarLook } from './CarModel';
import { GARAGE } from './garage';

export interface RivalLook { model: CarId; look?: Partial<CarLook>; underglow?: number }

/** A racer other than the player: the same models, drawn with less detail as they get further away. */
export class RivalVisual {
  readonly group: THREE.Group;
  readonly model: CarModel;
  private readonly effects: CarEffects;
  private level: 0 | 1 | 2 = 0;

  private constructor(model: CarModel, underglow: number | null) {
    this.model = model;
    this.group = model.group;
    this.effects = new CarEffects(model, underglow, .8);
  }

  static async create({ model, look, underglow }: RivalLook): Promise<RivalVisual> {
    const template = await loadCarTemplate(model);
    return new RivalVisual(new CarModel(template, { ...GARAGE[model], ...look }), underglow ?? null);
  }

  /** Dents, broken lamps and hot brakes, from the car that drives. */
  wear(dt: number, car: CarPhysics, brake: number): void {
    this.model.damage.follow(dt, car, brake);
    this.model.glowBrakes();
  }

  apply(dt: number, s: CarSnapshot, state: CarEffectState, distance: number): void {
    const m = this.model;
    m.group.position.set(s.x, 0, s.z);
    m.group.rotation.set(0, s.yaw, 0);
    m.body.rotation.set(s.pitch, 0, s.roll);
    m.body.position.y = s.heave;
    // A little further out to let go of a model than to take it up, so that none flickers at the border.
    this.level = distance < (this.level === 0 ? 14 : 13) ? 0 : distance < (this.level === 2 ? 46 : 49) ? 1 : 2;
    m.setLevel(this.level);
    if (distance < 46) {
      for (let i = 0; i < 4; i++) m.setWheel(i, s.steerAngle, s.wheelSpin, s.travel[i]);
      m.setWheelBlur(s.speed);
      m.steer(s.steerAngle);
      m.cool(dt, state.rpm ?? 0);
    }
    this.effects.update(dt, state, distance < 90);
  }
}
