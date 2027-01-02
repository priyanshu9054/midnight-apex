import type { CollisionWorld } from '../car/CarPhysics';
import { angleDelta, clamp, clamp01, lerp, moveTowards } from '../util/math';

/** Anything on the road that can be run into. */
export interface Body {
  x: number; z: number; yaw: number;
  vx: number; vz: number; yawRate: number;
  deck: number;
  /** Metres of air under its wheels. */
  readonly lift?: number;
  lastImpact: number;
  readonly spec: { mass: number; inertia: number };
  /** From the middle to the centre of the first and last circle of its hull, metres. 1.33 for the cars of the field. */
  readonly reach?: number;
  struck(nx: number, nz: number, force: number, wall: boolean): void;
}

/** What sort of vehicle it is. The first two are drawn with the models of the field, the others are made for the traffic. */
export const KINDS = ['saloon', 'coupe', 'taxi', 'van', 'truck'] as const;
export type Kind = typeof KINDS[number];
const MAKE: Record<Kind, { mass: number; inertia: number; reach: number }> = {
  saloon: { mass: 1420, inertia: 1950, reach: 1.33 }, coupe: { mass: 1320, inertia: 1750, reach: 1.33 },
  taxi: { mass: 1480, inertia: 2050, reach: 1.33 }, van: { mass: 1700, inertia: 2500, reach: 1.40 }, truck: { mass: 3200, inertia: 6200, reach: 2.05 },
};

/**
 * The four lanes as they are painted, in metres to the left of the centre line. This is Japan: people keep left, so the
 * lanes on the left go the way of the race and those on the right come towards it. Everybody going one way does so at one
 * speed, spaced so that no two are side by side. So there is a way through, and it stays where it was seen, unless
 * somebody has been knocked across it.
 */
const LANES = [{ at: 2.15, way: 1, speed: 16 }, { at: 6.2, way: 1, speed: 16 }, { at: -2.15, way: -1, speed: 14 }, { at: -6.2, way: -1, speed: 14 }] as const;
/** How many go each way, and who is in the slow lane (the one by the kerb). */
const STREAMS = [{ way: 1, count: 14, pattern: [0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1] }, { way: -1, count: 10, pattern: [1, 0, 1, 1, 0, 0, 1, 0, 1, 0] }] as const;

/** Somebody on their way home. Follows a lane until they are hit, then slides, and waits with the hazard lights on. */
export class Civilian implements Body {
  x = 0; z = 0; yaw = 0;
  vx = 0; vz = 0; yawRate = 0;
  readonly deck = 0;
  lastImpact = 0;
  readonly spec: { mass: number; inertia: number };
  readonly reach: number;
  /** Where they were a tick ago, for drawing between two ticks. */
  readonly was = { x: 0, z: 0, yaw: 0 };
  /** Metres round the lap, and metres to the left of the centre line. */
  at = 0;
  lateral = 0;
  speed = 0;
  /** Knocked out of their lane, and for how long. */
  loose = false;
  since = 0;
  /** 0 to 1, for the lamps. */
  braking = 0;
  /** Metres the wheels have turned. */
  rolled = 0;
  /** Seconds since they last used the horn. */
  honked = 99;
  /** Closest the player's flank has come while alongside, and whether the two have touched. */
  near = Infinity;
  touched = false;

  constructor(readonly id: number, readonly kind: Kind, readonly lane: typeof LANES[number]) {
    this.spec = MAKE[kind];
    this.reach = MAKE[kind].reach;
  }
  /** Half the length of the whole vehicle. */
  get half(): number { return this.reach + .92; }
  /** 1 goes the way of the race, -1 comes towards it. */
  get way(): 1 | -1 { return this.lane.way; }
  /** Nothing is dented: the traffic has no bodywork to spare. */
  struck(): void { this.touched = true; }
}

interface Course { route: readonly { x: number; z: number }[]; headings: readonly number[]; /** Metres between two points. */ step: number }
/** A racer, and how far round the lap and how far off the centre line they are. */
export interface Passer { car: Body & { speed: number }; at: number; lateral: number }

/**
 * No traffic this close to the grid while it waits for the start: metres behind the line, ahead of it in our lanes, and
 * ahead of it in theirs. Everybody is held at a red light until the countdown begins, and has got going by green.
 */
const CLEAR = { behind: 45, ours: 85, theirs: 185 };

/** The ordinary cars on the road during a traffic race. Nothing here is random once the race has begun. */
export class Traffic {
  readonly cars: Civilian[] = [];
  readonly length: number;
  private readonly hit = { nx: 0, nz: 0, depth: 0 };
  private readonly spot = { x: 0, z: 0, h: 0 };

  constructor(private readonly course: Course, busy = 1) {
    this.length = course.route.length * course.step;
    // Trucks keep to the slow lanes.
    const fast: Kind[] = ['saloon', 'taxi', 'coupe', 'van', 'saloon'], slow: Kind[] = ['truck', 'taxi', 'van', 'saloon', 'truck', 'coupe'], used = [0, 1];
    for (const { way, count, pattern } of STREAMS) for (let i = 0; i < Math.round(count * busy); i++) {
      const kerb = pattern[i % pattern.length], from = kerb ? slow : fast;
      this.cars.push(new Civilian(this.cars.length, from[used[kerb]++ % from.length], LANES[(way > 0 ? 0 : 2) + kerb]));
    }
    this.reset();
  }

  /** Metres from `from` forward to `to`, the short way round: negative is behind. */
  gap(from: number, to: number): number {
    const d = ((to - from) % this.length + this.length) % this.length;
    return d > this.length / 2 ? d - this.length : d;
  }

  /** Everybody back to where they wait for the countdown. */
  reset(): void {
    for (const { way } of STREAMS) {
      const mine = this.cars.filter(c => c.way === way), from = way > 0 ? CLEAR.ours : CLEAR.theirs, room = this.length - CLEAR.behind - from;
      mine.forEach((c, i) => {
        // Evenly spaced, give or take.
        this.enter(c, from + room * (i + .3 * (i * 7 % 5) / 5) / mine.length, 0);
        c.braking = 1;
      });
    }
  }

  private enter(c: Civilian, at: number, speed: number): void {
    Object.assign(c, { at: this.wrap(at), lateral: c.lane.at, speed, loose: false, since: 0, braking: 0, yawRate: 0, lastImpact: 0, near: Infinity, touched: false, honked: 99 });
    this.follow(c);
    Object.assign(c.was, { x: c.x, z: c.z, yaw: c.yaw });
  }

  private wrap(at: number): number { return (at % this.length + this.length) % this.length; }

  /** A place on the lap, between the points it is made of. */
  private place(at: number, lateral: number) {
    const { route, headings, step } = this.course, n = route.length, f = this.wrap(at) / step, i = Math.floor(f) % n, j = (i + 1) % n, t = f - Math.floor(f);
    const h = headings[i] + angleDelta(headings[i], headings[j]) * t, { spot } = this;
    spot.x = lerp(route[i].x, route[j].x, t) + Math.cos(h) * lateral;
    spot.z = lerp(route[i].z, route[j].z, t) - Math.sin(h) * lateral;
    spot.h = h;
    return spot;
  }

  private follow(c: Civilian): void {
    const p = this.place(c.at, c.lateral);
    c.x = p.x; c.z = p.z; c.yaw = c.way > 0 ? p.h : p.h + Math.PI;
    c.vx = Math.sin(c.yaw) * c.speed; c.vz = Math.cos(c.yaw) * c.speed;
  }

  /** How fast a car comes along the lap. Negative comes towards the race. */
  along(c: Civilian): number {
    if (!c.loose) return c.speed * c.way;
    const h = this.place(c.at, 0).h;
    return c.vx * Math.sin(h) + c.vz * Math.cos(h);
  }

  /** `player` comes first in `racers`. */
  step(dt: number, racers: readonly Passer[], world: CollisionWorld | null): void {
    for (const c of this.cars) {
      Object.assign(c.was, { x: c.x, z: c.z, yaw: c.yaw });
      c.lastImpact = Math.max(0, c.lastImpact - dt * 4);
      c.honked += dt;
      if (c.loose) this.slide(c, dt, racers, world);
      else this.cruise(c, dt, racers);
    }
  }

  private cruise(c: Civilian, dt: number, racers: readonly Passer[]): void {
    let want: number = c.lane.speed;
    // Keep a distance from whoever is in front in the same lane, whether that is a neighbour, a wreck or a racer.
    const mind = (gap: number, lateral: number, speed: number, half: number) => {
      const room = gap * c.way - c.half - half;
      if (room < -2 || room > 46 || Math.abs(lateral - c.lateral) > 1.9) return;
      want = Math.min(want, Math.max(0, speed * c.way + (room - 5) * .55));
    };
    for (const other of this.cars) if (other !== c) mind(this.gap(c.at, other.at), other.lateral, this.along(other), other.half);
    for (const r of racers) mind(this.gap(c.at, r.at), r.lateral, r.car.vx * Math.sin(c.yaw) * c.way + r.car.vz * Math.cos(c.yaw) * c.way, 2.25);
    const before = c.speed;
    c.speed = moveTowards(c.speed, want, dt * (want < c.speed ? 7.5 : 2.2));
    c.braking = moveTowards(c.braking, c.speed < before - .004 ? 1 : 0, dt * 7);
    c.at = this.wrap(c.at + c.speed * c.way * dt);
    c.rolled += c.speed * dt;
    this.follow(c);
  }

  private slide(c: Civilian, dt: number, racers: readonly Passer[], world: CollisionWorld | null): void {
    c.since += dt;
    const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
    // Locked wheels: they stop sooner sideways than along.
    const ahead = moveTowards(c.vx * sin + c.vz * cos, 0, 5.2 * dt), aside = moveTowards(c.vx * cos - c.vz * sin, 0, 9 * dt);
    c.vx = ahead * sin + aside * cos; c.vz = ahead * cos - aside * sin;
    c.speed = Math.hypot(c.vx, c.vz);
    c.yawRate = moveTowards(c.yawRate, 0, (1.2 + Math.abs(c.yawRate) * 1.3) * dt);
    c.x += c.vx * dt; c.z += c.vz * dt; c.yaw += c.yawRate * dt;
    c.rolled += ahead * dt;
    c.braking = 1;
    if (world?.resolve(c.x, c.z, c.yaw, c.half, .92, this.hit)) {
      const { nx, nz, depth } = this.hit, into = c.vx * nx + c.vz * nz;
      c.x += nx * depth; c.z += nz * depth;
      if (into < 0) { c.vx -= nx * into * 1.3; c.vz -= nz * into * 1.3; c.yawRate *= .6; }
    }
    this.locate(c);
    // Somebody tows it away once nobody is left to see it go.
    const [me, ...rest] = racers, past = this.gap(me.at, c.at), far = Math.hypot(me.car.x - c.x, me.car.z - c.z);
    if (c.since > 2.5 && (far > 170 || (past < -38 && far > 38)) && rest.every(r => Math.abs(this.gap(r.at, c.at)) > 30)) this.rejoin(c, racers);
  }

  /** Where a car that is off its lane has got to. */
  private locate(c: Civilian): void {
    const { route, headings, step } = this.course, n = route.length, about = Math.round(c.at / step);
    let best = Infinity, at = about;
    for (let k = about - 6; k <= about + 6; k++) { const p = route[(k % n + n) % n], d = (p.x - c.x) ** 2 + (p.z - c.z) ** 2; if (d < best) { best = d; at = k; } }
    const i = (at % n + n) % n, h = headings[i], dx = c.x - route[i].x, dz = c.z - route[i].z;
    c.lateral = dx * Math.cos(h) - dz * Math.sin(h);
    c.at = this.wrap(i * step + dx * Math.sin(h) + dz * Math.cos(h));
  }

  /** Back into the same lane, as far as possible from the player, with nobody near who goes the same way. */
  private rejoin(c: Civilian, racers: readonly Passer[]): void {
    let best = -1, place = 0;
    for (let at = 0; at < this.length; at += 20) {
      const room = Math.min(...this.cars.filter(o => o !== c && o.way === c.way).map(o => Math.abs(this.gap(at, o.at))), ...racers.slice(1).map(r => Math.abs(this.gap(at, r.at))), 120);
      if (room < 45) continue;
      const score = Math.abs(this.gap(racers[0].at, at)) + room * .5;
      if (score > best) { best = score; place = at; }
    }
    if (best > 320) this.enter(c, place, c.lane.speed);
  }

  /** A car was run into at this many metres a second. Anything more than a brush puts it out of its lane. */
  knocked(c: Civilian, closing: number): void {
    c.touched = true;
    if (closing < 2 || c.loose) return;
    c.loose = true;
    c.since = 0;
  }
}

/** One thing in the way of a driver, as seen from behind the wheel. */
export interface Hazard { /** Metres ahead along the road, middle to middle. */ gap: number; lateral: number; /** Along the road, in the driver's direction. */ speed: number; half: number }

/** How far ahead a driver looks, in seconds. */
const SIGHT = 3.6;

/**
 * Choose where across the road to be: near the line, without wandering, and not where somebody will be when the car gets
 * there. `pace` is how fast they would like to go, `wide` is how far beside their own plan they have been running, as everybody does in a bend. Returns the place, the
 * speed that is safe if even the best place is taken, and the seconds of open road.
 */
export function thread(v: number, pace: number, here: number, holding: number, line: number, limit: number, hazards: readonly Hazard[], berth: number, wide: number): { lane: number; cap: number; clear: number } {
  // What a car really manages from one lane to the next, steering included.
  const sideways = (2.2 + v * .055) * .6;
  let best = Infinity, lane = line, cap = Infinity, clear = SIGHT;
  const consider = (c: number) => {
    let cost = .20 * Math.abs(c - line) + .34 * Math.abs(c - holding), limitTo = Infinity, open = SIGHT;
    for (const h of hazards) {
      const closing = v - h.speed, long = h.half + 2.45;
      let from: number, to: number;
      // Going along behind somebody slower is not open road, however well the speeds match by now. Anywhere they are not is better.
      if (h.gap > 0 && h.gap < 26 && Math.abs(closing) < 3.5 && h.speed > -2 && h.speed < pace - 3) cost += 4 * clamp01(1.3 - Math.abs(c - h.lateral) / berth);
      if (Math.abs(closing) < .6) { if (Math.abs(h.gap) > long) continue; from = 0; to = 2; }
      else { from = (h.gap - long) / closing; to = (h.gap + long) / closing; if (from > to) [from, to] = [to, from]; }
      if (to < 0 || from > SIGHT) continue;
      from = Math.max(0, from);
      // Where the car will be as it draws level, and as it leaves the other behind.
      const a = moveTowards(here, c + wide, sideways * from) - h.lateral, b = moveTowards(here, c + wide, sideways * Math.min(to, SIGHT)) - h.lateral;
      const miss = a * b < 0 ? 0 : Math.min(Math.abs(a), Math.abs(b));
      if (miss > berth) continue;
      cost += 2 + (berth - miss) * 1.5 + 6 * (1 - from / SIGHT);
      if (miss > 1.95) continue;
      open = Math.min(open, from);
      const room = Math.max(0, h.gap - long - 2);
      // Behind somebody, slow to their pace. For somebody coming the other way, buy time to get across.
      if (h.gap > 0) limitTo = Math.min(limitTo, h.speed > -2 ? Math.max(5, h.speed + Math.sqrt(11 * room)) : Math.max(15, Math.sqrt(11 * room)));
    }
    if (cost < best) { best = cost; lane = c; cap = limitTo; clear = open; }
  };
  consider(clamp(line, -limit, limit));
  consider(clamp(holding, -limit, limit));
  const steps = Math.max(2, Math.round(limit * 2 / .8));
  for (let i = 0; i <= steps; i++) consider(-limit + 2 * limit * i / steps);
  return { lane, cap, clear };
}

/** How good a near miss was: 1 at arm's length, more for closer and for somebody coming the other way. */
export const nerve = (clearance: number, oncoming: boolean): number => (1 + .8 * clamp01(1 - clearance / .7)) * (oncoming ? 1.5 : 1);
