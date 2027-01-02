import * as THREE from 'three';
import { crossings } from './expressway';
import { dice } from './island/dice';
import { type Frame, mergeAll, makeRadialGlow } from './roadkit';

/** Repeated kerb furniture and a lit pedestrian bridge at the end of the straight. */
export function boulevard(frames: Frame[], end: number) {
  const group = new THREE.Group();
  group.name = 'boulevard';
  const metal: THREE.BufferGeometry[] = [];
  const timber: THREE.BufferGeometry[] = [];
  const amber: THREE.BufferGeometry[] = [];
  const pink: THREE.BufferGeometry[] = [];
  const cyan: THREE.BufferGeometry[] = [];
  const foliage: THREE.BufferGeometry[] = [];
  const lightPools: THREE.BufferGeometry[] = [];
  const bark: THREE.BufferGeometry[] = [];
  const leaves: THREE.BufferGeometry[] = [];
  const roll = dice(4242);
  function box(parts: THREE.BufferGeometry[], x: number, y: number, z: number,
    w: number, h: number, d: number) {
    parts.push(new THREE.BoxGeometry(w,h,d).translate(x,y,z));
  }
  function palm(x: number, z: number, height: number, base=0) {
    box(metal,x,base+.465,z,1.64,.62,3.9);
    box(amber,x,base+.735,z,1.67,.037,3.94);
    box(metal,x,base+.8,z,1.69,.08,3.96);
    for (let i = 0; i < 16; i++) {
      foliage.push(shrub(x + (i%2 ? .35 : -.35),base+.93,z + Math.floor(i/2)*.46 - 1.6, .6 + .45*Math.sin(4*i)**2, roll));
    }
    const trunk = new THREE.CylinderGeometry(.14,.245,height,10,16);
    const colors = [];
    for (let i = 0; i < trunk.attributes.position.count; i++) {
      const y = trunk.attributes.position.getY(i) + height/2;
      const angle = trunk.attributes.uv.getX(i)*Math.PI*2;
      const lit = 1.05 * Math.exp(-y*.77) * (.52+.48*Math.cos(angle)) + .022;
      colors.push(lit,lit*.29,lit*.043);
    }
    trunk.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    bark.push(trunk.translate(x,base+height/2+.82,z));
    for (let i = 0; i < 13; i++) {
      const blade = new THREE.PlaneGeometry(1.07,3.6,2,9);
      const positions = blade.attributes.position;
      for (let v = 0; v < positions.count; v++) {
        const t = .5 + positions.getY(v)/3.6;
        const u = positions.getX(v);
        positions.setXYZ(v, u*(.18+.82*Math.sin(Math.PI*t)),
          (4.9 + 2.9*Math.cos(i*2.4))*t - 5.1*t*t - Math.abs(u)*.37, t*3.6);
      }
      const tint = new THREE.Color(1,.89,.62).multiplyScalar(i%3 === 0 ? 3.4 : .74);
      const colors = new Float32Array(positions.count*3);
      for (let v = 0; v < positions.count; v++) tint.toArray(colors,v*3);
      blade.setAttribute('color',new THREE.BufferAttribute(colors,3));
      blade.rotateY(i*2.4).translate(x,base+height+.82,z);
      leaves.push(blade);
    }
    lightPools.push(new THREE.PlaneGeometry(4,6).rotateX(-Math.PI/2).translate(x,base+.17,z));
  }

  // Everything here stands on the pavement of the straight: clear of the bends and the side streets.
  const free = (z: number, reach: number) => (z < -228 || z > -142) && Math.abs(z) < 244 - reach && !crossings.some(c => Math.abs(c-z) < 5.6+reach);
  for (const side of [-1,1]) {
    let index = 0;
    for (let d = 17 + (side < 0 ? 9 : 0); d < end-15; d += 24) {
      const frame = frames.find(f => f.distance >= d)!;
      const x = frame.pos.x - side*10.66;
      const z = frame.pos.z;
      if (free(z,2)) palm(x,z,6.6 + 1.6*Math.sin(index*4 + side));
      for (let j = 0; j < 6; j++) {
        const bx = x + side*1.18;
        const bz = z + j*4;
        if (!free(bz,.2)) continue;
        metal.push(new THREE.CylinderGeometry(.064,.092,.97,8).translate(bx,.645,bz));
        box(amber,bx,1.044,bz,.129,.021,.129);
      }
      index++;
      if (!free(z+6,1.2)) continue;
      for (let j = 0; j < 4; j++) {
        box(timber,x+.12*j*side,.63,z+6,.096,.065,2.1);
        box(timber,x, .75+j*.115,z+6,.055,.087,2.1);
      }
      for (const offset of [-.83,.83]) {
        box(metal,x+.19*side,.4,z+6+offset,.49,.46,.085);
        box(metal,x,.86,z+6+offset,.09,.68,.08);
      }
    }
  }
  for (const s of [-1,1]) {
    for (const z of [-206,-195,-187]) palm(s*12.5,z,4.9+1.9*Math.sin(z*s),7.84);
    for (const z of [-161,-154]) palm(s*12.5,z,7.6+1.6*Math.sin(z*s),5.62);
  }
  for (const z of [-122,105]) {
    box(metal,0,7.7,z,27,.47,3.6);
    for (const s of [-1,1]) {
      box(metal,11.7*s,3.88,z,.58,7.75,3.56);
      box(metal,0,9.08,z+1.71*s,27,.12,.12);
      box(s > 0 ? pink : cyan,0,7.49,z+1.83*s,26,.067,.083);
      for (let x = -12; x <= 12; x += 1.2) box(metal,x,8.49,z+1.71*s,.057,1.24,.057);
    }
  }
  const mesh = (parts: THREE.BufferGeometry[], material: THREE.Material) => {
    group.add(new THREE.Mesh(mergeAll(parts)!,material));
  };
  mesh(metal,new THREE.MeshStandardMaterial({ color: 0x313541, metalness: .58, roughness: .34 }));
  mesh(timber,new THREE.MeshStandardMaterial({ color: 0x935332, roughness: .47 }));
  mesh(amber,new THREE.MeshBasicMaterial({ color: new THREE.Color(5,1.54,.16) }));
  mesh(pink,new THREE.MeshBasicMaterial({ color: new THREE.Color(5,.015,1.4) }));
  mesh(cyan,new THREE.MeshBasicMaterial({ color: new THREE.Color(.05,1.45,5) }));
  mesh(foliage,new THREE.MeshStandardMaterial({ color: 0x6d9a44, vertexColors: true, side: THREE.DoubleSide, roughness: .58 }));
  mesh(lightPools,new THREE.MeshBasicMaterial({ map: makeRadialGlow(), color: 0xff7819,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: .47 }));
  mesh(bark,new THREE.MeshBasicMaterial({ vertexColors:true, map: barkTexture() }));
  mesh(leaves,new THREE.MeshBasicMaterial({ map: frondTexture(), vertexColors:true, side: THREE.DoubleSide, alphaTest: .38 }));
  return group;
}

/** A clipped bush: a dark heart with folded leaves standing out of it on every side. */
function shrub(x: number, y: number, z: number, height: number, roll: () => number): THREE.BufferGeometry {
  const LEAVES = 60, at: number[] = [], normal: number[] = [], color: number[] = [], index: number[] = [];
  const heart = new THREE.IcosahedronGeometry(.27,1), inner = heart.attributes.position;
  for (let i = 0; i < inner.count; i++) {
    at.push(inner.getX(i),inner.getY(i)*height,inner.getZ(i)); normal.push(inner.getX(i)/.27,inner.getY(i)/.27,inner.getZ(i)/.27); color.push(.16,.17,.13); index.push(i);
  }
  const out = new THREE.Vector3(), along = new THREE.Vector3(), across = new THREE.Vector3(), root = new THREE.Vector3(), point = new THREE.Vector3();
  for (let i = 0; i < LEAVES; i++) {
    // Spread evenly over the ball, leaving out the side that stands in the soil.
    const up = 1 - 1.35*(i+.5)/LEAVES, turn = i*2.39996 + roll()*.7, flat = Math.sqrt(1-up*up);
    out.set(Math.cos(turn)*flat,up,Math.sin(turn)*flat);
    along.set(roll()-.5,roll()*.9-.1,roll()-.5).addScaledVector(out,.55).normalize();
    across.crossVectors(along,out).normalize();
    const long = .15+.09*roll(), wide = long*.27, tone = .55+.6*roll(), first = at.length/3;
    root.copy(out).multiplyScalar(.27+.07*roll());
    const corner = (a: number, b: number, lift: number, light: number) => {
      point.copy(root).addScaledVector(along,a).addScaledVector(across,b).addScaledVector(out,lift);
      at.push(point.x,point.y*height,point.z);
      point.copy(out).addScaledVector(across,b > 0 ? .45 : b < 0 ? -.45 : 0).normalize();
      normal.push(point.x,point.y,point.z); color.push(tone*light*(.85+.3*roll()),tone*light,tone*light*.8);
    };
    corner(0,0,0,.6); corner(long*.48,wide,.025,1); corner(long,0,-.01,1.15); corner(long*.48,-wide,.025,.9);
    index.push(first,first+1,first+2,first,first+2,first+3);
  }
  const bush = new THREE.BufferGeometry();
  bush.setAttribute('position',new THREE.Float32BufferAttribute(at,3));
  bush.setAttribute('normal',new THREE.Float32BufferAttribute(normal,3));
  bush.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
  bush.setIndex(index);
  return bush.translate(x,y,z);
}

function frondTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#604025';
  ctx.fillRect(125,0,6,512);
  for (let i = 0; i < 45; i++) {
    const y = 509-i*11;
    for (const x of [0,256]) {
      ctx.fillStyle = i%3 ? '#152119' : '#36311b';
      ctx.beginPath();
      ctx.moveTo(128,y);
      ctx.quadraticCurveTo(x,y-15,x,y-54);
      ctx.quadraticCurveTo(x,y-23,128,y-9);
      ctx.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function barkTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#45383a';
  ctx.fillRect(0,0,128,512);
  for (let y = 0; y < 512; y += 7) {
    for (let x = 0; x < 128; x += 11) {
      ctx.fillStyle = Math.random() < .35 ? '#faf6cb' : '#af9181';
      ctx.fillRect(x,y+Math.random()*3,10,4);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
