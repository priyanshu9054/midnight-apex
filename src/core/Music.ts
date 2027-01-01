import { clamp01, damp } from '../util/math';

interface Song {
  title: string;
  url: string;
  /** Gain that brings the song to the loudness of the game's own tracks. */
  level?: number;
  /** Seconds of quiet introduction before it gets going. */
  intro?: number;
}

/** The game's own tracks, all made to the same loudness. */
const OWN: Song[] = ['Harbor Heat', 'Sodium Lights', 'Redline Romance', 'Rain on the Wangan', 'Pier Eight', 'Night Ferry']
  .map(title => ({ title, url: `${import.meta.env.BASE_URL}music/${title.toLowerCase().replaceAll(' ', '-')}.m4a`, level: 1 }));

function shuffled<T>(list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
const STORE = 'midnight-apex.music';
/** Loudness of the game's own tracks, in dB. */
const LOUDNESS = -14;
/** Where the song was when the player moved to another screen, so that it carries on there. */
const PLACE = 'midnight-apex.song';
/** Seconds of build-up to keep ahead of the beat when a long introduction is skipped. */
const LEAD = 7;

/** Decodes a song to find how loud it is and where it gets going. */
async function study(song: Song): Promise<void> {
  if (song.level !== undefined) return;
  song.level = 1;
  try {
    const rate = 8000;
    const data = await (await fetch(song.url)).arrayBuffer();
    const wave = (await new OfflineAudioContext(1, 1, rate).decodeAudioData(data)).getChannelData(0);
    const power: number[] = [];
    for (let at = 0; at + rate <= wave.length; at += rate) {
      let sum = 0;
      for (let i = at; i < at + rate; i += 2) sum += wave[i] * wave[i];
      power.push(sum * 2 / rate);
    }
    if (power.length < 20) return;
    const typical = [...power].sort((a, b) => a - b)[Math.floor(power.length * .6)];
    if (typical < 1e-6) return;
    song.level = Math.min(2.5, Math.max(.4, Math.sqrt(10 ** (LOUDNESS / 10) / typical)));
    // It has got going once three seconds in a row come near its usual loudness.
    const start = power.findIndex((_, i) => i + 2 < power.length && Math.min(power[i], power[i + 1], power[i + 2]) > typical * .3);
    if (start > 0 && start < power.length / 2) song.intro = start;
  } catch (error) { console.warn(`[music] could not measure ${song.title}`, error); }
}

export interface MusicState {
  /** Muted by the player, or the tab is in the background. */
  silent: boolean;
  paused: boolean;
}

/** The soundtrack. Songs stream from disk, and carry on from one screen to the next. */
export class Music {
  /** Called with a line to show the player. */
  onNote?: (text: string) => void;
  private readonly element = new Audio();
  private readonly gain: GainNode;
  private songs: Song[] = [];
  private index = -1;
  private failures = 0;
  private level = 0;
  private volume = .7;
  private on = true;

  constructor(private readonly context: AudioContext, out: AudioNode) {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
      if (Number.isFinite(saved.volume)) this.volume = clamp01(saved.volume);
      if (typeof saved.on === 'boolean') this.on = saved.on;
    } catch { /* private windows may refuse storage */ }
    this.gain = context.createGain();
    this.gain.gain.value = 0;
    this.element.preload = 'auto';
    context.createMediaElementSource(this.element).connect(this.gain).connect(out);
    this.element.addEventListener('ended', () => this.next());
    this.element.addEventListener('playing', () => { this.failures = 0; });
    this.element.addEventListener('error', () => {
      if (!this.songs.length) return;
      console.warn(`[music] cannot play ${this.songs[this.index]?.title}`);
      // Skip a broken file, but stop once every song has failed in a row.
      if (++this.failures < this.songs.length) this.next();
    });
    addEventListener('pagehide', () => {
      try { sessionStorage.setItem(PLACE, JSON.stringify({ url: this.songs[this.index]?.url, at: this.element.currentTime })); } catch { /* it starts over instead */ }
    });
    void this.load();
  }

  private async load(): Promise<void> {
    let mine: Song[] = [];
    if (import.meta.env.DEV) {
      try {
        const names: string[] = await (await fetch('/my-music/')).json();
        mine = names.map(name => ({ title: name.replace(/\.[^.]+$/, ''), url: `/my-music/${encodeURIComponent(name)}` }));
      } catch (error) { console.warn('[music] could not read my-music', error); }
    }
    // Your own songs come first, and the game's follow.
    this.songs = [...shuffled(mine), ...shuffled(OWN)];
    let place: { url?: string; at?: number } = {};
    try { place = JSON.parse(sessionStorage.getItem(PLACE) ?? '{}') ?? {}; } catch { /* start from the top */ }
    const last = this.songs.findIndex(s => s.url === place.url);
    if (last > 0) this.songs = [...this.songs.slice(last), ...this.songs.slice(0, last)];
    if (mine.length) await Promise.race([study(this.songs[0]), new Promise(done => setTimeout(done, 2500))]);
    this.next();
    // A long quiet introduction would last half a lap, so the first song starts just before the beat.
    const intro = this.songs[0].intro ?? 0;
    if (last >= 0 && place.at! > 1) this.element.currentTime = place.at!;
    else if (intro > LEAD + 3) this.element.currentTime = intro - LEAD;
  }

  next(): void {
    if (!this.songs.length) return;
    this.index = (this.index + 1) % this.songs.length;
    this.element.src = this.songs[this.index].url;
    void study(this.songs[(this.index + 1) % this.songs.length]);
    if (this.on) { this.play(); this.announce(); }
  }

  /** Show what is playing. */
  announce(): void { if (this.on && this.songs[this.index]) this.onNote?.(`♪  ${this.songs[this.index].title}`); }

  toggle(): void {
    this.on = !this.on;
    this.onNote?.(this.on ? `♪  ${this.songs[this.index]?.title ?? 'Music on'}` : 'Music off');
    this.save();
  }

  turn(by: number): void {
    this.volume = clamp01(Math.round((this.volume + by) * 10) / 10);
    if (by > 0) this.on = true;
    this.onNote?.(`Music ${Math.round(this.volume * 100)}%`);
    this.save();
  }

  update(dt: number, s: MusicState): void {
    const quiet = s.silent || !this.on;
    this.level = damp(this.level, quiet ? 0 : s.paused ? .5 : 1, 5, dt);
    const t = this.context.currentTime;
    this.gain.gain.setTargetAtTime(this.volume ** 1.6 * this.level * 1.1 * (this.songs[this.index]?.level ?? 1), t, .03);
    // Stop the stream once it has faded, and pick it up from the same bar later.
    if (quiet && this.level < .01) { if (!this.element.paused) this.element.pause(); }
    else if (!quiet && this.element.paused && this.element.src && !this.element.ended && !this.element.error) this.play();
  }

  private play(): void {
    void this.element.play().catch((error: DOMException) => {
      // A newer song or a pause interrupts the old request; that is normal.
      if (error.name !== 'AbortError' && error.name !== 'NotSupportedError') console.warn('[music]', error.message);
    });
  }

  private save(): void {
    try { localStorage.setItem(STORE, JSON.stringify({ volume: this.volume, on: this.on })); } catch { /* not worth telling anyone */ }
  }
}
