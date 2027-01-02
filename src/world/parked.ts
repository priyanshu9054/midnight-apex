import * as THREE from 'three';
import { fleetMaterials, loadCarTemplate, type CarId } from '../car/CarModel';
import { makeRadialGlow, mergeAll } from './roadkit';

type Station = [z: number, halfWidth: number, bottom: number, top: number];

function coachwork(stations: Station[]) {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (const [z, w, bottom, top] of stations) {
    const ring = [
      [-w + .07, bottom], [w - .07, bottom], [w, bottom + .09],
      [w, top - .07], [w - .09, top], [-w + .09, top],
      [-w, top - .07], [-w, bottom + .09],
    ];
    const base = vertices.length / 3;
    for (const [x,y] of ring) vertices.push(x,y,z);
    if (base === 0) continue;
    for (let i = 0; i < 8; i++) {
      const a = base + i;
      const b = base + (i + 1) % 8;
      indices.push(a-8,b-8,b,a-8,b,a);
    }
  }
  const end = vertices.length / 3 - 8;
  for (let i = 1; i < 7; i++) indices.push(0,i+1,i,end,end+i,end+i+1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export interface ParkingSpot {
  x: number; z: number; yaw: number; tint: THREE.Color;
  /** Optional full transform on sloping pullouts. */
  pose?: THREE.Matrix4;
}

/** Two silhouettes share trim, wheels and lamp tooling. Batch each finish across the block. */
export function parkedFleet(spots: ParkingSpot[], wagon: boolean) {
  const group = new THREE.Group();
  if (!spots.length) return group;
  const paint = [coachwork([
    [-2.22,.78,.27,.87], [-2.09,.89,.21,.96], [-1.4,.92,.19,.98],
    [0,.89,.19,.91], [1.35,.92,.19,.88], [2.03,.87,.21,.76], [2.21,.76,.26,.68],
  ])];
  const rear = wagon ? -1.86 : -.94;
  const roof = wagon ? 1.59 : 1.43;
  const glass = [coachwork([
    [wagon ? -2.13 : -1.64,.82,.76,1.01], [rear,.71,.76,roof],
    [.25,.71,.76,roof], [1.09,.81,.72,.9],
  ])];
  const trim: THREE.BufferGeometry[] = [];
  const bright: THREE.BufferGeometry[] = [];
  const lamps: THREE.BufferGeometry[] = [];
  function box(parts: THREE.BufferGeometry[], x: number, y: number, z: number,
    w: number, h: number, d: number, angle = 0) {
    parts.push(new THREE.BoxGeometry(w,h,d).rotateX(angle).translate(x,y,z));
  }
  box(paint,0,roof,(rear+.25)/2,1.32,.047,.25-rear);
  box(trim,0,.37,-2.21,1.57,.11,.062);
  box(trim,0,.46,2.2,.83,.24,.055);
  box(trim,0,.69,-2.22,1.53,.18,.027);
  box(bright,0,.52,-2.226,.39,.145,.023);
  for (const s of [-1,1]) {
    box(lamps,s*.559,.693,-2.239,.402,.104,.03);
    box(bright,s*.58,.568,2.21,.32,.12,.04);
    box(bright,s*.55,.32,-2.221,.16,.061,.083);
    box(trim,s*.73,(roof+.925)/2,-.38,.091,roof-.91,.107);
    box(paint,s*.881,.93,.76,.211,.112,.151);
    box(bright,s*.893,.766,-.21,.025,.035,.151);
    box(trim,s*.899,.235,0,.049,.108,2.36);
    for (const z of [-1.39,1.39]) {
      for (const [parts, radius, width, offset] of [
        [trim,.343,.25,.827], [bright,.222,.025,.955], [trim,.155,.026,.963],
      ] as const) {
        parts.push(new THREE.CylinderGeometry(radius,radius,width,14)
          .rotateZ(Math.PI/2).translate(s*offset,.36,z));
      }
      for (let i = 0; i < 3; i++) {
        box(bright,s*.98,.36,z,.016,.37,.034,i*Math.PI/3);
      }
    }
  }
  const matrices = spots.map(({ x, z, yaw, pose }) =>
    pose ?? new THREE.Matrix4().makeRotationY(yaw).setPosition(x,0,z));
  function batch(parts: THREE.BufferGeometry[], material: THREE.Material) {
    const mesh = new THREE.InstancedMesh(mergeAll(parts)!,material,spots.length);
    matrices.forEach((matrix,i) => mesh.setMatrixAt(i,matrix));
    if (parts === paint) spots.forEach((spot,i) => mesh.setColorAt(i,spot.tint));
    group.add(mesh);
    return mesh;
  }
  batch(paint,new THREE.MeshStandardMaterial({ metalness: .38, roughness: .25 })).castShadow = true;
  batch(glass,new THREE.MeshStandardMaterial({ color: 0x152033, roughness: .11, metalness: .42 }));
  batch(trim,new THREE.MeshStandardMaterial({ color: 0x111217, roughness: .77 }));
  batch(bright,new THREE.MeshStandardMaterial({ color: 0xbcc5d3, metalness: .6, roughness: .29 }));
  batch(lamps,new THREE.MeshBasicMaterial({ color: 0xc3271c }));
  batch([new THREE.PlaneGeometry(3.8,6.5).rotateX(-Math.PI/2).translate(0,.033,0)],
    new THREE.MeshBasicMaterial({ map: makeRadialGlow(), transparent: true, depthWrite: false,
      color: 0x000000, opacity: .94 })).renderOrder = 1;
  return group;
}

const MODELS: CarId[] = ['r32', 's15', 'rx7', 'supra', 'evo'];
/** Beyond this the coarse model is used; beyond `FAR` nothing is drawn. */
const CLOSE = 20, FAR = 170;

/**
 * Parked cars built from the same models as the field, one batch per finish.
 * `update` swaps detail levels as the player goes by.
 */
export async function modelFleet(spots: ParkingSpot[]): Promise<{ group: THREE.Group; update(eye: THREE.Vector3): void }> {
  const templates = await Promise.all(MODELS.map(loadCarTemplate));
  const materials = fleetMaterials();
  const group = new THREE.Group();
  group.name = 'parked_models';
  const batches = new Map<string, THREE.BatchedMesh>();
  const uses: { mesh: THREE.BatchedMesh; id: number; spot: number; near: boolean }[] = [];
  const white = new THREE.Color(1, 1, 1);

  for (const role of Object.keys(materials) as (keyof typeof materials)[]) {
    const shapes: { geometry: THREE.BufferGeometry; model: number; near: boolean; wheel: boolean }[] = [];
    templates.forEach((t, model) => {
      for (const p of t.body[1]) if (p.role === role) shapes.push({ geometry: p.geometry, model, near: true, wheel: false });
      for (const p of t.wheel[1]) if (p.role === role) shapes.push({ geometry: p.geometry, model, near: true, wheel: true });
      for (const p of t.body[2]) if (p.role === role) shapes.push({ geometry: p.geometry, model, near: false, wheel: false });
    });
    if (!shapes.length) continue;
    // Batches need matching attributes; keep only what every shape carries.
    const names = Object.keys(shapes[0].geometry.attributes).filter(n => shapes.every(s => s.geometry.attributes[n]));
    const packed = shapes.map(s => {
      const g = new THREE.BufferGeometry().setIndex(s.geometry.index);
      for (const n of names) g.setAttribute(n, s.geometry.attributes[n]);
      return g;
    });
    const count = shapes.reduce((n, s) => n + spots.filter((_, i) => i % MODELS.length === s.model).length * (s.wheel ? 4 : 1), 0);
    const mesh = new THREE.BatchedMesh(count, packed.reduce((n, g) => n + g.attributes.position.count, 0), packed.reduce((n, g) => n + g.index!.count, 0), materials[role]);
    mesh.sortObjects = false;
    if (role === 'glass' || role === 'lens') mesh.renderOrder = 4;
    const place = new THREE.Matrix4(), hub = new THREE.Matrix4();
    shapes.forEach((shape, k) => {
      const geometry = mesh.addGeometry(packed[k]);
      spots.forEach((spot, i) => {
        if (i % MODELS.length !== shape.model) return;
        const lampsOn = i % 4 === 1;
        const tint = role === 'paint' ? spot.tint : role === 'taillight' || role === 'headlight' ? new THREE.Color().setScalar(lampsOn ? 1 : .05) : white;
        for (let w = 0; w < (shape.wheel ? 4 : 1); w++) {
          const id = mesh.addInstance(geometry);
          if (spot.pose) place.copy(spot.pose);
          else place.makeRotationY(spot.yaw).setPosition(spot.x, .02, spot.z);
          if (shape.wheel) {
            const at = templates[shape.model].hubs[w];
            place.multiply(hub.makeRotationY(at.x < 0 ? Math.PI : 0).setPosition(at));
          }
          mesh.setMatrixAt(id, place);
          mesh.setColorAt(id, tint);
          mesh.setVisibleAt(id, false);
          uses.push({ mesh, id, spot: i, near: shape.near });
        }
      });
    });
    batches.set(role, mesh);
    group.add(mesh);
  }
  const levels = new Int8Array(spots.length).fill(-1);
  return {
    group,
    update(eye) {
      const changed = new Set<number>();
      spots.forEach((s, i) => {
        const d = Math.hypot(s.x - eye.x, s.z - eye.z), level = d < CLOSE ? 1 : d < FAR ? 0 : -1;
        if (level !== levels[i]) { levels[i] = level; changed.add(i); }
      });
      if (changed.size) for (const u of uses) if (changed.has(u.spot)) u.mesh.setVisibleAt(u.id, levels[u.spot] === (u.near ? 1 : 0));
    },
  };
}
