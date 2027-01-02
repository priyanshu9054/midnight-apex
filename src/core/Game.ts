import * as THREE from 'three';
import { RendererCore, type QualityPreset } from './Renderer';
import type { HazeLamp } from './DepthFx';
import { Race, READY } from './Race';
import { Mix, MotorAudio } from './MotorAudio';
import { Particles } from '../world/Particles';
import { loadPeople } from '../world/People';
import { RivalVisual } from '../car/RivalVisual';
import { CarEffects } from '../car/CarEffects';
import { SPECS } from '../car/specs';
import { recallLevel } from './level';
import { lineup, type Racer } from './roster';
import { eyesOf } from '../car/garage';
import type { CarId, CarLook } from '../car/CarModel';
import { RaceGrid } from '../world/RaceGrid';
import { spectators } from '../world/dressing';
import { gentleHeight, gentlePitch, standAt, streetHeight, streetPitch, streetRoll } from '../world/height';
import { Input } from './Input';
import { CarPhysics, type CarSnapshot } from '../car/CarPhysics';
import { CarVisual } from '../car/CarVisual';
import { ChaseCamera } from '../camera/ChaseCamera';
import { buildTestTrack } from '../world/TestTrack';
import { buildStreetDistrict } from '../world/Street';
import { NightWeather } from '../world/weather';
import { buildIsland, type Island } from '../world/island/Island';
import { buildArena, type Arena } from '../world/arena/Arena';
import { air } from '../world/island/air';
import { buildNightEnvironment, Reflections, type NightEnvironment } from '../world/Environment';
import { HUD } from '../ui/HUD';
import type { ChartFacts } from '../ui/Chart';
import { TuningPanel } from '../ui/TuningPanel';
import { live } from '../config/tuning';
import { TRACKS, trackAfter, trackById, type TrackId } from '../config/tracks';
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
  deck: 0,
  travel: [0, 0, 0, 0],
});

const LAMPLIGHT = new THREE.Color(.55, .58, .66);

export class Game {
  readonly core: RendererCore;
  readonly input: Input;
  readonly physics: CarPhysics;
  readonly car = new CarVisual();
  readonly camera: ChaseCamera;
  race?: Race;
  private grid?: RaceGrid;
  private readonly opponents: { visual: RivalVisual; prev: CarSnapshot; curr: CarSnapshot; blend: CarSnapshot }[] = [];
  private sprintFinish?: THREE.Mesh;
  private readonly field: Racer[];
  private readonly glows: THREE.Color[];
  readonly hud: HUD;
  readonly tuner: TuningPanel;

  /** Both scenes expose the same shape, so the game does not care which. */
  private track!: {
    group: THREE.Group;
    updateStreet?: (position: THREE.Vector3, reflections: boolean) => void;
    updateLife?: (dt: number, eye: THREE.Vector3) => void;
    setMirror?: (width: number) => void;
    collision: import('../car/CarPhysics').CollisionWorld;
    spawn: { x: number; z: number; yaw: number };
    length: number;
    stats: { barrierSegments: number };
  };
  scene_name: TrackId | 'track' = 'street';
  private env?: NightEnvironment;
  /** Over the city and the docks. The island sees to its own. */
  private weather?: NightWeather;
  island?: Island;
  arena?: Arena;
  /** Headlights in damp air, the player's first. */
  private beams: HazeLamp[] = [];
  /** Every car on the road, for whatever can be knocked over. */
  private cars: CarPhysics[] = [];
  private reflections?: Reflections;
  /** Set once init() has finished. The smoke test waits on this. */
  ready = false;
  /** Debug noclip. Used to measure top speed without a 1.6 km lap limit. */
  collisionEnabled = true;
  private running = false;
  private paused = false;
  /** When set, the game stops driving the camera. Used by the garage and by
   *  the automated screenshot pass. */
  freeCamera = false;
  /** Names and shores for the big map. */
  private chart?: ChartFacts;
  /** The names of this track and the next, for the HUD. */
  private get place() {
    const { title, local } = trackById(this.scene_name) ?? TRACKS[0];
    return { title, local, other: trackAfter(this.scene_name).title };
  }
  private rafId = 0;

  private throttleHeld = false;
  /** Water under the player's wheels, and whether a lamp broke this frame, for the sound. */
  private splash = 0;
  private shatter = false;
  private particles?: Particles;
  /** How good the rivals are, as picked on the start screen. */
  private readonly level = recallLevel();
  private finishTime = 0;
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

  /** `mine` is the player's car and how it is dressed. `audio` may already be playing music from the menus. */
  constructor(container: HTMLElement | RendererCore, private readonly mine: { car: CarId; look?: Partial<CarLook> } = { car: 'r34' },
    private readonly audio = new MotorAudio(), driver = '') {
    this.core = container instanceof RendererCore ? container : new RendererCore(container);
    this.physics = new CarPhysics(SPECS[mine.car]);
    this.field = lineup(mine.car, driver, Math.random, this.level);
    this.glows = this.field.map((r,i) => new THREE.Color(i ? r.underglow ?? 0 : 0x1a52ff));
    this.hud = new HUD(SPECS[mine.car]);
    this.input = new Input();
    this.camera = new ChaseCamera(this.core.camera);
    this.camera.eyes = eyesOf(mine.car);
    this.tuner = new TuningPanel();
    this.audio.onNote = text => this.hud.note(text);
    this.hud.onWeather = () => this.changeWeather();
  }

  async init(onProgress?: (msg: string) => void): Promise<void> {
    onProgress?.({ street: 'Lighting the boulevard', track: 'Laying tarmac', island: 'Raising the island', arena: 'Opening the docks' }[this.scene_name]);
    const district = this.scene_name === 'street' ? buildStreetDistrict() : undefined;
    const island = this.island = this.scene_name === 'island' ? await buildIsland(this.core.renderer, this.core.scene) : undefined;
    const arena = this.arena = this.scene_name === 'arena' ? buildArena() : undefined;
    const venue = district ?? island ?? arena;
    this.track = venue ?? buildTestTrack();
    this.core.scene.add(this.track.group);
    if (island) {
      this.core.camera.far = 6000;
      this.core.camera.updateProjectionMatrix();
    } else {
      onProgress?.('Lighting the sky');
      this.env = buildNightEnvironment(this.core.renderer, this.core.scene);
      arena?.air(this.core.scene, this.env.sky);
    }

    onProgress?.('Building the car');
    await this.car.load({ model: this.mine.car, look: this.mine.look });
    this.core.scene.add(this.car.group);
    // Somebody at every wheel. A car without them still drives.
    const people = loadPeople().catch(error => { console.warn('[drivers] unavailable', error); return undefined; });
    await people.then(p => p && this.car.hero?.model.seat(p, this.field[0].person, 0, !!arena));

    // Spawn a little behind the line so the first thing you see is the straight.
    this.physics.setSpawn(this.track.spawn.x, this.track.spawn.z, this.track.spawn.yaw);
    if (venue) {
      this.race = new Race(venue.circuit, this.physics, this.field);
      const start = new THREE.Vector3(venue.spawn.x,0,venue.spawn.z);
      this.grid = new RaceGrid(this.scene,start,venue.spawn.yaw,!!arena);
      this.cars = this.race.drivers.map(d => d.car);
      if (!district) { standAt(0); Mix.gather(venue.spawn.x,venue.spawn.z,venue.spawn.yaw); }
      onProgress?.('Calling the crew');
      const crowd = this.grid.populate(this.scene,district ? spectators(district.circuit).filter(p => p.y > 2 || district.clear(p.x, p.z)) : (island ?? arena)!.people, !island)
        .catch(error => console.warn('[crowd] unavailable', error));
      const rivals = await Promise.all(this.field.slice(1).map(({ spec, look, underglow }) =>
        RivalVisual.create({ model: SPECS[spec].model, look, underglow })));
      for (const visual of rivals) {
        this.scene.add(visual.group);
        this.opponents.push({visual, prev:emptySnapshot(), curr:emptySnapshot(), blend:emptySnapshot()});
      }
      await people.then(p => p && this.opponents.forEach(({ visual }, i) => visual.model.seat(p, this.field[i + 1].person, 1, !!arena)));
      const finish = this.race.sprintRoute.at(-1)!;
      const previous = this.race.sprintRoute.at(-2)!;
      standAt(0);
      const stripe = new THREE.PlaneGeometry(18,.65).rotateX(-Math.PI/2);
      this.sprintFinish = new THREE.Mesh(stripe, new THREE.MeshBasicMaterial({color:0xffdfac}));
      this.sprintFinish.position.set(finish.x,streetHeight(finish.x,finish.z)+.035,finish.z);
      this.sprintFinish.rotation.y = Math.atan2(finish.x-previous.x,finish.z-previous.z);
      this.scene.add(this.sprintFinish);
      this.snapRivals();
      if (arena) void crowd.then(() => this.grid!.lamplight(arena.lamplight.sky, arena.lamplight.ground));
      await Promise.all([crowd, (district ?? arena)?.loadFleet().catch(error => console.warn('[parked cars] using the simple models', error)),
        arena?.loadHall().catch(error => console.error('[garage] could not be loaded', error)),
        (district ?? arena)?.loadClutter().catch(error => console.warn('[props] could not be loaded', error))]);
    }
    if (this.env && (district ?? arena)) {
      const { curve } = (district ?? arena)!.circuit;
      this.weather = new NightWeather(this.core.renderer, this.scene, this.env, this.track.group, [...curve.getSpacedPoints(160), ...arena?.circuit.branch.points ?? []]);
    }
    this.chart = arena?.chart ?? (district ? { places: [{ name: 'Boulevard', x: 0, z: 0 }, { name: 'Port road', x: 122, z: 0 }] } : undefined);
    this.particles = new Particles(this.scene);
    this.beams = [this.car.group, ...this.opponents].map(() => ({ at: new THREE.Vector3(), aim: new THREE.Vector3(), color: new THREE.Color(.80, .90, 1), cone: .93, power: 1.1 }));
    if (venue) this.core.haze.lamps.push(...(district ?? arena)?.haze ?? [], ...this.beams);
    this.physics.snapshot(this.prev);
    this.physics.snapshot(this.curr);
    this.camera.reset(this.curr);
    const walls = this.track.collision;
    if (walls.sight) this.camera.sight = (ax,az,bx,bz) => walls.sight!(ax,az,bx,bz,this.blend.deck);

    if (district) {
      onProgress?.('Polishing the paint');
      this.reflections = new Reflections(this.core.renderer, this.scene);
      const cars = [this.car.group, ...this.opponents.map(o => o.visual.group)];
      this.track.updateStreet?.(this.car.root.position, false);
      this.reflections.bake([[0,-205],[0,-40],[0,160],[61,330],[122,150],[122,-150],[61,-330]]
        .map(([x,z]) => new THREE.Vector3(x,1.6+streetHeight(x,z),z)), cars);
      this.core.onQuality = q => {
        this.reflections!.enabled = q.probe;
        this.particles!.budget = q.particles;
        this.track.setMirror?.(q.mirror);
      };
      this.core.onQuality(this.core.settings);
      onProgress?.('Warming the tyres');
      // Once on each side of the city, because the two halves are never shown together.
      for (const [x,z] of [[122,0],[0,-205]]) {
        this.track.updateStreet?.(new THREE.Vector3(x,0,z), this.core.settings.mirror > 0);
        this.reflections.update(new THREE.Vector3(x,0,z), 0);
        this.core.prewarm();
      }
    }
    if (arena) {
      onProgress?.('Polishing the paint');
      this.reflections = new Reflections(this.core.renderer, this.scene, 700);
      const cars = [this.car.group, ...this.opponents.map(o => o.visual.group)];
      arena.updateStreet(this.car.root.position, false);
      this.reflections.bake(arena.vantage, cars);
      this.core.onQuality = q => {
        this.reflections!.enabled = q.probe;
        this.particles!.budget = q.particles;
        arena.setMirror(q.mirror);
      };
      this.core.onQuality(this.core.settings);
      onProgress?.('Warming the tyres');
      arena.updateStreet(this.car.root.position, this.core.settings.mirror > 0);
      this.reflections.update(this.car.root.position, 0);
      this.core.prewarm();
    }
    if (island) {
      onProgress?.('Polishing the paint');
      this.reflections = new Reflections(this.core.renderer, this.scene, 4200);
      this.core.onQuality = q => {
        this.reflections!.enabled = q.probe;
        this.particles!.budget = q.particles;
        island.setGrass(q.mirror > 700 ? 1 : q.mirror ? .55 : .2);
      };
      this.core.onQuality(this.core.settings);
      onProgress?.('Warming the tyres');
      island.update(0, this.core.camera);
      this.reflections.update(this.car.root.position, 0);
      this.core.prewarm();
    }
    this.ready = true;
    onProgress?.('Ready');
  }

  /** How thick the air is, and where the headlights point through it. */
  private mist() {
    const {haze} = this.core, day = this.island?.air.current;
    haze.thick = day ? day.dark ** 2 * (.10 + .10 * day.wet) : this.arena ? .16 : .20;
    if (this.weather) haze.thick *= 1 + .5 * this.weather.current.rain - .35 * this.weather.current.aurora;
    haze.ground = this.car.root.position.y;
    const point = (beam: HazeLamp, body: THREE.Object3D, s: CarSnapshot, pitch: number) => {
      const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      // Both lamps together, from just ahead of the nose, dipped a little.
      beam.aim.set(sin, -Math.sin(pitch) - .05, cos).normalize();
      beam.at.set(s.x + sin * 1.7, body.position.y + .62, s.z + cos * 1.7);
      beam.power = day ? 1.1 * day.dark : 1.1;
    };
    if (!this.beams.length) return;
    point(this.beams[0], this.car.root, this.blend, this.car.root.rotation.x);
    this.opponents.forEach((o, i) => point(this.beams[i + 1], o.visual.group, o.blend, o.visual.group.rotation.x));
  }

  /** Every car straight from the body shop, for a new race. */
  private repair() {
    this.car.hero?.model.damage.repair();
    this.opponents.forEach(({visual}) => visual.model.damage.repair());
  }

  /** What the people by the road see of the player. */
  private readonly act = { x: 0, y: 0, z: 0, thrill: 0 };
  private show() {
    const p = this.physics, {act} = this;
    act.x = this.blend.x; act.z = this.blend.z; act.y = this.car.root.position.y;
    // Revving on the spot counts for as much as coming past flat out; a slide or a flame for more.
    const revs = p.rpm > 4200 && p.speed < 6 ? .8 : 0, fast = Math.min(1,p.speed/48)*.8, slide = Math.min(1,Math.abs(p.driftAngle)*2.2)*(p.driftDir ? 1 : 0);
    act.thrill = Math.min(1.3,Math.max(revs,fast)+slide*.5+p.nitroBlend*.25);
    return act;
  }

  private snapRivals() {
    this.opponents.forEach((rival,i) => {
      const car = this.race!.drivers[i+1].car;
      car.snapshot(rival.prev);
      car.snapshot(rival.curr);
    });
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
    // A long stall (tab switch, GC) must not be replayed as real time. The first
    // frame can also be stamped earlier than start(), and time must never run back.
    const dt = Math.min(Math.max(rawDt, 0), 0.25);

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
      const input = this.input.sample();
      const world = this.collisionEnabled ? this.track.collision : null;
      if (this.race) {
        const pressed = input.throttle > .1;
        if (pressed && !this.throttleHeld && this.race.countdown > 3) this.race.start();
        this.throttleHeld = pressed;
        this.opponents.forEach(rival => copySnapshot(rival.curr,rival.prev));
        this.race.step(stepTime,input,world);
        this.opponents.forEach((rival,i) => this.race!.drivers[i+1].car.snapshot(rival.curr));
      } else {
        this.physics.step(stepTime,input,world);
      }
      this.physics.snapshot(this.curr);
      this.accumulator -= stepTime;
      steps++;
    }
    if (steps === live.sim.maxStepsPerFrame) this.accumulator = 0;
  }

  private render(dt: number): void {
    const alpha = this.paused ? 1 : Math.min(1, this.accumulator * live.sim.hz);
    interpolate(this.prev, this.curr, alpha, this.blend);

    const realDt = dt;
    if (this.paused) dt = 0;
    standAt(this.blend.deck);
    this.car.apply(dt, this.blend, {
      backfire: this.physics.backfire,
      brake: this.input.driver.brake,
      nitro: this.physics.nitroBlend,
      speed: this.physics.speed,
      rpm: this.physics.rpm,
      rearGripMul: this.physics.rearGripMul,
      reverse: this.physics.gear === 0,
    });

    if (this.race) {
      this.grid!.update(dt,this.race.countdown,this.core.camera.position,this.show());
      this.sprintFinish!.visible = this.race.mode === 'sprint';
      alignToRoad(this.car.root,this.blend);
      this.opponents.forEach((rival,i) => {
        const entry = this.race!.drivers[i+1];
        interpolate(rival.prev,rival.curr,alpha,rival.blend);
        const distance = Math.hypot(this.blend.x-rival.blend.x,this.blend.z-rival.blend.z);
        rival.visual.group.visible = distance < (this.island || this.arena ? 420 : 240) && this.race!.mode !== 'roam';
        if (!rival.visual.group.visible) return;
        standAt(rival.blend.deck);
        rival.visual.apply(dt,rival.blend,{
          brake: this.race!.countdown > 0 ? 1 : entry.controls.brake, backfire: entry.car.backfire, nitro: entry.car.nitroBlend,
          reverse: entry.car.gear === 0, speed: entry.car.speed,
        },distance);
        alignToRoad(rival.visual.group,rival.blend);
      });
    }

    if (this.particles && dt > 0) {
      standAt(this.physics.deck);
      const mine = this.car.hero;
      mine?.wear(dt,this.physics,this.input.driver.brake);
      this.particles.emit(this.physics,dt,this.glows[0],mine?.model.template.exhausts);
      this.splash = this.particles.splash;
      if (mine?.model.damage.shattered) { this.shatter = true; this.particles.glass(this.physics,mine.model.damage.shattered); }
      this.opponents.forEach(({visual},i) => {
        const {car,controls} = this.race!.drivers[i+1];
        visual.wear(dt,car,this.race!.countdown > 0 ? 0 : controls.brake);
        const away = Math.hypot(car.x-this.physics.x,car.z-this.physics.z);
        if (away > 60) return;
        standAt(car.deck);
        this.particles!.emit(car,dt,this.glows[i+1],away < 26 ? visual.model.template.exhausts : undefined);
        const broken = visual.model.damage.shattered;
        if (broken) this.particles!.glass(car,broken);
      });
      this.particles.update(dt);
    }

    if (!this.freeCamera) {
      this.finishTime = this.race?.finished ? this.finishTime+dt : 0;
      const outside = !!this.race && ((this.race.countdown > 3 && this.race.countdown < READY) || this.finishTime > 1.6);
      this.car.hero?.setInside(this.camera.mode === 'cockpit' && !outside);
      if (this.race && this.race.countdown > 3 && this.race.countdown < READY) {
        this.camera.introduction(this.blend,(READY-this.race.countdown)/(READY-3));
      } else if (this.finishTime > 1.6) this.camera.celebrate(dt,this.blend,this.finishTime);
      else this.camera.update(dt,this.blend,{
        slipAngle: this.physics.slipAngle, nitro: this.physics.nitroBlend, impact: this.physics.lastImpact,
        aLong: this.physics.aLong, rough: this.physics.loose,
      });
      if (this.race) {
        standAt(this.blend.deck);
        const cam = this.core.camera;
        this.camera.settle(dt,gentleHeight(cam.position.x,cam.position.z,this.blend.yaw),
          gentlePitch(this.blend.x,this.blend.z,this.blend.yaw),this.blend.speed);
      }
    }

    const events = this.race?.events ?? [];
    this.hud.update({
      speedKmh: this.physics.speedKmh,
      rpm: this.physics.rpm,
      gear: this.physics.gear,
      nitro: this.physics.nitroCharge,
      nitroActive: this.physics.nitroActive,
      drift: {
        score: this.physics.driftScore, combo: this.physics.driftCombo, side: this.physics.driftDir, angle: this.physics.driftAngle,
        ends: this.physics.driftEnds, end: this.physics.driftEnd, won: this.physics.driftWon,
      },
      timeSeconds: this.sessionTime,
      race: this.race?.view(),
      rivals: this.level.title,
      place: this.island
        ? { ...this.place, sky: this.island.air.name, surface: this.island.circuit.surface(this.physics.x, this.physics.z), open: true, roams: true }
        : this.arena ? { ...this.place, sky: this.weather!.name, sector: this.race!.onBranch ? 'Warehouse Shortcut' : this.arena.circuit.surface(this.race!.along), roams: true }
        : { ...this.place, sky: this.weather?.name ?? 'Wet' },
      chart: this.chart,
      events,
    });
    this.audio.update(realDt,{
      car: this.physics, race: this.race, events, camera: this.core.camera,
      paused: this.paused, hidden: document.hidden, cabin: this.camera.mode === 'cockpit',
      enclosed: this.arena?.enclosed(this.physics.x,this.physics.z) ?? (this.island ? 0 : undefined),
      splash: this.paused ? 0 : this.splash, shatter: this.shatter,
    });
    this.shatter = false;
    events.length = 0;

    // Keep the sky centred on the camera so it never clips the far plane.
    this.env?.sky.position.copy(this.core.camera.position);
    if (this.weather) {
      this.weather.update(dt, this.core.camera);
      if (this.race) this.race.grip = this.weather.grip;
    }
    if (this.island) {
      this.island.update(dt, this.core.camera);
      this.island.headlights(this.car.root.position, this.physics.yaw);
      const day = this.island.air.current;
      CarEffects.dark = this.core.night = day.dark;
      CarEffects.wet = day.wet;
      this.grid?.daylight(day.dark, air.uSunDir.value, day.sun, day.fillSky, day.fillGround);
      if (this.particles) {
        this.particles.wet = day.wet;
        // Smoke and dust take the colour of the sky and sun they hang in. 1 is a lamp-lit street.
        this.particles.light.copy(day.sun).multiplyScalar(.62).add(day.fillSky).add(LAMPLIGHT);
      }
    }

    this.mist();
    this.track.updateStreet?.(this.car.root.position, this.core.settings.mirror > 0);
    this.track.updateLife?.(dt, this.core.camera.position);
    this.arena?.update(dt, this.race!.mode === 'roam' ? this.cars.slice(0, 1) : this.cars, this.car.root.position);
    this.reflections?.update(this.car.root.position,dt);
    this.core.render(dt,{
      speed: Math.min(1,this.physics.speed/live.engine.nitroMaxSpeed), nitro: this.physics.nitroBlend,
      impact: this.physics.lastImpact, chase: this.camera.mode === 'chase',
    });
  }

  private handleActions(): void {
    if (this.input.consume('camera')) this.camera.toggle();
    if (this.input.consume('start')) this.race?.start();
    if (this.input.consume('manual')) this.physics.manual = !this.physics.manual;
    if (this.input.consume('upshift')) this.physics.shift(1);
    if (this.input.consume('downshift')) this.physics.shift(-1);
    const change = this.input.consume('event') && !!this.race;
    if (this.input.consume('reset') || change) {
      if (!this.race) this.physics.reset();
      else if (change || this.race.finished || this.race.countdown>0) { this.race.restart(change); this.repair(); }
      else this.race.recover();
      this.snapRivals();
      this.particles?.reset();
      this.physics.snapshot(this.prev);
      this.physics.snapshot(this.curr);
      this.camera.reset(this.curr);
      this.accumulator = 0;
    }
    if (this.input.consume('pause')) {
      this.paused = !this.paused;
      this.hud.setPaused(this.paused);
    }
    if (this.input.consume('mute')) {
      this.audio.muted = !this.audio.muted;
      this.hud.note(this.audio.muted ? 'Sound off' : 'Sound on');
    }
    if (this.input.consume('song')) this.audio.music?.next();
    if (this.input.consume('music')) this.audio.music?.toggle();
    if (this.input.consume('louder')) this.audio.music?.turn(.1);
    if (this.input.consume('quieter')) this.audio.music?.turn(-.1);
    if (this.input.consume('carLouder')) this.audio.turn(.1);
    if (this.input.consume('carQuieter')) this.audio.turn(-.1);
    if (this.input.consume('weather')) this.changeWeather();
    const swap = this.input.consume('map'), leave = this.input.consume('menu'), garage = this.input.consume('garage');
    if ((swap || leave || garage) && this.race) {
      // Each track is its own world, so the page starts afresh on the other one, on the start screen or in the garage.
      const url = new URL(location.href);
      if (leave) url.searchParams.delete('scene'); else if (garage) { url.searchParams.set('scene', this.scene_name); url.searchParams.set('garage', '1'); } else url.searchParams.set('scene', trackAfter(this.scene_name).id);
      location.assign(url);
    }
    if (this.input.consume('chart') && this.race) this.hud.chart.toggle();
    if (this.input.consume('tuning')) this.tuner.toggle();
  }

  /** On to the next kind of weather, wherever this is. */
  private changeWeather(): void {
    const name = this.island?.nextDay() ?? this.weather?.next();
    if (name) this.hud.note(name);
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

function copySnapshot(from: CarSnapshot, to: CarSnapshot): void {
  interpolate(from, from, 1, to);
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
  out.deck = lerp(a.deck, b.deck, t);
  for (let i = 0; i < 4; i++) out.travel[i] = lerp(a.travel[i], b.travel[i], t);
}

function alignToRoad(object: THREE.Object3D,s: CarSnapshot) {
  object.position.y = streetHeight(s.x,s.z);
  object.rotation.set(streetPitch(s.x,s.z,s.yaw),s.yaw,streetRoll(s.x,s.z,s.yaw),'YXZ');
}
