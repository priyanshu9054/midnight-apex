import * as THREE from 'three';
import { CROSS_TOWN_Z, streetHeight } from './height';
import { weathered } from './surfaces';
import { mergeAll } from './roadkit';

export const crossings = [-97, -1, 143];
export const tunnelStart = 4;
export const tunnelEnd = -108;

/** Drape the continuous asphalt, pavement and lamp pools over the same profile as the cars. */
export function grade(geometry: THREE.BufferGeometry) {
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    p.setY(i, p.getY(i) + streetHeight(p.getX(i),p.getZ(i)));
  }
  geometry.computeVertexNormals();
  return geometry;
}

const titles = [
  ['湾岸高速', 'BAY EXPRESSWAY   /   E7', '#04deff'],
  ['第七埠頭', 'PIER 07    ↗    450 m', '#fab437'],
  ['夜行街道', 'NIGHT RUN   •   CENTRAL', '#ff3275'],
  ['東港整備', 'EAST BAY    /    MOTOR WORKS', '#ff982d'],
  ['深夜営業', 'MIDNIGHT   /   CUSTOMS', '#39def7'],
  ['湾岸倉庫', 'HARBOUR    /    SHIPPING', '#d055ff'],
];

function signTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256 * titles.length;
  const ctx = canvas.getContext('2d')!;
  titles.forEach(([title,caption,color], i) => {
    ctx.save();
    ctx.translate(0,i*256);
    ctx.fillStyle = '#0b0c1a';
    ctx.fillRect(0,0,1024,256);
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.strokeRect(13,13,998,230);
    ctx.shadowColor = color;
    ctx.shadowBlur = 19;
    ctx.fillStyle = color;
    ctx.font = 'italic 900 138px "Hiragino Sans",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title,512,149);
    ctx.font = 'bold 43px monospace';
    ctx.fillStyle = '#f1effa';
    ctx.fillText(caption,512,217);
    for (const x of [58,849]) {
      for (let n = 0; n < 3; n++) {
        ctx.beginPath();
        ctx.moveTo(x+n*35,65);
        ctx.lineTo(x+n*35+33,112);
        ctx.lineTo(x+n*35,159);
        ctx.stroke();
      }
    }
    ctx.restore();
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Structural pieces use a single vertex-colour draw per material, including the lights. */
/** Yard lamps on the walls of the side streets: metres from the avenue, and their height. */
const LAMPS = [20.5, 31.5] as const, LAMP_HIGH = 5.05;

/**
 * The light of those lamps, worked out per pixel, since a street can only have so many real ones.
 * Goes into any material that stands there.
 */
export function alleyLight(shader: { vertexShader: string; fragmentShader: string }): void {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAlley;')
    .replace('#include <project_vertex>', `#include <project_vertex>
      vec4 alleyAt = vec4(transformed, 1.);
      #ifdef USE_BATCHING
      alleyAt = batchingMatrix * alleyAt;
      #endif
      #ifdef USE_INSTANCING
      alleyAt = instanceMatrix * alleyAt;
      #endif
      vAlley = (modelMatrix * alleyAt).xyz;`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAlley;')
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      if (abs(vAlley.x) > 11. && abs(vAlley.x) < 46. && vAlley.y < 9.) {
        vec3 facing = inverseTransformDirection(normal, viewMatrix), sum = vec3(0.);
        float dz = ${crossings.slice(1).reduce((nearest, z) => `(abs(vAlley.z - ${z.toFixed(1)}) < 24. ? vAlley.z - ${z.toFixed(1)} : ${nearest})`, `vAlley.z - ${crossings[0].toFixed(1)}`)};
        if (abs(dz) < 5.9) for (int i = 0; i < 4; i++) {
          vec3 to = vec3(sign(vAlley.x) * (i < 2 ? ${LAMPS[0].toFixed(1)} : ${LAMPS[1].toFixed(1)}), ${LAMP_HIGH.toFixed(2)}, (i == 0 || i == 2 ? 1. : -1.) * 5.1) - vec3(vAlley.xy, dz);
          float far = dot(to, to);
          sum += (i == 0 || i == 3 ? vec3(1., .62, .30) : vec3(.72, .86, 1.)) * (saturate(dot(facing, to / sqrt(far))) * .8 + .2) / (1. + far * .22);
        }
        reflectedLight.directDiffuse += diffuseColor.rgb * sum * 3.6;
      }`);
}

class Parts {
  private readonly solid: THREE.BufferGeometry[] = [];
  private readonly glow: THREE.BufferGeometry[] = [];
  private readonly signs: THREE.BufferGeometry[] = [];

  box(x:number,y:number,z:number,w:number,h:number,d:number,color:number,bright=false,pitch=0) {
    const part = new THREE.BoxGeometry(w,h,d).rotateX(pitch).translate(x,y,z);
    const rgb = new THREE.Color(color);
    if (bright) rgb.multiplyScalar(3.2);
    const colors = new Float32Array(part.attributes.position.count*3);
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors,i);
    part.setAttribute('color',new THREE.BufferAttribute(colors,3));
    (bright ? this.glow : this.solid).push(part);
  }

  sign(index:number,x:number,y:number,z:number,w:number,yaw=0) {
    const panel = new THREE.PlaneGeometry(w,w/4).rotateY(yaw).translate(x,y,z);
    const uv = panel.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setY(i,1-(index+1-uv.getY(i))/titles.length);
    }
    this.signs.push(panel);
  }

  finish(name:string, map:THREE.Texture) {
    const group = new THREE.Group();
    group.name = name;
    const frame = new THREE.Mesh(mergeAll(this.solid)!, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: .56, metalness: .24,
    }));
    // Concrete in the walls of the side streets and all of the viaduct, but not in its dark steel or the garage doors.
    const alley = name === 'junctions';
    frame.material.onBeforeCompile = shader => {
      weathered(shader, alley ? `step(10., abs(at.x)) * step(min(min(abs(at.z - ${crossings[0].toFixed(1)}), abs(at.z - ${crossings[1].toFixed(1)})), abs(at.z - ${crossings[2].toFixed(1)})), 7.2)` : 'smoothstep(.055, .075, vColor.g)', !alley);
      if (alley) alleyLight(shader);
    };
    frame.material.customProgramCacheKey = () => name;
    frame.receiveShadow = true;
    const tubes = new THREE.Mesh(mergeAll(this.glow)!, new THREE.MeshBasicMaterial({ vertexColors:true }));
    const panels = new THREE.Mesh(mergeAll(this.signs)!,new THREE.MeshBasicMaterial({
      map, color:new THREE.Color(1.7,1.7,1.7),
    }));
    group.add(frame,tubes,panels);
    return group;
  }
}

function portRoad(lamps:THREE.Vector3[]) {
  const parts = new Parts();
  const center = 122;
  const concrete = 0x535865;
  const graphite = 0x222431;
  // Each 4 m span is tilted about its own midpoint to meet the adjacent span seamlessly.
  for (let z = -218; z <= 2; z += 4) {
    const a = streetHeight(center,z-2);
    const b = streetHeight(center,z+2);
    const y = (a+b)/2;
    const pitch = Math.atan2(a-b,4);
    const span = Math.hypot(4,b-a)+.025;
    const tunnel = z >= tunnelEnd;
    parts.box(center,y-.52,z,26,1,span,concrete,false,pitch);
    // A separate carriageway outside the pillars, rising on the same slab.
    parts.box(138.6,y-.47,z,9.6,.93,span,graphite,false,pitch);
    parts.box(142.9,y+.48,z,.54,1,span,concrete,false,pitch);
    parts.box(138.45,y+.025,z,.12,.016,2,0xeece94,false,pitch);
    if ((z+2)%16===0 && z<-108) {
      for (const side of [-1,1]) {
        const x = center + 9.55*side;
        parts.box(x,y+3.53,z,.13,5.4,.14,graphite);
        parts.box(x-side*.88,y+6.21,z,1.92,.13,.27,graphite);
        parts.box(x-side*1.42,y+6.11,z,1.13,.09,.24,0xffaf79,true);
        lamps.push(new THREE.Vector3(x-side*1.42,y+5.96,z));
      }
    }
    if (z<-196 || z>-22) {
      for (const x of [134.15,142.9]) parts.box(x,y+2.35,z,.5,4.7,span,concrete,false,pitch);
      parts.box(138.6,y+4.8,z,9.6,.38,span,concrete,false,pitch);
    }
    for (const s of [-1,1]) {
      const edge = center+s*9.55;
      const opening = s===1 && z>=-196 && z<=-22;
      parts.box(edge,y+(opening ? .39:.59),z,.61,opening ? .76:1.11,span,concrete,false,pitch);
      parts.box(edge-s*.31,y+(opening ? .62:.91),z,.032,.086,span,tunnel ? 0x0573ec : 0xff6709,true,pitch);
      if (tunnel) {
        parts.box(center+s*10.28,y+(opening ? 5.12:3.27),z,1.03,opening ? 2.84:6.54,span,concrete,false,pitch);
        parts.box(center+s*9.74,y+(opening ? 3.92:2.59),z,.135,.62,span,0x152a51,false,pitch);
        parts.box(center+s*9.68,y+(opening ? 3.67:3.02),z,.13,.083,span,0x3ab7ff,true,pitch);
        parts.box(center+s*9.71,y+3.44,z,.19,4.58,.15,graphite);
        parts.box(center+s*7.74,y+5.48,z,4.54,.49,span,graphite,false,pitch);
        parts.box(center+s*6.1,y+5.17,z,.36,.18,3.03,0xb6e9ff,true,pitch);
      } else {
        parts.box(edge,y+1.56,z,.115,.87,.115,chrome);
        parts.box(edge,y+1.91,z,.107,.086,span,chrome,false,pitch);
      }
    }
    if (tunnel) {
      parts.box(center,y+6.21,z,22.1,.84,span,graphite,false,pitch);
      if ((z-2)%12 === 0) {
        lamps.push(new THREE.Vector3(center,y+4.8,z));
        parts.box(center,y+5.67,z,12,.19,.31,concrete);
        parts.box(center,y+5.56,z,3,.074,.26,0x36baff,true);
      }
    } else if ((z-2)%12 === 0 && Math.abs(z - CROSS_TOWN_Z) > 11) {
      for (const s of [-1,1]) parts.box(center+s*7,y/2-.4,z,2.3,y+.5,1.65,concrete);
    }
  }
  // Parallel elevated city freeway over the covered port section.
  for (const side of [-1,1]) {
    parts.box(center+side*10.69,16,-53,.58,1.29,176,concrete);
    parts.box(center+side*10.69,16.58,-53,.64,.084,176,0xff942f,true);
  }
  parts.box(center,14.91,-53,22.6,1.01,176,concrete);
  for (let z = -136; z <= 24; z += 16) {
    for (const side of [-1,1]) {
      parts.box(center+side*11.5,7.21,z,1.46,14.51,1.9,concrete);
      parts.box(center+side*11.5,13.8,z,3.44,1.25,2.7,graphite);
    }
  }
  parts.box(center,7.81,4.1,23.4,3.93,.9,graphite);
  parts.sign(0,center,7.86,4.61,12.6);
  for (const side of [-1,1]) {
    parts.box(center+side*8.7,7.77,4.59,2.36,.09,.081,0x00cfff,true);
    parts.box(center+side*8.7,7.34,4.59,1.55,.09,.081,0x00cfff,true);
    parts.box(center+side*9.45,streetHeight(center,-179)+3.48,-179,.29,7.12,.29,graphite);
  }
  const gantryY = streetHeight(center,-179)+7.02;
  parts.box(center,gantryY,-179,19.3,.57,.42,graphite);
  parts.sign(1,center,gantryY,-178.74,10.8);
  return parts;
}

const chrome = 0x9096a7;

function sideStreets() {
  const parts = new Parts();
  crossings.forEach((z,i) => {
    for (const side of [-1,1]) {
      // Side streets are closed by a marshal fence before they reach the racing surface.
      parts.box(side*35,.011,z,52,.018,10.8,0x363747);
      for (let x = 14; x <= 58; x += 6) {
        parts.box(side*x,.029,z,2.5,.013,.12,0xd6cda1);
      }
      for (let j = -4; j <= 4; j++) {
        parts.box(side*11.4,.72,z+j*1.16,.15,1.37,.15,0xaeb4bd);
        parts.box(side*11.4,1.29,z+j*1.16,.17,.13,.17,0xee5320,true);
      }
      parts.box(side*11.4,.8,z,.17,.23,10.29,0xbb1e35);
      for (const edge of [-1,1]) {
        parts.box(side*34,4.6,z+edge*6.37,39,9.2,1.35,0x434251);
        parts.box(side*34,4,z+edge*5.65,39,.087,.15,0x005df7,true);
        LAMPS.forEach((x, k) => {
          parts.box(side*x,LAMP_HIGH+.16,z+edge*5.44,.52,.12,.5,0x1a1c22);
          parts.box(side*x,LAMP_HIGH+.07,z+edge*5.42,.42,.06,.4,(edge > 0) === (k === 0) ? 0xffb066 : 0xbcd8ff,true);
        });
      }
      const garageZ = z + 14.2;
      const x = side*12.88;
      parts.box(side*20.9,3.22,garageZ,15.95,6.44,15.38,0x2e3039);
      parts.box(x,4.48,garageZ,1.96,.32,15.69,0x1a1c26);
      parts.box(x-side*.92,4.27,garageZ,.09,.087,15.29,0xfe472d,true);
      for (const lane of [-1,0,1]) {
        const doorZ = garageZ + lane*4.94;
        parts.box(x,2.05,doorZ,.24,3.88,4.58,0x0c1321);
        for (let slat = 0; slat < 13; slat++) {
          parts.box(x-side*.137,.36+slat*.276,doorZ,.09,.239,4.3,0x535b6b);
        }
        parts.box(x-side*.19,3.945,doorZ,.09,.076,2.27,0xffffca,true);
      }
      parts.sign(3+i,x-side*.18,5.48,garageZ,6.7,-side*Math.PI/2);
      // Vertical lit service passage between the garage and the next tower.
      parts.box(side*25,.021,garageZ+9.43,24,.04,3.34,0x21212a);
      parts.box(side*25,3.05,garageZ+11.25,24,6.1,.38,0x323749);
      for (let j = 0; j < 5; j++) {
        parts.box(side*(15+j*4),3.72,garageZ+11.04,2.3,.151,.14,0xff237e,true);
      }
      parts.box(side*12.13,7.78,z+6.08,.32,15.65,.31,0x252632);
      parts.box(side*12.13,11.49,z+6.08,8.12,2.18,.4,0x252632);
      parts.sign(2+i,side*12.13,11.49,z+5.84,8,Math.PI);
    }
    for (const edge of [-1,1]) {
      for (let i = -9; i <= 9; i++) {
        parts.box(i*.88,.025,z+edge*5,.48,.01,1.8,0x888b98);
      }
    }
  });
  return parts;
}

export function buildExpressway(lamps:THREE.Vector3[]) {
  const texture = signTexture();
  return {
    port: portRoad(lamps).finish('port_viaduct',texture),
    junctions: sideStreets().finish('junctions',texture),
  };
}
