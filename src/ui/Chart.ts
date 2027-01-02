import { oneWay, type RaceView } from './HUD';

/** What else the big map can show of a place, besides its road. */
export interface ChartFacts {
  /** Names of its parts, and where to write them. */
  places?: { name: string; x: number; z: number; shortcut?: boolean; /** Somewhere a race can end early. */ risky?: boolean }[];
  /** Grade for city routes whose race distances are measured in plan view. */
  elevation?: (x: number, z: number) => number;
  /** Outline of the land, where there is water round it. */
  land?: [number, number][];
}

type Spot = { x: number; z: number; y?: number };
const ROAD = '#e3ebf3', CASING = '#060914', SHORT = '#31b8ff';
/** The way to go, on both maps. */
export const GO = '#3df08c';
/** Roads this high up pass over the others. */
const UP = 3;

const paths = new WeakMap<object, Path2D>();
/** The line through a list of places, worked out once. */
export function pathOf(spots: readonly Spot[], closed: boolean): Path2D {
  let path = paths.get(spots);
  if (!path) {
    path = new Path2D();
    for (const p of spots) path.lineTo(p.x, p.z);
    if (closed) path.closePath();
    paths.set(spots, path);
  }
  return path;
}

/** How long a road is. */
export const metresOf = (spots: readonly Spot[]): number => spots.reduce((sum, p, i) => i ? sum + Math.hypot(p.x - spots[i - 1].x, p.z - spots[i - 1].z) : 0, 0);

/** The whole track from above, over the race. North is up, as on the small map at the start of most laps. */
export class Chart {
  readonly root = document.createElement('div');
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  /** Everything that stays put, drawn once for each size and event. */
  private readonly still = document.createElement('canvas');
  private drawn: unknown[] = [];
  private scale = 1;
  private midX = 0;
  private midZ = 0;
  private up = false;
  /** Which side of its dot each name was last written on, so that names stay put while the cars move. */
  private readonly sides = new Map<string, number>();
  get open() { return this.up; }

  constructor() {
    this.root.id = 'hud-chart';
    this.root.hidden = true;
    this.root.innerHTML = `<header><h3></h3><p class="facts"></p><p class="go"></p></header><button class="close" type="button" tabindex="-1" aria-label="Close the map"><kbd>Tab</kbd> <span>Close</span> ✕</button>
      <canvas aria-label="Map of the whole track"></canvas>
      <footer><span class="you">You</span><span class="rival">Rivals</span><span class="along">Traffic</span><span class="oncoming">Oncoming</span><span class="ahead">Go this way</span><span class="gate">Checkpoint</span><span class="start">Start</span><span class="short">Shortcut</span><span class="held">Paused</span></footer>`;
    const close = this.root.querySelector('button')!;
    close.addEventListener('pointerdown', e => e.preventDefault());
    close.addEventListener('click', () => this.toggle(false));
    this.canvas = this.root.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
  }

  toggle(show = !this.up): void {
    this.up = show;
    this.root.hidden = !show;
  }

  private x = (p: Spot) => this.canvas.width / 2 - (p.x - this.midX) * this.scale;
  private y = (p: Spot) => this.canvas.height / 2 - (p.z - this.midZ) * this.scale;

  draw(race: RaceView, title: string, local: string, facts: ChartFacts = {}): void {
    if (!this.up) return;
    const box = this.canvas.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(box.width * dpr), h = Math.round(box.height * dpr);
    if (!w || !h) return;
    const key = [race.route, race.mode, w, h, facts];
    if (key.some((k, i) => k !== this.drawn[i])) { this.drawn = key; this.lay(race, title, local, facts, w, h); }
    const c = this.ctx, unit = Math.min(w, h) / 620;
    c.clearRect(0, 0, w, h);
    c.drawImage(this.still, 0, 0);
    const mine = race.racers.findIndex(r => r.player), me = race.racers[mine];
    if (!me) return;
    this.showWay(race, me, unit);
    for (const t of race.traffic ?? []) {
      c.beginPath(); c.arc(this.x(t), this.y(t), 5 * unit, 0, Math.PI * 2);
      c.fillStyle = t.loose ? '#ff5a3c' : t.way < 0 ? '#ffb02e' : '#9fb2c8'; c.strokeStyle = '#0a0d16'; c.lineWidth = 1.5 * unit;
      c.fill(); c.stroke();
    }
    if (race.mode !== 'roam') this.showCars(race, mine, unit);
    c.save();
    c.translate(this.x(me), this.y(me));
    c.rotate(-me.yaw);
    c.scale(unit, unit);
    c.beginPath();
    c.moveTo(0, -17); c.lineTo(12, 13); c.lineTo(0, 7); c.lineTo(-12, 13);
    c.closePath();
    c.fillStyle = '#22d8ff'; c.strokeStyle = '#001626'; c.lineWidth = 3;
    c.stroke(); c.fill();
    c.restore();
  }

  /** The road to the next checkpoint in green, and the way back to it for anyone who has left it. */
  private showWay({ ahead, gate, wrongWay, mode }: RaceView, me: Spot, unit: number): void {
    const c = this.ctx, end = ahead[ahead.length - 1], go = this.root.querySelector('.go')!;
    const lost = !!end && Math.hypot(ahead[0].x - me.x, ahead[0].z - me.z) > 16;
    const far = end ? metresOf(ahead) + (lost ? Math.hypot(ahead[0].x - me.x, ahead[0].z - me.z) : 0) : 0;
    const text = wrongWay ? 'Wrong way: turn round' : lost ? 'Follow the dashes back to the road' : gate ? `${gate} in ${far < 1000 ? `${Math.round(far / 10) * 10} m` : `${(far / 1000).toFixed(1)} km`}` : mode === 'roam' ? 'Free drive' : '';
    if (go.textContent !== text) go.textContent = text;
    go.classList.toggle('wrong', wrongWay);
    if (!end) return;
    c.lineCap = c.lineJoin = 'round';
    c.beginPath();
    for (const p of ahead) c.lineTo(this.x(p), this.y(p));
    c.strokeStyle = '#04150d'; c.lineWidth = 11 * unit; c.stroke();
    c.strokeStyle = GO; c.lineWidth = 7.5 * unit; c.stroke();
    if (lost) {
      const to = ahead[Math.min(4, ahead.length - 1)];
      c.beginPath(); c.moveTo(this.x(me), this.y(me)); c.lineTo(this.x(to), this.y(to));
      c.setLineDash([7 * unit, 9 * unit]); c.lineWidth = 4 * unit; c.stroke(); c.setLineDash([]);
    }
    if (!gate) return;
    c.save();
    c.translate(this.x(end), this.y(end)); c.rotate(Math.PI / 4); c.scale(unit, unit);
    c.beginPath(); c.rect(-8, -8, 16, 16);
    c.fillStyle = GO; c.strokeStyle = '#04150d'; c.lineWidth = 3; c.stroke(); c.fill();
    c.restore();
  }

  /** Every rival with their place in the race, and the names there is room for. */
  private showCars({ racers }: RaceView, mine: number, unit: number): void {
    const c = this.ctx, r = 9 * unit, half = 10 * unit;
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.font = `700 ${14 * unit}px Rajdhani, Arial, sans-serif`;
    for (let i = racers.length - 1; i >= 0; i--) {
      if (i === mine) continue;
      const x = this.x(racers[i]), y = this.y(racers[i]);
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
      c.fillStyle = '#d92c22'; c.strokeStyle = '#18090c'; c.lineWidth = 2 * unit;
      c.fill(); c.stroke();
      c.fillStyle = '#fff'; c.fillText(String(i + 1), x, y + unit);
    }
    // The player comes first, then the cars round them and the leader, then whoever still fits.
    const order = racers.map((_, i) => i).sort((a, b) => (a && Math.abs(a - mine)) - (b && Math.abs(b - mine)) || a - b);
    order.splice(order.indexOf(mine), 1); order.unshift(mine);
    const taken = racers.map(p => [this.x(p) - r, this.y(p) - r, this.x(p) + r, this.y(p) + r]);
    c.font = `italic 700 ${15 * unit}px Rajdhani, Arial, sans-serif`;
    for (const i of order) {
      const { name } = racers[i], x = this.x(racers[i]), y = this.y(racers[i]), wide = c.measureText(name).width, before = this.sides.get(name) ?? 0, off = (i === mine ? 19 : 14) * unit;
      for (let k = 0; k < 4; k++) {
        const side = (before + k) % 4, left = side === 0 ? x + off : side === 1 ? x - off - wide : x - wide / 2, top = side === 2 ? y - off - half * 1.6 : side === 3 ? y + off - half * .3 : y - half;
        if (left < 4 || left + wide > this.canvas.width - 4 || top < 2 || top + half * 2 > this.canvas.height - 2) continue;
        if (i !== mine && taken.some(([a, b, d, e], n) => n !== i && left < d && left + wide > a && top < e && top + half * 2 > b)) continue;
        this.sides.set(name, side);
        taken.push([left - 3 * unit, top, left + wide + 3 * unit, top + half * 2]);
        c.lineWidth = 4.5 * unit; c.strokeStyle = '#050912e6'; c.strokeText(name, left + wide / 2, top + half);
        c.fillStyle = i === mine ? '#22d8ff' : '#fff'; c.fillText(name, left + wide / 2, top + half);
        break;
      }
    }
  }

  private lay(race: RaceView, title: string, local: string, { places = [], land, elevation }: ChartFacts, w: number, h: number): void {
    const { route, branch } = race, closed = !oneWay(race.mode), unit = Math.min(w, h) / 620;
    this.canvas.width = this.still.width = w;
    this.canvas.height = this.still.height = h;
    const xs = route.map(p => p.x), zs = route.map(p => p.z), west = Math.max(...xs), east = Math.min(...xs), north = Math.max(...zs), south = Math.min(...zs), pad = 44 * unit;
    this.scale = Math.min((w - pad * 2) / (west - east), (h - pad * 2) / (north - south));
    this.midX = (west + east) / 2; this.midZ = (north + south) / 2;
    const c = this.still.getContext('2d')!, line = (spots: readonly Spot[], width: number, color: string, close = false) => {
      c.beginPath();
      for (const p of spots) c.lineTo(this.x(p), this.y(p));
      if (close) c.closePath();
      c.lineWidth = width * unit; c.strokeStyle = color; c.stroke();
    };
    c.lineJoin = c.lineCap = 'round';
    if (land) {
      // The sea is what the land leaves over.
      c.beginPath();
      c.rect(0, 0, w, h);
      land.forEach(([x, z], i) => c[i ? 'lineTo' : 'moveTo'](this.x({ x, z }), this.y({ x, z })));
      c.closePath();
      c.fillStyle = '#1b5f9e3d'; c.fill('evenodd');
      c.save(); c.clip('evenodd');
      c.beginPath();
      for (let y = 12 * unit; y < h; y += 15 * unit) for (let x = (y / (15 * unit) % 2 | 0) * 16 * unit; x < w; x += 32 * unit) { c.moveTo(x, y); c.quadraticCurveTo(x + 4 * unit, y - 4 * unit, x + 8 * unit, y); }
      c.lineWidth = 1 * unit; c.strokeStyle = '#6fb4f02e'; c.stroke();
      c.restore();
    }
    if (branch) { line(branch, 11, CASING); line(branch, 4.5, SHORT); }
    line(route, 15, CASING, closed);
    line(route, 7.5, elevation ? '#ff499d' : ROAD, closed);
    if (elevation) {
      // Break the edge of the line at the underground sections.
      for (let i = 0, run: Spot[] = []; i <= route.length; i++) {
        const p = route[i];
        if (p && elevation(p.x,p.z) < -3) { run.push(p); continue; }
        if (run.length) {
          line(run, 11, '#9f55f6');
          c.setLineDash([7*unit, 6*unit]); line(run, 4, '#ffdcfe'); c.setLineDash([]);
          run = [];
        }
      }
    }
    // What runs over the top is drawn again, with a shadow on the road below.
    for (let i = 0, run: Spot[] = []; i <= route.length; i++) {
      const p = route[i];
      if (p && (elevation ? elevation(p.x,p.z) : p.y ?? 0) > UP) { run.push(p); continue; }
      if (run.length > 4) { c.lineCap = 'butt'; line(run, 18, '#03060e'); line(run, 11, '#7fd4ff'); line(run, 6.5, ROAD); c.lineCap = 'round'; }
      run = [];
    }
    // Which way round: a small arrowhead every so often.
    const gap = Math.round(route.length / 14);
    for (let i = gap >> 1; i < route.length - 2; i += gap) {
      const a = route[i], b = route[i + 2], turn = Math.atan2(this.y(b) - this.y(a), this.x(b) - this.x(a));
      c.save(); c.translate(this.x(a), this.y(a)); c.rotate(turn); c.scale(unit, unit);
      c.beginPath(); c.moveTo(-3, -3.4); c.lineTo(3.2, 0); c.lineTo(-3, 3.4); c.lineWidth = 2.2; c.strokeStyle = '#1b2638'; c.stroke(); c.restore();
    }
    const ring = closed ? route[0] : route[route.length - 1];
    c.beginPath(); c.arc(this.x(ring), this.y(ring), 11 * unit, 0, Math.PI * 2); c.lineWidth = 4.5 * unit; c.strokeStyle = '#ffcd2e'; c.stroke();
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.font = `italic 700 ${19 * unit}px Rajdhani, Arial, sans-serif`;
    // Each name goes to the nearest clear spot beside its stretch of road.
    const taken = [...route, ...branch ?? []].map(p => [this.x(p), this.y(p)]), tall = 15 * unit;
    for (const p of places) {
      const half = c.measureText(p.name).width / 2 + 8 * unit;
      let x = 0, y = 0, best = Infinity;
      for (let far = 26; far <= 150; far += 12) for (let k = 0; k < 16; k++) {
        const a = k * Math.PI / 8, px = this.x(p) + Math.cos(a) * (far * unit + half * .9), py = this.y(p) + Math.sin(a) * far * unit;
        if (px < half || px > w - half || py < tall || py > h - tall * 3) continue;
        const cost = taken.reduce((n, [u, v]) => n + (Math.abs(u - px) < half + 9 * unit && Math.abs(v - py) < tall + 7 * unit ? 1 : 0), 0) * 40 + far;
        if (cost < best) { best = cost; x = px; y = py; }
      }
      for (let u = -half; u <= half; u += 8 * unit) taken.push([x + u, y]);
      c.lineWidth = 5 * unit; c.strokeStyle = '#050912e0'; c.strokeText(p.name, x, y);
      c.fillStyle = p.shortcut ? SHORT : p.risky ? '#ff6a55' : '#fff'; c.fillText(p.name, x, y);
    }
    c.font = `italic 700 ${17 * unit}px Rajdhani, Arial, sans-serif`; c.fillStyle = '#dbe6f5';
    c.fillText('N', w - 20 * unit, 32 * unit);
    c.beginPath(); c.moveTo(w - 20 * unit, 6 * unit); c.lineTo(w - 14 * unit, 20 * unit); c.lineTo(w - 26 * unit, 20 * unit); c.closePath(); c.fill();
    // A bar to judge distance by.
    const steps = [50, 100, 200, 500, 1000], long = steps.find(m => m * this.scale > 60 * unit) ?? 1000, bar = long * this.scale, y = h - 10 * unit;
    c.fillRect(8 * unit, y, bar, 2.5 * unit); c.textAlign = 'left'; c.fillText(`${long} m`, 8 * unit, y - 13 * unit);

    let metres = 0;
    for (let i = closed ? 0 : 1; i < route.length; i++) { const a = route[(i - 1 + route.length) % route.length], b = route[i]; metres += Math.hypot(a.x - b.x, a.z - b.z); }
    const heights = route.map(p => p.y ?? 0), climb = Math.max(...heights) - Math.min(...heights);
    this.root.querySelector('h3')!.innerHTML = '';
    this.root.querySelector('h3')!.append(`${title} `, Object.assign(document.createElement('i'), { textContent: local }));
    this.root.querySelector('.facts')!.textContent = [`${(metres / 1000).toFixed(1)} km`, climb > 2 ? `${Math.round(climb)} m of climb` : '', `${Math.round((west - east + 40) / 10) * 10} × ${Math.round((north - south + 40) / 10) * 10} m`].filter(Boolean).join('  ·  ');
    this.root.querySelector<HTMLElement>('.short')!.hidden = !branch;
    for (const key of ['.along', '.oncoming']) this.root.querySelector<HTMLElement>(key)!.hidden = !race.traffic;
    for (const key of ['.rival', '.gate']) this.root.querySelector<HTMLElement>(key)!.hidden = race.mode === 'roam';
  }
}
