import * as T from 'three';
import { air } from './island/air';
import { seeded } from './cityTextures';
import type { passStage } from './passStage';

type Frames = ReturnType<typeof passStage>['frames'];

/** The far watershed is beyond the road mesh. Each ridge is a folded apron
 * with its own silhouette, moon-facing ribs and mist collecting in the gullies. */
export function passAir(scene:T.Scene, group:T.Group, frames:Frames) {
  const time = {value:0}, rng=seeded(70252);
  const horizon = new T.Group();
  group.add(horizon);
  const fog=scene.fog=new T.FogExp2(0x354e64,.0036);
  scene.background=new T.Color(0x243849);
  const moon=new T.DirectionalLight(0xb8dcff,1.28);
  moon.position.set(80,98,160);
  group.add(moon,new T.HemisphereLight(0xa8d1ee,0x87907e,1.04));
  const uniforms={noiseMap:air.uNoise,time};
  const noise=`
    uniform sampler2D noiseMap;
    uniform float time;
    float billow(vec2 p){
      vec3 a=texture2D(noiseMap,p).rgb;
      vec3 b=texture2D(noiseMap,2.43*p+a.gb*.042).rgb;
      return dot(a,vec3(.41,.15,.07))+dot(b,vec3(.20,.12,.05));
    }
  `;
  const sky=new T.Mesh(new T.SphereGeometry(3200,48,32),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms,
    vertexShader:'varying vec3 ray;void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec3 ray;
      ${noise}
      void main(){
        vec3 n=normalize(ray);
        vec3 light=normalize(vec3(.285,.255,1.));
        float moon=distance(n,light);
        float rise=max(n.y,0.);
        vec2 p=n.xz/(rise+.095)*.17+vec2(.0009*time,.32);
        float cloud=billow(p);
        float silver=billow(p+light.xz*.009);
        float cover=smoothstep(.37,.63,cloud)*smoothstep(.04,.18,rise);
        vec3 col=mix(vec3(.084,.156,.215),vec3(.003,.012,.037),smoothstep(.03,.53,rise));
        col+=vec3(.15,.30,.48)*exp(-moon*7.);
        vec3 vapor=vec3(.014,.033,.060)*(.54+silver)+vec3(.09,.175,.225)*max(0.,silver-cloud+.14);
        col=mix(col,vapor,cover*.89);
        float disc=(1.-smoothstep(.016,.017,moon))*(1.55+texture2D(noiseMap,n.xy*9.).r);
        col+=vec3(.78,.91,1.)*(disc+.48*exp(-moon*42.)+.067*exp(-moon*9.))*(1.-cover*.64);
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  sky.renderOrder=-10;sky.layers.enable(1);horizon.add(sky);
  const ridgeMaterial=new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,depthWrite:false,
    vertexShader:`varying vec3 v;varying vec3 normalAt;
      void main(){v=position; normalAt=normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`varying vec3 v;varying vec3 normalAt;
      ${noise}
      void main(){
        float radius=length(v.xz);
        float altitude=v.y/radius;
        float farBank=smoothstep(530.,1950.,radius);
        float sun=max(0.,dot(normalize(normalAt),normalize(vec3(.38,.64,.76))));
        float leaves=texture2D(noiseMap,(v.xz+v.y*.43)*.011).b;
        vec3 n=normalize(v);
        float drift=billow(n.xz*.78+vec2(time*.0012,n.y*2.8));
        float wisp=(1.-smoothstep(-.07,.105,altitude+.16*(drift-.5)))*smoothstep(.31,.66,drift);
        vec3 rock=vec3(.005,.016,.018)*(.53+leaves+.88*sun);
        vec3 col=mix(rock,vec3(.034,.077,.117),farBank*.9+.08);
        col+=vec3(.055,.104,.14)*wisp;
        col=mix(col,vec3(.031,.065,.094),1.-smoothstep(-.35,-.03,altitude));
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  for(let layer=0;layer<3;layer++){
    const radius=[1870,1160,715][layer], n=1024, rings=20;
    const pos:number[]=[],indices:number[]=[];
    for(let j=0;j<=rings;j++)for(let i=0;i<=n;i++){
      const a=i/n*Math.PI*2, slope=j/rings;
      const b=a+layer*3.25+.065*slope*Math.sin(a*6);
      let peak=.128-layer*.061;
      for(let k=0;k<7;k++)peak+=.046*Math.pow(.59,k)*Math.sin(b*[5,12,27,53,113,203,393][k]+k*4.4);
      const r=radius*(1-.31*slope+.035*Math.sin(11*b)+.018*Math.cos(29*b));
      pos.push(r*Math.sin(a),radius*(peak-.62*slope),r*Math.cos(a));
      const v=i+j*(n+1);
      if(i&&j)indices.push(v-n-2,v-1,v,v-n-2,v,v-n-1);
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setIndex(indices);g.computeVertexNormals();
    const mesh=new T.Mesh(g,ridgeMaterial);mesh.renderOrder=-9+layer;horizon.add(mesh);
  }

  // Face the eye horizontally so the banks have depth as the road folds back.
  // Fade before the camera enters a sheet and keep the centre line legible.
  const banks=new T.InstancedMesh(new T.PlaneGeometry(),new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,side:T.DoubleSide,
    vertexShader:`varying vec2 v;varying float opacity;varying float seed;
      void main(){
        vec3 center=instanceMatrix[3].xyz;
        vec3 toEye=cameraPosition-center;
        vec3 right=normalize(vec3(toEye.z,0.,-toEye.x)+vec3(.001,0.,0.));
        vec3 world=center+right*position.x*instanceMatrix[0].x;
        world.y+=position.y*instanceMatrix[1].y;
        float range=length(toEye);
        opacity=smoothstep(9.,44.,range)*(1.-smoothstep(160.,350.,range));
        seed=center.x*.013+center.z*.017;v=uv;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader:`varying vec2 v;varying float opacity;varying float seed;
      ${noise}
      void main(){
        float edge=1.-smoothstep(.04,.5,length(v-.5));
        vec2 p=v*vec2(.65,.23)+vec2(seed-time*.006,seed*.72);
        float f=smoothstep(.26,.72,billow(p));
        gl_FragColor=vec4(vec3(.128,.211,.28),edge*opacity*f*.69);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }),240);
  banks.count=0;
  for(let i=8;i<frames.length;i+=12){
    const f=frames[i], near=i%36===8;
    const p=f.at((rng()<.5?-1:1)*(near ? f.w+5+rng()*9 : 28+rng()*60),near ? 1+rng()*3 : rng()*19-14);
    banks.setMatrixAt(banks.count++,new T.Matrix4().makeScale(near?57:90+rng()*60,near?11:18+rng()*23,1).setPosition(p));
  }
  // Cold air gathers over the outside of a bend. A second, lower
  // bank curls across the rail without obscuring the lane at the apex.
  for(let i=40;i<frames.length-40;i+=73){
    const f=frames[i];
    for(const k of [-1,1]){
      const p=f.at(k*(f.w+6+rng()*7),1+rng()*3);
      banks.setMatrixAt(banks.count++,new T.Matrix4().makeScale(24+rng()*24,4+rng()*7,1).setPosition(p));
    }
  }
  banks.renderOrder=5;group.add(banks);
  return (dt:number,eye:T.Vector3)=>{
    time.value+=dt;
    horizon.position.copy(eye);
    // The banks hang low. Above the trees the next switchbacks remain visible.
    let closest=Infinity;
    for(let i=0;i<frames.length;i+=8)closest=Math.min(closest,eye.distanceToSquared(frames[i].pos));
    fog.density=.0036-.0017*T.MathUtils.smoothstep(closest,225,6400);
  };
}
