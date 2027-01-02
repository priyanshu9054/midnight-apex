/** What a rival says out loud after a race. One recording at a time, over the music, which steps back for it. */
export class Spoken {
  private readonly gain: GainNode;
  private source?: AudioBufferSourceNode;
  /** Goes up with everything that is said or cut short, so that a recording which arrives too late is not heard. */
  private turn = 0;
  private from = 0;
  private until = 0;

  constructor(private readonly context: AudioContext, out: AudioNode) {
    this.gain = context.createGain();
    this.gain.connect(out);
  }

  /** Say it in `wait` seconds, or as soon after that as it has loaded. */
  async say(url: string, wait: number): Promise<void> {
    this.hush();
    const turn = this.turn, at = this.context.currentTime + wait;
    try {
      const answer = await fetch(url);
      if (!answer.ok) throw new Error(`${answer.status} ${url}`);
      const buffer = await this.context.decodeAudioData(await answer.arrayBuffer()), start = Math.max(at, this.context.currentTime);
      if (turn !== this.turn || start > at + 4) return;
      const source = this.source = this.context.createBufferSource();
      source.buffer = buffer;
      source.connect(this.gain);
      source.start(start);
      this.from = start - .15;
      this.until = start + buffer.duration;
    } catch (error) { console.warn('[voice]', error); }
  }

  hush(): void {
    this.turn++;
    this.until = 0;
    try { this.source?.stop(); } catch { /* it had not begun */ }
    this.source = undefined;
  }

  /** Share of its loudness left to the music. */
  get under(): number { const t = this.context.currentTime; return t > this.from && t < this.until ? .3 : 1; }

  update(silent: boolean): void { this.gain.gain.setTargetAtTime(silent ? 0 : LOUD, this.context.currentTime, .03); }
}

/** The recordings are all made to the same loudness. This lifts them over the street. */
const LOUD = 1.5;
