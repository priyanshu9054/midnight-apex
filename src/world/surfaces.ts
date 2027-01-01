import * as THREE from 'three';
import { dice } from './island/dice';
import { lattice } from './island/build';

type Shader = Pick<THREE.WebGLProgramParametersWithUniforms, 'vertexShader' | 'fragmentShader' | 'uniforms'>;

/** Soft noise with 64 cells each way, as a picture: one look at it costs far less than working it out for every pixel. */
let grain: THREE.DataTexture | undefined;
function noisePicture(): THREE.DataTexture {
  if (grain) return grain;
  const at = lattice(dice(707), 64, 64), data = new Uint8Array(256 * 256);
  for (let i = 0; i < data.length; i++) data[i] = at((i % 256) / 256, Math.floor(i / 256) / 256) * 255;
  grain = new THREE.DataTexture(data, 256, 256, THREE.RedFormat);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.magFilter = THREE.LinearFilter; grain.minFilter = THREE.LinearMipmapLinearFilter; grain.generateMipmaps = true; grain.needsUpdate = true;
  return grain;
}

/**
 * Concrete that has stood outside for forty years, worked out from where each point is in the world: casting joints and
 * tie holes, hairline cracks, pores, water stains that run down from the top, and the relief of all that.
 * `where` is a GLSL expression of the position `at` and the normal `face`, 1 where the material is concrete.
 */
export function weathered(shader: Shader, where = '1.', joints = true): void {
  shader.uniforms.uStone = { value: noisePicture() };
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStoneAt, vStoneN;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvStoneAt = (modelMatrix * vec4(transformed, 1.)).xyz; vStoneN = mat3(modelMatrix) * objectNormal;');
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
    varying vec3 vStoneAt, vStoneN; uniform sampler2D uStone;
    float stoneHash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
    float stoneNoise(vec2 p) { return texture2D(uStone, p / 64.).r; }
    float stoneWeight = 0., stoneHigh = 0., stoneWet = 0.;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
    {
      vec3 at = vStoneAt, face = normalize(vStoneN); stoneWeight = ${where};
      if (stoneWeight > 0.) {
        bool flat_ = abs(face.y) > .6; vec2 q = flat_ ? at.xz : vec2(abs(face.x) > abs(face.z) ? at.z : at.x, at.y);
        float apart = length(vViewPosition), near = 1. - smoothstep(9., 30., apart), close = 1. - smoothstep(3., 11., apart);
        float cloud = stoneNoise(q * .55) * .6 + stoneNoise(q * 2.3 + 7.) * .4, tone = .74 + .5 * cloud;
        // Water finds the same way down every time it rains.
        float run = flat_ ? 0. : smoothstep(.52, .86, stoneNoise(vec2(q.x * 2.1, q.y * .16 + 3.))) * (.55 + .45 * stoneNoise(vec2(q.x * 9., q.y * .5)));
        float crack = 1. - smoothstep(.0, .012 + .0015 * apart, abs(stoneNoise(q * vec2(.9, .5) + .5 * stoneNoise(q * 3.1) + .16 * stoneNoise(q * 11.)) - .5)); crack *= smoothstep(.52, .60, stoneNoise(q * .47 + 19.)) * smoothstep(.34, .5, stoneNoise(q * 1.3 + 5.)) * near;
        float pore = smoothstep(.84, .94, stoneNoise(q * 46.)) * close, seam = 0., hole = 0.;
        ${joints ? `vec2 cell = vec2(q.x / 2.4, q.y / 1.5), f = abs(fract(cell) - .5); seam = max(smoothstep(.5 - .008 - apart * .0006, .5, f.x), smoothstep(.5 - .012 - apart * .0009, .5, f.y)) * near;
        vec2 tie = (abs(f - vec2(.26, .24))) * vec2(2.4, 1.5); hole = (1. - smoothstep(.028, .042, length(tie))) * near; tone *= .93 + .14 * stoneHash(floor(cell));` : ''}
        tone *= (1. - .50 * run) * (1. - .55 * crack) * (1. - .35 * pore) * (1. - .45 * seam) * (1. - .6 * hole);
        vec3 tint = mix(vec3(1.), vec3(1.12, .96, .80), run * step(.62, stoneHash(vec2(floor(q.x * .7), 3.))));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * tone * tint, stoneWeight);
        stoneHigh = (-.006 * crack - .004 * pore - .008 * seam - .014 * hole + .0035 * stoneNoise(q * 7.) * close) * stoneWeight; stoneWet = run;
      }
    }`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, mix(.90, .42, stoneWet * .8), stoneWeight);')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1. - stoneWeight;')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    if (stoneWeight > 0. && length(vViewPosition) < 30.) {
      vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
      vec3 slope = sign(det) * (dFdx(stoneHigh) * r1 + dFdy(stoneHigh) * r2); normal = normalize(abs(det) * normal - slope);
    }`);
}

/**
 * Parallax occlusion: the picture of a surface is looked up where the line of sight really meets its relief, so that
 * joints sink and edges hide what is behind them. The height comes from the alpha channel of the normal map,
 * `depth` is its range in metres, and it fades out where nobody could see it.
 */
export function deepen(shader: Shader, depth: number): void {
  const moved = (chunk: string) => chunk.replaceAll('vMapUv', 'deepUv').replaceAll('vNormalMapUv', 'deepUv').replaceAll('vRoughnessMapUv', 'deepUv');
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
    vec2 deepUv = vMapUv;
    float deepFar = length(vViewPosition), deepShare = 1. - smoothstep(9., 22., deepFar);
    if (deepShare > 0.) {
      vec3 N = normalize(vNormal) * (gl_FrontFacing ? 1. : -1.), V = vViewPosition / deepFar, px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
      vec2 ux = dFdx(vMapUv), uy = dFdy(vMapUv); vec3 a = cross(py, N), b = cross(N, px); float det = dot(px, a), up = max(dot(V, N), .16);
      // How far the picture moves for each metre the surface lies lower.
      vec2 slide = -vec2(dot(V, a * ux.x + b * uy.x), dot(V, a * ux.y + b * uy.y)) / (abs(det) < 1e-9 ? 1e-9 : det) / up * ${depth.toFixed(4)} * deepShare;
      float layer = 0., high = textureGrad(normalMap, deepUv, ux, uy).a, above = high, steps = mix(14., 7., up);
      for (int i = 0; i < 14; i++) {
        if (1. - high <= layer) break;
        above = high; layer += 1. / steps; deepUv = vMapUv + slide * layer; high = textureGrad(normalMap, deepUv, ux, uy).a;
      }
      float over = layer - (1. - high), under = (1. - above) - (layer - 1. / steps);
      if (layer > 0.) deepUv -= slide / steps * clamp(over / max(over + under, 1e-4), 0., 1.);
    }
    ${moved(THREE.ShaderChunk.map_fragment)}`)
    .replace('#include <normal_fragment_maps>', moved(THREE.ShaderChunk.normal_fragment_maps))
    .replace('#include <roughnessmap_fragment>', moved(THREE.ShaderChunk.roughnessmap_fragment));
}
