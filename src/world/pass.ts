import * as T from 'three';
import { seeded } from './cityTextures';
import { passAir } from './passAir';
import { forest } from './passForest';
import { buildLookouts, inLookout } from './passLookouts';
import { wetAsphalt, passMirror } from './passWater';
import { LEDGE, SUMMIT, passStage } from './passStage';
import type { Spectator } from './Crowd';
import { makeRadialGlow } from './roadkit';

const V=T.Vector3;
function texture(w:number,h:number,paint:(c:CanvasRenderingContext2D)=>void){
  const canvas=document.createElement('canvas'); canvas.width=w; canvas.height=h;
  paint(canvas.getContext('2d')!);
  const tex=new T.CanvasTexture(canvas); tex.colorSpace=T.SRGBColorSpace;
  tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=8;return tex;
}

export function buildPass(scene:T.Scene, renderer:T.WebGLRenderer){
  const group=new T.Group(), people:Spectator[]=[],circuit=passStage(), rng=seeded(715), {frames}=circuit;
  const atmosphere=passAir(scene,group,frames);
  const lookouts=buildLookouts(group,circuit,people);
  const exclude=(i:number,k:number)=>inLookout(circuit,frames[i].d,k);
  const asphalt=texture(1024,2048,c=>{
    c.fillStyle='#34373a';c.fillRect(0,0,1024,2048);
    for(let j=0;j<450;j++){
      c.fillStyle=j%2?'#14182019':'#8992990c';c.fillRect(rng()*1024,rng()*2048,10+rng()*100,rng()*290);
    }
    for(const x of [55,504,517,966]){
      c.fillStyle=x>400&&x<600?'#dc982b':'#dbd8ce';c.fillRect(x,0,8,2048);
    }
    for(let j=0;j<40;j++){
      const x=90+rng()*705;
      for(const a of [x,x+115]){
        c.strokeStyle='#09121e19';c.lineWidth=rng()*18;c.beginPath();c.moveTo(a,0);c.bezierCurveTo(a+50,740,a-90,1300,a,2048);c.stroke();
      }
    }
    // Cracked sealant, stones and worn margins along the tyre paths.
    for(let i=0;i<170;i++){
      let x=rng()*1024,y=rng()*2048;
      const dx=rng()*16-8;
      c.beginPath();c.moveTo(x,y);
      for(let j=0;j<12;j++)c.lineTo(x+=dx+20*rng()-10,y+=10*rng());
      c.strokeStyle='#070a0f7c';c.lineWidth=.6+rng()*2.2;c.stroke();
    }
    for(let i=0;i<15000;i++){
      const x=rng()*1024;
      if(x<70||x>950||Math.abs(x-512)<17){
        c.fillStyle='#191a1db5';c.fillRect(x,rng()*2048,1+rng()*4,2+rng()*12);
      }
    }
    const pixels=c.getImageData(0,0,1024,2048);
    for(let i=0;i<pixels.data.length;i+=4){
      const g=(rng()-.5)*48;
      for(let j=0;j<3;j++)pixels.data[i+j]+=g;
    }
    c.putImageData(pixels,0,0);
  });
  function ribbon(left:(w:number,d:number)=>number,right:(w:number,d:number)=>number,lo:number,hi:number,material:T.Material){
    const xyz:number[]=[],uv:number[]=[],index:number[]=[];
    frames.forEach(({at,w,d},i)=>{
      xyz.push(...at(left(w,d),lo).toArray(),...at(right(w,d),hi).toArray());
      uv.push(0,d/24,1,d/24);
      const k=i*2;if(i)index.push(k-2,k,k-1,k-1,k,k+1);
    });
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(index);g.computeVertexNormals();
    group.add(new T.Mesh(g,material));return g;
  }
  const road=ribbon(w=>-w,w=>w,0,0,wetAsphalt(asphalt));
  const mirror=passMirror(group,road,frames);
  const rock=new T.TextureLoader().load('textures/concrete.jpg');rock.wrapS=rock.wrapT=T.RepeatWrapping;rock.colorSpace=T.SRGBColorSpace;
  const cement=new T.MeshStandardMaterial({color:0x888d94,map:rock,side:T.DoubleSide});
  const gone=(d:number,k:number)=>circuit.drops.find(z=>z.side===k&&d>z.from&&d<z.to);
  // Where the rail is missing, so is half of the shoulder it stood on, bitten off unevenly.
  const ledge=(w:number,d:number,k:number)=>k*(w+(gone(d,k)?LEDGE+.28*Math.sin(d*.71)*Math.sin(d*.23+1):3));
  for(const k of [-1,1]){
    ribbon(w=>k*w,(w,d)=>ledge(w,d,k),-.01,-.02,cement);
    ribbon((w,d)=>ledge(w,d,k),(w,d)=>ledge(w,d,k)+k*(gone(d,k)?1.1+.8*Math.sin(d*.37):0),-.02,-34,cement);
  }
  const boxes:T.Matrix4[]=[],colors:T.Color[]=[], lights:number[]=[],tones:number[]=[];
  function beam(a:T.Vector3,b:T.Vector3,w:number,h:number,color:number){
    const m=new T.Matrix4().lookAt(a,b,new V(0,1,0)).scale(new V(w,h,a.distanceTo(b)+.015));
    boxes.push(m.setPosition(a.clone().lerp(b,.5)));colors.push(new T.Color(color));
  }
  const steel=0x929ca8;
  const glow=makeRadialGlow();
  const pools=new T.InstancedMesh(new T.PlaneGeometry(2,5).rotateX(-Math.PI/2),new T.MeshBasicMaterial({map:glow,transparent:true,blending:T.AdditiveBlending,opacity:.37,depthWrite:false}),600);
  pools.count=0;group.add(pools);
  for(const k of [-1,1])frames.forEach(({at,w,d,tangent,side},i)=>{
    if(!i)return;
    const prev=frames[i-1],here=circuit.rail(d,k),before=circuit.rail(prev.d,k);
    if(here===undefined||before===undefined){
      if(here!==before){
        // The torn end of the rail hangs out over the drop.
        const end=here===undefined?prev:frames[i],x=(here??before)!,on=here===undefined?1:-1;
        for(const [h,bend,sag] of [[.48,.9,.5],[.71,1.3,.22]])beam(end.at(k*x,h),end.at(k*(x+bend),h-sag).addScaledVector(tangent,on*1.5),.12,.14,0x8a7468);
        beam(end.at(k*(x+.1),-.1),end.at(k*(x+.5),.8),.13,.15,0x768295);
      }
      // All that is left to go by: a painted edge, and studs that shine red in the headlights.
      beam(prev.at(k*(prev.w-.13),.012),at(k*(w-.13),.012),.24,.012,(i>>1)%2?0xd8301c:0xe9e6dc);
      if(i%3===0){
        const p=at(k*(w+.24),.07);
        beam(at(k*(w+.24)).addScaledVector(tangent,-.09),at(k*(w+.24)).addScaledVector(tangent,.09),.2,.07,0x6a2018);
        lights.push(...p.toArray());tones.push(4.6,.26,.10);
        const a=at(k*(w-.5),.045),b=prev.at(k*(prev.w-.5),.045);
        if(pools.count<600){pools.setMatrixAt(pools.count,new T.Matrix4().lookAt(a,b,new V(0,1,0)).setPosition(a));pools.setColorAt(pools.count++,new T.Color(3.2,.16,.05));}
      }
      return;
    }
    for(const h of [.48,.71])beam(prev.at(k*before,h),at(k*here,h),.12,.14,steel);
    if(i%2===0)beam(at(k*(here+.13),-.1),at(k*(here+.13),.83),.13,.15,0x768295);
    if(i%8===0&&here===w){
      const cap=at(k*w,.95);
      beam(cap,at(k*w,1.025),.124,.118,i%16===0?0xffb234:0x9ce4ff);
      const col=i%16===0?new T.Color(4,1.36,.16):new T.Color(.18,1.2,3.7);
      const p=at(k*(w-.06),1.01);
      beam(at(k*w,.75),p,.16,.18,0x4a4c53);
      lights.push(...p.toArray());tones.push(...col.toArray());
      const a=at(k*(w-.68),.045), b=prev.at(k*(prev.w-.68),.045);
      pools.setMatrixAt(pools.count,new T.Matrix4().lookAt(a,b,new V(0,1,0)).setPosition(a));
      pools.setColorAt(pools.count++,col);
    }
    const corner=circuit.bends.find(b=>b.side===-k && b.radius<50 && b.from-5<d && d<b.to);
    if(corner && i%4===0){
      for(const offset of [-.24,0,.24]){
        const v=at(k*(w-.078),.59).addScaledVector(tangent,offset);
        beam(v.clone().addScaledVector(tangent,-.08).setY(v.y-.18),v.clone().addScaledVector(tangent,.08).setY(v.y+.18),.028,.109,0xbf2918);
      }
    }
    if(corner&&i%5===0){
      const a=at(k*(w+.23),1.42);
      beam(at(k*(w+.23)),a,.08,.09,steel);
      const axis=tangent.clone().multiplyScalar(.68).addScaledVector(side,-k*.74);
      const across=new V(axis.z,0,-axis.x);
      beam(a.clone().addScaledVector(across,-.43),a.clone().addScaledVector(across,.43),.08,.82,0xfafaf4);
      const p=a.clone().addScaledVector(axis,-.068);
      for(const dy of [-.33,.33])beam(p.clone().addScaledVector(across,-k*.22),p.clone().addScaledVector(across,k*.22).add(new V(0,dy,0)),.14,.12,0xe62b18);
    }
    if((Math.abs(d)<21 && !(k>0 && d>=5)) || Math.abs(d-3800)<20 || (corner && !circuit.bare(corner) && !exclude(i,k) && i%3===0)){
      const p=at(k*(w+.8+rng()),-.01).addScaledVector(tangent,rng());
      people.push({x:p.x,y:p.y,z:p.z,yaw:Math.atan2(-side.x*k,-side.z*k),mood:.85});
    }
  });
  const marks=new T.BufferGeometry();marks.setAttribute('position',new T.Float32BufferAttribute(lights,3));marks.setAttribute('color',new T.Float32BufferAttribute(tones,3));
  const markers=new T.Points(marks,new T.PointsMaterial({size:1.23,vertexColors:true,map:glow,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
  markers.layers.enable(1);group.add(markers);
  const cores=new T.Points(marks,new T.PointsMaterial({size:.25,color:new T.Color(4,3.4,2.7),map:glow,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
  cores.layers.enable(1);group.add(cores);
  for(const d of [1.8,3800]){
    const f=frames[Math.round(d/2)+25];
    if(d<3)beam(f.at(-f.w,.009),f.at(f.w,.009),.48,.014,0xecead7);
    for(const k of [-1,1]){
      beam(f.at(k*(f.w+.44)),f.at(k*(f.w+.44),6.7),.13,.14,0x404958);
      beam(f.at(k*(f.w+.44),6.6),f.at(k*(f.w-1.8),6.6),.18,.12,steel);
      const lamp=new T.PointLight(0xcbeaff,95,30);lamp.position.copy(f.at(k*(f.w-1.8),6.35));group.add(lamp);
    }
  }
  // Sagging distribution lines follow the uphill shoulder. Their long spans
  // provide parallax above the trees without blocking the view into a bend.
  let previous:T.Vector3[]=[];
  for(let i=12;i<frames.length;i+=19){
    const {at,w}=frames[i], k=-1, x=k*(w+2.4);
    if(exclude(i,k))continue;
    beam(at(x),at(x,9.5),.21,.21,0x43352b);
    beam(at(x-1,9.1),at(x+1,9.1),.12,.1,0x453b35);
    for(let j=0;j<5;j++)beam(at(x,j*.18+.55),at(x,j*.18+.68),.23,.23,j%2?0x211f22:0xd29a30);
    const next=[-.78,0,.78].map(o=>at(x+o,9.32));
    next.forEach((point,j)=>{
      beam(at(x+(j-1)*.78,9.12),point,.09,.1,0x888f94);
      if(!previous.length)return;
      let a=previous[j];
      for(let n=1;n<=6;n++){
        const b=previous[j].clone().lerp(point,n/6);b.y-=Math.sin(Math.PI*n/6)*1.06;
        beam(a,b,.032,.032,0x131622);a=b;
      }
    });
    previous=next;
  }
  // Weathered turn numbers face drivers at the braking point.
  const turns=circuit.bends.filter(b=>b.radius<50);
  turns.forEach(({from,side},i)=>{
    const f=frames[Math.round((from-43)/2)+25],x=(f.w+.4)*-side;
    const map=texture(512,256,c=>{
      c.fillStyle='#0a4368';c.fillRect(0,0,512,256);
      c.strokeStyle='#f9ffff';c.lineWidth=7;c.strokeRect(10,10,492,236);
      c.fillStyle='#f6f9ff';c.textAlign='center';c.font='bold 68px sans-serif';
      c.fillText('急カーブ  0'+(i+1),256,103);c.font='bold 62px sans-serif';
      c.fillText(side>0?'◀  LEFT':'RIGHT  ▶',256,204);
    });
    const sign=new T.Mesh(new T.PlaneGeometry(2.15,1.075),new T.MeshBasicMaterial({map}));
    sign.position.copy(f.at(x,2.6));sign.lookAt(sign.position.clone().sub(f.tangent));group.add(sign);
    beam(f.at(x),f.at(x,2.48),.085,.085,steel);
  });
  // Before every stretch without a rail: a board nobody can miss, on the side where the drop is, and its little brother at the edge.
  for(const {from,to,side} of circuit.drops){
    const map=texture(512,512,c=>{
      c.fillStyle='#f4c21b';c.fillRect(0,0,512,512);
      c.strokeStyle='#111';c.lineWidth=14;c.strokeRect(14,14,484,484);
      // A car tipping off a broken edge, and stones going with it.
      c.save();c.translate(256,170);c.scale(side,1);
      c.fillStyle='#111';
      c.beginPath();c.moveTo(-226,10);c.lineTo(-20,10);c.lineTo(-44,46);c.lineTo(-16,80);c.lineTo(-52,118);c.lineTo(-34,150);c.lineTo(-226,150);c.fill();
      for(const [x,y,r] of [[22,128,13],[58,148,9],[4,92,8]]){c.beginPath();c.arc(x,y,r,0,7);c.fill();}
      c.translate(66,-44);c.rotate(.6);
      c.beginPath();c.roundRect(-112,-16,224,42,16);c.fill();
      c.beginPath();c.moveTo(-74,-12);c.lineTo(-46,-56);c.lineTo(36,-56);c.lineTo(74,-12);c.fill();
      c.fillStyle='#f4c21b';c.beginPath();c.moveTo(-52,-16);c.lineTo(-36,-44);c.lineTo(-8,-44);c.lineTo(-8,-16);c.moveTo(4,-16);c.lineTo(4,-44);c.lineTo(28,-44);c.lineTo(50,-16);c.fill();
      for(const x of [-62,64]){c.fillStyle='#f4c21b';c.beginPath();c.arc(x,28,31,0,7);c.fill();c.fillStyle='#111';c.beginPath();c.arc(x,28,24,0,7);c.fill();}
      c.restore();
      c.textAlign='center';c.fillStyle='#b3160c';c.font='900 78px sans-serif';c.fillText('危険',256,404);
      c.fillStyle='#111';c.font='900 52px sans-serif';c.fillText('NO RAIL '+Math.round((to-from)/10)*10+' m',256,470);
    });
    for(const [d,size,high] of [[from-62,1.9,2.9],[from-13,1.25,1.9]]){
      const f=circuit.frameAt(d),x=side*(f.w+.55);
      const sign=new T.Mesh(new T.PlaneGeometry(size,size),new T.MeshBasicMaterial({map,color:0xd9d9d9}));
      sign.position.copy(f.at(x,high));sign.lookAt(sign.position.clone().sub(f.tangent));group.add(sign);
      for(const o of [-.35,.35])beam(f.at(x+o*size,0).addScaledVector(f.tangent,.05),f.at(x+o*size,high+size*.4).addScaledVector(f.tangent,.05),.07,.07,steel);
      if(high>2)for(const o of [-.36,.36]){const p=f.at(x+o*size,high+size*.5+.14);lights.push(...p.toArray());tones.push(5,2.2,.2);}
    }
  }
  // The top of the mountain: a stone with the height on it under a shrine gate, inside the last bend of the climb.
  {
    const f=circuit.frameAt((SUMMIT.from+SUMMIT.to)/2-64),red=0x9c2415,k=-1;
    const post=(x:number,z:number)=>f.at(k*(f.w+3.9)+x).addScaledVector(f.tangent,z);
    for(const z of [-2.1,2.1]){const a=post(0,z);beam(a.clone().setY(a.y-.6),a.clone().setY(a.y+4.5),.34,.34,red);}
    const cap=(y:number,half:number,w:number,h:number,color:number)=>{const a=post(0,-half),b=post(0,half);beam(a.setY(a.y+y),b.setY(b.y+y),w,h,color);};
    cap(4.62,3.3,.42,.34,0x17171b);cap(4.3,3,.34,.3,red);cap(3.45,2.5,.2,.28,red);
    const map=texture(256,512,c=>{
      c.fillStyle='#5d6266';c.fillRect(0,0,256,512);
      for(let i=0;i<2600;i++){c.fillStyle=i%2?'#3a3f4359':'#9aa0a33d';c.fillRect(rng()*256,rng()*512,2+rng()*5,2+rng()*5);}
      c.fillStyle='#f2f1e8';c.textAlign='center';c.font='900 92px serif';
      ['霧','峠'].forEach((t,i)=>c.fillText(t,128,120+i*108));
      c.font='700 40px sans-serif';c.fillText('標高',128,330);c.font='900 54px sans-serif';c.fillText('1,182 m',128,398);c.font='700 30px sans-serif';c.fillText('KIRI PASS',128,458);
    });
    const p=post(0,0),stone=new T.Mesh(new T.BoxGeometry(1.15,2.3,.5),[0,0,0,0,1,1].map(n=>new T.MeshStandardMaterial(n?{map,emissiveMap:map,emissive:0x4a4f55}:{color:0x53585c})));
    stone.position.copy(p).setY(p.y+1.1);stone.lookAt(stone.position.clone().addScaledVector(f.side,-k).addScaledVector(f.tangent,-.5));group.add(stone);
  }
  // A single warm sodium lamp picks out each group of spectators.
  const banks=turns.filter(b=>!circuit.bare(b)).map(b=>{
    const f=frames[25+Math.round((b.from+b.to)/4)],k=-b.side;
    const foot=f.at(k*(f.w+3.45)), cap=f.at(k*(f.w+3.45),6.1), light=f.at(k*(f.w+.15),6);
    beam(foot,cap,.1,.11,0x414451);
    beam(cap,light,.085,.085,steel);
    beam(light.clone().addScaledVector(f.side,-.42),light.clone().addScaledVector(f.side,.42),.38,.16,0x38393b);
    return {light:light.add(new V(0,-.13,0)), ear:f.at(k*(f.w+2.1),1.58)};
  });
  const bulbs=new T.InstancedMesh(new T.BoxGeometry(.68,.11,.28),new T.MeshBasicMaterial({color:new T.Color(5,3.25,1.78)}),banks.length);
  banks.forEach(({light},i)=>{
    bulbs.setMatrixAt(i,new T.Matrix4().setPosition(light));
    const halo=new T.Sprite(new T.SpriteMaterial({map:glow,color:0xffc583,blending:T.AdditiveBlending,depthWrite:false,opacity:.48}));
    halo.position.copy(light);halo.scale.setScalar(4.5);group.add(halo);
  });
  group.add(bulbs);bulbs.layers.enable(1);
  const sodium=new T.PointLight(0xffc68b,0,24);
  group.add(sodium);
  const guard=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshStandardMaterial({metalness:.23,roughness:.51}),boxes.length);
  boxes.forEach((m,i)=>{guard.setMatrixAt(i,m);guard.setColorAt(i,colors[i]);});group.add(guard);
  guard.layers.enable(1);
  let updateTrees:((eye:T.Vector3)=>void)|undefined;
  const named=(name:string,d:number,off:number)=>{const p=circuit.frameAt(d).at(off);return {name,x:p.x,z:p.z};};
  return {group,circuit,people,
    chart:{places:[named('Start',20,24),named('Climb',800,26),named('Summit',(SUMMIT.from+SUMMIT.to)/2-40,-34),named('Descent',2860,26),named('Finish',3740,-30),
      ...circuit.drops.map(z=>({...named('No rail',(z.from+z.to)/2,z.side*19),risky:true}))]},
    sectorAt:(d:number)=>circuit.drops.some(z=>d>z.from&&d<z.to)?'Danger zone':d<SUMMIT.from-120?'The climb':d<SUMMIT.to?'Summit':d<3500?'The descent':'Valley road',
    setMirror:mirror.resize, crowdCenters:banks.map(b=>b.ear),
    async load(){
      const [update]=await Promise.all([
        forest(group,circuit,rng,exclude,renderer),
        lookouts.load().catch(error=>console.warn('[lookout cars]',error))
      ]);
      updateTrees=update;
    },
    update(dt:number,camera:T.Camera){
      const eye=camera.position;
      const closest=banks.reduce((a,b)=>a.light.distanceToSquared(eye)<b.light.distanceToSquared(eye)?a:b);
      sodium.position.copy(closest.light);
      sodium.intensity=135*(1-T.MathUtils.smoothstep(eye.distanceTo(closest.light),38,71));
      atmosphere(dt,eye);
      lookouts.update(camera.position);
      updateTrees?.(camera.position);
      mirror.update(camera.position);
    }
  };
}
