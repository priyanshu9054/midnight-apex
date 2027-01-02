import * as THREE from 'three';
import { RendererCore, PRESETS, type QualityPreset } from './Renderer';
import type { HazeLamp } from './DepthFx';
import { Race, READY } from './Race';
import { TrafficFleet } from '../world/TrafficFleet';
import { Mix, MotorAudio } from './MotorAudio';
import { Particles } from '../world/Particles';
import { loadPeople } from '../world/People';
import { RivalVisual } from '../car/RivalVisual';
import { CarEffects } from '../car/CarEffects';
import { SPECS } from '../car/specs';
import { recallLevel } from './level';
import { recallDrivers } from './grid';
import { lineup, type Racer } from './roster';
import { bondWith, keepStanding, opening, recallStanding, settle, type Report, type Words } from './standing';
import { clipOf } from './talk';
import { eyesOf, NEON } from '../car/garage';
import type { CarId, CarLook } from '../car/CarModel';
import { RaceGrid } from '../world/RaceGrid';
import { spectators } from '../world/dressing';
import { CROSS_TOWN_Z, gentleHeight, gentlePitch, standAt, streetHeight, streetPitch, streetRoll } from '../world/height';
import { Input } from './Input';
import { CarPhysics, MIDDLE, type CarSnapshot } from '../car/CarPhysics';
import { CarVisual } from '../car/CarVisual';
import { ChaseCamera } from '../camera/ChaseCamera';
import { buildTestTrack } from '../world/TestTrack';
import { buildStreetDistrict } from '../world/Street';
import { buildPort } from '../world/port';
import { buildPass } from '../world/pass';
import { NightWeather } from '../world/weather';
import { buildIsland, type Island } from '../world/island/Island';
import { buildArena, type Arena } from '../world/arena/Arena';
import { air } from '../world/island/air';
import { buildNightEnvironment, Reflections, type NightEnvironment } from '../world/Environment';
import { HUD, RESULTS_AFTER, type RaceView } from '../ui/HUD';
import type { ChartFacts } from '../ui/Chart';
import { TuningPanel } from '../ui/TuningPanel';
import { live } from '../config/tuning';
import { TRACKS, trackAfter, trackById, type TrackId } from '../config/tracks';
import { angleDelta, damp, lerp } from '../util/math';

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
  free: false,
  y: 0,
  tip: 0,
  lean: 0,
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
  /** Ordinary cars, where a race goes through them. */
  private fleet?: TrafficFleet;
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
  private port?: ReturnType<typeof buildPort>;
  private pass?: ReturnType<typeof buildPass>;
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
  /** How the player stands with everybody, what somebody has to say before this race, and what came of it. */
  private readonly standing = recallStanding();
  private words?: Words;
  private report?: Report;
  private finishTime = 0;
  /** How much the camera goes by the car's own height instead of the road's. 1 in the air. */
  private aloft = 0;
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
    this.field = lineup(mine.car, driver, Math.random, this.level, this.standing.wants?.name, recallDrivers());
    this.glows = this.field.map((r,i) => new THREE.Color(i ? r.underglow ?? 0 : NEON[mine.car] ?? 0x1a52ff));
    this.hud = new HUD(SPECS[mine.car]);
    this.input = new Input();
    this.camera = new ChaseCamera(this.core.camera);
    this.camera.eyes = eyesOf(mine.car);
    this.tuner = new TuningPanel();
    this.hud.playing(this.audio);
    this.audio.onNote = text => this.hud.note(text);
    this.hud.setQuality(this.core.quality);
    this.hud.onQuality = () => this.cycleQuality();
    this.hud.onWeather = () => this.changeWeather();
  }

  async init(onProgress?: (msg: string) => void): Promise<void> {
    onProgress?.({ port: 'Opening the freight yard', pass: 'Lighting the pass', street: 'Lighting the boulevard', track: 'Laying tarmac', island: 'Raising the island', arena: 'Opening the docks' }[this.scene_name]);
    const district = this.scene_name === 'street' ? buildStreetDistrict() : undefined;
    const island = this.island = this.scene_name === 'island' ? await buildIsland(this.core.renderer, this.core.scene) : undefined;
    const arena = this.arena = this.scene_name === 'arena' ? buildArena() : undefined;
    const port = this.port = this.scene_name === 'port' ? buildPort(this.scene, this.core.renderer) : undefined;
    const pass = this.pass = this.scene_name === 'pass' ? buildPass(this.scene,this.core.renderer) : undefined;
    const special = port ?? pass;
    const venue = district ?? island ?? arena ?? (special ? {
      group: special.group, circuit: special.circuit, collision: special.circuit.collision, spawn: special.circuit.spawn,
      length: special.circuit.length, stats: { barrierSegments: special.circuit.frames.length * 2 },
    } : undefined);
    this.track = venue ?? buildTestTrack();
    this.core.scene.add(this.track.group);
    if (island || special) {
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
      this.race = new Race(venue.circuit, this.physics, this.field, this.level.busy);
      const start = new THREE.Vector3(venue.spawn.x,0,venue.spawn.z);
      this.grid = new RaceGrid(this.scene, start, venue.spawn.yaw,
        arena ? 'hall' : special ? 'roadside' : district ? 'underpass' : 'open');
      this.cars = this.race.drivers.map(d => d.car);
      if (!district) { standAt(0); Mix.gather(venue.spawn.x,venue.spawn.z,venue.spawn.yaw); }
      onProgress?.('Calling the crew');
      const crowd = this.grid.populate(this.scene,district ? spectators(district.circuit).filter(p => p.y > 2 || district.clear(p.x, p.z)) : (island ?? arena ?? special)!.people, !island && !special)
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
      const stripe = new THREE.PlaneGeometry(pass ? 10 : 18,.65).rotateX(-Math.PI/2);
      this.sprintFinish = new THREE.Mesh(stripe, new THREE.MeshBasicMaterial({color:0xffdfac}));
      this.sprintFinish.position.set(finish.x,streetHeight(finish.x,finish.z)+.035,finish.z);
      this.sprintFinish.rotation.y = Math.atan2(finish.x-previous.x,finish.z-previous.z);
      this.scene.add(this.sprintFinish);
      this.snapRivals();
      if (arena) void crowd.then(() => this.grid!.lamplight(arena.lamplight.sky, arena.lamplight.ground));
      if (this.race.traffic) await TrafficFleet.create(this.race.traffic.cars).then(fleet => { this.fleet = fleet; this.scene.add(fleet.group); })
        // Cars nobody can see are no fun to run into: without them there is no such event.
        .catch(error => { console.warn('[traffic] unavailable', error); this.race!.traffic = undefined; });
      await Promise.all([crowd, pass?.load(), port?.load().catch(error => console.warn('[port parking] unavailable', error)), (district ?? arena)?.loadFleet().catch(error => console.warn('[parked cars] using the simple models', error)),
        arena?.loadHall().catch(error => console.error('[garage] could not be loaded', error)),
        (district ?? arena)?.loadClutter().catch(error => console.warn('[props] could not be loaded', error))]);
    }
    if (this.env && (district ?? arena)) {
      const { curve } = (district ?? arena)!.circuit;
      this.weather = new NightWeather(this.core.renderer, this.scene, this.env, this.track.group, [...curve.getSpacedPoints(160), ...arena?.circuit.branch.points ?? []]);
    }
    this.chart = arena?.chart ?? special?.chart ?? (district ? {
      elevation: streetHeight,
      places: [
        { name: 'Boulevard', x: 0, z: 52 }, { name: 'Underpass', x: 0, z: CROSS_TOWN_Z },
        { name: 'River tunnel', x: -227, z: 505 }, { name: 'Downtown', x: -60, z: 765 },
        { name: 'B2 Parking', x: 328, z: 820 }, { name: 'B1 Exit', x: 225, z: 635 },
        { name: 'Freight flyover', x: 438, z: 476 }, { name: 'Docks', x: 122, z: 211 },
        { name: 'Port tunnel', x: 122, z: -50 }, { name: 'Viaduct', x: 122, z: CROSS_TOWN_Z },
      ],
    } : undefined);
    this.particles = new Particles(this.scene);
    this.particles.strip = !!port;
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
      this.reflections.bake([[0,-205],[0,-40],[0,160],[-227,514],[-57,767],[300,820],[266,690],[420,500],[122,150],[122,-150],[61,-330]]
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
    if (special) {
      this.reflections = new Reflections(this.core.renderer, this.scene, 4200);
      this.core.onQuality = q => {
        this.reflections!.enabled = q.probe;
        this.particles!.budget = q.particles;
        pass?.setMirror(q.mirror);
      };
      this.core.onQuality(this.core.settings);
      special.update(0, this.core.camera);
      if (pass) this.reflections.bake([new THREE.Vector3(0,1.6,0)], [this.car.group, ...this.opponents.map(o => o.visual.group)]);
      this.reflections.update(this.car.root.position,0);
      this.core.prewarm();
    }
    this.ready = true;
    onProgress?.('Ready');
  }

  /** How thick the air is, and where the headlights point through it. */
  private mist() {
    const {haze} = this.core, day = this.island?.air.current ?? this.port?.air.current;
    haze.thick = day ? day.dark ** 2 * (.10 + .10 * day.wet) : this.arena ? .16 : .20;
    if (this.weather) haze.thick *= 1 + .5 * this.weather.current.rain - .35 * this.weather.current.aurora;
    haze.ground = this.car.root.position.y;
    const point = (beam: HazeLamp, body: THREE.Object3D, s: CarSnapshot, pitch: number) => {
      const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      // Both lamps together, from just ahead of the nose, dipped a little.
      beam.aim.set(sin, -Math.sin(pitch) - .05, cos).normalize();
      beam.at.set(s.x + sin * 1.7, body.position.y + .62, s.z + cos * 1.7);
      beam.power = !body.visible ? 0 : day ? 1.1 * day.dark : 1.1;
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
    act.thrill = Math.min(1.3,Math.max(revs,fast)+slide*.5+p.nitroBlend*.25+(this.race?.alongside ? .45 : 0));
    return act;
  }

  private snapRivals() {
    this.opponents.forEach((rival,i) => {
      const car = this.race!.garage[i+1].car;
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
    this.hud.setQuality(preset);
  }

  private cycleQuality(): void {
    const next = PRESETS[(PRESETS.indexOf(this.core.quality) + 1) % PRESETS.length];
    this.setQuality(next);
    const url = new URL(location.href);
    url.searchParams.set('quality', next);
    history.replaceState(history.state, '', url);
    this.hud.note('Graphics · ' + next.toUpperCase());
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
        this.opponents.forEach((rival,i) => this.race!.garage[i+1].car.snapshot(rival.curr));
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
      const starterX = this.race.drag ? 4.4 : this.race.duel || this.port || this.pass ? 0 : 2.55;
      this.grid!.update(dt,this.race.countdown,this.core.camera.position,this.show(),starterX);
      this.sprintFinish!.visible = !this.port && this.race.mode === 'sprint';
      standCar(this.car.root,this.blend);
      this.opponents.forEach((rival,i) => {
        const entry = this.race!.garage[i+1];
        interpolate(rival.prev,rival.curr,alpha,rival.blend);
        const distance = Math.hypot(this.blend.x-rival.blend.x,this.blend.z-rival.blend.z);
        rival.visual.group.visible = this.race!.drivers.includes(entry) && distance < (this.island || this.arena ? 420 : 240) && this.race!.mode !== 'roam';
        if (!rival.visual.group.visible) return;
        standAt(rival.blend.deck);
        rival.visual.apply(dt,rival.blend,{
          brake: this.race!.countdown > 0 ? 1 : entry.controls.brake, backfire: entry.car.backfire, nitro: entry.car.nitroBlend,
          reverse: entry.car.gear === 0, speed: entry.car.speed,
        },distance);
        standCar(rival.visual.group,rival.blend);
      });
      standAt(0);
      this.fleet?.update(dt,alpha,this.core.camera.position,this.race.mode === 'traffic');
    }

    if (this.particles && dt > 0) {
      standAt(this.physics.deck);
      const mine = this.car.hero;
      mine?.wear(dt,this.physics,this.input.driver.brake);
      this.particles.emit(this.physics,dt,this.glows[0],mine?.model.template.exhausts,true);
      this.splash = this.particles.splash;
      if (mine?.model.damage.shattered) { this.shatter = true; this.particles.glass(this.physics,mine.model.damage.shattered); }
      this.opponents.forEach(({visual},i) => {
        if (!visual.group.visible) return;
        const {car,controls} = this.race!.garage[i+1];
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

    if (this.race?.events.includes('go')) this.camera.jolt(.6);
    if (!this.freeCamera) {
      this.finishTime = this.race?.finished ? this.finishTime+dt : 0;
      const outside = !!this.race && ((this.race.countdown > 3 && this.race.countdown < READY) || this.finishTime > 1.6);
      this.car.hero?.setInside(this.camera.mode === 'cockpit' && !outside);
      if (this.race && this.race.countdown > 3 && this.race.countdown < READY) {
        this.camera.introduction(this.blend,(READY-this.race.countdown)/(READY-3),this.race.duel,this.scene_name,this.port?.circuit.crossing.at);
      } else if (this.physics.wrecked) this.camera.watch(dt,this.blend,this.finishTime);
      else if (this.finishTime > 1.6) this.camera.celebrate(dt,this.blend,this.finishTime);
      else this.camera.update(dt,this.blend,{
        slipAngle: this.physics.slipAngle, nitro: this.physics.nitroBlend, impact: Math.max(this.physics.lastImpact,this.physics.thump),
        aLong: this.physics.aLong, rough: this.physics.loose,
      });
      if (this.race && !this.physics.wrecked) {
        standAt(this.blend.deck);
        const cam = this.core.camera, {land} = this.camera;
        // Over a jump the view goes by the car, not by the ground that drops away under it.
        this.aloft = this.blend.free && this.physics.lift > 0 ? 1 : damp(this.aloft,0,5,dt);
        const ground = gentleHeight(cam.position.x,cam.position.z,this.blend.yaw), flown = this.blend.free ? this.blend.y : streetHeight(this.blend.x,this.blend.z);
        if (this.aloft > .01) land.target = ground;
        this.camera.settle(dt,lerp(ground,this.aloft > .01 ? damp(land.height,flown,9,dt) : ground,this.aloft),
          this.aloft > .01 ? this.blend.tip*.5*this.aloft : gentlePitch(this.blend.x,this.blend.z,this.blend.yaw),this.aloft > .01 ? 0 : this.blend.speed);
      }
    }

    const events = this.race?.events ?? [], view = this.race?.view();
    if (view) this.remember(view);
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
      race: view,
      standing: this.standing,
      words: this.words,
      glowOf: name => this.field.find(r => r.name === name)?.underglow,
      report: this.report,
      rivals: this.level.title,
      place: this.port ? { ...this.place, sky: 'Golden hour', oneSky: true, sector: this.port.sectorAt(this.race!.along) }
        : this.pass ? { ...this.place, sky: 'Moonlight', oneSky: true, sector: this.pass.sectorAt(this.race!.along), open: true }
        : this.island
        ? { ...this.place, sky: this.island.air.name, surface: this.island.circuit.surface(this.physics.x, this.physics.z), open: true, roams: true }
        : this.arena ? { ...this.place, sky: this.weather!.name, sector: this.race!.onBranch ? 'Warehouse Shortcut' : this.arena.circuit.surface(this.race!.along), roams: true }
        : { ...this.place, sky: this.weather?.name ?? 'Wet' },
      chart: this.chart,
      events,
    });
    this.audio.update(realDt,{
      car: this.physics, race: this.race, events, camera: this.core.camera,
      crowdCenters: this.pass?.crowdCenters ?? this.port?.crowdCenters,
      paused: this.paused, hidden: document.hidden, cabin: this.camera.mode === 'cockpit',
      enclosed: this.arena?.enclosed(this.physics.x,this.physics.z) ?? (this.island || this.pass || this.port ? 0 : undefined),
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
    this.pass?.update(dt, this.core.camera);
    this.port?.update(dt, this.core.camera, this.race!.countdown, this.race!.drag);
    if (this.island || this.port) {
      this.island?.update(dt, this.core.camera);
      this.island?.headlights(this.car.root.position, this.physics.yaw);
      const day = (this.island ?? this.port)!.air.current;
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
    this.arena?.update(dt, this.race!.mode === 'roam' ? this.cars.slice(0, 1) : this.race!.duel ? this.race!.drivers.map(d => d.car) : this.cars, this.car.root.position);
    this.reflections?.update(this.car.root.position,dt);
    this.core.render(dt,{
      speed: Math.min(1,this.physics.speed/live.engine.nitroMaxSpeed), nitro: this.physics.nitroBlend,
      impact: this.physics.lastImpact, chase: this.camera.mode === 'chase',
    });
  }

  /** What passes between the player and the rivals: somebody speaks up before a race, and it is all written down after it. */
  private remember(view: RaceView): void {
    const race = this.race!, { standing } = this;
    if (race.mode === 'roam') return;
    const rivals = view.racers.filter(r => !r.player);
    if (race.countdown === READY) this.words ??= opening(standing, rivals.map(r => r.name));
    else if (this.words && !race.finished && !bondWith(standing, this.words.name).met) {
      standing.rivals[this.words.name] = { ...bondWith(standing, this.words.name), met: true };
      keepStanding(standing);
    }
    if (!race.finished || this.report) return;
    this.report = settle(standing, {
      level: this.level.id, duel: race.duel, drag: view.course === 'Drag', seconds: view.elapsed, clean: race.clean,
      out: !!race.drivers[0].out,
      near: race.mode === 'traffic' ? race.close.count : 0, chain: race.close.best, drift: this.hud.drifted,
      rivals: rivals.map(r => ({ name: r.name, gap: r.gap, out: !!r.out, hit: race.drivers.some(d => d.hit && this.field[d.id].name === r.name) })),
    });
    keepStanding(standing);
    const { words } = this.report;
    if (words) this.audio.say(clipOf(words.name, words.line), RESULTS_AFTER + .25);
  }

  /** Line up for another race, with whoever asked for one alongside if it is to be a duel. */
  private restart(change: boolean, duel?: boolean): void {
    const race = this.race!, wanted = this.field.findIndex((r, i) => i > 0 && r.name === this.standing.wants?.name);
    if (wanted > 0 && !race.duel) race.foe = wanted;
    race.restart(change, duel);
    this.words = this.report = undefined;
    this.audio.hush();
    this.repair();
  }

  private handleActions(): void {
    if (this.input.consume('quality')) this.cycleQuality();
    if (this.input.consume('camera')) this.camera.toggle();
    if (this.input.consume('start')) this.race?.start();
    if (this.input.consume('manual')) this.physics.manual = !this.physics.manual;
    if (this.input.consume('upshift')) this.physics.shift(1);
    if (this.input.consume('downshift')) this.physics.shift(-1);
    const change = this.input.consume('event') && !!this.race && !this.race.pointToPoint;
    const toggle = this.input.consume('duel') && !!this.race && !this.race.drag && (this.race.countdown === READY || this.race.finished);
    if (this.input.consume('reset') || change || toggle) {
      if (!this.race) this.physics.reset();
      else if (toggle) this.restart(false, !this.race.duel);
      else if (change || this.race.finished || this.race.countdown>0) this.restart(change);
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
    if (this.input.consume('song')) this.audio.nextSong();
    if (this.input.consume('music')) this.audio.toggleMusic();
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
  out.free = b.free;
  out.y = lerp(a.y, b.y, t);
  out.tip = lerp(a.tip, b.tip, t);
  out.lean = lerp(a.lean, b.lean, t);
  for (let i = 0; i < 4; i++) out.travel[i] = lerp(a.travel[i], b.travel[i], t);
}

const middle = new THREE.Vector3();
/** Put a car on the road, or wherever it is flying or lying. */
function standCar(object: THREE.Object3D,s: CarSnapshot) {
  if (s.free) {
    // It turns about its middle, not about the patch of road it used to stand on.
    object.rotation.set(s.tip,s.yaw,s.lean,'YXZ');
    middle.set(0,MIDDLE,0).applyEuler(object.rotation);
    object.position.set(s.x-middle.x,s.y+MIDDLE-middle.y,s.z-middle.z);
    return;
  }
  object.position.y = streetHeight(s.x,s.z);
  object.rotation.set(streetPitch(s.x,s.z,s.yaw),s.yaw,streetRoll(s.x,s.z,s.yaw),'YXZ');
}
