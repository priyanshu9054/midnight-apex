import * as THREE from 'three';
import { SegmentField } from './SegmentField';
import {
  buildRibbon, makeAsphaltMaterial, makeRadialGlow, makeSoftMask, mergeAll, sampleFrames, wallQuad,
  type Frame,
} from './roadkit';
import { buildBlock, createCityMaterials, emptyBuckets, finishBlocks } from './buildings';
import { makeNoiseTexture } from '../car/geometry/textures';
import { PALETTE, buildContainerYard, buildCranes, buildFloodMasts } from './dockyard';

export interface DistrictBuild {
  group: THREE.Group;
  collision: SegmentField;
  curve: THREE.CatmullRomCurve3;
  spawn: { x: number; z: number; yaw: number };
  length: number;
  stats: { barrierSegments: number; draws: number };
}

const ROAD_WIDTH = 18;
const HALF = ROAD_WIDTH / 2;
const KERB_HEIGHT = 0.16;
const PAVEMENT = 4.0;
const BUILDING_LINE = HALF + PAVEMENT;

/** Small deterministic PRNG so the district is identical every run. */
function mulberry(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One night street in a Los Angeles-style district, closed into a raceable
 * block: a long neon boulevard with shopfronts and palms, two cross streets,
 * and an industrial back strip running under a freeway overpass.
 *
 * Everything static is merged or instanced. The only real lights in the whole
 * scene are the car's headlights; every street lamp, window and sign here is
 * emissive geometry plus a fake light pool on the tarmac.
 */
export function buildStreetDistrict(): DistrictBuild {
  const rng = mulberry(20260101);
  const group = new THREE.Group();
  group.name = 'la_district';
  const collision = new SegmentField();

  const pts: [number, number][] = [
    [0, -300], [0, -150], [0, 0], [0, 150], [0, 266],
    [10, 308], [46, 338], [90, 338], [118, 306],
    [122, 250], [122, 100], [122, -80], [122, -252],
    [112, -306], [76, -336], [30, -334], [2, -306],
  ];
  const curve = new THREE.CatmullRomCurve3(
    pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'catmullrom', 0.42,
  );

  const length = curve.getLength();
  const frames = sampleFrames(curve, Math.max(280, Math.round(length / 4)), true);

  // ---------------------------------------------------------------- road
  const roadGeo = buildRibbon(frames, HALF, 0.02, length);
  const road = new THREE.Mesh(roadGeo, makeAsphaltMaterial(length, ROAD_WIDTH));
  road.name = 'road';
  road.receiveShadow = true;
  group.add(road);

  // Ground apron: tarmac yards and lots behind the building line.
  const ground = new THREE.Mesh(
    groundPlane(),
    new THREE.MeshStandardMaterial({
      color: 0x14171d,
      roughnessMap: tiledNoise(220),
      roughness: 0.62,
      metalness: 0.18,
      envMapIntensity: 1.4,
    }),
  );
  ground.name = 'ground';
  ground.receiveShadow = true;
  group.add(ground);

  // -------------------------------------------------- kerbs and pavements
  const kerbParts: THREE.BufferGeometry[] = [];
  const paveParts: THREE.BufferGeometry[] = [];
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < frames.length; i++) {
      const a = frames[i];
      const b = frames[(i + 1) % frames.length];
      const inner = HALF;
      const outer = HALF + PAVEMENT;
      kerbParts.push(stripQuad(a, b, side, inner, inner, 0.0, KERB_HEIGHT));
      paveParts.push(flatStrip(a, b, side, inner, outer, KERB_HEIGHT));
      paveParts.push(stripQuad(a, b, side, outer, outer, 0.0, KERB_HEIGHT));
    }
  }
  const kerb = new THREE.Mesh(
    mergeAll(kerbParts)!,
    new THREE.MeshStandardMaterial({ color: 0x5a5f69, roughness: 0.78, side: THREE.DoubleSide }),
  );
  kerb.name = 'kerbs';
  group.add(kerb);

  const pavement = new THREE.Mesh(
    mergeAll(paveParts)!,
    new THREE.MeshStandardMaterial({
      color: 0x2a2d35, roughnessMap: tiledNoise(14), roughness: 0.88, side: THREE.DoubleSide,
    }),
  );
  pavement.name = 'pavement';
  pavement.receiveShadow = true;
  group.add(pavement);

  // -------------------------------------------------------- barriers
  // Collision sits at the building line, so the car can bounce the kerb and
  // slide along a shopfront without being stopped dead by the pavement.
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < frames.length; i++) {
      const a = frames[i];
      const b = frames[(i + 1) % frames.length];
      const ax = a.pos.x + a.right.x * BUILDING_LINE * side;
      const az = a.pos.z + a.right.z * BUILDING_LINE * side;
      const bx = b.pos.x + b.right.x * BUILDING_LINE * side;
      const bz = b.pos.z + b.right.z * BUILDING_LINE * side;
      collision.addWall(ax, az, bx, bz, a.pos.x, a.pos.z);
    }
  }

  // ------------------------------------------------------------ buildings
  const cityMats = createCityMaterials();
  const buckets = emptyBuckets();
  const total = frames[frames.length - 1].distance;

  // Hero boulevard: the long run heading up +Z on the west side of the block.
  const boulevardEnd = distanceAtZ(frames, 266);
  for (const side of [-1, 1]) {
    buildBlock(frames, {
      setback: BUILDING_LINE, side,
      minHeight: 11, maxHeight: 34,
      minWidth: 16, maxWidth: 30,
      shopChance: 0.88, neonChance: 0.72, gap: 2.4,
      startDistance: 6, endDistance: boulevardEnd - 20,
    }, buckets, rng);
  }
  // Back strip: the dockyard. Low sheds behind stacked containers, lit by
  // floodlight masts rather than shopfronts.
  const alleyStart = distanceAtZ(frames, 250, true);
  const yardFrom = alleyStart + 40;
  const yardTo = total - 60;
  for (const side of [-1, 1]) {
    buildBlock(frames, {
      setback: BUILDING_LINE + 26, side,
      minHeight: 6, maxHeight: 12,
      minWidth: 26, maxWidth: 46,
      shopChance: 0.12, neonChance: 0.14, gap: 9.0,
      startDistance: yardFrom, endDistance: yardTo,
    }, buckets, rng);
  }
  finishBlocks(buckets, cityMats, group);

  group.add(buildContainerYard(frames, yardFrom, yardTo, BUILDING_LINE, rng));
  group.add(buildFloodMasts(frames, yardFrom, yardTo, BUILDING_LINE, makeRadialGlow(), rng));
  group.add(buildCranes([
    { x: 150, z: -40, yaw: Math.PI / 2 },
    { x: 150, z: 90, yaw: Math.PI / 2 },
    { x: 150, z: -170, yaw: Math.PI / 2 },
  ]));

  // -------------------------------------------------- lights, palms, props
  group.add(buildStreetLights(frames, rng));
  group.add(buildPalms(frames, boulevardEnd, rng));
  group.add(buildParkedCars(frames, boulevardEnd, rng));
  group.add(buildOverpass());
  group.add(buildSkyline(rng));
  group.add(buildWetDecals(frames, rng));

  // --------------------------------------------------------- start line
  const startDistance = 70;
  const start = frameAt(frames, startDistance);
  const startGeo = new THREE.PlaneGeometry(ROAD_WIDTH, 1.2);
  startGeo.rotateX(-Math.PI / 2);
  const startLine = new THREE.Mesh(
    startGeo,
    new THREE.MeshStandardMaterial({ color: 0xf2f6ff, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.6 }),
  );
  startLine.position.set(start.pos.x, 0.035, start.pos.z);
  startLine.rotation.y = Math.atan2(start.tangent.x, start.tangent.z);
  group.add(startLine);

  return {
    group,
    collision,
    curve,
    spawn: { x: start.pos.x, z: start.pos.z, yaw: Math.atan2(start.tangent.x, start.tangent.z) },
    length,
    stats: { barrierSegments: collision.segmentCount, draws: group.children.length },
  };
}

// ---------------------------------------------------------------------------

function frameAt(frames: Frame[], distance: number): Frame {
  for (let i = 0; i < frames.length - 1; i++) {
    if (frames[i + 1].distance >= distance) return frames[i];
  }
  return frames[frames.length - 1];
}

function distanceAtZ(frames: Frame[], z: number, after = false): number {
  let best = frames[0];
  let bestErr = Infinity;
  for (const f of frames) {
    if (after && f.distance < frames[frames.length - 1].distance * 0.5) continue;
    const err = Math.abs(f.pos.z - z);
    if (err < bestErr) {
      bestErr = err;
      best = f;
    }
  }
  return best.distance;
}

function stripQuad(a: Frame, b: Frame, side: number, oa: number, ob: number, y0: number, y1: number) {
  return wallQuad(
    a.pos.x + a.right.x * oa * side, a.pos.z + a.right.z * oa * side,
    b.pos.x + b.right.x * ob * side, b.pos.z + b.right.z * ob * side,
    y0, y1,
  );
}

function flatStrip(a: Frame, b: Frame, side: number, inner: number, outer: number, y: number) {
  const ai = [a.pos.x + a.right.x * inner * side, y, a.pos.z + a.right.z * inner * side];
  const ao = [a.pos.x + a.right.x * outer * side, y, a.pos.z + a.right.z * outer * side];
  const bi = [b.pos.x + b.right.x * inner * side, y, b.pos.z + b.right.z * inner * side];
  const bo = [b.pos.x + b.right.x * outer * side, y, b.pos.z + b.right.z * outer * side];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(
    [...ai, ...bo, ...bi, ...ai, ...ao, ...bo], 3,
  ));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1], 2));
  g.computeVertexNormals();
  return g;
}

function groundPlane(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(2600, 2600, 1, 1);
  g.rotateX(-Math.PI / 2);
  g.translate(60, -0.05, 10);
  return g;
}

function tiledNoise(repeat: number): THREE.Texture {
  const t = makeNoiseTexture(256, 4, 1.2);
  t.repeat.set(repeat, repeat);
  return t;
}

/** Lamp posts: merged poles, emissive heads, and a fake pool on the tarmac. */
function buildStreetLights(frames: Frame[], rng: () => number): THREE.Group {
  const out = new THREE.Group();
  out.name = 'street_lights';
  const poles: THREE.BufferGeometry[] = [];
  const heads: THREE.BufferGeometry[] = [];
  const pools: THREE.BufferGeometry[] = [];

  const spacing = 34;
  let next = 18;
  let side = 1;
  for (const f of frames) {
    if (f.distance < next) continue;
    next += spacing;
    side = -side;

    const bx = f.pos.x + f.right.x * (HALF + 2.2) * side;
    const bz = f.pos.z + f.right.z * (HALF + 2.2) * side;
    const yaw = Math.atan2(f.tangent.x, f.tangent.z);

    const pole = new THREE.CylinderGeometry(0.09, 0.15, 8.6, 8);
    pole.translate(bx, 4.3, bz);
    poles.push(pole.toNonIndexed());

    const arm = new THREE.CylinderGeometry(0.07, 0.07, 3.6, 6);
    arm.rotateZ(Math.PI / 2);
    arm.rotateY(-yaw);
    arm.translate(bx - f.right.x * 1.8 * side, 8.4, bz - f.right.z * 1.8 * side);
    poles.push(arm.toNonIndexed());

    const hx = bx - f.right.x * 3.5 * side;
    const hz = bz - f.right.z * 3.5 * side;
    const head = new THREE.BoxGeometry(0.78, 0.17, 0.36);
    head.rotateY(yaw);
    head.translate(hx, 8.2, hz);
    heads.push(head.toNonIndexed());

    const pool = new THREE.PlaneGeometry(23, 23);
    pool.rotateX(-Math.PI / 2);
    pool.translate(hx, 0.05, hz);
    pools.push(pool.toNonIndexed());
    void rng;
  }

  out.add(new THREE.Mesh(mergeAll(poles)!,
    new THREE.MeshStandardMaterial({ color: 0x1b1f28, roughness: 0.6, metalness: 0.5 })));
  out.add(new THREE.Mesh(mergeAll(heads)!,
    new THREE.MeshStandardMaterial({
      color: 0x15181f, emissive: PALETTE.amber, emissiveIntensity: 2.8, roughness: 0.4,
    })));
  const poolMesh = new THREE.Mesh(mergeAll(pools)!, new THREE.MeshBasicMaterial({
    map: makeRadialGlow(), color: PALETTE.amber, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  poolMesh.renderOrder = 1;
  out.add(poolMesh);
  return out;
}

/** Palms, instanced: a tapered trunk and a crown of drooping fronds. */
function buildPalms(frames: Frame[], endDistance: number, rng: () => number): THREE.Group {
  const out = new THREE.Group();
  out.name = 'palms';

  const trunkGeo = new THREE.CylinderGeometry(0.19, 0.34, 1, 8, 5);
  trunkGeo.translate(0, 0.5, 0);
  const frondGeo = buildFrond();

  const spots: { x: number; z: number; h: number; lean: number }[] = [];
  let next = 40;
  for (const f of frames) {
    if (f.distance > endDistance) break;
    if (f.distance < next) continue;
    next += 19 + rng() * 9;
    const side = rng() < 0.5 ? -1 : 1;
    spots.push({
      x: f.pos.x + f.right.x * (HALF + 2.9) * side,
      z: f.pos.z + f.right.z * (HALF + 2.9) * side,
      h: 9.5 + rng() * 6.5,
      lean: (rng() - 0.5) * 0.14,
    });
  }

  const trunks = new THREE.InstancedMesh(
    trunkGeo,
    new THREE.MeshStandardMaterial({ color: 0x6b5a46, roughness: 0.88 }),
    spots.length,
  );
  const frondCount = 9;
  const fronds = new THREE.InstancedMesh(
    frondGeo,
    new THREE.MeshStandardMaterial({
      color: 0x3f6b46, roughness: 0.76, side: THREE.DoubleSide,
    }),
    spots.length * frondCount,
  );

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  let fi = 0;
  spots.forEach((s, i) => {
    e.set(s.lean, rng() * Math.PI, s.lean * 0.6);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(s.x, 0, s.z), q, new THREE.Vector3(1, s.h, 1));
    trunks.setMatrixAt(i, m);

    for (let k = 0; k < frondCount; k++) {
      const a = (k / frondCount) * Math.PI * 2 + rng() * 0.3;
      e.set(0.55 + rng() * 0.5, a, 0);
      q.setFromEuler(e);
      m.compose(
        new THREE.Vector3(s.x + Math.sin(s.lean) * s.h, s.h, s.z),
        q,
        new THREE.Vector3(1, 1, 1.1 + rng() * 0.5),
      );
      fronds.setMatrixAt(fi++, m);
    }
  });
  trunks.instanceMatrix.needsUpdate = true;
  fronds.instanceMatrix.needsUpdate = true;
  out.add(trunks, fronds);
  return out;
}

function buildFrond(): THREE.BufferGeometry {
  // A simple tapered blade; nine of them make a convincing crown at night.
  const pts: number[] = [];
  const segs = 5;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const w0 = 0.42 * (1 - t0 * 0.85);
    const w1 = 0.42 * (1 - t1 * 0.85);
    const y0 = -1.6 * t0 * t0;
    const y1 = -1.6 * t1 * t1;
    const z0 = t0 * 3.1;
    const z1 = t1 * 3.1;
    pts.push(-w0, y0, z0, w0, y0, z0, w1, y1, z1);
    pts.push(-w0, y0, z0, w1, y1, z1, -w1, y1, z1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.computeVertexNormals();
  return g;
}

/** Parked cars along the kerb, instanced: body shell plus glass and lamps. */
function buildParkedCars(frames: Frame[], endDistance: number, rng: () => number): THREE.Group {
  const out = new THREE.Group();
  out.name = 'parked_cars';

  const spots: { x: number; z: number; yaw: number; tint: THREE.Color }[] = [];
  const palette = [0x1b1d22, 0x2a2f3a, 0x55202a, 0x1f3340, 0x3a3326, 0x40203c];
  let next = 24;
  for (const f of frames) {
    if (f.distance > endDistance) break;
    if (f.distance < next) continue;
    // Pack them in around the start line: this is the meet everyone turned up to.
    const atMeet = f.distance < 165;
    next += atMeet ? 6.0 + rng() * 2.4 : 7.6 + rng() * 9;
    if (!atMeet && rng() < 0.28) continue;
    const side = rng() < 0.5 ? -1 : 1;
    const off = HALF - 2.0;
    spots.push({
      x: f.pos.x + f.right.x * off * side,
      z: f.pos.z + f.right.z * off * side,
      yaw: Math.atan2(f.tangent.x, f.tangent.z) + (rng() - 0.5) * 0.06,
      tint: new THREE.Color(palette[Math.floor(rng() * palette.length)]),
    });
  }

  const body = new THREE.InstancedMesh(
    parkedCarBody(),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.5 }),
    spots.length,
  );
  const glass = new THREE.InstancedMesh(
    parkedCarGlass(),
    new THREE.MeshStandardMaterial({ color: 0x0a0e16, roughness: 0.1, metalness: 0.2 }),
    spots.length,
  );

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  spots.forEach((s, i) => {
    q.setFromEuler(new THREE.Euler(0, s.yaw, 0));
    m.compose(new THREE.Vector3(s.x, 0, s.z), q, new THREE.Vector3(1, 1, 1));
    body.setMatrixAt(i, m);
    glass.setMatrixAt(i, m);
    body.setColorAt(i, s.tint);
  });
  body.instanceMatrix.needsUpdate = true;
  if (body.instanceColor) body.instanceColor.needsUpdate = true;
  glass.instanceMatrix.needsUpdate = true;
  out.add(body, glass);

  // Underglow pools under a handful of the parked cars.
  const glowParts: THREE.BufferGeometry[] = [];
  spots.forEach((s2, i) => {
    if (i % 3 !== 0) return;
    const q2 = new THREE.PlaneGeometry(4.4, 7.2);
    q2.rotateX(-Math.PI / 2);
    q2.rotateY(s2.yaw);
    q2.translate(s2.x, 0.045, s2.z);
    glowParts.push(q2);
  });
  if (glowParts.length) {
    const glow = new THREE.Mesh(mergeAll(glowParts)!, new THREE.MeshBasicMaterial({
      map: makeRadialGlow(), color: PALETTE.cyan, transparent: true, opacity: 0.45,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    glow.renderOrder = 2;
    out.add(glow);
  }
  return out;
}

function parkedCarBody(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const lower = new THREE.BoxGeometry(1.78, 0.74, 4.42);
  lower.translate(0, 0.60, 0);
  parts.push(lower);
  const cabin = new THREE.BoxGeometry(1.62, 0.56, 2.26);
  cabin.translate(0, 1.22, -0.18);
  parts.push(cabin);
  for (const [x, z] of [[-0.82, 1.38], [0.82, 1.38], [-0.82, -1.42], [0.82, -1.42]] as const) {
    const w = new THREE.CylinderGeometry(0.31, 0.31, 0.22, 12);
    w.rotateZ(Math.PI / 2);
    w.translate(x, 0.31, z);
    parts.push(w);
  }
  return mergeAll(parts)!;
}

function parkedCarGlass(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1.66, 0.42, 2.1);
  g.translate(0, 1.28, -0.18);
  return g;
}

/** Freeway overpass crossing the back strip, on concrete piers. */
function buildOverpass(): THREE.Group {
  const out = new THREE.Group();
  out.name = 'overpass';
  const parts: THREE.BufferGeometry[] = [];

  const deck = new THREE.BoxGeometry(150, 1.9, 17);
  deck.translate(122, 9.6, 30);
  parts.push(deck);
  const parapetA = new THREE.BoxGeometry(150, 1.25, 0.5);
  parapetA.translate(122, 11.1, 21.8);
  parts.push(parapetA);
  const parapetB = parapetA.clone();
  parapetB.translate(0, 0, 16.4);
  parts.push(parapetB);

  for (const x of [66, 122, 178]) {
    const pier = new THREE.BoxGeometry(3.4, 9.0, 5.4);
    pier.translate(x, 4.5, 30);
    parts.push(pier);
    const cap = new THREE.BoxGeometry(5.0, 1.0, 14);
    cap.translate(x, 9.0, 30);
    parts.push(cap);
  }

  out.add(new THREE.Mesh(mergeAll(parts)!, new THREE.MeshStandardMaterial({
    color: 0x2b2e35, roughness: 0.93, metalness: 0.03,
  })));

  // Sodium strip along the underside: the signature look of a road underpass.
  const strip = new THREE.BoxGeometry(148, 0.16, 0.5);
  strip.translate(122, 8.6, 30);
  out.add(new THREE.Mesh(strip, new THREE.MeshStandardMaterial({
    color: 0x14161c, emissive: 0xffb45a, emissiveIntensity: 2.2, roughness: 0.4,
  })));
  return out;
}

/** Distant skyline: merged towers with emissive window speckle. */
function buildSkyline(rng: () => number): THREE.Group {
  const out = new THREE.Group();
  out.name = 'skyline';
  const parts: THREE.BufferGeometry[] = [];
  const lights: THREE.BufferGeometry[] = [];

  for (let i = 0; i < 90; i++) {
    const a = rng() * Math.PI * 2;
    const r = 620 + rng() * 520;
    const x = 60 + Math.cos(a) * r;
    const z = 10 + Math.sin(a) * r;
    const h = 40 + rng() * 170;
    const w = 24 + rng() * 42;
    const d = 24 + rng() * 42;
    const b = new THREE.BoxGeometry(w, h, d);
    b.rotateY(rng() * Math.PI);
    b.translate(x, h / 2, z);
    parts.push(b);

    // A few lit floors per tower, as thin emissive bands.
    const bands = 2 + Math.floor(rng() * 4);
    for (let k = 0; k < bands; k++) {
      const by = h * (0.2 + rng() * 0.7);
      const band = new THREE.BoxGeometry(w * 1.004, 1.6 + rng() * 2.4, d * 1.004);
      band.rotateY(0);
      band.translate(x, by, z);
      lights.push(band);
    }
  }

  out.add(new THREE.Mesh(mergeAll(parts)!, new THREE.MeshStandardMaterial({
    color: 0x0b0d14, roughness: 0.9, metalness: 0.05,
  })));
  out.add(new THREE.Mesh(mergeAll(lights)!, new THREE.MeshStandardMaterial({
    color: 0x0b0d14, emissive: 0xc8d8ff, emissiveIntensity: 0.9, roughness: 0.6,
  })));
  return out;
}

/**
 * Wet-road decals: dark low-roughness puddles that mirror the sky and signs,
 * plus warm additive spill under the shopfronts.
 */
function buildWetDecals(frames: Frame[], rng: () => number): THREE.Group {
  const out = new THREE.Group();
  out.name = 'wet_decals';

  const puddles: THREE.BufferGeometry[] = [];
  const spills: THREE.BufferGeometry[] = [];
  let next = 12;
  for (const f of frames) {
    if (f.distance < next) continue;
    next += 9 + rng() * 15;
    const across = (rng() - 0.5) * (ROAD_WIDTH - 3);
    const size = 2.2 + rng() * 5.2;
    const p = new THREE.PlaneGeometry(size, size * (0.5 + rng() * 0.8));
    p.rotateX(-Math.PI / 2);
    p.rotateZ(rng() * Math.PI);
    p.translate(f.pos.x + f.right.x * across, 0.028, f.pos.z + f.right.z * across);
    puddles.push(p);

    if (rng() < 0.55) {
      const side = rng() < 0.5 ? -1 : 1;
      const s = new THREE.PlaneGeometry(7 + rng() * 7, 9 + rng() * 8);
      s.rotateX(-Math.PI / 2);
      s.translate(
        f.pos.x + f.right.x * (HALF - 2) * side, 0.04,
        f.pos.z + f.right.z * (HALF - 2) * side,
      );
      spills.push(s);
    }
  }

  const puddleMesh = new THREE.Mesh(mergeAll(puddles)!, new THREE.MeshStandardMaterial({
    // Falloff through alphaMap so the edge is damp tarmac, not a cut-out slab.
    alphaMap: makeSoftMask(),
    color: PALETTE.wetAsphalt,
    roughness: 0.04,
    metalness: 0.45,
    envMapIntensity: 2.8,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }));
  puddleMesh.renderOrder = 1;
  out.add(puddleMesh);

  const spillMesh = new THREE.Mesh(mergeAll(spills)!, new THREE.MeshBasicMaterial({
    map: makeSoftMask(),
    color: PALETTE.amber,
    transparent: true,
    opacity: 0.13,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  spillMesh.renderOrder = 2;
  out.add(spillMesh);
  return out;
}
