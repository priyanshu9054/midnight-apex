import { live, resetTuning, tuning, MS_TO_KMH } from '../config/tuning';

type Unit = 'deg' | 'kmh' | 'raw';

interface FieldMeta {
  unit?: Unit;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
}

/**
 * Only the fields that need a non-obvious range or a friendlier unit.
 * Everything else gets a sensible slider derived from its default.
 */
const META: Record<string, FieldMeta> = {
  'steering.maxAngleLowSpeed': { unit: 'deg', min: 8, max: 48 },
  'steering.maxAngleHighSpeed': { unit: 'deg', min: 1, max: 20 },
  'steering.falloffSpeed': { unit: 'kmh', min: 60, max: 360 },
  'steering.counterSteerBonus': { unit: 'deg', min: 0, max: 25 },
  'steering.attackTime': { min: 0.02, max: 0.6, step: 0.005 },
  'steering.releaseTime': { min: 0.02, max: 0.6, step: 0.005 },
  'engine.maxSpeed': { unit: 'kmh', min: 100, max: 400 },
  'engine.nitroMaxSpeed': { unit: 'kmh', min: 100, max: 440 },
  'engine.reverseMaxSpeed': { unit: 'kmh', min: 10, max: 90 },
  'grip.frontPeakSlip': { unit: 'deg', min: 2, max: 25 },
  'grip.rearPeakSlip': { unit: 'deg', min: 2, max: 25 },
  'grip.lowSpeedBlend': { unit: 'kmh', min: 2, max: 60 },
  'grip.frontFalloff': { min: 0.2, max: 1 },
  'grip.rearFalloff': { min: 0.2, max: 1 },
  'grip.handbrakeRearMul': { min: 0, max: 1 },
  'grip.slideGrip': { min: 0.4, max: 1 },
  'grip.surfaceGrip': { min: 0.3, max: 1.2 },
  'steering.slipLimit': { unit: 'deg', min: 2, max: 20 },
  'steering.slipLimitRear': { unit: 'deg', min: 2, max: 20 },
  'drift.minSpeed': { unit: 'kmh', min: 20, max: 90 },
  'drift.balance': { unit: 'deg', min: 10, max: 60 },
  'drift.sweetFrom': { unit: 'deg', min: 5, max: 50 },
  'drift.sweetTo': { unit: 'deg', min: 20, max: 80 },
  'drift.endAngle': { unit: 'deg', min: 2, max: 20 },
  'drift.minAngle': { unit: 'deg', min: 2, max: 40 },
  'drift.maxAngle': { unit: 'deg', min: 30, max: 110 },
  'body.rollScale': { min: 0, max: 4 },
  'body.pitchScale': { min: 0, max: 4 },
  'camera.fovBase': { min: 40, max: 100, step: 1 },
  'camera.fovMax': { min: 50, max: 120, step: 1 },
  'camera.hoodFovBase': { min: 45, max: 110, step: 1 },
  'camera.hoodFovMax': { min: 55, max: 130, step: 1 },
  'collision.wallFriction': { min: 0, max: 1 },
  'collision.restitution': { min: 0, max: 0.8 },
};

/** Sections that are structural rather than feel, hidden by default. */
const HIDDEN_SECTIONS = new Set(['sim', 'input']);

const CSS = `
#tuner { position:fixed; top:0; right:0; width:364px; height:100vh; z-index:40;
  background:rgba(6,9,18,.95); border-left:1px solid rgba(47,243,255,.22);
  backdrop-filter:blur(8px); overflow-y:auto; display:none;
  font-family:'Rajdhani',system-ui,sans-serif; color:#cfe0f5; padding-bottom:40px; }
#tuner.on { display:block; }
#tuner header { position:sticky; top:0; background:rgba(6,9,18,.98); padding:14px 16px 10px;
  border-bottom:1px solid rgba(47,243,255,.18); z-index:2; }
#tuner header h3 { font-size:15px; letter-spacing:.3em; font-weight:700; color:#2ff3ff;
  text-transform:uppercase; margin-bottom:8px; }
#tuner header .row { display:flex; gap:7px; }
#tuner button { flex:1; background:rgba(47,243,255,.1); border:1px solid rgba(47,243,255,.35);
  color:#aee9ff; font:600 11px/1 'Rajdhani',sans-serif; letter-spacing:.14em; padding:7px 4px;
  cursor:pointer; text-transform:uppercase; }
#tuner button:hover { background:rgba(47,243,255,.22); }
#tuner section { padding:4px 16px 10px; }
#tuner h4 { font-size:11px; letter-spacing:.3em; color:#ff2fa0; text-transform:uppercase;
  margin:14px 0 8px; border-bottom:1px solid rgba(255,47,160,.2); padding-bottom:4px; }
#tuner .f { display:grid; grid-template-columns:1fr auto; align-items:center; gap:2px 8px;
  margin-bottom:7px; }
#tuner .f label { font-size:12px; color:#8fa6c4; letter-spacing:.04em; }
#tuner .f output { font-size:12px; font-variant-numeric:tabular-nums; color:#2ff3ff;
  font-weight:600; min-width:62px; text-align:right; }
#tuner .f input { grid-column:1/3; width:100%; height:3px; accent-color:#2ff3ff;
  background:rgba(120,150,190,.25); appearance:none; border-radius:2px; cursor:pointer; }
#tuner .f input::-webkit-slider-thumb { appearance:none; width:13px; height:13px;
  border-radius:50%; background:#2ff3ff; box-shadow:0 0 8px rgba(47,243,255,.8); cursor:pointer; }
#tuner .note { font-size:11px; color:#5d738f; padding:0 16px; line-height:1.5; }
`;

export class TuningPanel {
  private readonly root: HTMLDivElement;
  private readonly refreshers: (() => void)[] = [];
  private visible = false;

  constructor(private readonly onChange?: () => void) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    this.root = document.createElement('div');
    this.root.id = 'tuner';
    this.root.innerHTML = `
      <header>
        <h3>Handling</h3>
        <div class="row">
          <button data-act="reset">Reset</button>
          <button data-act="copy">Copy values</button>
          <button data-act="close">Close</button>
        </div>
      </header>
      <div class="note">Live values. Edits apply on the next physics step and are not saved.</div>
      <div id="tuner-body"></div>
    `;
    document.body.appendChild(this.root);

    this.root.querySelector('[data-act="reset"]')!.addEventListener('click', () => {
      resetTuning();
      for (const r of this.refreshers) r();
      this.onChange?.();
    });
    this.root.querySelector('[data-act="copy"]')!.addEventListener('click', () => {
      void navigator.clipboard?.writeText(JSON.stringify(live, null, 2));
    });
    this.root.querySelector('[data-act="close"]')!.addEventListener('click', () => this.toggle(false));

    this.build();
  }

  toggle(force?: boolean): boolean {
    this.visible = force ?? !this.visible;
    this.root.classList.toggle('on', this.visible);
    return this.visible;
  }

  private build(): void {
    const body = this.root.querySelector('#tuner-body') as HTMLElement;
    const section = document.createElement('section');
    body.appendChild(section);

    for (const groupName of Object.keys(tuning) as (keyof typeof tuning)[]) {
      if (HIDDEN_SECTIONS.has(groupName)) continue;
      const defaults = tuning[groupName] as Record<string, unknown>;
      const target = live[groupName] as Record<string, number>;

      const heading = document.createElement('h4');
      heading.textContent = String(groupName);
      section.appendChild(heading);

      for (const key of Object.keys(defaults)) {
        const def = defaults[key];
        if (typeof def !== 'number') continue;
        section.appendChild(this.makeField(`${groupName}.${key}`, key, def, target));
      }
    }
  }

  private makeField(
    path: string,
    key: string,
    def: number,
    target: Record<string, number>,
  ): HTMLElement {
    const meta = META[path] ?? {};
    const unit: Unit = meta.unit ?? 'raw';
    const toUi = (v: number) => (unit === 'deg' ? (v * 180) / Math.PI : unit === 'kmh' ? v * MS_TO_KMH : v);
    const fromUi = (v: number) => (unit === 'deg' ? (v * Math.PI) / 180 : unit === 'kmh' ? v / MS_TO_KMH : v);

    const uiDef = toUi(def);
    const min = meta.min ?? (uiDef >= 0 ? 0 : uiDef * 2);
    const max = meta.max ?? (uiDef === 0 ? 1 : Math.abs(uiDef) * 2.5);
    const step = meta.step ?? Math.max((max - min) / 400, 0.001);

    const wrap = document.createElement('div');
    wrap.className = 'f';
    const label = document.createElement('label');
    label.textContent = meta.label ?? humanise(key);
    const out = document.createElement('output');
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);

    const suffix = unit === 'deg' ? '°' : unit === 'kmh' ? ' km/h' : '';
    const refresh = () => {
      const ui = toUi(target[key]);
      input.value = String(ui);
      out.textContent = `${ui.toFixed(decimalsFor(step))}${suffix}`;
    };
    input.addEventListener('input', () => {
      target[key] = fromUi(parseFloat(input.value));
      out.textContent = `${parseFloat(input.value).toFixed(decimalsFor(step))}${suffix}`;
      this.onChange?.();
    });
    refresh();
    this.refreshers.push(refresh);

    wrap.append(label, out, input);
    return wrap;
  }
}

function humanise(key: string): string {
  return key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
}

function decimalsFor(step: number): number {
  if (step >= 1) return 0;
  if (step >= 0.1) return 1;
  if (step >= 0.01) return 2;
  return 3;
}
