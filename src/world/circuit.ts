import * as THREE from 'three';
import { SegmentField } from './SegmentField';
import { sampleFrames, type Frame } from './roadkit';

export const ROAD_WIDTH = 18;
/** Where the port road's own walls begin and end. */
export const PORT_FROM = 4, PORT_TO = -220;

/**
 * The shape of the district loop and the walls that bound it. Kept apart from
 * the scenery so races can be simulated without drawing anything.
 */
export function buildCircuit() {
  const pts: [number, number][] = [
    [0, -275], [0, -220], [0, -80], [0, 80], [0, 220],
    [0, 275], [8, 305], [31, 328], [61, 336], [91, 328],
    [114, 305], [122, 275], [122, 220], [122, 80], [122, -80],
    [122, -220], [122, -275], [114, -305], [91, -328], [61, -336],
    [31, -328], [8, -305],
  ];
  const curve = new THREE.CatmullRomCurve3(
    pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'catmullrom', 0.5,
  );
  const length = curve.getLength();
  const frames = sampleFrames(curve, Math.max(280, Math.round(length / 4)), true);
  const boulevardEnd = distanceAtZ(frames, 266);

  /**
   * Half the drivable width. Each stretch ends where something solid is drawn: concrete at the
   * grid, the port's parapets, and a guard rail along the kerb everywhere else.
   */
  const { smoothstep } = THREE.MathUtils;
  const portFrom = distanceAtZ(frames, PORT_FROM, true), portTo = distanceAtZ(frames, PORT_TO, true);
  const clearance = (d: number) => 8.75
    - .55 * smoothstep(d, 34, 49) * (1 - smoothstep(d, 103, 118))
    + .40 * smoothstep(d, portFrom - 14, portFrom) * (1 - smoothstep(d, portTo, portTo + 14));

  const collision = new SegmentField();
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < frames.length; i++) {
      const a = frames[i], b = frames[(i + 1) % frames.length];
      const wa = clearance(a.distance) * side, wb = clearance(b.distance) * side;
      collision.addWall(
        a.pos.x + a.right.x * wa, a.pos.z + a.right.z * wa,
        b.pos.x + b.right.x * wb, b.pos.z + b.right.z * wb, a.pos.x, a.pos.z,
      );
    }
  }
  const start = frameAt(frames, 70);
  return {
    curve, length, frames, boulevardEnd, clearance, collision, start, traffic: true,
    spawn: { x: start.pos.x, z: start.pos.z, yaw: Math.atan2(start.tangent.x, start.tangent.z) },
  };
}

export type Circuit = ReturnType<typeof buildCircuit>;

export function frameAt(frames: Frame[], distance: number): Frame {
  for (let i = 0; i < frames.length - 1; i++) if (frames[i + 1].distance >= distance) return frames[i];
  return frames[frames.length - 1];
}

/** The road passes most heights of the map twice: `after` looks on the way back, `before` only as far as that distance. */
export function distanceAtZ(frames: Frame[], z: number, after = false, before = Infinity): number {
  let best = frames[0];
  let bestErr = Infinity;
  for (const f of frames) {
    if (after && f.distance < frames[frames.length - 1].distance * 0.5 || f.distance > before) continue;
    const err = Math.abs(f.pos.z - z);
    if (err < bestErr) { bestErr = err; best = f; }
  }
  return best.distance;
}
