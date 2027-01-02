import * as THREE from 'three';
import type { CarPhysics } from '../car/CarPhysics';
import { clamp, clamp01 } from '../util/math';
import { basement, riverTunnel, CROSS_TOWN_Z, standAt, streetHeight } from '../world/height';
import { tunnelEnd, tunnelStart } from '../world/expressway';
import { Music } from './Music';
import { Spoken } from './Spoken';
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
  crowdCenters?: readonly THREE.Vector3[];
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
  private music?: Music;
  private spoken?: Spoken;
  private listener?: (title: string, on: boolean) => void;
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
        this.spoken = new Spoken(context, mix.output);
        this.music.onSong = (title, on) => this.listener?.(title, on);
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
      case 'KeyJ': this.toggleMusic(); break;
      case 'KeyN': this.nextSong(); break;
      case 'KeyF': this.muted = !this.muted; break;
    }
  };

  /** Told what is playing now, and again whenever that changes. */
  set onSong(listen: (title: string, on: boolean) => void) { this.listener = listen; this.music?.announce(); }
  nextSong(): void { this.music?.skip(); }
  /** Somebody speaks, `wait` seconds from now. Nothing else said before it goes on. */
  say(clip: string, wait = 0): void { void this.spoken?.say(import.meta.env.BASE_URL + clip, wait); }
  hush(): void { this.spoken?.hush(); }
  toggleMusic(): void { this.music?.toggle(); }

  /** Turn the cars up or down. */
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
    }
    this.mix?.update(state, this.muted || state.paused || state.hidden, this.volume);
    this.music?.update(dt, { silent: this.muted || state.hidden, paused: state.paused, under: Math.min(state.paused ? 1 : this.mix?.under ?? 1, this.spoken?.under ?? 1) });
    this.spoken?.update(this.muted || state.hidden);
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
  /** Everybody and everything that is not the player's car. */
  private readonly street: GainNode;
  /** Share of its loudness left to the music right now. */
  under = 1;
  /** Everything the player's own car does to the air. Open only while it moves under power. */
  private readonly own: GainNode;
  private readonly glass: BiquadFilterNode;
  private readonly echo: GainNode;
  private readonly noise: AudioBuffer;
  private readonly player: Voice;
  private rivals: Voice[] = [];
  private readonly loops: Record<'train' | 'road' | 'spray' | 'wind' | 'jet' | 'jetLow' | 'hiss' | 'skid' | 'scrape', Loop>;
  private readonly whistle: { osc: OscillatorNode[]; level: GainNode };
  private readonly squeal: { osc: OscillatorNode[]; level: GainNode; filter: BiquadFilterNode };
  private readonly whine: { osc: OscillatorNode; level: GainNode };
  private stands: { at: THREE.Vector3; pan: PannerNode; level: GainNode }[] = [];
  private readonly seen = { gear: 1, impact: 0, nitro: false, blowoff: 0, count: 9, crash: 0, gas: -9, splash: 0, boost: -9, bell: 0, joint: 0, due: 99 };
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
    this.street = c.createGain();
    this.street.connect(this.world);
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
      skid: this.loop('bandpass', 1500, 1.4), train: this.loop('lowpass', 150, .9, this.street), scrape: this.loop('bandpass', 2600, 2.2, this.world),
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
    if (pan) gain.connect(pan).connect(this.street);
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
      source.connect(level).connect(pan).connect(this.street);
      source.start(0, offset);
      place(pan.positionX, x); place(pan.positionY, y); place(pan.positionZ, z);
      this.stands.push({ at: new THREE.Vector3(x, y, z), pan, level });
    }
  }

  // ---------------------------------------------------------------- one-shots

  /** `side` is where it is heard: 1 on the left, -1 on the right. */
  private burst(o: { hz: number; to?: number; q?: number; type?: BiquadFilterType; attack?: number; seconds: number; level: number; flutter?: number; own?: boolean; side?: number }): void {
    const c = this.context, t = c.currentTime;
    let into: AudioNode = o.own ? this.own : this.world;
    if (o.side) { const pan = c.createStereoPanner(); pan.pan.value = -.75 * o.side; pan.connect(into); into = pan; }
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

  private announce(event: RaceEvent, race?: Race): void {
    switch (event) {
      case 'near': {
        // Air squeezed between two cars, on the side it happened, and a note that climbs with the chain.
        const side = race?.close.side ?? 0, chain = Math.min(6, race?.close.chain ?? 1);
        this.burst({ hz: 2600, to: 300, q: .7, attack: .03, seconds: .42, level: .55, side });
        this.burst({ hz: 190, to: 90, type: 'lowpass', attack: .02, seconds: .26, level: .5, side });
        this.tone(740 * 2 ** ((chain - 1) * 2 / 12), .16, .07);
        break;
      }
      case 'honk':
        // Two notes, falling as the car goes by.
        for (const hz of [415, 523]) this.tone(hz, .75, .05, 0, 'sawtooth', .86);
        break;
      case 'land': {
        // Tyres and springs take the weight, then everything loose in the car.
        const hard = race?.drivers[0].car.thump ?? .6;
        this.burst({ hz: 420, to: 70, type: 'lowpass', seconds: .3, level: .7 + .8 * hard });
        this.tone(66, .3, .3 + .4 * hard, 0, 'sine', .5);
        this.burst({ hz: 2300, to: 1100, q: 1.6, attack: .03, seconds: .22, level: .18 + .3 * hard });
        break;
      }
      case 'snap':
        // A wooden arm breaks across the bonnet.
        this.burst({ hz: 2900, to: 620, q: 1.1, seconds: .13, level: .9 });
        this.tone(340, .07, .22, 0, 'square', .5);
        this.burst({ hz: 1300, to: 800, q: 3, attack: .06, seconds: .4, level: .3 });
        break;
      case 'wreck':
        this.crash(1);
        this.tone(41, 1.1, .7, .02, 'sine', .6);
        this.burst({ hz: 700, to: 90, type: 'lowpass', attack: .05, seconds: 1.5, level: .8 });
        break;
      case 'rail':
        this.burst({ hz: 480, to: 130, q: .85, seconds: .16, level: .48 });
        for (const delay of [0, .054]) this.tone(117, .125, .26, delay, 'triangle', .49);
        break;
      case 'rush':
        this.burst({ hz: 1800, to: 340, q: .8, seconds: .34, level: .26 });
        break;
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
    const underpass = Math.abs(car.x) < 11 && Math.abs(car.z - CROSS_TOWN_Z) < 10;
    const tunnel = riverTunnel(car.x,car.z) || basement(car.x,car.z)
      || (car.x > 105 && car.z > tunnelEnd - 4 && car.z < tunnelStart + 4);
    const covered = s.enclosed ?? (underpass ? .8 : +tunnel);
    to(this.echo.gain, .055 + .565 * covered, .15);

    // ---- when the player's car may be heard: on the gas and rolling. A gear change lifts for a moment; that is no pause.
    const load = car.onThrottle, gas = load > .08 || car.nitroActive, rolling = clamp01((car.speed - .5) / 2);
    if (gas) seen.gas = t;
    // The last three seconds before the lights go out belong to the engines and the crowd.
    const start = race && race.countdown > 0 && race.countdown < (race.duel ? READY : 3.2) ? 1 : 0;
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
      // The hit in the chest, an octave under the rest. A bottle that only coughs does not get one.
      if (t - seen.boost > 1.2) { this.tone(47, .62, .62, .015, 'sine', .7); seen.boost = t; }
    }
    if (live && !car.nitroActive && seen.nitro && car.nitroBlend > .5) {
      // The bottle shuts: the turbo chatters, and the street comes back with a rush of air.
      this.burst({ own: true, hz: 4600, to: 1500, q: .9, attack: .012, seconds: .48, level: .30, flutter: 29 });
      this.burst({ own: true, hz: 380, to: 1250, q: .5, attack: .16, seconds: .62, level: .20 });
    }
    // For three tenths of a second there is nothing in the world but the bottle; then the rest of it returns.
    const hush = .22 + .78 * clamp01((t - seen.boost - .3) / .35);
    to(this.street.gain, hush, .035);
    // The music leaves the last three seconds before the start to the engines.
    this.under = race && race.mode !== 'roam' && race.countdown > 0 && race.countdown <= 3.1 ? .07 : .35 + .65 * (hush - .22) / .78;
    to(this.loops.jet.level.gain, .20 * car.nitroBlend, .06);
    to(this.loops.jetLow.level.gain, .8 * car.nitroBlend, .06);

    // ---- rubber, water and air
    const speed = clamp01(car.speed / 70), slide = Math.max(...car.slip), grip = clamp01((slide - .26) * 1.5) * clamp01(car.speed / 4);
    const wander = Math.sin(t * 23) * .5 + Math.sin(t * 37.7) * .5;
    to(this.loops.road.level.gain, hush * (.10 * speed ** .6 + (car.traction < .8 ? .5 * speed : 0)), .06);
    to(this.loops.road.filter.frequency, 170 + 420 * speed, .06);
    const splash = s.splash ?? 0;
    to(this.loops.spray.level.gain, .060 * speed ** 1.2 + .34 * splash, splash > seen.splash ? .015 : .09);
    if (splash > .35 && seen.splash < .12) this.burst({ hz: 1700, to: 500, q: .5, attack: .012, seconds: .34, level: .34 * splash });
    seen.splash = splash;
    if (s.shatter) for (const hz of [2900, 4300, 5900, 7600]) { this.burst({ hz: hz * (.9 + Math.random() * .2), q: 9, seconds: .10 + Math.random() * .25, level: .5 }); this.tone(hz * (.9 + Math.random() * .2), .12 + Math.random() * .2, .03, Math.random() * .09, 'sine', .98); }
    to(this.loops.wind.level.gain, hush * (.30 + .14 * car.nitroBlend) * speed ** 2.3, hush < 1 ? .05 : .1);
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

    if (!this.rivals.length) this.rivals = race.garage.slice(1).map((d, i) =>
      this.voice(d.car.spec.cylinders, [.0066, .0052, .0049, .0056, .0074, .0051, .0058][i % 7], .8 + (i % 3) * .3, true));
    this.rivals.forEach((r, i) => {
      const entry = race.garage[i + 1];
      if (!race.drivers.includes(entry) || race.mode === 'roam') {
        to(r.on, 0); to(r.gain.gain, 0); return;
      }
      const other = entry.car, dx = other.x - this.eye.x, dz = other.z - this.eye.z, d = Math.hypot(dx, dz) || 1;
      // Only cars that are close and under way. Waiting on the grid they leave it to the music.
      const near = d < EARSHOT && (other.speed > .5 || !!start) && !race.finished;
      to(r.on, near ? 1 : 0, .05);
      if (!near) { to(r.gain.gain, 0, .12); return; }
      // Doppler: closing cars sound sharper, departing ones flatter.
      const closing = ((other.vx - car.vx) * dx + (other.vz - car.vz) * dz) / d;
      to(r.rpm, Math.max(700, other.rpm) * clamp(343 / (343 + closing), .8, 1.25), .02);
      to(r.load, other.onThrottle, .03);
      to(r.boost, other.boost, .06);
      to(r.gain.gain, ((race.duel ? .65 : .42) + .2 * other.onThrottle) * clamp01((EARSHOT - d) / FADE) * Math.max(clamp01(other.speed / 3), start * (.25 + .75 * other.onThrottle)), .06);
      standAt(other.deck);
      place(r.pan!.positionX, other.x); place(r.pan!.positionY, .5 + streetHeight(other.x, other.z)); place(r.pan!.positionZ, other.z);
      if (other.backfire > r.popped + .02) r.node.port.postMessage(.4 + Math.random() * .4);
      r.popped = other.backfire;
    });

    const count = Math.ceil(race.countdown);
    if (count !== seen.count && race.countdown < READY) {
      if (count > 0 && count <= 3) this.tone(520, .20, .2, 0, 'square');
      if (count === 0 && seen.count > 0) { this.tone(1040, .6, .22, 0, 'square'); this.tone(1560, .5, .09); this.tone(52, .8, .6, 0, 'sine', .62); }
    }
    seen.count = count;
    // The crowd is for driving past, not for waiting in front of.
    const hype = race.finished ? 0 : Math.max(race.alongside ? 1.5 : 0, (race.countdown > -7 ? 1.15 : .7) * rolling, start * 1.25);
    // Reuse the two distant grid voices at the nearest overlook.
    // The original grid positions return automatically on a restart.
    const centers=s.crowdCenters;
    const nearest=centers?.length && race.along>90 ? centers.reduce((a,b)=>
      a.distanceToSquared(this.eye)<b.distanceToSquared(this.eye)?a:b) : undefined;
    this.stands.forEach((stand,i)=>{
      let energy=hype;
      if(centers && i%2){
        const [x,y,z]=Mix.stands[i];
        if(nearest){
          stand.at.copy(nearest);
          stand.at.x+=i===1 ? -2 : 2;
          energy*=1.35+Math.min(.8,Math.abs(car.slipAngle)*2);
        }else stand.at.set(x,y,z);
        place(stand.pan.positionX,stand.at.x);place(stand.pan.positionY,stand.at.y);place(stand.pan.positionZ,stand.at.z);
      }
      to(stand.level.gain,.62*energy*(.86+.14*Math.sin(t*.8+stand.at.z)),.5);
    });
    s.events.forEach(event => this.announce(event, race));
    this.railway(race);
  }

  /** The bell at the crossing, and the train: its horn from far away, its weight from near. */
  private railway(race: Race): void {
    const train = race.venue.crossing?.train, t = this.context.currentTime, seen = this.seen;
    if (!train || race.countdown === READY) { this.loops.train.level.gain.setTargetAtTime(0, t, .1); return; }
    const { line } = train, x = this.eye.x - line.x, z = this.eye.z - line.z, here = x * line.dx + z * line.dz, beside = x * line.dz - z * line.dx;
    const carry = (d: number, far: number) => clamp01(1 - d / far) ** 1.6, bell = carry(Math.hypot(x, z), 260);
    if ((train.closing || race.countdown > 0) && bell > .01 && t > seen.bell) {
      seen.bell = t + .36;
      for (const [hz, level] of [[1180, .11], [1764, .05], [2950, .03]]) this.tone(hz, .34, level * bell, 0, 'sine', .995);
    }
    // Two long, a short and a long, the last as it reaches the road.
    for (const [due, long] of [[6, 1.1], [4.4, 1.1], [2.8, .4], [2, 1.9]]) if (seen.due > due && train.due <= due && seen.due - train.due < 1) {
      const near = carry(Math.hypot(here - train.head, beside), 560);
      if (near > .01) for (const hz of [277, 330, 392, 494]) this.tone(hz, long, .06 * near, 0, 'sawtooth', .985);
    }
    seen.due = train.due;
    const ahead = clamp(here, train.head - train.length, train.head), departing = train.departing(race.countdown), gone = clamp(here, departing - train.length, departing);
    const near = carry(Math.hypot(Math.min(Math.abs(here - ahead), Math.abs(here - gone)), beside), 170);
    this.loops.train.level.gain.setTargetAtTime(1.1 * near, t, .1);
    if (near > .25 && t > seen.joint) {
      seen.joint = t + .62;
      for (const delay of [0, .085]) this.tone(104, .1, .2 * near, delay, 'triangle', .6);
    }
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
