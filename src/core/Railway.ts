/** Height of the roof of the train, and half its width. */
const ROOF = 4.1, HALF = 1.5;
/** Seconds before the train that the lamps start to flash and the bell to ring, and that the barriers begin to fall and are down. */
const WARNING = 6.2, FALL = 4.8, DOWN = 3.4, RISE = 1.1;

interface Crosser { x: number; z: number; yaw: number; vx: number; vz: number; deck: number; lift: number }

/**
 * A single line over the road with a freight train that comes by every so often. Nothing here draws anything: the race asks it
 * who was in the way, the rivals ask it whether to brake, and the scenery shows what it says.
 */
export class Railway {
  /** Where its nose is, in metres along the line from the middle of the road. */
  head = -1e4;
  /** The same for the train before it, which is still on its way out. */
  leaving = 1e4;
  /** How far down the barriers are, 0 to 1, and which of the two has been driven through. */
  arms = 0;
  readonly broken = [false, false];
  /** The draw of the times. A test puts its own in. */
  luck: () => number = Math.random;
  private clock = 0;
  private comes = Infinity;
  private went = -Infinity;
  private off = false;

  /** `line` passes over the middle of the road in the direction of travel. `zone` is how much of it, each way, belongs to the road. */
  constructor(readonly line: { x: number; z: number; dx: number; dz: number }, readonly zone = 13, readonly length = 104, readonly speed = 20) { this.reset(); }

  /** Seconds the line is taken up by one train. */
  private get passing() { return (this.length + 2 * this.zone) / this.speed; }
  /** Seconds until the nose is at the road. Below zero while the train is on it. */
  get due() { return this.comes - this.clock; }
  /** Seconds until the last wagon is off it. */
  get opens() { return this.due + this.passing; }
  /** Lamps, bell and barriers. */
  get closing() { return this.due < WARNING; }

  /** A previous freight clears the line during the opening shots. It is gone before the race clock starts. */
  departing(countdown: number): number {
    return Number.isFinite(this.leaving) ? this.leaving : this.length + this.zone + 8 - countdown * this.speed;
  }

  /** The first train comes about when the field does. */
  reset(off = false): void {
    this.off = off;
    this.clock = this.arms = 0;
    this.went = -Infinity;
    this.comes = off ? Infinity : 14.5 + 6.5 * this.luck();
    this.broken.fill(false);
    this.move();
  }

  step(dt: number): void {
    this.clock += dt;
    if (this.opens < -.3) { this.went = this.comes; this.comes = this.clock + 15 + 20 * this.luck(); }
    const down = this.due < FALL;
    this.arms = down ? Math.max(this.arms, Math.min(1, (FALL - this.due) / (FALL - DOWN))) : Math.max(0, this.arms - dt / RISE);
    if (!this.arms) this.broken.fill(false);
    this.move();
  }

  private move(): void {
    this.head = this.off ? -1e4 : -this.due * this.speed - this.zone;
    this.leaving = (this.clock - this.went) * this.speed - this.zone;
  }

  /** Bring the next one in so many seconds, unless it is nearly there as it is. */
  call(seconds: number): void {
    if (this.due > Math.max(WARNING + 1, seconds) + 2) this.comes = this.clock + Math.max(WARNING + .5, seconds);
  }

  /** Will the road be taken at any time between so many seconds from now? */
  shut(from: number, to: number): boolean { return to > this.due - 1.1 && from < this.opens + .25; }

  /** Somebody drives into a closed barrier, so many metres from the ramp. True when that breaks it. */
  snap(across: number): boolean {
    const arm = across < 6 ? 0 : 1;
    if (this.arms < .55 || this.broken[arm]) return false;
    return this.broken[arm] = true;
  }

  /** Is this car under the train? One that only noses up to the side of it is pushed back. */
  meets(car: Crosser): boolean {
    const { line, head, length } = this, x = car.x - line.x, z = car.z - line.z, along = x * line.dx + z * line.dz, across = x * line.dz - z * line.dx;
    if (along > head + 3 || along < head - length - 3 || Math.abs(across) > HALF + 2.4 || car.deck + car.lift > ROOF) return false;
    const sin = Math.sin(car.yaw), cos = Math.cos(car.yaw), lies = Math.abs(sin * line.dx + cos * line.dz), turned = Math.abs(sin * line.dz - cos * line.dx);
    const wide = turned * 2.15 + lies * .9, long = lies * 2.15 + turned * .9, side = Math.sign(across) || 1, deep = HALF + wide - Math.abs(across);
    if (deep < 0 || along > head + long || along < head - length - long) return false;
    const into = -(car.vx * line.dz - car.vz * line.dx) * side;
    if (along < head - 2 && deep < 1 && into < 6) {
      car.x += line.dz * side * deep; car.z -= line.dx * side * deep;
      if (into > 0) { car.vx += line.dz * side * into * 1.3; car.vz -= line.dx * side * into * 1.3; }
      return false;
    }
    return true;
  }
}
