/** Raised port viaduct. Both transitions meet the flat streets at zero grade. */
function cityHeight(x: number, z: number): number {
  if (Math.abs(x - 122) > 17 || Math.abs(z + 108) >= 112) return 0;
  return 2.25 * (1 + Math.cos((z + 108) * Math.PI / 112));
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
