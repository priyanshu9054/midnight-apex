import type { CarId, CarLook } from './CarModel';
import type { LiveryStyle } from './carTextures';
import type { Signature } from './signatures';

/** How each model is dressed when nothing else says so. */
export const GARAGE: Record<CarId, CarLook> = {
  r34: { paint: 0xc3c6ca, flake: .8, livery: 'slash', plate: '横浜 330|の|・・34' },
  supra: { paint: 0xff6a08, flake: .5, livery: 'supra', plate: '品川 330|ね|80-02' },
  evo: { paint: 0xffbe00, flake: .1, livery: 'volt', plate: '練馬 302|す|80-08' },
  rx7: { paint: 0xff6a08, flake: .5, livery: 'rx7', plate: '多摩 300|ろ|7-13' },
  s15: { paint: 0x0c3fd0, flake: .7, livery: 's15', plate: '湘南 301|と|15-15' },
  r32: { paint: 0x8e949c, flake: .9, livery: 'rally', plate: '川崎 300|ほ|32-90' },
  charger: { paint: 0x07080b, flake: .5, plate: '横須賀 100|に|・・70' },
  mustang: { paint: 0x0d4029, flake: .6, livery: 'mustang', plate: '相模 300|ふ|・・67' },
  lykan: { paint: 0xb4141c, flake: .8, plate: '品川 330|や|77-77' },
  daytona: { paint: 0x5c0d18, flake: .6, plate: '横須賀 100|ら|・・69' },
  s2000: { paint: 0xff4a9e, flake: .4, livery: 's2000', plate: '横浜 301|さ|20-00' },
  eclipse: { paint: 0x66cc14, flake: .4, livery: 'eclipse', plate: '沼津 300|つ|・・95' },
};

type Spot = [x: number, y: number, z: number];

/**
 * Where the driver sits (as in art/scripts/import_cars.py) and where the other
 * onboard cameras go: over the scuttle and ahead of the nose. +X is the car's left.
 */
export const SEATS: Record<CarId, { driver: Spot; hood: Spot; bumper: Spot }> = {
  r34: { driver: [-.36, .43, -.10], hood: [0, 1.14, .62], bumper: [0, .52, 2.34] },
  supra: { driver: [.36, .38, -.22], hood: [0, 1.05, .62], bumper: [0, .52, 2.38] },
  rx7: { driver: [-.33, .36, -.02], hood: [0, .99, .62], bumper: [0, .50, 2.17] },
  evo: { driver: [-.36, .42, 0], hood: [0, 1.25, .80], bumper: [0, .54, 2.32] },
  s15: { driver: [-.35, .38, 0], hood: [0, 1.04, .62], bumper: [0, .50, 2.29] },
  r32: { driver: [-.36, .38, -.04], hood: [0, 1.12, .62], bumper: [0, .52, 2.37] },
  charger: { driver: [.40, .47, -.30], hood: [0, 1.60, .80], bumper: [0, .54, 2.56] },
  mustang: { driver: [.38, .41, -.22], hood: [0, 1.14, .80], bumper: [0, .52, 2.36] },
  lykan: { driver: [.37, .30, .28], hood: [0, 1.00, 1.10], bumper: [0, .48, 2.46] },
  daytona: { driver: [.40, .44, -.30], hood: [0, 1.20, .98], bumper: [0, .62, 2.84] },
  s2000: { driver: [.35, .33, -.30], hood: [0, 1.06, .78], bumper: [0, .48, 2.10] },
  eclipse: { driver: [.36, .34, -.22], hood: [0, 1.08, 1.04], bumper: [0, .50, 2.26] },
};

/** Cars with neon of their own under them. The rest glow blue when the player drives them. */
export const NEON: Partial<Record<CarId, number>> = { eclipse: 0x39ff14 };

/** The onboard cameras of one car. */
export function eyesOf(id: CarId): Record<'hood' | 'bumper' | 'cockpit', Spot> {
  const { driver: [x, y, z], hood, bumper } = SEATS[id];
  // Low enough in both Nissans to see all of the dials under the rim of the wheel.
  return { hood, bumper, cockpit: [x, y + (id === 'r34' ? .588 : id === 's15' ? .565 : .62), z - .02] };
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
  { id: 'charger', title: 'Charger R/T', local: 'チャージャー', mood: 'All torque and tyre smoke', zero: 4.4, top: 268, grip: 1.34, slide: 32 },
  { id: 'mustang', title: 'Mustang', local: 'マスタング', mood: 'Loud, loose and quick to forgive', zero: 4.4, top: 261, grip: 1.38, slide: 34 },
  { id: 'lykan', title: 'Lykan', local: 'ライカン', mood: 'Mid-engined, all grip until it is not', zero: 3.8, top: 279, grip: 1.41, slide: 38 },
  { id: 'daytona', title: 'Daytona', local: 'デイトナ', mood: 'Give it a straight and it is gone', zero: 4.3, top: 284, grip: 1.36, slide: 35 },
  { id: 's2000', title: 'S2000', local: 'エスニセン', mood: 'Light, sharp and happiest at nine thousand', zero: 4.2, top: 260, grip: 1.41, slide: 28 },
  { id: 'eclipse', title: 'Eclipse', local: 'エクリプス', mood: 'Wait for the turbo, then hold on', zero: 3.4, top: 267, grip: 1.35, slide: 18 },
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
  { id: 'pink', name: 'Hot pink', paint: 0xff4a9e, flake: .4 },
  { id: 'red', name: 'Lantern red', paint: 0xb4141c, flake: .8 },
  { id: 'burgundy', name: 'Burgundy', paint: 0x5c0d18, flake: .6 },
  { id: 'orange', name: 'Sunset orange', paint: 0xff6a08, flake: .5 },
  { id: 'yellow', name: 'Taxi yellow', paint: 0xffbe00, flake: .1 },
  { id: 'lime', name: 'Lime green', paint: 0x66cc14, flake: .4 },
  { id: 'green', name: 'Rice field green', paint: 0x1f8f3c, flake: .6 },
  { id: 'forest', name: 'Forest green', paint: 0x0d4029, flake: .6 },
];

/** `own` is the set of graphics a car came with. */
export type Graphics = 'plain' | 'own' | Exclude<LiveryStyle, Signature>;

export const GRAPHICS: { id: Graphics; name: string }[] = [
  { id: 'own', name: 'Signature' }, { id: 'plain', name: 'Plain' }, { id: 'slash', name: 'Slash' }, { id: 'wangan', name: 'Wangan' }, { id: 'volt', name: 'Volt' },
  { id: 'drift', name: 'Drift' }, { id: 'rally', name: 'Rally' }, { id: 'pinstripe', name: 'Pinstripe' }, { id: 'split', name: 'Two-tone' },
];

/** The cars that left the shop in one colour have no graphics of their own. */
export const graphicsFor = (id: CarId) => GRAPHICS.filter(g => g.id !== 'own' || GARAGE[id].livery);

/** What the player chose for one car. */
export interface Dress { paint: string; graphics: Graphics }
export interface Garage { car: CarId; dress: Record<CarId, Dress> }

const STORE = 'midnight-apex.garage', VERSION = 2;

const standard = (id: CarId): Dress => ({ paint: PAINTS.find(p => p.paint === GARAGE[id].paint)!.id, graphics: GARAGE[id].livery ? 'own' : 'plain' });

/** How the cars came before they had signatures, as paint and graphics. A garage saved then holds these for every car nobody touched. */
const BEFORE: Partial<Record<CarId, string>> = {
  r34: 'silver slash', supra: 'black wangan', evo: 'yellow volt', rx7: 'red pinstripe', s15: 'purple drift', r32: 'gunmetal rally', charger: 'green pinstripe',
  mustang: 'white rally', lykan: 'gunmetal plain', daytona: 'blue rally', s2000: 'sky wangan', eclipse: 'orange slash',
};

/** The garage as the player left it. Anything missing or no longer known falls back to how the car came. */
export function recall(): Garage {
  let saved: { version?: unknown; car?: unknown; dress?: Record<string, Partial<Dress> | undefined> } = {};
  try { saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') ?? {}; } catch { /* unreadable, or a private window */ }
  const dress = {} as Record<CarId, Dress>;
  for (const { id } of CARS) {
    const own = standard(id), last = saved.dress?.[id];
    const kept = saved.version !== VERSION && `${last?.paint} ${last?.graphics}` === BEFORE[id] ? undefined : last;
    dress[id] = {
      paint: PAINTS.some(p => p.id === kept?.paint) ? kept!.paint! : own.paint,
      graphics: graphicsFor(id).some(g => g.id === kept?.graphics) ? kept!.graphics! : own.graphics,
    };
  }
  return { car: CARS.find(c => c.id === saved.car)?.id ?? 'r34', dress };
}

export function remember(garage: Garage): void {
  try { localStorage.setItem(STORE, JSON.stringify({ version: VERSION, ...garage })); } catch { /* not worth telling anyone */ }
}

export function lookOf(id: CarId, { paint, graphics }: Dress): CarLook {
  const { paint: colour, flake } = PAINTS.find(p => p.id === paint)!;
  return { ...GARAGE[id], paint: colour, flake, livery: graphics === 'plain' ? undefined : graphics === 'own' ? GARAGE[id].livery : graphics };
}
