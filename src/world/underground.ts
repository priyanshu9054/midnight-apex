import * as THREE from 'three';
import { seeded } from './cityTextures';
import { basement, riverTunnel, streetHeight } from './height';
import { parkedFleet, type ParkingSpot } from './parked';
import { makeRadialGlow, mergeAll, type Frame } from './roadkit';
import { weathered } from './surfaces';
import { Graffiti } from './graffiti';

const labels = [
  ['01    RIVER CHANNEL', 'DOWNTOWN    ↑', '#087078'],
  ['02    CENTRAL', 'DOWNTOWN    ↑', '#16595e'],
  ['P    UNDERGROUND', 'ENTRY    ↓    B2', '#8523af'],
  ['B2    EAST', 'PARKING    ↑', '#8324ac'],
  ['B1    WEST', 'EXIT    ↑', '#194db5'],
  ['03    FREIGHT', 'EXPRESSWAY    ↑', '#175d50'],
  ['04    PORT', 'BAYSIDE    ↑', '#16594b'],
  ['B2', '', '#732495'], ['B1', '', '#164590'],
];

function signAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 256 * labels.length;
  const c = canvas.getContext('2d')!;
  c.textAlign = 'center';
  for (const [title, sub, color] of labels) {
    c.fillStyle = color; c.fillRect(0,0,1024,256);
    c.lineWidth = 5; c.strokeStyle = '#eeeeff'; c.strokeRect(11,11,1002,234);
    c.fillStyle = '#ffffff'; c.font = sub ? 'bold 94px sans-serif' : 'bold 190px sans-serif';
    c.save();
    c.translate(512,0);
    if (!sub) c.scale(3.2,1);
    c.fillText(title,0,sub ? 118 : 195,sub ? 945 : 268);
    c.restore();
    c.font = 'bold 72px sans-serif'; c.fillText(sub,512,213);
    c.translate(0,256);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

/** The northern districts share the racing spline, including its grade.
 * Lateral measurements below are in metres from the racing centreline. */
export function underground(frames: Frame[], lamps: THREE.Vector3[]) {
  const group = new THREE.Group(), rng = seeded(4701);
  group.name = 'river_and_garage';
  const concrete = 0x938e89, steel = 0x393744, caution = 0xff9d23;
  const violet = 0xd238ff, blue = 0x43adff, warm = 0xffb262;
  const spots: ParkingSpot[] = [], graffiti = new Graffiti();
  const stone = new THREE.MeshStandardMaterial({ vertexColors:true, side:THREE.DoubleSide, roughness:.73 });
  stone.onBeforeCompile = shader => weathered(shader);
  const lit = new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
  const spill = new THREE.MeshBasicMaterial({map:makeRadialGlow(), vertexColors:true, transparent:true,
    depthWrite:false, blending:THREE.AdditiveBlending, side:THREE.DoubleSide});
  const lettering = new THREE.MeshBasicMaterial({ map:signAtlas(), color:new THREE.Color(1.45,1.45,1.45) });
  const blocks: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [];
  const pools: THREE.BufferGeometry[] = [], signs: THREE.BufferGeometry[] = [];

  function flush() {
    for (const [batch, material] of [[blocks,stone],[glow,lit],[pools,spill],[signs,lettering]] as const) {
      if (!batch.length) continue;
      const mesh = new THREE.Mesh(mergeAll(batch)!, material);
      mesh.receiveShadow = material === stone;
      if (material !== spill) mesh.layers.enable(1);
      group.add(mesh);
      batch.length = 0;
    }
  }
  function paint(g: THREE.BufferGeometry, color: number, power = 0, dest = power ? glow : blocks) {
    const rgb = new THREE.Color(color).multiplyScalar(power || 1);
    const arr = new Float32Array(g.attributes.position.count * 3);
    for(let i=0;i<arr.length;i+=3) rgb.toArray(arr,i);
    dest.push(g.setAttribute('color',new THREE.BufferAttribute(arr,3)));
  }
  function panel(id: number, width: number, height: number) {
    const g = new THREE.PlaneGeometry(width,height).rotateY(Math.PI);
    const uv=g.attributes.uv;
    for(let j=0;j<uv.count;j++) uv.setY(j,1-(id+1-uv.getY(j))/labels.length);
    return g;
  }
  // Finish adjacent strips at exactly the same cross-section, even through the U-turn.
  function vertex(f: Frame, offset: number, height: number) {
    const v = f.pos.clone().addScaledVector(f.right,offset);
    v.y = streetHeight(v.x,v.z) + height;
    return v;
  }
  const boards = [[-180,358,0],[-210,665,1],[130,820,2],[241,820,3],[280,690,4],[226,570,5],[320,382,6]];
  const signAt = new Map(boards.map(([x,z,id]) => [frames.reduce((best,f) =>
    (f.pos.x-x)**2+(f.pos.z-z)**2 < (best.pos.x-x)**2+(best.pos.z-z)**2 ? f : best),id]));
  let next = 0;
  for (let i=1;i<frames.length-1;i++) {
    const a = frames[i], b = frames[i+1], {x,z} = a.pos;
    if (z < 265) continue;
    if (i % 65 === 0) flush();
    const yaw = Math.atan2(a.tangent.x,a.tangent.z);
    const pitch = Math.atan2(streetHeight(x,z)-streetHeight(b.pos.x,b.pos.z),a.pos.distanceTo(b.pos));
    const garage = basement(x,z), tunnel = riverTunnel(x,z);
    const channel = x < -129 && z < 696;
    const flyover = x > 238 && z < 540;
    const covered = garage || tunnel, ceiling = garage ? 5.25 : 6.45;
    const accent = garage ? (z < 704 && x < 315 ? blue : violet) : tunnel ? warm : flyover ? 0xff2678 : 0x45deff;
    const width = garage ? 24 : tunnel ? 11.8 : 13;
    function part(g: THREE.BufferGeometry, off: number, h: number) {
      return g.rotateX(pitch).rotateY(yaw).translate(...vertex(a,off,h).toArray());
    }
    function box(off:number,h:number,w:number,high:number,d:number,color:number,power=0,tilt=0) {
      // Local +X is the driver's left.
      paint(part(new THREE.BoxGeometry(w,high,d).rotateZ(tilt),off,h),color,power);
    }
    function strip(u:number,v:number,h:number,k:number,color:number,power=0) {
      const p=vertex(a,u,h), q=vertex(a,v,k), r=vertex(b,v,k), t=vertex(b,u,h);
      const g=new THREE.BufferGeometry().setFromPoints([p,q,r,p,r,t]);
      g.computeVertexNormals();
      paint(g,color,power);
    }
    if (garage) {
      for (const side of [-1,1]) strip(8.18*side,8.34*side,.043,.043,caution,.75);
    }
    if (covered) {
      strip(-width,width,ceiling,ceiling,0x78737c);
      for (const side of [-1,1]) {
        strip(side*width,side*width,0,ceiling,concrete);
        strip(side*(width-.06),side*(width-.06),.92,1.48,accent,.42);
        strip(side*7.35,side*7.52,ceiling-.3,ceiling-.3,0xbd5031);
        strip(side*7.56,side*7.62,ceiling-.27,ceiling-.27,steel);
        if (garage) strip(side*12.95,side*width,.155,.155,0x656475);
        else strip(side*11.76,side*9.85,4.42,ceiling,concrete);
      }
    } else if (channel || (x>92 && z>535)) {
      for (const side of [-1,1]) {
        strip(side*12.9,side*18,.14,6.45,concrete);
        strip(side*18,side*18,6.45,7.14,steel);
        strip(side*17.9,side*17.9,6.54,6.61,warm,1.35);
      }
    } else if (flyover) {
      strip(-13,13,-.42,-.42,concrete);
      for (const s of [-1,1]) {
        strip(s*13,s*13,-1.6,.21,concrete);
        strip(s*12.8,s*12.8,.2,1.12,steel);
        strip(s*12.75,s*12.75,.98,1.06,accent,2.4);
      }
    }
    const id = signAt.get(a);
    if (id !== undefined) {
      const h = covered ? ceiling-1.02 : 6.4;
      if (!covered) {
        for(const s of [-1,1]) box(s*10.5,h/2,.29,h,.27,steel);
        box(0,h,21,.28,.18,steel);
      }
      box(0,h,8.2,2.07,.24,steel);
      signs.push(part(panel(id,8,2).translate(0,0,-.15),0,h));
    }
    // The outside rail points into the next bend. A straight never gets arrows.
    const bend = frames[i+3]?.tangent.dot(a.right) ?? 0;
    if (Math.abs(bend)>.075 && i%2===0) {
      const side = -Math.sign(bend);
      const board = (g: THREE.BufferGeometry, c:number, gain=0) =>
        paint(part(g.rotateY(-side*.73),side*9.93,1.84),c,gain);
      box(side*9.93,.86,.1,1.72,.1,steel);
      board(new THREE.BoxGeometry(1.48,1.24,.1),0x151321);
      for(const t of [-1,1]) board(new THREE.BoxGeometry(.78,.19,.05).rotateZ(-side*t*.64).translate(0,.218*t,-.084),caution,2.1);
    }
    if (a.distance < next) continue;
    next = a.distance + (covered ? 10 : 18);
    if (covered) {
      box(0,ceiling-.16,width*2,.32,.62,concrete);
      for(const s of [-1,1]) {
        const h = ceiling-.42;
        box(s*4.9,h+.04,3.46,.15,.49,steel);
        box(s*4.9,h-.06,3.1,.07,.27,i%4 ? 0xffe7cc : accent,5.5);
        box(s*9.6,h-.05,.125,.1,4.8,accent,4);
        paint(part(new THREE.PlaneGeometry(10,13).rotateX(-Math.PI/2),s*5,.065),accent,.18,pools);
        if (garage) {
          box(s*11.3,2.62,1.16,5.24,1.16,concrete);
          box(s*11.3,2.76,1.19,1.95,1.19,accent,.52);
          signs.push(part(panel(accent===blue ? 8 : 7,1.15,1.04).translate(0,0,-.61),s*11.3,2.76));
          box(s*11.3,.62,1.23,1.24,1.23,steel);
          for(const y of [.26,.64,1.02]) box(s*11.3,y,1.26,.16,1.26,caution,.86);
          box(s*10.68,2.8,.055,1.64,.1,accent,3);
          box(s*17.6,h,5,.09,.16,accent,2.9);
          // Paint the stalls and leave occasional gaps and service aisles.
          for(let bay=0;bay<3;bay++) {
            const f=frames[i+bay], at=vertex(f,16.4*s,.174);
            const turn=Math.atan2(f.tangent.x,f.tangent.z);
            paint(new THREE.BoxGeometry(5.9,.015,.11).rotateY(turn).translate(...at.toArray()),0xe6d2af);
            if (rng()>.71 || Math.abs(pitch)>.018) continue;
            at.addScaledVector(f.tangent,1.66);
            const angle=turn+s*Math.PI/2+(rng()<.4 ? Math.PI : 0);
            spots.push({ x:at.x,z:at.z,yaw:angle, pose:new THREE.Matrix4().makeRotationY(angle).setPosition(at),
              tint:new THREE.Color([0xc5cbcb,0xa93631,0x151b28,0x365d97,0xe2a127,0x374248][Math.floor(rng()*6)]) });
          }
        } else {
          box(s*11.45,2.35,.56,4.7,.65,steel);
          box(s*11.12,2.4,.08,2.9,.18,0xffaa56,2.8);
          const at = vertex(a,11.66*s,2.54).addScaledVector(a.tangent,5.4);
          graffiti.add({piece:i+(s>0?2:0)}, {x:at.x,y:at.y,z:at.z,yaw:yaw+s*Math.PI/2},7.1);
        }
      }
      lamps.push(vertex(a,i%2 ? -3.6 : 3.6,ceiling-.7));
    } else {
      if (flyover) {
        box(0,-1,25,1.58,2,concrete);
        for (const s of [-1,1]) box(s*9,-6.7,1.7,11.4,2,concrete);
      }
      const s = i%2 ? 1 : -1;
      box(s*10.6,3.86,.14,7.72,.14,steel);
      box(s*8.6,7.7,4.1,.14,.16,steel);
      box(s*7.1,7.55,1.2,.1,.55,warm,6);
      lamps.push(vertex(a,s*7.1,7.38));
      paint(part(new THREE.PlaneGeometry(13,18).rotateX(-Math.PI/2),s*5,.057),warm,.12,pools);
    }
  }
  flush();
  const murals = graffiti.finish((material,patch) => { material.onBeforeCompile = patch; return material; });
  if (murals) group.add(murals);
  const parked = parkedFleet(spots,false);
  parked.traverse(o=>o.layers.enable(1));
  group.add(parked);
  // The surface avenue spans the mouth of the tunnel. Both streams of cars
  // wrap behind the river walls, well clear of the racing surface below.
  function bridgeBox(x:number,y:number,z:number,w:number,h:number,d:number,c:number,power=0) {
    paint(new THREE.BoxGeometry(w,h,d).translate(x,y,z),c,power);
  }
  bridgeBox(-227,1.18,462,214,.94,15,concrete);
  bridgeBox(-227,1.68,462,214,.06,14,steel);
  for(const s of [-1,1]) {
    bridgeBox(-227,2.06,462+s*7.1,214,.7,.44,concrete);
    bridgeBox(-227,2.47,462+s*7.2,214,.07,.13,warm,1.65);
    bridgeBox(-227+s*14.9,-2.57,462,6.2,6.58,15,concrete);
    for(let j=0;j<5;j++) {
      const x=-227+s*(16+j*21);
      bridgeBox(x,4.9,456,.14,6.4,.14,steel);
      bridgeBox(x,8.12,457.4,.12,.14,3,steel);
      bridgeBox(x,8,458.7,.54,.13,1.1,warm,6);
    }
  }
  flush();
  const commuters=Array.from({length:18},(_,i)=>({
    x:-330+(i%9+rng()*.35)*23,z:i<9 ? 459 : 465,yaw:i<9 ? Math.PI/2 : -Math.PI/2,
    tint:new THREE.Color([0xdfd6c4,0x9d3342,0x253b4a,0x30333f][i%4]),
  }));
  const traffic=parkedFleet(commuters,true);
  const batches=traffic.children as THREE.InstancedMesh[];
  for(const batch of batches) {
    batch.layers.enable(1);
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    batch.boundingSphere=new THREE.Sphere(new THREE.Vector3(-227,2,462),112);
  }
  group.add(traffic);
  const pose=new THREE.Matrix4();
  function update(dt: number) {
    commuters.forEach((car,i)=>{
      car.x=-330+THREE.MathUtils.euclideanModulo(car.x+330+dt*(i<9 ? 17 : -14),206);
      pose.makeRotationY(car.yaw).setPosition(car.x,1.72,car.z);
      for(const batch of batches) batch.setMatrixAt(i,pose);
    });
    for(const batch of batches) batch.instanceMatrix.needsUpdate=true;
  }
  update(0);
  return {group,update};
}
