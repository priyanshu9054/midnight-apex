import * as THREE from 'three';
import { freeway } from './freeway';
import { underground } from './underground';
import { basement, riverTunnel, CROSS_TOWN_Z, streetHeight } from './height';
import { buildExpressway, crossings, grade, tunnelStart, tunnelEnd } from './expressway';
import { boulevard } from './boulevard';
import { modelFleet, parkedFleet, type ParkingSpot } from './parked';
import type { SegmentField } from './SegmentField';
import { buildCircuit, distanceAtZ, PORT_FROM, PORT_TO, ROAD_WIDTH, type Circuit } from './circuit';
import {
  buildRibbon, makeAsphaltMaterial, makeRadialGlow, wetRoad, wornPaint, mergeAll, wallQuad,
  type Frame,
} from './roadkit';
import { buildBlock, buildTowers, createCityMaterials, emptyBuckets, finishBlocks } from './buildings';
import { hanging, type HazeLamp } from '../core/DepthFx';
import { lattice, pressed } from './island/build';
import { dice } from './island/dice';
import { streetLife } from './streetlife';
import { deepen, weathered } from './surfaces';
import { buildDressing } from './dressing';
import { makeNoiseTexture } from '../car/geometry/textures';
import { PALETTE, buildContainerYard, buildCranes, buildFloodMasts } from './dockyard';

export interface DistrictBuild {
  group: THREE.Group;
  updateStreet: (position: THREE.Vector3, reflections: boolean) => void;
  /** Width of the wet-road mirror image in pixels. */
  setMirror: (width: number) => void;
  collision: SegmentField;
  curve: THREE.CatmullRomCurve3;
  circuit: Circuit;
  spawn: { x: number; z: number; yaw: number };
  length: number;
  /** Swap the simple parked cars for the detailed ones once their models are in. */
  loadFleet: () => Promise<void>;
  /** The lamps that show in damp air. */
  haze: HazeLamp[];
  /** Everything lying about, and whether there is room to stand between it. */
  loadClutter: () => Promise<void>;
  clear: (x: number, z: number) => boolean;
  updateLife: (dt: number, eye: THREE.Vector3) => void;
  stats: { barrierSegments: number; draws: number };
}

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
 * Bayside runs from the boulevard through the flood channel, downtown,
 * the two parking decks and the freight flyover, then back through the port.
 *
 * Everything static is merged or instanced. The only real lights in the whole
 * scene are the car's headlights; every street lamp, window and sign here is
 * emissive geometry plus a fake light pool on the tarmac.
 */
export function buildStreetDistrict(): DistrictBuild {
  const rng = mulberry(20260101);
  const group = new THREE.Group();
  group.name = 'la_district';
  const circuit = buildCircuit();
  const { curve, length, frames, boulevardEnd, collision, start, spawn } = circuit;

  // ---------------------------------------------------------------- road
  const roadGeo = grade(buildRibbon(frames, HALF, 0.02, length));
  const road = new THREE.Mesh(roadGeo, makeAsphaltMaterial());
  road.name = 'road';
  road.receiveShadow = true;
  group.add(road);

  // Ground apron: tarmac yards and lots behind the building line.
  const ground = new THREE.Mesh(
    groundPlane(),
    new THREE.MeshStandardMaterial({
      color: 0x13151b,
      roughnessMap: tiledNoise(220),
      roughness: 0.83,
      metalness: 0.18,
      envMapIntensity: .42,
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
      if (a.distance < boulevardEnd && crossings.some(z => Math.abs((a.pos.z+b.pos.z)/2-z)<5.3)) continue;
      kerbParts.push(stripQuad(a, b, side, inner, inner, 0.0, KERB_HEIGHT));
      paveParts.push(flatStrip(a, b, side, inner, outer, KERB_HEIGHT));
      paveParts.push(stripQuad(a, b, side, outer, outer, 0.0, KERB_HEIGHT));
    }
  }
  const kerb = new THREE.Mesh(
    grade(mergeAll(kerbParts)!),
    new THREE.MeshStandardMaterial({ color: 0x5a5f69, roughness: 0.78, side: THREE.DoubleSide }),
  );
  kerb.name = 'kerbs';
  group.add(kerb);

  const pavement = new THREE.Mesh(
    grade(mergeAll(paveParts)!),
    new THREE.MeshStandardMaterial({
      color: 0x505260, ...paving(), roughness: 0.29, metalness: 0.26, side: THREE.DoubleSide,
    }),
  );
  pavement.material.onBeforeCompile = shader => deepen(shader, .045);
  pavement.name = 'pavement';
  pavement.receiveShadow = true;
  group.add(pavement);

  // ------------------------------------------------------------ buildings
  const cityMats = createCityMaterials();
  const buckets = emptyBuckets();
  const total = frames[frames.length - 1].distance;

  // Hero boulevard: the long run heading up +Z on the west side of the block.
  const junctionDistances = crossings.map(z => distanceAtZ(frames, z, false, boulevardEnd)), last = boulevardEnd + 7;
  for (const side of [-1,1]) {
    // Leave a block open around the start, including the cross-town road.
    let from = distanceAtZ(frames,-139,false,boulevardEnd);
    // Each side street and its garages interrupt the shopfronts.
    for (const to of [...junctionDistances, last]) {
      buildBlock(frames, {
        setback: BUILDING_LINE, side,
        minHeight: 17, maxHeight: 53,
        minWidth: 16, maxWidth: 30,
        shopChance: 0.94, neonChance: 0.85, gap: 2.4,
        startDistance: from, endDistance: to-8, fit: true,
      }, buckets, rng);
      from = to+29;
    }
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
  // Storefronts around the downtown S-bend, and warehouses under the flyover.
  const near = (x:number,z:number) => frames.reduce((best,f) =>
    (f.pos.x-x)**2+(f.pos.z-z)**2 < (best.pos.x-x)**2+(best.pos.z-z)**2 ? f : best).distance;
  for(const side of [-1,1]) {
    for(const [from,to,city] of [
      [near(-157,705),near(97,820),true],
      [near(-12,300),near(-126,341),false],
      [near(318,505),near(460,487),false],
      [near(442,368),near(260,380),false],
    ] as const) {
      buildBlock(frames, {
        setback: city ? 16 : 22, side, startDistance:from, endDistance:to,
        minHeight:city ? 23 : 7, maxHeight:city ? 73 : 15,
        minWidth:18, maxWidth:28, shopChance:city ? .95 : .1,
        neonChance:city ? .88 : .18, gap:city ? 3 : 8, fit:true,
      },buckets,rng);
    }
  }
  finishBlocks(buckets, cityMats, group);

  const yard = buildContainerYard(frames, yardFrom, yardTo, BUILDING_LINE, rng);
  group.add(yard);
  group.add(buildFloodMasts(frames, yardFrom, yardTo, BUILDING_LINE, makeRadialGlow(), rng));
  group.add(buildCranes([
    { x: 550, z: 424, yaw: Math.PI / 2 },
    { x: 480, z: 308, yaw: -.4 },
    { x: 325, z: 571, yaw: Math.PI },
    { x: 150, z: -40, yaw: Math.PI / 2 },
    { x: 150, z: 90, yaw: Math.PI / 2 },
    { x: 150, z: -170, yaw: Math.PI / 2 },
  ]));

  // -------------------------------------------------- lights, palms, props
  const lamps: THREE.Vector3[] = [];
  const north = underground(frames, lamps);
  group.add(buildStreetLights(frames, lamps), north.group);
  const { port, junctions } = buildExpressway(lamps);
  const haze = lamps.map(l => l.x === 122 && l.z >= tunnelEnd && l.z <= tunnelStart ? hanging(l.x, l.y + .6, l.z, 0x58a8ff, .8, .1) : hanging(l.x, l.y, l.z,
    basement(l.x,l.z) ? (l.z < 704 && l.x < 315 ? 0x508fff : 0xd042ff) : 0xff9a48));
  group.add(port,junctions);
  const crossingZ = CROSS_TOWN_Z;
  const crossTown = freeway(true);
  crossTown.group.position.z = crossingZ;
  group.add(crossTown.group);
  for(const s of [-1,1]) {
    for(const dz of [-38,-26,-14,0,14]) {
      const x = s * (dz === 0 ? 5.6 : 9.6);
      lamps.push(new THREE.Vector3(x,4.6,crossingZ+dz));
      haze.push(hanging(x,4.6,crossingZ+dz,dz === 0 ? 0xffac60 : 0xff289e,.63,.14));
    }
  }
  const moon = new THREE.DirectionalLight(0xaabfe2, .34);
  moon.castShadow = true;
  Object.assign(moon.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: .5, far: 60 });
  moon.shadow.camera.updateProjectionMatrix();
  moon.shadow.normalBias = .028;
  moon.shadow.mapSize.set(1024,1024);
  group.add(moon,moon.target);
  const lights = Array.from({ length: 3 }, () => new THREE.PointLight(0xff993e, 0, 28, 2));
  group.add(...lights);
  const palms = boulevard(frames, boulevardEnd);
  const { group: parking, spots, simple } = buildParkedCars(rng,spawn.z);
  let fleet: Awaited<ReturnType<typeof modelFleet>> | undefined;
  group.add(palms, parking);
  group.add(buildOverpass());
  group.add(guardRail(circuit));
  const dressing = buildDressing(circuit);
  group.add(dressing, buildTowers());
  for (const child of group.children) {
    if (['port_viaduct','junctions','container_yard','facades','walls','windows','accents','neon_signs','kanban','billboards','shopfronts','towers','street_lights','flood_masts','overpass','boulevard','guard_rail'].includes(child.name)) {
      child.traverse(object => object.layers.enable(1));
    }
  }
  const life = streetLife(circuit);
  group.add(life.group);
  const reflection = wetRoad(roadGeo);
  // Shift the mirror plane to the local road elevation while keeping its ribbon
  // in world space. The Reflector's local Z axis points up after rotation.
  let planeHeight = 0;
  group.add(reflection);

  // --------------------------------------------------------- start line
  const checks: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 36; i++) {
    const tile = new THREE.PlaneGeometry(.5,.46).rotateX(-Math.PI/2);
    tile.translate(i*.5-8.75,.029,i%2 ? .23 : -.23);
    checks.push(tile);
  }
  const line = new THREE.Mesh(mergeAll(checks)!, wornPaint(0xd6d1c8));
  line.position.copy(start.pos);
  line.rotation.y = Math.atan2(start.tangent.x, start.tangent.z);
  group.add(line);

  return {
    group,
    haze,
    clear(x,z) {
      const local = z-crossingZ;
      return life.clear(x,z) && !(Math.abs(x)>10.55 && [-43,-33,-23,-13,-5.7,5.7,12,22].some(t=>Math.abs(t-local)<1.3));
    },
    loadClutter: life.load,
    updateLife(dt,eye) {
      life.update(dt,eye);
      crossTown.update(dt);
      north.update(dt);
    },
    async loadFleet() {
      fleet = await modelFleet(spots);
      simple.forEach(o => { o.visible = false; });
      parking.add(fleet.group);
    },
    setMirror(width) {
      if (width > 0) reflection.getRenderTarget().setSize(width, Math.round(width * .5625));
    },
    updateStreet(position, reflections) {
      if (parking.visible) fleet?.update(position);
      reflection.visible = reflections;
      const elevation = streetHeight(position.x,position.z);
      if (planeHeight !== elevation) {
        reflection.geometry.translate(0,0,planeHeight-elevation);
        reflection.position.y = elevation+.001;
        planeHeight = elevation;
      }
      moon.target.position.copy(position);
      moon.position.set(position.x-14,27,position.z+11);
      // The two parallel streets are screened from each other by the buildings.
      port.visible = yard.visible = position.x > 26 || Math.abs(position.z) > 190;
      junctions.visible = palms.visible = parking.visible = dressing.visible = position.x < 94 || Math.abs(position.z) > 212;
      lamps.sort((a,b) => a.distanceToSquared(position) - b.distanceToSquared(position));
      lights.forEach((light, i) => {
        light.position.copy(lamps[i]);
        const covered = light.position.x === 122 && light.position.z >= tunnelEnd && light.position.z <= tunnelStart;
        const pit = Math.abs(light.position.x) < 11 && Math.abs(light.position.z - crossingZ) < 43;
        const garage = basement(light.position.x, light.position.z);
        const tunnel = riverTunnel(light.position.x, light.position.z);
        const parkingColor = light.position.z < 704 && light.position.x < 315 ? 0x729eff : 0xe579ff;
        light.color.setHex(garage ? parkingColor : pit && Math.abs(light.position.x)>8 ? 0xff4191 : covered ? 0x7cc4ff : 0xffb26b);
        light.intensity = (garage ? 108 : tunnel ? 142 : pit ? 57 : covered ? 128 : 210) * (1 - THREE.MathUtils.smoothstep(light.position.distanceTo(position), 21, 35));
      });
    },
    collision,
    curve,
    circuit,
    spawn,
    length,
    stats: { barrierSegments: collision.segmentCount, draws: group.children.length },
  };
}

// ---------------------------------------------------------------------------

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
  // Leave open cuts for the river bed and the two basement ramps.
  const apron = (x: number, z: number, w: number, d: number, y = -.05) =>
    new THREE.PlaneGeometry(w,d).rotateX(-Math.PI/2).translate(x,y,z);
  return mergeAll([
    apron(60, 10, 2600, 2600, -12),
    apron(60, -480, 2600, 1620),
    apron(15, 820, 160, 980),
    apron(727.5, 435, 1265, 210),
    apron(-400, 1005, 670, 610),
  ])!;
}

/** Concrete slabs, four by four: each at its own height and shade, with worn corners and open joints. */
function paving() {
  const rng = dice(91), cloud = lattice(rng, 6, 6), fine = lattice(rng, 120, 120), chip = lattice(rng, 30, 30), lie = Array.from({ length: 16 }, () => rng()), shade = Array.from({ length: 16 }, () => rng());
  return pressed(512, 512, 7, (u, v) => {
    const i = Math.floor(u * 4), j = Math.floor(v * 4), f = u * 4 - i, g = v * 4 - j, k = j * 4 + i, edge = Math.min(f, 1 - f, g, 1 - g), worn = .012 + .018 * Math.max(0, chip(u, v) - .55);
    const slab = THREE.MathUtils.smoothstep(edge, worn * .55, worn + .012), tone = (.27 + .16 * shade[k]) * (.74 + .46 * cloud(u, v)) * (.90 + .22 * (fine(u, v) - .5)) * (.07 + .93 * slab);
    return { high: slab * (.80 + .20 * lie[k]) + .04 * fine(u, v) * slab, tone: [tone, tone * .99, tone * 1.03] };
  });
}

function tiledNoise(repeat: number): THREE.Texture {
  const t = makeNoiseTexture(256, 4, 1.2);
  t.repeat.set(repeat, repeat);
  return t;
}

/** Lamp posts: merged poles, emissive heads, and a fake pool on the tarmac. */
function buildStreetLights(frames: Frame[], lamps: THREE.Vector3[]): THREE.Group {
  const out = new THREE.Group();
  out.name = 'street_lights';
  const poles: THREE.BufferGeometry[] = [];
  const heads: THREE.BufferGeometry[] = [];
  const pools: THREE.BufferGeometry[] = [];

  const spacing = 18;
  let next = 11;
  let side = 1;
  for (const f of frames) {
    if (f.distance < next) continue;
    next += spacing;
    side = -side;

    if (f.pos.z > 268) continue;
    if (f.pos.x < 10 && f.pos.z > -223 && f.pos.z < -145) continue;
    if (f.pos.x > 105 && f.pos.z >= tunnelEnd - 3 && f.pos.z <= tunnelStart + 2) continue;
    if (f.pos.x > 105 && f.pos.z < -105 && f.pos.z > -222) continue;
    const bx = f.pos.x + f.right.x * (HALF + 2.2) * side;
    const bz = f.pos.z + f.right.z * (HALF + 2.2) * side;
    const yaw = Math.atan2(f.tangent.x, f.tangent.z);

    const pole = new THREE.CylinderGeometry(0.085, 0.14, 7.0, 8);
    pole.translate(bx, 3.5, bz);
    poles.push(pole.toNonIndexed());

    const arm = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0,6.97,0), new THREE.Vector3(0,8.43,0),
      new THREE.Vector3(side*3.5,8.34,0)), 8,.072,6);
    arm.rotateY(yaw);
    arm.translate(bx,0,bz);
    poles.push(arm.toNonIndexed());

    const hx = bx - f.right.x * 3.5 * side;
    const hz = bz - f.right.z * 3.5 * side;
    const housing = new THREE.BoxGeometry(1.05,.16,.48).rotateY(yaw);
    poles.push(housing.translate(hx,8.35,hz));
    const head = new THREE.BoxGeometry(0.87, 0.12, 0.39);
    head.rotateY(yaw);
    head.translate(hx, 8.2, hz);
    heads.push(head.toNonIndexed());

    const pool = new THREE.PlaneGeometry(12, 18);
    pool.rotateX(-Math.PI / 2);
    pool.translate(hx, 0.05, hz);
    pools.push(pool.toNonIndexed());
    lamps.push(new THREE.Vector3(hx, 7.94 + streetHeight(hx,hz), hz));
  }

  out.add(new THREE.Mesh(grade(mergeAll(poles)!),
    new THREE.MeshStandardMaterial({ color: 0x1b1f28, roughness: 0.6, metalness: 0.5 })));
  out.add(new THREE.Mesh(grade(mergeAll(heads)!),
    new THREE.MeshStandardMaterial({
      color: 0x15181f, emissive: PALETTE.amber, emissiveIntensity: 7, roughness: 0.4,
    })));
  const poolMesh = new THREE.Mesh(grade(mergeAll(pools)!), new THREE.MeshBasicMaterial({
    map: makeRadialGlow(), color: PALETTE.amber, transparent: true, opacity: 0.034,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  poolMesh.renderOrder = 1;
  out.add(poolMesh);
  return out;
}

/** Parked cars, instanced: body shell plus glass and lamps. */
function buildParkedCars(rng: () => number, spawnZ: number) {
  const out = new THREE.Group();
  out.name = 'parked_cars';

  const spots: ParkingSpot[] = [];
  const palette = [0x14161c, 0xb9bcc2, 0x7a1a20, 0x17426e, 0xd9dadc, 0x4b4f58, 0x2c1a4a, 0x0f4a3a, 0xc26a12, 0x090a0c];
  // In the closed-off side streets, nose out, where they can be seen without being in the way.
  for (const z of crossings) for (const side of [-1, 1]) for (const edge of [-1, 1]) {
    for (let x = 16.5 + rng() * 3; x < 36; x += 6.4 + rng() * 4) spots.push({
      x: side * x, z: z + edge * 3.9,
      yaw: -side * Math.PI / 2 + (rng() - .5) * .06,
      tint: new THREE.Color(palette[Math.floor(rng() * palette.length)]),
    });
  }

  for (const s of [-1,1]) for (const dz of [-17,-14,-8,-5,-2,2,5,8,24,28,32,36,40,47,51]) {
    spots.push({x:s*15.1,z:spawnZ+dz,yaw:-s*1.27+(rng()-.5)*.18,tint:new THREE.Color(palette[Math.floor(rng()*palette.length)])});
  }
  const simple = [parkedFleet(spots.filter((_,i) => i % 3 !== 0), false), parkedFleet(spots.filter((_,i) => i % 3 === 0), true)];
  // Contact shadows stay whichever cars are drawn above them.
  const shadow = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.9,5.6).rotateX(-Math.PI/2), new THREE.MeshBasicMaterial({
    map: makeRadialGlow(), color: 0x000000, transparent: true, opacity: .95, depthWrite: false,
  }), spots.length);
  spots.forEach((s,i) => shadow.setMatrixAt(i, new THREE.Matrix4().makeRotationY(s.yaw).setPosition(s.x,.036,s.z)));
  shadow.renderOrder = 1;
  out.add(...simple, shadow);

  // Underglow beneath the ones whose owners are showing off.
  const glowParts: THREE.BufferGeometry[] = [];
  const colours = [0x1f6bff, 0xb01cff, 0xff1c6b, 0x12d6a0];
  spots.forEach((s, i) => {
    if (i % 4 !== 1) return;
    const g = new THREE.PlaneGeometry(4.6, 7.4).rotateX(-Math.PI / 2).rotateY(s.yaw).translate(s.x, 0.045, s.z);
    const c = new THREE.Color(colours[(i >> 2) % 4]), rgb = new Float32Array(12);
    for (let k = 0; k < 4; k++) c.toArray(rgb, k * 3);
    glowParts.push(g.setAttribute('color', new THREE.BufferAttribute(rgb, 3)));
  });
  if (glowParts.length) {
    const glow = new THREE.Mesh(mergeAll(glowParts)!, new THREE.MeshBasicMaterial({
      map: makeRadialGlow(), vertexColors: true, transparent: true, opacity: 0.34,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    glow.renderOrder = 2;
    out.add(glow);
  }
  return { group: out, spots, simple };
}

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

  for (const x of [66, 102, 142, 178]) {
    const pier = new THREE.BoxGeometry(3.4, 9.0, 5.4);
    pier.translate(x, 4.5, 30);
    parts.push(pier);
    const cap = new THREE.BoxGeometry(5.0, 1.0, 14);
    cap.translate(x, 9.0, 30);
    parts.push(cap);
  }

  const stone = new THREE.MeshStandardMaterial({ color: 0x2b2e35, roughness: 0.93, metalness: 0.03 });
  stone.onBeforeCompile = shader => weathered(shader);
  out.add(new THREE.Mesh(mergeAll(parts)!, stone));

  // Sodium strip along the underside: the signature look of a road underpass.
  const strip = new THREE.BoxGeometry(148, 0.16, 0.5);
  strip.translate(122, 8.6, 30);
  out.add(new THREE.Mesh(strip, new THREE.MeshStandardMaterial({
    color: 0x14161c, emissive: 0xffb45a, emissiveIntensity: 2.2, roughness: 0.4,
  })));
  return out;
}

/**
 * The guard rail along the kerb. It stands exactly where cars are stopped, so there is nothing
 * on the lap you can hit without seeing it. In the bends it is banded red and white.
 */
function guardRail(circuit: Circuit) {
  const { frames, clearance, start } = circuit;
  const group = new THREE.Group();
  group.name = 'guard_rail';
  const beam: [out: number, y: number][] = [[0,.40],[-.05,.46],[-.05,.54],[0,.60],[0,.64],[-.05,.70],[-.05,.78],[0,.84]];
  const position: number[] = [], color: number[] = [];
  const posts: THREE.BufferGeometry[] = [], studs: THREE.BufferGeometry[] = [], panels: THREE.BufferGeometry[] = [], arrows: THREE.BufferGeometry[] = [];
  const white = [.92,.94,.97], red = [.86,.03,.04];
  frames.forEach((a, i) => {
    const b = frames[(i + 1) % frames.length];
    // The grid has its concrete and the port road its parapets.
    if (Math.abs(a.distance - start.distance - 6) < 24.5 && a.distance < 110) return;
    if (a.pos.x > 100 && a.pos.z < PORT_FROM && a.pos.z > PORT_TO - 1) return;
    const bend = a.pos.z < 270 && Math.abs(a.right.z) > .06, yaw = Math.atan2(a.tangent.x, a.tangent.z);
    for (const side of [-1, 1]) {
      const wa = clearance(a.distance) + .19, wb = clearance(b.distance) + .19;
      const at = (f: Frame, w: number, y: number) => [f.pos.x + f.right.x * w * side, y, f.pos.z + f.right.z * w * side];
      const shade = bend && i % 2 ? red : white;
      for (let k = 1; k < beam.length; k++) {
        const [o0, y0] = beam[k - 1], [o1, y1] = beam[k];
        const p = at(a, wa + o0, y0), q = at(b, wb + o0, y0), r = at(b, wb + o1, y1), s = at(a, wa + o1, y1);
        position.push(...(side > 0 ? [...p, ...r, ...q, ...p, ...s, ...r] : [...p, ...q, ...r, ...p, ...r, ...s]));
        for (let n = 0; n < 6; n++) color.push(...shade);
      }
      const [px, , pz] = at(a, wa + .08, 0);
      posts.push(new THREE.BoxGeometry(.11, .9, .11).rotateY(yaw).translate(px, .45, pz));
      if (i % 2 === 0) {
        const [sx, , sz] = at(a, wa, 0);
        studs.push(new THREE.BoxGeometry(.05, .07, .10).rotateY(yaw).translate(sx, .90, sz));
      }
    }
    // Arrows on the outside of the return bends, just behind the rail.
    if (i % 3 || a.pos.z > -292) return;
    const turn = yaw + Math.PI - .6, w = clearance(a.distance) + 1;
    const x = a.pos.x + a.right.x * w, z = a.pos.z + a.right.z * w;
    posts.push(new THREE.BoxGeometry(.12, 1.4, .12).translate(x, .7, z));
    panels.push(new THREE.BoxGeometry(2.1, 1.3, .16).rotateY(turn).translate(x, 1.95, z));
    for (const sign of [-1, 1]) {
      arrows.push(new THREE.BoxGeometry(1.0, .2, .055).rotateZ(sign * .62).rotateY(turn)
        .translate(x + Math.sin(turn) * .11, 1.95 + sign * .245, z + Math.cos(turn) * .11));
    }
  });
  const rail = new THREE.BufferGeometry();
  rail.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  rail.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  group.add(new THREE.Mesh(grade(rail), new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .46, metalness: .15, side: THREE.DoubleSide,
  })));
  group.add(new THREE.Mesh(grade(mergeAll(posts)!), new THREE.MeshStandardMaterial({ color: 0x697385, metalness: .56, roughness: .5 })));
  group.add(new THREE.Mesh(grade(mergeAll(panels)!), new THREE.MeshStandardMaterial({ color: 0x11121b })));
  group.add(new THREE.Mesh(grade(mergeAll([...studs, ...arrows])!), new THREE.MeshBasicMaterial({ color: new THREE.Color(2, .51, .04) })));
  return group;
}
