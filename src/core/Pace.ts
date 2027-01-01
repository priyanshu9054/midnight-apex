/**
 * Keeps the frame rate even by trading sharpness for time. It counts late frames rather than averaging them, since a
 * game that alternates between quick and slow frames feels worse than its average, and it remembers what was too
 * much, so that the picture is not resized over and over.
 */

/** A frame longer than this has missed its turn on a 60 Hz screen. */
const LATE = 1 / 48;
const WINDOW = .8, SETTLE = .35;

export class Pace {
  private span = 0;
  private frames = 0;
  private late = 0;
  private quickest = 1;
  private settle = 1;
  private strikes = 0;
  private calm = 0;
  /** Seconds of even running before trying a sharper picture. Far longer each time that turns out to be too much. */
  private patience = 12;
  private sinceRaise = Infinity;
  /** The last scale that ran evenly. */
  private good = 0;
  /** How long to leave things be once fewer pixels have been shown not to help. */
  private rest = 60;
  /** The scale before frames turned uniformly slow, to go back to if fewer pixels do not help. */
  private before = 0;

  constructor(public scale = 1) {}

  /** Call once per frame with the time since the last one. True when the scale has changed. */
  tick(dt: number, floor: number): boolean {
    // A tab switch or a long load says nothing about the graphics card.
    if (dt > .2) return false;
    this.sinceRaise += dt;
    if (this.settle > 0) { this.settle -= dt; return false; }
    this.span += dt; this.frames++;
    if (dt > LATE) this.late++;
    this.quickest = Math.min(this.quickest, dt);
    if (this.span < WINDOW) return false;
    const share = this.late / this.frames, before = this.scale;
    // A raise that fails is taken straight back.
    const overreached = this.good > 0 && this.sinceRaise < 8 && share > .06, uniform = this.quickest > LATE && !overreached;
    this.span = this.frames = this.late = 0;
    this.quickest = 1;

    if (uniform) {
      // Every frame is slow. Either the picture is far too big, or the browser is saving power and nothing will help.
      this.before ||= this.scale;
      if (this.scale > floor) this.scale = Math.max(floor, this.scale * .74);
      else if (this.before > this.scale) { this.scale = this.before; this.before = 0; this.settle = this.rest; this.rest = 600; }
      if (this.scale !== before) { this.settle = Math.max(this.settle, SETTLE); return true; }
      return false;
    }
    this.before = 0;
    this.strikes = share > .06 ? this.strikes + 1 : 0;
    this.calm = share > .015 ? 0 : this.calm + WINDOW;
    // One bad moment is not a trend, unless it is very bad.
    if (overreached) {
      this.scale = this.good;
      this.good = 0;
      this.patience = Math.min(600, this.patience * 4);
    } else if ((this.strikes > 1 || share > .25) && this.scale > floor) {
      this.scale = Math.max(floor, this.scale * (share > .3 ? .8 : .9));
    } else if (this.calm > this.patience && this.scale < 1) {
      this.good = this.scale;
      this.scale = Math.min(1, this.scale * 1.09);
      this.sinceRaise = 0;
    }
    if (this.scale === before) return false;
    this.strikes = this.calm = 0;
    this.settle = SETTLE;
    return true;
  }
}
