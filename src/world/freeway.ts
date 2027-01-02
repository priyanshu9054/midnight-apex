import * as THREE from 'three';
import { CROSS_TOWN_Z, streetHeight } from './height';
import { seeded } from './cityTextures';
import { parkedFleet } from './parked';
import { makeRadialGlow, mergeAll } from './roadkit';
import { weathered } from './surfaces';

/** Local X runs along the arterial. The same profile carries its pavement and both streams of traffic. */
export function freeway(urban: boolean) {
  const group = new THREE.Group(), rng = seeded(883);
  group.name = 'cross_town';
  const low = urban ? -60 : -92, high = urban ? 200 : 92;
  const grade = (x: number) => urban ? 8 - 7.92 * THREE.MathUtils.smoothstep(x, 20, 105) : 9;
  const solid: THREE.BufferGeometry[] = [], bulbs: THREE.BufferGeometry[] = [], pools: THREE.BufferGeometry[] = [];
  const halos: THREE.BufferGeometry[] = [];
  function tint(g: THREE.BufferGeometry, color: number, gain: number, batch: THREE.BufferGeometry[]) {
    const rgb = new THREE.Color(color).multiplyScalar(gain), colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
    batch.push(g.setAttribute('color', new THREE.BufferAttribute(colors, 3)));
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, glow = 0, tilt = 0) {
    tint(new THREE.BoxGeometry(w,h,d).rotateZ(tilt).translate(x,y,z), color, glow || 1, glow ? bulbs : solid);
  }
  function wash(x: number, z: number, w: number, d: number, color: number) {
    tint(new THREE.PlaneGeometry(w,d).rotateX(-Math.PI/2).translate(x,.044,z),color,.34,pools);
  }
  const cement = 0x847a79, steel = 0x302c33, warm = 0xffb065, neon = 0xff22bc;
  const ceiling = grade(0) - 1.24;
  for (let a = low; a < high; a += 4) {
    const x = a+2, y = (grade(a)+grade(a+4))/2, angle = Math.atan2(grade(a+4)-grade(a),4);
    const span = 4 / Math.cos(angle) + .018;
    box(x,y-.62,0,span,1.24,18,cement,0,angle);
    box(x,y+.01,0,span,.045,17,0x292734,0,angle);
    for (const s of [-1,1]) {
      box(x,y+.1,s*8.73,span,.26,.44,cement,0,angle);
      for(const h of [.38,.74]) box(x,y+h,s*8.73,span,.065,.1,steel,0,angle);
      box(x,y+.6,s*8.73,.08,.76,.08,steel);
      box(x,y+.041,s*.15,span,.01,.09,0xcc9432,0,angle);
      box(x,y+.042,s*4.2,1.8,.012,.11,0xffe9cc,0,angle);
      if (y>2) for(const z of [1.5,5,8]) box(x,y-1.52,s*z,span,.58,.5,steel,0,angle);
    }
  }
  for(const x of (urban ? [-50,-29,-12,12,29,45,61,77] : [-78,-52,-28,-13,13,28,52,78])) {
    const y = grade(x);
    box(x,y-1.98,0,2.2,.7,17,cement);
    for (const s of [-1,1]) {
      box(x,(y-2)/2,s*5.7,1.4,y-2,2,cement);
      if (Math.abs(x) < 16) {
        box(x-Math.sign(x)*.74,3.1,s*5.7,.095,5,.14,neon,5);
        box(x-Math.sign(x)*.89,5.1,s*5.7,.5,1,2.1,cement,0,-Math.sign(x)*.64);
      }
    }
  }
  for (const s of [-1,1]) {
    // Long service runs and their mounting straps break up the underside of the deck.
    for (const x of [7.25, 7.61, 8.13]) {
      const pipe = new THREE.CylinderGeometry(.135,.135,18.15,10).rotateX(Math.PI/2);
      tint(pipe.translate(s*x,ceiling-.45,0), x===7.61 ? 0x9b482a : 0x796b5b, 1, solid);
    }
    for (const z of [-8.5,-4.5,0,4.5,8.5]) {
      box(s*7.7,ceiling-.62,z,1.54,.09,.11,steel);
      for (const x of [7,8.4]) box(s*x,ceiling-.3,z,.07,.6,.11,steel);
    }
    for (const z of [-7.7,-3,3,7.7]) {
      box(s*5.6,grade(0)-1.88,z,2.45,.14,.48,steel);
      box(s*5.6,grade(0)-1.97,z,1.98,.055,.27,warm,5);
      tint(new THREE.PlaneGeometry(5.5,2.35).translate(s*5.6,ceiling-.76,z-.17),warm,.44,halos);
      wash(s*5.6,z,9,8,warm);
    }
    for(let x=low+12; x<high; x+=32) {
      if (urban && x>90 && x<147) continue;
      const y = grade(x);
      box(x,y+2.7,s*8.3,.09,5.4,.09,steel);
      box(x,y+5.35,s*7.6,.12,.1,1.5,steel);
      box(x,y+5.27,s*7.1,.28,.09,1,0xffbf79,4);
    }
  }

  function panel(map: THREE.Texture,x: number,y: number,z: number,w: number,h: number,yaw: number) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w,h), new THREE.MeshStandardMaterial({
      map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: .38, roughness: .84,
    }));
    mesh.position.set(x,y,z); mesh.rotation.y=yaw; group.add(mesh);
  }
  const boards = urban ? ['Downtown LA','110    SOUTH','6th St'] : ['Docks','Harbor  8','Freight'];
  boards.forEach((name,i) => {
    const x=(1-i)*5.2, y=grade(0)-.83;
    box(x,y,-9.08,4.96,1.94,.2,steel);
    panel(sign(name,i===1 && urban),x,y,-9.2,4.86,1.86,Math.PI);
    box(x,y+1,-9.32,2.35,.06,.09,0xffe5bb,2);
  });

  if (urban) {
    // Open pits below the flanking ramps. The wall faces the incoming cars across the lane.
    for (const s of [-1,1]) {
      box(s*20,3.6,-13,1.2,7.2,78,cement);
      box(s*15.6,6.6,-26,10.6,2.8,36,cement);
      box(s*15.6,5.22,8,10.6,1.12,32,cement);
      box(s*10.55,8.44,-26,.15,.12,36,steel);
      for(let z=-43;z<-8;z+=3) box(s*10.55,8.17,z,.095,.6,.095,steel);
      panel(mural(s>0),s*10.27,6.6,-22.5,24,2.68,-s*Math.PI/2);
      for(const z of [-43,-33,-23,-13,12,22]){
        box(s*11.7,2.62,z,1.36,5.24,1.56,cement);
        box(s*10.95,2.62,z,.12,4.92,.16,neon,5);
        tint(new THREE.PlaneGeometry(2.4,7.2).translate(s*10.85,2.62,z-.1),neon,.14,halos);
        box(s*11.7,4.83,z,2.9,.57,1.8,cement);
        box(s*11.7,.44,z,1.72,.88,1.9,steel);
        for (const y of [.27,.59]) box(s*11.7,y,z,1.74,.13,1.92,0xff9b33,.45);
        box(s*14.7,4.57,z+1.2,3.3,.09,.24,0xffc28c,4);
        if (z < -9) box(s*10.14,7.84,z+2, .15,.08,2.6,0xffebdf,4);
        wash(s*8,z,7,10,neon);
      }
      // Fold-out tents, work lights and tool chests between the pillars.
      for(const z of [-38,-18,17]) {
        const x=s*14.7, cloth = z===-18 ? 0x351934 : 0x141829;
        for (const k of [-1,1]) {
          box(x+k*1.4,3.48,z,3,.12,6,cloth,0,-k*.33);
          for(const e of [-1,1]) box(x+k*2.67,1.64,z+e*2.8,.058,3.2,.058,0xbababd);
        }
        box(x,2.95,z,5.8,.37,6,cloth);
        box(x-s*2.5,2.77,z,.075,.07,4.6,0xff9a58,4);
        box(x-s*2, .54,z, .68,1.04,1.65,0xb21d29);
        for(let k=0;k<5;k++) box(x-s*2.35,.28+k*.16,z,.04,.028,1.54,0xaca2a1);
      }
    }
  }
  const stone = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.82});
  stone.onBeforeCompile = shader => {
    weathered(shader);
    // Baked falloff in deck coordinates. Preserve the grime and panel joints,
    // including in the reflected view, without shadow maps for each fixture.
    shader.vertexShader = 'varying vec3 vDeck;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvDeck = position;');
    shader.fragmentShader = 'varying vec3 vDeck;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 deck = vec3(abs(vDeck.x), vDeck.y, abs(vDeck.z));
        float gap = min(abs(deck.z - 7.7), abs(deck.z - 3.));
        vec3 distLamp = vec3(max(abs(deck.x - 5.6) - .9, 0.), deck.y - ${(ceiling-.73).toFixed(2)}, gap);
        float throwLight = 2.7 / (.48 + dot(distLamp, distLamp));
        float stripZ = min(abs(deck.z - 5.7), abs(mod(vDeck.z + 48.,10.) - 5.));
        float edge = abs(deck.x - 11.) + .7 * max(deck.y - 4.8, 0.);
        float pink = 1.45 / (.52 + edge*edge + stripZ*stripZ) * (1. - smoothstep(5., 7., deck.y));
        totalEmissiveRadiance += diffuseColor.rgb * (vec3(1.,.48,.19) * throwLight + vec3(1.,.018,.44) * pink);
      `);
  };
  stone.customProgramCacheKey = () => 'freeway-' + ceiling;
  const deck = new THREE.Mesh(mergeAll(solid)!,stone);
  deck.castShadow = deck.receiveShadow = true;
  group.add(deck,new THREE.Mesh(mergeAll(bulbs)!,new THREE.MeshBasicMaterial({vertexColors:true})));
  group.traverse(o=>o.layers.enable(1));
  const spill = new THREE.MeshBasicMaterial({vertexColors:true,map:makeRadialGlow(),transparent:true,blending:THREE.AdditiveBlending,depthWrite:false});
  group.add(new THREE.Mesh(mergeAll(pools)!,spill),new THREE.Mesh(mergeAll(halos)!,spill));

  // Each lane wraps behind the buildings. Cars in a lane share speed so they never overlap.
  const lanes = [-6,-2,2,6], n = urban ? 10 : 7, span = high-low;
  const crossCount = n*4;
  const cars = Array.from({length:n*4},(_,i) => ({
    x: low+(i%n+rng()*.53)*span/n, z: lanes[Math.floor(i/n)], yaw: 0,
    tint: new THREE.Color([0xc7ccd2,0x973128,0x1a2c43,0x777378,0xe8aa38][i%5]),
  }));
  // The outside carriageway follows the racing deck through the tunnel windows.
  // The traffic wraps out of view inside its two covered approaches.
  if (urban) for(let i=0;i<16;i++) {
    cars.push({x:i<8?136.5:140.4,z:-216+(i%8+rng()*.58)*27,yaw:0,tint:cars[i].tint});
  }
  const fleet=parkedFleet(cars,true);
  for(const s of [-1,1]){
    const pairs = [-.58,.58].map(x=>new THREE.BoxGeometry(.45,.14,.06).translate(x,.74,s*2.24));
    const lamp = new THREE.InstancedMesh(mergeAll(pairs)!,
      new THREE.MeshBasicMaterial({color:s>0?new THREE.Color(6,5.5,4.3):new THREE.Color(4,.018,.006)}),cars.length);
    lamp.layers.enable(1); fleet.add(lamp);
  }
  // Raised roofs and marker lights make the delivery vans visible above the parapet.
  const vans = new THREE.InstancedMesh(new THREE.BoxGeometry(2.04,1.75,3.26).translate(0,1.85,-.67),
    new THREE.MeshStandardMaterial({map:artwork(512,256,c=>{
      c.fillStyle='#c2bfb7'; c.fillRect(0,0,512,256);
      c.fillStyle='#224568'; c.fillRect(0,152,512,85);
      c.fillStyle='#d94321'; c.fillRect(0,138,512,10);
      c.font='italic 900 81px sans-serif'; c.fillStyle='#163658'; c.fillText('PACIFIC',45,113,397);
      c.font='bold 38px sans-serif';c.fillStyle='#eee8d4';c.fillText('NIGHT FREIGHT',93,209,350);
    }),roughness:.53,emissive:0x17131a}),Math.ceil(cars.length/5));
  const markers = new THREE.InstancedMesh(mergeAll([-1,1].flatMap(s=>[-2.25,.91].map(z=>
    new THREE.BoxGeometry(.07,.1,.18).translate(s*1.02,2.57,z))))!,new THREE.MeshBasicMaterial({color:new THREE.Color(4,1.1,.18)}),vans.count);
  markers.layers.enable(1);
  group.add(vans,markers);
  const meshes = fleet.children as THREE.InstancedMesh[];
  for(const mesh of [...meshes,vans,markers]) { mesh.frustumCulled=false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); }
  group.add(fleet);
  const pose = new THREE.Matrix4(), yaw = new THREE.Matrix4();
  function update(dt: number) {
    cars.forEach((car,index)=>{
      if(index<crossCount) {
        const dir=Math.sign(car.z);
        car.x=low+THREE.MathUtils.euclideanModulo(car.x-low+dt*dir*(Math.abs(car.z)>4?15:21),span);
        const tilt=Math.atan2(grade(car.x+1)-grade(car.x-1),2);
        pose.makeRotationZ(tilt).multiply(yaw.makeRotationY(dir*Math.PI/2)).setPosition(car.x,grade(car.x)+.04,car.z);
      } else {
        car.z=-216+THREE.MathUtils.euclideanModulo(car.z+216+dt*(car.x<138?23:16),216);
        const pitch=Math.atan2(streetHeight(122,car.z-1)-streetHeight(122,car.z+1),2);
        pose.makeRotationX(pitch).setPosition(car.x,streetHeight(122,car.z)+.04,car.z-CROSS_TOWN_Z);
      }
      if(index%5===0){
        vans.setMatrixAt(index/5,pose);
        markers.setMatrixAt(index/5,pose);
      }
      for(const mesh of meshes) mesh.setMatrixAt(index,pose);
    });
    for(const mesh of meshes) mesh.instanceMatrix.needsUpdate=true;
    vans.instanceMatrix.needsUpdate = markers.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return {group,update};
}

function artwork(w: number,h: number,draw: (ctx: CanvasRenderingContext2D)=>void) {
  const a=document.createElement('canvas');a.width=w;a.height=h;
  draw(a.getContext('2d')!);
  const map=new THREE.CanvasTexture(a);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;
  return map;
}

function sign(text:string,shield:boolean) {
  return artwork(768,294,c=>{
    c.fillStyle='#104439'; c.fillRect(0,0,768,294);
    c.strokeStyle=c.fillStyle='#efe7cf'; c.lineWidth=7; c.beginPath();c.roundRect(9,9,750,276,19);c.stroke();
    c.textAlign='center'; c.font='bold 93px sans-serif';
    if(shield){
      c.fillStyle='#152955'; c.beginPath(); c.roundRect(76,56,214,180,[18,18,90,90]);c.fill();c.stroke();
      c.fillStyle='#a13327'; c.fillRect(82,62,202,39);
      c.fillStyle='#fff5e6'; c.fillText('110',183,186); c.fillText('SOUTH',506,175);
    }else{
      c.fillText(text,384,135,660);c.fillText('⬇',384,244);
    }
  });
}

function mural(west:boolean) {
  return artwork(2048,256,c=>{
    const r=seeded(583);
    c.fillStyle='#9b8986'; c.fillRect(0,0,2048,256);
    c.fillStyle='#19171a';c.font='italic 1000 176px Impact, sans-serif';c.textAlign='center';
    c.fillText(west?'LOS ANGELES':'BAYSIDE',948,158,1600);
    c.transform(1,-.025,-.27,1,81,31);c.fillStyle='#8b1320';
    c.font='italic 1000 106px Impact, sans-serif';c.fillText(west?'UNDERGROUND RACING':'NIGHT RUN',1110,231,1550);
    for(let i=0;i<29000;i++){
      c.fillStyle=i%3?'#20120d26':'#e4cbac55';c.fillRect(r()*2200,r()*300-20,1+r()*6,1+r()**6*26);
    }
  });
}
