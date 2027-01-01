/** Raised port viaduct. Both transitions meet the flat streets at zero grade. */
function cityHeight(x: number, z: number): number {
  if (Math.abs(x - 122) > 17 || Math.abs(z + 108) >= 112) return 0;
  return 2.25 * (1 + Math.cos((z + 108) * Math.PI / 112));
}

let ground: (x: number, z: number) => number = cityHeight;
/** Every map brings its own ground. The city's is the default. */
export function useGround(height: (x: number, z: number) => number): void { ground = height; }

export function streetHeight(x: number, z: number): number { return ground(x, z); }

/** Three uses +Z forward, so a rising road corresponds to negative pitch. */
export function streetPitch(x: number, z: number, yaw: number): number {
  const dx = Math.sin(yaw);
  const dz = Math.cos(yaw);
  return Math.atan2(streetHeight(x-dx,z-dz) - streetHeight(x+dx,z+dz), 2);
}

/** Lean of a car standing across a slope. Positive lifts its left side. */
export function streetRoll(x: number, z: number, yaw: number): number {
  const dx = Math.cos(yaw) * .8, dz = -Math.sin(yaw) * .8;
  return Math.atan2(streetHeight(x + dx, z + dz) - streetHeight(x - dx, z - dz), 1.6);
}
