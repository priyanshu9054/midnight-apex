import { live } from '../config/tuning';
import { clamp01 } from '../util/math';

export interface HudState {
  speedKmh: number;
  rpm: number;
  gear: number;
  nitro: number;
  nitroActive: boolean;
  driftScore: number;
  driftCombo: number;
  drifting: boolean;
  timeSeconds: number;
}

export interface HudDebug {
  fps: number;
  drawCalls: number;
  triangles: number;
  physicsHz: number;
  camera: string;
  carSource: string;
}

const CSS = `
#hud { position:fixed; inset:0; pointer-events:none; z-index:10;
  font-family:'Rajdhani',system-ui,sans-serif; user-select:none; }
#hud .skew { transform:skewX(-12deg); }

#hud .tach-wrap { position:absolute; right:34px; bottom:26px; width:300px; height:176px; }
#hud .tach-wrap svg { position:absolute; left:4px; top:0; width:292px; height:168px; overflow:visible; }
#hud .speed { position:absolute; left:0; right:0; bottom:6px; text-align:center; line-height:0.84; }
#hud .speed .val { font-size:72px; font-weight:700; font-style:italic; letter-spacing:-2px;
  color:#f2fbff; text-shadow:0 0 20px rgba(47,243,255,.5), 0 2px 0 rgba(0,0,0,.7); }
#hud .speed .unit { font-size:12px; font-weight:600; letter-spacing:.44em; color:#6f88ad;
  margin-top:3px; }
#hud .gear { position:absolute; left:-70px; bottom:16px; width:58px; height:58px;
  display:flex; align-items:center; justify-content:center;
  background:linear-gradient(145deg,rgba(18,26,48,.9),rgba(8,10,20,.9));
  border:1px solid rgba(47,243,255,.3); box-shadow:0 0 16px rgba(47,243,255,.14) inset; }
#hud .gear span { font-size:34px; font-weight:700; font-style:italic; color:#2ff3ff;
  transform:skewX(12deg); text-shadow:0 0 12px rgba(47,243,255,.7); }

#hud .nitro { position:absolute; left:28px; bottom:30px; width:280px; }
#hud .nitro .label { font-size:12px; font-weight:700; letter-spacing:.34em; color:#6f88ad;
  margin-bottom:6px; }
#hud .nitro .track { height:17px; background:rgba(8,12,24,.86);
  border:1px solid rgba(120,150,190,.3); position:relative; overflow:hidden; }
#hud .nitro .fill { position:absolute; inset:0; width:0%; transform-origin:left;
  background:linear-gradient(90deg,#1a6fff,#2ff3ff 60%,#b6fbff);
  box-shadow:0 0 16px rgba(47,243,255,.7); transition:none; }
#hud .nitro.hot .fill { background:linear-gradient(90deg,#ff7a1a,#ffd84d); 
  box-shadow:0 0 22px rgba(255,160,48,.85); }
#hud .nitro .ticks { position:absolute; inset:0;
  background:repeating-linear-gradient(90deg,transparent 0 27px,rgba(0,0,0,.55) 27px 29px); }

#hud .drift { position:absolute; left:50%; top:22%; transform:translateX(-50%) skewX(-12deg);
  text-align:center; opacity:0; transition:opacity .18s ease; }
#hud .drift.on { opacity:1; }
#hud .drift .score { font-size:46px; font-weight:700; font-style:italic; color:#ffd84d;
  text-shadow:0 0 24px rgba(255,160,48,.8); line-height:1; }
#hud .drift .combo { font-size:16px; font-weight:700; letter-spacing:.3em; color:#ff2fa0;
  text-shadow:0 0 14px rgba(255,47,160,.7); }

#hud .topleft { position:absolute; left:28px; top:22px; }
#hud .timer { font-size:30px; font-weight:700; font-style:italic; color:#e8f4ff;
  letter-spacing:1px; text-shadow:0 0 14px rgba(47,243,255,.35); }
#hud .timer small { font-size:13px; letter-spacing:.34em; color:#6f88ad; display:block;
  font-style:normal; margin-bottom:2px; }

#hud .debug { position:absolute; right:26px; top:22px; text-align:right; font-size:12px;
  line-height:1.65; letter-spacing:.08em; color:#7f98bb;
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace; }
#hud .debug b { color:#2ff3ff; font-weight:600; }
#hud .hint { position:absolute; left:50%; bottom:18px; transform:translateX(-50%);
  font-size:12px; letter-spacing:.22em; color:#56698a; text-transform:uppercase; }

#hud .paused { position:fixed; inset:0; background:rgba(4,6,13,.78); display:none;
  align-items:center; justify-content:center; flex-direction:column; gap:10px; pointer-events:auto; }
#hud .paused.on { display:flex; }
#hud .paused h2 { font-size:58px; font-style:italic; font-weight:700; letter-spacing:.1em;
  color:#2ff3ff; text-shadow:0 0 30px rgba(47,243,255,.6); }
#hud .paused p { color:#7f98bb; letter-spacing:.24em; font-size:13px; text-transform:uppercase; }
`;

export class HUD {
  private readonly root: HTMLDivElement;
  private readonly speedEl: HTMLElement;
  private readonly gearEl: HTMLElement;
  private readonly nitroEl: HTMLElement;
  private readonly nitroFill: HTMLElement;
  private readonly driftEl: HTMLElement;
  private readonly driftScoreEl: HTMLElement;
  private readonly driftComboEl: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly debugEl: HTMLElement;
  private readonly pausedEl: HTMLElement;
  private readonly needle: SVGPathElement;
  private readonly revArc: SVGCircleElement;

  private lastSpeed = -1;
  private lastGear = -99;
  private lastTime = '';

  constructor(parent: HTMLElement = document.body) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    this.root = document.createElement('div');
    this.root.id = 'hud';
    this.root.innerHTML = `
      <div class="topleft skew">
        <div class="timer"><small>Session</small><span id="hud-timer">0:00.00</span></div>
      </div>
      <div class="debug" id="hud-debug"></div>

      <div class="nitro skew" id="hud-nitro">
        <div class="label">Nitrous</div>
        <div class="track"><div class="fill" id="hud-nitro-fill"></div><div class="ticks"></div></div>
      </div>

      <div class="drift" id="hud-drift">
        <div class="score" id="hud-drift-score">0</div>
        <div class="combo" id="hud-drift-combo">x1.0</div>
      </div>

      <div class="tach-wrap">
        <svg viewBox="0 0 292 168">
          <defs>
            <linearGradient id="revgrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#2ff3ff"/>
              <stop offset="72%" stop-color="#2ff3ff"/>
              <stop offset="86%" stop-color="#ffd84d"/>
              <stop offset="100%" stop-color="#ff2f52"/>
            </linearGradient>
          </defs>
          <circle cx="146" cy="146" r="112" fill="none" stroke="rgba(10,16,30,.85)" stroke-width="15"
                  stroke-dasharray="351.9 703.7" transform="rotate(180 146 146)"/>
          <circle id="hud-rev" cx="146" cy="146" r="112" fill="none" stroke="url(#revgrad)"
                  stroke-width="7" stroke-linecap="butt"
                  stroke-dasharray="0 703.7" transform="rotate(180 146 146)"/>
          <path id="hud-needle" d="M146 146 L34 146" stroke="#ff2fa0" stroke-width="2"
                stroke-linecap="round" opacity=".55"/>
        </svg>
        <div class="gear skew"><span id="hud-gear">N</span></div>
        <div class="speed">
          <div class="val" id="hud-speed">0</div>
          <div class="unit">KM / H</div>
        </div>
      </div>

      <div class="hint">W A S D &nbsp;&middot;&nbsp; SPACE handbrake &nbsp;&middot;&nbsp; SHIFT nitro &nbsp;&middot;&nbsp; C camera &nbsp;&middot;&nbsp; R reset &nbsp;&middot;&nbsp; \` tuning</div>

      <div class="paused" id="hud-paused"><h2>PAUSED</h2><p>Press Esc to resume</p></div>
    `;
    parent.appendChild(this.root);

    const byId = <T extends HTMLElement | SVGElement>(id: string) => this.root.querySelector(`#${id}`) as T;
    this.speedEl = byId('hud-speed');
    this.gearEl = byId('hud-gear');
    this.nitroEl = byId('hud-nitro');
    this.nitroFill = byId('hud-nitro-fill');
    this.driftEl = byId('hud-drift');
    this.driftScoreEl = byId('hud-drift-score');
    this.driftComboEl = byId('hud-drift-combo');
    this.timerEl = byId('hud-timer');
    this.debugEl = byId('hud-debug');
    this.pausedEl = byId('hud-paused');
    this.needle = byId<SVGPathElement>('hud-needle');
    this.revArc = byId<SVGCircleElement>('hud-rev');
  }

  update(s: HudState): void {
    const speed = Math.round(Math.abs(s.speedKmh));
    if (speed !== this.lastSpeed) {
      this.speedEl.textContent = String(speed);
      this.lastSpeed = speed;
    }

    if (s.gear !== this.lastGear) {
      this.gearEl.textContent = s.gear === 0 ? 'R' : s.gear === 1 && speed < 2 ? 'N' : String(s.gear);
      this.lastGear = s.gear;
    }

    // Rev arc spans a 180-degree sweep: circumference * 0.5 = 351.9.
    const revT = clamp01((s.rpm - live.gearbox.idleRpm) / (live.gearbox.maxRpm - live.gearbox.idleRpm));
    this.revArc.setAttribute('stroke-dasharray', `${(revT * 351.9).toFixed(1)} 703.7`);
    const ang = Math.PI - revT * Math.PI;
    this.needle.setAttribute('d', `M146 146 L${(146 - Math.cos(ang) * 112).toFixed(1)} ${(146 - Math.sin(ang) * 112).toFixed(1)}`);

    this.nitroFill.style.width = `${(clamp01(s.nitro / live.nitro.capacity) * 100).toFixed(1)}%`;
    this.nitroEl.classList.toggle('hot', s.nitroActive);

    if (s.drifting) {
      this.driftEl.classList.add('on');
      this.driftScoreEl.textContent = String(Math.round(s.driftScore));
      this.driftComboEl.textContent = `x${s.driftCombo.toFixed(1)}`;
    } else {
      this.driftEl.classList.remove('on');
    }

    const t = formatTime(s.timeSeconds);
    if (t !== this.lastTime) {
      this.timerEl.textContent = t;
      this.lastTime = t;
    }
  }

  setDebug(d: HudDebug): void {
    this.debugEl.innerHTML =
      `<b>${d.fps.toFixed(0)}</b> fps &nbsp; <b>${d.physicsHz}</b> Hz phys<br>` +
      `<b>${d.drawCalls}</b> draw calls<br>` +
      `<b>${(d.triangles / 1000).toFixed(1)}k</b> tris<br>` +
      `${d.camera} cam &nbsp;&middot;&nbsp; ${d.carSource} car`;
  }

  setPaused(paused: boolean): void {
    this.pausedEl.classList.toggle('on', paused);
  }
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}
