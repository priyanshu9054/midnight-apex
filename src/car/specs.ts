import type { CarId } from './CarModel';

export type Drivetrain = 'AWD' | 'RWD' | 'FWD';

/**
 * One car on paper. Masses, gear ratios and drive layouts follow the real cars;
 * torque is that of a street tune, and drag is raised so the whole field tops out
 * where a city circuit can use it.
 */
export interface CarSpec {
  id: string;
  name: string;
  model: CarId;
  drive: Drivetrain;
  /** Share of drive torque sent to the rear axle when nothing is slipping. */
  rearSplit: number;
  mass: number;
  inertia: number;
  /** Centre of mass to each axle, metres. */
  frontAxle: number;
  rearAxle: number;
  track: number;
  comHeight: number;
  tyreRadius: number;
  /** Peak friction of each axle on dry tarmac. */
  frontGrip: number;
  rearGrip: number;
  /** [rpm, newton metres] */
  torque: [number, number][];
  idle: number;
  shiftUp: number;
  limiter: number;
  /** Seconds for the turbo to come up, longer is laggier. */
  spool: number;
  gears: number[];
  final: number;
  /** Drag coefficient times frontal area, m². */
  dragArea: number;
  brakeBias: number;
  /** Suspension natural frequency, Hz. */
  ride: number;
  cylinders: number;
}

const r34: CarSpec = {
  id: 'r34', name: 'Skyline GT-R R34', model: 'r34', drive: 'AWD', rearSplit: .74,
  mass: 1560, inertia: 2150, frontAxle: 1.22, rearAxle: 1.445, track: 1.48, comHeight: .46, tyreRadius: .34,
  frontGrip: 1.90, rearGrip: 1.92,
  torque: [[900, 210], [2000, 330], [3000, 500], [3800, 590], [4600, 610], [5600, 590], [6600, 545], [7400, 480], [8200, 390], [8600, 200]],
  idle: 950, shiftUp: 7700, limiter: 8300, spool: .42,
  gears: [3.827, 2.360, 1.685, 1.312, 1.0, .793], final: 4.30, dragArea: 1.11, brakeBias: .60, ride: 2.15, cylinders: 6,
};

const supra: CarSpec = {
  id: 'supra', name: 'Supra RZ', model: 'supra', drive: 'RWD', rearSplit: 1,
  mass: 1510, inertia: 2120, frontAxle: 1.20, rearAxle: 1.35, track: 1.52, comHeight: .45, tyreRadius: .33,
  frontGrip: 1.86, rearGrip: 2.02,
  torque: [[900, 200], [2200, 330], [3200, 520], [4000, 650], [5000, 670], [6000, 630], [6800, 545], [7600, 420], [8000, 220]],
  idle: 850, shiftUp: 7100, limiter: 7700, spool: .62,
  gears: [3.827, 2.360, 1.685, 1.312, 1.0, .793], final: 3.95, dragArea: 1.22, brakeBias: .58, ride: 2.0, cylinders: 6,
};

const rx7: CarSpec = {
  id: 'rx7', name: 'RX-7 Type R', model: 'rx7', drive: 'RWD', rearSplit: 1,
  mass: 1270, inertia: 1640, frontAxle: 1.21, rearAxle: 1.215, track: 1.50, comHeight: .42, tyreRadius: .33,
  frontGrip: 1.98, rearGrip: 2.02,
  torque: [[900, 140], [2200, 250], [3400, 370], [4600, 440], [5800, 460], [7000, 440], [8000, 390], [8800, 270], [9200, 120]],
  idle: 1050, shiftUp: 8400, limiter: 9000, spool: .34,
  gears: [3.483, 2.015, 1.391, 1.0, .762], final: 4.75, dragArea: 1.10, brakeBias: .57, ride: 2.3, cylinders: 4,
};

const evo: CarSpec = {
  id: 'evo', name: 'Lancer Evolution', model: 'evo', drive: 'AWD', rearSplit: .55,
  mass: 1410, inertia: 1900, frontAxle: 1.13, rearAxle: 1.495, track: 1.51, comHeight: .47, tyreRadius: .33,
  frontGrip: 1.94, rearGrip: 1.92,
  torque: [[900, 190], [2200, 380], [3000, 530], [3800, 570], [5000, 545], [6000, 490], [7000, 410], [7600, 310], [8000, 160]],
  idle: 900, shiftUp: 7000, limiter: 7700, spool: .30,
  gears: [2.909, 1.944, 1.434, 1.100, .868, .693], final: 4.90, dragArea: 1.18, brakeBias: .62, ride: 2.35, cylinders: 4,
};

const s15: CarSpec = {
  id: 's15', name: 'Silvia Spec-R', model: 's15', drive: 'RWD', rearSplit: 1,
  mass: 1240, inertia: 1660, frontAxle: 1.14, rearAxle: 1.385, track: 1.48, comHeight: .43, tyreRadius: .325,
  frontGrip: 2.0, rearGrip: 1.94,
  torque: [[900, 160], [2200, 290], [3200, 410], [4400, 450], [5600, 435], [6600, 395], [7400, 330], [7900, 180]],
  idle: 900, shiftUp: 7100, limiter: 7700, spool: .33,
  gears: [3.626, 2.200, 1.541, 1.213, 1.0, .767], final: 4.10, dragArea: 1.06, brakeBias: .58, ride: 2.25, cylinders: 4,
};

const r32: CarSpec = {
  id: 'r32', name: 'Skyline GT-R R32', model: 'r32', drive: 'AWD', rearSplit: .78,
  mass: 1450, inertia: 1960, frontAxle: 1.15, rearAxle: 1.465, track: 1.47, comHeight: .45, tyreRadius: .32,
  frontGrip: 1.88, rearGrip: 1.90,
  torque: [[900, 190], [2000, 290], [3200, 440], [4200, 520], [5400, 520], [6400, 490], [7400, 420], [8100, 310], [8500, 160]],
  idle: 950, shiftUp: 7500, limiter: 8200, spool: .40,
  gears: [3.214, 1.925, 1.302, 1.0, .752], final: 4.55, dragArea: 1.16, brakeBias: .60, ride: 2.1, cylinders: 6,
};

/** Big block and a long nose: pulls from nothing, needs room to stop, and the tail is always an option. */
const charger: CarSpec = {
  id: 'charger', name: 'Charger R/T', model: 'charger', drive: 'RWD', rearSplit: 1,
  mass: 1640, inertia: 2480, frontAxle: 1.43, rearAxle: 1.50, track: 1.56, comHeight: .48, tyreRadius: .337,
  frontGrip: 1.90, rearGrip: 1.92,
  torque: [[800, 470], [1800, 620], [2800, 720], [3800, 750], [4800, 710], [5600, 620], [6300, 480], [6700, 240]],
  idle: 800, shiftUp: 6000, limiter: 6500, spool: .06,
  gears: [2.90, 1.88, 1.34, 1.0, .78], final: 3.55, dragArea: 1.16, brakeBias: .60, ride: 1.85, cylinders: 8,
};

/** Shorter and lighter than the Charger, with a small block that likes to rev. */
const mustang: CarSpec = {
  id: 'mustang', name: 'Mustang Fastback', model: 'mustang', drive: 'RWD', rearSplit: 1,
  mass: 1420, inertia: 1980, frontAxle: 1.30, rearAxle: 1.443, track: 1.60, comHeight: .45, tyreRadius: .325,
  frontGrip: 1.94, rearGrip: 1.95,
  torque: [[850, 360], [2000, 490], [3200, 590], [4300, 620], [5200, 590], [6000, 520], [6700, 410], [7100, 210]],
  idle: 850, shiftUp: 6400, limiter: 6900, spool: .06,
  gears: [2.95, 1.94, 1.38, 1.03, .80], final: 3.70, dragArea: 1.14, brakeBias: .59, ride: 2.05, cylinders: 8,
};

/** Engine behind the seats: the most grip and the least forgiveness. */
const lykan: CarSpec = {
  id: 'lykan', name: 'Lykan HyperSport', model: 'lykan', drive: 'RWD', rearSplit: 1,
  mass: 1440, inertia: 1780, frontAxle: 1.42, rearAxle: 1.205, track: 1.58, comHeight: .40, tyreRadius: .345,
  frontGrip: 1.94, rearGrip: 2.00,
  torque: [[900, 210], [2200, 370], [3200, 560], [4200, 660], [5400, 670], [6400, 630], [7200, 540], [7800, 400], [8200, 200]],
  idle: 950, shiftUp: 7400, limiter: 8000, spool: .48,
  gears: [3.60, 2.24, 1.58, 1.21, .96, .78], final: 4.05, dragArea: 1.25, brakeBias: .56, ride: 2.45, cylinders: 6,
};

/** The Charger with a wind-tunnel nose: heavier still, and nothing on the grid slips through the air like it. */
const daytona: CarSpec = {
  id: 'daytona', name: 'Charger Daytona', model: 'daytona', drive: 'RWD', rearSplit: 1,
  mass: 1690, inertia: 2620, frontAxle: 1.46, rearAxle: 1.512, track: 1.62, comHeight: .48, tyreRadius: .330,
  frontGrip: 1.89, rearGrip: 1.96,
  torque: [[800, 460], [1800, 610], [2800, 710], [3800, 745], [4800, 715], [5600, 630], [6300, 490], [6700, 240]],
  idle: 800, shiftUp: 6000, limiter: 6500, spool: .06,
  gears: [2.80, 1.84, 1.30, .96, .73], final: 3.45, dragArea: 1.0, brakeBias: .60, ride: 1.85, cylinders: 8,
};

/** Light, short and naturally aspirated: no shove until the top of the dial, then it sings. */
const s2000: CarSpec = {
  id: 's2000', name: 'S2000', model: 's2000', drive: 'RWD', rearSplit: 1,
  mass: 1180, inertia: 1480, frontAxle: 1.19, rearAxle: 1.21, track: 1.50, comHeight: .43, tyreRadius: .316,
  frontGrip: 1.99, rearGrip: 2.00,
  torque: [[1000, 155], [2500, 210], [4000, 250], [5500, 280], [6500, 325], [7600, 340], [8400, 322], [9000, 268], [9400, 135]],
  idle: 1000, shiftUp: 8700, limiter: 9200, spool: .07,
  gears: [3.13, 2.05, 1.48, 1.16, .94, .78], final: 4.75, dragArea: 1.02, brakeBias: .58, ride: 2.35, cylinders: 4,
};

/** Four driven wheels and one big turbo: nothing for a moment, then all of it at once. */
const eclipse: CarSpec = {
  id: 'eclipse', name: 'Eclipse', model: 'eclipse', drive: 'AWD', rearSplit: .55,
  mass: 1430, inertia: 1900, frontAxle: 1.11, rearAxle: 1.40, track: 1.50, comHeight: .45, tyreRadius: .342,
  frontGrip: 1.90, rearGrip: 1.89,
  torque: [[900, 150], [2400, 245], [3400, 405], [4300, 505], [5400, 508], [6400, 470], [7200, 395], [7800, 290], [8200, 140]],
  idle: 900, shiftUp: 7300, limiter: 7900, spool: .44,
  gears: [3.083, 1.950, 1.390, 1.040, .820, .670], final: 4.70, dragArea: 1.06, brakeBias: .61, ride: 2.3, cylinders: 4,
};

/** The front-wheel-drive entry: an Evolution shell on a light road-car driveline. */
const lancer: CarSpec = {
  ...evo, id: 'lancer', name: 'Lancer GT', drive: 'FWD', rearSplit: 0,
  mass: 1230, inertia: 1620, frontAxle: 1.02, rearAxle: 1.605, frontGrip: 2.12, rearGrip: 1.98,
  torque: [[900, 170], [2400, 300], [3400, 390], [4600, 410], [5800, 390], [6800, 340], [7500, 250], [8000, 130]],
  spool: .26, dragArea: 1.04, brakeBias: .68, final: 4.55,
};

export const SPECS = { r34, supra, rx7, evo, s15, r32, lancer, charger, mustang, lykan, daytona, s2000, eclipse };
export type SpecId = keyof typeof SPECS;

/** Full-boost torque in newton metres at a given engine speed. */
export function torqueAt(spec: CarSpec, rpm: number): number {
  const t = spec.torque;
  if (rpm <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (rpm <= t[i][0]) {
      const f = (rpm - t[i - 1][0]) / (t[i][0] - t[i - 1][0]);
      return t[i - 1][1] + (t[i][1] - t[i - 1][1]) * f;
    }
  }
  return 0;
}
