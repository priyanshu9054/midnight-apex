import * as THREE from 'three';
import { Air, DAYS, air, noiseAt } from './air';
import { Grass, Trees } from './flora';
import { loadFlora } from './growth';
import { Land, buildRoad, buildSea, groundTexture } from './ground';
import { liveOnIsland } from './lived';
import { Roadside } from './roadside';
import { buildStage } from './stage';
import { usePuddles } from '../puddles';
import { Rain } from './Rain';
import { islandHeight } from './terrain';

/** Aoba Island by day, by night and in the rain. */
export async function buildIsland(renderer: THREE.WebGLRenderer, scene: THREE.Scene, day = 0) {
  const flora = await loadFlora();
  const stage = buildStage();
  const group = new THREE.Group();
  group.name = 'island';
  // Houses first: they clear the grass from their yards.
  const roadside = new Roadside(), land = new Land(), sea = buildSea(), grass = new Grass(groundTexture());
  const trees = new Trees(renderer, flora, roadside.keepClear, roadside.gardens), rain = new Rain();
  for (const post of [...roadside.posts, ...trees.trunks]) stage.collision.add(post);
  group.add(land.mesh, buildRoad(), sea, ...grass.meshes, trees.group, roadside.group, rain.mesh);
  const life = await liveOnIsland(roadside.people, roadside.poles).catch(error => { console.warn('[props] could not be loaded', error); return undefined; });
  if (life) group.add(life.group);
  const sky = new Air(renderer, scene, day);
  // The low places of the road, as its shader finds them, filled as far as it has rained.
  usePuddles((x, z) => {
    const low = noiseAt(x * .011, z * .011, 1) * .55 + noiseAt(x * .071, z * .071, 0) * .35 + .06;
    return THREE.MathUtils.smoothstep(low, .50, .66) * THREE.MathUtils.smoothstep(air.uWet.value, .35, 1);
  });
  // The player's headlights. Always there, dimmed to nothing by day, since shaders are built for a fixed set of lights.
  const beam = new THREE.SpotLight(0xfff0d8, 0, 170, .46, .85, 1.1);
  group.add(beam, beam.target);
  stage.setWet(sky.current.wet);
  return {
    group, circuit: stage, collision: stage.collision, spawn: stage.spawn, length: stage.length,
    stats: { barrierSegments: stage.collision.segments.segmentCount + stage.collision.count },
    air: sky, people: roadside.people, trees,
    /** Point the headlights from a car at `at` that faces `yaw`. */
    headlights(at: THREE.Vector3, yaw: number): void {
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      // Higher than the real lamps, so a flat road catches enough of the light to see by.
      beam.position.set(at.x + sin * 1.2, at.y + 2.7, at.z + cos * 1.2);
      beam.target.position.set(at.x + sin * 34, islandHeight(at.x + sin * 34, at.z + cos * 34) + .5, at.z + cos * 34);
      beam.intensity = 520 * sky.current.dark ** 2;
    },
    /** 0 to 1: how much of the grass to draw, and how far out trees are drawn in full. */
    setGrass(share: number) { grass.density = share; trees.reach = 22 + 28 * share; },
    /** Move on to the next kind of day. */
    nextDay(): string {
      sky.set((sky.day + 1) % DAYS.length);
      stage.setWet(DAYS[sky.day].wet);
      return sky.name;
    },
    update(dt: number, camera: THREE.PerspectiveCamera): void {
      sky.update(dt, camera);
      land.update(camera.position);
      trees.update(camera.position);
      life?.update(dt, camera.position);
      roadside.light(sky.current.dark);
      rain.update(sky.current.rain);
      sea.position.x = camera.position.x; sea.position.z = camera.position.z;
    },
  };
}
export type Island = Awaited<ReturnType<typeof buildIsland>>;
