/** Centre of the cross-town freeway at the grid and below the port road. */
export const CROSS_TOWN_Z = -175;

// Eased grades meet level concrete at each portal. The long axes of the
// ramps are straight so both edges, traffic and the chase camera agree.
function ramp(value: number, from: number, to: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t*t*(3 - 2*t);
}

export function basement(x: number, z: number): boolean {
  return z > 602 && x > 150;
}

export function riverTunnel(x: number, z: number): boolean {
  return x < -170 && z > 454 && z < 581;
}

/** Bayside ramps meet the flat streets at zero grade. */
function cityHeight(x: number, z: number): number {
  if (z > 325) {
    if (x < -115) return -5.8 * ramp(z, 365, 455) * (1 - ramp(z, 602, 686));
    if (z > 755) return -10.2 * ramp(x, 102, 226);
    // Keep the B1 exit grade east of the downtown streets at the same latitude.
    if (x < 150) return 0;
    if (z > 540) return -5.1 * (1 + ramp(x, 285, 369)) * ramp(z, 550, 633);
    return 9.6 * ramp(x, 242, 376) * (1 - ramp(z, 520, 540));
  }
  if (Math.abs(x - 122) > 17 || Math.abs(z + 108) >= 112) return 0;
  // Climb out of the tunnel, carry the racing line over the cross-town traffic, then drop back to the quay.
  const t = z < -148 ? (z + 220) / 72 : (4 - z) / 152;
  return 4.3 * (1 - Math.cos(Math.PI * t));
}

type Ground = (x: number, z: number, near: number) => number;
let ground: Ground = cityHeight;
let level = 0;
/** Every map brings its own ground. The city's is the default. */
export function useGround(height: Ground): void { ground = height; }

/** Where one road crosses over another, say how high the thing you are about to ask for stands now. */
export function standAt(y: number): void { level = y; }

export function streetHeight(x: number, z: number): number { return ground(x, z, level); }

/** Three uses +Z forward, so a rising road corresponds to negative pitch. */
export function streetPitch(x: number, z: number, yaw: number): number {
  const dx = Math.sin(yaw);
  const dz = Math.cos(yaw);
  return Math.atan2(streetHeight(x-dx,z-dz) - streetHeight(x+dx,z+dz), 2);
}

/**
 * The same two for a camera: averaged over the length of a bus, so that the view glides over what the wheels feel.
 */
export function gentleHeight(x: number, z: number, yaw: number): number {
  const dx = Math.sin(yaw) * 2, dz = Math.cos(yaw) * 2;
  let sum = 0;
  for (let i = -3; i <= 3; i++) sum += streetHeight(x + dx * i, z + dz * i) * (4 - Math.abs(i));
  return sum / 16;
}
export function gentlePitch(x: number, z: number, yaw: number): number {
  const dx = Math.sin(yaw) * 5, dz = Math.cos(yaw) * 5;
  return Math.atan2(gentleHeight(x - dx, z - dz, yaw) - gentleHeight(x + dx, z + dz, yaw), 10);
}

/** Lean of a car standing across a slope. Positive lifts its left side. */
export function streetRoll(x: number, z: number, yaw: number): number {
  const dx = Math.cos(yaw) * .8, dz = -Math.sin(yaw) * .8;
  return Math.atan2(streetHeight(x + dx, z + dz) - streetHeight(x - dx, z - dz), 1.6);
}
