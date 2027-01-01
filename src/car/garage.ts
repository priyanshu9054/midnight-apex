import type { CarId, CarLook } from './CarModel';
import type { LiveryStyle } from './carTextures';

/** How each model is dressed when nothing else says so. */
export const GARAGE: Record<CarId, CarLook> = {
  r34: { paint: 0xc3c6ca, flake: .8, livery: 'slash', plate: '横浜 330|の|・・34' },
  supra: { paint: 0x07080b, flake: .5, livery: 'wangan', plate: '品川 330|ね|80-02' },
  evo: { paint: 0xffbe00, flake: .1, livery: 'volt', plate: '練馬 302|す|80-08' },
  rx7: { paint: 0xb4141c, flake: .8, livery: 'pinstripe', plate: '多摩 300|ろ|7-13' },
  s15: { paint: 0x6c2bd9, flake: .7, livery: 'drift', plate: '湘南 301|と|15-15' },
  r32: { paint: 0x8e949c, flake: .9, livery: 'rally', plate: '川崎 300|ほ|32-90' },
};

type Spot = [x: number, y: number, z: number];

/**
 * Where the driver sits (as in art/scripts/import_cars.py) and where the other
 * onboard cameras go: over the scuttle and ahead of the nose. +X is the car's left.
 */
export const SEATS: Record<CarId, { driver: Spot; hood: Spot; bumper: Spot; /** The wheel is on the other side from the driver figure. */ leftHand?: true }> = {
  r34: { driver: [-.36, .43, -.10], hood: [0, 1.14, .62], bumper: [0, .52, 2.34] },
  supra: { driver: [-.36, .38, -.02], hood: [0, 1.05, .62], bumper: [0, .52, 2.38], leftHand: true },
  rx7: { driver: [-.33, .36, -.02], hood: [0, .99, .62], bumper: [0, .50, 2.17] },
  evo: { driver: [-.36, .42, 0], hood: [0, 1.25, .80], bumper: [0, .54, 2.32] },
  s15: { driver: [-.35, .38, 0], hood: [0, 1.04, .62], bumper: [0, .50, 2.29] },
  r32: { driver: [-.36, .38, -.04], hood: [0, 1.12, .62], bumper: [0, .52, 2.37] },
};

/** The onboard cameras of one car. */
export function eyesOf(id: CarId): Record<'hood' | 'bumper' | 'cockpit', Spot> {
  const { driver: [x, y, z], hood, bumper, leftHand } = SEATS[id];
  return { hood, bumper, cockpit: [leftHand ? -x : x, y + .62, z - .02] };
}

export interface GarageCar {
  id: CarId; title: string; local: string;
  /** What it is like to drive, in a few words. */
  mood: string;
  /** Measured by `npm run sim`, which fails if these drift from the truth: seconds to 100, km/h, cornering g at 160, degrees in a power slide. */
  zero: number; top: number; grip: number; slide: number;
}

/** The cars on the garage screen, in order. */
export const CARS: GarageCar[] = [
  { id: 'r34', title: 'Skyline R34', local: 'スカイライン', mood: 'Planted, heavy and very fast', zero: 3.2, top: 278, grip: 1.34, slide: 26 },
  { id: 'supra', title: 'Supra RZ', local: 'スープラ', mood: 'Big turbo, happiest at speed', zero: 4.4, top: 273, grip: 1.36, slide: 29 },
  { id: 'rx7', title: 'RX-7', local: 'ロータリー', mood: 'Light, sharp and revs forever', zero: 4.0, top: 268, grip: 1.41, slide: 38 },
  { id: 'evo', title: 'Lancer Evo IX', local: 'エボ', mood: 'Launches hard, holds its line', zero: 3.3, top: 254, grip: 1.36, slide: 22 },
  { id: 's15', title: 'Silvia S15', local: 'シルビア', mood: 'Loves to go sideways', zero: 4.8, top: 255, grip: 1.39, slide: 45 },
  { id: 'r32', title: 'Skyline R32', local: 'スカイライン', mood: 'The old school all-rounder', zero: 3.3, top: 262, grip: 1.33, slide: 26 },
];

export interface Paint { id: string; name: string; paint: number; flake: number }

export const PAINTS: Paint[] = [
  { id: 'silver', name: 'Moon silver', paint: 0xc3c6ca, flake: .8 },
  { id: 'white', name: 'Pearl white', paint: 0xdfe3e8, flake: .3 },
  { id: 'gunmetal', name: 'Gunmetal', paint: 0x8e949c, flake: .9 },
  { id: 'black', name: 'Midnight black', paint: 0x07080b, flake: .5 },
  { id: 'blue', name: 'Bayside blue', paint: 0x0c3fd0, flake: .7 },
  { id: 'sky', name: 'Sky blue', paint: 0x2aa9e8, flake: .4 },
  { id: 'purple', name: 'Neon purple', paint: 0x6c2bd9, flake: .7 },
  { id: 'pink', name: 'Hot pink', paint: 0xff2f86, flake: .4 },
  { id: 'red', name: 'Lantern red', paint: 0xb4141c, flake: .8 },
  { id: 'orange', name: 'Sunset orange', paint: 0xff5a08, flake: .5 },
  { id: 'yellow', name: 'Taxi yellow', paint: 0xffbe00, flake: .1 },
  { id: 'green', name: 'Rice field green', paint: 0x1f8f3c, flake: .6 },
];

export const GRAPHICS: { id: LiveryStyle | 'plain'; name: string }[] = [
  { id: 'plain', name: 'Plain' }, { id: 'slash', name: 'Slash' }, { id: 'wangan', name: 'Wangan' }, { id: 'volt', name: 'Volt' },
  { id: 'drift', name: 'Drift' }, { id: 'rally', name: 'Rally' }, { id: 'pinstripe', name: 'Pinstripe' }, { id: 'split', name: 'Two-tone' },
];

/** What the player chose for one car. */
export interface Dress { paint: string; graphics: LiveryStyle | 'plain' }
export interface Garage { car: CarId; dress: Record<CarId, Dress> }

const STORE = 'midnight-apex.garage';

const standard = (id: CarId): Dress => ({ paint: PAINTS.find(p => p.paint === GARAGE[id].paint)!.id, graphics: GARAGE[id].livery ?? 'plain' });

/** The garage as the player left it. Anything missing or no longer known falls back to how the car came. */
export function recall(): Garage {
  let saved: { car?: unknown; dress?: Record<string, Partial<Dress> | undefined> } = {};
  try { saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') ?? {}; } catch { /* unreadable, or a private window */ }
  const dress = {} as Record<CarId, Dress>;
  for (const { id } of CARS) {
    const own = standard(id), kept = saved.dress?.[id];
    dress[id] = {
      paint: PAINTS.some(p => p.id === kept?.paint) ? kept!.paint! : own.paint,
      graphics: GRAPHICS.some(g => g.id === kept?.graphics) ? kept!.graphics! : own.graphics,
    };
  }
  return { car: CARS.find(c => c.id === saved.car)?.id ?? 'r34', dress };
}

export function remember(garage: Garage): void {
  try { localStorage.setItem(STORE, JSON.stringify(garage)); } catch { /* not worth telling anyone */ }
}

export function lookOf(id: CarId, { paint, graphics }: Dress): CarLook {
  const { paint: colour, flake } = PAINTS.find(p => p.id === paint)!;
  return { ...GARAGE[id], paint: colour, flake, livery: graphics === 'plain' ? undefined : graphics };
}
