/**
 * Composes and renders the game's own race music. Original work: every note is
 * written below and every sound is synthesised, so it can ship with the game.
 *
 *   node art/scripts/make_music.mjs [outDir] [name-of-one-tune]
 *
 * Writes AAC through macOS `afconvert`; elsewhere it leaves WAV files.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SR = 44100, TAU = Math.PI * 2;
let seed = 7;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const noise = () => rnd() * 2 - 1;
const hz = midi => 440 * 2 ** ((midi - 69) / 12);

class Bus {
  constructor(seconds) { this.l = new Float32Array(Math.ceil(seconds * SR)); this.r = new Float32Array(this.l.length); }
  /** `f(time, index)` returns one mono sample; pan runs -1 to 1. */
  play(at, length, pan, f) {
    const from = Math.round(at * SR), n = Math.min(Math.round(length * SR), this.l.length - from);
    const gl = Math.cos((pan + 1) * Math.PI / 4), gr = Math.sin((pan + 1) * Math.PI / 4);
    for (let i = 0; i < n; i++) { const v = f(i / SR, i); this.l[from + i] += v * gl; this.r[from + i] += v * gr; }
  }
}

/** State-variable filter; mode is low, band or high. */
function filter() {
  let a = 0, b = 0;
  return (x, cutoff, q, mode = 'low') => {
    const g = Math.tan(Math.PI * Math.min(cutoff, SR * .45) / SR), k = 1 / q, d = 1 / (1 + g * (g + k));
    const v1 = d * (a + g * (x - b)), v2 = b + g * v1;
    a = 2 * v1 - a; b = 2 * v2 - b;
    return mode === 'low' ? v2 : mode === 'band' ? v1 * k : x - k * v1 - v2;
  };
}

/** Band-limited sawtooth. */
function saw(phase = rnd()) {
  return f => {
    const d = f / SR;
    phase += d; if (phase >= 1) phase -= 1;
    let v = 2 * phase - 1;
    if (phase < d) { const t = phase / d; v -= t + t - t * t - 1; }
    else if (phase > 1 - d) { const t = (phase - 1) / d; v -= t * t + t + t + 1; }
    return v;
  };
}
const gate = (t, length, attack, release) => Math.min(1, t / attack) * (t > length ? Math.max(0, 1 - (t - length) / release) : 1);

// ---------------------------------------------------------------- instruments

const kit = bus => ({
  kick(t, v = 1, tail = .30) {
    let p = 0;
    bus.play(t, tail + .1, 0, s => {
      p += (47 + 155 * Math.exp(-s * 38) + 520 * Math.exp(-s * 260)) / SR;
      return Math.tanh(Math.sin(p * TAU) * 1.7 * Math.exp(-s / tail * 2.6) + noise() * .25 * Math.exp(-s * 420)) * .95 * v;
    });
  },
  snare(t, v = 1) {
    const f = filter(), g = filter();
    bus.play(t, .3, .04, s => {
      const n = noise();
      return v * (f(n, 1900, .8, 'band') * Math.exp(-s * 19) * 1.1 + g(n, 5200, .7, 'high') * Math.exp(-s * 27) * .34
        + Math.sin(TAU * (188 * s + 5 * (1 - Math.exp(-s * 60)))) * Math.exp(-s * 26) * .55);
    });
  },
  clap(t, v = 1) {
    const f = filter();
    bus.play(t, .32, -.06, s => {
      const burst = s < .032 ? Math.exp(-(s % .0105) * 260) : Math.exp(-(s - .032) * 17);
      return f(noise(), 1350, 1.3, 'band') * burst * 1.25 * v;
    });
  },
  /** Dry, pitched rim that carries the dembow. */
  timbal(t, v = 1, note = 64) {
    const f = filter(), w = hz(note);
    bus.play(t, .22, .22, s => v * (Math.sin(TAU * (w * s + 1.6 * (1 - Math.exp(-s * 70)))) * Math.exp(-s * 24) * .62 + f(noise(), 2600, 1.4, 'band') * Math.exp(-s * 60) * .8));
  },
  hat(t, v = 1, open = false, pan = .25) {
    const f = filter();
    bus.play(t, open ? .3 : .07, pan, s => f(noise(), 8200, .8, 'high') * Math.exp(-s * (open ? 13 : 75)) * .34 * v);
  },
  shaker(t, v = 1) {
    const f = filter();
    bus.play(t, .09, -.38, s => f(noise(), 6100, 1.2, 'band') * Math.min(1, s * 60) * Math.exp(-s * 42) * .46 * v);
  },
  taiko(t, v = 1, note = 36, pan = 0) {
    const f = filter(), w = hz(note);
    let p = 0;
    bus.play(t, 1.1, pan, s => {
      p += w * (1 + .75 * Math.exp(-s * 24)) / SR;
      return v * (Math.sin(p * TAU) * Math.exp(-s * 4.4) * .85 + Math.sin(p * TAU * 1.59) * Math.exp(-s * 11) * .26 + f(noise(), 640, .7) * Math.exp(-s * 34) * 1.1);
    });
  },
  crash(t, v = 1) {
    const f = filter();
    bus.play(t, 2.6, -.2, s => f(noise(), 5200 - 1300 * Math.min(1, s), .6, 'high') * Math.exp(-s * 1.9) * .30 * v);
  },
  riser(t, length, v = 1) {
    const f = filter(), o = saw();
    bus.play(t, length, 0, s => { const k = s / length; return (f(noise(), 300 + 7600 * k * k, 2.6, 'band') * .55 + o(110 * 2 ** (k * 2.6)) * .07) * k * k * v; });
  },
  boom(t, v = 1) {
    let p = 0;
    bus.play(t, 1.8, 0, s => { p += (34 + 70 * Math.exp(-s * 7)) / SR; return Math.tanh(Math.sin(p * TAU) * 1.5) * Math.exp(-s * 2.3) * .8 * v; });
  },
});

/** A gang of voices shouting one syllable. */
function shout(bus, t, v = 1, vowel = [620, 1750]) {
  for (let i = 0; i < 9; i++) {
    const o = saw(), a = filter(), b = filter(), base = hz(47 + i % 3 * 5 + rnd() * 1.6), late = rnd() * .018;
    bus.play(t + late, .34, noise() * .8, s => {
      const x = o(base * (1 + .16 * Math.exp(-s * 9) - s * .35)) + noise() * .5;
      return (a(x, vowel[0], 5, 'band') + b(x, vowel[1], 7, 'band') * .6) * gate(s, .13, .012, .19) * .17 * v;
    });
  }
}

/** Wide detuned stack with an opening filter. */
function stack(bus, t, length, notes, { v = 1, cutoff = 2400, open = 0, voices = 6, detune = .011, attack = .008, release = .16, q = .8 } = {}) {
  for (const side of [-1, 1]) {
    const osc = notes.flatMap(n => Array.from({ length: voices / 2 }, (_, i) => [saw(), hz(n) * (1 + side * detune * (i + .5) / voices * 2)]));
    const f = filter(), gain = .5 * v / Math.sqrt(osc.length);
    bus.play(t, length + release, side * .72, s => {
      let x = 0;
      for (const [o, w] of osc) x += o(w);
      return f(x, cutoff * (1 + open * Math.exp(-s * 7)), q) * gate(s, length, attack, release) * gain;
    });
  }
}

/** Synth brass: each note leans up into pitch while the filter blows open. */
function brass(bus, t, length, notes, v = 1) {
  notes.forEach((n, k) => {
    const o = [saw(), saw(), saw()], f = filter(), w = hz(n);
    bus.play(t, length + .12, (k % 2 ? 1 : -1) * .3, s => {
      const bend = 1 - .035 * Math.exp(-s * 42), x = o[0](w * bend) + o[1](w * 1.006 * bend) + o[2](w * .994 * bend);
      return Math.tanh(f(x, 480 + 4300 * (1 - Math.exp(-s * 40)) * Math.exp(-s * 3.4), 1.1) * .85) * gate(s, length, .014, .1) * .30 * v;
    });
  });
}

/** Squeezebox: two reeds a few cents apart, beating against each other. */
function reed(bus, t, length, n, v = 1) {
  const a = saw(), b = saw(), c = saw(), f = filter(), g = filter(), w = hz(n);
  bus.play(t, length + .06, -.12, s => {
    const x = a(w) + b(w * 1.0085) * .9 + c(w * 2.003) * .35;
    return (f(x, 3300, .9) * .55 + g(x, 1250, 2.2, 'band') * .5) * gate(s, length, .016, .05) * (1 - .10 * Math.sin(TAU * 5.4 * s)) * .27 * v;
  });
}

/** Sub with some teeth, sliding from the note before when asked. */
function bass(bus, t, length, n, { v = 1, from = n, drive = 2.2, bite = .35 } = {}) {
  let p = 0;
  const o = saw(), f = filter();
  bus.play(t, length + .04, 0, s => {
    const w = hz(from + (n - from) * Math.min(1, s / .07));
    p += w / SR;
    return (Math.tanh(Math.sin(p * TAU) * drive) * .62 + f(o(w * 2), 260 + 1500 * Math.exp(-s * 14), 1.4) * bite) * gate(s, length, .005, .035) * .62 * v;
  });
}

/** Plucked string, as a feedback delay line. `damp` near 1 rings, near .4 is a dull thud. */
function pluck(bus, t, length, n, { v = 1, damp = .5, pan = 0, bend = 0 } = {}) {
  const w = hz(n), size = Math.max(8, Math.floor(SR / w)), line = Float32Array.from({ length: size }, noise);
  const body = filter();
  // The string holds a whole number of samples, so run it slightly fast or slow to land on pitch.
  const rate = w * (size - (1 - damp)) / SR;
  let i = 0, turn = 1, was = 0, out = 0;
  const vibrate = () => {
    const j = i++ % size, next = (j + 1) % size, y = line[j];
    line[j] = (y * damp + line[next] * (1 - damp)) * .9965;
    return y;
  };
  for (let k = 0; k < 2; k++) for (let j = 1; j < size; j++) line[j] = (line[j] + line[j - 1]) * .5;
  bus.play(t, length, pan, s => {
    for (turn += rate; turn >= 1; turn--) { was = out; out = vibrate(); }
    const x = was + (out - was) * turn;
    return (x + body(x, 900 * (1 + bend), 1.2, 'band') * .7) * Math.min(1, (length - s) * 30) * .8 * v;
  });
}

/** Slow strings. */
const pad = (bus, t, length, notes, v = 1, cutoff = 900) => stack(bus, t, length, notes, { v, cutoff, voices: 6, detune: .016, attack: .5, release: .9, q: .6 });

// ---------------------------------------------------------------- mixing desk

/** Dip a bus under every kick. */
function duck(bus, kicks, depth, time) {
  const gain = new Float32Array(bus.l.length).fill(1);
  for (const at of kicks) {
    const from = Math.round(at * SR), n = Math.min(Math.round(time * SR), gain.length - from);
    for (let i = 0; i < n; i++) gain[from + i] = Math.min(gain[from + i], 1 - depth * (1 - i / n) ** 1.6 * Math.min(1, i / 90));
  }
  for (let i = 0; i < gain.length; i++) { bus.l[i] *= gain[i]; bus.r[i] *= gain[i]; }
}

/** Eight combs and four all-passes a side. */
function room(bus, level, decay = .8, bright = .35) {
  const out = new Bus(bus.l.length / SR);
  [[bus.l, out.l, 0], [bus.r, out.r, 23]].forEach(([input, output, spread]) => {
    const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map(n => ({ d: new Float32Array(n + spread), i: 0, low: 0 }));
    const passes = [556, 441, 341, 225].map(n => ({ d: new Float32Array(n + spread), i: 0 }));
    for (let i = 0; i < input.length; i++) {
      let sum = 0;
      for (const c of combs) {
        const y = c.d[c.i];
        c.low += (y - c.low) * bright;
        c.d[c.i] = input[i] * .11 + c.low * (.72 + .25 * decay);
        c.i = (c.i + 1) % c.d.length;
        sum += y;
      }
      for (const p of passes) { const y = p.d[p.i], x = sum + y * .5; p.d[p.i] = x; p.i = (p.i + 1) % p.d.length; sum = y - x * .5; }
      output[i] = sum * level;
    }
  });
  return out;
}

function echo(bus, seconds, feedback, level) {
  const n = Math.round(seconds * SR), l = Float32Array.from(bus.l), r = Float32Array.from(bus.r);
  for (let i = n; i < l.length; i++) { l[i] += r[i - n] * feedback; r[i] += l[i - n] * feedback; }
  for (let i = n; i < l.length; i++) { bus.l[i] += r[i - n] * level; bus.r[i] += l[i - n] * level; }
}

function mix(buses, target = -13.5) {
  const n = buses[0][0].l.length, out = new Bus(n / SR);
  for (const ch of ['l', 'r']) {
    const y = out[ch];
    for (const [bus, gain] of buses) for (let i = 0; i < n; i++) y[i] += bus[ch][i] * gain;
    // Leave the bottom octave to the engine and give the tune some air to cut through it.
    const hp = filter(), mid = filter(), top = filter();
    for (let i = 0; i < n; i++) {
      const x = hp(y[i], 38, .7, 'high');
      y[i] = x + mid(x, 1700, .6, 'band') * .55 + top(x, 3400, .7, 'high') * 1.5;
    }
  }
  const level = () => { let sum = 0; for (let i = 0; i < n; i++) sum += out.l[i] ** 2 + out.r[i] ** 2; return 10 * Math.log10(sum / n / 2); };
  // Glue: a slow two-to-one compressor, then a soft ceiling, twice so the loudness lands on target.
  let env = 0;
  const pre = 10 ** ((target - level()) / 20);
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(out.l[i]), Math.abs(out.r[i])) * pre;
    env += (p - env) * (p > env ? .004 : .00012);
    const g = pre * (env > .32 ? Math.sqrt(.32 / env) : 1);
    out.l[i] *= g; out.r[i] *= g;
  }
  for (let pass = 0; pass < 2; pass++) {
    const g = 10 ** ((target - level()) / 20);
    for (let i = 0; i < n; i++) { out.l[i] = Math.tanh(out.l[i] * g * 1.05) * .93; out.r[i] = Math.tanh(out.r[i] * g * 1.05) * .93; }
  }
  const fade = Math.round(SR * .02);
  for (let i = 0; i < fade; i++) { out.l[n - 1 - i] *= i / fade; out.r[n - 1 - i] *= i / fade; }
  return out;
}

// ---------------------------------------------------------------- the tunes

/** Club latin at 130: dembow drums, squeezebox riff, brass answers. D minor. */
function harborHeat() {
  const beat = 60 / 130, bar = beat * 4, step = beat / 4;
  const plan = [['intro', 8], ['build', 4], ['drop', 16], ['break', 8], ['build', 4], ['drop', 16], ['last', 16], ['end', 2]];
  const bars = plan.reduce((n, [, b]) => n + b, 0), length = bars * bar + 2.5;
  const drums = new Bus(length), low = new Bus(length), keys = new Bus(length), lead = new Bus(length), air = new Bus(length);
  const k = kit(drums), a = kit(air), kicks = [];
  // Dm, Gm, B flat, A: two beats of push into the A each time round.
  const chords = [[50, 57, 62, 65, 69], [55, 58, 62, 67, 70], [46, 58, 62, 65, 70], [45, 57, 61, 64, 69]];
  // [sixteenth, length, note] over four bars; answers live in the gaps.
  const riff = [
    [0, 2, 74], [3, 2, 77], [6, 2, 76], [8, 1, 74], [10, 2, 72], [12, 3, 74],
    [16, 2, 70], [19, 2, 74], [22, 2, 79], [24, 1, 77], [26, 2, 74], [28, 3, 70],
    [32, 2, 77], [35, 2, 74], [38, 2, 77], [40, 1, 81], [42, 2, 79], [44, 3, 77],
    [48, 2, 76], [51, 2, 73], [54, 2, 76], [56, 2, 79], [58, 1, 77], [59, 1, 76], [60, 3, 73],
  ];
  let at = 0;
  for (const [part, count] of plan) {
    const start = at * bar, full = part === 'drop' || part === 'last';
    if (full) { a.crash(start); a.boom(start); }
    for (let b = 0; b < count; b++) {
      const t = start + b * bar, chord = chords[b % 4], fill = b % 8 === 7;
      if (part === 'end') { if (!b) { k.kick(t); a.crash(t); brass(keys, t, .5, chords[0].slice(1), 1.1); bass(low, t, .7, 38); shout(air, t, 1.2); } continue; }
      for (let q = 0; q < 4; q++) {
        const tq = t + q * beat;
        if (full || (part === 'build' && b < 2) || (part === 'intro' && b >= 4)) { if (!(fill && q === 3 && full)) { k.kick(tq); kicks.push(tq); } }
        if (full) { k.hat(tq + beat / 2, .9, true); k.shaker(tq, .5); k.shaker(tq + step, .8); k.shaker(tq + step * 2, .6); k.shaker(tq + step * 3, .9); }
        else if (part !== 'break') k.shaker(tq + beat / 2, .8);
      }
      // Three-three-two: the heartbeat of reggaeton.
      if (part !== 'break' || b >= 4) for (const s of [3, 6, 11, 14]) { k.timbal(t + s * step, full ? .95 : .7, s % 8 === 3 ? 62 : 66); if (full) k.snare(t + s * step, .62); }
      if (full) { k.clap(t + beat, .55); k.clap(t + beat * 3, .55); }
      if (fill && full) for (const [s, n] of [[10, 69], [12, 66], [13, 66], [14, 62], [15, 57]]) k.timbal(t + s * step, 1.15, n);
      if (part === 'build') {
        const every = b < 2 ? 4 : b < 3 ? 2 : 1;
        for (let s = 0; s < 16; s += every) k.snare(t + s * step, .25 + .5 * (b * 16 + s) / 64);
        if (!b) a.riser(start, count * bar, 1);
        if (b === 3) for (const s of [8, 12]) shout(air, t + s * step, 1.1);
      }
      // Bass follows the dembow, up an octave on the last push.
      const root = [38, 43, 34, 33][b % 4];
      if (full) for (const [s, n, o] of [[0, 3, 0], [3, 3, 0], [6, 2, 12], [8, 3, 0], [11, 3, 0], [14, 2, 12]]) bass(low, t + s * step, n * step * .86, root + o, { v: 1 });
      else if (part !== 'break') bass(low, t, bar * .9, root, { v: .7, bite: .1 });
      else pad(keys, t, bar, chord.slice(1), .85, 1000);
      if (full) for (const s of [3, 6, 11, 14]) stack(keys, t + s * step, step * 1.3, chord.slice(1), { v: .72, cutoff: 1500, open: 2.2 });
      if (part === 'last') brass(keys, t, step * 5, chord.slice(1, 4).map(n => n + 12), .55);
      if (full && b % 4 === 3) { brass(keys, t + 8 * step, step * 1.6, chord.slice(2).map(n => n + 12), .95); brass(keys, t + 11 * step, step * 2.6, chord.slice(2).map(n => n + 12), 1.05); }
      if (full && b % 2 === 1) shout(air, t + 14 * step, .9);
      if (full && b % 8 === 3) shout(air, t + 6 * step, .8, [480, 900]);
      if (part === 'break' && b === 7) { shout(air, t + 8 * step); shout(air, t + 12 * step); }
    }
    for (let b = 0; b < count; b += 4) {
      if (part === 'build' || part === 'end') continue;
      const quiet = part === 'intro' ? .75 : part === 'break' ? .8 : 1;
      for (const [s, n, note] of riff) {
        reed(lead, start + b * bar + s * step, n * step * .88, note, quiet);
        if (part === 'last') stack(lead, start + b * bar + s * step, n * step * .9, [note + 12], { v: .42, cutoff: 3800, open: .6, voices: 6 });
      }
    }
    at += count;
  }
  duck(low, kicks, .72, .19); duck(keys, kicks, .5, .24); duck(lead, kicks, .24, .18);
  echo(lead, beat * .75, .28, .20);
  const wet = room(lead, .5, .72), hall = room(air, .8, .86);
  return mix([[drums, 1], [low, .62], [keys, 1.1], [lead, 1.15], [air, .8], [wet, .55], [hall, .5], [room(keys, .4, .7), .4]]);
}

/** Night-drive hip hop at 100: taiko, plucked strings, long sub, horns. E with a flat second. */
function rainOnTheWangan() {
  const beat = 60 / 100, bar = beat * 4, step = beat / 4, swing = step * .14;
  const plan = [['intro', 4], ['verse', 12], ['hook', 12], ['break', 4], ['verse', 8], ['hook', 16], ['end', 2]];
  const bars = plan.reduce((n, [, b]) => n + b, 0), length = bars * bar + 3;
  const drums = new Bus(length), low = new Bus(length), keys = new Bus(length), lead = new Bus(length), air = new Bus(length);
  const k = kit(drums), a = kit(air), kicks = [];
  const time = s => s * step + (s % 2 ? swing : 0);
  const koto = [
    [[0, 76], [3, 77], [4, 76], [6, 71], [8, 72], [11, 71], [12, 69], [14, 64]],
    [[0, 65], [2, 64], [6, 69], [8, 71], [10, 72], [12, 71], [15, 77]],
    [[0, 76], [3, 77], [4, 76], [6, 81], [8, 83], [11, 81], [12, 77], [14, 76]],
    [[0, 77], [2, 76], [4, 72], [6, 71], [8, 65], [10, 64], [12, 64]],
  ];
  const roots = [28, 28, 33, 29], harmony = [[52, 59, 64, 67], [52, 59, 65, 69], [57, 60, 64, 69], [53, 57, 60, 65]];
  let at = 0;
  for (const [part, count] of plan) {
    const start = at * bar, hook = part === 'hook', beatOn = hook || part === 'verse';
    if (hook) { a.crash(start); a.boom(start, 1.2); }
    if (part === 'break') a.riser(start + bar, bar * 3, .9);
    for (let b = 0; b < count; b++) {
      const t = start + b * bar, i = b % 4, fill = b % 4 === 3;
      if (part === 'end') { if (!b) { k.taiko(t, 1.2, 33); a.crash(t, .8); a.boom(t); pluck(lead, t, 2.6, 52, { damp: .8 }); pluck(lead, t + .03, 2.6, 64, { damp: .8 }); brass(keys, t, .9, [52, 59, 64], .9); } continue; }
      if (beatOn) {
        for (const s of hook ? [0, 3, 7, 10] : [0, 7, 10]) { const tk = t + time(s); k.kick(tk, s ? .85 : 1, .36); kicks.push(tk); }
        for (const s of [4, 12]) { k.snare(t + time(s), .95); k.clap(t + time(s), .5); }
        for (let s = 0; s < 16; s++) if (hook || s % 2 === 0) k.hat(t + time(s), s % 4 === 2 ? .95 : .5 + .2 * rnd(), s === 14 && i % 2 === 1, .3);
        if (hook && i === 1) for (let s = 0; s < 6; s++) k.hat(t + time(8) + s * step / 3, .6, false, -.3);
        if (fill) for (const [s, v] of [[13, .4], [14, .6], [15, .8]]) k.snare(t + time(s), v);
      }
      if (hook || part === 'intro' || part === 'break') {
        for (const [s, n, v, p] of [[0, 33, 1.1, 0], [6, 38, .7, -.5], [8, 33, .85, .1], [11, 40, .6, .5], [14, 38, .75, -.4]]) k.taiko(t + time(s), v * (hook ? .62 : .85), n, p);
        if (fill) for (let s = 0; s < 8; s++) k.taiko(t + time(8 + s), .3 + s * .09, 40 - (s >> 1), s % 2 ? .5 : -.5);
      }
      const root = roots[i];
      if (beatOn) {
        bass(low, t, time(6) * .95, root, { v: 1.05, drive: 2.8, bite: hook ? .34 : .16 });
        bass(low, t + time(7), time(3), root, { v: .95, drive: 2.8, bite: hook ? .34 : .16 });
        bass(low, t + time(10), time(5), root + (fill ? 12 : 7), { v: .95, from: root, drive: 2.8, bite: hook ? .34 : .16 });
      }
      pad(keys, t, bar, harmony[i], hook ? .6 : .8, hook ? 1100 : 620 + 60 * b);
      if (hook) for (const [s, n] of [[0, 2.4], [3, 1.2], [6, 3]]) brass(keys, t + time(s), n * step, harmony[i].slice(0, 3).map(x => x + (i === 3 ? 12 : 0)), s ? .7 : .95);
      if (part !== 'break') for (const [s, n] of koto[i]) {
        const tn = t + time(s);
        pluck(lead, tn, 1.3, n, { v: .85, damp: .62, pan: s % 4 ? .28 : -.18 });
        if (hook) pluck(lead, tn + .012, .5, n - 12, { v: .65, damp: .44, pan: -.35, bend: .8 });
      }
      if (part === 'intro' && b === 3 || part === 'break' && b === 3) for (let s = 0; s < 6; s++) pluck(lead, t + time(8) + s * .034, 1.4, [64, 65, 69, 71, 72, 76][s], { v: .7, damp: .7, pan: s / 5 - .5 });
      if (hook && i === 3) { shout(air, t + time(8), 1, [420, 800]); shout(air, t + time(12), 1.1, [420, 800]); }
    }
    at += count;
  }
  duck(low, kicks, .45, .12); duck(keys, kicks, .35, .22);
  echo(lead, beat * .75, .34, .30);
  return mix([[drums, 1], [low, .62], [keys, .95], [lead, 1.15], [air, .8], [room(lead, .6, .85), .6], [room(keys, .5, .9), .5], [room(drums, .22, .5), .35], [room(air, .8, .9), .5]], -14);
}

/** Tuned cowbell: two square waves a fifth apart, through a narrow band. */
function cowbell(bus, t, length, n, v = 1, pan = 0) {
  const w = hz(n), a = [saw(0), saw(.5)], b = [saw(.2), saw(.7)], f = filter(), g = filter();
  bus.play(t, length + .18, pan, s => {
    const x = a[0](w) - a[1](w) + (b[0](w * 1.498) - b[1](w * 1.498)) * .7;
    return Math.tanh((f(x, 2100, 1.5, 'band') + g(x, 900, 1.1, 'band') * .8) * 1.3) * (Math.exp(-s * 26) * .6 + Math.exp(-s * 6.5) * .5) * gate(s, length, .002, .16) * .5 * v;
  });
}

/** Two or three saws rubbing against each other far down, with the filter slowly opening and closing. */
function growl(bus, t, length, n, { v = 1, rate = 2, low = 180, high = 900 } = {}) {
  const o = [saw(), saw(), saw()], f = filter(), w = hz(n);
  let p = 0;
  bus.play(t, length + .05, 0, s => {
    p += w / SR;
    const x = o[0](w * 2 * 1.008) + o[1](w * 2 * .992) + o[2](w * 1.003);
    return (Math.tanh(f(x, low + (high - low) * (.5 - .5 * Math.cos(TAU * rate * s)), 1.5) * 1.5) * .5 + Math.sin(p * TAU) * .62) * gate(s, length, .008, .04) * .62 * v;
  });
}

/** Drift phonk at 145: cowbell riff over a distorted low end. F sharp minor. */
function sodiumLights() {
  const beat = 60 / 145, bar = beat * 4, step = beat / 4;
  const plan = [['intro', 8], ['verse', 8], ['drop', 16], ['break', 8], ['drop', 16], ['last', 8], ['end', 2]];
  const bars = plan.reduce((n, [, b]) => n + b, 0), length = bars * bar + 2.5;
  const drums = new Bus(length), low = new Bus(length), keys = new Bus(length), lead = new Bus(length), air = new Bus(length);
  const k = kit(drums), a = kit(air), kicks = [];
  const riff = [
    [[0, 66], [3, 66], [6, 69], [8, 66], [11, 73], [12, 72], [14, 69]],
    [[0, 66], [3, 66], [6, 69], [8, 71], [11, 69], [12, 68], [14, 64]],
    [[0, 62], [3, 62], [6, 66], [8, 62], [11, 69], [12, 68], [14, 66]],
    [[0, 61], [3, 61], [6, 65], [8, 68], [11, 71], [12, 69], [14, 65]],
  ];
  const roots = [30, 28, 26, 25], harmony = [[54, 57, 61], [52, 56, 59], [50, 54, 57], [49, 53, 56]];
  let at = 0;
  for (const [part, count] of plan) {
    const start = at * bar, full = part === 'drop' || part === 'last';
    if (full) { a.crash(start); a.boom(start, 1.2); }
    if (part === 'break' || part === 'verse') a.riser(start + (count - 2) * bar, bar * 2, .95);
    for (let b = 0; b < count; b++) {
      const t = start + b * bar, i = b % 4, fill = b % 8 === 7;
      if (part === 'end') { if (!b) { k.kick(t, 1.1, .5); a.crash(t); a.boom(t); cowbell(lead, t, .6, 66, 1.1); bass(low, t, 1.2, 30, { drive: 4 }); shout(air, t, 1.1, [420, 800]); } continue; }
      if (full) {
        for (let q = 0; q < 4; q++) { if (fill && q === 3) continue; k.kick(t + q * beat, 1, .26); kicks.push(t + q * beat); }
        for (const q of [1, 3]) { k.clap(t + q * beat, .85); k.snare(t + q * beat, .45); }
        for (let q = 0; q < 4; q++) k.hat(t + q * beat + beat / 2, 1, true);
        for (let s = 0; s < 16; s++) k.hat(t + s * step, .35 + .25 * (s % 4 === 2), false, s % 2 ? .4 : -.3);
        if (fill) for (let s = 0; s < 6; s++) k.snare(t + 12 * step + s * step * 2 / 3, .35 + s * .11);
      } else if (part === 'verse') {
        for (const s of [0, 6, 10]) { k.kick(t + s * step, .9, .3); kicks.push(t + s * step); }
        k.snare(t + 8 * step, .9); k.clap(t + 8 * step, .6);
        for (let s = 0; s < 16; s += 2) k.hat(t + s * step, .7);
        if (i === 3) for (let s = 0; s < 6; s++) k.hat(t + 12 * step + s * step * 2 / 3, .7, false, -.3);
      } else if (b >= 4) { k.kick(t, .8, .4); kicks.push(t); if (b % 2) k.snare(t + 12 * step, .4); }
      const root = roots[i];
      if (full) for (const [s, n, o] of [[0, 3, 0], [3, 3, 0], [6, 2, 12], [8, 3, 0], [11, 3, 0], [14, 2, i === 3 ? 7 : 12]]) bass(low, t + s * step, n * step * .92, root + o, { v: 1, drive: 5, bite: .6, from: root });
      else if (part === 'verse') { bass(low, t, 6 * step * .95, root, { v: 1, drive: 4, bite: .3 }); bass(low, t + 6 * step, 8 * step, root, { v: .95, drive: 4, bite: .3 }); }
      pad(keys, t, bar, harmony[i], full ? .4 : .85, full ? 800 : 700 + 50 * b);
      if (part === 'last') for (const s of [2, 6, 10, 14]) stack(keys, t + s * step, step * 1.4, harmony[i].map(n => n + 12), { v: .7, cutoff: 2200, open: 1.6 });
      const quiet = part === 'intro' ? .5 + b * .05 : part === 'break' ? .7 : 1;
      if (part !== 'verse' || b >= 4) for (const [s, n] of riff[i]) {
        cowbell(lead, t + s * step, step * 1.6, n, quiet, s % 4 ? .2 : -.1);
        if (full) cowbell(lead, t + s * step, step, n + 12, .42, -.35);
      }
      if (full && i === 3) { shout(air, t + 8 * step, .9, [420, 800]); shout(air, t + 12 * step, 1, [420, 800]); }
      if (part === 'verse' && i === 1) shout(air, t + 12 * step, .7, [620, 1750]);
    }
    at += count;
  }
  duck(low, kicks, .55, .15); duck(keys, kicks, .6, .26); duck(lead, kicks, .2, .14);
  echo(lead, beat * .75, .3, .24);
  return mix([[drums, 1], [low, .62], [keys, 1], [lead, 1.25], [air, .8], [room(lead, .6, .85), .5], [room(keys, .5, .85), .4], [room(air, .8, .9), .5]]);
}

/** Eurobeat at 156 for mountain and harbour roads alike: galloping bass, bright brass, a tune to shout along to. A minor. */
function redlineRomance() {
  const beat = 60 / 156, bar = beat * 4, step = beat / 4;
  const plan = [['intro', 8], ['verse', 16], ['rise', 8], ['chorus', 16], ['riff', 8], ['chorus', 16], ['end', 2]];
  const bars = plan.reduce((n, [, b]) => n + b, 0), length = bars * bar + 2.5;
  const drums = new Bus(length), low = new Bus(length), keys = new Bus(length), lead = new Bus(length), air = new Bus(length);
  const k = kit(drums), a = kit(air), kicks = [];
  // Am F G C, then Am F G E to lead round again. The climb sits on D minor and E.
  const main = [[33, [57, 60, 64]], [29, [57, 60, 65]], [31, [55, 59, 62]], [36, [55, 60, 64]], [33, [57, 60, 64]], [29, [57, 60, 65]], [31, [55, 59, 62]], [28, [56, 59, 64]]];
  const climb = [[38, [57, 62, 65]], [38, [57, 62, 65]], [33, [57, 60, 64]], [33, [57, 60, 64]], [29, [57, 60, 65]], [31, [55, 59, 62]], [28, [56, 59, 64]], [28, [56, 59, 64]]];
  // [sixteenth, length, note], two bars at a time.
  const hook = [
    [[0, 3, 76], [3, 3, 72], [6, 2, 69], [8, 3, 72], [11, 3, 74], [14, 2, 76], [16, 3, 77], [19, 3, 76], [22, 2, 72], [24, 6, 69]],
    [[0, 3, 74], [3, 3, 71], [6, 2, 67], [8, 3, 71], [11, 3, 74], [14, 2, 79], [16, 4, 76], [20, 4, 72], [24, 6, 67]],
    [[0, 3, 76], [3, 3, 72], [6, 2, 69], [8, 3, 72], [11, 3, 74], [14, 2, 76], [16, 3, 77], [19, 3, 79], [22, 2, 77], [24, 6, 81]],
    [[0, 3, 79], [3, 3, 77], [6, 2, 74], [8, 3, 71], [11, 3, 74], [14, 2, 77], [16, 4, 76], [20, 4, 80], [24, 7, 83]],
  ];
  const song = [
    [[0, 4, 76], [4, 2, 74], [6, 2, 72], [8, 6, 69], [16, 4, 72], [20, 2, 74], [22, 2, 76], [24, 6, 77]],
    [[0, 4, 74], [4, 2, 72], [6, 2, 71], [8, 6, 67], [16, 4, 72], [20, 4, 74], [24, 7, 76]],
    [[0, 4, 81], [4, 2, 79], [6, 2, 76], [8, 6, 72], [16, 4, 77], [20, 2, 76], [22, 2, 74], [24, 6, 72]],
    [[0, 4, 74], [4, 4, 79], [8, 6, 77], [16, 4, 76], [20, 4, 80], [24, 7, 76]],
  ];
  let at = 0;
  for (const [part, count] of plan) {
    const start = at * bar, loud = part === 'chorus' || part === 'riff';
    if (loud || part === 'intro') a.crash(start);
    if (loud) a.boom(start, .8);
    if (part === 'rise') a.riser(start + 4 * bar, bar * 4, .9);
    for (let b = 0; b < count; b++) {
      const t = start + b * bar, fill = b % 8 === 7;
      if (part === 'end') { if (!b) { k.kick(t); a.crash(t); brass(keys, t, .6, [57, 64, 69, 72], 1.2); bass(low, t, .8, 33); shout(air, t, 1.1); } continue; }
      const [root, chord] = (part === 'rise' ? climb : main)[b % 8];
      for (let q = 0; q < 4; q++) {
        if (part !== 'rise' || b >= 4 || q === 0) { k.kick(t + q * beat, 1, .22); kicks.push(t + q * beat); }
        k.hat(t + q * beat + beat / 2, .95, true);
        k.shaker(t + q * beat + step, .6); k.shaker(t + q * beat + 3 * step, .7);
      }
      for (const q of [1, 3]) { k.snare(t + q * beat, loud ? .85 : .6); k.clap(t + q * beat, .55); }
      if (fill) for (let s = 8; s < 16; s++) k.snare(t + s * step, .25 + (s - 8) * .08);
      // The gallop: never on the beat, always just behind it, up and down an octave.
      for (let q = 0; q < 4; q++) for (const [s, o] of [[2, 0], [3, 12]]) bass(low, t + q * beat + s * step, step * .85, root + (q === 3 && s === 3 ? 7 : o), { v: s === 2 ? 1 : .8, bite: .75, drive: 1.8 });
      if (part !== 'rise') for (const s of [0, 3, 6, 10, 12]) stack(keys, t + s * step, step * 1.5, chord, { v: loud ? .75 : .5, cutoff: loud ? 2600 : 1500, open: 1.5 });
      else pad(keys, t, bar, chord, .8, 900 + 220 * b);
      if (part === 'chorus') pad(keys, t, bar, chord.map(n => n + 12), .5, 2200);
      if (b % 2 === 0) {
        const two = (b % 8) / 2;
        if (part === 'intro' || part === 'riff') for (const [s, n, note] of hook[two]) {
          brass(lead, t + s * step, n * step * .85, [note - 12, note], .95);
          stack(lead, t + s * step, n * step * .85, [note + 12], { v: .4, cutoff: 4200, open: .8, voices: 4 });
        }
        if (part === 'verse' && b >= 8) for (const [s, n, note] of song[two]) reed(lead, t + s * step, n * step * .9, note - 12, .9);
        if (part === 'chorus') for (const [s, n, note] of song[two]) {
          stack(lead, t + s * step, n * step * .92, [note, note + 12], { v: .95, cutoff: 4200, open: .7, voices: 6, detune: .014 });
          reed(lead, t + s * step, n * step * .92, note, .5);
        }
        if (part === 'rise') for (let s = 0; s < 32; s += 2) pluck(lead, t + s * step, .5, chord[(s / 2) % 3] + 12 + (s % 8 > 3 ? 12 : 0), { v: .7, damp: .6, pan: s % 4 ? .4 : -.4 });
      }
      if (loud && fill) { shout(air, t + 8 * step); shout(air, t + 12 * step, 1.1); }
    }
    at += count;
  }
  duck(low, kicks, .4, .1); duck(keys, kicks, .45, .2); duck(lead, kicks, .15, .12);
  echo(lead, beat * .75, .26, .2);
  return mix([[drums, .95], [low, .6], [keys, .95], [lead, 1.1], [air, .8], [room(lead, .5, .8), .5], [room(keys, .4, .75), .35], [room(air, .8, .88), .45]], -14);
}

/** Dark electro at 126: a bass line that will not sit still, one siren of a hook. G minor. */
function pierEight() {
  const beat = 60 / 126, bar = beat * 4, step = beat / 4;
  const plan = [['intro', 8], ['groove', 16], ['break', 8], ['drop', 16], ['groove', 8], ['drop', 8], ['end', 2]];
  const bars = plan.reduce((n, [, b]) => n + b, 0), length = bars * bar + 2.5;
  const drums = new Bus(length), low = new Bus(length), keys = new Bus(length), lead = new Bus(length), air = new Bus(length);
  const k = kit(drums), a = kit(air), kicks = [];
  const lines = [[[0, 2, 0], [3, 1, 0], [4, 1, 12], [6, 2, 0], [9, 1, 10], [10, 2, 12], [13, 1, 0], [14, 2, 3]], [[0, 2, 0], [3, 1, 0], [4, 1, 12], [6, 2, 0], [8, 1, 7], [10, 2, 6], [12, 2, 5], [14, 2, 3]]];
  const roots = [31, 31, 27, 29], harmony = [[55, 58, 62], [55, 58, 62], [51, 58, 63], [53, 57, 60]];
  const siren = [[[0, 4, 74], [4, 2, 70], [6, 4, 74], [10, 2, 77], [12, 4, 75]], [[0, 4, 74], [4, 2, 70], [6, 4, 67], [10, 2, 70], [12, 4, 69]], [[0, 4, 75], [4, 2, 74], [6, 4, 70], [10, 2, 67], [12, 4, 70]], [[0, 4, 72], [4, 2, 69], [6, 4, 72], [10, 2, 77], [12, 4, 74]]];
  let at = 0;
  for (const [part, count] of plan) {
    const start = at * bar, drop = part === 'drop', beatOn = drop || part === 'groove';
    if (beatOn) { a.crash(start, .9); a.boom(start, drop ? 1.3 : .7); }
    if (part === 'break' || part === 'intro') a.riser(start + (count - 3) * bar, bar * 3, 1);
    for (let b = 0; b < count; b++) {
      const t = start + b * bar, i = b % 4, fill = b % 8 === 7;
      if (part === 'end') { if (!b) { k.kick(t, 1.1); a.crash(t); a.boom(t); growl(low, t, 1.1, 31); brass(keys, t, .5, [55, 62, 67], 1.1); } continue; }
      if (beatOn || part === 'intro') for (let q = 0; q < 4; q++) { if (fill && q === 3 && beatOn) continue; k.kick(t + q * beat, 1, .3); kicks.push(t + q * beat); }
      if (beatOn) {
        for (const q of [1, 3]) { k.clap(t + q * beat, .95); if (drop) k.snare(t + q * beat, .5); }
        for (let q = 0; q < 4; q++) k.hat(t + q * beat + beat / 2, 1, true);
        for (let s = 0; s < 16; s++) k.shaker(t + s * step, s % 4 === 2 ? .8 : .45);
        for (const [s, n] of [[3, 70], [7, 65], [11, 70], [14, 62]]) k.timbal(t + s * step, drop ? .7 : .5, n);
        if (fill) for (const [s, n] of [[10, 60], [12, 57], [13, 57], [14, 53], [15, 50]]) k.timbal(t + s * step, 1.15, n);
      } else if (part === 'intro') { k.hat(t + beat * 1.5, .7, true); k.hat(t + beat * 3.5, .7, true); if (b >= 4) for (const q of [1, 3]) k.clap(t + q * beat, .6); }
      if (part === 'break') {
        if (b >= 4) { const every = b < 6 ? 4 : b < 7 ? 2 : 1; for (let s = 0; s < 16; s += every) k.snare(t + s * step, .2 + .5 * ((b - 4) * 16 + s) / 64); }
        pad(keys, t, bar, harmony[i], .95, 700 + 130 * b);
      }
      const root = roots[i];
      if (beatOn) for (const [s, n, o] of lines[b % 2]) growl(low, t + s * step, n * step * .9, root + (i > 1 ? { 3: 4, 6: 5, 10: 9 }[o] ?? o : o), { v: 1, rate: drop ? 1 / (n * step) : 2, low: 200, high: drop ? 1700 : 800 });
      else if (part === 'intro' && b >= 4) growl(low, t, bar * .9, root, { v: .6, rate: 1 / bar, low: 120, high: 500 });
      if (beatOn) for (const s of drop ? [2, 5, 8, 11, 14] : [2, 10]) stack(keys, t + s * step, step * 1.1, harmony[i].map(n => n + 12), { v: drop ? .75 : .55, cutoff: 1700, open: 2.4 });
      if (drop || (part === 'break' && b < 6)) for (const [s, n, note] of siren[i]) {
        stack(lead, t + s * step, n * step * .9, [note], { v: drop ? 1 : .6, cutoff: drop ? 4800 : 1400 + 300 * b, open: .5, voices: 6, detune: .02 });
        if (drop) brass(lead, t + s * step, n * step * .8, [note - 12], .55);
      }
      if (drop && i === 3) { shout(air, t + 8 * step, .9); shout(air, t + 11 * step, .9); shout(air, t + 14 * step, 1); }
      if (part === 'groove' && i === 3) shout(air, t + 12 * step, .8, [480, 900]);
    }
    at += count;
  }
  duck(low, kicks, .68, .2); duck(keys, kicks, .55, .25); duck(lead, kicks, .32, .2);
  echo(lead, beat * .75, .32, .24);
  return mix([[drums, 1], [low, .62], [keys, 1.05], [lead, 1], [air, .8], [room(lead, .55, .85), .5], [room(keys, .45, .8), .4], [room(air, .8, .9), .5]]);
}

/** Drum and bass at 174, for the bridge at full speed: broken beat, rolling low end, bells over wide strings. E minor. */
function nightFerry() {
  const beat = 60 / 174, bar = beat * 4, step = beat / 4;
  const plan = [['intro', 8], ['roll', 16], ['lift', 16], ['break', 16], ['lift', 24], ['end', 2]];
  const bars = plan.reduce((n, [, b]) => n + b, 0), length = bars * bar + 3;
  const drums = new Bus(length), low = new Bus(length), keys = new Bus(length), lead = new Bus(length), air = new Bus(length);
  const k = kit(drums), a = kit(air), kicks = [];
  // Two bars to a chord: Em9, Cmaj7, G, D.
  const harmony = [[52, 59, 62, 66], [48, 55, 59, 64], [55, 59, 62, 66], [50, 57, 62, 66]], roots = [28, 24, 31, 26];
  const bells = [
    [[0, 83], [3, 78], [6, 76], [10, 79], [12, 78], [16, 74], [19, 76], [22, 71], [28, 74]],
    [[0, 76], [3, 79], [6, 83], [10, 84], [12, 83], [16, 79], [19, 76], [22, 79], [28, 78]],
    [[0, 79], [3, 83], [6, 86], [10, 83], [12, 79], [16, 78], [19, 79], [22, 74], [28, 78]],
    [[0, 78], [3, 81], [6, 86], [10, 85], [12, 81], [16, 78], [19, 74], [22, 76], [28, 78]],
  ];
  let at = 0;
  for (const [part, count] of plan) {
    const start = at * bar, drive = part === 'roll' || part === 'lift';
    if (drive) { a.crash(start); a.boom(start, 1.1); }
    if (part === 'intro' || part === 'break') a.riser(start + (count - 4) * bar, bar * 4, 1);
    for (let b = 0; b < count; b++) {
      const t = start + b * bar, two = b >> 1 & 3, fill = b % 8 === 7;
      if (part === 'end') { if (!b) { k.kick(t); a.crash(t); a.boom(t); pad(keys, t, 1.6, harmony[0], 1, 1400); pluck(lead, t, 2.4, 76, { damp: .8 }); growl(low, t, 1.2, 28); } continue; }
      if (drive) {
        for (const s of b % 2 ? [0, 7, 10] : [0, 10]) { k.kick(t + s * step, 1, .2); kicks.push(t + s * step); }
        for (const s of [4, 12]) { k.snare(t + s * step, 1.05); k.clap(t + s * step, .35); }
        // Quiet strokes between the big ones make it roll.
        for (const [s, v] of [[7, .22], [9, .26], [14, .2], [15, .3]]) k.snare(t + s * step, v);
        for (let s = 0; s < 16; s += 2) k.hat(t + s * step, s % 4 === 2 ? .95 : .5, s === 6 && b % 2 === 1);
        for (let s = 1; s < 16; s += 2) k.shaker(t + s * step, .5);
        if (fill) for (let s = 8; s < 16; s++) k.snare(t + s * step, .3 + (s - 8) * .09);
      } else if (b >= (part === 'break' ? 8 : 4)) {
        for (let s = 0; s < 16; s += 2) k.hat(t + s * step, .35 + .03 * b);
        if (b % 2) k.snare(t + 12 * step, .5);
        if (b === count - 1) for (let s = 0; s < 16; s++) k.snare(t + s * step, .2 + s * .05);
      }
      const root = roots[two];
      if (drive) for (const [s, n, o] of b % 2 ? [[0, 3, 0], [3, 3, 0], [6, 4, 7], [10, 2, 12], [12, 4, 10]] : [[0, 6, 0], [6, 4, 0], [10, 6, 12]]) growl(low, t + s * step, n * step * .95, root + (o === 10 && (two === 1 || two === 2) ? 9 : o), { v: 1, rate: part === 'lift' ? 1 / (2 * step) / 2 : 1 / bar, low: 170, high: part === 'lift' ? 1200 : 700 });
      if (b % 2 === 0) {
        pad(keys, t, bar * 2, harmony[two].map(n => n + 12), drive ? .8 : 1, part === 'break' ? 700 + 90 * b : drive ? 1900 : 900);
        if (part !== 'roll' || b >= 8) for (const [s, n] of bells[two]) { pluck(lead, t + s * step, 1.4, n, { v: .9, damp: .72, pan: s % 4 ? .3 : -.25 }); if (part === 'lift') stack(lead, t + s * step, step * 2.4, [n], { v: .5, cutoff: 3800, open: .9, voices: 4 }); }
      }
      if (part === 'lift') for (const s of [0, 6, 12]) brass(keys, t + s * step, step * 2.4, harmony[two].slice(1).map(n => n + 12), .5);
      if (part === 'lift' && fill) shout(air, t, 1);
      if (part === 'roll') for (let s = 0; s < 16; s += 2) pluck(keys, t + s * step, .4, harmony[two][s / 2 % 4] + 12, { v: .45, damp: .5, pan: s % 4 ? .5 : -.5 });
    }
    at += count;
  }
  duck(low, kicks, .5, .11); duck(keys, kicks, .35, .16);
  echo(lead, beat * .75, .36, .3);
  return mix([[drums, 1.05], [low, .6], [keys, .95], [lead, 1.15], [air, .8], [room(lead, .65, .9), .6], [room(keys, .5, .88), .45], [room(drums, .2, .45), .3], [room(air, .8, .9), .5]], -14);
}

// ---------------------------------------------------------------- files

function wav(bus) {
  const n = bus.l.length, b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, bus.l[i])) * 32767), 44 + i * 4); b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, bus.r[i])) * 32767), 46 + i * 4); }
  return b;
}

/** Loudness and balance over time, so a change can be checked without ears. */
function report(name, bus, ms) {
  const n = bus.l.length, cell = SR * 10, rows = [];
  let peak = 0, bad = 0;
  for (let c = 0; c * cell < n; c++) {
    const lo = filter(), hi = filter();
    let all = 0, l = 0, h = 0, m = 0;
    for (let i = c * cell; i < Math.min(n, (c + 1) * cell); i++, m++) {
      const x = (bus.l[i] + bus.r[i]) / 2;
      if (!Number.isFinite(x)) bad++;
      peak = Math.max(peak, Math.abs(bus.l[i]), Math.abs(bus.r[i]));
      all += x * x; l += lo(x, 150, .7) ** 2; h += hi(x, 3000, .7, 'high') ** 2;
    }
    rows.push(`${(10 * Math.log10(all / m)).toFixed(0)}dB/${Math.round(l / all * 100)}/${Math.round(h / all * 100)}`);
  }
  console.log(`${name}: ${(n / SR).toFixed(0)} s, peak ${peak.toFixed(2)}, bad ${bad}, ${ms} ms\n  per 10 s, level/low%/high%: ${rows.join('  ')}`);
}

const out = process.argv[2] ?? new URL('../../public/music/', import.meta.url).pathname;
const only = process.argv[3];
mkdirSync(out, { recursive: true });
const temp = mkdtempSync(join(tmpdir(), 'apex-music-'));
const TUNES = [
  ['Harbor Heat', harborHeat], ['Rain on the Wangan', rainOnTheWangan], ['Sodium Lights', sodiumLights],
  ['Redline Romance', redlineRomance], ['Pier Eight', pierEight], ['Night Ferry', nightFerry],
];
for (const [name, tune] of TUNES) {
  const file = name.toLowerCase().replaceAll(' ', '-');
  if (only && only !== file) continue;
  const from = Date.now(), bus = tune();
  report(name, bus, Date.now() - from);
  const raw = join(temp, `${file}.wav`);
  writeFileSync(raw, wav(bus));
  if (process.platform === 'darwin') execFileSync('/usr/bin/afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '144000', raw, join(out, `${file}.m4a`)]);
  else copyFileSync(raw, join(out, `${file}.wav`));
}
rmSync(temp, { recursive: true });
