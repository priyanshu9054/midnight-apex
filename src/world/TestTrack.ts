import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SegmentField } from './SegmentField';
import { makeNoiseTexture } from '../car/geometry/textures';

export interface TrackBuild {
  group: THREE.Group;
  collision: SegmentField;
  curve: THREE.CatmullRomCurve3;
  spawn: { x: number; z: number; yaw: number };
  length: number;
  stats: { roadTriangles: number; barrierSegments: number };
}

const ROAD_WIDTH = 18;
const HALF = ROAD_WIDTH / 2;
const WALL_HEIGHT = 1.05;

/**
 * Milestone 1 proving ground. Deliberately plain grey so the handling is the
 * only thing being judged, but shaped to exercise every part of the model:
 *
 *   - a 420 m straight for acceleration and top speed
 *   - a long constant-radius sweeper taken near the grip limit
 *   - a 180-degree hairpin that needs the handbrake
 *   - a quick left-right-left chicane for transient response
 *   - a decreasing-radius corner that punishes entry speed
 */
export function buildTestTrack(): TrackBuild {
  const pts: [number, number][] = [
    // main straight, heading +Z
    [0, -210],
    [0, 0],
    [0, 150],
    [0, 210],
    // wide sweeper, right-hand
    [20, 262],
    [62, 296],
    [118, 304],
    [170, 288],
    // decreasing-radius right
    [206, 258],
    [224, 214],
    [226, 176],
    // chicane: left, right, left
    [212, 140],
    [246, 112],
    [214, 78],
    [246, 44],
    // long right onto the back straight
    [250, 6],
    [232, -34],
    [196, -58],
    // hairpin
    [150, -66],
    [116, -92],
    [122, -128],
    [158, -138],
    [190, -124],
    // back toward the start
    [196, -92],
    [170, -186],
    [120, -232],
    [60, -242],
    [18, -232],
  ];

  const curve = new THREE.CatmullRomCurve3(
    pts.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    true,
    'catmullrom',
    0.5,
  );

  const group = new THREE.Group();
  group.name = 'test_track';
  const collision = new SegmentField();

  const length = curve.getLength();
  const divisions = Math.max(240, Math.round(length / 4));
  const frames = sampleFrames(curve, divisions);

  // ------------------------------------------------------------------ road
  const roadGeo = buildRibbon(frames, HALF, 0.02, length);
  const road = new THREE.Mesh(roadGeo, makeAsphaltMaterial(length));
  road.name = 'road_surface';
  road.receiveShadow = true;
  group.add(road);

  // Run-off shoulder so the edge of the world does not read as a cliff.
  const shoulderGeo = buildRibbon(frames, HALF + 5.5, 0.0, length);
  const shoulder = new THREE.Mesh(
    shoulderGeo,
    new THREE.MeshStandardMaterial({ color: 0x16181f, roughness: 0.95, metalness: 0 }),
  );
  shoulder.receiveShadow = true;
  shoulder.position.y = -0.01;
  group.add(shoulder);

  // --------------------------------------------------------------- barriers
  const wallParts: THREE.BufferGeometry[] = [];
  const stripeParts: THREE.BufferGeometry[] = [];

  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < frames.length; i++) {
      const a = frames[i];
      const b = frames[(i + 1) % frames.length];
      const ax = a.pos.x + a.right.x * HALF * side;
      const az = a.pos.z + a.right.z * HALF * side;
      const bx = b.pos.x + b.right.x * HALF * side;
      const bz = b.pos.z + b.right.z * HALF * side;

      collision.addWall(ax, az, bx, bz, a.pos.x, a.pos.z);

      const quad = wallQuad(ax, az, bx, bz, 0, WALL_HEIGHT);
      wallParts.push(quad);
      // Hazard stripe along the top of the barrier — doubles as a visual
      // reference for where the corner goes.
      stripeParts.push(wallQuad(ax, az, bx, bz, WALL_HEIGHT, WALL_HEIGHT + 0.16));
    }
  }

  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x2b303b,
    roughness: 0.72,
    metalness: 0.15,
    side: THREE.DoubleSide,
  });
  const wall = new THREE.Mesh(mergeGeometries(wallParts, false)!, wallMat);
  wall.name = 'barriers';
  wall.receiveShadow = true;
  wall.castShadow = true;
  group.add(wall);

  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0x0a0c12,
    emissive: 0x2ff3ff,
    emissiveIntensity: 0.42,
    roughness: 0.4,
    side: THREE.DoubleSide,
  });
  const stripe = new THREE.Mesh(mergeGeometries(stripeParts, false)!, stripeMat);
  stripe.name = 'barrier_stripe';
  group.add(stripe);

  // ---------------------------------------------------------------- ground
  // Without this the sky dome fills everything below the horizon and the
  // track reads as if it is floating in space.
  group.add(buildGround(frames));

  // -------------------------------------------------------- street lighting
  // Emissive heads plus fake light pools on the tarmac. No real lights here:
  // the only real lights in the scene are the car's headlights.
  group.add(buildStreetLights(frames));

  // ------------------------------------------------------------ start line
  const start = frames[0];
  const startGeo = new THREE.PlaneGeometry(ROAD_WIDTH, 1.6);
  startGeo.rotateX(-Math.PI / 2);
  const startLine = new THREE.Mesh(
    startGeo,
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.12,
      roughness: 0.6,
    }),
  );
  startLine.position.set(start.pos.x, 0.03, start.pos.z);
  startLine.rotation.y = Math.atan2(start.tangent.x, start.tangent.z);
  group.add(startLine);

  // Distance boards every 100 m give a readable sense of speed.
  group.add(buildDistanceMarkers(frames, length));

  return {
    group,
    collision,
    curve,
    spawn: {
      x: start.pos.x,
      z: start.pos.z,
      yaw: Math.atan2(start.tangent.x, start.tangent.z),
    },
    length,
    stats: {
      roadTriangles: roadGeo.attributes.position.count / 3 + shoulderGeo.attributes.position.count / 3,
      barrierSegments: collision.segmentCount,
    },
  };
}

// ---------------------------------------------------------------------------

interface Frame {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  distance: number;
}

function sampleFrames(curve: THREE.CatmullRomCurve3, divisions: number): Frame[] {
  const frames: Frame[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  let distance = 0;
  let prev: THREE.Vector3 | null = null;

  for (let i = 0; i < divisions; i++) {
    const t = i / divisions;
    const pos = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).setY(0).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    if (prev) distance += pos.distanceTo(prev);
    prev = pos;
    frames.push({ pos, tangent, right, distance });
  }
  return frames;
}

/** Flat ribbon following the centreline, with UVs that tile along its length. */
function buildRibbon(frames: Frame[], half: number, y: number, totalLength: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const vScale = totalLength / (half * 2);

  for (let i = 0; i < frames.length; i++) {
    const a = frames[i];
    const b = frames[(i + 1) % frames.length];
    const bDist = i === frames.length - 1 ? totalLength : b.distance;

    const al = [a.pos.x - a.right.x * half, y, a.pos.z - a.right.z * half];
    const ar = [a.pos.x + a.right.x * half, y, a.pos.z + a.right.z * half];
    const bl = [b.pos.x - b.right.x * half, y, b.pos.z - b.right.z * half];
    const br = [b.pos.x + b.right.x * half, y, b.pos.z + b.right.z * half];

    const va = (a.distance / totalLength) * vScale;
    const vb = (bDist / totalLength) * vScale;

    positions.push(...al, ...br, ...bl, ...al, ...ar, ...br);
    uvs.push(0, va, 1, vb, 0, vb, 0, va, 1, va, 1, vb);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function wallQuad(ax: number, az: number, bx: number, bz: number, y0: number, y1: number) {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az],
      3,
    ),
  );
  g.computeVertexNormals();
  return g;
}

/** Big dark apron under the circuit so the horizon reads as ground, not sky. */
function buildGround(frames: Frame[]): THREE.Mesh {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const f of frames) {
    minX = Math.min(minX, f.pos.x);
    maxX = Math.max(maxX, f.pos.x);
    minZ = Math.min(minZ, f.pos.z);
    maxZ = Math.max(maxZ, f.pos.z);
  }
  const size = Math.max(maxX - minX, maxZ - minZ) * 4 + 600;
  const geo = new THREE.PlaneGeometry(size, size, 1, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate((minX + maxX) / 2, -0.06, (minZ + maxZ) / 2);

  const noise = makeNoiseTexture(256, 4, 1.1);
  noise.repeat.set(size / 60, size / 60);

  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: 0x0a0c13,
      roughnessMap: noise,
      roughness: 0.95,
      metalness: 0.02,
    }),
  );
  mesh.name = 'ground';
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Street lights built from three merged meshes plus one additive pool mesh,
 * so the whole circuit's lighting costs four draw calls instead of hundreds.
 */
function buildStreetLights(frames: Frame[]): THREE.Group {
  const out = new THREE.Group();
  out.name = 'street_lights';

  const poles: THREE.BufferGeometry[] = [];
  const heads: THREE.BufferGeometry[] = [];
  const pools: THREE.BufferGeometry[] = [];

  const SPACING = 56;
  let next = 30;
  let side = 1;

  for (const f of frames) {
    if (f.distance < next) continue;
    next += SPACING;
    side = -side;

    const bx = f.pos.x + f.right.x * (HALF + 1.6) * side;
    const bz = f.pos.z + f.right.z * (HALF + 1.6) * side;
    const yaw = Math.atan2(f.tangent.x, f.tangent.z);

    const pole = new THREE.CylinderGeometry(0.1, 0.16, 7.4, 8);
    pole.translate(bx, 3.7, bz);
    poles.push(pole.toNonIndexed());

    // Arm reaching over the road.
    const arm = new THREE.CylinderGeometry(0.075, 0.075, 3.2, 6);
    arm.rotateZ(Math.PI / 2);
    arm.rotateY(-yaw);
    arm.translate(bx - f.right.x * 1.6 * side, 7.25, bz - f.right.z * 1.6 * side);
    poles.push(arm.toNonIndexed());

    const head = new THREE.BoxGeometry(0.72, 0.16, 0.34);
    head.rotateY(yaw);
    head.translate(bx - f.right.x * 3.1 * side, 7.08, bz - f.right.z * 3.1 * side);
    heads.push(head.toNonIndexed());

    const pool = new THREE.PlaneGeometry(17, 17);
    pool.rotateX(-Math.PI / 2);
    pool.translate(bx - f.right.x * 3.1 * side, 0.045, bz - f.right.z * 3.1 * side);
    pools.push(pool.toNonIndexed());
  }

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x1a1e27, roughness: 0.62, metalness: 0.45 });
  out.add(new THREE.Mesh(mergeGeometries(poles, false)!, poleMat));

  const headMat = new THREE.MeshStandardMaterial({
    color: 0x1a1d24,
    emissive: 0xffd2a0,
    emissiveIntensity: 2.4,
    roughness: 0.4,
  });
  out.add(new THREE.Mesh(mergeGeometries(heads, false)!, headMat));

  const poolMesh = new THREE.Mesh(
    mergeGeometries(pools, false)!,
    new THREE.MeshBasicMaterial({
      map: makeRadialGlow(),
      color: 0xffc98a,
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: true,
    }),
  );
  poolMesh.name = 'light_pools';
  poolMesh.renderOrder = 1;
  out.add(poolMesh);

  return out;
}

/** Soft radial falloff used for the fake light pools on the road. */
function makeRadialGlow(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.4)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildDistanceMarkers(frames: Frame[], totalLength: number): THREE.Group {
  const markers = new THREE.Group();
  markers.name = 'distance_markers';
  const mat = new THREE.MeshStandardMaterial({
    color: 0x0b0e15,
    emissive: 0xff2fa0,
    emissiveIntensity: 0.5,
    roughness: 0.5,
    side: THREE.DoubleSide,
  });
  const geo = new THREE.PlaneGeometry(0.5, 1.4);

  let next = 100;
  for (const f of frames) {
    if (f.distance < next || next > totalLength) continue;
    next += 100;
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(
        f.pos.x + f.right.x * (HALF - 0.5) * side,
        1.5,
        f.pos.z + f.right.z * (HALF - 0.5) * side,
      );
      m.rotation.y = Math.atan2(f.tangent.x, f.tangent.z) + Math.PI / 2;
      markers.add(m);
    }
  }
  return markers;
}

/**
 * Asphalt with lane markings baked into one tiling texture, plus a noise
 * roughness map so the wet sheen varies instead of looking like plastic.
 */
function makeAsphaltMaterial(totalLength: number): THREE.MeshStandardMaterial {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#3a3d44';
  ctx.fillRect(0, 0, size, size);

  // Aggregate speckle.
  for (let i = 0; i < 26000; i++) {
    const v = 38 + Math.random() * 34;
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1.6, 1.6);
  }

  // Edge lines.
  ctx.fillStyle = '#d7dde6';
  ctx.fillRect(size * 0.025, 0, size * 0.016, size);
  ctx.fillRect(size * 0.959, 0, size * 0.016, size);

  // Dashed centre line.
  ctx.fillStyle = '#c9ced6';
  for (let y = 0; y < size; y += size / 4) {
    ctx.fillRect(size * 0.492, y, size * 0.016, size / 8);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, totalLength / ROAD_WIDTH);
  map.anisotropy = 16;
  map.colorSpace = THREE.SRGBColorSpace;

  // Two differently scaled noise layers keep the wet patches from tiling
  // visibly at the repeat seam.
  const rough = makeNoiseTexture(256, 4, 1.4);
  rough.repeat.set(3, (totalLength / ROAD_WIDTH) * 0.37);
  rough.anisotropy = 16;

  return new THREE.MeshStandardMaterial({
    map,
    roughnessMap: rough,
    roughness: 0.52,
    metalness: 0.08,
    envMapIntensity: 0.9,
  });
}
