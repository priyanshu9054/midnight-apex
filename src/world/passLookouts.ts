import * as T from 'three';
import type { passStage } from './passStage';
import type { Spectator } from './Crowd';
import { modelFleet, type ParkingSpot } from './parked';
import { seeded } from './cityTextures';
import { makeRadialGlow } from './roadkit';

type Pass = ReturnType<typeof passStage>;

/** Clear room behind the barrier, on the outside of the tight turns that have one. */
export function inLookout(circuit: Pass, d: number, side: number) {
  return (side > 0 && d >= 0 && d <= 32) || circuit.bends.some(b =>
    b.radius < 50 && b.side === -side && !circuit.bare(b) && Math.abs(d - (b.from + b.to) / 2) < 23);
}

export function buildLookouts(group:T.Group, circuit:Pass, people:Spectator[]) {
  const turns = circuit.bends.filter(b=>b.radius<50&&!circuit.bare(b)).map(b=>({
    center: (b.from+b.to)/2, side: -b.side, half: 15,
  }));
  const views = [{center:16,side:1,half:11}, ...turns];
  const rng=seeded(4732);
  const colors=[0x262b34,0xe6e8ea,0x2f5681,0x9b2317,0x757880,0x292735,0xcda043,0x252025,0x184a50];
  const spots:ParkingSpot[]=[], shadows:T.Matrix4[]=[], spill:T.Matrix4[]=[];
  const lamps:number[]=[],tones:number[]=[], shafts:T.Matrix4[]=[];
  const vertices:number[]=[],uv:number[]=[],triangles:number[]=[];
  const lines:T.Matrix4[]=[];
  const up=new T.Vector3(0,1,0);
  const frame=(d:number)=>circuit.frames[Math.round(d*2000/circuit.length)+25];
  const radial=makeRadialGlow();
  function post(p:T.Vector3,q:T.Vector3,w:number,h:number) {
    lines.push(new T.Matrix4().lookAt(p,q,up).scale(new T.Vector3(w,h,p.distanceTo(q)+.015)).setPosition(p.clone().lerp(q,.5)));
  }

  for(const [number,{center,side,half}] of views.entries()) {
    // Continue the shoulder's actual grade and retain its outer edge over the valley.
    const start=frame(center-half),end=frame(center+half);
    let last:T.Vector3|undefined;
    for(let i=circuit.frames.indexOf(start);i<=circuit.frames.indexOf(end);i++) {
      const f=circuit.frames[i], k=vertices.length/3;
      const outer=side*(f.w+10.2);
      for(const [x,y,u] of [[side*(f.w+2),.004,0],[outer,.004,2],[outer,-29,9]]) {
        vertices.push(...f.at(x,y).toArray());uv.push(u,f.d/4);
      }
      if(last) for(const n of [k,k+1]) triangles.push(n-3,n,n-2,n-2,n,n+1);
      const corner=f.at(outer,.28);
      if(last)post(last,corner,.34,.54);
      if(i%2===0)post(f.at(outer,.55),f.at(outer,1.16),.09,.1);
      if(last)post(last.clone().addScaledVector(up,.84),corner.clone().addScaledVector(up,.84),.07,.08);
      last=corner;
    }
    for(const f of [start,end]){
      post(f.at(side*(f.w+3),.14),f.at(side*(f.w+10),.14),.24,.28);
    }

    const count=half===11?5:6+Math.floor(rng()*3);
    for(let j=0;j<count;j++) {
      const f=frame(center+(j-(count-1)/2)*4);
      const x=side*(f.w+6.45), p=f.at(x,.024);
      const along=frame(f.d+2).at(x).sub(frame(f.d-2).at(x)).normalize();
      const normal=new T.Vector3().crossVectors(along,f.side).normalize();
      const reversed=(j+number)%4===3;
      const facing=f.side.clone().multiplyScalar(side*(reversed?1:-1)).applyAxisAngle(normal,(rng()-.65)*.55);
      const pose=new T.Matrix4().makeBasis(new T.Vector3().crossVectors(normal,facing),normal,facing).setPosition(p);
      const yaw=Math.atan2(facing.x,facing.z);
      const lit=spots.length%4===1;
      const tint=new T.Color(colors[(spots.length+Math.floor(rng()*3))%colors.length]);
      spots.push({x:p.x,z:p.z,yaw,tint,pose});
      shadows.push(pose.clone().scale(new T.Vector3(3.6,1,6.8)));
      if(lit) {
        const warm=rng()>.5;
        const color=warm?[3.4,2.6,1.5]:[1.85,2.8,3.6];
        for(const s of [-1,1]){
          const light=new T.Vector3(.61*s,.59,2.28).applyMatrix4(pose);
          shafts.push(pose.clone().multiply(new T.Matrix4().makeTranslation(.61*s,.59,2.28)));
          lamps.push(...light.toArray());tones.push(...color);
        }
        spill.push(pose.clone().multiply(new T.Matrix4().makeTranslation(0,.015,3.21)).scale(new T.Vector3(4.4,1,4.25)));
      }
    }

    // Friends gather in uneven groups, leaving gaps between the camera positions.
    for(let j=0;j<half*2-1;j++){
      if(j%6===4 || rng()<.22)continue;
      const d=center-half+1+j;
      const f=frame(d), x=side*(f.w+2.18+rng()*.66);
      const p=f.at(x);
      const offset=d-f.d;
      p.lerp(frame(f.d+Math.sign(offset)*2).at(x),Math.abs(offset)*.5);
      people.push({x:p.x,y:p.y+.007,z:p.z,yaw:Math.atan2(-side*f.side.x,-side*f.side.z)+rng()*.4-.2,mood:.63+rng()*.36});
    }
  }
  const map=new T.TextureLoader().load('textures/concrete.jpg');
  map.colorSpace=T.SRGBColorSpace;map.wrapS=map.wrapT=T.RepeatWrapping;
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(triangles);g.computeVertexNormals();
  group.add(new T.Mesh(g,new T.MeshStandardMaterial({map,color:0x756d60,roughness:.89,side:T.DoubleSide})));
  const curbs=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshStandardMaterial({color:0x878d91}),lines.length);
  lines.forEach((m,i)=>curbs.setMatrixAt(i,m));group.add(curbs);

  function blobs(mats:T.Matrix4[],light:boolean) {
    const mat=new T.MeshBasicMaterial({map:radial,transparent:true,depthWrite:false,side:T.DoubleSide,
      color:light?0xc2d6e7:0x000000,opacity:light ? .55 : .97,blending:light?T.AdditiveBlending:T.NormalBlending});
    const batch=new T.InstancedMesh(new T.PlaneGeometry().rotateX(-Math.PI/2),mat,mats.length);
    mats.forEach((m,i)=>batch.setMatrixAt(i,m));
    group.add(batch);
  }
  let fleet:Awaited<ReturnType<typeof modelFleet>>|undefined;
  return {
    async load() {
      fleet=await modelFleet(spots);
      fleet.group.children.forEach(o=>o.layers.enable(1));
      group.add(fleet.group);
      blobs(shadows,false);blobs(spill,true);
      // A soft shaft of scattered light, strongest just in front of the lens.
      const haze=new T.InstancedMesh(new T.PlaneGeometry(1,1),new T.ShaderMaterial({
        transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,
        vertexShader:`
          varying vec2 v;
          varying float face;
          varying vec3 tone;
          void main(){
            vec3 start=instanceMatrix[3].xyz;
            vec3 forward=instanceMatrix[2].xyz;
            vec3 view=normalize(cameraPosition-start);
            vec3 across=normalize(cross(view,forward)+vec3(.0001));
            face=smoothstep(-.4,.97,dot(view,forward));
            v=uv; tone=instanceColor;
            float t=uv.x;
            vec3 world=start+forward*(t*4.8)+across*(uv.y-.5)*(.31+t*1.65);
            world.y-=t*.22;
            gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
          }`,
        fragmentShader:`
          varying vec2 v;
          varying float face;
          varying vec3 tone;
          void main(){
            float power=pow(1.-v.x,2.4)*exp(-23.*(v.y-.5)*(v.y-.5));
            gl_FragColor=vec4(tone,power*(.028+.13*face));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`
      }),shafts.length);
      shafts.forEach((m,i)=>{ haze.setMatrixAt(i,m); haze.setColorAt(i,new T.Color().fromArray(tones,i*3)); });
      group.add(haze);
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(lamps,3));
      g.setAttribute('color',new T.Float32BufferAttribute(tones,3));
      const headlights=new T.Points(g,new T.PointsMaterial({vertexColors:true,map:radial,size:1.76,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
      headlights.layers.enable(1); group.add(headlights);
    },
    update(eye:T.Vector3) { fleet?.update(eye); },
  };
}
