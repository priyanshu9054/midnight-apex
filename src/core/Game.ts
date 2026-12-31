import * as THREE from 'three';
import { RendererCore, type QualityPreset } from './Renderer';
import { Input } from './Input';
import { CarPhysics, type CarSnapshot } from '../car/CarPhysics';
import { CarVisual } from '../car/CarVisual';
import { ChaseCamera } from '../camera/ChaseCamera';
import { buildTestTrack } from '../world/TestTrack';
import { buildStreetDistrict } from '../world/Street';
import { buildNightEnvironment, type NightEnvironment } from '../world/Environment';
import { HUD } from '../ui/HUD';
import { TuningPanel } from '../ui/TuningPanel';
import { live } from '../config/tuning';
import { angleDelta, lerp } from '../util/math';

const emptySnapshot = (): CarSnapshot => ({
  x: 0,
  z: 0,
  yaw: 0,
  roll: 0,
  pitch: 0,
  heave: 0,
  steerAngle: 0,
  wheelSpin: 0,
  speed: 0,
});

export class Game {
  readonly core: RendererCore;
  readonly input: Input;
  readonly physics = new CarPhysics();
  readonly car = new CarVisual();
  readonly camera: ChaseCamera;
  readonly hud = new HUD();
  readonly tuner: TuningPanel;

  /** Both scenes expose the same shape, so the game does not care which. */
  private track!: {
    group: THREE.Group;
    collision: import('../world/SegmentField').SegmentField;
    spawn: { x: number; z: number; yaw: number };
    length: number;
    stats: { barrierSegments: number };
  };
  scene_name: 'street' | 'track' = 'street';
  private env!: NightEnvironment;
  /** Set once init() has finished. The smoke test waits on this. */
  ready = false;
  /** Debug noclip. Used to measure top speed without a 1.6 km lap limit. */
  collisionEnabled = true;
  private running = false;
  private paused = false;
  /** When set, the game stops driving the camera. Used by the garage and by
   *  the automated screenshot pass. */
  freeCamera = false;
  private rafId = 0;

  private accumulator = 0;
  private lastTime = 0;
  private sessionTime = 0;

  private readonly prev = emptySnapshot();
  private readonly curr = emptySnapshot();
  private readonly blend = emptySnapshot();

  // FPS/draw-call readout, sampled twice a second so it stays readable.
  private frameCount = 0;
  private statTimer = 0;
  private fps = 0;

  constructor(container: HTMLElement) {
    this.core = new RendererCore(container);
    this.input = new Input();
    this.camera = new ChaseCamera(this.core.camera);
    this.tuner = new TuningPanel();
  }

  async init(onProgress?: (msg: string) => void): Promise<void> {
    onProgress?.(this.scene_name === 'street' ? 'Lighting the boulevard' : 'Laying tarmac');
    this.track = this.scene_name === 'street' ? buildStreetDistrict() : buildTestTrack();
    this.core.scene.add(this.track.group);

    onProgress?.('Lighting the sky');
    this.env = buildNightEnvironment(this.core.renderer, this.core.scene);

    onProgress?.('Building the car');
    await this.car.load();
    this.core.scene.add(this.car.group);

    // Spawn a little behind the line so the first thing you see is the straight.
    this.physics.setSpawn(this.track.spawn.x, this.track.spawn.z, this.track.spawn.yaw);
    this.physics.snapshot(this.prev);
    this.physics.snapshot(this.curr);
    this.camera.reset(this.curr);

    this.ready = true;
    onProgress?.('Ready');
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  setQuality(preset: QualityPreset): void {
    this.core.setQuality(preset);
  }

  private frame = (now: number) => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.frame);

    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    // A long stall (tab switch, GC) must not be replayed as real time.
    const dt = Math.min(rawDt, 0.25);

    this.handleActions();

    if (!this.paused) {
      this.stepPhysics(dt);
      this.sessionTime += dt;
    }

    this.render(dt);
    this.updateStats(dt);
  };

  /**
   * Fixed 120 Hz physics with render interpolation, so the handling is
   * identical whether the display runs at 30, 60 or 144 Hz.
   */
  private stepPhysics(dt: number): void {
    const stepTime = 1 / live.sim.hz;
    this.accumulator += dt;

    let steps = 0;
    while (this.accumulator >= stepTime && steps < live.sim.maxStepsPerFrame) {
      this.physics.snapshot(this.prev);
      this.physics.step(stepTime, this.input.sample(), this.collisionEnabled ? this.track.collision : null);
      this.physics.snapshot(this.curr);
      this.accumulator -= stepTime;
      steps++;
    }
    if (steps === live.sim.maxStepsPerFrame) this.accumulator = 0;
  }

  private render(dt: number): void {
    const alpha = this.paused ? 1 : Math.min(1, this.accumulator * live.sim.hz);
    interpolate(this.prev, this.curr, alpha, this.blend);

    this.car.apply(dt, this.blend, {
      brake: this.input.driver.brake,
      nitroBlend: this.physics.nitroBlend,
      rearGripMul: this.physics.rearGripMul,
      reverse: this.physics.gear === 0,
    });

    if (!this.freeCamera) {
      this.camera.update(
        dt,
        this.blend,
        this.physics.slipAngle,
        this.physics.nitroBlend,
        this.physics.lastImpact,
      );
    }

    this.hud.update({
      speedKmh: this.physics.speedKmh,
      rpm: this.physics.rpm,
      gear: this.physics.gear,
      nitro: this.physics.nitroCharge,
      nitroActive: this.physics.nitroActive,
      driftScore: this.physics.driftScore,
      driftCombo: this.physics.driftCombo,
      drifting: this.physics.driftCombo > 0,
      timeSeconds: this.sessionTime,
    });

    // Keep the sky centred on the camera so it never clips the far plane.
    this.env.sky.position.copy(this.core.camera.position);

    this.core.render();
  }

  private handleActions(): void {
    if (this.input.consume('camera')) this.camera.toggle();
    if (this.input.consume('reset')) {
      this.physics.reset();
      this.physics.snapshot(this.prev);
      this.physics.snapshot(this.curr);
      this.camera.reset(this.curr);
      this.accumulator = 0;
    }
    if (this.input.consume('pause')) {
      this.paused = !this.paused;
      this.hud.setPaused(this.paused);
    }
    if (this.input.consume('tuning')) this.tuner.toggle();
  }

  private updateStats(dt: number): void {
    this.frameCount++;
    this.statTimer += dt;
    if (this.statTimer < 0.5) return;
    this.fps = this.frameCount / this.statTimer;
    this.frameCount = 0;
    this.statTimer = 0;

    const info = this.core.info;
    this.hud.setDebug({
      fps: this.fps,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      physicsHz: live.sim.hz,
      camera: this.camera.mode,
      carSource: this.car.source,
    });
  }

  /** Exposed for the smoke test and the perf report. */
  get debugStats() {
    const info = this.core.info;
    return {
      fps: this.fps,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      programs: info.programs?.length ?? 0,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      trackLength: this.track?.length ?? 0,
      barrierSegments: this.track?.stats.barrierSegments ?? 0,
      scene: this.scene_name,
      carSource: this.car.source,
    };
  }

  get scene(): THREE.Scene {
    return this.core.scene;
  }
}

function interpolate(a: CarSnapshot, b: CarSnapshot, t: number, out: CarSnapshot): void {
  out.x = lerp(a.x, b.x, t);
  out.z = lerp(a.z, b.z, t);
  out.yaw = a.yaw + angleDelta(a.yaw, b.yaw) * t;
  out.roll = lerp(a.roll, b.roll, t);
  out.pitch = lerp(a.pitch, b.pitch, t);
  out.heave = lerp(a.heave, b.heave, t);
  out.steerAngle = lerp(a.steerAngle, b.steerAngle, t);
  out.wheelSpin = a.wheelSpin + angleDelta(a.wheelSpin, b.wheelSpin) * t;
  out.speed = lerp(a.speed, b.speed, t);
}
