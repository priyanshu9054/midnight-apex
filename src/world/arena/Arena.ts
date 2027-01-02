import * as THREE from 'three';
import type { CarPhysics } from '../../car/CarPhysics';
import type { Spectator } from '../Crowd';
import { freeway } from '../freeway';
import { modelFleet, type ParkingSpot } from '../parked';
import { hanging } from '../../core/DepthFx';
import { Kit, Lamps, NIGHT } from './kit';
import { loadHall, type Hall } from './garage';
import { indoors } from './hall';
import { buildGround, buildSkyline, buildWater, SHORE } from './harbor';
import { buildLandmarks } from './landmarks';
import { Glows, NearLights } from './lights';
import { buildLoose } from './loose';
import { containers, cranes, fence, floodMasts, lampPosts, Taken } from './props';
import { buildBarriers, buildRoad } from './road';
import { buildStage } from './stage';
import { liveIn } from './lived';
import { buildDrips } from '../drips';
import type { ClutterMesh } from '../clutter';
import type { Wall } from '../graffiti';
import { arenaHeight, branchAt, branchLength, sectionAt, spot, warehouse, zones } from './layout';

const shedAt = branchAt((warehouse.from + warehouse.to) / 2), shedHalf = (warehouse.to - warehouse.from) / 2;

/** Warm bulbs on a wire, all in one call. */
function strings(at: THREE.Vector3[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.036, 1).scale(1, 1.25, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .60, .26).multiplyScalar(4.5) }), Math.max(1, at.length)), m = new THREE.Matrix4();
  at.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
  mesh.name = 'bulbs';
  mesh.layers.enable(1);
  mesh.computeBoundingSphere();
  return mesh;
}

/** Harbor Eight: garage, drag straight, container yard with a way through a warehouse, bridge and sweeper. */
export function buildArena() {
  const circuit = buildStage(), group = new THREE.Group();
  group.name = 'arena';
  const lamps = new Lamps(), glows = new Glows(), taken = new Taken(), people: Spectator[] = [], cars: ParkingSpot[] = [], walls: Wall[] = [];
  const perimeter = new Kit(), heroes = new Kit(), rigs = new Kit(), deck = new Kit();

  // Where things stand is settled first, since every lamp has to be known before its light is worked out.
  const landmarks = buildLandmarks({ kit: heroes, lamps, glows, taken, people, cars, walls });
  const posts = lampPosts(lamps, glows, taken);
  floodMasts(rigs, lamps, glows, taken);
  cranes(perimeter, lamps, glows, taken);
  const stacks = containers(perimeter, lamps, taken, walls), wire = fence(perimeter), loose = buildLoose(lamps);
  const ground = buildGround(perimeter, lamps), water = buildWater();
  const life = liveIn({ kit: heroes, taken, people, cars, walls, shed: landmarks.shed }), drips = buildDrips(life.leaks, life.seeps);
  lamps.bake();

  const road = buildRoad(deck, lamps);
  road.group.add(deck.finish('deck', lamps));
  const props = perimeter.finish('perimeter_props', lamps);
  props.add(buildBarriers(lamps), wire, posts, stacks.group, ground, water.mesh, buildSkyline(), loose.group);
  const hero = heroes.finish('hero_landmarks', lamps);
  hero.add(landmarks.group);
  const lighting = rigs.finish('lighting_rigs', lamps), near = new NearLights(lamps);
  lighting.add(landmarks.signs, ...glows.finish(), near.group);
  group.add(road.group, props, hero, lighting, drips.group);
  const paint = life.paint.finish((material, patch, key) => lamps.light(material, patch, key));
  if (paint) { paint.layers.enable(1); group.add(paint); }
  group.add(strings(life.bulbs));
  // None of it ever moves, so its place in the world is worked out once.
  group.updateMatrixWorld(true);
  group.traverse(o => { if (o !== road.wet.mirror && !(o as THREE.Light).isLight && o.parent?.name !== 'near_lights') o.matrixAutoUpdate = false; });

  const flyover = freeway(false);
  flyover.group.position.set(-98,0,77.151);
  flyover.group.rotation.y = Math.PI/2;
  group.add(flyover.group);
  let fleet: Awaited<ReturnType<typeof modelFleet>> | undefined, hall: Hall | undefined, things: ClutterMesh | undefined;
  return {
    group, circuit, collision: circuit.collision, spawn: circuit.spawn, length: circuit.length, people,
    stats: { barrierSegments: circuit.collision.count, lamps: lamps.list.length, boards: landmarks.boards, containers: stacks.count, loose: loose.count, people: people.length, cars: cars.length },
    /** The lamps that show in damp air: wide under the roof of the garage, in cones from the posts and masts. */
    haze: lamps.list.map(l => hanging(l.x, l.y, l.z, l.color, THREE.MathUtils.clamp(l.power / 230, .35, l.y > 15 ? 2.4 : 1.2), l.y - arenaHeight(l.x, l.z, l.y) > 6 ? .42 : .05)),
    /** What falls on the crowd: warm lamps from above, a little back from the ground. */
    lamplight: { sky: new THREE.Color(.62, .38, .20), ground: new THREE.Color(.07, .08, .14) },
    /** For the map of the whole track. */
    chart: {
      land: [...SHORE, [-900, 1100], [-900, -900]] as [number, number][],
      places: [
        ...zones.filter(z => z.from !== undefined).map(z => { const p = sectionAt((z.from! + z.to!) / 2).pos; return { name: z.name, x: p.x, z: p.z }; }),
        (() => { const p = branchAt(branchLength / 2).pos; return { name: 'Shortcut', x: p.x, z: p.z, shortcut: true }; })(),
      ],
    },
    /** Haze in the colour of the night, so that the far shore fades into it. */
    air(scene: THREE.Scene, sky: THREE.Mesh): void {
      (sky.material as THREE.MeshBasicMaterial).color.set(0xc8cee0);
      scene.fog = new THREE.FogExp2(NIGHT, .0032);
      scene.background = new THREE.Color(NIGHT);
    },
    /** Places to record what the surroundings look like, for reflections. */
    vantage: [57, 150, 280, 440, 600, 760, 900, 1120, 1400, 1781, 2100, 2420, 2700, 2900].map(d => { const p = spot(sectionAt(d), 0); return new THREE.Vector3(p.x, p.y + 1.6, p.z); }),
    async loadHall(): Promise<void> { hall = await loadHall(); hero.add(hall.group); hall.group.updateMatrixWorld(true); },
    async loadClutter(): Promise<void> { things = await life.things.finish((material, patch, key) => lamps.light(material, patch, key)); hero.add(things.group); },
    async loadFleet(): Promise<void> { fleet = await modelFleet(cars); hero.add(fleet.group); },
    /** How closed in a place is, 0 under the sky to 1 in the middle of the garage. For the echo. */
    enclosed(x: number, z: number): number {
      const shed = THREE.MathUtils.clamp((shedHalf + 3 - Math.hypot(x - shedAt.pos.x, z - shedAt.pos.z)) / 8, 0, 1);
      return Math.max(indoors(x, z, 16), shed * .85, Math.abs(x+98)<10 && Math.abs(z-77)<12 ? .72 : 0);
    },
    setMirror(width: number): void { if (width > 0) road.wet.mirror.getRenderTarget().setSize(width, Math.round(width * .5625)); },
    updateStreet(position: THREE.Vector3, reflections: boolean): void {
      fleet?.update(position);
      road.wet.mirror.visible = reflections;
      road.wet.level(position.y);
      near.update(position, indoors(position.x, position.z));
    },
    update(dt: number, racers: readonly CarPhysics[], eye: THREE.Vector3): void {
      water.time.value += dt;
      flyover.update(dt);
      hall?.update(racers[0], 60, dt);
      things?.update(dt, eye);
      drips.update(dt);
      if (dt > 0) loose.update(dt, racers, eye);
    },
  };
}
export type Arena = ReturnType<typeof buildArena>;
