import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clouds } from './arena/kit';
import { makeSoftMask } from './roadkit';

/**
 * What people leave behind in a place: fittings on the walls, tools, tyres, bikes, drinks and rubbish.
 * The shapes come from art/scripts/build_clutter.py. Every one of them is drawn in a single call, and a small one is
 * left out as soon as it is too far away to be seen.
 */

/** How far off each thing is still drawn, in metres. */
const REACH = {
  junction: 80, junction_open: 70, camera: 70, dome: 45, extinguisher: 70, extinguisher_sign: 70, fan: 140, vent: 80, drain: 40, channel: 32,
  tyre: 75, tyres: 130, wheel: 75, toolbox: 60, chest: 110, jack: 60, stands: 50, drum: 120, jerry: 60, carton: 70, carton_open: 70, pallet: 90, sack: 80,
  cup: 30, cup_fallen: 30, can: 26, can_crushed: 24, bottle: 28, bag: 32, papers: 30, bucket: 55, chair: 90, cooler: 75, generator: 90, worklight: 150, speaker: 130, desk: 95,
  bin: 110, cable_drum: 100, sportbike: 100, roadster: 100,
};
export type Thing = keyof typeof REACH;
/** How dark the floor is under those that touch it. What stands on legs lets light in below. */
const SHADE: Partial<Record<Thing, number>> = {
  tyre: .85, tyres: .9, wheel: .7, toolbox: .8, chest: .75, jack: .6, stands: .35, drum: .9, jerry: .8, carton: .85, carton_open: .85, pallet: .7, sack: .85, cup: .6, cup_fallen: .55, can: .6, can_crushed: .6,
  bottle: .6, bag: .7, papers: .3, bucket: .8, chair: .35, cooler: .85, generator: .6, worklight: .2, speaker: .9, desk: .25, bin: .85, cable_drum: .85, sportbike: .6, roadster: .6,
};

export interface Placed { thing: Thing; x: number; y: number; z: number; yaw: number; tint: THREE.Color; size: number; pitch: number; roll: number }
type Shader = THREE.WebGLProgramParametersWithUniforms;
/** Gives a material whatever light the place has. */
export type Lighting = (material: THREE.MeshStandardMaterial, patch: (shader: Shader) => void, key: string) => THREE.Material;

const WHITE = new THREE.Color(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);
export const DRINKS = [0xb41f1f, 0x1b55a8, 0x2c8f4a, 0xc9a21a, 0x1a1c22, 0xd9dadc, 0xd0581a], CLOTH = [0x1d2f55, 0x7a1f22, 0x22422c, 0x26272b, 0x8a5a1c], DRUMS = [0x174a86, 0x8c2417, 0x2f5b3a, 0x8a8d92, 0xb0761a], COATS = [0xa01318, 0x101114, 0x12409c, 0xe6e7ea, 0x2f7a33, 0xd0740e, 0x4a1a74];

/** What a face is made of arrives as the fourth number of its colour. */
function finishes(shader: Shader, time: { value: number }, spin: boolean): void {
  shader.uniforms.uClouds = { value: clouds() };
  shader.uniforms.uTurn = time;
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vMade; varying vec3 vSpot; uniform float uTurn;')
    .replace('#include <color_vertex>', `#include <color_vertex>
      vMade = color.a; vSpot = position;
      #ifdef USE_BATCHING
        vSpot += getBatchingMatrix(getIndirectIndex(gl_DrawID))[3].xyz * 1.73;
      #endif
      // Only one of the finishes takes the colour of its copy.
      if (abs(color.a - .6) > .09) vColor.rgb = color.rgb;`)
    .replace('#include <begin_vertex>', spin ? `#include <begin_vertex>
      float turn = uTurn * (3. + 4. * fract(instanceMatrix[3].x * .37 + instanceMatrix[3].z * .71)); mat2 round = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
      transformed.xy = round * transformed.xy; objectNormal.xy = round * objectNormal.xy;` : '#include <begin_vertex>');
  if (!/uniform sampler2D uClouds/.test(shader.fragmentShader)) shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uClouds;');
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vMade; varying vec3 vSpot;')
    .replace('#include <color_fragment>', `#include <color_fragment>
      float soil = texture2D(uClouds, vec2(vSpot.x + vSpot.y * .6, vSpot.z - vSpot.y * .8) * .83).r, grain = texture2D(uClouds, vec2(vSpot.x - vSpot.y, vSpot.z + vSpot.y) * 4.1).r;
      diffuseColor.rgb *= .62 + .62 * soil + .22 * (grain - .5);
      if (vMade > .9) diffuseColor.rgb = vec3(0.);`)
    .replace('#include <roughnessmap_fragment>', `
      float roughnessFactor = vMade > .7 ? .30 : vMade > .5 ? .24 : vMade > .3 ? .36 : vMade > .1 ? .72 : .93;
      roughnessFactor = clamp(roughnessFactor + (soil - .5) * .42 + (grain - .5) * .14, .08, 1.);`)
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMade > .7 && vMade < .9 ? .82 : 0.;')
    .replace('#include <emissivemap_fragment>', 'if (vMade > .9) totalEmissiveRadiance += vColor.rgb * 4.;');
}

let shapes: Promise<Map<string, THREE.BufferGeometry>> | undefined;
function loadShapes(): Promise<Map<string, THREE.BufferGeometry>> {
  return shapes ??= (async () => {
    const draco = new DRACOLoader().setDecoderPath('draco/'), { scene } = await new GLTFLoader().setDRACOLoader(draco).loadAsync('models/clutter.glb');
    draco.dispose();
    const all = new Map<string, THREE.BufferGeometry>();
    scene.updateMatrixWorld(true);
    scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { const g = m.geometry; g.applyMatrix4(m.matrixWorld); g.computeBoundingBox(); all.set(m.name, g); } });
    return all;
  })();
}

export class Clutter {
  readonly placed: Placed[] = [];

  /** `yaw` is the way its front looks. */
  put(thing: Thing, x: number, y: number, z: number, yaw = 0, tint: THREE.ColorRepresentation = WHITE, { size = 1, pitch = 0, roll = 0 } = {}): void {
    this.placed.push({ thing, x, y, z, yaw, tint: new THREE.Color(tint), size, pitch, roll });
  }

  /** Whether somebody could stand at a place without a foot in something. */
  clear(x: number, z: number, room = .42): boolean {
    const wide: Partial<Record<Thing, number>> = { chest: .5, sportbike: .8, roadster: .8, speaker: .5, desk: .75, generator: .45, drum: .35, tyres: .4, pallet: .7, bin: .5, cable_drum: .5, worklight: .5, chair: .35, cooler: .35, sack: .35, wheel: .4, jack: .5, carton: .3, carton_open: .4 };
    return this.placed.every(p => { const w = wide[p.thing]; return !w || Math.abs(p.y) > 2 || (p.x - x) ** 2 + (p.z - z) ** 2 > (w + room) ** 2; });
  }

  async finish(light: Lighting) {
    const all = await loadShapes(), group = new THREE.Group(), list = this.placed, time = { value: 0 };
    group.name = 'clutter';
    if (!list.length) return { group, update(): void { /* nothing to do */ } };
    const used = [...new Set(list.map(p => p.thing))], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), at = new THREE.Vector3(), scale = new THREE.Vector3();
    const matrix = (p: Placed) => m.compose(at.set(p.x, p.y, p.z), q.setFromEuler(e.set(p.pitch, p.yaw, p.roll)), scale.setScalar(p.size));
    const count = (pick: 'points' | 'corners') => used.reduce((n, t) => { const g = all.get(t)!; return n + (pick === 'points' ? g.attributes.position.count : g.index!.count); }, 0);
    const make = (spin: boolean) => light(new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: .8 }), shader => finishes(shader, time, spin), spin ? 'clutter-spin' : 'clutter');
    const mesh = new THREE.BatchedMesh(list.length, count('points'), count('corners'), make(false)), ids = new Map(used.map(t => [t, mesh.addGeometry(all.get(t)!)]));
    mesh.name = 'clutter_things';
    mesh.sortObjects = false;
    mesh.receiveShadow = true;
    const own = list.map(p => { const id = mesh.addInstance(ids.get(p.thing)!); mesh.setMatrixAt(id, matrix(p)); mesh.setColorAt(id, p.tint); mesh.setVisibleAt(id, false); return id; });
    group.add(mesh);

    // A soft dark patch where things meet the floor.
    const standing = list.filter(p => SHADE[p.thing]);
    if (standing.length) {
      const patch = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0, alphaMap: makeSoftMask(), transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }), standing.length);
      const material = patch.material as THREE.MeshBasicMaterial;
      // How dark each one is comes in with its colour.
      material.onBeforeCompile = shader => { shader.fragmentShader = shader.fragmentShader.replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vColor.r; diffuseColor.rgb = vec3(0.);'); };
      material.customProgramCacheKey = () => 'clutter-shade';
      standing.forEach((p, i) => {
        const box = all.get(p.thing)!.boundingBox!, w = box.max.x - box.min.x, d = box.max.z - box.min.z, c = new THREE.Vector3((box.max.x + box.min.x) / 2, 0, (box.max.z + box.min.z) / 2).applyAxisAngle(UP, p.yaw);
        patch.setMatrixAt(i, m.compose(at.set(p.x + c.x, p.y + .008, p.z + c.z), q.setFromAxisAngle(UP, p.yaw), scale.set(w * 1.34 + .07, 1, d * 1.34 + .07)));
        patch.setColorAt(i, new THREE.Color().setScalar(SHADE[p.thing]!));
      });
      patch.name = 'clutter_shade';
      patch.renderOrder = 2;
      group.add(patch);
    }
    const fans = list.filter(p => p.thing === 'fan');
    if (fans.length) {
      const blades = new THREE.InstancedMesh(all.get('fan_blades')!, make(true), fans.length);
      fans.forEach((p, i) => blades.setMatrixAt(i, matrix(p)));
      blades.name = 'clutter_fans';
      group.add(blades);
    }
    let turn = 0;
    const reach = list.map(p => REACH[p.thing] * Math.max(1, p.size)), shown = new Uint8Array(list.length);
    const look = (i: number, eye: THREE.Vector3) => {
      const p = list[i], d = Math.hypot(p.x - eye.x, p.z - eye.z), on = d < reach[i] + (shown[i] ? 4 : 0) ? 1 : 0;
      if (on !== shown[i]) { shown[i] = on; mesh.setVisibleAt(own[i], on === 1); }
    };
    let first = true;
    return {
      group,
      update(dt: number, eye: THREE.Vector3): void {
        time.value += dt;
        // A sixth of them each frame is often enough, except the first time.
        const step = first ? 1 : 6;
        for (let i = first ? 0 : turn; i < list.length; i += step) look(i, eye);
        turn = (turn + 1) % 6; first = false;
      },
    };
  }
}
export type ClutterMesh = Awaited<ReturnType<Clutter['finish']>>;

/** A cable that hangs between two places, as a list of points. `sag` is how far its middle drops. */
export function hanging(a: THREE.Vector3, b: THREE.Vector3, sag: number, pieces = 10): THREE.Vector3[] {
  return Array.from({ length: pieces + 1 }, (_, k) => { const t = k / pieces; return a.clone().lerp(b, t).setY(a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t)); });
}
export const cable = (points: THREE.Vector3[], radius = .012, sides = 4): THREE.BufferGeometry => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), Math.max(4, (points.length - 1) * 2), radius, sides);
