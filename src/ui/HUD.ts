import { KNOWN_FOR, type Kind } from '../core/roster';
import type { MotorAudio } from '../core/MotorAudio';
import { SongBar } from './SongBar';
import { live } from '../config/tuning';
import { clamp01 } from '../util/math';
import { READY, type RaceEvent, type RaceMode } from '../core/Race';
import type { CarSpec } from '../car/specs';
import type { Wreck } from '../car/CarPhysics';
import { bondWith, rankOf, type Report, type Standing, type Words } from '../core/standing';
import { Chart, GO, pathOf, type ChartFacts } from './Chart';
import './hud.css';

export interface RaceView {
  course?: 'Drag' | 'Mountain';
  /** What ended the player's race before the finish. */
  out?: Wreck;
  /** The railway ahead: metres to it, whether the barriers are shutting or shut, and the seconds until the train is there and until it has gone. */
  crossing?: { distance: number; closing: boolean; due: number; opens: number };
  /** A stretch without a rail, ahead or beside the player. Side 1 is left. */
  drop?: { side: number; distance: number };
  /** Seconds in the air so far. */
  air: number;
  splits: readonly number[];
  trapSpeed: number;
  duel: boolean;
  alongside: number;
  mode: RaceMode;
  /** The event the switch leads to. */
  next: RaceMode;
  /** Near misses in the traffic. */
  close: { readonly count: number; readonly chain: number; readonly best: number; readonly text: string; readonly until: number };
  /** The ordinary cars, when they are about. `way` is -1 for those coming the other way. */
  traffic?: readonly { x: number; z: number; way: number; loose: boolean }[];
  countdown: number;
  elapsed: number;
  lap: number;
  laps: number;
  /** The first lap begins partway round, so it is shorter than the others and no record. */
  shortFirst?: boolean;
  checkpoint: string;
  finished: boolean;
  manual: boolean;
  route: { x: number; z: number; /** Height, where the track has any. */ y?: number }[];
  /** The road from the player to the next checkpoint, in driving order. */
  ahead: { x: number; z: number; y?: number }[];
  /** What waits at the end of it. Nothing in free drive. */
  gate?: string;
  wrongWay: boolean;
  /** A second way round part of the lap. */
  branch?: { x: number; y?: number; z: number }[];
  /** The bend coming up, for maps with a co-driver. Side 1 is left. */
  bend?: { distance: number; side: number; radius: number; length: number };
  /** Metres to the finish. */
  remaining: number;
  racers: {
    name: string;
    x: number;
    z: number;
    yaw: number;
    player: boolean;
    gap: number;
    times: number[];
    finish: number | null;
    out?: Wreck;
    kind?: Kind;
  }[];
}

/** How it ended, for the player and in the table. */
const ENDS: Record<Wreck, [string, string]> = { fall: ['Off the mountain', 'Fell'], train: ['Hit by the train', 'Train'] };
/** Races from one place to another. The rest go round. */
export const oneWay = (mode: RaceMode) => mode === 'sprint' || mode === 'drag';

export interface HudState {
  speedKmh: number;
  rpm: number;
  gear: number;
  nitro: number;
  nitroActive: boolean;
  /** Chain under way: points, multiplier, which way it goes (1 left, -1 right) and how far round the nose is, in radians. */
  drift: { score: number; combo: number; side: number; angle: number; ends: number; end: 'banked' | 'lost'; won: number };
  timeSeconds: number;
  race?: RaceView;
  /** How good the rivals are, in a word. */
  rivals: string;
  /** Which map this is, and what it is like out there. */
  place: { title: string; local: string; sky: string; surface?: string; other: string;
    /** Named part of the track the player is in. */ sector?: string; /** Under a wide sky, often by day. */ open?: boolean; /** Free drive takes the place of the sprint. */ roams?: boolean;
    /** The weather here never changes. */ oneSky?: boolean };
  /** More for the big map to show. */
  chart?: ChartFacts;
  /** What the race announced since the last update. */
  events: readonly RaceEvent[];
  /** How the player stands with the rivals, what one of them says on the grid, and what the race changed. */
  standing: Standing;
  words?: Words;
  report?: Report;
  /** The light under somebody's car, which colours their name. */
  glowOf(name: string): number | undefined;
}

export interface HudDebug {
  fps: number;
  drawCalls: number;
  triangles: number;
  physicsHz: number;
  camera: string;
  carSource: string;
}

function formatTime(seconds: number) {
  const ms = Math.max(0, Math.floor(seconds * 1000));
  const minutes = String(Math.floor(ms / 60000)).padStart(2, '0');
  const rest = String(Math.floor(ms / 1000) % 60).padStart(2, '0');
  return `${minutes}:${rest}.${String(ms % 1000).padStart(3, '0')}`;
}

function formatGap(seconds: number) {
  return `${seconds < 0 ? '−' : '+'}${Math.abs(seconds).toFixed(2)}s`;
}

interface Dial { max: number; shift: number }

const EVENTS: Record<RaceMode, string> = { circuit: 'Circuit', sprint: 'Sprint', roam: 'Free drive', traffic: 'Traffic', drag: 'Quarter mile' };
/** Events that are counted in laps. */
const lapped = (mode: RaceMode) => mode === 'circuit' || mode === 'traffic';

const dialStart = 151;
const dialSweep = 238;
/** `share` is how far round the dial, 0 to 1. */
const dialAngle = (share: number) => dialStart + dialSweep * clamp01(share);

function dialPoint(share: number, radius: number) {
  const angle = dialAngle(share) * Math.PI / 180;
  return { x: 140 + radius * Math.cos(angle), y: 140 + radius * Math.sin(angle) };
}

function arc(start: number, end: number, radius: number) {
  const a = dialPoint(start, radius);
  const b = dialPoint(end, radius);
  const large = dialAngle(end) - dialAngle(start) > 180 ? 1 : 0;
  return `M${a.x},${a.y} A${radius},${radius} 0 ${large} 1 ${b.x},${b.y}`;
}

/** The dial of one engine: numbered past its limiter, red from where it wants the next gear. */
function tachometer({ max, shift }: Dial) {
  const marks = [];
  for (let rpm = 0; rpm <= max; rpm += 200) {
    const major = rpm % 1000 === 0;
    const color = rpm >= shift ? '#ff3348' : '#e5f0ff';
    const a = dialPoint(rpm / max, 124);
    const b = dialPoint(rpm / max, major ? 111 : 118);
    marks.push(`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"
      stroke="${color}" stroke-width="${major ? 2.8 : 1}" opacity="${major ? 1 : .7}"/>`);
    if (major) {
      const pos = dialPoint(rpm / max, 99);
      marks.push(`<text x="${pos.x}" y="${pos.y + 6}" fill="${color}">${rpm / 1000}</text>`);
    }
  }
  return `<svg viewBox="0 0 280 226" aria-label="Engine RPM">
    <defs>
      <radialGradient id="hud-face">
        <stop stop-color="#060a15" stop-opacity=".92"/>
        <stop offset=".7" stop-color="#050812" stop-opacity=".74"/>
        <stop offset="1" stop-color="#050811" stop-opacity=".94"/>
      </radialGradient>
    </defs>
    <path d="${arc(0, 1, 138)} L231,221 H49 Z" fill="url(#hud-face)" stroke="#c2d7ee99" stroke-width="1.5"/>
    <path d="${arc(0, 1, 130)}" stroke="#7d91a6" fill="none" stroke-width="5"/>
    <path id="hud-rev" d="${arc(0, 1, 130)}" stroke="#f5fbff" fill="none" pathLength="100" stroke-width="5"/>
    <path d="${arc(shift / max, 1, 130)}" stroke="#ff173b" fill="none" stroke-width="7"/>
    <g text-anchor="middle" font-size="17" font-weight="700" font-style="italic">${marks.join('')}</g>
    <text x="140" y="84" font-size="11" text-anchor="middle" font-weight="700" fill="#d5e0ed">RPM × 1000</text>
    <path id="hud-needle" d="M127,136 L263,139 L263,141 L127,144 Z" fill="#ff292a"/>
    <circle cx="140" cy="140" r="10" fill="#0d121f" stroke="#647487" stroke-width="2"/>
  </svg>`;
}

function drawRoute(ctx: CanvasRenderingContext2D, race: RaceView, speed: number) {
  const player = race.racers.find(r => r.player);
  if (!player || !race.route.length) return;
  const sin = Math.sin(player.yaw);
  const cos = Math.cos(player.yaw);
  // World +X is screen left when the car faces +Z. Rotate the chart, keeping the arrow upright.
  ctx.clearRect(0, 0, 420, 420);
  ctx.save();
  ctx.scale(2, 2);
  ctx.translate(105, 124);
  ctx.save();
  // Show the grid up close at launch and more of the next bend as speed builds.
  const scale = 1.85 - 1.35 * clamp01(speed / 135);
  ctx.transform(-cos * scale, -sin * scale, sin * scale, -cos * scale, 0, 0);
  ctx.translate(-player.x, -player.z);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const line = (path: Path2D, color: string, width: number) => { ctx.strokeStyle = color; ctx.lineWidth = width / scale; ctx.stroke(path); };
  if (race.branch && !oneWay(race.mode)) {
    const short = pathOf(race.branch, false);
    line(short, '#060914', 9);
    line(short, '#31b8ff', 4);
  }
  const path = pathOf(race.route, !oneWay(race.mode));
  line(path, '#060914', 11);
  line(path, '#e3ebf3', 5.5);
  // The way to go, and where it leads.
  const { ahead } = race, end = ahead[ahead.length - 1], spot = (p: { x: number; z: number }) => ({ x: (-cos * (p.x - player.x) + sin * (p.z - player.z)) * scale, y: (-sin * (p.x - player.x) - cos * (p.z - player.z)) * scale });
  if (end) {
    const go = new Path2D();
    for (const p of ahead) go.lineTo(p.x, p.z);
    line(go, GO, 5.5);
    if (Math.hypot(ahead[0].x - player.x, ahead[0].z - player.z) > 16) {
      // Off the road: the short way back to it.
      const back = new Path2D(), to = ahead[Math.min(4, ahead.length - 1)];
      back.moveTo(player.x, player.z); back.lineTo(to.x, to.z);
      ctx.setLineDash([7 / scale, 8 / scale]); line(back, GO, 3.5); ctx.setLineDash([]);
    }
  }

  const finish = !oneWay(race.mode) ? race.route[0] : race.route[race.route.length - 1];
  ctx.beginPath();
  ctx.arc(finish.x, finish.z, 6.6 / scale, 0, Math.PI * 2);
  ctx.strokeStyle = '#ffcd2e';
  ctx.lineWidth = 3 / scale;
  ctx.stroke();
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Whatever is beyond the rim is shown on it, in its direction.
  const onRim = (p: { x: number; y: number }) => {
    const y = p.y + 19, far = Math.hypot(p.x, y), k = far > 92 ? 92 / far : 1;
    return { x: p.x * k, y: y * k - 19, out: k < 1 };
  };
  if (end && race.gate) {
    const g = onRim(spot(end));
    ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(Math.PI / 4);
    ctx.fillStyle = GO; ctx.strokeStyle = '#04150d'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.rect(-5.5, -5.5, 11, 11); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  // Everybody else on the road: amber comes towards you, grey goes your way.
  for (const c of race.traffic ?? []) {
    const at = spot(c);
    if (Math.hypot(at.x, at.y + 19) > 92) continue;
    ctx.beginPath();
    ctx.arc(at.x, at.y, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = c.loose ? '#ff5a3c' : c.way < 0 ? '#ffb02e' : '#9fb2c8';
    ctx.strokeStyle = '#0a0d16';
    ctx.lineWidth = 1.2;
    ctx.fill();
    ctx.stroke();
  }
  if (race.mode !== 'roam') {
    const mine = race.racers.indexOf(player);
    ctx.font = '700 11px Rajdhani, Arial, sans-serif';
    for (let i = race.racers.length - 1; i >= 0; i--) {
      if (i === mine) continue;
      const at = onRim(spot(race.racers[i]));
      // Far away only the cars just in front and just behind matter.
      if (at.out && Math.abs(i - mine) > 1) continue;
      ctx.beginPath();
      ctx.arc(at.x, at.y, 6.6, 0, Math.PI * 2);
      ctx.fillStyle = at.out ? '#7a211c' : '#d92c22';
      ctx.strokeStyle = at.out ? '#ff8d84' : '#18090c';
      ctx.lineWidth = 1.5;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText(String(i + 1), at.x, at.y + .8);
    }
  }
  ctx.fillStyle = '#22d8ff';
  ctx.strokeStyle = '#001626';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0,-14);
  ctx.lineTo(10,10);
  ctx.lineTo(0,6);
  ctx.lineTo(-10,10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.font = 'italic bold 13px Arial';
  ctx.fillStyle = '#fff';
  ctx.fillText('N', 91 * sin, -19 - 91 * cos);
  ctx.restore();
}

const controls = `
  <span><kbd>WASD</kbd> Drive</span><span><kbd>Space</kbd> Drift</span>
  <span><kbd>Shift</kbd> Nitro</span><span><kbd>C</kbd> Camera</span>
  <span><kbd>R</kbd> Reset</span><span><kbd>F</kbd> Sound</span>
  <span><kbd>N</kbd> Next song</span><span><kbd>J</kbd> Music</span>
  <span><kbd>&minus;</kbd><kbd>=</kbd> Car volume</span>`;

/** An arc above the car, straight ahead at the top, with the best drift angles marked on both sides. */
function slipGauge(): string {
  const { sweetFrom, sweetTo, maxAngle } = live.drift, r = 150;
  const arc = (from: number, to: number) => `M${(r * Math.sin(from)).toFixed(1)} ${(-r * Math.cos(from)).toFixed(1)}A${r} ${r} 0 0 1 ${(r * Math.sin(to)).toFixed(1)} ${(-r * Math.cos(to)).toFixed(1)}`;
  const both = (kind: string, from: number, to: number) => `<path class="${kind} r" d="${arc(from, to)}"/><path class="${kind} l" d="${arc(-to, -from)}"/>`;
  return `<svg viewBox="-150 -164 300 100"><path class="shade" d="${arc(-maxAngle - .03, maxAngle + .03)}"/><path class="rim" d="${arc(-maxAngle, maxAngle)}"/>${both('best', sweetFrom, sweetTo)}${both('end', (sweetTo + maxAngle) / 2, maxAngle)}<path id="hud-slip-needle" d="M0-128L9-106H-9Z"/></svg>`;
}

/** How things stand with one rival, in a few words. */
function score(standing: Standing, name: string): string {
  const { won, lost } = bondWith(standing, name);
  return !won && !lost ? 'first meeting' : won === lost ? `level at ${won} – ${lost}` : won > lost ? `you lead ${won} – ${lost}` : `${name} leads ${lost} – ${won}`;
}
/** The glow under somebody's car, as a colour for their name. */
const tint = (glow = 0xbfd4ff) => '#' + glow.toString(16).padStart(6, '0');

/** Play an animation from the start, even if it is still running. */
function replay(el: HTMLElement, name: string) { el.classList.remove(name); void el.offsetWidth; el.classList.add(name); }

/** Seconds from the finish, or the end of the race, to the results. */
export const RESULTS_AFTER = 2.8;

export class HUD {
  private readonly root = document.createElement('div');
  private readonly debug = new URLSearchParams(location.search).get('debug') === '1';
  private readonly rows: HTMLLIElement[] = [];
  private readonly map: CanvasRenderingContext2D;
  private readonly elements = new Map<string, Element>();
  private resultsKey = '';
  private reported?: Report;
  private top = 0;
  private ends = 0;
  /** Drift points banked since the start. */
  drifted = 0;
  private banked = '';
  private bankedUntil = 0;
  private split = '';
  private splitUntil = 0;
  private finishedAt = 0;

  private readonly dial: Dial;
  /** The weather button was pressed. */
  onQuality?: () => void;
  onWeather?: () => void;
  /** The whole track, over the race. */
  readonly chart = new Chart();

  constructor({ limiter, shiftUp }: Pick<CarSpec, 'limiter' | 'shiftUp'>, parent: HTMLElement = document.body) {
    this.dial = { max: Math.ceil((limiter + 100) / 1000) * 1000, shift: shiftUp };
    this.root.id = 'hud';
    this.root.innerHTML = `
      <div class="race-only rankings">
        <div class="place"><b id="hud-position"></b> / <span id="hud-field"></span></div>
        <ol id="hud-order"></ol>
      </div>
      <div class="timing">
        <div class="event"><span id="hud-mode"></span> <b id="hud-lap"></b></div>
        <div class="clock">Time <b id="hud-timer"></b></div>
        <div id="hud-outside"></div>
        <div id="hud-debug"></div>
      </div>
      <button class="race-only" id="hud-find" type="button" tabindex="-1" aria-label="Open the map of the whole track">
        <canvas id="hud-map" width="420" height="420"></canvas><span><kbd>Tab</kbd> Map</span>
      </button>
      <button class="race-only" id="hud-weather" type="button" tabindex="-1" aria-label="Change the weather"><kbd>T</kbd> <span id="hud-sky"></span></button>
      <div id="hud-instruments">
        <div class="tach">
          ${tachometer(this.dial)}
          <div class="speed"><b id="hud-speed"></b> km/h</div>
        </div>
        <div class="gear"><b id="hud-gear"></b></div>
        <div id="hud-shift"></div>
        <div id="hud-nitro">
          NOS <div class="tank"><div id="hud-charge"></div></div>
        </div>
      </div>
      <div id="hud-call" hidden><i id="hud-call-way"></i><span id="hud-call-text"></span><b id="hud-call-far"></b></div>
      <div id="hud-warn" hidden><b id="hud-warn-what"></b><span id="hud-warn-hint"></span></div>
      <div id="hud-message" role="status"></div>
      <div id="hud-split"></div>
      <div id="hud-note" role="status"></div>
      <div id="hud-card">
        <small id="hud-card-kind"></small>
        <h1><span id="hud-title"></span> <i id="hud-local"></i></h1>
        <p id="hud-card-line"></p>
        <span><kbd>W</kbd> Skip</span>
      </div>
      <div id="hud-talk" role="status"><b id="hud-speaker"></b><span id="hud-words"></span></div>
      <div id="hud-drift"></div>
      <div id="hud-near" aria-hidden="true"></div>
      <div id="hud-slip" aria-hidden="true">${slipGauge()}<span id="hud-cue"></span></div>
      <div id="hud-side"></div>
      <div id="hud-start"><span><kbd>W</kbd> Start race</span><span class="multi-event"><kbd>B</kbd> <span id="hud-switch"></span></span><span><kbd>G</kbd> <span id="hud-other"></span></span><span><kbd>V</kbd> Garage</span><span><kbd>H</kbd> Tracks</span><span class="duel-key"><kbd>X</kbd> <span id="hud-duel"></span></span><span><kbd>Esc</kbd> Controls</span></div>
      <div id="hud-track-help">${controls}</div>
      <div id="hud-results" class="veil" hidden>
        <div class="sheet">
          <h2 id="hud-result-place"></h2>
          <p id="hud-answer"><b id="hud-answerer"></b><span id="hud-answer-words"></span></p>
          <table><thead id="hud-head"></thead><tbody id="hud-results-body"></tbody></table>
          <div class="facts" id="hud-facts"></div>
          <div id="hud-standing">
            <b id="hud-earned"></b><span id="hud-rank"></span><small id="hud-to-go"></small>
            <div class="ladder"><div id="hud-ladder"></div></div>
            <small id="hud-parts"></small>
          </div>
          <div class="keys"><span id="hud-again"><kbd>R</kbd> <span id="hud-again-text"></span></span><span class="duel-key" id="hud-settle"><kbd>X</kbd> <span id="hud-settle-text"></span></span><span class="multi-event"><kbd>B</kbd> Switch event</span></div>
        </div>
      </div>
      <div id="hud-paused" class="veil" hidden>
        <div class="sheet">
          <h2>Paused</h2>
          <div class="keys">${controls}
            <span><kbd>M</kbd> Transmission</span><span><kbd>Q / E</kbd> Shift down / up</span>
            <span class="race-only multi-event"><kbd>B</kbd> Switch event &amp; restart</span><button class="race-only" id="hud-plan" type="button" tabindex="-1"><kbd>Tab</kbd> Full map</button><span class="race-only"><kbd>G</kbd> Next track</span><span class="race-only"><kbd>V</kbd> Garage</span><span class="race-only"><kbd>H</kbd> Track menu</span><span class="race-only multi-event"><kbd>T</kbd> Weather</span><button id="hud-quality" type="button" tabindex="-1"><kbd>P</kbd> Graphics · <span id="hud-preset"></span></button><span><kbd>&#96;</kbd> Tuning</span>
            <p class="how">To drift: steer, tap <kbd>Space</kbd> and stay on the gas. Steer in for more angle, steer out for less, and keep the arrow in the green.</p>
            <p class="credits">Car models adapted from work by ARjun.JS, Willy Decarpentrie, wallon, Benit Kibabu, LePoint_BAT, Lexyc16, BedoyaCamilo, Nick Broad, shindedhirendra780, Emmanual Robinson Jr., mk2design; trees by LOLIPOP and LoneFennec, all CC BY 4.0. People from Microsoft Rocketbox, MIT, &copy; 2020 Microsoft</p>
            <p class="credits">Voices by Trenton Butt, overdosemp3, PowerPinch, Mathcat and JustRenVO (Bark Bites); Ian Lampert, Alex Brodie, Sean Lenhart, Karen Cenon and Meghan Christian (Super Dialogue Audio Pack by Dillon Becker), all CC BY 4.0; VoiceBosch (Banter Man), CC BY-SA 4.0; Marti Topmade; Dan Bosley. Cut, joined and levelled.</p>
        </div>
          <div><kbd>Esc</kbd> Resume</div>
        </div>
      </div>`;
    this.root.appendChild(this.chart.root);
    parent.appendChild(this.root);
    for (const node of this.root.querySelectorAll('[id]')) this.elements.set(node.id.slice(4), node);
    this.map = this.get<HTMLCanvasElement>('map').getContext('2d')!;
    this.get('debug').hidden = !this.debug;
    for (const key of ['find', 'plan']) {
      const button = this.get(key);
      // A click must not take the keyboard away from the car.
      button.addEventListener('pointerdown', e => e.preventDefault());
      button.addEventListener('click', () => this.chart.toggle(true));
    }
    const quality = this.get('quality');
    quality.addEventListener('pointerdown', e => e.preventDefault());
    quality.addEventListener('click', () => this.onQuality?.());
    const weather = this.get('weather');
    weather.addEventListener('pointerdown', e => e.preventDefault());
    weather.addEventListener('click', () => this.onWeather?.());
  }

  private get<T extends Element = HTMLElement>(key: string): T {
    return this.elements.get(key) as T;
  }

  private write(key: string, value: string) {
    const el = this.get(key);
    if (el.textContent !== value) el.textContent = value;
  }

  update(s: HudState): void {
    const race = s.race;
    const speed = Math.round(Math.abs(s.speedKmh));
    this.write('speed', String(speed));
    this.write('gear', s.gear === 0 ? 'R' : s.gear === 1 && speed < 2 && !race?.manual ? 'N' : String(s.gear));
    this.write('shift', race?.manual ? 'MT' : 'AT');
    this.get<SVGPathElement>('rev').setAttribute('stroke-dasharray', `${clamp01(s.rpm / this.dial.max) * 100} 100`);
    this.get<SVGPathElement>('needle').setAttribute('transform', `rotate(${dialAngle(s.rpm / this.dial.max)} 140 140)`);
    this.get('charge').style.transform = `scaleX(${clamp01(s.nitro / live.nitro.capacity)})`;
    this.get('nitro').classList.toggle('hot', s.nitroActive);

    this.root.classList.toggle('shift-now', s.rpm > this.dial.shift - 250 && speed > 3);
    this.root.classList.toggle('intro', !!race && race.countdown > 3 && race.countdown < READY);
    this.top = Math.max(this.top, speed);
    this.showDrift(s);
    this.write('timer', formatTime(race?.elapsed ?? s.timeSeconds));
    this.root.classList.toggle('racing', !!race);
    // Let the car cross the line and the camera swing round before the table comes up.
    if (!race?.finished) this.finishedAt = s.timeSeconds;
    const results = !!race?.finished && s.timeSeconds - this.finishedAt > RESULTS_AFTER;
    this.root.classList.toggle('finished', results);
    this.get('results').hidden = !results;
    this.get('start').hidden = !race || race.countdown < READY;
    const stage = race?.mode === 'circuit' && race.laps === 1 && !race.traffic;
    this.root.classList.toggle('one-event', race?.course === 'Mountain');
    this.root.classList.toggle('drag', race?.course === 'Drag');
    this.root.classList.toggle('one-sky', !!s.place.oneSky);
    this.root.classList.toggle('wrecked', !!race?.out);
    this.write('mode', race?.course === 'Drag' ? 'Drag' : race?.course ? 'To go' : (race?.duel ? 'Duel' : !race ? 'Session' : race.mode === 'roam' ? 'Free drive' : race.mode === 'sprint' ? 'Sprint' : stage ? 'To go' : 'Lap'));
    this.write('lap', race?.course ? race.remaining < 1000 ? Math.round(race.remaining) + ' m' : (race.remaining / 1000).toFixed(2) + ' km' : !race || !lapped(race.mode) ? '' : stage ? `${(race.remaining / 1000).toFixed(1)} km` : `${race.lap} / ${race.laps}`);
    this.write('outside', s.place.sector ?? (s.place.surface ? `${s.place.sky}  ·  ${s.place.surface}` : ''));
    this.root.classList.toggle('open', !!s.place.open);
    this.write('sky', s.place.sky);
    this.root.classList.toggle('charting', this.chart.open && !!race && !results);
    this.root.classList.toggle('roaming', race?.mode === 'roam');
    if (!race) {
      this.write('message', '');
      return;
    }

    if (race.countdown >= READY) {
      this.top = this.drifted = 0;
      this.bankedUntil = 0;
      this.root.querySelector('.place')!.classList.remove('up', 'down');
    }
    this.write('title', s.place.title);
    this.write('local', s.place.local);
    this.write('other', s.place.other);
    const foe = race.duel ? race.racers.find(r => !r.player)!.name : '', { wants } = s.standing;
    const duel = race.duel ? 'Full grid' : wants && race.mode !== 'roam' ? `Duel ${wants.name}` : 'Duel';
    this.write('duel', duel);
    this.write('settle-text', duel);
    this.speak(s, race);
    this.write('card-kind', foe ? `Duel · vs ${foe} · ${score(s.standing, foe)}` : stage ? 'Stage' : race.mode === 'traffic' ? 'Traffic race' : race.mode === 'circuit' ? 'Circuit' : 'Sprint');
    this.write('card-line', `${race.course === 'Drag' ? '¼ mile' : race.course ? 'Up and over, 3.8 km' : stage ? `${(race.remaining / 1000).toFixed(1)} km` : lapped(race.mode) ? `${race.laps} laps${race.traffic ? ' through traffic' : ''}` : 'One way'}  ·  ${race.racers.length} drivers  ·  ${s.rivals}  ·  ${s.place.sky}`);
    this.callOut(race);
    this.warn(race);
    this.announce(s, race);
    this.write('switch', EVENTS[race.next]);
    const position = race.racers.findIndex(driver => driver.player) + 1;
    if (results) {
      this.showResults(race, position, s);
      return;
    }
    this.write('position', String(position));
    this.write('field', String(race.racers.length));
    const count = race.countdown;
    const signal = count > 3 ? '' : count > 0 ? String(Math.ceil(count)) : count > -.8 ? 'Go!' : '';
    this.get('message').classList.toggle('signal', !!signal || !!race.out);
    this.write('message', race.out ? ENDS[race.out][0] : signal || (race.air > .45 ? `In the air  ${race.air.toFixed(1)} s` : race.checkpoint));
    const miss = race.close.until > race.elapsed && !race.finished ? race.close.text : '';
    if (miss && this.get('near').textContent !== miss) replay(this.get('near'), 'pop');
    this.write('near', miss);
    this.get('side').classList.toggle('right', race.alongside < 0);
    this.write('side', race.alongside > 0 ? '◀  Alongside' : race.alongside < 0 ? 'Alongside  ▶' : '');
    this.updateStandings(race);
    if (this.chart.open) this.chart.draw(race, s.place.title, s.place.local, s.chart);
    else drawRoute(this.map, race, speed);
  }

  /** The song, over the map. */
  playing(audio: MotorAudio): void { new SongBar(audio, this.root, true); }

  /** A line above the map: a setting that changed. */
  setQuality(name: string): void {
    this.get('preset').textContent = name[0].toUpperCase() + name.slice(1);
  }

  note(text: string) {
    const line = this.get('note');
    line.textContent = text;
    line.classList.remove('show');
    void (line as HTMLElement).offsetWidth;
    line.classList.add('show');
  }

  /** The co-driver: which way the next bend goes, how tight it is and how far off. */
  private callOut(race: RaceView) {
    const bend = race.bend, chip = this.get('call');
    chip.hidden = !bend || race.countdown > 0 || race.finished;
    if (!bend) return;
    const left = bend.side > 0, turn = bend.length / bend.radius;
    const grade = turn > 2.1 && bend.radius < 95 ? 3 : bend.radius < 78 ? 2 : bend.radius < 108 ? 1 : 0;
    const word = [`Easy ${left ? 'left' : 'right'}`, left ? 'Left' : 'Right', `Sharp ${left ? 'left' : 'right'}`, `Hairpin ${left ? 'left' : 'right'}`][grade];
    this.write('call-way', (left ? '‹' : '›').repeat(Math.max(1, grade)));
    this.write('call-text', word);
    this.write('call-far', bend.distance < 15 ? 'Now' : `${Math.round(bend.distance / 10) * 10} m`);
    chip.classList.toggle('right', !left);
    chip.classList.toggle('tight', grade > 1);
  }

  /** What lies ahead that could end the race: the train, or an edge without a rail. */
  private warn({ crossing, drop, countdown }: RaceView) {
    const sign = this.get('warn'), on = countdown <= 0 && (!!crossing || !!drop);
    sign.hidden = !on;
    if (!on) return;
    let what = '', hint = '', state = '';
    if (crossing) {
      const { closing, due, opens, distance } = crossing;
      state = closing ? due > 0 ? 'soon' : 'now' : 'clear';
      what = !closing ? 'Crossing open' : due > 0 ? `Train in ${Math.ceil(due)} s` : `Train  ·  clear in ${Math.max(1, Math.ceil(opens))} s`;
      hint = distance > 65 ? `${Math.round(distance / 10) * 10} m  ·  Ramp right ▶` : '';
    } else if (drop) {
      state = drop.distance ? 'soon' : 'now';
      what = drop.side > 0 ? '◀  No rail' : 'No rail  ▶';
      hint = drop.distance > 10 ? `${Math.round(drop.distance / 10) * 10} m` : '';
    }
    this.write('warn-what', what);
    this.write('warn-hint', hint);
    sign.className = state;
  }

  /** Splits, and an arrow when the running order changes. */
  private announce(s: HudState, race: RaceView) {
    for (const event of s.events) {
      if (event === 'overtake' || event === 'overtaken') {
        const place = this.root.querySelector<HTMLElement>('.place')!;
        place.classList.remove('up', 'down');
        void place.offsetWidth;
        place.classList.add(event === 'overtake' ? 'up' : 'down');
      } else if (race.course !== 'Drag' && (event === 'checkpoint' || event === 'lap')) {
        const mine = race.racers.find(r => r.player)!.times, lap = mine[mine.length - 1];
        const best = event === 'lap' && mine.length > 1 && lap <= Math.min(...mine);
        this.split = event === 'lap' ? `${formatTime(lap)}${best ? '  Best' : ''}` : formatTime(race.elapsed);
        this.splitUntil = race.elapsed + (event === 'lap' ? 2.6 : 1.35);
        this.get('split').classList.toggle('best', best);
      }
    }
    this.write('split', race.elapsed > 0 && race.elapsed < this.splitUntil ? this.split : '');
    if (race.countdown > 0) this.splitUntil = 0;
  }

  private updateStandings(race: RaceView) {
    if (this.rows.length !== race.racers.length) {
      this.rows.length = 0;
      for (let i = 0; i < race.racers.length; i++) {
        const row = document.createElement('li');
        row.innerHTML = `<b>${i+1}</b><span></span><small></small>`;
        this.rows.push(row);
      }
      this.get('order').replaceChildren(...this.rows);
    }
    race.racers.forEach((driver, i) => {
      const row = this.rows[i];
      row.classList.toggle('player', driver.player);
      const name = row.children[1];
      if (name.textContent !== driver.name) name.textContent = driver.name;
      // Until the lights, what they are known for says more than the gap.
      const label = driver.player ? '' : race.countdown > 3 && driver.kind ? KNOWN_FOR[driver.kind] : driver.out ? 'OUT' : driver.finish !== null ? 'FIN' : race.out ? '' : formatGap(driver.gap);
      if (row.children[2].textContent !== label) row.children[2].textContent = label;
    });
  }

  private showResults(race: RaceView, position: number, { rivals, standing, report, glowOf }: HudState) {
    const key = JSON.stringify([race.mode, race.racers.map(r => [r.name, r.finish, r.times, r.out])]);
    if (key === this.resultsKey) {
      // Rivals still on the road keep moving. Update the gap column between arrivals.
      const rows = this.get<HTMLTableSectionElement>('results-body').rows;
      race.racers.forEach((driver, i) => {
        if (driver.finish !== null || driver.out) return;
        const value = race.out ? 'Racing' : formatGap(driver.gap);
        const cell = rows[i].cells[rows[i].cells.length - 2];
        if (cell.textContent !== value) cell.textContent = value;
      });
      return;
    }
    this.resultsKey = key;
    this.write('result-place', race.out ? ENDS[race.out][0] : position === 1 ? 'Victory' : `Finished  ${position} / ${race.racers.length}`);
    if (report && report !== this.reported) { this.reported = report; this.showStanding(report, race, glowOf); }
    const header = ['Pos', 'Driver'];
    const laps = lapped(race.mode) && race.laps > 1;
    if (laps) {
      for (let lap = 1; lap <= race.laps; lap++) header.push(`Lap ${lap}`);
    }
    header.push('Time', 'Record');
    const head = document.createElement('tr');
    for (const label of header) {
      const th = document.createElement('th');
      th.textContent = label;
      head.append(th);
    }
    this.get('head').replaceChildren(head);
    const whole = (times: number[]) => race.shortFirst ? times.slice(1) : times;
    const best = Math.min(...race.racers.flatMap(r => whole(r.times)), Infinity);
    const mine = whole(race.racers.find(r => r.player)!.times);
    this.write('facts', race.course === 'Drag'
      ? `60 ft  ${race.splits[0]?.toFixed(3)} s   ·   330 ft  ${race.splits[1]?.toFixed(3)} s   ·   ⅛ mile  ${race.splits[2]?.toFixed(3)} s\n1,000 ft  ${race.splits[3]?.toFixed(3)} s   ·   Finish  ${Math.round(race.trapSpeed)} km/h`
      : [`${rivals} rivals`, `Top speed ${this.top} km/h`, laps && mine.length ? `Best lap ${formatTime(Math.min(...mine))}` : '', `Drift ${Math.round(this.drifted)}`, race.traffic ? `Near misses ${race.close.count}${race.close.best > 1 ? `, best chain ×${race.close.best}` : ''}` : ''].filter(Boolean).join('   ·   '));
    const rows = race.racers.map((driver, i) => {
      const row = document.createElement('tr');
      row.classList.toggle('player', driver.player);
      const cells = [String(i + 1), driver.name];
      if (laps) {
        for (let lap = 0; lap < race.laps; lap++) {
          cells.push(driver.times[lap] == null ? '—' : formatTime(driver.times[lap]));
        }
      }
      cells.push(driver.out ? ENDS[driver.out][1] : driver.finish != null ? formatTime(driver.finish) : race.out ? 'Racing' : formatGap(driver.gap));
      const { won, lost } = bondWith(standing, driver.name);
      cells.push(driver.player ? '' : `${won} – ${lost}`);
      cells.forEach((cell, c) => {
        const at = row.insertCell();
        at.textContent = cell;
        if (laps && driver.times[c - 2] === best) at.classList.add('best');
      });
      return row;
    });
    this.get('results-body').replaceChildren(...rows);
  }

  /** Somebody on the grid has a word, once the picture has settled. */
  private speak({ words, glowOf }: HudState, race: RaceView) {
    const on = !!words && race.countdown < (race.duel ? 6.1 : 7.4) && race.countdown > 3;
    this.get('talk').classList.toggle('on', on);
    if (!on) return;
    // Whoever introduces themselves needs no label.
    this.write('speaker', words!.line.includes(words!.name) ? '' : words!.name);
    this.write('words', words!.line);
    this.get('talk').style.setProperty('--who', tint(glowOf(words!.name)));
  }

  /** What they say afterwards, and what the race did for the player's name. */
  private showStanding(report: Report, race: RaceView, glowOf: HudState['glowOf']) {
    const { words, rematch } = report, rank = rankOf(report.after), was = rankOf(report.before);
    this.get('answer').hidden = !words;
    this.write('answerer', words?.name ?? '');
    this.write('answer-words', words?.line ?? '');
    if (words) this.get('answer').style.setProperty('--who', tint(glowOf(words.name)));
    this.write('earned', `+${report.gained} rep`);
    this.write('rank', report.promoted ? `New rank: ${rank.title}` : rank.title);
    this.get('standing').classList.toggle('promoted', !!report.promoted);
    this.write('to-go', rank.next ? `${report.after.toLocaleString('en')} / ${rank.next.from.toLocaleString('en')} to ${rank.next.title}` : `${report.after.toLocaleString('en')} rep`);
    this.write('parts', report.parts.map(p => `${p.label} ${p.points < 0 ? '−' : '+'}${Math.abs(p.points)}`).join('   ·   '));
    const bar = this.get('ladder');
    bar.style.setProperty('--from', String(was.at === rank.at ? was.share : 0));
    bar.style.setProperty('--to', String(rank.share));
    replay(bar, 'fill');
    this.write('again-text', race.duel ? 'Rematch' : 'Restart');
    this.get('again').classList.toggle('wanted', !!rematch && race.duel);
    this.get('settle').classList.toggle('wanted', !!rematch && !race.duel);
  }

  /** Score above, and an arc that leans the way the nose does. Its bright stretch is where the points are. */
  private showDrift({ drift: d, timeSeconds }: HudState) {
    if (d.ends !== this.ends) {
      this.ends = d.ends;
      if (d.ends && (d.end === 'lost' || d.won > 120)) {
        this.banked = d.end === 'lost' ? 'Drift lost' : `Drift  +${Math.round(d.won)}`;
        this.bankedUntil = timeSeconds + 1.5;
        if (d.end === 'banked') this.drifted += d.won;
      }
    }
    const scoring = d.combo > 0, line = this.get('drift');
    this.write('drift', scoring ? `Drift  ${Math.round(d.score)}  ×${d.combo.toFixed(1)}` : timeSeconds < this.bankedUntil ? this.banked : '');
    line.classList.toggle('banked', !scoring && d.end === 'banked');
    line.classList.toggle('lost', !scoring && d.end === 'lost');

    const gauge = this.get('slip'), { sweetFrom, sweetTo, maxAngle } = live.drift;
    gauge.classList.toggle('on', d.side !== 0);
    if (!d.side) return;
    const good = d.angle >= sweetFrom && d.angle <= sweetTo, wild = d.angle > (sweetTo + maxAngle) / 2;
    gauge.classList.toggle('left', d.side > 0);
    gauge.classList.toggle('good', good);
    gauge.classList.toggle('wild', wild);
    this.get<SVGElement>('slip-needle').setAttribute('transform', `rotate(${(-d.side * Math.min(d.angle, maxAngle) * 180 / Math.PI).toFixed(1)})`);
    // Say which way to steer when the angle is running away or closing up.
    const left = d.side > 0 === d.angle < sweetFrom;
    this.write('cue', good ? '' : d.angle > sweetTo || scoring ? left ? '◀ Steer left' : 'Steer right ▶' : '');
  }

  setDebug(d: HudDebug): void {
    if (!this.debug) return;
    this.write('debug', `${d.fps.toFixed(0)} fps · ${d.physicsHz} Hz\n${d.drawCalls} draws · ${(d.triangles / 1000).toFixed(1)}k tris\n${d.camera} · ${d.carSource}`);
  }

  setPaused(paused: boolean): void {
    this.get('paused').hidden = !paused;
  }
}
