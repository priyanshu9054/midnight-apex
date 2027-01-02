/** Check the road profile separately from sim:race, which follows the route in plan view. */
import { buildCircuit } from '../src/world/circuit';
import { basement, riverTunnel, streetHeight } from '../src/world/height';

const { curve, length, frames, boulevardEnd } = buildCircuit();
const end = frames.find(f => f.distance === boulevardEnd)!;
if (Math.abs(end.pos.x) > 3 || end.tangent.z < .9) throw Error('Boulevard ends on the return road');

let lowest = 0, highest = 0, river = false, b2 = false, b1 = false;
const samples = Math.ceil(length * 3);
for (let i = 0; i < samples; i++) {
  const t = i / samples, p = curve.getPointAt(t), forward = curve.getTangentAt(t);
  const h = streetHeight(p.x,p.z);
  lowest = Math.min(lowest,h);
  highest = Math.max(highest,h);
  river ||= riverTunnel(p.x,p.z) && h < -5;
  b2 ||= basement(p.x,p.z) && h < -10;
  b1 ||= basement(p.x,p.z) && p.z < 700 && Math.abs(h+5.1) < .01;

  // A misplaced district boundary can produce a vertical step on just one kerb.
  for (const offset of [0, -9, 9, -13, 13]) {
    const x = p.x + forward.z * offset, z = p.z - forward.x * offset;
    const y = streetHeight(x,z);
    for (const [dx,dz] of [[.25,0],[0,.25]]) {
      const grade = Math.abs(streetHeight(x+dx,z+dz)-y) / .25;
      if (!(grade < .20)) throw Error(`Abrupt grade at ${x}, ${z}`);
    }
  }
}
if (!river || !b2 || !b1 || highest < 9) throw Error('Missing tunnel, parking deck or freight flyover');
console.log(`Bayside ${length.toFixed(0)} m, elevations ${lowest} to +${highest} m. Road and kerb checks passed.`);
