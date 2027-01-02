import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { Figure, type PeopleModels } from '../world/People';
import { DENT_GLSL, Damage, type WearUniforms } from './Damage';
import { inksFor, isSignature, makeBadge, makeLivery, makePlate, tyreTextures, type LiveryStyle, makeDials, DIALS, SPEEDO } from './carTextures';

/** Licensed source models, converted by art/scripts/import_cars.py. See CREDITS.md. */
export type CarId = 'r34' | 'supra' | 'rx7' | 'evo' | 's15' | 'r32' | 'charger' | 'mustang' | 'lykan' | 'daytona' | 's2000' | 'eclipse';
type Role = 'paint' | 'solid' | 'glass' | 'lens' | 'headlight' | 'taillight' | 'reverse' | 'rubber';
type Part = { role: Role; geometry: THREE.BufferGeometry };

/** Geometry and anchor points shared by every car of one model. */
export interface CarTemplate {
  id: CarId;
  body: Part[][];
  wheel: Part[][];
  caliper: Part[];
  /** Hub centres in the order the physics uses: front left, front right, rear left, rear right. */
  hubs: THREE.Vector3[];
  exhausts: THREE.Vector3[];
  headlights: THREE.Vector3[];
  taillights: THREE.Vector3[];
  plate: THREE.Vector3;
  radius: number;
  /** Where the driver sits. */
  seat: THREE.Vector3;
  /** The steering wheel, its middle, the way it faces and its radius. */
  steer: Ray & { parts: Part[] };
  dials?: Cluster;
  disc: Ray;
  fan?: { parts: Part[]; at: THREE.Vector3 };
}
interface Ray { at: THREE.Vector3; way: THREE.Vector3; size: number }
/** A pane of lit dials: its middle, size and lean away from the driver. */
interface Cluster { x: number; y: number; z: number; w: number; h: number; lean: number }
const R34_DIALS: Cluster = { x: -.334, y: .867, z: .4935, w: .31, h: .105, lean: .328 };
const clusterAt = ({ at, way, size }: Ray): Cluster => ({ x: at.x, y: at.y, z: at.z, w: size, h: size * .339, lean: Math.atan2(way.z, way.y) });

export interface CarLook {
  paint: number;
  /** 0 is solid colour, 1 is full metallic flake. */
  flake?: number;
  livery?: LiveryStyle;
  alloy?: number;
  plate?: string;
}

const templates = new Map<CarId, Promise<CarTemplate>>();
let loader: GLTFLoader | undefined;

export function loadCarTemplate(id: CarId): Promise<CarTemplate> {
  let pending = templates.get(id);
  if (!pending) {
    if (!loader) {
      const draco = new DRACOLoader();
      draco.setDecoderPath('draco/');
      loader = new GLTFLoader().setDRACOLoader(draco);
    }
    pending = loader.loadAsync(`models/cars/${id}.glb`).then(gltf => readTemplate(id, gltf.scene));
    pending.catch(() => templates.delete(id));
    templates.set(id, pending);
  }
  return pending;
}

function readTemplate(id: CarId, root: THREE.Object3D): CarTemplate {
  root.updateMatrixWorld(true);
  const parts = (node: string): Part[] => {
    const found: Part[] = [];
    root.getObjectByName(node)?.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const role = mesh.name.slice(node.length + 1) as Role;
      found.push({ role, geometry: packGeometry(mesh.geometry, role) });
    });
    return found;
  };
  const at = (name: string) => root.getObjectByName(name)?.position.clone();
  /** Two markers: a place, and the way and how far to the second. */
  const ray = (name: string, otherwise: number[] = [0, 0, 0], reach = 1) => {
    const from = at(name), to = at(name + '_to');
    const way = from && to ? to.sub(from) : new THREE.Vector3(0, reach, 0), size = way.length();
    return { at: from ?? new THREE.Vector3(...otherwise), way: way.divideScalar(size || 1), size };
  };
  const all = (...names: string[]) => names.map(at).filter((p): p is THREE.Vector3 => !!p);
  const body = [0, 1, 2].map(i => parts(`LOD${i}_body`));
  if (!body.every(level => level.length)) throw new Error(`${id}.glb is missing a level of detail`);
  const hubs = all('wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR');
  if (hubs.length !== 4) throw new Error(`${id}.glb is missing a wheel`);
  return {
    id, body, hubs,
    wheel: [parts('LOD0_wheel'), parts('LOD1_wheel')],
    caliper: parts('LOD0_caliper'),
    exhausts: all('exhaust_0', 'exhaust_1'),
    headlights: all('headlight_L', 'headlight_R'),
    taillights: all('tail_L', 'tail_R'),
    plate: at('plate') ?? new THREE.Vector3(0, .5, -2.2),
    radius: hubs[0].y,
    seat: at('seat') ?? new THREE.Vector3(-.36, .40, -.05),
    steer: { parts: parts('LOD0_steer'), ...ray('steer') },
    dials: id === 'r34' ? R34_DIALS : at('dials') && clusterAt(ray('dials')),
    disc: ray('brake', [.037, 0, 0], .205),
    fan: at('fan') && { parts: parts('LOD0_fan'), at: at('fan')! },
  };
}

/** Occlusion, roughness and metalness travel in two UV sets; fold them into one small attribute. */
function packGeometry(geometry: THREE.BufferGeometry, role: Role): THREE.BufferGeometry {
  const surface = geometry.getAttribute('uv');
  const shade = geometry.getAttribute('uv1');
  const count = geometry.getAttribute('position').count;
  const pack = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    pack[i * 4] = 255 * THREE.MathUtils.clamp(shade ? shade.getX(i) : 1, 0, 1);
    pack[i * 4 + 1] = 255 * THREE.MathUtils.clamp(surface ? surface.getX(i) : .5, 0, 1);
    pack[i * 4 + 2] = 255 * THREE.MathUtils.clamp(surface ? 1 - surface.getY(i) : 0, 0, 1);
  }
  geometry.setAttribute('aPack', new THREE.BufferAttribute(pack, 4, true));
  geometry.deleteAttribute('uv1');
  if (role !== 'rubber') geometry.deleteAttribute('uv');
  if (role === 'paint' || role === 'glass' || role === 'lens' || role === 'rubber') geometry.deleteAttribute('color');
  geometry.computeBoundingSphere();
  return geometry;
}

// ---------------------------------------------------------------------------
// materials
// ---------------------------------------------------------------------------

interface PatchOptions { wear?: WearUniforms; packed?: boolean; /** Spokes and discs, which gather brake dust. */ rolling?: boolean; dress?: { alloy: string; seats: string }; glow?: boolean; headlamp?: boolean; paint?: PaintUniforms; rings?: [number, number, number][] }
interface PaintUniforms {
  uLivery: { value: THREE.Texture | null };
  uFlake: { value: number };
  uBadge: { value: THREE.Texture | null };
  /** Colour of the bonnet stripes, and 1 if the car has them. */
  uStripe: { value: THREE.Vector4 };
  uSpan: { value: number };
  /** 1 if the graphics sheet also covers the car from above, 2 if the car has no painted mirrors to keep clear of it. */
  uOver: { value: number };
}

/** Length of body the side graphics are spread over, where a car is longer than most. */
const SPAN: Partial<Record<CarId, number>> = { charger: 5.7, daytona: 6 };

/** Round tail lamps drawn as LED rings: distance from the centre line, height, radius. Measured from the models. */
export const RINGS: Partial<Record<CarId, [number, number, number][]>> = {
  r34: [[.620, .838, .102], [.434, .813, .069]],
  supra: [[.554, .751, .052], [.465, .759, .058], [.363, .760, .058]],
};

/** The live reflection probe that follows the player. Set by the lighting rig. */
export const liveReflection = {
  uProbe: { value: null as THREE.CubeTexture | null },
  uProbeMix: { value: 0 },
};

const stripeColour = (paint: number) => { const c = new THREE.Color(inksFor(paint).slash); return new THREE.Vector4(c.r, c.g, c.b, 1); };

/**
 * Finishes the models carry only as a flat colour: carbon fibre gets its weave, brake discs their
 * drilling and machining, and the cabin the little light that comes in through the windows.
 * They are told apart by the colour, roughness and metalness the import script gives them.
 */
const FINISHES = `
      bool isCarbon = vPack.z > .25 && vPack.z < .45 && vPack.y > .28 && vPack.y < .40 && vColor.g < .03;
      bool isCabin = vPack.y > .70 && vPack.z < .05 && vColor.b > .014 && vColor.r < .05;
      float discR = length(vLocal.yz);
      bool isDisc = vPack.z > .8 && vColor.g > .34 && vColor.g < .47 && abs(vLocal.x) < .062 && discR > .07 && discR < .215;
      float weave = 0., overTow = 0.; vec2 tow = vec2(0.); vec3 warp = vec3(1., 0., 0.), weft = vec3(0., 0., 1.);
      if (isCarbon) {
        vec3 an = abs(vLocalNormal);
        vec2 w = vLocal.xz;
        if (an.x > an.y && an.x > an.z) { w = vLocal.zy; warp = vec3(0., 0., 1.); weft = vec3(0., 1., 0.); }
        else if (an.z > an.y) { w = vLocal.xy; weft = vec3(0., 1., 0.); }
        w *= 170.;
        vec2 cell = floor(w); tow = fract(w) - .5;
        overTow = step(2., mod(cell.x - cell.y, 4.));
        weave = 1. - smoothstep(.22, .62, max(fwidth(w.x), fwidth(w.y)));
        diffuseColor.rgb *= mix(1.3, mix(.55, 2.5, overTow), weave);
      }
      float drilled = 0.;
      if (isDisc) {
        float ring = (discR - .104) / .021, row = floor(ring), turn = atan(vLocal.z, vLocal.y) * 3.8197 + row * .36;
        vec2 hole = vec2((fract(turn) - .5) * discR * .2618, (fract(ring) - .5) * .021);
        float soft = max(fwidth(vLocal.y) + fwidth(vLocal.z), .0005);
        drilled = (1. - smoothstep(.0034 - soft, .0034 + soft, length(hole))) * step(.104, discR) * step(row, 3.5);
        diffuseColor.rgb = mix(vec3(.50, .50, .51), vec3(.012), drilled) * (discR < .104 ? .35 : 1.);
        vec3 spoke = normalize(normalMatrix * vec3(0., vLocal.yz));
        // Turned steel shines in a bow tie that stays put while the wheel goes round.
        float bow = pow(abs(dot(spoke, normalize(vec3(.35, 1., 0.)))), 9.);
        totalEmissiveRadiance += vec3(.62, .64, .70) * (.035 + .20 * bow) * (.86 + .14 * sin(discR * 2600.)) * (1. - drilled) * (discR < .104 ? .25 : 1.);
      }
      if (isCabin) {
        diffuseColor.rgb *= 1.7;
        vec3 inward = vec3(.50, .58, .74) * (.28 + .72 * max(0., vLocalNormal.y)) + vec3(.52, .36, .22) * max(0., abs(vLocalNormal.x) - .1);
        totalEmissiveRadiance += diffuseColor.rgb * inward * (.25 + .75 * vPack.x) * 1.5;
      }
      // Underneath, the only light is what the road throws back up.
      if (vPack.z > .3 && vLocal.y < .46 && !isDisc && !isCarbon) totalEmissiveRadiance += diffuseColor.rgb * vec3(.085, .10, .13) * (.2 + .8 * pow(max(0., -vLocalNormal.y), 1.5)) * (1. - smoothstep(.34, .46, vLocal.y)) * (1. - smoothstep(.62, .78, abs(vLocal.x)));`;

/** Teaches a stock three.js material to read the packed attribute. */
function patch<T extends THREE.MeshStandardMaterial>(material: T, options: PatchOptions = {}): T {
  const paint = options.paint;
  const live = !!paint;
  material.onBeforeCompile = shader => {
    if (paint) Object.assign(shader.uniforms, paint, liveReflection);
    if (options.wear) Object.assign(shader.uniforms, options.wear);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aPack; varying vec3 vPack; varying vec3 vLocal; varying vec3 vLocalNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPack = aPack.xyz; vLocal = position; vLocalNormal = normal;`);
    if (options.wear) shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${DENT_GLSL}\nvarying float vHurt;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec3 bent = position; vHurt = dent(bent, objectNormal);`)
      .replace('#include <project_vertex>', 'transformed += bent - position;\n#include <project_vertex>');
    let f = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vPack; varying vec3 vLocal; varying vec3 vLocalNormal; ${options.wear ? 'varying float vHurt; uniform vec4 uLamps;' : ''}
      ${paint ? `uniform sampler2D uLivery; uniform sampler2D uBadge; uniform vec4 uStripe; uniform float uSpan; uniform float uOver; uniform float uFlake; uniform samplerCube uProbe; uniform float uProbeMix;
      float hash13(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }` : ''}`);
    if (options.rolling) f = f.replace('#include <color_fragment>', `#include <color_fragment>
      // Brown dust off the pads: thickest in the barrel and the corners between the spokes.
      float caked = vPack.z > .5 && !isDisc ? clamp((.22 + .5 * smoothstep(.06, -.05, vLocal.x)) * (.55 + .45 * sin(vLocal.y * 61. + 2. * sin(vLocal.z * 47.)) * sin(vLocal.z * 53.)) + .6 * (1. - vPack.x), 0., .75) : 0.;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.052, .040, .032), caked);`);
    if (options.packed) f = f.replace('#include <common>', '#include <common>\n      uniform mat3 normalMatrix;')
      .replace('#include <color_fragment>', `#include <color_fragment>${FINISHES}`);
    // Swap the dark wheel metal and the seat cloth for the car's own colours; discs, tyres and trim keep theirs.
    if (options.dress) f = f.replace('#include <color_fragment>', `#include <color_fragment>
      if (vPack.z > .8 && vColor.g < .12) diffuseColor.rgb = ${options.dress.alloy};
      else if (vPack.z < .1 && vPack.y > .86 && vColor.b < .03 && vColor.r > .018) diffuseColor.rgb = ${options.dress.seats} * (1. - .28 * smoothstep(.2, .9, sin(vLocal.y * 300. + 1.5 * sin(vLocal.x * 24.))) * (1. - smoothstep(1.5, 4., length(vViewPosition))));
      // Black plastic inside the cabin: dashboard, doors, console and pillars.
      else if (vPack.z < .05 && vColor.g < .03 && abs(vLocal.x) < .67 && vLocal.y > .42 && vLocal.y < 1.2 && vLocal.z > -1.25 && vLocal.z < .9) {
        diffuseColor.rgb = vec3(.034, .035, .039);
        totalEmissiveRadiance += diffuseColor.rgb * (vec3(.60, .68, .84) * (.16 + .84 * max(0., vLocalNormal.y)) + vec3(.62, .44, .28) * max(0., -vLocalNormal.z) * .55) * (.3 + .7 * vPack.x);
      }
      // The intercooler sits in full shade inside the bumper; it gets its fins and a little of the lamps' light here.
      bool cooler = vPack.z > .6 && vPack.z < .8 && vColor.r > .35 && vLocal.z > 2. && abs(vLocal.x) < .42;
      if (cooler) {
        float fins = mix(.7, .25 + .75 * smoothstep(.15, .6, abs(fract(vLocal.y * 48.) - .5) * 2.), 1. - smoothstep(5., 12., length(vViewPosition)));
        diffuseColor.rgb *= fins; totalEmissiveRadiance += vec3(.20, .22, .25) * fins * .30;
      }`);
    if (options.packed) f = f
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = isCarbon ? mix(.20, mix(.34, .15, overTow), weave) : isDisc ? .30 : vPack.y${options.rolling ? ' + caked * .4' : ''};`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // Each bundle of fibres is slightly round, so the two directions catch the light in turn.
        if (isCarbon) normal = normalize(normal + normalMatrix * (overTow > .5 ? warp * tow.x : weft * tow.y) * .55 * weave);`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPack.z;');
    if (options.glow) f = f.replace('#include <emissivemap_fragment>', `
      // Lamp optics: small prisms, brightest where the reflector faces the eye.
      vec3 prism = abs(fract(vLocal * 62.) - .5) * 2.;
      float grain = mix(1., .62 + .55 * prism.x * prism.y, 1. - smoothstep(4., 14., length(vViewPosition)));
      float aim = abs(dot(normalize(normal), normalize(vViewPosition)));
      vec3 lampTint = vColor.rgb;
      // Red plastic is dark until lit from behind; then it is all colour.
      if (vColor.r > 1.7 * vColor.g) lampTint *= .95 / max(vColor.r, .14);
      float lampLevel = grain * mix(.5, 1.25, aim * aim);
      ${(options.rings ?? []).map(([x, y, radius]) => `{
        float q = length(vec2(abs(vLocal.x) - ${x.toFixed(4)}, vLocal.y - ${y.toFixed(4)})) / ${radius.toFixed(4)};
        if (q < 1.06 && vLocal.z < -1.5) {
          float turn = atan(vLocal.y - ${y.toFixed(4)}, abs(vLocal.x) - ${x.toFixed(4)});
          float beads = .72 + .28 * smoothstep(-.5, .5, sin(turn * 34.));
          float band = exp(-pow(abs(q - .74) / .165, 2.)) * beads;
          float core = exp(-pow(abs(q - .74) / .085, 2.)) * beads;
          float eye = exp(-pow(abs(q - .30) / .085, 2.));
          lampTint = mix(vec3(1., .012, .006), vec3(1., .30, .13), max(core, eye * .5));
          lampLevel = .03 + band * 1.1 + core * 1.35 + eye * .42;
          diffuseColor.rgb *= .35;
        }
      }`).join('\n')}
      ${options.rings ? `
        // Bumper reflectors only shine back; the high brake light is a row of diodes.
        if (vLocal.y < .66) { lampLevel *= .045; diffuseColor.rgb *= .30; }
        else if (abs(vLocal.x) < .22) lampLevel *= .25 + 1.1 * smoothstep(.1, .7, sin(vLocal.x * 210.));` : ''}
      ${options.headlamp ? `
        // Clear lenses at the back are unlit, and amber indicators stay dim.
        lampLevel *= vLocal.z > 0. ? mix(.10, 1., smoothstep(.35, .85, vColor.b)) : .015;` : ''}
      ${options.wear ? 'lampLevel *= vLocal.z > 0. ? (vLocal.x > 0. ? uLamps.x : uLamps.y) : (vLocal.x > 0. ? uLamps.z : uLamps.w);' : ''}
      totalEmissiveRadiance *= lampTint * lampLevel;`);
    if (paint) f = f
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 side = normalize(vLocalNormal);
        float flank = smoothstep(.34, .48, abs(side.x));
        vec2 decalUv = vec2(.5 - sign(side.x) * vLocal.z / uSpan, clamp(vLocal.y / 1.2, .01, .99) * .5 + (side.x > 0. ? .5 : 0.));
        vec4 decal;
        if (uOver > .5) {
          // Under the two flanks the sheet has the bonnet, roof and boot, which also run down the nose and the tail.
          vec4 above = texture2D(uLivery, vec2(.5 - vLocal.z / uSpan, (.5 - clamp(vLocal.x / 2.1, -.49, .49)) / 3.));
          vec4 beside = texture2D(uLivery, vec2(decalUv.x, (1. + 2. * decalUv.y) / 3.));
          above.a *= 1. - smoothstep(.45, .65, -side.z);
          decal = mix(above, beside, flank);
          // Door mirrors and the ends of a wing stay in the body colour. At 2 the mirrors are not painted at all.
          if ((uOver < 1.5 && abs(vLocal.x) > .775 && vLocal.y > .74 && vLocal.z > -.12 && vLocal.z < .62) || (abs(vLocal.x) > .33 && vLocal.y > .93 && vLocal.z < -1.6)) decal.a = 0.;
        } else {
          decal = texture2D(uLivery, decalUv);
          // The blades are drawn with a soft edge, which is cut here to a clean line at any distance.
          if (uStripe.a > .5) { float cut = clamp(fwidth(decal.a) * .75, .004, .5); decal.a = smoothstep(.5 - cut, .5 + cut, decal.a); }
          decal.a *= flank;
        }
        if (uStripe.a > .5 && vLocal.z > .60 && side.y > -.6) {
          float reach = abs(vLocal.x), soft = max(fwidth(vLocal.x), .0008);
          float band = smoothstep(.09 - soft, .09 + soft, reach) * (1. - smoothstep(.30 - soft, .30 + soft, reach)) * (1. - smoothstep(.5, .7, abs(side.x)));
          vec2 print = vec2((vLocal.x - .36) / .42, (vLocal.z - 1.10) / .30);
          if (side.y > .7 && print.x > 0. && print.x < 1. && print.y > 0. && print.y < 1.) decal = texture2D(uLivery, vec2(print.x * 500. / 2048., 1. - print.y * 100. / 1024.));
          decal = mix(decal, vec4(uStripe.rgb, 1.), band);
        }
        float tail = smoothstep(.3, .55, -side.z) * step(vLocal.z, -1.2) * step(abs(vLocal.x), .795) * step(abs(vLocal.y - .82), .395);
        vec4 badge = texture2D(uBadge, vec2(.5 - vLocal.x / 1.6, (vLocal.y - .42) / .8));
        decal = mix(decal, badge, badge.a * tail);
        decal.a = max(decal.a, 0.);
        diffuseColor.rgb = mix(diffuseColor.rgb, decal.rgb, decal.a);
        float bare = 0.;
        ${options.wear ? `if (vHurt > .01) {
          // Scraped along its length: through the lacquer to grey primer, and to bright metal where it is worst.
          float line = hash13(vec3(floor(vLocal.y * 210.), floor(vLocal.x * 30.), floor(vLocal.z * 3.5)));
          float fine = hash13(vec3(floor(vLocal.y * 620.), 3., floor(vLocal.z * 9.)));
          float sore = smoothstep(.22, .95, vHurt);
          bare = (1. - smoothstep(.20, .46, line * .7 + fine * .5 - sore * .34)) * smoothstep(.04, .4, vHurt);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.12, .12, .125), vec3(.42, .42, .44), step(.55, fine) * sore), bare * .85);
        }` : ''}
        // Dust settles low down and behind the wheels.
        float dusty = smoothstep(.62, .16, vLocal.y) * (.35 + .65 * hash13(floor(vLocal * 140.))) * (.5 + .5 * sin(vLocal.z * 3.1 + vLocal.y * 7.));
        dusty = clamp(dusty, 0., 1.) * .22;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.055, .049, .043), dusty);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor *= (1. - decal.a) * (1. - .5 * dusty);`)
      // Flakes are tiny tilted mirrors: fade them out before they alias.
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float near = 1. - smoothstep(2., 7., length(vViewPosition));
        vec3 cell = floor(vLocal * 900.);
        vec3 flake = vec3(hash13(cell), hash13(cell + 17.3), hash13(cell + 41.7)) - .5;
        normal = normalize(normal + flake * uFlake * .055 * near * (1. - decal.a));`)
      // The lacquer on top: a faint orange peel, the hair scratches washing leaves, and smears where hands have been.
      .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
        float closeUp = 1. - smoothstep(.9, 3., length(vViewPosition)), smear = 0.;
        if (closeUp > 0.) {
          vec2 skinAt = abs(side.y) > .55 ? vLocal.xz : vLocal.zy; vec3 tangentU = normalize(dFdx(vViewPosition)), tangentV = normalize(cross(clearcoatNormal, tangentU)); vec2 tilt = vec2(0.);
          for (int i = 0; i < 3; i++) {
            vec2 g = skinAt * (21. + 17. * float(i)) + float(i) * 7.3, id = floor(g), q = fract(g) - .5; float pick = hash13(vec3(id, float(i))), turn = pick * 6.283; vec2 across = vec2(cos(turn), sin(turn));
            float d = dot(q, across) + (pick - .5) * .3 + .06 * dot(q, q), wide = fwidth(d) + .006; tilt += across * sign(d) * (1. - smoothstep(0., wide, abs(d))) * step(.74, pick) * .0032 / max(wide, .014);
          }
          tilt += .0016 * vec2(sin(skinAt.x * 410. + 3. * sin(skinAt.y * 190.)), sin(skinAt.y * 430. + 3. * sin(skinAt.x * 170.)));
          clearcoatNormal = normalize(clearcoatNormal + (tangentU * tilt.x + tangentV * tilt.y) * closeUp);
          smear = closeUp * smoothstep(.45, .95, .5 + .5 * sin(skinAt.x * 9. + 2.4 * sin(skinAt.y * 6.)) * sin(skinAt.y * 11. + 1.7 * sin(skinAt.x * 7.)));
        }`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.clearcoatRoughness = min(1., material.clearcoatRoughness + smear * .07 + dusty * .5);`);
    if (live) f = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #ifdef USE_CLEARCOAT
        if (uProbeMix > 0.) {
          vec3 bounce = inverseTransformDirection(reflect(-geometryViewDir, geometryClearcoatNormal), viewMatrix);
          float facing = saturate(dot(geometryClearcoatNormal, geometryViewDir));
          float fresnel = .075 + .925 * pow(1. - facing, 4.6);
          vec3 seen = textureCube(uProbe, vec3(-bounce.x, bounce.yz)).rgb;
          clearcoatSpecularIndirect = mix(clearcoatSpecularIndirect, seen * fresnel, uProbeMix);
          // Overhead lamps are too small for the live probe, so lay their highlights on by hand.
          float overhead = exp(-pow(abs(bounce.y - .43) / .035, 2.)) + .55 * exp(-pow(abs(bounce.y - .66) / .05, 2.));
          float broken = .35 + .65 * smoothstep(-.3, .4, sin(bounce.x * 9. + bounce.z * 3.));
          clearcoatSpecularIndirect += mix(vec3(1., .78, .56), vec3(.62, .78, 1.), smoothstep(-.3, .5, bounce.x)) * overhead * broken * (.075 + .8 * fresnel);
          vec3 base = textureCube(uProbe, vec3(-bounce.x, bounce.yz), 3.2).rgb;
          reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, base * material.specularColor * .62, uProbeMix * .8);
        }
        #endif`);
    f = f.replace('#include <aomap_fragment>', `
      float occlusion = vPack.x;
      ${options.packed ? 'if (isDisc) occlusion = max(occlusion, .75);' : ''}
      ${options.dress ? 'if (cooler) occlusion = .7;' : ''}
      // A soft bounce from the lit street behind the camera, so a car's tail is never a black hole.
      float bounceFill = saturate(dot(geometryNormal, normalize(vec3(-.25, .42, 1.))));
      reflectedLight.indirectDiffuse += material.diffuseColor * bounceFill * ${paint ? '.18' : '.10'} * vec3(.86, .92, 1.);
      ${paint ? `// Candy paint: the colour deepens face-on and flares where a panel turns away.
      float turned = 1. - saturate(dot(geometryNormal, geometryViewDir));
      reflectedLight.indirectSpecular += (material.diffuseColor + material.specularColor) * (1. - decal.a)
        * (pow(turned, 2.6) * .30 + .30 * exp(-pow(abs(inverseTransformDirection(geometryNormal, viewMatrix).y - .42) / .16, 2.)));
      reflectedLight.indirectDiffuse *= 1. - .08 * (1. - decal.a);
      reflectedLight.indirectDiffuse += badge.rgb * badge.a * tail * .035;` : ''}
      reflectedLight.indirectDiffuse *= occlusion;
      reflectedLight.directDiffuse *= mix(.35, 1., occlusion);
      reflectedLight.directSpecular *= mix(.2, 1., occlusion);
      float glance = saturate(dot(geometryNormal, geometryViewDir));
      float mirrorOcclusion = computeSpecularOcclusion(glance, occlusion, material.roughness);
      reflectedLight.indirectSpecular *= mirrorOcclusion;
      #ifdef USE_CLEARCOAT
        clearcoatSpecularIndirect *= mix(occlusion, 1., .25);
      #endif`);
    shader.fragmentShader = f;
  };
  const key = `car:${options.dress ? JSON.stringify(options.dress) : ''}${+!!options.packed}${+!!options.rolling}${+!!options.glow}${+!!paint}${+!!options.headlamp}${options.rings ? JSON.stringify(options.rings) : ''}${+!!options.wear}`;
  material.customProgramCacheKey = () => key;
  return material;
}

let shared: Record<'solid' | 'rolling' | 'grip' | 'glass' | 'lens' | 'headlight' | 'rubber' | 'shadow', THREE.Material> | undefined;
let blank: THREE.DataTexture | undefined;

function sharedMaterials() {
  if (shared) return shared;
  const tyre = tyreTextures();
  shared = {
    solid: patch(new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1.25, side: THREE.DoubleSide }), { packed: true }),
    rolling: patch(new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1.25, side: THREE.DoubleSide }), { packed: true, rolling: true }),
    // The steering wheel, darker than the cabin round it.
    grip: patch(new THREE.MeshStandardMaterial({ color: 0x9a9a9a, vertexColors: true, envMapIntensity: 1, side: THREE.DoubleSide }), { packed: true }),
    glass: patch(new THREE.MeshPhysicalMaterial({
      color: 0x05070b, roughness: .035, metalness: 0, transparent: true, opacity: .44,
      specularIntensity: 1, ior: 1.7, envMapIntensity: 1.6, depthWrite: false,
    })),
    lens: patch(new THREE.MeshPhysicalMaterial({
      color: 0xbfd4ff, roughness: .02, transparent: true, opacity: .16, ior: 1.6, envMapIntensity: 1.5, depthWrite: false,
    })),
    headlight: patch(new THREE.MeshStandardMaterial({
      vertexColors: true, emissive: 0xdfeaff, emissiveIntensity: 5.5, roughness: .1, side: THREE.DoubleSide,
    }), { glow: true, headlamp: true }),
    rubber: patch(new THREE.MeshStandardMaterial({
      map: tyre.map, bumpMap: tyre.bump, bumpScale: 1.4, roughness: .86, envMapIntensity: .7,
    })),
    shadow: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
  };
  return shared;
}

/** Parked indoors the headlights are switched off and only catch the light. Shared by every car. */
export function dimHeadlights(off: boolean): void {
  lampLevel = off ? .9 : 5.5;
  for (const m of [sharedMaterials().headlight as THREE.MeshStandardMaterial, ...headlamps]) m.emissiveIntensity = lampLevel;
}
let lampLevel = 5.5;
const headlamps = new Set<THREE.MeshStandardMaterial>();

/** Materials for a batch of parked cars. Paint colour and lamp brightness come from per-instance colour. */
export function fleetMaterials(): Record<Role, THREE.Material> {
  const common = sharedMaterials();
  blank ??= Object.assign(new THREE.DataTexture(new Uint8Array(4), 1, 1), { needsUpdate: true });
  const again = (m: THREE.Material) => Object.assign(m.clone(), { onBeforeCompile: m.onBeforeCompile, customProgramCacheKey: m.customProgramCacheKey });
  return {
    solid: again(common.solid), glass: again(common.glass), lens: again(common.lens), rubber: again(common.rubber), headlight: again(common.headlight),
    paint: patch(new THREE.MeshPhysicalMaterial({ metalness: .5, roughness: .34, clearcoat: 1, clearcoatRoughness: .04, envMapIntensity: 1.35 }),
      { paint: { uLivery: { value: blank }, uFlake: { value: .5 }, uBadge: { value: blank }, uStripe: { value: new THREE.Vector4(0, 0, 0, 0) }, uSpan: { value: 4.8 }, uOver: { value: 0 } } }),
    taillight: patch(new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 1.6, roughness: .16, side: THREE.DoubleSide }), { glow: true }),
    reverse: patch(new THREE.MeshStandardMaterial({ color: 0xb9bec8, roughness: .12, side: THREE.DoubleSide })),
  };
}

// ---------------------------------------------------------------------------
// one car on the road
// ---------------------------------------------------------------------------

const REFLECTION_LAYER = 1;

const dialPanes = new Map<CarId, THREE.BufferGeometry>();
let dialLight: THREE.MeshBasicMaterial | undefined;

let ember: THREE.BufferGeometry | undefined;
/** A ring the size of a brake disc, brightest where the pads run. */
function emberRing(): THREE.BufferGeometry {
  if (ember) return ember;
  ember = new THREE.RingGeometry(.095, .205, 40, 4).rotateY(Math.PI / 2);
  const at = ember.getAttribute('position'), tint = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) tint.fill(Math.sin(Math.PI * THREE.MathUtils.clamp((Math.hypot(at.getY(i), at.getZ(i)) - .095) / .11, 0, 1)) ** .7, i * 3, i * 3 + 3);
  ember.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  return ember;
}

/** The lit parts of a dashboard, each a pane just in front of the modelled one: the dials, and in the R34 the screen on top of it and the radio. */
function dialGeometry(id: CarId, { x, y, z, w, h, lean }: Cluster): THREE.BufferGeometry {
  const ready = dialPanes.get(id);
  if (ready) return ready;
  // Middle, size, lean, and its part of the sheet (left, top, right, bottom).
  const panes = [[x, y, z, w, h, lean, 0, 0, 1, .6]];
  if (id === 'r34') panes.push([.031, .905, .511, .098, .048, .06, 0, .62, .52, 1], [-.002, .762, .394, .106, .021, .46, .54, .62, 1, .78]);
  const at: number[] = [], uv: number[] = [], index: number[] = [];
  panes.forEach(([x, y, z, w, h, lean, l, t, r, b], i) => {
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { at.push(x + sx * w / 2, y + sy * h / 2 * Math.cos(lean), z + sy * h / 2 * Math.sin(lean)); uv.push(sx > 0 ? l : r, 1 - (sy > 0 ? t : b)); }
    index.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3);
  });
  const dials = new THREE.BufferGeometry();
  dialPanes.set(id, dials);
  dials.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  dials.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  dials.setIndex(index);
  return dials;
}

let pointer: THREE.BufferGeometry | undefined, pointerLight: THREE.MeshBasicMaterial | undefined, hubCap: THREE.BufferGeometry | undefined, hubDark: THREE.MeshBasicMaterial | undefined;

/** A lit needle on its pin, lying on the dial whose middle and radius on the sheet are given. It points along its own +X. */
function needle([px, py, pr]: readonly number[], { x, y, z, w, h, lean }: Cluster): THREE.Group {
  const b = .6, size = w / DIALS.width, r = pr * size;
  const up = h * (.5 - py / DIALS.height / b), sin = Math.sin(lean), cos = Math.cos(lean);
  if (!pointer) {
    pointer = new THREE.BufferGeometry();
    pointer.setAttribute('position', new THREE.Float32BufferAttribute([-.16, .034, 0, -.16, -.034, 0, .86, -.012, 0, .86, .012, 0], 3));
    pointer.setIndex([0, 1, 2, 0, 2, 3]);
    hubCap = new THREE.CircleGeometry(.115, 20).translate(0, 0, .03);
  }
  const group = new THREE.Group();
  group.add(
    new THREE.Mesh(pointer, pointerLight ??= new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, .22, .07), side: THREE.DoubleSide })),
    new THREE.Mesh(hubCap, hubDark ??= new THREE.MeshBasicMaterial({ color: 0x14171c, side: THREE.DoubleSide })),
  );
  // The sheet's right is the driver's right, which is -x, and the pane leans back.
  const lie = new THREE.Group();
  lie.matrixAutoUpdate = false;
  lie.matrix.makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, cos, sin), new THREE.Vector3(0, sin, -cos))
    .setPosition(x + w * (.5 - px / DIALS.width), y + up * cos + sin * .0022, z + up * sin - cos * .0022);
  group.scale.setScalar(r);
  lie.add(group);
  return lie;
}

/**
 * A drivable car assembled from a template. It draws the level of detail it is
 * told to, the next one down in the road's reflection, and the coarsest one
 * into the shadow map.
 */
export class CarModel {
  readonly group = new THREE.Group();
  readonly body = new THREE.Group();
  readonly hubs: THREE.Group[] = [];
  readonly paint: THREE.MeshPhysicalMaterial;
  readonly taillight: THREE.MeshStandardMaterial;
  readonly reverse: THREE.MeshStandardMaterial;
  /** Dents, broken lamps and hot brakes. */
  readonly damage = new Damage();
  private readonly headlight: THREE.MeshStandardMaterial;
  private readonly embers: { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; axle: number }[] = [];
  private readonly spinners: THREE.Group[] = [];
  private readonly levels: THREE.Group[] = [];
  private readonly wheelLevels: THREE.Object3D[][] = [[], []];
  private readonly calipers: THREE.Object3D[] = [];
  private readonly blur: THREE.MeshBasicMaterial;
  private readonly blurs: THREE.Mesh[] = [];
  private readonly mirrors: THREE.Object3D[][] = [[], []];
  private needles?: THREE.Group[];
  private readonly steering = new THREE.Group();
  private readonly fan = new THREE.Group();
  private driver?: Figure;
  /** Seen from outside through the open top even from further away. */
  private readonly open: boolean;
  private level = -1;

  constructor(readonly template: CarTemplate, readonly look: CarLook) {
    this.open = template.id === 's2000';
    const common = sharedMaterials();
    blank ??= Object.assign(new THREE.DataTexture(new Uint8Array(4), 1, 1), { needsUpdate: true });
    const flake = look.flake ?? .8;
    this.paint = patch(new THREE.MeshPhysicalMaterial({
      color: look.paint, metalness: .28 + .58 * flake, roughness: .29, clearcoat: 1, clearcoatRoughness: .035, envMapIntensity: 1.35,
    }), { wear: this.damage.uniforms, paint: { uLivery: { value: look.livery ? makeLivery(look.livery, look.paint) : blank }, uFlake: { value: flake }, uBadge: { value: makeBadge(template.id) ?? blank },
      uStripe: { value: look.livery === 'slash' ? stripeColour(look.paint) : new THREE.Vector4(0, 0, 0, 0) }, uSpan: { value: isSignature(look.livery) ? 4.8 : SPAN[template.id] ?? 4.8 }, uOver: { value: !isSignature(look.livery) ? 0 : template.id === 'eclipse' ? 2 : 1 } } });
    this.taillight = patch(new THREE.MeshStandardMaterial({
      vertexColors: true, emissive: 0xffffff, emissiveIntensity: 2, roughness: .16, side: THREE.DoubleSide,
    }), { glow: true, rings: RINGS[template.id], wear: this.damage.uniforms });
    // Lamps break one at a time, so every car needs its own.
    this.headlight = patch((common.headlight as THREE.MeshStandardMaterial).clone(), { glow: true, headlamp: true, wear: this.damage.uniforms });
    this.headlight.emissiveIntensity = lampLevel;
    headlamps.add(this.headlight);
    this.reverse = patch(new THREE.MeshStandardMaterial({ color: 0x50545b, emissive: 0xd5e7ff, emissiveIntensity: 0, roughness: .12, side: THREE.DoubleSide }));
    const alloy = look.alloy === undefined ? common.rolling : (common.rolling as THREE.MeshStandardMaterial).clone();
    if (look.alloy !== undefined) {
      (alloy as THREE.MeshStandardMaterial).color.setHex(look.alloy);
      alloy.onBeforeCompile = common.rolling.onBeforeCompile;
      alloy.customProgramCacheKey = common.rolling.customProgramCacheKey;
    }
    // The striped R34 wears silver wheels and blue seats.
    const dress = (alloyTint: string, seats: string, rolling = false) => patch((common.solid as THREE.MeshStandardMaterial).clone(), { packed: true, rolling, dress: { alloy: alloyTint, seats } });
    const striped = look.livery === 'slash' && template.id === 'r34';
    const wheels = striped ? dress('vec3(.62, .64, .67)', 'vColor.rgb', true) : alloy;
    const fittings = template.id === 'r34' ? dress('vColor.rgb', striped ? 'vec3(.018, .066, .33)' : 'vec3(.03, .03, .035)') : common.solid;
    const material = (role: Role): THREE.Material => role === 'paint' ? this.paint
      : role === 'taillight' ? this.taillight : role === 'headlight' ? this.headlight : role === 'reverse' ? this.reverse : role === 'solid' ? fittings : common[role];

    this.group.add(this.body);
    template.body.forEach((parts, i) => {
      const level = new THREE.Group();
      for (const part of parts) {
        const mesh = new THREE.Mesh(part.geometry, material(part.role));
        mesh.receiveShadow = part.role === 'paint' || part.role === 'solid';
        if (part.role === 'glass' || part.role === 'lens') mesh.renderOrder = 4;
        level.add(mesh);
        if (i > 0) {
          // The same mesh again, seen only by the reflection camera.
          const twin = new THREE.Mesh(part.geometry, mesh.material);
          twin.layers.set(REFLECTION_LAYER);
          this.body.add(twin);
          this.mirrors[i - 1].push(twin);
        }
        if (i === 2 && (part.role === 'paint' || part.role === 'solid')) {
          const caster = new THREE.Mesh(part.geometry, common.shadow);
          caster.castShadow = true;
          this.body.add(caster);
        }
      }
      this.levels.push(level);
      this.body.add(level);
    });

    this.blur = new THREE.MeshBasicMaterial({ color: 0x0b0c0f, transparent: true, opacity: 0, depthWrite: false });
    const rim = template.radius * .69;
    const disc = new THREE.RingGeometry(rim * .2, rim, 36).rotateY(Math.PI / 2);
    template.hubs.forEach((at, i) => {
      const hub = new THREE.Group();
      hub.position.copy(at);
      const right = at.x < 0;
      const mount = new THREE.Group();
      if (right) mount.rotation.y = Math.PI;
      const spinner = new THREE.Group();
      mount.add(spinner);
      hub.add(mount);
      template.wheel.forEach((parts, level) => {
        const holder = new THREE.Group();
        for (const part of parts) {
          const mesh = new THREE.Mesh(part.geometry, part.role === 'solid' ? wheels : material(part.role));
          mesh.receiveShadow = true;
          holder.add(mesh);
          if (level === 1) {
            const twin = new THREE.Mesh(part.geometry, mesh.material);
            twin.layers.set(REFLECTION_LAYER);
            spinner.add(twin);
            this.mirrors[0].push(twin);
          }
        }
        spinner.add(holder);
        this.wheelLevels[level].push(holder);
      });
      for (const part of template.caliper) {
        const mesh = new THREE.Mesh(part.geometry, common.solid);
        // The source caliper belongs to the front left hub; keep it at the back on the right too.
        if (right) mesh.rotation.y = Math.PI, mesh.scale.x = -1;
        (right ? hub : mount).add(mesh);
        this.calipers.push(mesh);
      }
      const ember = new THREE.Mesh(emberRing(), i % 2 ? this.embers[i - 1].material : new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
      }));
      ember.position.x = template.disc.at.x + .002;
      ember.scale.setScalar(template.disc.size / .205);
      ember.renderOrder = 1;
      ember.visible = false;
      mount.add(ember);
      this.embers.push({ mesh: ember, material: ember.material, axle: i < 2 ? 0 : 1 });
      const smear = new THREE.Mesh(disc, this.blur);
      smear.position.x = template.radius * .3;
      smear.renderOrder = 1;
      smear.visible = false;
      mount.add(smear);
      this.blurs.push(smear);
      this.hubs[i] = hub;
      this.spinners[i] = spinner;
      this.group.add(hub);
    });

    if (template.dials) {
      this.levels[0].add(new THREE.Mesh(dialGeometry(template.id, template.dials), dialLight ??= new THREE.MeshBasicMaterial({ map: makeDials(), color: new THREE.Color(1.5, 1.5, 1.5) })));
      this.needles = [needle(DIALS.speed, template.dials), needle(DIALS.revs, template.dials)];
      this.levels[0].add(...this.needles);
      this.setGauges(0, 0);
    }
    this.steering.position.copy(template.steer.at);
    for (const part of template.steer.parts) this.steering.add(new THREE.Mesh(part.geometry, common.grip));
    this.levels[0].add(this.steering);
    if (template.fan) {
      this.fan.position.copy(template.fan.at);
      for (const part of template.fan.parts) this.fan.add(new THREE.Mesh(part.geometry, common.solid));
      this.levels[0].add(this.fan);
    }

    if (look.plate) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(.33, .165), new THREE.MeshStandardMaterial({
        map: makePlate(look.plate), roughness: .5, emissive: 0xffffff, emissiveMap: makePlate(look.plate), emissiveIntensity: .22,
      }));
      plate.position.copy(template.plate);
      plate.position.z -= .006;
      plate.rotation.y = Math.PI;
      this.levels[0].add(plate);
    }
    this.setLevel(0);
  }

  /** Let go of what belongs to this car alone; its template and the shared materials stay. */
  dispose(): void {
    const common = new Set<THREE.Material>(Object.values(sharedMaterials())), own = new Set<THREE.Material>();
    this.group.traverse(o => { if (o instanceof THREE.Mesh && !common.has(o.material) && ![dialLight, pointerLight, hubDark].includes(o.material) && o !== this.driver?.mesh) own.add(o.material); });
    own.forEach(m => m.dispose());
    headlamps.delete(this.headlight);
    this.driver?.dispose();
    this.blurs[0]?.geometry.dispose();
  }

  /** 0 is the full model, 2 is a silhouette a few pixels tall. */
  setLevel(level: 0 | 1 | 2): void {
    if (level === this.level) return;
    this.level = level;
    this.levels.forEach((l, i) => { l.visible = i === level; });
    this.wheelLevels.forEach((set, i) => set.forEach(w => { w.visible = i === level; }));
    this.calipers.forEach(c => { c.visible = level === 0; });
    this.mirrors.forEach((set, i) => set.forEach(m => { m.visible = i === (level === 0 ? 0 : 1); }));
    this.hubs.forEach(h => { h.visible = level < 2; });
    this.showDriver();
  }

  /** Put somebody behind the wheel. */
  seat(people: PeopleModels, person: number, detail: 0 | 1, hall = false): void {
    this.driver?.dispose();
    this.driver = new Figure(people, person, detail, 'idle', { seat: this.template.id, belt: Math.sign(this.template.seat.x), hall });
    this.driver.mesh.position.copy(this.template.seat);
    this.body.add(this.driver.mesh);
    this.showDriver();
  }
  private showDriver(): void { if (this.driver) this.driver.mesh.visible = this.level === 0 || (this.open && this.level === 1); }
  /** From behind the driver's eyes their own head is not drawn. */
  set inside(on: boolean) { if (this.driver) this.driver.headless = on; }

  /** Turn the steering wheel with the front wheels, and the driver's hands with it. */
  steer(angle: number): void {
    if (this.level > 1) return;
    const turn = this.driver ? this.driver.steer(angle * 2.5) : THREE.MathUtils.clamp(angle * 2.5, -1.5, 1.5);
    this.steering.quaternion.setFromAxisAngle(this.template.steer.way, turn);
  }
  /** The radiator fan runs on, faster with the engine. */
  cool(dt: number, rpm: number): void { if (this.level === 0) this.fan.rotation.z = (this.fan.rotation.z + dt * (9 + rpm * .004)) % (Math.PI * 2); }

  /** Turn the needles on the dashboard, where the car has any. */
  setGauges(kmh: number, rpm: number): void {
    if (!this.needles || this.level) return;
    const turn = (n: THREE.Object3D, share: number) => { n.children[0].rotation.z = -(DIALS.from + DIALS.sweep * Math.min(1.02, Math.max(0, share))); };
    turn(this.needles[0], Math.abs(kmh) / SPEEDO[SPEEDO.length - 1]);
    turn(this.needles[1], rpm / 10000);
  }

  /** Place one wheel: `travel` is suspension movement in metres, positive when compressed. */
  setWheel(i: number, steer: number, spin: number, travel: number): void {
    const hub = this.hubs[i];
    hub.position.y = this.template.hubs[i].y + travel;
    hub.rotation.y = i < 2 ? steer : 0;
    this.spinners[i].rotation.x = this.template.hubs[i].x < 0 ? -spin : spin;
  }

  /** Show how hot the discs are: dull red first, then orange. */
  glowBrakes(): void {
    for (const { mesh, material, axle } of this.embers) {
      const h = this.damage.heat[axle];
      mesh.visible = h > .12 && this.level === 0;
      if (mesh.visible) material.color.setRGB(2.1, .05 + .46 * h ** 3, .012 + .05 * h ** 5).multiplyScalar(((h - .12) / .88) ** 1.5);
    }
  }

  /** Above about 40 km/h the spokes smear instead of strobing. */
  setWheelBlur(speed: number): void {
    const amount = THREE.MathUtils.smoothstep(Math.abs(speed), 11, 34);
    this.blur.opacity = amount * .62;
    for (const b of this.blurs) b.visible = amount > .02 && this.level === 0;
  }
}
