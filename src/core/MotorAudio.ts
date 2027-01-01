import * as THREE from 'three';
import type { CarPhysics } from '../car/CarPhysics';
import { clamp, clamp01 } from '../util/math';
import { standAt, streetHeight } from '../world/height';
import { tunnelEnd, tunnelStart } from '../world/expressway';
import { Music } from './Music';
import { READY, type Race, type RaceEvent } from './Race';

const STORE = 'midnight-apex.cars';
/** A twentieth of a second of nothing, to find out whether the browser lets this page make sound yet. */
const SILENCE = `data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACA${'gICA'.repeat(133)}`;
/** Metres at which another car can first be heard, and over which it fades in. */
const EARSHOT = 48, FADE = 18;

export interface SoundState {
  car: CarPhysics;
  race?: Race;
  events: readonly RaceEvent[];
  camera: THREE.Camera;
  paused: boolean;
  /** Nobody is listening: the tab is in the background. */
  hidden: boolean;
  /** Sitting inside, with the glass between you and the street. */
  cabin: boolean;
  /** How closed in the place is, 0 to 1. Left out, the city's tunnel is looked for. */
  enclosed?: number;
  /** Water under the wheels, 0 to 1, and a lamp that broke this very frame. */
  splash?: number;
  shatter?: boolean;
}

/**
 * The music plays from the first screen to the last. Car noise comes and goes over it: the player's own car
 * while it is moving under power, other cars while they are close by. Everything but the music is synthesised as
 * it happens. The graph is built on the first key press or click, because browsers keep pages silent until then.
 */
export class MotorAudio {
  muted = false;
  music?: Music;
  /** How loud the cars and the street are, 0 to 1. The player's choice is kept. */
  private volume = .7;
  /** Set before the first key press; the music is built with the rest. */
  onNote?: (text: string) => void;
  private mix?: Mix;
  private building = false;
  /** Keeps the music going on the menus, until the race takes over with `update`. */
  private lounge = 0;

  constructor() {
    try {
      const saved = parseFloat(localStorage.getItem(STORE) ?? '');
      if (Number.isFinite(saved)) this.volume = clamp01(saved);
    } catch { /* private windows may refuse storage */ }
    const unlock = () => {
      if (this.building || !window.AudioContext) return;
      this.building = true;
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('pointerdown', unlock);
      const context = new AudioContext({ latencyHint: 'interactive' });
      void context.resume();
      Mix.create(context).then(mix => {
        this.mix = mix;
        this.music = new Music(context, mix.output);
        this.music.onNote = text => this.onNote?.(text);
      }).catch(error => console.warn('[audio] unavailable', error));
    };
    window.addEventListener('keydown', unlock);
    window.addEventListener('pointerdown', unlock);
    // Some browsers let a page that was reached from another of the game's screens start at once.
    if (navigator.userActivation?.hasBeenActive) unlock();
    else new Audio(SILENCE).play().then(unlock, () => { /* wait for the first press */ });
    this.lounge = window.setInterval(() => this.music?.update(.05, { silent: this.muted || document.hidden, paused: false }), 50);
    window.addEventListener('keydown', this.onKey);
  }

  /** The same music keys as in the race, for the menus. */
  private readonly onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.code) {
      case 'KeyJ': this.music?.toggle(); break;
      case 'KeyN': this.music?.next(); break;
      case 'BracketRight': this.music?.turn(.1); break;
      case 'BracketLeft': this.music?.turn(-.1); break;
      case 'KeyF': this.muted = !this.muted; break;
    }
  };

  /** Turn the cars up or down; the music has its own volume. */
  turn(by: number): void {
    this.volume = clamp01(Math.round((this.volume + by) * 10) / 10);
    this.onNote?.(`Car sound ${Math.round(this.volume * 100)}%`);
    try { localStorage.setItem(STORE, String(this.volume)); } catch { /* not worth telling anyone */ }
  }

  update(dt: number, state: SoundState): void {
    if (this.lounge) {
      clearInterval(this.lounge);
      this.lounge = 0;
      window.removeEventListener('keydown', this.onKey);
      this.music?.announce();
    }
    this.mix?.update(state, this.muted || state.paused || state.hidden, this.volume);
    this.music?.update(dt, { silent: this.muted || state.hidden, paused: state.paused });
  }
}

interface Loop { level: GainNode; filter: BiquadFilterNode }
interface Voice { node: AudioWorkletNode; gain: GainNode; pan?: PannerNode; rpm: AudioParam; load: AudioParam; boost: AudioParam; on: AudioParam; popped: number }

/** Exported so a test can render it offline and measure it. */
export class Mix {
  /** Where anything else joins the mix, ahead of the final limiter. */
  readonly output: AudioNode;
  private readonly master: GainNode;
  private readonly world: GainNode;
  /** Everything the player's own car does to the air. Open only while it moves under power. */
  private readonly own: GainNode;
  private readonly glass: BiquadFilterNode;
  private readonly echo: GainNode;
  private readonly noise: AudioBuffer;
  private readonly player: Voice;
  private rivals: Voice[] = [];
  private readonly loops: Record<'road' | 'spray' | 'wind' | 'jet' | 'jetLow' | 'hiss' | 'skid' | 'scrape', Loop>;
  private readonly whistle: { osc: OscillatorNode[]; level: GainNode };
  private readonly squeal: { osc: OscillatorNode[]; level: GainNode; filter: BiquadFilterNode };
  private readonly whine: { osc: OscillatorNode; level: GainNode };
  private stands: { at: THREE.Vector3; pan: PannerNode; level: GainNode }[] = [];
  private readonly seen = { gear: 1, impact: 0, nitro: false, blowoff: 0, count: 9, crash: 0, gas: -9, splash: 0 };
  private readonly eye = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();

  static async create(context: BaseAudioContext): Promise<Mix> {
    await context.audioWorklet.addModule(new URL('./engine-voice.js', import.meta.url));
    return new Mix(context);
  }

  private constructor(private readonly context: BaseAudioContext) {
    const c = context;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -13;
    limiter.knee.value = 9;
    limiter.ratio.value = 9;
    limiter.attack.value = .004;
    limiter.release.value = .18;
    this.output = limiter;
    this.master = c.createGain();
    this.master.gain.value = 0;
    this.master.connect(limiter).connect(c.destination);
    this.glass = c.createBiquadFilter();
    this.glass.type = 'lowpass';
    this.glass.frequency.value = 18000;
    this.glass.connect(this.master);
    this.world = c.createGain();
    this.world.connect(this.glass);
    this.own = c.createGain();
    this.own.gain.value = 0;
    this.own.connect(this.world);
    const hall = c.createConvolver();
    hall.buffer = impulse(c);
    this.echo = c.createGain();
    this.echo.gain.value = .05;
    this.world.connect(hall).connect(this.echo).connect(this.glass);

    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    this.player = this.voice(6, .0072, 1, false);
    this.loops = {
      road: this.loop('lowpass', 240, .5), spray: this.loop('highpass', 3200, .4), wind: this.loop('bandpass', 700, .5),
      jet: this.loop('bandpass', 1500, .7), jetLow: this.loop('lowpass', 190, .8), hiss: this.loop('bandpass', 6200, 1.1),
      skid: this.loop('bandpass', 1500, 1.4), scrape: this.loop('bandpass', 2600, 2.2, this.world),
    };
    this.whistle = this.stack('sine', 2);
    const whine = this.stack('triangle', 1);
    this.whine = { osc: whine.osc[0], level: whine.level };
    const squeal = this.stack('sawtooth', 3, 'bandpass');
    this.squeal = { ...squeal, filter: squeal.filter! };
    Mix.current = this;
    void crowdBuffer(c.sampleRate).then(buffer => this.seat(buffer));
  }

  private stack(type: OscillatorType, count: number, filter?: BiquadFilterType) {
    const level = this.context.createGain();
    level.gain.value = 0;
    const f = filter ? this.context.createBiquadFilter() : undefined;
    if (f) { f.type = filter!; f.frequency.value = 1000; f.Q.value = 1.6; f.connect(level); }
    const osc = Array.from({ length: count }, () => {
      const o = this.context.createOscillator();
      o.type = type;
      o.connect(f ?? level);
      o.start();
      return o;
    });
    level.connect(this.own);
    return { osc, level, filter: f };
  }

  private loop(type: BiquadFilterType, hz: number, q: number, into: AudioNode = this.own): Loop {
    const source = this.context.createBufferSource(), filter = this.context.createBiquadFilter(), level = this.context.createGain();
    source.buffer = this.noise;
    source.loop = true;
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = q;
    level.gain.value = 0;
    source.connect(filter).connect(level).connect(into);
    source.start(0, Math.random() * 2);
    return { level, filter };
  }

  private voice(cylinders: number, pipe: number, rough: number, spatial: boolean): Voice {
    const node = new AudioWorkletNode(this.context, 'engine-voice', {
      numberOfInputs: 0, outputChannelCount: [1], processorOptions: { cylinders, pipe, rough },
    });
    const gain = this.context.createGain();
    gain.gain.value = 0;
    node.connect(gain);
    const pan = spatial ? this.panner(5, 1.15) : undefined;
    if (pan) gain.connect(pan).connect(this.world);
    else gain.connect(this.own);
    const p = (name: string) => node.parameters.get(name)!;
    return { node, gain, pan, rpm: p('rpm'), load: p('load'), boost: p('boost'), on: p('on'), popped: 0 };
  }

  private panner(near: number, rolloff: number): PannerNode {
    const p = this.context.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = near;
    p.rolloffFactor = rolloff;
    return p;
  }

  /** Where the crowd is loudest: place and seconds into the recording. The city's: two banks at the start line and one on each footbridge. */
  private static current?: Mix;
  static stands = [[10.5, 1.6, -200, 0], [-10.5, 1.6, -200, 2.3], [0, 8.5, -122, 4.1], [0, 8.5, 105, 1.2]];
  /** Another map brings its own banks: both sides of its start line. */
  static gather(x: number, z: number, yaw: number): void {
    const c = Math.cos(yaw), s = Math.sin(yaw), y = streetHeight(x, z) + 1.6;
    Mix.stands = [1, -1].flatMap(side => [6, 24].map((ahead, i) => [x + c * 10.5 * side + s * ahead, y, z - s * 10.5 * side + c * ahead, (side + 1) * 1.3 + i * 2.1]));
    // The mix may have been running since the menus.
    Mix.current?.stands.forEach((stand, i) => {
      const [px, py, pz] = Mix.stands[i];
      stand.at.set(px, py, pz);
      place(stand.pan.positionX, px); place(stand.pan.positionY, py); place(stand.pan.positionZ, pz);
    });
  }

  private seat(buffer: AudioBuffer): void {
    for (const [x, y, z, offset] of Mix.stands) {
      const source = this.context.createBufferSource(), level = this.context.createGain(), pan = this.panner(9, 1.5);
      source.buffer = buffer;
      source.loop = true;
      level.gain.value = 0;
      source.connect(level).connect(pan).connect(this.world);
      source.start(0, offset);
      place(pan.positionX, x); place(pan.positionY, y); place(pan.positionZ, z);
      this.stands.push({ at: new THREE.Vector3(x, y, z), pan, level });
    }
  }

  // ---------------------------------------------------------------- one-shots

  private burst(o: { hz: number; to?: number; q?: number; type?: BiquadFilterType; attack?: number; seconds: number; level: number; flutter?: number; own?: boolean }): void {
    const c = this.context, t = c.currentTime, into = o.own ? this.own : this.world;
    const source = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain();
    source.buffer = this.noise;
    filter.type = o.type ?? 'bandpass';
    filter.Q.value = o.q ?? .8;
    filter.frequency.setValueAtTime(o.hz, t);
    if (o.to) filter.frequency.exponentialRampToValueAtTime(o.to, t + o.seconds);
    gain.gain.setValueAtTime(.0001, t);
    gain.gain.exponentialRampToValueAtTime(o.level, t + (o.attack ?? .004));
    gain.gain.exponentialRampToValueAtTime(.0001, t + o.seconds);
    source.connect(filter).connect(gain);
    if (o.flutter) {
      // Compressor surge: the valve chatters as the pressure bleeds away.
      const chop = c.createGain(), lfo = c.createOscillator(), depth = c.createGain();
      chop.gain.value = .5;
      depth.gain.value = .5;
      lfo.type = 'square';
      lfo.frequency.setValueAtTime(o.flutter, t);
      lfo.frequency.linearRampToValueAtTime(o.flutter * .6, t + o.seconds);
      lfo.connect(depth).connect(chop.gain);
      lfo.start(t);
      lfo.stop(t + o.seconds);
      gain.connect(chop).connect(into);
    } else gain.connect(into);
    source.start(t, Math.random() * 2);
    source.stop(t + o.seconds + .02);
  }

  private tone(hz: number, seconds: number, level: number, delay = 0, type: OscillatorType = 'triangle', slide = 1): void {
    const c = this.context, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(hz, t);
    if (slide !== 1) o.frequency.exponentialRampToValueAtTime(hz * slide, t + seconds);
    g.gain.setValueAtTime(.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + .006);
    g.gain.exponentialRampToValueAtTime(.0001, t + seconds);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + seconds + .02);
  }

  private crash(force: number): void {
    const f = clamp01(force);
    this.burst({ hz: 900, to: 170, type: 'lowpass', seconds: .16 + .34 * f, level: .5 + .9 * f });
    this.burst({ hz: 3400, to: 1500, q: 1.4, seconds: .10 + .22 * f, level: .22 + .45 * f });
    this.tone(74, .22, .5 * f + .15, 0, 'sine', .55);
    // Bent panels ring at pitches with nothing in common.
    for (const hz of [413, 687, 1129, 1873]) this.tone(hz * (.93 + Math.random() * .14), .10 + .28 * f, .055 * f, .004, 'square', .97);
  }

  private announce(event: RaceEvent): void {
    switch (event) {
      case 'launch': this.tone(880, .16, .10); this.tone(1318, .3, .10, .08); break;
      case 'checkpoint': this.tone(988, .10, .09); this.tone(1480, .24, .09, .07); break;
      case 'lap': [784, 988, 1175].forEach((hz, i) => this.tone(hz, .26, .10, i * .08)); break;
      case 'overtake': this.tone(660, .09, .05, 0, 'triangle', 1.5); break;
      case 'overtaken': this.tone(520, .12, .04, 0, 'triangle', .7); break;
      case 'finish': [523, 659, 784, 1046, 1318].forEach((hz, i) => { this.tone(hz, .9, .09, i * .10); this.tone(hz / 2, 1.1, .06, i * .10, 'sine'); }); break;
    }
  }

  // ---------------------------------------------------------------- per frame

  update(s: SoundState, silent: boolean, volume = .7): void {
    const { car, race } = s, t = this.context.currentTime, seen = this.seen;
    const to = (p: AudioParam, v: number, tau = .05) => p.setTargetAtTime(v, t, tau);
    // 70% is the balance the game was mixed at, with the engines under the music.
    to(this.master.gain, silent ? 0 : .46 * (volume / .7) ** 1.6, .03);
    if (silent) return;
    to(this.glass.frequency, s.cabin ? 2600 : 18000, .1);
    const covered = s.enclosed ?? +(car.x > 105 && car.z > tunnelEnd - 4 && car.z < tunnelStart + 4);
    to(this.echo.gain, .055 + .565 * covered, .15);

    // ---- when the player's car may be heard: on the gas and rolling. A gear change lifts for a moment; that is no pause.
    const load = car.onThrottle, gas = load > .08 || car.nitroActive, rolling = clamp01((car.speed - .5) / 2);
    if (gas) seen.gas = t;
    // The last three seconds before the lights go out belong to the engines and the crowd.
    const start = race && race.countdown > 0 && race.countdown < 3.2 ? 1 : 0;
    const live = (t - seen.gas < .22 && rolling > 0 && !race?.finished) || (!!start && gas);
    to(this.own.gain, live ? Math.max(rolling, start * .8) : 0, live ? .05 : .09);

    // ---- the player's engine
    const v = this.player, revs = clamp01(car.rpm / car.spec.limiter);
    to(v.on, live || t - seen.gas < 1 ? 1 : 0, .02);
    to(v.rpm, Math.max(700, car.rpm), .012);
    to(v.load, load, .02);
    to(v.boost, car.boost, .05);
    to(v.gain.gain, .32 + .20 * load + .12 * revs, .05);
    if (gas && car.backfire > v.popped + .02) v.node.port.postMessage(.5 + Math.random() * .6);
    v.popped = car.backfire;
    this.whistle.osc.forEach((o, i) => to(o.frequency, (3100 + 5200 * car.boost + 700 * revs) * (i ? 1.006 : 1), .06));
    to(this.whistle.level.gain, .020 * car.boost ** 2 * (.3 + .7 * load), .07);
    to(this.loops.hiss.level.gain, .055 * car.boost * load, .07);
    to(this.whine.osc.frequency, 90 + car.speed * 21, .04);
    to(this.whine.level.gain, .012 * clamp01(car.speed / 20) * (.4 + .6 * load), .08);
    if (gas && car.blowoff > seen.blowoff + .4) this.burst({ own: true, hz: 5200, to: 1700, q: .9, attack: .012, seconds: .42, level: .30, flutter: Math.random() < .55 ? 31 : 0 });
    if (live && car.gear !== seen.gear) {
      this.burst({ own: true, hz: 520, to: 120, type: 'lowpass', seconds: .09, level: .5 });
      this.tone(118, .07, .18, 0, 'sine', .6);
    }
    if (live && car.nitroActive && !seen.nitro) {
      this.burst({ own: true, hz: 420, to: 5200, q: .6, attack: .05, seconds: .5, level: .5 });
      this.tone(62, .4, .5, 0, 'sine', .6);
    }
    to(this.loops.jet.level.gain, .20 * car.nitroBlend, .06);
    to(this.loops.jetLow.level.gain, .8 * car.nitroBlend, .06);

    // ---- rubber, water and air
    const speed = clamp01(car.speed / 70), slide = Math.max(...car.slip), grip = clamp01((slide - .26) * 1.5) * clamp01(car.speed / 4);
    const wander = Math.sin(t * 23) * .5 + Math.sin(t * 37.7) * .5;
    to(this.loops.road.level.gain, .10 * speed ** .6 + (car.traction < .8 ? .5 * speed : 0), .06);
    to(this.loops.road.filter.frequency, 170 + 420 * speed, .06);
    const splash = s.splash ?? 0;
    to(this.loops.spray.level.gain, .060 * speed ** 1.2 + .34 * splash, splash > seen.splash ? .015 : .09);
    if (splash > .35 && seen.splash < .12) this.burst({ hz: 1700, to: 500, q: .5, attack: .012, seconds: .34, level: .34 * splash });
    seen.splash = splash;
    if (s.shatter) for (const hz of [2900, 4300, 5900, 7600]) { this.burst({ hz: hz * (.9 + Math.random() * .2), q: 9, seconds: .10 + Math.random() * .25, level: .5 }); this.tone(hz * (.9 + Math.random() * .2), .12 + Math.random() * .2, .03, Math.random() * .09, 'sine', .98); }
    to(this.loops.wind.level.gain, .30 * speed ** 2.3, .1);
    to(this.loops.wind.filter.frequency, 420 + 1100 * speed + 60 * Math.sin(t * 1.7), .1);
    to(this.loops.skid.level.gain, .30 * grip, .05);
    to(this.loops.skid.filter.frequency, 900 + 900 * speed + 120 * wander, .04);
    // Wet tarmac lets the tyre sing only once it is properly sideways.
    const sing = clamp01((slide - .5) * 1.7) * clamp01(car.speed / 7), pitch = 560 + 260 * speed + 130 * slide + 26 * wander;
    this.squeal.osc.forEach((o, i) => to(o.frequency, pitch * [1, 1.013, 1.497][i], .03));
    to(this.squeal.filter.frequency, pitch * 1.6, .04);
    to(this.squeal.level.gain, .085 * sing, .05);

    if (car.lastImpact > seen.impact + .06 && t > seen.crash) { this.crash(car.lastImpact * 1.3); seen.crash = t + .12; }
    to(this.loops.scrape.level.gain, car.lastImpact > .04 && car.speed > 4 ? .16 * clamp01(car.lastImpact * 3) : 0, .04);
    Object.assign(seen, { gear: car.gear, impact: car.lastImpact, nitro: car.nitroActive, blowoff: car.blowoff });

    // ---- ears
    s.camera.getWorldPosition(this.eye);
    s.camera.getWorldDirection(this.ahead);
    const ear = this.context.listener;
    if (ear.positionX) {
      place(ear.positionX, this.eye.x); place(ear.positionY, this.eye.y); place(ear.positionZ, this.eye.z);
      place(ear.forwardX, this.ahead.x); place(ear.forwardY, this.ahead.y); place(ear.forwardZ, this.ahead.z);
      place(ear.upX, 0); place(ear.upY, 1); place(ear.upZ, 0);
    } else {
      ear.setPosition(this.eye.x, this.eye.y, this.eye.z);
      ear.setOrientation(this.ahead.x, this.ahead.y, this.ahead.z, 0, 1, 0);
    }
    if (!race) return;

    if (!this.rivals.length) this.rivals = race.drivers.slice(1).map((d, i) =>
      this.voice(d.car.spec.cylinders, [.0066, .0052, .0049, .0056, .0074, .0051, .0058][i % 7], .8 + (i % 3) * .3, true));
    this.rivals.forEach((r, i) => {
      const other = race.drivers[i + 1].car, dx = other.x - this.eye.x, dz = other.z - this.eye.z, d = Math.hypot(dx, dz) || 1;
      // Only cars that are close and under way. Waiting on the grid they leave it to the music.
      const near = d < EARSHOT && (other.speed > .5 || !!start) && !race.finished;
      to(r.on, near ? 1 : 0, .05);
      if (!near) { to(r.gain.gain, 0, .12); return; }
      // Doppler: closing cars sound sharper, departing ones flatter.
      const closing = ((other.vx - car.vx) * dx + (other.vz - car.vz) * dz) / d;
      to(r.rpm, Math.max(700, other.rpm) * clamp(343 / (343 + closing), .8, 1.25), .02);
      to(r.load, other.onThrottle, .03);
      to(r.boost, other.boost, .06);
      to(r.gain.gain, (.42 + .2 * other.onThrottle) * clamp01((EARSHOT - d) / FADE) * Math.max(clamp01(other.speed / 3), start * (.25 + .75 * other.onThrottle)), .06);
      standAt(other.deck);
      place(r.pan!.positionX, other.x); place(r.pan!.positionY, .5 + streetHeight(other.x, other.z)); place(r.pan!.positionZ, other.z);
      if (other.backfire > r.popped + .02) r.node.port.postMessage(.4 + Math.random() * .4);
      r.popped = other.backfire;
    });

    const count = Math.ceil(race.countdown);
    if (count !== seen.count && race.countdown < READY) {
      if (count > 0 && count <= 3) this.tone(520, .20, .2, 0, 'square');
      if (count === 0 && seen.count > 0) { this.tone(1040, .6, .22, 0, 'square'); this.tone(1560, .5, .09); }
    }
    seen.count = count;
    // The crowd is for driving past, not for waiting in front of.
    const hype = race.finished ? 0 : Math.max((race.countdown > -7 ? 1.15 : .7) * rolling, start * 1.25);
    for (const stand of this.stands) to(stand.level.gain, .62 * hype * (.86 + .14 * Math.sin(t * .8 + stand.at.z)), .5);
    s.events.forEach(event => this.announce(event));
  }
}

/** Move a position smoothly enough not to click. */
function place(param: AudioParam, value: number): void {
  param.value = value;
}

/** Concrete box: early slaps, then a dark tail. */
function impulse(c: BaseAudioContext): AudioBuffer {
  const n = Math.round(c.sampleRate * 1.7), buffer = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buffer.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / c.sampleRate;
      low += ((Math.random() * 2 - 1) - low) * (.55 * Math.exp(-t * 2.2) + .05);
      d[i] = low * Math.exp(-t * 3.6);
    }
    for (const [at, level] of [[.013, .7], [.027, -.5], [.041, .42], [.068, -.3]]) d[Math.round((at + ch * .003) * c.sampleRate)] += level;
  }
  return buffer;
}

/** A crowd, rendered once in the background: dozens of voices shouting vowels, plus whistles and claps. */
async function crowdBuffer(rate: number): Promise<AudioBuffer> {
  const seconds = 7, c = new OfflineAudioContext(1, seconds * rate, rate), out = c.createGain();
  out.gain.value = .30;
  out.connect(c.destination);
  const vowels = [[730, 1090], [570, 840], [440, 1020], [530, 1840], [300, 870]];
  for (let i = 0; i < 46; i++) {
    const o = c.createOscillator(), high = Math.random() < .45, base = (high ? 270 : 150) * (.8 + Math.random() * .5);
    o.type = 'sawtooth';
    const amp = c.createGain();
    amp.gain.value = 0;
    const [f1, f2] = vowels[i % vowels.length];
    for (const [hz, level] of [[f1, 1], [f2, .55]]) {
      const f = c.createBiquadFilter(), g = c.createGain();
      f.type = 'bandpass'; f.frequency.value = hz * (high ? 1.16 : 1); f.Q.value = 6; g.gain.value = level;
      o.connect(f).connect(g).connect(amp);
    }
    amp.connect(out);
    for (let t = Math.random() * .8; t < seconds - .9;) {
      const d = .3 + Math.random() * .8;
      amp.gain.setTargetAtTime(.10 + Math.random() * .22, t, .05);
      amp.gain.setTargetAtTime(0, t + d * .7, .09);
      o.frequency.setValueAtTime(base * (.95 + Math.random() * .2), t);
      o.frequency.linearRampToValueAtTime(base * (1.1 + Math.random() * .3), t + d * .3);
      o.frequency.linearRampToValueAtTime(base * .86, t + d);
      t += d + Math.random() * 1.1;
    }
    o.start(0);
  }
  const hiss = c.createBuffer(1, rate, rate), h = hiss.getChannelData(0);
  for (let i = 0; i < rate; i++) h[i] = Math.random() * 2 - 1;
  for (let i = 0; i < 90; i++) {
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = Math.random() * (seconds - .2);
    s.buffer = hiss; f.type = 'bandpass'; f.frequency.value = 1100 + Math.random() * 1500; f.Q.value = 1.5;
    g.gain.setValueAtTime(.25 + Math.random() * .3, t); g.gain.exponentialRampToValueAtTime(.001, t + .05);
    s.connect(f).connect(g).connect(out); s.start(t, Math.random() * .8, .08);
  }
  for (let i = 0; i < 4; i++) {
    const o = c.createOscillator(), g = c.createGain(), t = .4 + i * 1.55 + Math.random() * .6;
    o.frequency.setValueAtTime(1900, t); o.frequency.linearRampToValueAtTime(2900, t + .14); o.frequency.linearRampToValueAtTime(2100, t + .4);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.09, t + .03); g.gain.linearRampToValueAtTime(0, t + .42);
    o.connect(g).connect(out); o.start(t); o.stop(t + .45);
  }
  return c.startRendering();
}
