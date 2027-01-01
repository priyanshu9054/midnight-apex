import type { CollisionWorld } from '../car/CarPhysics';

interface Segment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Unit normal pointing to the drivable side. */
  nx: number;
  nz: number;
}

const CELL = 24;

/**
 * Static barrier collision as a set of 2D wall segments in a uniform grid.
 *
 * The car is approximated by three overlapping circles along its length. That
 * gives slightly rounded corners, which is exactly what we want — a boxy hull
 * snags on barrier joints, a rounded one slides along them.
 */
export class SegmentField implements CollisionWorld {
  private readonly segments: Segment[] = [];
  private readonly grid = new Map<number, number[]>();
  private built = false;

  addWall(ax: number, az: number, bx: number, bz: number, insideX: number, insideZ: number): void {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 1e-5) return;
    // Normal, flipped so it points toward the drivable side of the wall.
    let nx = -dz / len;
    let nz = dx / len;
    const midX = (ax + bx) * 0.5;
    const midZ = (az + bz) * 0.5;
    if ((insideX - midX) * nx + (insideZ - midZ) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    this.segments.push({ ax, az, bx, bz, nx, nz });
    this.built = false;
  }

  private build(): void {
    this.grid.clear();
    for (let i = 0; i < this.segments.length; i++) {
      const s = this.segments[i];
      const x0 = Math.floor(Math.min(s.ax, s.bx) / CELL);
      const x1 = Math.floor(Math.max(s.ax, s.bx) / CELL);
      const z0 = Math.floor(Math.min(s.az, s.bz) / CELL);
      const z1 = Math.floor(Math.max(s.az, s.bz) / CELL);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const key = cellKey(cx, cz);
          const list = this.grid.get(key);
          if (list) list.push(i);
          else this.grid.set(key, [i]);
        }
      }
    }
    this.built = true;
  }

  get segmentCount(): number {
    return this.segments.length;
  }

  resolve(
    x: number,
    z: number,
    yaw: number,
    halfLength: number,
    halfWidth: number,
    out: { nx: number; nz: number; depth: number },
  ): boolean {
    if (!this.built) this.build();

    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const r = halfWidth;
    const span = halfLength - r;

    let bestDepth = 0;
    let bestNx = 0;
    let bestNz = 0;

    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);

    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gz = cz - 1; gz <= cz + 1; gz++) {
        const list = this.grid.get(cellKey(gx, gz));
        if (!list) continue;
        for (const si of list) {
          const s = this.segments[si];
          for (let c = -1; c <= 1; c++) {
            const px = x + fx * span * c;
            const pz = z + fz * span * c;

            const dx = s.bx - s.ax;
            const dz = s.bz - s.az;
            const l2 = dx * dx + dz * dz;
            let t = ((px - s.ax) * dx + (pz - s.az) * dz) / l2;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const qx = s.ax + dx * t;
            const qz = s.az + dz * t;
            const ox = px - qx;
            const oz = pz - qz;
            const d2 = ox * ox + oz * oz;
            if (d2 >= r * r) continue;

            const d = Math.sqrt(d2);
            const depth = r - d;
            if (depth <= bestDepth) continue;

            bestDepth = depth;
            if (d > 1e-5) {
              // Push out along the contact direction, but never back through
              // the wall: keep the component on the drivable side.
              const sameSide = ox * s.nx + oz * s.nz > 0;
              bestNx = sameSide ? ox / d : s.nx;
              bestNz = sameSide ? oz / d : s.nz;
            } else {
              bestNx = s.nx;
              bestNz = s.nz;
            }
          }
        }
      }
    }

    if (bestDepth <= 0) return false;
    out.nx = bestNx;
    out.nz = bestNz;
    out.depth = bestDepth;
    return true;
  }

  /** Share of the way from a to b before it leaves the drivable side of a wall. */
  sight(ax: number, az: number, bx: number, bz: number): number {
    if (!this.built) this.build();
    const dx = bx - ax, dz = bz - az;
    let free = 1;
    for (let gx = Math.floor(Math.min(ax, bx) / CELL); gx <= Math.floor(Math.max(ax, bx) / CELL); gx++) {
      for (let gz = Math.floor(Math.min(az, bz) / CELL); gz <= Math.floor(Math.max(az, bz) / CELL); gz++) {
        for (const i of this.grid.get(cellKey(gx, gz)) ?? []) {
          const s = this.segments[i];
          // Only the way out counts. Coming back in from behind a wall is always free.
          if (dx * s.nx + dz * s.nz >= 0) continue;
          const ex = s.bx - s.ax, ez = s.bz - s.az, cross = dx * ez - dz * ex;
          if (Math.abs(cross) < 1e-9) continue;
          const t = ((s.ax - ax) * ez - (s.az - az) * ex) / cross, u = ((s.ax - ax) * dz - (s.az - az) * dx) / cross;
          if (t >= 0 && t < free && u >= -.01 && u <= 1.01) free = t;
        }
      }
    }
    return free;
  }
}

function cellKey(cx: number, cz: number): number {
  // Pack two signed cell coordinates into one number.
  return (cx + 4096) * 16384 + (cz + 4096);
}
