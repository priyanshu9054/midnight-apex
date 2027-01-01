import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import type { CarEffectState } from './CarEffects';
import { PlayerCar } from './PlayerCar';
import { buildProceduralCar, createCarMaterials, type CarRig } from './ProceduralCar';
import type { CarSnapshot } from './CarPhysics';
import type { CarId, CarLook } from './CarModel';
import { live } from '../config/tuning';
import { clamp, damp, lerp } from '../util/math';

const GLB_PATH = 'models/car.glb';
/** three.js ships this decoder; it is copied into public/ by the build. */
const DRACO_PATH = 'draco/';

export interface CarVisualOptions {
  model?: CarId;
  look?: Partial<CarLook>;
  paintColor?: number;
  underglowColor?: number;
  headlights?: boolean;
}

/**
 * Owns everything you can see of the player's car and drives it from a physics
 * snapshot. Deliberately knows nothing about how the car got there.
 *
 * The chosen car is used whenever its model loads. The earlier hand-built car,
 * and behind that a generated one, only stand in if the file is missing.
 */
export class CarVisual {
  readonly group = new THREE.Group();
  rig!: CarRig;
  source: 'glb' | 'procedural' = 'procedural';
  hero?: PlayerCar;

  private wheelOrder: THREE.Object3D[] = [];
  private steerTargets: THREE.Object3D[] = [];
  private headlightL?: THREE.SpotLight;
  private headlightR?: THREE.SpotLight;
  private underglowLight?: THREE.PointLight;
  private flames: THREE.Mesh[] = [];
  private reverse?: THREE.MeshStandardMaterial;
  private brakeMix = 0;
  private glowPulse = 0;
  /** Resting height of the wheel nodes, read from the model that was loaded. */
  private wheelCentreY = 0.34;

  /** The node that sits on the road. */
  get root(): THREE.Object3D { return this.hero?.model.group ?? this.rig.root; }

  async load(options: CarVisualOptions = {}): Promise<this> {
    try {
      this.hero = await PlayerCar.create(options.model, options.look);
      this.source = 'glb';
      this.group.add(this.hero.model.group);
      return this;
    } catch (error) {
      console.warn('[car] the detailed model did not load, using the earlier car.', error);
    }
    const materials = createCarMaterials(options.paintColor, options.underglowColor);
    const glb = await tryLoadGlb(materials);
    this.rig = glb ?? buildProceduralCar(materials);
    this.source = glb ? 'glb' : 'procedural';
    this.group.add(this.rig.root);
    if (glb) {
      this.addGroundLighting();
      this.reverse = findMaterial(glb.root,'reverse') as THREE.MeshStandardMaterial;
      if (this.reverse) this.reverse.emissive.setHex(0xd5e7ff);
      if (options.paintColor !== undefined) this.setPaintColor(options.paintColor);
    }

    this.wheelOrder = [
      this.rig.wheels.wheel_FL,
      this.rig.wheels.wheel_FR,
      this.rig.wheels.wheel_RL,
      this.rig.wheels.wheel_RR,
    ];
    this.steerTargets = [this.rig.wheels.wheel_FL, this.rig.wheels.wheel_FR];
    this.wheelCentreY = this.rig.wheels.wheel_FL.position.y || 0.34;

    if (options.headlights !== false) this.addHeadlights();
    this.addExhaustFlames();
    return this;
  }

  setPaintColor(hex: number): void {
    if (this.hero) { this.hero.model.paint.color.setHex(hex); return; }
    this.rig.materials.paint.color.setHex(hex);
  }

  setUnderglowColor(hex: number): void {
    if (this.hero) { this.hero.effects.setUnderglow(hex); return; }
    this.rig.materials.underglow.color.setHex(hex);
    this.underglowLight?.color.setHex(hex);
  }

  /**
   * Place the car from an interpolated snapshot.
   * `dt` is real frame time — only used for visual smoothing, never physics.
   */
  apply(
    dt: number,
    s: CarSnapshot,
    state: CarEffectState & { rearGripMul: number },
  ): void {
    if (this.hero) { this.hero.apply(dt, s, state); return; }
    const root = this.rig.root;
    root.position.set(s.x, 0, s.z);
    root.rotation.set(0, s.yaw, 0);

    // Chassis attitude. Applied to the body only so the wheels stay planted.
    this.rig.body.rotation.set(s.pitch, 0, s.roll);
    this.rig.body.position.y = s.heave;

    for (let i = 0; i < this.wheelOrder.length; i++) {
      const w = this.wheelOrder[i];
      const isFront = i < 2;
      // Suspension travel follows roll and pitch, opposite sides out of phase.
      const side = i % 2 === 0 ? -1 : 1;
      const travel = (isFront ? -s.pitch : s.pitch) * 1.4 + side * s.roll * 1.1;
      const limit = live.body.wheelTravel;
      w.position.y = this.wheelCentreY + clamp(travel * 0.35, -limit, limit);
      w.rotation.set(0, 0, 0);
      if (isFront) w.rotateY(s.steerAngle);
      w.rotateX(s.wheelSpin);
      // Spinning wheels blur out; locked wheels under the handbrake do not.
      if (!isFront && state.rearGripMul < 0.5) w.rotateX(Math.sin(performance.now() * 0.02) * 0.05);
    }
    void this.steerTargets;

    // Brake lights brighten rather than switch on.
    this.brakeMix = damp(this.brakeMix, state.brake > 0.02 ? 1 : 0, 16, dt);
    this.rig.materials.taillight.emissiveIntensity = lerp(2.2, 5.5, this.brakeMix);

    // Underglow breathes gently and flares with nitro.
    this.glowPulse += dt;
    const glowBase = 0.42 + Math.sin(this.glowPulse * 2.1) * 0.06;
    this.rig.materials.underglow.opacity = glowBase * 0.75 + state.nitro * 0.35;
    if (this.underglowLight) this.underglowLight.intensity = 0.9 + state.nitro * 2.4;

    if (this.reverse) this.reverse.emissiveIntensity = state.reverse ? 3 : 0;
    const flame = Math.max(state.nitro, state.backfire*4);
    // Exhaust flames.
    for (const f of this.flames) {
      const lit = flame > 0.05;
      f.visible = lit;
      (f.material as THREE.MeshBasicMaterial).color.setHex(state.nitro > .2 ? 0x519fff : 0xff8732);
      if (!lit) continue;
      const flicker = 0.7 + Math.random() * 0.6;
      f.scale.set(flicker * 0.9, flicker * 0.9, flame * flicker * 1.6);
      (f.material as THREE.MeshBasicMaterial).opacity = 0.55 * flame * flicker;
    }
  }

  private addGroundLighting(): void {
    // Keep the contact patch level as the sprung chassis pitches and rolls.
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    const { underglow } = this.rig.materials;
    const shadow = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({
      color: 0x000000,
      map: underglow.map,
      transparent: true,
      depthWrite: false,
      opacity: 0.95,
    }));
    shadow.scale.set(3.8, 1, 7.2);
    shadow.position.y = 0.026;
    shadow.renderOrder = 2;
    this.rig.root.add(shadow);

    for (const side of [-1, 1]) {
      const pool = new THREE.Mesh(plane, underglow);
      pool.scale.set(1.85, 1, 5.2);
      pool.position.set(side * 0.82, 0.033, 0);
      pool.renderOrder = 3;
      this.rig.root.add(pool);
    }
  }

  private addHeadlights(): void {
    const make = (marker: THREE.Object3D) => {
      const light = new THREE.SpotLight(0xdce9ff, 32, 72, Math.PI * 0.22, 0.75, 1.85);
      // Sit the emitter just ahead of the bodywork so the car never lights itself.
      light.position.set(marker.position.x, marker.position.y, marker.position.z + 0.35);
      light.castShadow = false;
      const target = new THREE.Object3D();
      target.position.set(marker.position.x * 0.5, -1.6, marker.position.z + 22);
      this.rig.body.add(target);
      light.target = target;
      this.rig.body.add(light);
      return light;
    };
    this.headlightL = make(this.rig.markers.headlight_L);
    this.headlightR = make(this.rig.markers.headlight_R);

    // Low and weak on purpose: this should wash the tarmac, not light the rims.
    this.underglowLight = new THREE.PointLight(this.rig.materials.underglow.color.getHex(), 0.9, 5.5, 2);
    this.underglowLight.position.set(0, 0.1, 0);
    this.rig.body.add(this.underglowLight);
    void this.headlightL;
    void this.headlightR;
  }

  private addExhaustFlames(): void {
    const geo = new THREE.ConeGeometry(0.075, 0.9, 10, 1, true);
    geo.rotateX(Math.PI * 0.5);
    geo.translate(0, 0, -0.45);
    for (const marker of [this.rig.markers.exhaust_L, this.rig.markers.exhaust_R]) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff8732,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const flame = new THREE.Mesh(geo, mat);
      flame.position.copy(marker.position);
      flame.visible = false;
      flame.renderOrder = 3;
      this.rig.body.add(flame);
      this.flames.push(flame);
    }
  }
}

/**
 * Loads public/models/car.glb when it exists and adapts it to the rig contract.
 * A missing file is the normal case, not an error.
 */
async function tryLoadGlb(materials: ReturnType<typeof createCarMaterials>): Promise<CarRig | null> {
  // A dev server happily answers a missing path with index.html, so a 200 is
  // not proof of anything. Only the glTF magic number is.
  let buffer: ArrayBuffer;
  try {
    const res = await fetch(GLB_PATH);
    if (!res.ok) return null;
    buffer = await res.arrayBuffer();
  } catch {
    return null;
  }
  if (buffer.byteLength < 12) return null;
  if (new DataView(buffer).getUint32(0, true) !== 0x46546c67) return null; // 'glTF'

  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath(DRACO_PATH);
  loader.setDRACOLoader(draco);

  let gltf;
  try {
    gltf = await loader.parseAsync(buffer, '');
  } catch (err) {
    console.warn('[car] car.glb failed to parse, using the procedural car instead.', err);
    return null;
  } finally {
    draco.dispose();
  }
  const root = gltf.scene;
  root.name = 'car_root';

  const need = ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'] as const;
  const wheels = {} as CarRig['wheels'];
  for (const n of need) {
    const node = root.getObjectByName(n);
    if (!node) {
      console.warn(`[car] ${GLB_PATH} is missing node "${n}" — falling back to the procedural car.`);
      return null;
    }
    wheels[n] = node;
  }

  const body = (root.getObjectByName('body') as THREE.Group) ?? root;
  const markers = {
    exhaust_L: root.getObjectByName('exhaust_L') ?? placeholder('exhaust_L', -0.42, 0.3, -2.24),
    exhaust_R: root.getObjectByName('exhaust_R') ?? placeholder('exhaust_R', 0.42, 0.3, -2.24),
    headlight_L: root.getObjectByName('headlight_L') ?? placeholder('headlight_L', -0.68, 0.68, 2.2),
    headlight_R: root.getObjectByName('headlight_R') ?? placeholder('headlight_R', 0.68, 0.68, 2.2),
    underglow: root.getObjectByName('underglow') ?? placeholder('underglow', 0, 0.06, 0),
  };
  for (const m of Object.values(markers)) if (!m.parent) body.add(m);

  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // glTF transmission is costly and renders very dark at night. Trade it
    // for a plain tinted, reflective pane, which reads better and is cheaper.
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const phys = mat as THREE.MeshPhysicalMaterial;
      if (phys?.name === 'rubber' && !phys.bumpMap) {
        const pixels = Uint8Array.from({length: 128*128}, () => 70+Math.random()*110);
        const tread = new THREE.DataTexture(pixels,128,128,THREE.RedFormat);
        tread.wrapS = tread.wrapT = THREE.RepeatWrapping;
        tread.repeat.set(16,16);
        tread.needsUpdate = true;
        phys.bumpMap = tread;
        phys.bumpScale = .00064;
      }
      if (phys?.name === 'glass') {
        phys.transmission = 0;
        phys.transparent = true;
        phys.opacity = 0.62;
        phys.roughness = 0.08;
        phys.metalness = 0.25;
        phys.envMapIntensity = 2.4;
      }
    }
  });

  // Re-bind the named materials the garage recolours, if the GLB uses them.
  const paint = findMaterial(root, 'paint');
  const tail = findMaterial(root, 'taillight');

  return {
    root,
    body,
    wheels,
    markers,
    materials: {
      ...materials,
      paint: (paint as THREE.MeshPhysicalMaterial) ?? materials.paint,
      taillight: (tail as THREE.MeshStandardMaterial) ?? materials.taillight,
    },
    brakeLights: (tail as THREE.MeshStandardMaterial) ?? materials.taillight,
    dispose() {
      root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    },
  };
}

function placeholder(name: string, x: number, y: number, z: number): THREE.Object3D {
  const o = new THREE.Object3D();
  o.name = name;
  o.position.set(x, y, z);
  return o;
}

function findMaterial(root: THREE.Object3D, name: string): THREE.Material | null {
  let found: THREE.Material | null = null;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (found || !mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) if (m?.name === name) found = m;
  });
  return found;
}
