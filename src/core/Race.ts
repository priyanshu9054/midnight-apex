import type * as THREE from 'three';
import { CarPhysics, type CollisionWorld, type DriverInput } from '../car/CarPhysics';
import { SPECS } from '../car/specs';
import { live } from '../config/tuning';
import { angleDelta, clamp, clamp01, lerp, moveTowards } from '../util/math';
import type { RaceView } from '../ui/HUD';
import type { Racer, Style } from './roster';

/** What a downpour leaves of a tyre's hold on the city and the docks. Their roads are never dry, so it takes less than it does on the island. */
export const RAIN_GRIP = .93;

/** Metres between the points a lap is measured by. */
const SPACING = 2.47;
const GATES = 12;
/** Sideways and forward offsets from the start line. The player starts fourth. */
const GRID = [[0, 0], [4.7, 4.6], [-4.7, 4.6], [0, 13], [4.6, -6], [-4.6, -6], [0, -12], [4.7, -15]];
/** The clock sits here until someone asks to start; the last three seconds are the lights. */
export const READY = 8;

/** What a race needs to know about the map it is run on. */
export interface Venue {
  /** Share of their usual pace the rivals drive at, for a track that is harder to learn than the others. */
  ease?: number;
  curve: THREE.Curve<THREE.Vector3>;
  spawn: { x: number; z: number; yaw: number };
  clearance(distance: number): number;
  length: number;
  laps?: number;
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
  stuck = 0;
  /** Seconds left of backing away from something, and whether that has been tried since the car last got going. */
  back = 0;
  backed = false;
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
  private seed: number;

  constructor(readonly car: CarPhysics, readonly id: number, readonly style: Style) { this.seed = 9176 + id * 7919; }

  /** Repeatable per driver, so a race can be replayed in a test. */
  random(): number { return (this.seed = (this.seed * 48271) % 2147483647) / 2147483647; }
}

export type RaceEvent = 'go' | 'checkpoint' | 'lap' | 'finish' | 'launch' | 'overtake' | 'overtaken';

export class Race {
  /** Points round the lap, always a whole number per checkpoint. */
  readonly count: number;
  readonly drivers: Entry[];
  readonly route: Point[];
  readonly sprintRoute: Point[];
  /** Things that happened since the game last looked. */
  /** Filled as things happen; whoever shows them empties it. */
  readonly events: RaceEvent[] = [];
  private readonly stepSize: number;
  private readonly ways: Way[];
  /** Where the shortcut leaves the circuit and where it comes back, as places on the lap. */
  private readonly fork?: { from: number; to: number; parts: number };
  private message = '';
  private until = 0;
  private place = 4;
  private wrongWay = 0;
  countdown = READY;
  elapsed = 0;
  mode: 'circuit' | 'sprint' | 'roam' = 'circuit';
  get laps() { return this.mode === 'sprint' ? 1 : this.venue.laps ?? 3; }
  private wrap(index: number) { return (index % this.count + this.count) % this.count; }
  /** Where along the map's own centre line the lap begins. */
  private readonly origin: number;
  get finished() { return this.drivers[0].finish !== null; }
  /** Metres the player has come round the track's own centre line. */
  get along() { return (this.origin + this.wrap(this.drivers[0].progress) * this.stepSize) % this.venue.length; }
  /** Is the player on the shortcut? */
  get onBranch() { return this.drivers[0].way === 1; }
  /** Player's position, 1 to 8. */
  get position() { return this.place; }

  constructor(private readonly venue: Venue, player: CarPhysics, private readonly field: Racer[]) {
    const { curve, spawn: start, clearance, length } = venue;
    this.count = Math.round(length / SPACING / GATES) * GATES;
    this.stepSize = length / this.count;
    const points = curve.getSpacedPoints(this.count).slice(0, this.count);
    const distance = (p: { x: number; z: number }) => (p.x - start.x) ** 2 + (p.z - start.z) ** 2;
    const first = points.indexOf(points.reduce((a, b) => distance(a) < distance(b) ? a : b));
    this.origin = first * this.stepSize;
    this.route = points.slice(first).concat(points.slice(0, first)).map(p => ({ x: p.x, y: p.y, z: p.z }));
    this.route[0] = { x: start.x, y: this.route[0].y, z: start.z };
    this.sprintRoute = this.route.slice(0, this.count * 10 / GATES + 1);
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
    this.drivers = field.map(({ spec, style: s }, i) => i === 0 ? new Entry(player, i, s)
      : new Entry(new CarPhysics(SPECS[spec]), i, { ...s, corner: s.corner * ease, brake: s.brake * ease, power: (s.power ?? 1) * ease }));
    const middles = this.fork ? this.ways.map(way => { const road = { ...way, line: new Float32Array(this.count), curvature: new Float32Array(this.count) }; this.bend(road); return road.curvature; }) : [];
    for (const entry of this.drivers) this.ways.forEach((way, i) => {
      entry.pace[i] = this.planPace(entry, way, way.curvature);
      if (this.fork) entry.middle[i] = this.planPace(entry, way, middles[i]);
    });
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
    const grip = 9.81 * live.grip.surfaceGrip * (spec.frontGrip + spec.rearGrip) / 2 * .86 * corner;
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

  restart(switchMode = false) {
    if (switchMode) this.mode = this.mode !== 'circuit' ? 'circuit' : this.venue.roams ? 'roam' : 'sprint';
    this.countdown = this.mode === 'roam' ? -99 : READY;
    this.elapsed = this.until = this.wrongWay = 0;
    this.place = 4;
    this.events.length = 0;
    this.drivers.forEach((entry, i) => {
      const [lane, offset] = GRID[i];
      entry.progress = offset / this.stepSize;
      entry.lateral = entry.lane = lane;
      entry.times = [];
      entry.passed = entry.lastLap = entry.keep = entry.stuck = entry.back = entry.passTimer = entry.passSide = entry.coverTimer = entry.flick = 0;
      entry.lapse = 1;
      entry.corner = -1;
      entry.finish = null;
      entry.way = 0;
      entry.decided = -1;
      const p = this.route[0], h = this.ways[0].headings[0];
      if (this.venue.levels) entry.car.deck = p.y;
      entry.car.setSpawn(p.x + lane * Math.cos(h) + offset * Math.sin(h), p.z - lane * Math.sin(h) + offset * Math.cos(h), h);
      Object.assign(entry.controls, { steer: 0, throttle: 0, brake: 0, nitro: false, handbrake: false });
    });
  }

  recover(entry = this.drivers[0]) {
    const index = entry.id === 0 && this.mode !== 'roam' ? Math.max(entry.passed * this.count / GATES, Math.floor(entry.progress) - 2) : Math.floor(entry.progress);
    const i = this.wrap(index), way = this.ways[entry.way], angle = way.headings[i];
    // Where something stands in the middle of the road, or the walls are close, not every place will do.
    const spots = way.hole ? [0, 3, -3, 5, -5].filter(x => Math.abs(x) >= way.hole![i] && Math.abs(x) <= way.room[i]) : [0, 3, -3, 5, -5];
    const lane = spots.find(x => this.drivers.every(other => {
      const p = this.at(way, i, x);
      return other === entry || Math.hypot(other.car.x - p.x, other.car.z - p.z) > 4.8;
    })) ?? spots[0];
    if (this.venue.levels) entry.car.deck = way.route[i].y;
    const p = this.at(way, i, lane), charge = entry.car.nitroCharge, score = entry.car.driftScore;
    entry.car.setSpawn(p.x, p.z, angle);
    entry.car.nitroCharge = charge;
    entry.car.driftScore = score;
    entry.progress = index;
    entry.lateral = entry.lane = lane;
    entry.stuck = entry.back = 0;
    entry.backed = false;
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
      this.waitForGreen(dt, input);
      return;
    }
    this.countdown -= dt;
    // The clock stops with the last car, but everyone keeps cruising behind the results.
    if (this.drivers.some(entry => entry.finish === null)) this.elapsed += dt;
    for (const entry of this.drivers) {
      const car = entry.car;
      const drafting = this.drivers.some(other => {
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
      car.step(dt, entry.id || this.finished ? this.drive(entry, dt) : input, world);
    }
    for (let i = 0; i < this.drivers.length; i++) {
      for (let j = i + 1; j < this.drivers.length; j++) collide(this.drivers[i].car, this.drivers[j].car);
    }
    for (const entry of this.drivers) this.measure(entry, dt);
    this.updatePlaces();
  }

  /** Engines turn on the grid; a well-judged throttle at green gives a clean launch. */
  private waitForGreen(dt: number, input: DriverInput): void {
    for (const entry of this.drivers) {
      let throttle = input.throttle;
      if (entry.id) {
        entry.rev -= dt;
        if (entry.rev < -.5 - entry.random() * 1.4) entry.rev = .15 + entry.random() * .5;
        throttle = this.countdown < 1.2 ? .62 : entry.rev > 0 ? .55 + .4 * entry.random() : 0;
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

    // Nobody gets extra grip or power. Drivers push a little harder when behind, and ease off when well ahead: a lot on Easy, hardly at all on Hard.
    const player = this.drivers[0];
    const deficit = clamp((player.progress - entry.progress) * this.stepSize / 160, -1, 1);
    let desired = entry.pace[entry.way][this.wrap(i + Math.round(car.speed * .05))] * entry.lapse * (1 + (deficit > 0 ? style.push ?? .025 : style.wait ?? .025) * deficit);

    // Away from the line a bend is tighter, and at the fork there is no wall on the outside to lean on.
    if (this.fork) {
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
    for (const other of this.drivers) {
      if (other === entry || (other.way !== entry.way && this.inFork(i) && this.inFork(this.wrap(Math.round(other.progress))))) continue;
      let gap = (other.progress - entry.progress) % this.count;
      if (gap > this.count / 2) gap -= this.count; else if (gap < -this.count / 2) gap += this.count;
      gap *= this.stepSize;
      const side = other.lateral - entry.lateral;
      if (Math.abs(gap) < 5.4 && Math.abs(side) < 4.4) {
        // Alongside: leave them a car's width.
        if (side > 0) high = Math.min(high, other.lateral - 2.25); else low = Math.max(low, other.lateral + 2.25);
      } else if (gap > 0 && gap < 11 + Math.max(0, car.speed - other.car.speed) * 1.9 && gap < nearest
        && Math.min(Math.abs(side), Math.abs(other.lateral - entry.lane)) < 2.3) {
        nearest = gap;
        blocker = other;
      } else if (gap < -5 && gap > -18 && other.car.speed > car.speed - .5 && -gap < chase) {
        chase = -gap;
        chaser = other;
      }
    }
    if (blocker) {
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
    } else if (chaser && straight && entry.coverTimer <= 0 && style.defend > .25) {
      // One move to cover, then hold it.
      lane = lerp(lane, clamp(chaser.lateral, -limit, limit), style.defend * .8);
      if (Math.abs(chaser.lateral - entry.lateral) < .5) entry.coverTimer = 3.5;
    }
    if (entry.finish !== null) { desired = Math.min(desired, 21); lane = -limit * .7; }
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
    entry.lane = moveTowards(entry.lane, lane, dt * (2.2 + car.speed * .055));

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
    const hold = 9.81 * live.grip.surfaceGrip * car.traction * (car.spec.frontGrip + car.spec.rearGrip) / 2;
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
    const run = this.runway(i, curvature);
    controls.nitro = run > 95 && car.speed > 22 && over < -3 && loose < .1 && nearest > 14
      && car.nitroCharge > (car.nitroActive ? .02 : style.reserve * (entry.passed > this.laps * GATES - 8 ? 0 : 1) + .12);
    return controls;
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
      const p = route[this.wrap(n)];
      const dist = (p.x - car.x) ** 2 + (p.z - car.z) ** 2;
      if (dist < best) { best = dist; at = n; }
    }
    return { best, at };
  }

  /** Find a car's place along the lap by looking a short way either side of where it was. */
  private locate(entry: Entry): { best: number; angle: number } {
    const { car } = entry;
    const previous = Math.floor(entry.progress);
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
    const { car } = entry, { best, angle } = this.locate(entry), reach = this.venue.reach ?? 13;
    if (this.venue.lost?.(car.x, car.z)) { this.recover(entry); return; }
    const backwards = Math.abs(angleDelta(angle, car.yaw)) > 1.7;
    if (entry.id) {
      // Somebody slow to react to green is not stuck.
      if (this.elapsed < entry.style.reaction + 1.5) entry.stuck = 0;
      else if (entry.back > 0) { entry.back -= dt; entry.stuck = 0; }
      else entry.stuck = car.vLong < 2 || backwards ? entry.stuck + dt : 0;
      if (car.vLong > 8) entry.backed = false;
      // Nose against something: back out once before giving up.
      if (entry.stuck > .7 && !backwards && !entry.backed) { entry.back = 1.3; entry.backed = true; }
      if (entry.stuck > 2.2 || best > (reach + 2) ** 2) { this.recover(entry); return; }
    } else this.wrongWay = backwards && car.vLong > 4 ? this.wrongWay + dt : 0;
    if (entry.finish !== null || best > reach ** 2 || entry.progress < (entry.passed + 1) * this.count / GATES) return;
    entry.passed++;
    let lapDone = false;
    if (entry.passed % GATES === 0 || (this.mode === 'sprint' && entry.passed === 10)) {
      lapDone = true;
      entry.times.push(this.elapsed - entry.lastLap);
      entry.lastLap = this.elapsed;
      if (entry.times.length === this.laps) entry.finish = this.elapsed;
    }
    if (entry.id) return;
    this.events.push(entry.finish !== null ? 'finish' : lapDone ? 'lap' : 'checkpoint');
    this.say(entry.finish !== null ? 'Finish' : lapDone ? (entry.times.length === this.laps - 1 ? 'Final lap' : 'Lap complete')
      : `Checkpoint ${entry.passed % GATES} / ${this.mode === 'sprint' ? 10 : GATES}`, lapDone ? 2 : 1.35);
  }

  private order(): Entry[] {
    return this.drivers.slice().sort((a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || b.progress - a.progress);
  }

  private updatePlaces(): void {
    if (this.finished) return;
    const me = this.drivers[0];
    let place = 1;
    // A small margin stops the position flickering while two cars run level.
    for (const other of this.drivers) {
      if (other === me) continue;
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
    const from = Math.max(0, Math.round(me.progress)), to = this.mode === 'roam' ? from + Math.round(260 / this.stepSize) : Math.round((me.passed + 1) * this.count / GATES);
    const road: Point[] = [];
    for (let i = Math.min(from, to); i <= to; i++) road.push(route[this.wrap(i)]);
    return road;
  }

  view(): RaceView {
    const player = this.drivers[0];
    return {
      mode: this.mode, countdown: this.countdown, elapsed: player.finish ?? this.elapsed,
      lap: Math.min(this.laps, player.times.length + 1), laps: this.laps,
      checkpoint: this.wrongWay > .6 ? 'Wrong way' : this.elapsed < this.until ? this.message : player.car.draft > .6 ? 'Slipstream' : '',
      manual: player.car.manual, finished: this.finished, route: this.mode === 'sprint' ? this.sprintRoute : this.route, branch: this.venue.branch?.points,
      ahead: this.ahead(), gate: this.mode === 'roam' || this.finished ? undefined : player.passed + 1 === this.laps * GATES || (this.mode === 'sprint' && player.passed === 9) ? 'Finish'
        : (player.passed + 1) % GATES ? `Checkpoint ${player.passed % GATES + 1}` : `Lap ${player.times.length + 2}`,
      wrongWay: this.wrongWay > .6,
      bend: this.nextBend(), remaining: Math.max(0, (this.mode === 'sprint' ? this.sprintRoute.length : this.laps * this.count) - player.progress) * this.stepSize,
      racers: this.order().map(({ car, id, progress, times, finish }) => ({
        name: this.field[id].name, x: car.x, z: car.z, yaw: car.yaw, player: id === 0,
        gap: finish !== null && player.finish !== null ? finish - player.finish
          : (player.progress - progress) * this.stepSize / Math.max(14, progress > player.progress ? player.car.speed : car.speed),
        times, finish,
      })),
    };
  }
}

/** Three overlapping circles approximate each hull. The deepest contact gets one impulse, off-centre hits spin the car. */
function collide(a: CarPhysics, b: CarPhysics) {
  if (Math.abs(a.x - b.x) > 5 || Math.abs(a.z - b.z) > 5 || Math.abs(a.deck - b.deck) > 3) return;
  let nx = 0, nz = 0, depth = 0, armA = 0, armB = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const dx = a.x - b.x + 1.33 * (i * Math.sin(a.yaw) - j * Math.sin(b.yaw));
    const dz = a.z - b.z + 1.33 * (i * Math.cos(a.yaw) - j * Math.cos(b.yaw));
    const distance = Math.hypot(dx, dz);
    if (1.84 - distance > depth) {
      nx = distance ? dx / distance : 1;
      nz = distance ? dz / distance : 0;
      depth = 1.84 - distance;
      armA = i * 1.33;
      armB = j * 1.33;
    }
  }
  if (!depth) return;
  const ma = a.spec.mass, mb = b.spec.mass, share = mb / (ma + mb);
  a.x += nx * depth * share; a.z += nz * depth * share;
  b.x -= nx * depth * (1 - share); b.z -= nz * depth * (1 - share);
  const closing = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  if (closing <= 0) return;
  const impulse = closing * 1.18 * ma * mb / (ma + mb);
  a.vx += nx * impulse / ma; a.vz += nz * impulse / ma;
  b.vx -= nx * impulse / mb; b.vz -= nz * impulse / mb;
  // Turning effect of a push at `arm` metres ahead of the centre, softened so a tap is not a spin.
  const lever = (c: CarPhysics, arm: number, sign: number) =>
    clamp(sign * arm * impulse * (nx * Math.cos(c.yaw) - nz * Math.sin(c.yaw)) / c.spec.inertia * .45, -1.4, 1.4);
  a.yawRate += lever(a, armA, 1);
  b.yawRate += lever(b, armB, -1);
  a.lastImpact = Math.max(a.lastImpact, clamp01(closing / 11));
  b.lastImpact = Math.max(b.lastImpact, clamp01(closing / 11));
  a.struck(nx, nz, clamp01(closing / 11), false);
  b.struck(-nx, -nz, clamp01(closing / 11), false);
}
