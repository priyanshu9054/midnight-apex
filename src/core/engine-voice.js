/**
 * One engine, one cylinder at a time. Every firing stroke sends a pressure pulse
 * down a pair of short delay lines standing in for the headers and the tailpipe;
 * load decides how hard and how rough the pulse is. Runs on the audio thread.
 */
class EngineVoice extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 950, minValue: 0, maxValue: 12000, automationRate: 'k-rate' },
      { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'boost', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'on', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor({ processorOptions: o }) {
    super();
    this.n = o.cylinders;
    this.rough = o.rough;
    this.pipe = new Float32Array(2048);
    this.header = new Float32Array(1024);
    this.at = 0;
    this.pipeLength = Math.round(sampleRate * o.pipe);
    this.headerLength = Math.round(sampleRate * o.pipe * .29);
    this.phase = Math.random();
    this.stroke = 0;
    this.pulse = this.grit = this.low = this.body = this.dc = this.last = this.pop = this.air = 0;
    this.rpm = 950;
    this.load = this.level = 0;
    // No two cylinders are quite alike, which is where the growl comes from.
    this.trim = Array.from({ length: this.n }, (_, i) => 1 + (((i * 7919 + 13) % 17) / 17 - .5) * .34 * this.rough);
    this.port.onmessage = e => { this.pop = Math.max(this.pop, e.data); };
  }

  process(_, [[out]], p) {
    if (p.on[0] < .5 && this.level < .001) return true;
    const rpm = p.rpm[0], load = p.load[0], boost = p.boost[0], on = p.on[0];
    for (let i = 0; i < out.length; i++) {
      this.rpm += (rpm - this.rpm) * .0012;
      this.load += (load - this.load) * .002;
      this.level += (on - this.level) * .0006;
      const noise = Math.random() * 2 - 1;
      this.phase += this.rpm / 120 * this.n / sampleRate;
      if (this.phase >= 1) {
        this.phase -= 1;
        this.stroke = (this.stroke + 1) % this.n;
        const kick = (.30 + .70 * this.load) * this.trim[this.stroke] * (1 + (Math.random() - .5) * .16 * this.rough);
        this.pulse += kick;
        this.grit = kick * (.18 + .55 * this.load + .25 * boost);
      }
      this.pulse *= .9925 - .000001 * this.rpm;
      this.grit *= .9955;
      // Unburnt fuel lighting in the pipe.
      this.pop *= .99935;
      const crack = this.pop > .004 ? this.pop * noise * (Math.random() < .5 ? 1.7 : .4) : 0;
      let x = this.pulse * .8 + this.grit * noise * .62 + crack * 2.4;
      const a = this.header[(this.at - this.headerLength) & 1023], b = this.pipe[(this.at - this.pipeLength) & 2047];
      x -= a * .42 + b * .50;
      this.header[this.at & 1023] = x;
      // The far end of the pipe eats the treble on every bounce.
      this.last += (x - this.last) * (.30 + .28 * this.load);
      this.pipe[this.at & 2047] = this.last;
      this.at++;
      // Open throttle is bright, closed is muffled.
      this.low += (x - this.low) * (.10 + .34 * this.load + .000012 * this.rpm);
      this.body += (this.low - this.body) * .035;
      let y = this.low * .72 + this.body * 1.15;
      this.dc += (y - this.dc) * .0018;
      y = Math.tanh((y - this.dc) * (1.0 + 1.1 * this.load));
      this.air += (noise - this.air) * .22;
      y += this.air * (.015 + .09 * this.load * Math.min(1, this.rpm / 6500));
      out[i] = y * this.level * .5;
    }
    return true;
  }
}
registerProcessor('engine-voice', EngineVoice);
