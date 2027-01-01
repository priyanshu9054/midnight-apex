import * as THREE from 'three';
import { makeGraffiti, makeInteriors } from './cityTextures';

let graffiti: THREE.CanvasTexture | undefined;
/** Painted concrete, shared by the barriers and the shutters. */
export const graffitiSheet = () => (graffiti ??= makeGraffiti());

/** Light colour of each kind of shop, matching the cells of the interior sheet. */
export const SHOP_LIGHT = [[1, 1.02, 1.04], [1, .66, .36], [.86, .95, 1.08], [.62, .44, 1], [1, .86, .68], [1, .55, .25], [.86, 1, 1.08], [.66, .82, 1.1]] as const;

export interface Bay { width: number; height: number; kind: number; seed: number; state: 0 | 1 | 2 }

/**
 * One shop window. `state` 0 is open, 1 is closed with a night light on, 2 is
 * shuttered. The room behind the glass exists only in the fragment shader: each
 * pixel traces its view ray into a box and paints whatever wall it meets.
 */
export function bayQuad(b: Bay): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(b.width, b.height);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * b.width, uv.getY(i) * b.height);
  const data = new Float32Array(uv.count * 4);
  for (let i = 0; i < uv.count; i++) data.set([b.width, b.kind, b.seed, b.state], i * 4);
  g.setAttribute('aBay', new THREE.BufferAttribute(data, 4));
  return g;
}

export function shopGlass(): THREE.MeshStandardMaterial {
  const uniforms = { uRooms: { value: makeInteriors() }, uPaint: { value: graffitiSheet() } };
  const material = new THREE.MeshStandardMaterial({ color: 0x050608, roughness: .07, metalness: 0, emissive: 0xffffff, envMapIntensity: 1.3 });
  material.defines = { USE_UV: '' };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aBay; varying vec4 vBay; varying vec2 vAt; varying vec3 vWorld; varying vec3 vOut;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vBay = aBay; vAt = uv; vWorld = (modelMatrix * vec4(position, 1.)).xyz; vOut = mat3(modelMatrix) * normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uRooms, uPaint;
        varying vec4 vBay; varying vec2 vAt; varying vec3 vWorld; varying vec3 vOut;
        const vec3 LIGHTS[8] = vec3[8](${SHOP_LIGHT.map(c => `vec3(${c.map(v => v.toFixed(3)).join(',')})`).join(',')});
        float shopHash(vec2 p) { return fract(sin(dot(p, vec2(41.7, 289.3))) * 43758.5453); }
        vec4 roomCell(float cell, vec2 at, float lod) {
          vec2 q = clamp(at, .008, .992);
          return textureLod(uRooms, vec2((mod(cell, 4.) + q.x) / 4., 1. - (floor(cell / 4.) + 1. - q.y) / 3.), lod);
        }
        vec3 shopRoom(vec2 at, vec3 ray, float lod, float open) {
          float W = vBay.x, H = 3.2, D = 2.6 + 2.4 * fract(vBay.z * 7.31);
          vec3 light = LIGHTS[int(vBay.y + .5)];
          vec2 far = vec2(ray.x > 0. ? W : 0., ray.y > 0. ? H : 0.);
          float tx = (far.x - at.x) / (abs(ray.x) < 1e-3 ? 1e-3 * (ray.x < 0. ? -1. : 1.) : ray.x);
          float ty = (far.y - at.y) / (abs(ray.y) < 1e-3 ? 1e-3 * (ray.y < 0. ? -1. : 1.) : ray.y);
          float tz = D / max(ray.z, 1e-3);
          float t = min(tz, min(tx, ty));
          vec3 p = vec3(at, 0.) + ray * t;
          vec3 c;
          if (t == tz) c = roomCell(vBay.y, p.xy / vec2(W, H), lod).rgb * light * .95;
          else if (t == ty && ray.y > 0.) {
            float lane = abs(abs(p.x / W - .5) - .24);
            float lamp = smoothstep(.055, .03, lane) * step(.22, fract(p.z / 1.25));
            c = light * (.16 + 2.6 * lamp);
          } else if (t == ty) {
            vec2 tile = floor(p.xz * 2.2);
            c = light * (.13 + .035 * mod(tile.x + tile.y, 2.)) + light * .22 * smoothstep(.09, .0, abs(abs(p.x / W - .5) - .24));
          } else {
            float row = fract(p.y * 1.9), goods = shopHash(floor(vec2(p.z * 6., p.y * 1.9)));
            c = light * mix(.30, .10 + .42 * goods, step(.12, row) * step(row, .72) * step(.3, p.y));
          }
          c *= (.5 + .5 * p.y / H) * exp(-p.z * .10);
          // Someone, or something, standing between the window and the back wall.
          float tf = (.5 + .9 * fract(vBay.z * 3.77)) / max(ray.z, 1e-3);
          vec2 f = (at + ray.xy * tf) / vec2(W, 2.75);
          if (tf < t && f.x > 0. && f.x < 1. && f.y > 0. && f.y < 1.) {
            vec4 cut = roomCell(8. + floor(fract(vBay.z * 5.13) * 4.), f, lod);
            c = mix(c, cut.rgb * light * .42, smoothstep(.35, .65, cut.a));
          }
          return c * open;
        }`)
      .replace('#include <emissivemap_fragment>', `
        vec3 wallOut = normalize(vOut);
        vec3 along = normalize(cross(vec3(0., 1., 0.), wallOut));
        vec3 gaze = normalize(vWorld - cameraPosition);
        vec3 ray = vec3(dot(gaze, along), gaze.y, -dot(gaze, wallOut));
        float shopAway = distance(vWorld, cameraPosition);
        float lod = clamp(log2(shopAway * .15) + .5 * (1. - ray.z), 0., 6.);
        float edge = min(vAt.x, vBay.x - vAt.x);
        // Door in one bay in three, a transom over everything, painted steel frames.
        float door = step(.62, fract(vBay.z * 9.7)) * step(abs(abs(vAt.x - vBay.x * .5) - .92), .045);
        float frame = max(max(step(edge, .075), step(abs(vAt.y - 2.52), .035)), max(step(vAt.y, .11), door * step(vAt.y, 2.5)));
        vec3 seen;
        if (vBay.w > 1.5) {
          float slat = fract(vAt.y * 11.);
          vec2 cell = vec2(mod(floor(vBay.z * 8.), 2.), floor(fract(vBay.z * 6.3) * 4.));
          vec3 paint = texture2D(uPaint, vec2((cell.x + clamp(vAt.x / vBay.x, .02, .98)) / 2., (cell.y + clamp(vAt.y / 3.3, .03, .97)) / 4.)).rgb;
          diffuseColor.rgb = mix(vec3(.10, .105, .12), paint, .8) * (.55 + .45 * smoothstep(0., .5, slat)) * (1. - frame * .7);
          seen = diffuseColor.rgb * .085;
        } else {
          seen = shopRoom(vAt, ray, lod, vBay.w > .5 ? .055 : .92) * (1. - frame);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.05, .052, .06), frame);
        }
        totalEmissiveRadiance = seen;`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = vBay.w > 1.5 ? .48 : roughness;`);
  };
  // Emission is computed after roughness in the stock shader, so nothing above depends on order.
  material.customProgramCacheKey = () => 'shop-glass';
  return material;
}
