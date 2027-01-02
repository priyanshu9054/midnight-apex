import * as THREE from 'three';
import { JP, makeRoadPaint, makeVending, seeded } from './cityTextures';
import { frameAt, type Circuit } from './circuit';
import type { Spectator } from './Crowd';
import { streetHeight } from './height';
import { crossings } from './expressway';
import { makeRadialGlow, mergeAll } from './roadkit';

const PAVE = .16;

/** Kerbside life: drinks machines, paper lanterns over the street, banner poles and road paint. */
export function buildDressing(circuit: Circuit): THREE.Group {
  const group = new THREE.Group();
  group.name = 'dressing';
  const rng = seeded(5150);
  const { frames, boulevardEnd } = circuit;
  const blocked = (z: number, r: number) => (z > -229 && z < -144) || crossings.some(c => Math.abs(c - z) < r);

  // ---- drinks machines against the shop fronts
  const cabinets: THREE.BufferGeometry[] = [], pools: THREE.BufferGeometry[] = [];
  for (let d = 34; d < boulevardEnd - 20; d += 21 + rng() * 17) {
    const f = frameAt(frames, d), side = rng() < .5 ? -1 : 1;
    if (blocked(f.pos.z, 11)) continue;
    const face = Math.atan2(f.tangent.x, f.tangent.z) + side * Math.PI / 2;
    for (let i = 0, n = 1 + Math.floor(rng() * 3); i < n; i++) {
      const g = new THREE.BoxGeometry(.98, 1.86, .74), uv = g.attributes.uv, cell = Math.floor(rng() * 2);
      for (let k = 0; k < uv.count; k++) {
        if (k >= 16 && k < 20) uv.setXY(k, (cell * 240 + uv.getX(k) * 236) / 512, uv.getY(k));
        else uv.setXY(k, .97, .5);
      }
      const along = i * 1.04, out = 12.45;
      const at = [f.pos.x + f.right.x * side * out + f.tangent.x * along, f.pos.z + f.right.z * side * out + f.tangent.z * along];
      cabinets.push(g.rotateY(face).translate(at[0], PAVE + .93, at[1]));
      pools.push(new THREE.PlaneGeometry(2.6, 3.4).rotateX(-Math.PI / 2).rotateY(face)
        .translate(at[0] - f.right.x * side * 1.3, PAVE + .008, at[1] - f.right.z * side * 1.3));
    }
  }
  const lit = (map: THREE.Texture, gain: number) => new THREE.MeshBasicMaterial({ map, color: new THREE.Color(gain, gain, gain) });
  group.add(new THREE.Mesh(mergeAll(cabinets)!, lit(makeVending(), .95)));
  const pool = new THREE.Mesh(mergeAll(pools)!, new THREE.MeshBasicMaterial({
    map: makeRadialGlow(), color: new THREE.Color(.10, .13, .17), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  pool.renderOrder = 1;
  group.add(pool);

  // ---- lantern strings between the buildings
  const spots: THREE.Vector3[] = [], cable: number[] = [];
  for (const z of [-66, -50, -34, 32, 48, 64, 172, 188, 204]) {
    const x0 = circuitX(circuit, z), high = 8.8 + rng() * 1.2;
    let last: THREE.Vector3 | undefined;
    for (let i = 0; i <= 22; i++) {
      const t = i / 11 - 1, p = new THREE.Vector3(x0 + t * 12.9, high - 1.7 * (1 - t * t), z + t * 1.6);
      if (last) cable.push(...last.toArray(), ...p.toArray());
      last = p;
      if (i % 2) spots.push(p.clone().setY(p.y - .36));
    }
  }
  const lantern = new THREE.SphereGeometry(.27, 12, 9).scale(1, 1.16, 1);
  const shade = new Float32Array(lantern.attributes.position.count * 3);
  for (let i = 0; i < shade.length / 3; i++) {
    const y = lantern.attributes.position.getY(i) / .31, v = Math.abs(y) > .93 ? .02 : .55 + .75 * Math.exp(-((y + .12) ** 2) * 3);
    shade.set([v, v, v], i * 3);
  }
  lantern.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  const lanterns = new THREE.InstancedMesh(lantern, new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.75, .19, .055) }), spots.length);
  const m = new THREE.Matrix4();
  spots.forEach((p, i) => lanterns.setMatrixAt(i, m.makeTranslation(p)));
  group.add(lanterns);
  const wire = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(cable, 3));
  group.add(new THREE.LineSegments(wire, new THREE.LineBasicMaterial({ color: 0x0b0b10 })));

  // ---- tall cloth banners along the kerb
  const cloth: THREE.BufferGeometry[] = [], poles: THREE.BufferGeometry[] = [];
  for (let d = 30; d < 200; d += 11.7) for (const side of [-1, 1]) {
    const f = frameAt(frames, d);
    if (blocked(f.pos.z, 9)) continue;
    const x = f.pos.x + f.right.x * side * 9.62, z = f.pos.z + f.right.z * side * 9.62 + 3.4;
    const cell = Math.floor(rng() * 4), g = new THREE.PlaneGeometry(.62, 2.5, 1, 8), uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) { uv.setX(i, (cell + uv.getX(i)) / 4); p.setZ(i, Math.sin(p.getY(i) * 2.2 + d) * .06 * (p.getX(i) + .31) * 3); }
    cloth.push(g.rotateY(Math.PI + side * .5).translate(x, 2.25, z));
    poles.push(new THREE.CylinderGeometry(.018, .022, 3.6, 5).translate(x + side * .34, 1.95, z));
  }
  group.add(new THREE.Mesh(mergeAll(cloth)!, new THREE.MeshStandardMaterial({
    map: banners(), emissiveMap: banners(), emissive: 0xffffff, emissiveIntensity: .13, side: THREE.DoubleSide, roughness: .9,
  })));
  group.add(new THREE.Mesh(mergeAll(poles)!, new THREE.MeshStandardMaterial({ color: 0x9a9ca2, roughness: .5, metalness: .6 })));

  // ---- the shop sign everyone uses as a landmark, up on the rooftops past the gate
  const { spawn } = circuit;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 4.1), new THREE.MeshBasicMaterial({
    map: rooftopSign(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(2.2, 2.2, 2.2), fog: false,
  }));
  sign.position.set(spawn.x - 18, 19, spawn.z + 82);
  sign.rotation.set(0, Math.PI - .24, .06);
  group.add(sign);

  // ---- lettering before each junction
  const paint: THREE.BufferGeometry[] = [];
  for (const z of crossings) for (const [lane, cell] of [[-5.1, 0], [-1.7, 1], [1.7, 1], [5.1, 0]]) {
    const g = new THREE.PlaneGeometry(1.7, 7.6), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (cell + uv.getX(i)) / 2);
    // Turned so the driver reads it the right way up.
    paint.push(g.rotateX(-Math.PI / 2).rotateY(Math.PI).translate(circuitX(circuit, z) + lane, .034, z - 15));
  }
  const lettering = new THREE.Mesh(mergeAll(paint)!, new THREE.MeshStandardMaterial({
    map: makeRoadPaint(), transparent: true, opacity: .74, depthWrite: false, roughness: .5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  lettering.renderOrder = 1;
  group.add(lettering);
  for (const o of group.children) if (o !== lettering && o !== pool) o.layers.enable(1);
  return group;
}

function circuitX(circuit: Circuit, z: number): number {
  let best = circuit.frames[0];
  for (const f of circuit.frames) if (f.pos.x < 50 && Math.abs(f.pos.z - z) < Math.abs(best.pos.z - z)) best = f;
  return best.pos.x;
}

function rooftopSign(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 436;
  const g = canvas.getContext('2d')!;
  g.font = 'italic 900 300px "Arial Black","Helvetica Neue",Impact,sans-serif';
  g.textAlign = 'center';
  g.lineJoin = 'round';
  for (const [colour, width, blur] of [['#ff1f94', 16, 60], ['#ff2fa0', 11, 24], ['#ffc4e6', 4, 0]] as const) {
    g.strokeStyle = g.shadowColor = colour;
    g.lineWidth = width;
    g.shadowBlur = blur;
    g.strokeText('R34', 500, 292, 860);
    g.beginPath(); g.moveTo(170, 368); g.lineTo(850, 344); g.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

let bannerSheet: THREE.CanvasTexture | undefined;
function banners(): THREE.CanvasTexture {
  if (bannerSheet) return bannerSheet;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const g = canvas.getContext('2d')!;
  [['#c4142a', '#fff3e2', '夜間公道'], ['#10131c', '#ff3d92', '改造車祭'], ['#1554b8', '#f3f8ff', '湾岸会'], ['#f0c22a', '#17120a', '営業中']].forEach(([back, ink, word], i) => {
    g.fillStyle = back;
    g.fillRect(i * 128, 0, 128, 512);
    g.fillStyle = ink;
    g.fillRect(i * 128, 16, 128, 8);
    g.fillRect(i * 128, 488, 128, 8);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const chars = [...word], pitch = 430 / chars.length;
    g.font = `900 ${Math.min(100, pitch * .92)}px ${JP}`;
    chars.forEach((c, k) => g.fillText(c, i * 128 + 64, 256 + (k - (chars.length - 1) / 2) * pitch));
  });
  bannerSheet = new THREE.CanvasTexture(canvas);
  bannerSheet.colorSpace = THREE.SRGBColorSpace;
  bannerSheet.anisotropy = 8;
  return bannerSheet;
}

/** Where people stand: packed at the grid, leaning over the footbridges, and in knots along the pavement. */
export function spectators(circuit: Circuit): Spectator[] {
  const rng = seeded(8080), out: Spectator[] = [];
  const { frames, boulevardEnd, spawn } = circuit;
  const planter = (z: number, side: number) => {
    // Palms stand every 24 m down each side of the avenue.
    const d = z - frames[0].pos.z - 17 - (side < 0 ? 9 : 0);
    return Math.abs(d - Math.round(d / 24) * 24) < 2.5;
  };
  for (const side of [-1, 1]) for (let row = 0; row < 4; row++) for (let z = -18; z < 33; z += .62 + row * .1 + rng() * .3) {
    const x = 9.05 + row * .68 + rng() * .28, at = spawn.z + z;
    // The rows behind thin out, and nobody stands in the flower beds.
    if (row > 1 && (rng() < .3 || planter(at, -side))) continue;
    if (row === 1 && planter(at, -side) && x > 9.7) continue;
    out.push({ x: spawn.x + side * x, y: PAVE + (row > 2 ? .02 : 0), z: at, yaw: -side * Math.PI / 2 + (rng() - .5) * .7, mood: .92 - row * .18 });
  }
  for (const z of [-122, 105]) for (let x = -11; x < 11; x += .5 + rng() * .55) {
    out.push({ x, y: 7.94, z: z - 1.35, yaw: Math.PI, mood: .8 });
    if (rng() < .45) out.push({ x: x + .2, y: 7.94, z: z + 1.35, yaw: 0, mood: .6 });
  }
  for (let d = 112; d < boulevardEnd - 8; d += 6 + rng() * 9) {
    const f = frameAt(frames, d), side = rng() < .5 ? -1 : 1;
    // The pavement narrows into the bends, so people keep to the straight.
    if (Math.abs(f.right.z) > .02 || crossings.some(c => Math.abs(c - f.pos.z) < 8)) continue;
    for (let i = 0, n = 1 + Math.floor(rng() * 5); i < n; i++) {
      const z = f.pos.z + (rng() - .5) * 4.4, x = 9.6 + rng() * 2.4;
      if (planter(z, side) && x > 9.7) continue;
      out.push({ x: f.pos.x + f.right.x * side * x, y: PAVE, z, yaw: Math.atan2(-f.right.x * side, -f.right.z * side) + (rng() - .5) * 1.3, mood: .45 });
    }
  }
  // Crews behind the guardrail on the outside of the garage turn and downtown.
  for (const [x,z] of [[-97,712],[-39,800],[280,820],[365,820],[435,755],[260,687]]) {
    const f = frames.reduce((a,b) => (a.pos.x-x)**2+(a.pos.z-z)**2 < (b.pos.x-x)**2+(b.pos.z-z)**2 ? a : b);
    for(let i=0;i<12;i++) {
      const at=f.pos.clone().addScaledVector(f.right,9.45+rng()*.64).addScaledVector(f.tangent,(i-6)*.68);
      out.push({x:at.x, z:at.z, y:streetHeight(at.x,at.z)+PAVE, yaw:Math.atan2(-f.right.x,-f.right.z)+(rng()-.5)*.68, mood:.78});
    }
  }
  return out;
}
