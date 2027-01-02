import * as T from 'three';
import { loadFlora, SUGI, LONE_SUGI, PINE, KONARA, SHRUB, type Flora } from './island/growth';
import { lattice } from './island/build';
import { LEDGE, type passStage } from './passStage';

type Tree = { p:T.Vector3; kind:number; angle:number; scale:number; tint:T.Color };
const kinds = [SUGI, LONE_SUGI, PINE, KONARA, SHRUB];
const {smoothstep, lerp} = T.MathUtils;

// Photograph each crown under the same blue skylight as the close trees. The
// same atlas also lets the road mirror draw the whole forest in one pass.
function canopy(group:T.Group,renderer:T.WebGLRenderer,flora:Flora,trees:Tree[]) {
  const size = 384;
  const target = new T.WebGLRenderTarget(size*kinds.length,size,{
    minFilter:T.LinearMipmapLinearFilter,generateMipmaps:true,
  });
  const before=renderer.getRenderTarget(),clear=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha();
  const tone=renderer.toneMapping, auto=renderer.autoClear;
  renderer.toneMapping=T.NoToneMapping;
  renderer.setRenderTarget(target);
  renderer.setClearColor(0,0);renderer.clear();
  renderer.autoClear=false;
  const scene=new T.Scene();
  const light=new T.DirectionalLight(0xc0dfff,1.8);
  light.position.set(80,65,140);
  scene.add(light,new T.HemisphereLight(0xafdbff,0x948b80,1.12));
  const near=kinds.map((kind,page)=>{
    const m=flora.models[kind];
    for(const level of [m.full,m.light]){
      const shade=level.leaves.attributes.shade;
      const tint=new Float32Array(shade.count*3);
      for(let i=0;i<shade.count;i++) tint.fill(.46+shade.getX(i)*.92,i*3,i*3+3);
      level.leaves.setAttribute('color',new T.BufferAttribute(tint,3));
    }
    const bark=new T.MeshLambertMaterial({map:flora.barks[m.bark].map,vertexColors:true});
    const leaf=new T.MeshLambertMaterial({
      side:T.DoubleSide,alphaTest:.29,vertexColors:true,map:flora.leaves[m.leaf],
      emissiveMap:flora.leaves[m.leaf],emissive:0x353947,
    });
    const model=new T.Group().add(new T.Mesh(m.full.wood,bark),new T.Mesh(m.full.leaves,leaf));
    const camera=new T.OrthographicCamera(-m.half,m.half,m.high,0,.1,70);
    camera.position.z=35;
    scene.add(model);
    target.viewport.set(page*size,0,size,size);
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    scene.remove(model);
    const wood=new T.InstancedMesh(m.light.wood,bark,400);
    const crown=new T.InstancedMesh(m.light.leaves,leaf,400);
    for(const mesh of [wood,crown]){
      mesh.count=0;mesh.frustumCulled=false;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      group.add(mesh);
    }
    return {wood,crown};
  });
  renderer.setRenderTarget(before);renderer.setClearColor(clear,alpha);
  renderer.autoClear=auto;renderer.toneMapping=tone;
  const eye=new T.Vector3(1e6,0,0);
  const reflecting={value:0};
  const mat=new T.MeshBasicMaterial({map:target.texture,alphaTest:.18,side:T.DoubleSide});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.viewer={value:eye};
    shader.uniforms.reflectedView=reflecting;
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float reflectedView; uniform vec3 viewer; attribute float page;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vMapUv.x=(page+clamp(uv.x,.003,.997))/${kinds.length}.;`)
      .replace('#include <project_vertex>', `
        vec3 foot=instanceMatrix[3].xyz;
        vec2 delta=cameraPosition.xz-foot.xz;
        vec2 axis=normalize(vec2(delta.y,-delta.x)+vec2(.00001));
        vec3 rise=vec3(0.,1.,0.);
        float rangeToCamera=length(delta);
        float useCard=step(47.,distance(foot,viewer));
        // The camera below the tarmac and the reflection probe use cards everywhere.
        useCard=max(useCard,reflectedView);
        vec3 top=foot+useCard*step(rangeToCamera,490.)*(vec3(axis.x,0.,axis.y)*position.x*instanceMatrix[0][0]+rise*position.y*instanceMatrix[1][1]);
        vec4 mvPosition=modelViewMatrix*vec4(top,1.);
        gl_Position=projectionMatrix*mvPosition;`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
      diffuseColor.rgb/=max(.32,diffuseColor.a);
      diffuseColor.a*=1.4;`);
  };
  const g=new T.PlaneGeometry(1,1).translate(0,.5,0);
  const pages=new Float32Array(trees.length);
  g.setAttribute('page',new T.InstancedBufferAttribute(pages,1));
  const deck=new T.InstancedMesh(g,mat,trees.length);
  deck.onBeforeRender=(_renderer,_scene,camera)=>{
    reflecting.value=camera.layers.isEnabled(0)?0:1;
  };
  const matrix=new T.Matrix4(),scale=new T.Vector3();
  trees.forEach((t,i)=>{
    const model=flora.models[t.kind];
    pages[i]=kinds.indexOf(t.kind);
    deck.setMatrixAt(i,matrix.makeScale(2*model.half*t.scale,model.high*t.scale,1).setPosition(t.p));
    deck.setColorAt(i,t.tint);
  });
  deck.frustumCulled=false;deck.layers.enable(1);group.add(deck);
  return (position:T.Vector3)=>{
    if(eye.distanceToSquared(position)<9)return;
    eye.copy(position);
    for(const pair of near)pair.wood.count=pair.crown.count=0;
    for(let i=0;i<trees.length;i++){
      const t=trees[i];
      if(t.p.distanceToSquared(eye)>=47*47)continue;
      const {wood,crown}=near[pages[i]],j=wood.count;
      if(j>=400)continue;
      matrix.makeRotationY(t.angle).scale(scale.setScalar(t.scale)).setPosition(t.p);
      wood.setMatrixAt(j,matrix);crown.setMatrixAt(j,matrix);crown.setColorAt(j,t.tint);
      wood.count++;crown.count++;
    }
    for(const {wood,crown} of near){
      wood.visible=crown.visible=!!wood.count;
      wood.instanceMatrix.needsUpdate=crown.instanceMatrix.needsUpdate=true;
      if(crown.instanceColor)crown.instanceColor.needsUpdate=true;
    }
  };
}

/** The lie of the mountain from west to east, without its gullies: up from the start, over the ridge and down to the finish. */
const RIDGE=[[-300,-160],[0,0],[68,42],[130,74],[203,107],[273,148],[318,192],[365,166],[429,122],[513,95],[585,56],[654,6],[900,-125]];
function ridge(x:number){
  const i=Math.min(RIDGE.length-2,Math.max(0,RIDGE.findIndex(([at])=>at>x)-1)),[a,p]=RIDGE[i],[b,q]=RIDGE[i+1];
  return p+(q-p)*(x-a)/(b-a);
}

export async function forest(group:T.Group,circuit:ReturnType<typeof passStage>,rng:()=>number,excluded:(i:number,side:number)=>boolean,renderer:T.WebGLRenderer){
  const {frames,drops}=circuit;
  const loader=new T.TextureLoader().setPath('textures/');
  const [flora,granite,relief]=await Promise.all([loadFlora(),loader.loadAsync('concrete.jpg'),loader.loadAsync('concrete-relief.jpg')]);
  granite.colorSpace=T.SRGBColorSpace;
  for(const tex of [granite,relief]){
    tex.wrapS=tex.wrapT=T.RepeatWrapping;
    tex.anisotropy=4;
  }
  const field=lattice(rng,256,256);
  const noise=(x:number,z:number,scale:number)=>field(x/(scale*256),z/(scale*256));
  const trees:Tree[]=[];
  const tree=(p:T.Vector3,kind:number,height:number)=>{
    const shade=.54+rng()*.42;
    trees.push({p,kind,angle:rng()*6.283,scale:height/flora.models[kind].high,
      tint:new T.Color(.67+rng()*.22,.72+rng()*.19,1.22+rng()*.34).multiplyScalar(shade)});
  };
  const width=1110,depth=990;
  const land=new T.PlaneGeometry(width,depth,width/3,depth/3).rotateX(-Math.PI/2).translate(330,0,241);
  const pos=land.attributes.position,colors=new Float32Array(pos.count*3);
  const samples=frames.filter((_,i)=>i%3===0);
  const lots=frames.map((_,i)=>[excluded(i,-1),excluded(i,1)]);
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),z=pos.getZ(i);
    let nearest=0,dist=Infinity;
    for(let j=0;j<samples.length;j++){
      const p=samples[j].pos,d=(x-p.x)**2+(z-p.z)**2;
      if(d<dist){dist=d;nearest=j;}
    }
    dist=Math.sqrt(dist);
    const f=samples[nearest],sx=x-f.pos.x,sz=z-f.pos.z;
    const side=sx*f.side.x+sz*f.side.z>0?1:0;
    const clear=lots[nearest*3][side];
    const rise=ridge(x)-14-(Math.max(0,z-575)+Math.max(0,20-z))*.55;
    const outcrop=18*noise(x,z,18)+6*noise(x,z,6)+2*noise(x,z,2);
    // The peak itself stands south of the road, with the moon on its face, and a crag inside the bend at the top.
    const peak=190*Math.exp(-(((x-312)/95)**2+((z+78)/88)**2))+46*Math.exp(-(((x-319)/20)**2+((z-462)/26)**2));
    const base=rise+outcrop+(53*(noise(x,z,57)-.53)+75*(noise(x,z,134)-.48))*(1-.35*Math.min(1,peak/90))+peak*(.82+.36*noise(x,z,26));
    const t=smoothstep(dist,clear?26:f.w+6,clear?41:34);
    // Where the rail is gone the mountain is too: a face of bare rock, straight down from the edge.
    const open=drops.reduce((n,d)=>d.side===(side?1:-1)?Math.max(n,smoothstep(f.d,d.from-16,d.from-2)*(1-smoothstep(f.d,d.to+2,d.to+16))):n,0);
    const sheer=open*(3+23*smoothstep(dist,f.w+LEDGE,f.w+11)+3*noise(x,z,5));
    const y=lerp(f.pos.y-1.25-.22*rng()-sheer,open?Math.min(base,f.pos.y-(20+.25*dist)*open):base,open?smoothstep(dist,24,52):t);
    pos.setY(i,y);
    const shade=.4+noise(x,z,11)*.44+rng()*.27;
    // Nothing grows on the faces or near the peak.
    const bare=Math.max(open*(1-smoothstep(dist,34,62)),smoothstep(peak,70,135));
    colors.set([lerp(.131,.30,bare)*shade,lerp(.17,.31,bare)*shade,lerp(.134,.335,bare)*shade],i*3);
    if(rng()<bare*1.15)continue;
    land.attributes.uv.setXY(i,x*.14+y*.051,z*.14+y*.095);
    if(dist<(clear?27:f.w+4.7)) continue;
    // Thin the downhill edge of the canopy in windows along each switchback.
    const below=(side?1:-1)===f.valley;
    const view=below && dist<30 && Math.cos(f.d*.022)>.04;
    const window=x>0 && x<42 && z>0 && z<120 && Math.abs(x-.25*z)<10;
    const dense=noise(x,z,24);
    if(rng()>(dist>70?.24:.44)+dense*.32)continue;
    const p=new T.Vector3(x,y-.72-t*.58,z);
    const dice=rng();
    const kind=dice<.38?SUGI:dice<.65?LONE_SUGI:dice<.84?PINE:KONARA;
    const h=(kind===PINE||kind===KONARA?7:10)+rng()*8+dense*6;
    if(view||window){
      if(dense>.57 && !window) tree(p,kind,h*.5);
      else if(rng()<.44)tree(p,SHRUB,1.6+rng()*1.9);
    } else tree(p,kind,h);
  }
  land.setAttribute('color',new T.BufferAttribute(colors,3));
  land.computeVertexNormals();
  // What a car that goes over the edge lands on: the same triangles, looked up by where they lie.
  const wide=width/3+1,x0=330-width/2,z0=241-depth/2;
  circuit.land=(x,z)=>{
    const u=T.MathUtils.clamp((x-x0)/3,0,width/3-.001),v=T.MathUtils.clamp((z-z0)/3,0,depth/3-.001),i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,h=(m:number,n:number)=>pos.getY((j+n)*wide+i+m);
    return a+b<1?h(0,0)+(h(1,0)-h(0,0))*a+(h(0,1)-h(0,0))*b:h(1,1)+(h(0,1)-h(1,1))*(1-a)+(h(1,0)-h(1,1))*(1-b);
  };
  const slope=new T.Mesh(land,new T.MeshStandardMaterial({map:granite,vertexColors:true,bumpMap:relief,bumpScale:.09,roughness:.91}));
  slope.layers.enable(1);group.add(slope);
  // Fissured, angled granite slabs. Displacement follows contours across
  // UV seams, and bakes darker stone at cracks and moss on upper ledges.
  const material=new T.MeshStandardMaterial({map:granite,vertexColors:true,roughness:.84,bumpMap:relief,bumpScale:.17});
  const rockTypes=Array.from({length:4},(_,kind)=>{
    const g=new T.SphereGeometry(1,12,8);
    const p=g.attributes.position,shade=new Float32Array(p.count*3);
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      const grain=noise(41*kind+x+.52*y,z+.1*y,.36);
      const seam=Math.pow(Math.abs(Math.cos((y+.16*z+.09*x)*12+kind)),10);
      const r=.86+.24*grain-.08*seam;
      const cut=(u:number)=>Math.sign(u)*Math.abs(u)**.62;
      p.setXYZ(i,cut(x)*r,cut(y)*r,cut(z)*r);
      const moss=smoothstep(y+.3*grain,.56,1);
      const tone=(.5+.58*grain)*(1-.35*seam);
      shade.set([tone*.64,tone*(.66+.23*moss),tone*(.67-.21*moss)],3*i);
      g.attributes.uv.setXY(i,(x+.76*z)*1.2,y*1.87+.26*x);
    }
    g.setAttribute('color',new T.BufferAttribute(shade,3));
    g.computeVertexNormals();
    const mesh=new T.InstancedMesh(g,material,850);
    mesh.count=0;
    group.add(mesh);mesh.layers.enable(1);
    return mesh;
  });
  const matrix=new T.Matrix4();
  for(let i=0;i<frames.length;i+=2){
    const f=frames[i];
    for(const side of [-1,1]){
      if(lots[i][side>0?1:0])continue;
      const open=drops.some(d=>d.side===side&&f.d>d.from-6&&f.d<d.to+6);
      if(open)continue;
      const up=side!==f.valley&&Math.abs(f.side.x)>.38;
      const cut=up&&Math.sin(f.d*.039+side)+.6*Math.sin(f.d*.089)>-.39;
      const height=cut?5+13*noise(f.pos.x,f.pos.z,19):.65+rng()*2.4;
      if(cut||rng()<.38){
        const mesh=rockTypes[Math.floor(rng()*4)];
        const yaw=Math.atan2(f.tangent.x,f.tangent.z);
        matrix.makeRotationFromEuler(new T.Euler(.12*rng()-.06,yaw+.28*rng()-.14,-side*(.07+.12*rng()),'YXZ'))
          .scale(new T.Vector3(cut?2.3+rng()*1.8:1.3,height,2.3+rng()*2.8))
          .setPosition(f.at(side*(f.w+(cut?6.3:4.6)+rng()),-1.8));
        mesh.setMatrixAt(mesh.count,matrix);
        mesh.setColorAt(mesh.count++,new T.Color().setScalar(.43+rng()*.46));
      }
      if(rng()<.56)tree(f.at((f.w+3.35+rng()*1.6)*side,-1.76),SHRUB,1.7+1.65*rng());
    }
  }
  return canopy(group,renderer,flora,trees);
}
