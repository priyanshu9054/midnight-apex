import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loftBody, type Station } from './geometry/loft';
import { buildWheel } from './geometry/wheel';
import { makeFlakeNormal, makeGlowSprite } from './geometry/textures';
import { live } from '../config/tuning';

export interface CarMaterials {
  paint: THREE.MeshPhysicalMaterial;
  accent: THREE.MeshPhysicalMaterial;
  glass: THREE.MeshPhysicalMaterial;
  carbon: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
  disc: THREE.MeshStandardMaterial;
  caliper: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  headlight: THREE.MeshStandardMaterial;
  taillight: THREE.MeshStandardMaterial;
  interior: THREE.MeshStandardMaterial;
  underglow: THREE.MeshBasicMaterial;
}

export interface CarRig {
  root: THREE.Group;
  body: THREE.Group;
  wheels: Record<'wheel_FL' | 'wheel_FR' | 'wheel_RL' | 'wheel_RR', THREE.Object3D>;
  markers: {
    exhaust_L: THREE.Object3D;
    exhaust_R: THREE.Object3D;
    headlight_L: THREE.Object3D;
    headlight_R: THREE.Object3D;
    underglow: THREE.Object3D;
  };
  materials: CarMaterials;
  /** Nodes whose emissive intensity tracks the brake pedal. */
  brakeLights: THREE.MeshStandardMaterial;
  dispose(): void;
}

const TYRE_RADIUS = 0.34;

// Spec palette: platinum silver body, cyan underglow, deep blue accent.
export function createCarMaterials(paintColor = 0xd3d3d3, underglowColor = 0x00a8ff): CarMaterials {
  const flake = makeFlakeNormal(256);

  return {
    paint: new THREE.MeshPhysicalMaterial({
      color: paintColor,
      metalness: 0.32,
      roughness: 0.21,
      clearcoat: 1,
      clearcoatRoughness: 0.045,
      normalMap: flake,
      normalScale: new THREE.Vector2(0.11, 0.11),
      envMapIntensity: 2.0,
    }),
    accent: new THREE.MeshPhysicalMaterial({
      color: 0x0055ff,
      metalness: 0.55,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.4,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x070b14,
      metalness: 0.1,
      roughness: 0.05,
      transparent: true,
      opacity: 0.84,
      clearcoat: 1,
      envMapIntensity: 1.5,
    }),
    carbon: new THREE.MeshStandardMaterial({ color: 0x14161c, metalness: 0.5, roughness: 0.36 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x15171c, metalness: 0.0, roughness: 0.72 }),
    rim: new THREE.MeshStandardMaterial({ color: 0xa8b0bd, metalness: 0.78, roughness: 0.34 }),
    disc: new THREE.MeshStandardMaterial({ color: 0x42464d, metalness: 0.9, roughness: 0.45 }),
    caliper: new THREE.MeshStandardMaterial({
      color: 0xc01a32,
      metalness: 0.25,
      roughness: 0.45,
    }),
    chrome: new THREE.MeshStandardMaterial({ color: 0x8b93a1, metalness: 0.9, roughness: 0.22 }),
    headlight: new THREE.MeshStandardMaterial({
      color: 0xdff1ff,
      emissive: 0xcfe8ff,
      emissiveIntensity: 2.1,
      metalness: 0.2,
      roughness: 0.1,
    }),
    taillight: new THREE.MeshStandardMaterial({
      color: 0x3a0309,
      emissive: 0xff1430,
      emissiveIntensity: 1.1,
      metalness: 0.2,
      roughness: 0.25,
    }),
    interior: new THREE.MeshStandardMaterial({ color: 0x0d1016, metalness: 0.1, roughness: 0.82 }),
    underglow: new THREE.MeshBasicMaterial({
      color: underglowColor,
      map: makeGlowSprite(),
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  };
}

/**
 * A low, wide widebody coupe built entirely in code: lofted bodywork, a
 * fastback greenhouse with real glass, flared arches, splitter, skirts,
 * diffuser and a swan-neck wing.
 *
 * Used when public/models/car.glb is absent. It follows exactly the same node
 * contract as the GLB, so nothing downstream has to care which one is loaded.
 */
export function buildProceduralCar(materials: CarMaterials): CarRig {
  const root = new THREE.Group();
  root.name = 'car_root';
  const body = new THREE.Group();
  body.name = 'body';
  root.add(body);

  const batch = new Batcher();

  // ---------------------------------------------------------------- bodywork
  const lower: Station[] = [
    { z: -2.26, yBottom: 0.34, yTop: 0.78, width: 0.74, topTaper: 0.82, bottomTaper: 0.8, squareness: 4.5 },
    { z: -2.08, yBottom: 0.25, yTop: 0.93, width: 0.93, topTaper: 0.9, bottomTaper: 0.84, squareness: 4.6 },
    { z: -1.72, yBottom: 0.2, yTop: 1.02, width: 1.0, topTaper: 0.9, bottomTaper: 0.86, squareness: 5.0 },
    // The arch stations stay wide while the doors pull in, so the car gets a
    // waist and the flares actually read as flares.
    { z: -1.42, yBottom: 0.18, yTop: 1.06, width: 1.055, topTaper: 0.88, bottomTaper: 0.9, squareness: 5.2 },
    { z: -1.1, yBottom: 0.18, yTop: 1.07, width: 1.02, topTaper: 0.88, bottomTaper: 0.88, squareness: 5.1 },
    { z: -0.7, yBottom: 0.17, yTop: 1.07, width: 0.95, topTaper: 0.87, bottomTaper: 0.84, squareness: 5.0 },
    { z: 0.0, yBottom: 0.16, yTop: 1.05, width: 0.925, topTaper: 0.86, bottomTaper: 0.83, squareness: 4.8 },
    { z: 0.62, yBottom: 0.16, yTop: 1.02, width: 0.945, topTaper: 0.87, bottomTaper: 0.84, squareness: 4.8 },
    { z: 1.0, yBottom: 0.17, yTop: 0.99, width: 1.0, topTaper: 0.88, bottomTaper: 0.88, squareness: 4.9 },
    { z: 1.32, yBottom: 0.17, yTop: 0.95, width: 1.05, topTaper: 0.9, bottomTaper: 0.9, squareness: 5.0 },
    { z: 1.72, yBottom: 0.19, yTop: 0.86, width: 1.0, topTaper: 0.9, bottomTaper: 0.88, squareness: 4.6 },
    { z: 2.04, yBottom: 0.22, yTop: 0.76, width: 0.9, topTaper: 0.88, bottomTaper: 0.82, squareness: 4.2 },
    { z: 2.26, yBottom: 0.3, yTop: 0.64, width: 0.7, topTaper: 0.82, bottomTaper: 0.76, squareness: 3.8 },
  ];
  batch.add(loftBody(lower, { segments: 44 }), 'paint');

  // Fastback greenhouse. The top band of the shell is painted roof, the rest
  // is glass, so windscreen, side glass and rear screen come out of one loft.
  const cabin: Station[] = [
    { z: -1.42, yBottom: 0.9, yTop: 1.0, width: 0.6, topTaper: 0.9, squareness: 4 },
    { z: -1.05, yBottom: 0.9, yTop: 1.16, width: 0.72, topTaper: 0.86, squareness: 4.4 },
    { z: -0.62, yBottom: 0.9, yTop: 1.29, width: 0.79, topTaper: 0.8, squareness: 4.8 },
    { z: -0.1, yBottom: 0.9, yTop: 1.345, width: 0.81, topTaper: 0.78, squareness: 5 },
    { z: 0.34, yBottom: 0.9, yTop: 1.335, width: 0.81, topTaper: 0.78, squareness: 5 },
    { z: 0.72, yBottom: 0.9, yTop: 1.2, width: 0.82, topTaper: 0.82, squareness: 4.6 },
    { z: 1.0, yBottom: 0.9, yTop: 1.0, width: 0.8, topTaper: 0.9, squareness: 4 },
  ];
  const cabinGeo = loftBody(cabin, {
    segments: 44,
    capFront: false,
    capBack: false,
    groupCount: 2,
    // 0 = paint (roof band), 1 = glass.
    materialFor: (ringT, _stationIndex, z) => {
      const nearTop = Math.abs(ringT - 0.25) < 0.075;
      const roofZone = z < 0.4 && z > -0.95;
      return nearTop && roofZone ? 0 : 1;
    },
  });
  const cabinMesh = new THREE.Mesh(cabinGeo, [materials.paint, materials.glass]);
  cabinMesh.castShadow = true;
  body.add(cabinMesh);

  // Cheap interior so the glass has something behind it instead of the void.
  const cabinFloor = new THREE.BoxGeometry(1.5, 0.06, 2.1);
  cabinFloor.translate(0, 0.9, -0.2);
  batch.add(cabinFloor, 'interior');
  for (const side of [-1, 1]) {
    const seat = new THREE.BoxGeometry(0.44, 0.5, 0.2);
    seat.translate(side * 0.38, 1.08, -0.62);
    batch.add(seat, 'interior');
    const base = new THREE.BoxGeometry(0.44, 0.14, 0.5);
    base.translate(side * 0.38, 0.9, -0.34);
    batch.add(base, 'interior');
  }
  const dash = new THREE.BoxGeometry(1.42, 0.2, 0.34);
  dash.translate(0, 1.0, 0.62);
  batch.add(dash, 'interior');

  // ------------------------------------------------------------ wheel arches
  const halfTrackVis = live.chassis.trackWidth * 0.5;
  for (const [z, scale] of [
    [live.chassis.frontAxle, 1.0],
    [-live.chassis.rearAxle, 1.06],
  ] as const) {
    for (const side of [-1, 1]) {
      const arch = new THREE.TorusGeometry(TYRE_RADIUS + 0.075, 0.08, 10, 26, Math.PI * 1.06);
      arch.rotateZ(Math.PI * -0.03);
      arch.rotateY(Math.PI * 0.5);
      arch.scale(0.42, scale, 1);
      arch.translate(side * (halfTrackVis + 0.06), TYRE_RADIUS + 0.03, z);
      batch.add(arch, 'paint');
    }
  }

  // ------------------------------------------------------- aero and trim
  const splitter = bevelBox(2.02, 0.05, 0.46, 0.02);
  splitter.translate(0, 0.14, 2.06);
  batch.add(splitter, 'carbon');

  for (const side of [-1, 1]) {
    const skirt = bevelBox(0.11, 0.17, 2.1, 0.025);
    skirt.translate(side * 0.95, 0.185, -0.05);
    batch.add(skirt, 'carbon');

    const canard = bevelBox(0.26, 0.03, 0.14, 0.01);
    canard.rotateX(-0.2);
    canard.translate(side * 0.86, 0.42, 2.0);
    batch.add(canard, 'carbon');
  }

  const diffuser = bevelBox(1.76, 0.12, 0.5, 0.02);
  diffuser.translate(0, 0.21, -2.02);
  batch.add(diffuser, 'carbon');
  for (let i = -2; i <= 2; i++) {
    const fin = bevelBox(0.035, 0.16, 0.48, 0.01);
    fin.translate(i * 0.32, 0.23, -2.02);
    batch.add(fin, 'carbon');
  }

  // Swan-neck wing.
  const blade = bevelBox(1.72, 0.05, 0.34, 0.018);
  blade.rotateX(0.17);
  blade.translate(0, 1.26, -2.0);
  batch.add(blade, 'carbon');
  for (const side of [-1, 1]) {
    const upright = bevelBox(0.05, 0.4, 0.16, 0.014);
    upright.translate(side * 0.6, 1.07, -1.9);
    batch.add(upright, 'carbon');
    const endplate = bevelBox(0.022, 0.2, 0.46, 0.008);
    endplate.translate(side * 0.86, 1.27, -2.0);
    batch.add(endplate, 'carbon');
  }

  // Bonnet vents.
  for (const side of [-1, 1]) {
    const vent = bevelBox(0.3, 0.04, 0.22, 0.012);
    vent.rotateX(-0.12);
    vent.translate(side * 0.44, 0.93, 1.42);
    batch.add(vent, 'carbon');
  }

  // Grille and intercooler.
  const grille = bevelBox(1.12, 0.26, 0.1, 0.02);
  grille.translate(0, 0.52, 2.17);
  batch.add(grille, 'carbon');
  const cooler = bevelBox(0.92, 0.17, 0.06, 0.01);
  cooler.translate(0, 0.33, 2.2);
  batch.add(cooler, 'chrome');

  // Mirrors.
  for (const side of [-1, 1]) {
    const stalk = bevelBox(0.16, 0.035, 0.035, 0.012);
    stalk.translate(side * 0.95, 0.98, 0.74);
    batch.add(stalk, 'carbon');
    const shell = bevelBox(0.11, 0.08, 0.2, 0.025);
    shell.translate(side * 1.07, 1.0, 0.74);
    batch.add(shell, 'paint');
  }

  // ---------------------------------------------------------------- lighting
  const markers: CarRig['markers'] = {
    exhaust_L: marker('exhaust_L', -0.42, 0.3, -2.24),
    exhaust_R: marker('exhaust_R', 0.42, 0.3, -2.24),
    headlight_L: marker('headlight_L', -0.68, 0.68, 2.2),
    headlight_R: marker('headlight_R', 0.68, 0.68, 2.2),
    underglow: marker('underglow', 0, 0.06, 0),
  };

  for (const side of [-1, 1]) {
    const housing = bevelBox(0.52, 0.17, 0.12, 0.02);
    housing.rotateY(side * -0.1);
    housing.translate(side * 0.68, 0.68, 2.13);
    batch.add(housing, 'carbon');

    for (const dx of [-0.11, 0.11]) {
      const lens = new THREE.CylinderGeometry(0.063, 0.07, 0.07, 18);
      lens.rotateX(Math.PI * 0.5);
      lens.translate(side * 0.68 + dx, 0.68, 2.17);
      batch.add(lens, 'headlight');
    }

    // Round quad tail lights.
    for (const dx of [-0.13, 0.13]) {
      const ring = new THREE.TorusGeometry(0.085, 0.022, 8, 20);
      ring.translate(side * 0.6 + dx, 0.74, -2.2);
      batch.add(ring, 'chrome');
      const lensGeo = new THREE.CircleGeometry(0.082, 20);
      lensGeo.translate(side * 0.6 + dx, 0.74, -2.205);
      lensGeo.rotateY(Math.PI);
      batch.add(lensGeo, 'taillight');
    }

    // Exhaust tips.
    const pipe = new THREE.CylinderGeometry(0.058, 0.062, 0.2, 16, 1, true);
    pipe.rotateX(Math.PI * 0.5);
    pipe.translate(side * 0.42, 0.3, -2.2);
    batch.add(pipe, 'chrome');
  }

  // Underglow: an additive quad under the floorpan.
  const glowGeo = new THREE.PlaneGeometry(3.4, 6.0);
  glowGeo.rotateX(-Math.PI * 0.5);
  glowGeo.translate(0, 0.035, -0.05);
  const glow = new THREE.Mesh(glowGeo, materials.underglow);
  glow.name = 'underglow_quad';
  glow.renderOrder = 1;
  body.add(glow);

  for (const mesh of batch.build(materials)) body.add(mesh);
  for (const m of Object.values(markers)) body.add(m);

  // ------------------------------------------------------------------ wheels
  const spec = { tyreRadius: TYRE_RADIUS, tyreWidth: 0.285, rimRadius: 0.248, spokes: 10 };
  const halfTrack = live.chassis.trackWidth * 0.5;
  const layout = {
    wheel_FL: [-halfTrack, live.chassis.frontAxle],
    wheel_FR: [halfTrack, live.chassis.frontAxle],
    wheel_RL: [-halfTrack, -live.chassis.rearAxle],
    wheel_RR: [halfTrack, -live.chassis.rearAxle],
  } as const;

  const wheels = {} as CarRig['wheels'];
  for (const [name, [x, z]] of Object.entries(layout) as [keyof typeof layout, readonly [number, number]][]) {
    const w = buildWheel(spec, materials);
    // Mirror the left wheels so the rim dish faces outward on both sides.
    if (x < 0) w.scale.x = -1;
    w.name = name;
    w.position.set(x, TYRE_RADIUS, z);
    root.add(w);
    wheels[name] = w;
  }

  return {
    root,
    body,
    wheels,
    markers,
    materials,
    brakeLights: materials.taillight,
    dispose() {
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
      });
      for (const m of Object.values(materials)) m.dispose();
    },
  };
}

// ---------------------------------------------------------------------------

function marker(name: string, x: number, y: number, z: number): THREE.Object3D {
  const o = new THREE.Object3D();
  o.name = name;
  o.position.set(x, y, z);
  return o;
}

/**
 * Box with its hard edges chamfered. Nothing on this car gets a razor edge —
 * a bevel is what catches a neon highlight and makes the shape read at night.
 */
function bevelBox(w: number, h: number, d: number, bevel: number): THREE.BufferGeometry {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;
  const b = Math.min(bevel, hw * 0.45, hh * 0.45, hd * 0.45);

  const parts: THREE.BufferGeometry[] = [];
  const core = new THREE.BoxGeometry(w, h - b * 2, d - b * 2);
  parts.push(core);
  const capY = new THREE.BoxGeometry(w - b * 2, h, d - b * 2);
  parts.push(capY);
  const capZ = new THREE.BoxGeometry(w - b * 2, h - b * 2, d);
  parts.push(capZ);
  // Chamfer rails along the four long edges.
  for (const sy of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const rail = new THREE.BoxGeometry(w, b * 1.45, b * 1.45);
      rail.rotateX(Math.PI * 0.25);
      rail.translate(0, sy * (hh - b * 0.5), sz * (hd - b * 0.5));
      parts.push(rail);
    }
  }
  return mergeGeometries(parts, false)!;
}

type MatKey = keyof CarMaterials;

/** Collects geometry per material so the finished car is a handful of meshes. */
class Batcher {
  private readonly byMat = new Map<MatKey, THREE.BufferGeometry[]>();

  add(geo: THREE.BufferGeometry, mat: MatKey): void {
    const list = this.byMat.get(mat) ?? [];
    // mergeGeometries requires a matching attribute set.
    geo.deleteAttribute('uv');
    geo.deleteAttribute('uv1');
    if (!geo.attributes.normal) geo.computeVertexNormals();
    list.push(geo.index ? geo.toNonIndexed() : geo);
    this.byMat.set(mat, list);
  }

  build(materials: CarMaterials): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [key, geos] of this.byMat) {
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      merged.computeVertexNormals();
      const mesh = new THREE.Mesh(merged, materials[key] as THREE.Material);
      mesh.name = `body_${key}`;
      mesh.castShadow = true;
      mesh.receiveShadow = key !== 'headlight' && key !== 'taillight';
      out.push(mesh);
    }
    return out;
  }
}
