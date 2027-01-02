import type * as THREE from 'three';
import { CarPhysics, type CollisionWorld, type DriverInput, type Wreck } from '../car/CarPhysics';
import { SPECS } from '../car/specs';
import { live } from '../config/tuning';
import { angleDelta, clamp, clamp01, damp, lerp, moveTowards } from '../util/math';
import type { RaceView } from '../ui/HUD';
import type { Racer, Style } from './roster';
import { Traffic, nerve, thread, type Body, type Civilian, type Hazard } from './Traffic';
import type { Railway } from './Railway';

/** What a downpour leaves of a tyre's hold on the city and the docks. Their roads are never dry, so it takes less than it does on the island. */
export const RAIN_GRIP = .93;

/** Metres between the points a lap is measured by. */
const SPACING = 2.47;
const GATES = 12;
/** Laps when the road is open to everybody else as well. */
const STREET_LAPS = 2;
/** Metres of air between two flanks that still count as a near miss, and the seconds to find the next one before the chain breaks. */
const CLOSE = 1.25, CHAIN = 4.5;
/** Sideways and forward offsets from the start line. With a full grid the player starts fourth. */
const GRID = [[0, 0], [4.7, 4.6], [-4.7, 4.6], [0, 13], [4.6, -6], [-4.6, -6], [0, -12], [4.7, -15]];
/** The same for the two cars of a duel, side by side. */
const DUEL = [[-2.2, 0], [2.2, 0]];
/** And for a quarter mile, in the two lanes of the drag strip. */
const DRAG = [[2.2, 0], [6.6, 0]];
/** Metres behind the line the rival in a duel is first seen, and the seconds it takes to roll up. */
const ROLL_FROM = 9, ROLL_IN = 2;
/** The clock sits here until someone asks to start; the last three seconds are the lights. */
export const READY = 8;

/** The gap to somebody whose race is over, in seconds. */
export const OUT = 999;

/** What a race needs to know about the map it is run on. */
export interface Venue {
  /** Open roads include braking room beyond this timed distance. */
  finishDistance?: number;
  /** Metres of a drag race from the start line, for a track with a strip. It is the second event there. */
  drag?: number;
  /** Metres before the start line where a lap ends, where the two are not the same. */
  finishLead?: number;
  /** A railway over the road, and a ramp beside it for those who will not wait. */
  crossing?: Crossing;
  /** The ground as high as it is under a car, on tracks where one can leave it. */
  floor?(car: CarPhysics): number;
  /** What becomes of a car where it is now, on tracks where that can end its race. */
  fate?(car: CarPhysics): Wreck | undefined;
  /** What a wreck falls on. */
  terrain?(x: number, z: number): number;
  /** Stretches with no rail on one side. `side` is 1 when it is the left. */
  drops?: { from: number; to: number; side: number }[];
  /** Share of their usual pace the rivals drive at, for a track that is harder to learn than the others. */
  ease?: number;
  curve: THREE.Curve<THREE.Vector3>;
  spawn: { x: number; z: number; yaw: number };
  clearance(distance: number): number;
  length: number;
  laps?: number;
  /** There are ordinary cars about, for a race through them as a third event. */
  traffic?: boolean;
  /** The second event is an open road without rivals or a clock, instead of a sprint. */
  roams?: boolean;
  gripAt?(distance: number): number;
  ground?(car: CarPhysics): void;
  lost?(x: number, z: number): boolean;
  bends?: { from: number; to: number; side: number; radius: number }[];
  /** How far from the middle a car still counts as being on the road. 13 m unless said otherwise. */
  reach?: number;
  /** One road crosses over another, so every car has to remember which of them it is on. */
  levels?: boolean;
  /** Half the width taken up by something standing in the middle of the road. */
  blocked?(distance: number): number;
  /** A second way round one stretch of the lap. Its points are evenly spaced. */
  branch?: { leaves: number; rejoins: number; length: number; points: { x: number; y: number; z: number }[]; clearance: number };
}

/** Distances along the track, and places across it, left of the middle above zero. */
export interface Crossing {
  train: Railway;
  /** Where the barriers are, the middle of the rails and where the road is clear of them again. */
  gate: number; at: number; clear: number;
  /** Foot and lip of the ramp. */
  foot: number; lip: number;
  /** Middle of the ramp, and where the wall between it and the road over the rails stands. */
  ramp: number; split: number;
  /** Slower than this off the ramp does not carry over a train, m/s. */
  least: number;
}

interface Point { x: number; y: number; z: number }

/**
 * One way round the lap. The one with the shortcut is a copy of the circuit with a stretch replaced by as many
 * points, closer together, so the same place in the list means the same progress whichever way a car goes.
 */
interface Way {
  route: Point[];
  headings: number[];
  /** How far from the centre line a car's middle can go before its flank meets a wall. */
  room: number[];
  /** How far from it a car has to stay, where something stands in the middle. */
  hole?: number[];
  /** Metres from each point to the next, where that is not the same all round. */
  gaps?: number[];
  line: Float32Array;
  curvature: Float32Array;
}

class Entry {
  progress = 0;
  lateral = 0;
  passed = 0;
  times: number[] = [];
  lastLap = 0;
  finish: number | null = null;
  /** What ended their race before the finish. */
  out?: Wreck;
  /** At the railway: over it or under way to wait for it, settled once a lap. */
  plan: 'road' | 'ramp' = 'road';
  planned = -1;
  /** They would rather jump than wait, or think that they will beat the train. */
  nerve = false;
  gamble = false;
  /** The next drop they come to without a rail, and whether they will misjudge it. */
  drop = 0;
  astray = false;
  waiting = false;
  stuck = 0;
  /** Metres to the left of where they mean to be, over the last second or so. */
  wide = 0;
  /** Seconds left of backing away from something, and whether that has been tried since the car last got going. */
  back = 0;
  /** How often they have backed out since they last got going, and whether their nose is against somebody in the traffic. */
  backed = 0;
  nosed = false;
  /** The player has run into them in this race. */
  hit = false;
  /** Speed this driver will carry at each point of the lap, for every way round it. */
  readonly pace: Float32Array[] = [];
  /** Which way round this driver is going, and the lap on which that was last decided. */
  way = 0;
  decided = -1;
  /** Speed down the middle of the road, for when somebody else has the line. Only kept where the lap forks. */
  middle: Float32Array[] = [];
  /** The side of an obstacle in the road this driver is making for. */
  keep = 0;
  readonly controls: DriverInput = { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false };

  // What the driver currently has in mind.
  lane = 0;
  passSide = 0;
  passTimer = 0;
  coverTimer = 0;
  /** Misjudgement of the coming corner, as a multiplier on its speed. */
  lapse = 1;
  corner = -1;
  flick = 0;
  rev = 0;
  /** Who they are shoving, for how many seconds more, and how long before they may do it again. */
  foe?: Entry;
  shoving = 0;
  calm = 0;
  private seed: number;

  constructor(readonly car: CarPhysics, readonly id: number, readonly style: Style) {
    this.seed = 9176 + id * 7919;
    Object.assign(car, { pull: 1 + (style.late ? 0 : style.pull ?? 0), hold: 1 + (style.hold ?? 0), bottle: 1 + (style.bottle ?? 0) });
  }

  /** Repeatable per driver, so a race can be replayed in a test. */
  random(): number { return (this.seed = (this.seed * 48271) % 2147483647) / 2147483647; }
}

export type RaceMode = 'circuit' | 'sprint' | 'roam' | 'traffic' | 'drag';

export type RaceEvent = 'near' | 'honk' | 'land' | 'snap' | 'wreck' | 'go' | 'checkpoint' | 'lap' | 'finish' | 'launch' | 'overtake' | 'overtaken' | 'rush' | 'rail';

export class Race {
  /** Points round the lap, always a whole number per checkpoint. */
  readonly count: number;
  readonly garage: Entry[];
  drivers: Entry[] = [];
  duel = false;
  /** Who lines up beside the player in a duel, as a place in the garage. */
  foe = 1;
  /** The player has not run into anybody or anything so far. */
  clean = true;
  alongside = 0;
  /** Seconds since a rival shoved the player, counted down: what comes of it is not the player's doing. And until the next may try. */
  private shoved = 0;
  private heat = 0;
  private rushCooldown = 0;
  readonly route: Point[];
  readonly sprintRoute: Point[];
  private readonly dragRoute: Point[] = [];
  /** Things that happened since the game last looked. */
  /** Filled as things happen; whoever shows them empties it. */
  readonly events: RaceEvent[] = [];
  readonly stepSize: number;
  private readonly ways: Way[];
  /** Where the shortcut leaves the circuit and where it comes back, as places on the lap. */
  private readonly fork?: { from: number; to: number; parts: number };
  private message = '';
  private until = 0;
  private place = 4;
  private wrongWay = 0;
  countdown = READY;
  elapsed = 0;
  mode: RaceMode = 'circuit';
  /** Everybody who is not racing. Only on the road when `mode` says so. */
  traffic?: Traffic;
  /** The player's near misses: how many, how many in a row now and at best, and what the last one was. `side` is 1 when it was on the left. */
  readonly close = { count: 0, chain: 0, best: 0, text: '', until: 0, side: 0, left: 0 };
  /** The event the switch leads to next. */
  get next(): RaceMode {
    if (this.venue.drag) return this.mode === 'circuit' ? 'drag' : 'circuit';
    if (this.venue.roams) return this.mode === 'circuit' ? 'roam' : 'circuit';
    return this.mode === 'circuit' ? 'sprint' : this.mode === 'sprint' && this.traffic ? 'traffic' : 'circuit';
  }
  get laps() { return this.mode === 'traffic' ? STREET_LAPS : this.duel || this.mode === 'sprint' ? 1 : this.venue.laps ?? 3; }
  /** The road itself goes from one place to another instead of round. */
  get pointToPoint() { return this.venue.finishDistance !== undefined; }
  get drag() { return this.mode === 'drag'; }
  /** Once and for all from the line to the finish, ten checkpoints on. */
  private get oneWay() { return this.mode === 'sprint' || this.mode === 'drag'; }
  private trapSpeed = 0;
  private readonly splits: number[] = [];
  private gateIndex(gate: number) {
    const dash = this.drag ? this.venue.drag : this.venue.finishDistance;
    if (dash) return this.line + dash * gate / 10 / this.stepSize;
    const { finishLead: lead } = this.venue;
    if (!lead || !gate) return gate * this.count / GATES;
    // The checkpoints are spread over the lap as far as the finish line; the stretch from there to the start line comes on top.
    const lap = Math.floor(gate / GATES) * this.count, left = lead / this.stepSize, k = gate % GATES;
    return k ? lap + k * (this.count - left) / GATES : lap - left;
  }
  private wrap(index: number) {
    if (this.pointToPoint) return clamp(index, 0, this.count - 1);
    return (index % this.count + this.count) % this.count;
  }
  /** Where along the map's own centre line the lap begins. */
  private readonly origin: number;
  /** Where the start line is, in steps. Above zero only on a road that does not come round to it again, with room for the grid before it. */
  private readonly line: number = 0;
  /** The player is done, one way or the other. */
  get finished() { return this.drivers[0].finish !== null || !!this.drivers[0].out; }
  /** Metres the player has come round the track's own centre line. */
  get along() { return (this.origin + this.wrap(this.drivers[0].progress) * this.stepSize) % this.venue.length; }
  /** Is the player on the shortcut? */
  get onBranch() { return this.drivers[0].way === 1; }
  /** Player's position, 1 to 8. */
  get position() { return this.place; }

  /** `busy` is how much traffic there is, 1 being the usual amount. */
  constructor(readonly venue: Venue, player: CarPhysics, private readonly field: Racer[], busy = 1) {
    const { curve, spawn: start, clearance, length } = venue;
    this.count = Math.round(length / SPACING / GATES) * GATES;
    this.stepSize = length / this.count;
    const points = curve.getSpacedPoints(this.count).slice(0, this.count);
    const distance = (p: { x: number; z: number }) => (p.x - start.x) ** 2 + (p.z - start.z) ** 2;
    const near = points.indexOf(points.reduce((a, b) => distance(a) < distance(b) ? a : b)), first = this.pointToPoint ? 0 : near;
    this.origin = first * this.stepSize;
    this.route = points.slice(first).concat(points.slice(0, first)).map(p => ({ x: p.x, y: p.y, z: p.z }));
    if (this.pointToPoint) this.line = near + ((start.x - points[near].x) * Math.sin(start.yaw) + (start.z - points[near].z) * Math.cos(start.yaw)) / this.stepSize;
    else this.route[0] = { x: start.x, y: this.route[0].y, z: start.z };
    this.sprintRoute = this.route.slice(Math.round(this.line), Math.ceil(this.gateIndex(10)));
    this.sprintRoute.push(this.pointToPoint
      ? curve.getPointAt((this.line * this.stepSize + venue.finishDistance!) / length)
      : this.route[Math.round(this.gateIndex(10))]);
    if (venue.drag) {
      const far = venue.drag / this.stepSize, a = this.route[Math.floor(far)], b = this.route[Math.ceil(far)];
      this.dragRoute = [...this.route.slice(0, Math.ceil(far)), { x: lerp(a.x, b.x, far % 1), y: a.y, z: lerp(a.z, b.z, far % 1) }];
    }
    const along = (i: number) => (i + first) % this.count * this.stepSize;
    const hole = venue.blocked && this.route.map((_, i) => venue.blocked!(along(i)));
    this.ways = [this.plan(this.route, this.route.map((_, i) => clearance(along(i)) - 1.35), hole)];
    if (venue.branch) {
      const { leaves, rejoins, length: short, points: spots, clearance: wide } = venue.branch;
      const from = (leaves - this.origin) / this.stepSize, to = (rejoins - this.origin) / this.stepSize;
      const main = this.ways[0], route = this.route.slice(), room = main.room.slice(), gaps = this.route.map(() => this.stepSize);
      for (let i = Math.ceil(from); i < to; i++) {
        const f = (i - from) / (to - from), at = f * (spots.length - 1), a = spots[Math.floor(at)], b = spots[Math.ceil(at)], t = at % 1;
        route[i] = { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
        gaps[i] = this.stepSize * short / (rejoins - leaves);
      }
      // Drivers line up for the narrow way in before it opens, and have the whole road again soon after it ends.
      const before = 50 / this.stepSize, after = 14 / this.stepSize;
      for (let i = Math.ceil(from - before); i < to + after; i++) {
        room[i] = lerp(room[i], wide - 1.35, clamp01(Math.min((i - from + before) / before, (to + after - i) / (2 * after))));
      }
      this.ways.push(this.plan(route, room, hole, gaps));
      // Until the two are this far apart they share the same tarmac.
      const apart = main.room[Math.round(from)] + wide;
      let parts = Math.ceil(from);
      while (parts < to && Math.hypot(route[parts].x - this.route[parts].x, route[parts].z - this.route[parts].z) < apart) parts++;
      this.fork = { from, to, parts };
    }
    const { ease = 1 } = venue;
    this.garage = field.map(({ spec, style: s }, i) => i === 0 ? new Entry(player, i, s)
      : new Entry(new CarPhysics(SPECS[spec]), i, { ...s, corner: s.corner * ease, brake: s.brake * ease, power: (s.power ?? 1) * ease }));
    const middles = this.fork || venue.traffic ? this.ways.map(way => { const road = { ...way, line: new Float32Array(this.count), curvature: new Float32Array(this.count) }; this.bend(road); return road.curvature; }) : [];
    for (const entry of this.garage) this.ways.forEach((way, i) => {
      entry.pace[i] = this.planPace(entry, way, way.curvature);
      if (middles.length) entry.middle[i] = this.planPace(entry, way, middles[i]);
    });
    if (venue.traffic) this.traffic = new Traffic({ route: this.route, headings: this.ways[0].headings, step: this.stepSize }, busy);
    this.restart();
  }

  /** Work out the racing line for one way round. */
  private plan(route: Point[], room: number[], hole?: number[], gaps?: number[]): Way {
    const headings = route.map((_, i) => {
      const a = route[this.wrap(i - 1)], b = route[this.wrap(i + 1)];
      return Math.atan2(b.x - a.x, b.z - a.z);
    });
    const way: Way = { route, headings, room, hole, gaps, line: new Float32Array(this.count), curvature: new Float32Array(this.count) };
    this.relaxLine(way);
    this.bend(way);
    return way;
  }

  /** Pull a string tight around the lap inside the walls: that is the racing line. */
  private relaxLine({ route, headings, room, hole, line }: Way): void {
    const reach = 5;
    let side = 0;
    for (let pass = 0; pass < 900; pass++) {
      // Once the string has found its way, it passes an obstacle in the road on whichever side it lies.
      if (hole && pass === 450) side = Math.sign(line.reduce((sum, at, i) => sum + (hole[i] ? at : 0), 0)) || 1;
      for (let i = 0; i < this.count; i++) {
        const a = this.wrap(i - reach), b = this.wrap(i + reach);
        const mid = {
          x: (route[a].x + Math.cos(headings[a]) * line[a] + route[b].x + Math.cos(headings[b]) * line[b]) / 2,
          z: (route[a].z - Math.sin(headings[a]) * line[a] + route[b].z - Math.sin(headings[b]) * line[b]) / 2,
        };
        const want = (mid.x - route[i].x) * Math.cos(headings[i]) - (mid.z - route[i].z) * Math.sin(headings[i]);
        line[i] += (clamp(want, -room[i], room[i]) - line[i]) * .8;
        if (side && hole![i] && line[i] * side < hole![i]) line[i] = side * hole![i];
      }
    }
  }

  private at(way: Way, i: number, lateral: number) {
    const p = way.route[i], h = way.headings[i];
    return { x: p.x + Math.cos(h) * lateral, z: p.z - Math.sin(h) * lateral };
  }

  /** Curvature of the racing line at each point, 1/m. */
  private bend(way: Way): void {
    const { line, curvature } = way, reach = 6;
    for (let i = 0; i < this.count; i++) {
      const a = this.at(way, this.wrap(i - reach), line[this.wrap(i - reach)]), b = this.at(way, i, line[i]), c = this.at(way, this.wrap(i + reach), line[this.wrap(i + reach)]);
      const turn = angleDelta(Math.atan2(b.x - a.x, b.z - a.z), Math.atan2(c.x - b.x, c.z - b.z));
      curvature[i] = turn / (Math.hypot(b.x - a.x, b.z - a.z) + Math.hypot(c.x - b.x, c.z - b.z)) * 2;
    }
  }

  /** Corner speeds from this car's own grip, then braking distance carried back up the road. */
  private planPace(entry: Entry, way: Way, curvature: Float32Array): Float32Array {
    const { gaps } = way;
    const { spec } = entry.car, { corner, brake } = entry.style;
    const grip = 9.81 * live.grip.surfaceGrip * (spec.frontGrip + spec.rearGrip) / 2 * entry.car.hold * .86 * corner;
    const pace = new Float32Array(this.count);
    const surface = (i: number) => this.venue.gripAt?.((this.origin + i * this.stepSize) % this.venue.length) ?? 1;
    for (let i = 0; i < this.count; i++) pace[i] = Math.min(88, Math.sqrt(grip * surface(i) / Math.max(Math.abs(curvature[i]), 1e-4)));
    if (this.fork) {
      // Running wide where the road splits ends against the tip of the wall between, so nobody takes a chance there.
      const { from, parts } = this.fork, narrow = way === this.ways[1];
      for (let i = Math.ceil(from); i < parts + (narrow ? 12 : 3); i++) pace[i] *= narrow ? .82 : .9;
    }
    for (let i = 2 * this.count - 1; i >= 0; i--) {
      const at = this.wrap(i), next = pace[this.wrap(i + 1)];
      // A tyre that is busy turning has less left to brake with, so a bend that tightens is braked for before it starts.
      const turning = next * next * Math.abs(curvature[at]) / (grip / .86 * surface(at));
      const left = Math.sqrt(Math.max(.06, 1 - turning * turning));
      pace[at] = Math.min(pace[at], Math.sqrt(next * next + 2 * brake * left * surface(at) * (gaps?.[at] ?? this.stepSize)));
    }
    return pace;
  }

  restart(switchMode = false, duel = this.duel && !switchMode) {
    if (this.pointToPoint) {
      switchMode = false;
      this.mode = 'sprint';
    }
    this.splits.length = 0;
    this.trapSpeed = 0;
    this.duel = duel;
    this.alongside = this.rushCooldown = 0;
    if (duel && this.mode === 'roam') this.mode = 'circuit';
    if (switchMode) this.mode = this.next;
    // A quarter mile is run two at a time.
    if (this.drag) this.duel = duel = true;
    this.drivers = duel ? [this.garage[0], this.garage[this.foe]] : this.garage;
    this.venue.crossing?.train.reset(this.drag);
    this.called = 0;
    const { drops } = this.venue, rivals = this.drivers.length - 1;
    this.unlucky = drops && this.luck() < Math.min(.36, .09 * rivals) ? { entry: this.drivers[1 + Math.floor(this.luck() * rivals)], drop: Math.floor(this.luck() * drops.length) } : undefined;
    this.traffic?.reset();
    Object.assign(this.close, { count: 0, chain: 0, best: 0, text: '', until: 0, side: 0, left: 0 });
    this.countdown = this.mode === 'roam' ? -99 : READY;
    this.clean = true;
    this.shoved = this.heat = 0;
    this.elapsed = this.until = this.wrongWay = 0;
    this.events.length = 0;
    this.drivers.forEach((entry, i) => {
      const [lane, offset] = this.lineUp[i];
      entry.progress = this.line + offset / this.stepSize;
      entry.lateral = entry.lane = lane;
      entry.times = [];
      entry.passed = entry.lastLap = entry.keep = entry.wide = entry.stuck = entry.back = entry.passTimer = entry.passSide = entry.coverTimer = entry.flick = entry.shoving = entry.calm = entry.backed = 0;
      entry.lapse = 1;
      entry.hit = false;
      entry.corner = -1;
      entry.finish = null;
      entry.out = undefined;
      entry.drop = 0;
      entry.astray = false;
      entry.planned = -1;
      entry.waiting = false;
      entry.way = 0;
      entry.decided = -1;
      const p = this.pole, h = this.ways[0].headings[Math.round(this.line)];
      if (this.venue.levels) entry.car.deck = p.y;
      entry.car.setSpawn(p.x + lane * Math.cos(h) + offset * Math.sin(h), p.z - lane * Math.sin(h) + offset * Math.cos(h), h);
      Object.assign(entry.controls, { steer: 0, throttle: 0, brake: 0, nitro: false, handbrake: false });
    });
    this.place = this.drivers.filter(d => d.progress > this.drivers[0].progress).length + 1;
  }

  /** The middle of the start line. */
  private get pole(): Point { const { x, z } = this.venue.spawn; return { x, y: this.route[Math.round(this.line)].y, z }; }
  private get lineUp() { return this.drag ? DRAG : this.duel ? DUEL : GRID; }

  /** This driver goes no further. The rest of the field races on. */
  private wreck(entry: Entry, how: Wreck): void {
    const { car } = entry, sin = Math.sin(car.yaw), cos = Math.cos(car.yaw), luck = () => entry.random() - .5;
    entry.out = how;
    entry.waiting = false;
    if (how === 'train') {
      // Thrown along the line, up and out of the way.
      const { line, speed } = this.venue.crossing!.train, side = Math.sign((car.x - line.x) * line.dz - (car.z - line.z) * line.dx) || 1;
      car.struck(-line.dx, -line.dz, 1, false);
      car.lastImpact = 1;
      car.wreck(how, {
        x: line.dx * speed * .95 + line.dz * side * 4 + car.vx * .25, y: 5.2 + 1.6 * entry.random(), z: line.dz * speed * .95 - line.dx * side * 4 + car.vz * .25,
      }, { tip: 1.5 * luck(), lean: 3.6 * (line.dx * cos - line.dz * sin > 0 ? -1 : 1), yaw: 2.4 + 2 * luck() });
    } else {
      // Over the edge: the side that goes first drops away under it.
      const out = Math.sign(entry.lateral) || 1, going = car.vx * cos - car.vz * sin;
      const least = Math.max(0, 2.2 - going * out);
      car.wreck(how, { x: car.vx + cos * out * least, y: Math.max(0, car.slope * car.vLong), z: car.vz - sin * out * least },
        { tip: .35 + car.speed * .012, lean: -out * (.9 + .4 * entry.random()), yaw: car.yawRate * .5 });
    }
    if (entry.id) {
      if (!this.finished) this.say(`${this.field[entry.id].name} ${how === 'train' ? 'was hit by the train' : 'went over the edge'}`, 2.4);
      return;
    }
    this.clean = false;
    this.events.push('wreck');
  }

  recover(entry = this.drivers[0]) {
    if (entry.out) return;
    if (!entry.id) this.clean = false;
    const index = entry.id === 0 && this.mode !== 'roam' ? Math.max(Math.floor(this.gateIndex(entry.passed)), Math.floor(entry.progress) - 2) : Math.floor(entry.progress);
    const i = this.wrap(index), way = this.ways[entry.way], angle = way.headings[i];
    // Where something stands in the middle of the road, or the walls are close, not every place will do.
    const spots = way.hole ? [0, 3, -3, 5, -5].filter(x => Math.abs(x) >= way.hole![i] && Math.abs(x) <= way.room[i]) : [0, 3, -3, 5, -5];
    const lane = spots.find(x => this.drivers.every(other => {
      const p = this.at(way, i, x);
      return other === entry || Math.hypot(other.car.x - p.x, other.car.z - p.z) > 4.8;
    }) && !this.near(this.at(way, i, x), 13)) ?? spots[0];
    if (this.venue.levels) entry.car.deck = way.route[i].y;
    const p = this.at(way, i, lane), charge = entry.car.nitroCharge, score = entry.car.driftScore;
    entry.car.setSpawn(p.x, p.z, angle);
    entry.car.nitroCharge = charge;
    entry.car.driftScore = score;
    entry.progress = index;
    entry.lateral = entry.lane = lane;
    entry.stuck = entry.back = 0;
    entry.backed = 0;
  }

  /** Is one of the ordinary cars within so many metres of this place? */
  private near(p: { x: number; z: number }, metres: number): boolean {
    return this.mode === 'traffic' && this.traffic!.cars.some(c => Math.hypot(c.x - p.x, c.z - p.z) < metres);
  }

  start() {
    if (this.countdown === READY) this.countdown = READY - .01;
    // A second press skips the walk round the grid.
    else if (this.countdown > 3.05 && this.countdown < READY - .4) this.countdown = 3.05;
  }

  /** What the weather leaves of every tyre's hold, on tracks whose ground does not see to that itself. */
  grip = 1;

  /** The open road: no rivals, no clock, and any direction you like. */
  private roam(dt: number, input: DriverInput, world: CollisionWorld | null) {
    const me = this.drivers[0], { car } = me;
    this.elapsed += dt;
    this.venue.ground?.(car);
    car.traction *= this.grip;
    car.draft = 0;
    car.nitroCharge = Math.min(live.nitro.capacity, car.nitroCharge + dt * .02);
    car.step(dt, input, world);
    this.locate(me);
    if (this.venue.lost?.(car.x, car.z)) this.recover();
  }

  step(dt: number, input: DriverInput, world: CollisionWorld | null) {
    if (this.mode === 'roam') return this.roam(dt, input, world);
    if (this.countdown > 0) {
      if (this.mode === 'traffic' && this.countdown < READY) this.mingle(dt, world);
      this.waitForGreen(dt, input);
      return;
    }
    this.countdown -= dt;
    // The clock stops with the last car, but everyone keeps cruising behind the results.
    if (this.drivers.some(entry => entry.finish === null && !entry.out)) this.elapsed += dt;
    this.shoved = Math.max(0, this.shoved - dt);
    this.heat = Math.max(0, this.heat - dt);
    const { crossing, floor, fate } = this.venue;
    if (crossing) this.runTrain(crossing, dt);
    for (const entry of this.drivers) {
      const car = entry.car;
      if (entry.out) { car.tumble(dt, this.venue.terrain ?? (() => car.deck)); continue; }
      const drafting = this.drivers.some(other => {
        if (other.out) return false;
        const dx = other.car.x - car.x, dz = other.car.z - car.z;
        const forward = dx * Math.sin(car.yaw) + dz * Math.cos(car.yaw);
        return other !== entry && Math.abs(other.car.deck - car.deck) < 3 && car.speed > 18 && forward > 4 && forward < 26
          && Math.abs(dx * Math.cos(car.yaw) - dz * Math.sin(car.yaw)) < 1.65;
      });
      car.draft = moveTowards(car.draft, drafting ? 1 : 0, dt * 2);
      car.nitroCharge = Math.min(live.nitro.capacity, car.nitroCharge + dt * .047 * car.draft);
      // Standing water lies in patches; the gutters are slick.
      if (this.venue.ground) this.venue.ground(car);
      else car.traction = Math.abs(entry.lateral) > 8.75 ? .69 : .96 + .04 * Math.cos(car.z * .19 + car.x);
      car.traction *= this.grip;
      // Nothing to hold on to up there.
      if (car.lift > .05) car.traction = 0;
      const felt = car.lastImpact;
      car.step(dt, entry.id || this.finished ? this.drive(entry, dt) : input, world);
      // A wall, hard enough to feel.
      if (!entry.id && !this.finished && car.lastImpact > felt && car.lastImpact > .3 && !this.shoved) this.clean = false;
      if (floor) this.fly(entry, dt, floor(car));
      const end = (crossing && this.meetTrain(entry, crossing)) || fate?.(car);
      if (end) this.wreck(entry, end);
    }
    for (let i = 0; i < this.drivers.length; i++) {
      for (let j = i + 1; j < this.drivers.length; j++) {
        const a = this.drivers[i], b = this.drivers[j];
        if (a.out || b.out) continue;
        const closing = collide(a.car, b.car);
        if (closing > 1) { this.landed(a, b); this.landed(b, a); }
        // Whoever was behind did the running into.
        if (!a.id && closing > 3 && !this.shoved && !this.finished && a.progress < b.progress) { b.hit = true; this.clean = false; }
      }
    }
    if (this.mode === 'traffic') this.mingle(dt, world);
    for (const entry of this.drivers) this.measure(entry, dt);
    this.updatePlaces();
    this.updateProximity(dt);
  }

  /** The trains keep their own times, but more often than not one is about when the player gets there. */
  private runTrain({ train, gate }: Crossing, dt: number): void {
    train.step(dt);
    const me = this.drivers[0], lap = Math.floor(me.progress / this.count), far = gate - this.wrap(me.progress) * this.stepSize;
    if (this.drag || lap < 1 || lap === this.called || far < 0 || far > 640) return;
    this.called = lap;
    if (train.luck() < .75) train.call(far / 56 - 5 + 9 * train.luck());
  }
  private called = 0;
  /** Chance, for what should not come out the same every time. A test puts its own in. */
  luck: () => number = Math.random;
  /** One race in three somebody will misjudge one of the drops. */
  private unlucky?: { entry: Entry; drop: number };

  /** Up in the air and down again. */
  private fly(entry: Entry, dt: number, floor: number): void {
    const { car } = entry, air = car.airTime, down = car.follow(dt, floor);
    if (entry.id) return;
    if (!down) return;
    this.events.push('land');
    if (air < .45 || this.finished) return;
    // Nerve pays in the same coin as a near miss.
    car.addNearMiss(Math.min(3, air * 1.6));
    this.say(`Jump  ${air.toFixed(1)} s`, 1.7);
  }

  /** The barriers, and what runs behind them. */
  private meetTrain(entry: Entry, { train, gate, split }: Crossing): Wreck | undefined {
    const { car } = entry, here = this.wrap(entry.progress) * this.stepSize;
    if (Math.abs(here - gate) < 14 && entry.lateral > split && !car.lift) {
      // A closed barrier is only a pole: it breaks, and costs a little speed.
      const nose = here + 2 * Math.cos(angleDelta(this.ways[0].headings[this.wrap(Math.round(entry.progress))], car.yaw));
      if (nose > gate && nose < gate + 2 && train.snap(entry.lateral - split)) {
        car.vx *= .88; car.vz *= .88;
        car.lastImpact = Math.max(car.lastImpact, .35);
        car.struck(-Math.sin(car.yaw), -Math.cos(car.yaw), .32, false);
        if (!entry.id && !this.finished) this.clean = false;
        this.events.push('snap');
      }
    }
    return train.meets(car) ? 'train' : undefined;
  }

  /** Everybody else on the road: move them, run into them, and count how closely the player came past. */
  private mingle(dt: number, world: CollisionWorld | null) {
    const traffic = this.traffic!, { cars } = traffic, me = this.drivers[0], { close } = this;
    traffic.step(dt, this.drivers.map(d => ({ car: d.car, at: this.wrap(d.progress) * this.stepSize, lateral: d.lateral })), world);
    for (const civilian of cars) {
      for (const { car } of this.drivers) {
        const closing = collide(car, civilian);
        if (!closing) continue;
        traffic.knocked(civilian, closing);
        if (car === me.car && closing > 2) { close.chain = close.left = 0; if (!this.finished) this.clean = false; }
      }
      for (const other of cars) if (other.id > civilian.id && (civilian.loose || other.loose)) {
        const closing = collide(civilian, other);
        if (closing) { traffic.knocked(civilian, closing); traffic.knocked(other, closing); }
      }
      if (!this.finished) this.brushPast(civilian, traffic);
    }
    close.left = Math.max(0, close.left - dt);
    if (!close.left) close.chain = 0;
  }

  /** A near miss counts once the player is clear of the other car without having touched it. */
  private brushPast(c: Civilian, traffic: Traffic) {
    const { car } = this.drivers[0], { close } = this, sin = Math.sin(car.yaw), cos = Math.cos(car.yaw);
    const dx = c.x - car.x, dz = c.z - car.z, ahead = dx * sin + dz * cos, side = dx * cos - dz * sin;
    const closing = car.vLong - (c.vx * sin + c.vz * cos);
    if (Math.abs(ahead) < 2.35 + c.half && Math.abs(side) < 5) {
      c.near = Math.min(c.near, Math.abs(side) - 1.84);
      return;
    }
    // Somebody coming the other way with the player in their lane leans on the horn.
    if (c.way < 0 && !c.loose && c.honked > 6 && ahead > 0 && ahead < closing * 1.5 && Math.abs(side) < 2.1) { c.honked = 0; this.events.push('honk'); }
    const by = c.near, touched = c.touched;
    c.near = Infinity;
    c.touched = false;
    if (ahead > 0 || touched || by > CLOSE || closing < 9 || car.speed < 18) return;
    const oncoming = traffic.along(c) < -4;
    close.count++;
    close.best = Math.max(close.best, ++close.chain);
    close.left = CHAIN;
    close.side = Math.sign(side);
    close.text = `${oncoming ? 'Oncoming' : 'Near miss'}  ${Math.max(5, Math.round(by * 20) * 5)} cm${close.chain > 1 ? `  ×${close.chain}` : ''}`;
    close.until = this.elapsed + 1.4;
    car.addNearMiss(nerve(by, oncoming) * (1 + .12 * Math.min(5, close.chain - 1)));
    this.events.push('near');
  }

  // Use physical separation so the bridge and warehouse cannot trigger false passes.
  private updateProximity(dt: number) {
    const me = this.drivers[0].car;
    this.rushCooldown -= dt;
    const previous = this.alongside;
    this.alongside = 0;
    if (this.finished || me.speed < 12) return;
    const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
    let nearest = 6;
    for (const {car, out} of this.drivers) {
      if (car === me || out || Math.abs(me.deck - car.deck) > 2) continue;
      const dx = car.x - me.x, dz = car.z - me.z;
      const side = dx * cos - dz * sin;
      if (Math.abs(dx * sin + dz * cos) > 4 || Math.abs(side) >= nearest || Math.abs(side) < 1.5) continue;
      nearest = Math.abs(side);
      this.alongside = Math.sign(side);
    }
    if (this.alongside && !previous && me.speed > 22 && this.rushCooldown <= 0) {
      this.events.push('rush');
      this.rushCooldown = 1.4;
    }
  }

  /** Engines turn on the grid; a well-judged throttle at green gives a clean launch. */
  private waitForGreen(dt: number, input: DriverInput): void {
    for (const entry of this.drivers) {
      let throttle = input.throttle;
      if (entry.id) {
        entry.rev -= dt;
        if (entry.rev < -.5 - entry.random() * 1.4) entry.rev = .15 + entry.random() * .5;
        throttle = this.countdown < 1.2 ? .62 : entry.rev > 0 ? .55 + .4 * entry.random() : 0;
        if (this.duel && this.countdown < READY) throttle = this.arrive(entry, dt, throttle);
      }
      entry.car.idle(dt, throttle);
    }
    if (this.countdown === READY) return;
    this.countdown -= dt;
    if (this.countdown > 0) return;
    this.countdown = 0;
    this.events.push('go');
    const player = this.drivers[0].car, revs = player.rpm / player.spec.limiter;
    if (revs > .58 && revs < .86) {
      player.boost = 1;
      player.nitroCharge = Math.min(live.nitro.capacity, player.nitroCharge + .15);
      this.say('Perfect launch', 1.6);
      this.events.push('launch');
    }
  }

  /**
   * The rival in a duel comes rolling up to the line while the camera looks along the noses, and holds the engine against
   * its limiter while it looks at the exhausts. Skipping the introduction puts the car straight on its mark.
   */
  private arrive(entry: Entry, dt: number, otherwise: number): number {
    const { car } = entry;
    const since = READY - this.countdown, left = clamp01(1 - since / ROLL_IN), away = ROLL_FROM * left * left;
    const p = this.pole, h = this.ways[0].headings[Math.round(this.line)], [lane] = this.lineUp[1];
    car.x = p.x + lane * Math.cos(h) - away * Math.sin(h);
    car.z = p.z - lane * Math.sin(h) - away * Math.cos(h);
    car.coast(2 * ROLL_FROM * left / ROLL_IN * dt);
    if (left) return .22;
    // Flames for the camera, for as long as the engine is up against its limiter.
    if (car.rpm > car.spec.limiter * .9 && car.backfire <= 0 && entry.random() < dt * 12) car.backfire = .07 + .08 * entry.random();
    return since > ROLL_IN + .15 && since < ROLL_IN + 1.15 ? 1 : since < 4.2 ? 0 : otherwise;
  }

  private say(message: string, seconds: number) {
    this.message = message;
    this.until = this.elapsed + seconds;
  }

  /** Decide where to be and how fast, then steer there. The car does the rest under the same physics as the player's. */
  private drive(entry: Entry, dt: number): DriverInput {
    const { car, controls, style } = entry;
    const i = this.wrap(Math.round(entry.progress));
    if (this.fork) this.decide(entry, i);
    const way = this.ways[entry.way], { curvature } = way;
    const ahead = this.wrap(i + Math.round((6 + car.speed * .5) / (way.gaps?.[i] ?? this.stepSize)));
    const kink = curvature[ahead], straight = Math.abs(kink) < .004;

    // A new corner is a new chance to misjudge it.
    const cornerId = Math.abs(curvature[this.wrap(i + 14)]) > .008 ? Math.floor(i / 60) : -1;
    if (cornerId !== entry.corner) {
      entry.corner = cornerId;
      if (cornerId >= 0) {
        entry.lapse = entry.random() < style.error ? 1.06 + .08 * entry.random() : .985 + .03 * entry.random();
        if (style.slides > entry.random() && car.speed > 17) entry.flick = .32;
      } else entry.lapse = 1;
    }

    // Drivers push a little harder when behind, and ease off when well ahead: a lot on Easy, hardly at all on Hard.
    const player = this.drivers[0];
    const deficit = clamp((player.progress - entry.progress) * this.stepSize / 160, -1, 1);
    let desired = entry.pace[entry.way][this.wrap(i + Math.round(car.speed * .05))] * entry.lapse * (1 + (deficit > 0 ? style.push ?? .025 : style.wait ?? .025) * deficit);

    // Away from the line a bend is tighter, and at the fork there is no wall on the outside to lean on.
    if (this.fork || this.mode === 'traffic') {
      const off = clamp01(Math.abs(entry.lateral - way.line[i]) / 5);
      desired = lerp(desired, Math.min(desired, entry.middle[entry.way][this.wrap(i + Math.round(car.speed * .05))] * entry.lapse), off);
    }

    // ---- where the line would have us, and who is in the way
    let lane = way.line[ahead];
    const limit = way.room[ahead];
    let nearest = Infinity;
    let blocker: Entry | null = null, chaser: Entry | null = null, chase = Infinity;
    entry.passTimer = Math.max(0, entry.passTimer - dt);
    entry.coverTimer = Math.max(0, entry.coverTimer - dt);
    let low = -limit, high = limit;
    const rough = entry.finish === null ? style.rough ?? 0 : 0, ready = rough > 0 && this.mayShove(entry, i);
    entry.calm = Math.max(0, entry.calm - dt);
    entry.shoving = ready ? Math.max(0, entry.shoving - dt) : 0;
    let mark: Entry | null = null, worth = 0;
    for (const other of this.drivers) {
      if (other === entry || other.out || (other.way !== entry.way && this.inFork(i) && this.inFork(this.wrap(Math.round(other.progress))))) continue;
      let gap = (other.progress - entry.progress) % this.count;
      if (gap > this.count / 2) gap -= this.count; else if (gap < -this.count / 2) gap += this.count;
      gap *= this.stepSize;
      const side = other.lateral - entry.lateral, shoving = entry.shoving > 0 && entry.foe === other;
      if (ready && !entry.shoving && !entry.calm && gap > -4.5 && gap < 9 + 5 * rough && Math.abs(side) < 4.8 && other.car.speed > 14 && other.finish === null) {
        // The player comes first. Each other they leave alone, unless they are the kind who cannot.
        const want = other.id ? rough > .85 ? .4 : 0 : this.heat ? 0 : 1;
        if (want > worth) { worth = want; mark = other; }
      }
      if (Math.abs(gap) < 5.4 && Math.abs(side) < 4.4) {
        // Alongside: leave them a car's width, or nothing at all.
        const leave = shoving ? .9 : 2.25;
        if (side > 0) high = Math.min(high, other.lateral - leave); else low = Math.max(low, other.lateral + leave);
      } else if (shoving) {
        // Not in the way: the point is to reach them.
      } else if (gap > 0 && gap < 11 + Math.max(0, car.speed - other.car.speed) * 1.9 && gap < nearest
        && Math.min(Math.abs(side), Math.abs(other.lateral - entry.lane)) < 2.3) {
        nearest = gap;
        blocker = other;
      } else if (gap < -5 && gap > -18 - 14 * rough && other.car.speed > car.speed - .5 && -gap < chase) {
        chase = -gap;
        chaser = other;
      }
    }
    if (mark) {
      entry.foe = mark;
      const eager = entry.random() < worth * (.45 + .5 * rough);
      entry.shoving = eager ? .9 + .8 * entry.random() : 0;
      entry.calm = eager ? lerp(7, 2.6, rough) * (.7 + .6 * entry.random()) : .9;
      if (eager && !mark.id) this.heat = entry.shoving + .9;
    }
    if (this.mode === 'traffic') {
      // Cars to get past on every side, racing or not: look for the gap that will be there, not for the one that is.
      // Their own side of the road, unless there is a reason to be on the other.
      lane = Math.max(lane, .5);
      entry.wide = damp(entry.wide, clamp(entry.lateral - entry.lane, -1.5, 1.5), 2.2, dt);
      const seen = this.hazards(entry);
      entry.nosed = seen.some(h => h.gap > 0 && h.gap < 5.2 && h.speed < 7 && Math.abs(h.lateral - entry.lateral) < 1.9);
      const path = thread(car.speed, desired, entry.lateral, entry.lane, lane, limit, seen, lerp(2.95, 2.6, style.attack), entry.wide);
      lane = path.lane;
      desired = Math.min(desired, path.cap);
      nearest = path.clear < 2.2 ? 0 : Infinity;
    } else if (blocker) {
      const them = blocker.lateral;
      if (entry.passTimer <= 0) {
        // Prefer the side with room, and the inside of the next bend.
        const roomLeft = limit - them, roomRight = them + limit;
        const inside = Math.sign(kink || curvature[this.wrap(i + 40)]);
        const score = (s: number) => (s > 0 ? roomLeft : roomRight) + (s === inside ? 1.2 * style.attack : 0)
          - Math.abs(them + s * 2.6 - entry.lateral) * .45;
        entry.passSide = score(1) > score(-1) ? 1 : -1;
        if ((entry.passSide > 0 ? roomLeft : roomRight) < 2.3) entry.passSide = 0;
        entry.passTimer = 1.1 + .8 * (1 - style.attack);
      }
      if (entry.passSide) lane = them + entry.passSide * 2.75;
      const committed = entry.passSide !== 0 && Math.abs(entry.lateral - them) > 1.9;
      const patience = lerp(8.5, 5.6, style.attack);
      if (!committed && nearest < patience + Math.max(0, car.speed - blocker.car.speed) * .75) {
        desired = Math.min(desired, Math.max(4, blocker.car.speed + (nearest - patience) * .7));
      }
    } else if (chaser && (straight || rough > .5) && entry.coverTimer <= 0 && style.defend > .25) {
      // One move to cover, then hold it.
      lane = lerp(lane, clamp(chaser.lateral, -limit, limit), style.defend * .8);
      if (Math.abs(chaser.lateral - entry.lateral) < .5) entry.coverTimer = lerp(3.5, .8, rough * style.defend);
    }
    if (entry.shoving > 0) {
      // Alongside it is the door, from behind the back corner, which turns a car round better than a push straight on.
      const foe = entry.foe!, off = entry.lateral - foe.lateral, from = Math.abs(off) > .4 ? Math.sign(off) : entry.passSide || 1;
      const beside = Math.abs(foe.progress - entry.progress) * this.stepSize < 4.6;
      lane = foe.lateral + from * (beside ? .9 : 1.3);
      if (!beside) desired = Math.min(desired * 1.02, foe.car.speed + 3 + 3 * rough);
    }
    if (this.drag) lane = this.lineUp[+!!entry.id][0];
    if (entry.finish !== null && (this.pointToPoint || this.drag)) {
      controls.throttle = 0;
      controls.brake = car.vLong > .5 ? 1 : 0;
      controls.steer = clamp(-car.yawRate * .2, -.2, .2);
      controls.handbrake = controls.nitro = false;
      return controls;
    }
    // Done: pull over, or go along with the traffic where there is some.
    if (entry.finish !== null) { if (this.mode === 'traffic') desired = Math.min(desired, 16); else { desired = Math.min(desired, 21); lane = -limit * .7; } }
    if (this.venue.drops && entry.id && entry.finish === null) {
      // Every now and then somebody gets it wrong where there is no rail to put them right.
      const here = this.origin + i * this.stepSize, drop = this.venue.drops[entry.drop];
      if (drop && here > drop.to) { entry.drop++; entry.astray = false; }
      else if (drop && entry === this.unlucky?.entry && entry.drop === this.unlucky.drop && here > drop.from + 12) entry.astray = true;
      if (entry.astray && drop) { lane = drop.side * (limit + 6); low = -99; high = 99; }
    }
    if (this.venue.crossing && !this.drag) {
      const to = this.approach(entry, this.venue.crossing, i, lane, desired, nearest, blocker, low, high);
      if (to) { lane = to.lane; desired = to.desired; low = Math.max(low, to.low); high = Math.min(high, to.high); nearest = Math.min(nearest, to.room); }
    }
    if (low > high) low = high = (low + high) / 2;
    lane = clamp(lane, low, high);
    if (way.hole) {
      // An obstacle in the road: settle on a side in good time and stay with it. Every third time it is the side the line does not take.
      const from = way.hole[i] ? i : this.nextHole(way.hole, i, Math.round((40 + car.speed * 2.2) / this.stepSize));
      if (from < 0) entry.keep = 0;
      else {
        if (!entry.keep) {
          const usual = Math.sign(way.line[from]) || 1;
          entry.keep = Math.abs(entry.lateral) > 2.5 ? Math.sign(entry.lateral) : (entry.id + entry.times.length) % 3 ? usual : -usual;
        }
        lane = entry.keep * clamp(lane * entry.keep, Math.max(3.4, way.hole[ahead]), limit);
      }
    }
    entry.lane = moveTowards(entry.lane, lane, dt * (2.2 + car.speed * .055 + (entry.shoving > 0 ? 3 : 0)));
    if (style.late) car.pull = 1 + style.pull! * clamp01((entry.progress / this.gateIndex(this.oneWay ? 10 : this.laps * GATES) - .6) / .1);

    // ---- steering: aim at a point down the road, converted through the wheelbase
    const goal = this.at(way, ahead, entry.lane);
    const dx = goal.x - car.x, dz = goal.z - car.z, reach = Math.max(5, Math.hypot(dx, dz));
    const error = angleDelta(car.yaw, Math.atan2(dx, dz));
    const base = car.spec.frontAxle + car.spec.rearAxle;
    const arc = 2 * Math.sin(clamp(error, -1.2, 1.2)) / reach;
    const wheel = Math.atan(base * arc) * (1 + car.speed * car.speed * .0011) - car.slipAngle * -.35 - (car.yawRate - arc * car.speed) * .035;
    controls.steer = car.steerFor(wheel);

    // ---- pedals
    if (Math.abs(error) > .56) desired = Math.min(10, desired);
    // Off the planned line the bend to get back may be tighter than the plan allowed for, or the road slicker.
    // That calls for a lift, and the brakes only when it is far too fast.
    const hold = 9.81 * live.grip.surfaceGrip * car.traction * car.hold * (car.spec.frontGrip + car.spec.rearGrip) / 2;
    const tight = car.speed - Math.sqrt(hold / Math.max(Math.abs(arc), 1e-4));
    const over = car.speed - desired;
    const loose = Math.abs(car.slipAngle);
    controls.throttle = this.elapsed < style.reaction ? 0
      : Math.min(style.power ?? 1, clamp01(-over * .55 + .22)) * (loose > .2 && style.slides < .5 ? .55 : 1);
    if (tight > 0) controls.throttle = Math.min(controls.throttle, clamp01(1 - tight * .4));
    controls.brake = car.speed > 3 ? clamp01(Math.max(over * .34, tight * .2 - .6) - .1) : 0;
    entry.flick = Math.max(0, entry.flick - dt);
    // With the wheel hard over and the car still running wide, ease the brakes so the front tyres can turn it:
    // further still at the edge of the road, where there is no more room to wait.
    if (Math.abs(controls.steer) > .9 && !car.driftDir && car.speed > 12) controls.brake *= Math.abs(entry.lateral) > 4.5 ? .2 : .5;
    controls.handbrake = entry.flick > .1 && Math.abs(kink) > .01 && loose < .3;
    if (car.driftDir) {
      // Balance the slide with the wheel while the bend lasts, then straighten up with a light foot.
      const course = angleDelta(Math.atan2(car.vx, car.vz), Math.atan2(dx, dz)) * car.driftDir;
      const want = course > .06 && kink * car.driftDir > .006 && over < 4 ? live.drift.sweetFrom : 0;
      controls.steer = clamp((want - car.driftAngle) * 5, -1, 1) * car.driftDir;
      controls.throttle = want ? clamp(-over * .3 + .6, .45, 1) : .12;
      controls.brake = 0;
    }
    if (entry.back > 0) {
      // In reverse the wheel has to go the other way to bring the nose round to the road.
      controls.steer = -Math.sign(controls.steer);
      controls.throttle = 0;
      controls.brake = 1;
      controls.handbrake = false;
    }
    if (entry.waiting && desired < 1.5 && car.speed < 3) {
      // Stand still at the barrier.
      controls.throttle = 0;
      controls.brake = car.vLong > .4 ? 1 : 0;
    }
    const run = this.runway(i, curvature);
    controls.nitro = run > 95 && car.speed > 22 && over < -3 && loose < .1 && nearest > 14
      && car.nitroCharge > (car.nitroActive ? .02 : style.reserve * (entry.passed > this.laps * GATES - 8 ? 0 : 1) + .12);
    return controls;
  }

  /** Somebody meant that. */
  private landed(by: Entry, on: Entry): void {
    if (!by.shoving || by.foe !== on) return;
    by.shoving = Math.min(by.shoving, .25);
    if (on.id || this.finished) return;
    this.shoved = 1.8;
    if (this.elapsed > this.until) this.say(`${this.field[by.id].name} ${by.progress < on.progress - 1 ? 'hits' : 'leans on'} you`, 1.2);
  }

  /** Nobody starts a fight in the first bend, in the air, at the railway, where the road splits, or where it would end in the valley. */
  private mayShove({ car, progress, way }: Entry, i: number): boolean {
    if (this.drag || this.elapsed < 4 || car.speed < 15 || car.lift || car.driftDir) return false;
    const here = i * this.stepSize, { drops, crossing } = this.venue, { hole } = this.ways[way];
    if (drops?.some(d => this.origin + here > d.from - 30 && this.origin + here < d.to + 15)) return false;
    if (crossing && here > crossing.foot - 120 && here < crossing.clear + 40) return false;
    if (this.fork && i > this.fork.from - 40 && i < this.fork.to + 12) return false;
    if (hole && this.nextHole(hole, i, 30) >= 0) return false;
    // Among ordinary cars there is enough to do.
    return this.mode !== 'traffic' || !this.traffic!.cars.some(c => { const gap = this.traffic!.gap(this.wrap(progress) * this.stepSize, c.at); return gap > -12 && gap < 70; });
  }

  /**
   * Coming up to the railway: will there be a train when this driver gets there? Then it is the ramp, for whoever has the speed, the
   * room and the nerve, or the brakes. Without one most take the road straight over the rails and a few jump anyway.
   */
  private approach(entry: Entry, { train, gate, clear, foot, lip, ramp, split, least }: Crossing, i: number, lane: number, desired: number, nearest: number, blocker: Entry | null, free: number, until: number) {
    const { car, style } = entry, here = i * this.stepSize, v = car.speed, lap = Math.floor(entry.progress / this.count);
    entry.waiting = false;
    if (here < foot - 260 || here > clear + 4) return undefined;
    const half = this.ways[0].room[i], over = { lane: clamp(lane, split + 1.7, half), desired, low: split + 1.7, high: half, room: Infinity };
    const jump = { lane: ramp, desired: here < lip ? clamp(desired, least + 4, 50) : desired, low: ramp - 2, high: ramp + 2, room: here > foot - 120 ? 0 : Infinity };
    // Between the two ways there is the end of a wall. Whoever has not got clear of it yet slows down until they are.
    const tip = foot - 20, torn = here < tip && here > foot - 150 && Math.abs(entry.lateral - split) < 1.5;
    if (torn) over.desired = jump.desired = Math.min(desired, Math.sqrt(2 * 7.5 * Math.max(0, tip - here)) + 2);
    // Landed: back to the line, but not before there is road under the wheels again.
    if (here > lip) return entry.lateral < split ? { ...jump, low: -half, high: half, room: 0 } : over;
    if (here > foot - 25) return entry.plan === 'ramp' && entry.lateral < split ? jump : this.stop(entry, over, gate - here, train, nearest, blocker);
    // How long until they are there, and whether the way is shut by then.
    const far = gate - here, top = Math.max(v, 12), soon = far / Math.min(56, top + Math.min(9, far * .035)), shut = train.shut(soon, soon + 15 / top);
    const shift = Math.abs(entry.lateral - ramp) / 5.5 * top, can = here < foot - 25 - shift && v + (foot - here) * .05 > least + 3;
    if (entry.planned !== lap) {
      entry.planned = lap;
      entry.plan = entry.random() < .10 + .12 * style.attack ? 'ramp' : 'road';
      entry.nerve = entry.random() < .22 + .38 * style.attack;
      entry.gamble = entry.random() < .03 + .10 * style.attack;
    }
    if (shut && can && entry.nerve) entry.plan = 'ramp';
    else if (entry.plan === 'ramp' && !can && here < foot - 40 && entry.lateral > split) entry.plan = 'road';
    // Somebody is alongside on the way over there: then it is the side they are on.
    if (entry.plan === 'ramp' && free > jump.high && entry.lateral > split - 1) entry.plan = 'road';
    else if (entry.plan === 'road' && until < over.low && entry.lateral < split + 1 && can) entry.plan = 'ramp';
    return entry.plan === 'ramp' ? jump : this.stop(entry, over, far, train, nearest, blocker);
  }

  /** On the road over the rails: brake for the barriers while they are down or coming down, one behind the other. */
  private stop(entry: Entry, over: { lane: number; desired: number; low: number; high: number; room: number }, far: number, train: Railway, nearest: number, blocker: Entry | null) {
    const { car } = entry, top = Math.max(car.speed, 6), room = far - 5;
    // Too close to stop: keep going and hope. Whoever rolls up slowly still has a few metres between the barriers and the rails.
    if (car.speed < 7 ? room < -7.5 : (car.speed * car.speed) / (2 * 10.5) > room + 3) return over;
    const when = far / top;
    if (entry.gamble && train.due > when - .5) return over;
    if (!(train.closing && train.shut(when, when + 15 / top))) return over;
    entry.waiting = true;
    let desired = room < .6 ? 0 : Math.min(over.desired, Math.sqrt(2 * 6.5 * (room - .5)));
    if (blocker && nearest < 30) desired = Math.min(desired, Math.max(0, blocker.car.speed + (nearest - 6.2) * .9));
    return { ...over, desired, room: 0 };
  }

  /** Everybody on the road ahead of a driver or beside them. */
  private hazards(entry: Entry): Hazard[] {
    const traffic = this.traffic!, here = this.wrap(entry.progress) * this.stepSize, seen: Hazard[] = [];
    for (const c of traffic.cars) {
      const gap = traffic.gap(here, c.at);
      if (gap > -8 && gap < 260) seen.push({ gap, lateral: c.lateral, speed: traffic.along(c), half: c.half });
    }
    for (const other of this.drivers) {
      if (other === entry) continue;
      const gap = traffic.gap(here, this.wrap(other.progress) * this.stepSize);
      // Racers look after the one in front of them. Who is alongside is seen to further on.
      if (gap > 3 && gap < 60) seen.push({ gap, lateral: other.lateral, speed: other.car.vLong, half: 2.25 });
    }
    return seen;
  }

  /** Where the next obstacle in the road begins, or -1 when there is none within so many points. */
  private nextHole(hole: number[], i: number, reach: number): number {
    for (let n = 1; n <= reach; n++) if (hole[this.wrap(i + n)]) return this.wrap(i + n);
    return -1;
  }

  /** Metres of near-straight road ahead. */
  private runway(i: number, curvature: Float32Array): number {
    let n = 0;
    while (n < 60 && Math.abs(curvature[this.wrap(i + n)]) < .006) n++;
    return n * this.stepSize;
  }

  private inFork(i: number): boolean { return !!this.fork && i > this.fork.from && i < this.fork.to; }

  /** Once a lap, well before the shortcut, a driver makes up their mind about it. */
  private decide(entry: Entry, i: number): void {
    const { from } = this.fork!, lap = Math.floor(entry.progress / this.count);
    if (i < from - 60 || i > from - 4 || entry.decided === lap) return;
    entry.decided = lap;
    entry.way = entry.finish === null && entry.random() < .12 + .36 * entry.style.attack ? 1 : 0;
  }

  private nearest({ route }: Way, car: CarPhysics, about: number, far: number): { best: number; at: number } {
    let best = Infinity, at = about;
    for (let n = about - far; n <= about + far; n++) {
      if (this.pointToPoint && (n < 0 || n >= this.count)) continue;
      const p = route[this.wrap(n)];
      const dist = (p.x - car.x) ** 2 + (p.z - car.z) ** 2;
      if (dist < best) { best = dist; at = n; }
    }
    return { best, at };
  }

  /** Find a car's place along the lap by looking a short way either side of where it was. */
  private locate(entry: Entry): { best: number; angle: number } {
    const { car } = entry;
    const previous = this.pointToPoint ? Math.max(0, Math.floor(entry.progress)) : Math.floor(entry.progress);
    // A car that cut across country may be nearer another part of the lap altogether.
    const far = this.mode === 'roam' && Math.abs(entry.lateral) > 40 ? this.count / 2 : 5;
    let { best, at } = this.nearest(this.ways[entry.way], car, previous, far);
    if (this.fork) {
      if (this.inFork(this.wrap(previous))) {
        // Whoever is plainly on the other road is going that way, whatever the plan was.
        const other = this.nearest(this.ways[1 - entry.way], car, previous, 18);
        // A rival running wide where they split still means to go the way they chose, until they are well into the other.
        if (best > 20 && other.best < best * .4 && (!entry.id || this.wrap(previous) >= this.fork.parts || (best > 130 && other.best < 12))) { entry.way = 1 - entry.way; ({ best, at } = other); }
      } else if (entry.way && this.wrap(previous) >= this.fork.to) entry.way = 0;
    }
    const way = this.ways[entry.way], point = way.route[this.wrap(at)];
    const angle = way.headings[this.wrap(at)];
    const dx = car.x - point.x, dz = car.z - point.z;
    entry.lateral = dx * Math.cos(angle) - dz * Math.sin(angle);
    entry.progress = at + clamp((dx * Math.sin(angle) + dz * Math.cos(angle)) / (way.gaps?.[this.wrap(at)] ?? this.stepSize), -.65, .65);
    return { best, angle };
  }

  private measure(entry: Entry, dt: number) {
    if (entry.out || ((this.pointToPoint || this.drag) && entry.finish !== null)) return;
    const previous = entry.progress;
    const { car } = entry, { best, angle } = this.locate(entry), reach = this.venue.reach ?? 13;
    if (this.venue.lost?.(car.x, car.z)) { this.recover(entry); return; }
    const backwards = Math.abs(angleDelta(angle, car.yaw)) > 1.7;
    if (entry.id) {
      // Somebody slow to react to green is not stuck.
      if (this.elapsed < entry.style.reaction + 1.5 || entry.waiting) entry.stuck = 0;
      else if (entry.back > 0) { entry.back -= dt; entry.stuck = 0; }
      else entry.stuck = car.vLong < (entry.nosed ? 6 : 2) || backwards ? entry.stuck + dt : 0;
      if (car.vLong > 8) entry.backed = 0;
      // Nose against something: back out once before giving up.
      if (entry.stuck > .7 && !backwards && entry.backed < (entry.nosed ? 4 : 1)) { entry.back = 1.3; entry.backed++; }
      if (entry.stuck > 2.2 || best > (reach + 2) ** 2) { this.recover(entry); return; }
    } else this.wrongWay = backwards && car.vLong > 4 ? this.wrongWay + dt : 0;
    if (entry.finish !== null || best > reach ** 2) return;
    // Interpolate between physics ticks so a close drag finish can be decided in milliseconds.
    const crossing = (index: number) => this.elapsed - dt * clamp01((entry.progress - index) / Math.max(.00001, entry.progress - previous));
    const rail = this.venue.crossing?.at;
    if (rail !== undefined && !entry.id && !car.lift) {
      const was = this.wrap(previous) * this.stepSize, now = this.wrap(entry.progress) * this.stepSize;
      if (was < rail && now >= rail && now - was < 8) this.events.push('rail');
    }
    if (this.drag && !entry.id) {
      const split = [18.288, 100.584, 201.168, 304.8][this.splits.length];
      if (split && entry.progress * this.stepSize >= split) {
        this.splits.push(crossing(split / this.stepSize));
        this.say(['60 ft', '330 ft', '⅛ mile', '1,000 ft'][this.splits.length - 1] + '  ·  ' + this.splits.at(-1)!.toFixed(3) + ' s', 1.15);
        this.events.push('checkpoint');
      }
    }
    if (entry.progress < this.gateIndex(entry.passed + 1)) return;
    entry.passed++;
    let lapDone = false;
    if (entry.passed % GATES === 0 || (this.oneWay && entry.passed === 10)) {
      lapDone = true;
      const time = this.pointToPoint || this.drag ? crossing(this.gateIndex(entry.passed)) : this.elapsed;
      entry.times.push(time - entry.lastLap);
      entry.lastLap = time;
      if (entry.times.length === this.laps) entry.finish = time;
      if (!entry.id) this.trapSpeed = car.speedKmh;
    }
    if (entry.id) return;
    if (this.drag && !lapDone) return;
    this.events.push(entry.finish !== null ? 'finish' : lapDone ? 'lap' : 'checkpoint');
    this.say(entry.finish !== null ? 'Finish' : lapDone ? (entry.times.length === this.laps - 1 ? 'Final lap' : 'Lap complete')
      : `Checkpoint ${entry.passed % GATES} / ${this.mode === 'sprint' ? 10 : GATES}`, lapDone ? 2 : 1.35);
  }

  private order(): Entry[] {
    // Whoever is out comes after everybody still going, the one who got furthest first.
    return this.drivers.slice().sort((a, b) => +!!a.out - +!!b.out || (a.finish ?? 1e9) - (b.finish ?? 1e9) || b.progress - a.progress);
  }

  private updatePlaces(): void {
    if (this.finished) return;
    const me = this.drivers[0];
    let place = 1;
    // A small margin stops the position flickering while two cars run level.
    for (const other of this.drivers) {
      if (other === me || other.out) continue;
      const lead = (other.progress - me.progress) * this.stepSize;
      if (other.finish !== null || lead > (this.place > 1 ? -.4 : .4)) place++;
    }
    if (place !== this.place && this.elapsed > 1.5) this.events.push(place < this.place ? 'overtake' : 'overtaken');
    this.place = place;
  }

  /** The bend a co-driver would call out now, if there is one close enough to matter. */
  private nextBend(): RaceView['bend'] {
    const { bends, length } = this.venue, me = this.drivers[0];
    if (!bends || me.way || this.wrongWay > .6 || Math.abs(me.lateral) > 14) return undefined;
    const here = (this.origin + me.progress * this.stepSize) % length, seen = 70 + me.car.speed * 3.4;
    let found: RaceView['bend'], nearest = seen;
    for (const b of bends) {
      const ahead = ((b.from - here) % length + length) % length;
      if (ahead < nearest && b.radius < 135) { nearest = ahead; found = { distance: ahead, side: b.side, radius: b.radius, length: b.to - b.from }; }
    }
    return found;
  }

  /** The road from the player to the next checkpoint, whichever way round they are on. Out for a drive it is simply the next stretch. */
  private ahead(): Point[] {
    const me = this.drivers[0], { route } = this.ways[me.way];
    if (this.finished) return [];
    const from = Math.max(0, Math.round(me.progress)), to = this.mode === 'roam' ? from + Math.round(260 / this.stepSize) : Math.round(this.gateIndex(this.drag ? 10 : me.passed + 1));
    const road: Point[] = [];
    for (let i = Math.min(from, to); i <= to; i++) road.push(route[this.wrap(i)]);
    return road;
  }

  /** The railway ahead of the player, near enough to do something about it. */
  private seeCrossing(): RaceView['crossing'] {
    const { crossing } = this.venue, me = this.drivers[0];
    if (!crossing || this.drag || this.finished) return undefined;
    const distance = crossing.at - this.wrap(me.progress) * this.stepSize, { train } = crossing;
    if (distance < -4 || distance > 420) return undefined;
    return { distance, closing: train.closing, due: train.due, opens: train.opens };
  }

  /** A drop beside the road: where, and how far off it still is. */
  private seeDrop(): RaceView['drop'] {
    const me = this.drivers[0], here = (this.origin + me.progress * this.stepSize) % this.venue.length;
    if (this.finished) return undefined;
    const next = this.venue.drops?.find(d => here < d.to && here > d.from - 40 - me.car.speed * 1.6);
    return next && { side: next.side, distance: Math.max(0, next.from - here) };
  }

  view(): RaceView {
    const player = this.drivers[0];
    return {
      course: this.drag ? 'Drag' : this.pointToPoint ? 'Mountain' : undefined,
      out: player.out, crossing: this.seeCrossing(), drop: this.seeDrop(), air: player.car.airTime > .3 ? player.car.airTime : 0,
      trapSpeed: this.trapSpeed, splits: this.splits,
      duel: this.duel, alongside: this.alongside, mode: this.mode, next: this.next,
      close: this.close, traffic: this.mode === 'traffic' ? this.traffic!.cars : undefined, countdown: this.countdown, elapsed: player.finish ?? this.elapsed,
      lap: Math.min(this.laps, player.times.length + 1), laps: this.laps, shortFirst: !!this.venue.finishLead,
      checkpoint: this.wrongWay > .6 ? 'Wrong way' : this.elapsed < this.until ? this.message : player.car.draft > .6 ? 'Slipstream' : '',
      manual: player.car.manual, finished: this.finished, route: this.mode === 'sprint' ? this.sprintRoute : this.drag ? this.dragRoute : this.route, branch: this.venue.branch?.points,
      ahead: this.ahead(), gate: this.mode === 'roam' || this.finished ? undefined : this.drag || player.passed + 1 === this.laps * GATES || (this.mode === 'sprint' && player.passed === 9) ? 'Finish'
        : (player.passed + 1) % GATES ? `Checkpoint ${player.passed % GATES + 1}` : `Lap ${player.times.length + 2}`,
      wrongWay: this.wrongWay > .6,
      bend: this.nextBend(), remaining: Math.max(0, this.gateIndex(this.oneWay ? 10 : this.laps * GATES) - player.progress) * this.stepSize,
      racers: this.order().map(({ car, id, progress, times, finish, out }) => ({
        name: this.field[id].name, kind: this.field[id].kind, x: car.x, z: car.z, yaw: car.yaw, player: id === 0,
        out,
        // Somebody who is out is behind everybody who is not.
        gap: !!out !== !!player.out ? out ? OUT : -OUT : finish !== null && player.finish !== null ? finish - player.finish
          : (player.progress - progress) * this.stepSize / Math.max(14, progress > player.progress ? player.car.speed : car.speed),
        times, finish,
      })),
    };
  }
}

/**
 * Three overlapping circles approximate each hull. The deepest contact gets one impulse, off-centre hits spin the car.
 * Returns how fast the two were coming together, 0 if they did not meet.
 */
function collide(a: Body, b: Body): number {
  const ra = a.reach ?? 1.33, rb = b.reach ?? 1.33, far = ra + rb + 2.4;
  if (Math.abs(a.x - b.x) > far || Math.abs(a.z - b.z) > far || Math.abs(a.deck - b.deck) > 3) return 0;
  // One of them is flying over the other.
  if ((a.lift || b.lift) && Math.abs(a.deck + (a.lift ?? 0) - b.deck - (b.lift ?? 0)) > 1.15) return 0;
  let nx = 0, nz = 0, depth = 0, armA = 0, armB = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const dx = a.x - b.x + i * ra * Math.sin(a.yaw) - j * rb * Math.sin(b.yaw);
    const dz = a.z - b.z + i * ra * Math.cos(a.yaw) - j * rb * Math.cos(b.yaw);
    const distance = Math.hypot(dx, dz);
    if (1.84 - distance > depth) {
      nx = distance ? dx / distance : 1;
      nz = distance ? dz / distance : 0;
      depth = 1.84 - distance;
      armA = i * ra;
      armB = j * rb;
    }
  }
  if (!depth) return 0;
  const ma = a.spec.mass, mb = b.spec.mass, share = mb / (ma + mb);
  a.x += nx * depth * share; a.z += nz * depth * share;
  b.x -= nx * depth * (1 - share); b.z -= nz * depth * (1 - share);
  const closing = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  if (closing <= 0) return .001;
  const impulse = closing * 1.18 * ma * mb / (ma + mb);
  a.vx += nx * impulse / ma; a.vz += nz * impulse / ma;
  b.vx -= nx * impulse / mb; b.vz -= nz * impulse / mb;
  // Turning effect of a push at `arm` metres ahead of the centre, softened so a tap is not a spin.
  const lever = (c: Body, arm: number, sign: number) =>
    clamp(sign * arm * impulse * (nx * Math.cos(c.yaw) - nz * Math.sin(c.yaw)) / c.spec.inertia * .45, -1.4, 1.4);
  a.yawRate += lever(a, armA, 1);
  b.yawRate += lever(b, armB, -1);
  a.lastImpact = Math.max(a.lastImpact, clamp01(closing / 11));
  b.lastImpact = Math.max(b.lastImpact, clamp01(closing / 11));
  a.struck(nx, nz, clamp01(closing / 11), false);
  b.struck(-nx, -nz, clamp01(closing / 11), false);
  return closing;
}
