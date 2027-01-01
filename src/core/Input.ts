import { live } from '../config/tuning';
import type { DriverInput } from '../car/CarPhysics';
import { clamp01 } from '../util/math';

export type ActionName = 'camera' | 'reset' | 'pause' | 'tuning' | 'mute' | 'manual' | 'upshift' | 'downshift' | 'event' | 'start' | 'song' | 'music' | 'louder' | 'quieter' | 'carLouder' | 'carQuieter' | 'weather' | 'map' | 'menu' | 'garage' | 'chart';

/**
 * Keyboard + gamepad. Raw axes only — the smoothing that gives the steering its
 * feel lives in CarPhysics so it runs on the fixed timestep.
 */
export class Input {
  readonly driver: DriverInput = {
    steer: 0,
    throttle: 0,
    brake: 0,
    handbrake: false,
    nitro: false,
  };

  private readonly keys = new Set<string>();
  private readonly pressed = new Set<ActionName>();
  private padIndex: number | null = null;
  private prevPadButtons: boolean[] = [];

  constructor(private readonly target: HTMLElement | Window = window) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('gamepadconnected', this.onPadConnected);
    window.addEventListener('gamepaddisconnected', this.onPadDisconnected);
    void this.target;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('gamepadconnected', this.onPadConnected);
    window.removeEventListener('gamepaddisconnected', this.onPadDisconnected);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    this.keys.add(e.code);
    switch (e.code) {
      case 'KeyC':
        this.pressed.add('camera');
        break;
      case 'KeyR':
        this.pressed.add('reset');
        break;
      case 'Escape':
        this.pressed.add('pause');
        break;
      case 'Backquote':
        this.pressed.add('tuning');
        e.preventDefault();
        break;
      case 'Enter': this.pressed.add('start'); break;
      case 'KeyB': this.pressed.add('event'); break;
      case 'KeyM': this.pressed.add('manual'); break;
      case 'KeyE': this.pressed.add('upshift'); break;
      case 'KeyQ': this.pressed.add('downshift'); break;
      case 'KeyN': this.pressed.add('song'); break;
      case 'KeyJ': this.pressed.add('music'); break;
      case 'BracketRight': this.pressed.add('louder'); break;
      case 'BracketLeft': this.pressed.add('quieter'); break;
      case 'Equal': this.pressed.add('carLouder'); break;
      case 'Minus': this.pressed.add('carQuieter'); break;
      case 'KeyT': this.pressed.add('weather'); break;
      case 'KeyG': this.pressed.add('map'); break;
      case 'KeyH': this.pressed.add('menu'); break;
      case 'KeyV': this.pressed.add('garage'); break;
      case 'Tab': this.pressed.add('chart'); e.preventDefault(); break;
      case 'KeyF':
        this.pressed.add('mute');
        break;
      case 'Space':
        e.preventDefault();
        break;
    }
  };

  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.code);
  private onBlur = () => this.keys.clear();
  private onPadConnected = (e: GamepadEvent) => {
    this.padIndex = e.gamepad.index;
  };
  private onPadDisconnected = (e: GamepadEvent) => {
    if (this.padIndex === e.gamepad.index) this.padIndex = null;
  };

  /** True once per press. */
  consume(action: ActionName): boolean {
    if (!this.pressed.has(action)) return false;
    this.pressed.delete(action);
    return true;
  }

  private down(...codes: string[]): boolean {
    for (const c of codes) if (this.keys.has(c)) return true;
    return false;
  }

  sample(): DriverInput {
    const d = this.driver;

    // --- keyboard ---
    const left = this.down('KeyA', 'ArrowLeft') ? 1 : 0;
    const right = this.down('KeyD', 'ArrowRight') ? 1 : 0;
    d.steer = left - right; // +1 steers left, matching the physics convention
    d.throttle = this.down('KeyW', 'ArrowUp') ? 1 : 0;
    d.brake = this.down('KeyS', 'ArrowDown') ? 1 : 0;
    d.handbrake = this.down('Space');
    d.nitro = this.down('ShiftLeft', 'ShiftRight');

    // --- gamepad overrides when it is actually being used ---
    const pad = this.pollPad();
    if (pad) {
      const dz = live.input.deadzone;
      const ax = pad.axes[0] ?? 0;
      if (Math.abs(ax) > dz) {
        // Mild expo so small stick movements are precise at speed.
        const scaled = (Math.abs(ax) - dz) / (1 - dz);
        // Stick left is negative; our steer convention is +1 = left.
        d.steer = -Math.sign(ax) * Math.pow(scaled, 1.4);
      }
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > live.input.triggerThreshold) d.throttle = clamp01(rt);
      if (lt > live.input.triggerThreshold) d.brake = clamp01(lt);
      if (pad.buttons[0]?.pressed) d.handbrake = true; // A / cross
      if (pad.buttons[1]?.pressed) d.nitro = true; // B / circle
      if (pad.buttons[2]?.pressed) d.handbrake = true; // X / square

      this.padEdge(pad, 3, 'camera'); // Y / triangle
      this.padEdge(pad, 8, 'reset'); // back / share
      this.padEdge(pad, 9, 'pause'); // start / options
      this.padEdge(pad, 12, 'chart'); // up on the D-pad
    }

    return d;
  }

  private padEdge(pad: Gamepad, index: number, action: ActionName): void {
    const now = pad.buttons[index]?.pressed ?? false;
    if (now && !this.prevPadButtons[index]) this.pressed.add(action);
    this.prevPadButtons[index] = now;
  }

  private pollPad(): Gamepad | null {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    if (this.padIndex !== null) {
      const p = pads[this.padIndex];
      if (p) return p;
    }
    for (const p of pads) {
      if (p && p.connected) {
        this.padIndex = p.index;
        return p;
      }
    }
    return null;
  }
}
