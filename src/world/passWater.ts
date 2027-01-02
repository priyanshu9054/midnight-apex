import * as T from 'three';
import { wetRoad, roadGrit } from './roadkit';
import type { passStage } from './passStage';

type Frames = ReturnType<typeof passStage>['frames'];

export function wetAsphalt(map:T.Texture) {
  const asphalt=new T.MeshStandardMaterial({
    map,roughness:.48,metalness:.04,bumpMap:roadGrit(),bumpScale:.014,envMapIntensity:.18
  });
  asphalt.onBeforeCompile=shader=>{
    shader.uniforms.grain={value:roadGrit()};
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D grain;')
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        vec2 p=vMapUv;
        float worn=texture2D(grain,p*vec2(.025,.055)).r*.65+texture2D(grain,p*vec2(.22,.14)).r*.35;
        float water=smoothstep(.36,.7,worn);
        float gravel=texture2D(grain,p*vec2(3.8,7.2)).r;
        roughnessFactor=mix(.59,.28,water);
        diffuseColor.rgb*=mix(.88,.43,water)*(.81+.38*gravel);
      `);
  };
  return asphalt;
}

/** A moving tangent plane keeps the reflection camera on the same grade as
 * the asphalt. Keep the full road ribbon fixed in world space in the shader. */
export function passMirror(group:T.Group, road:T.BufferGeometry, frames:Frames) {
  const mirror=wetRoad(road);
  mirror.frustumCulled=false;
  mirror.renderOrder=1;
  group.add(mirror);
  const shader=mirror.material as T.ShaderMaterial;
  const inverse=new T.Matrix4(),plane=new T.Vector4();
  shader.uniforms.roadInverse={value:inverse};
  shader.uniforms.surfacePlane={value:plane};
  shader.vertexShader=shader.vertexShader.replace('uniform mat4 textureMatrix;', 'uniform mat4 textureMatrix, roadInverse;')
    .replace('projected = textureMatrix * vec4(position, 1.);',`
      vec4 surface=vec4(position.x,position.z+.003,-position.y,1.);
      projected=textureMatrix*roadInverse*surface;`)
    .replace('vec4 at = modelMatrix * vec4(position, 1.);','vec4 at=surface;');
  shader.fragmentShader=shader.fragmentShader
    .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse; uniform vec4 surfacePlane;')
    .replace('float away = distance(cameraPosition, world);',`
      float offPlane=abs(dot(surfacePlane,vec4(world,1.)));
      float away=distance(cameraPosition,world);
      if(offPlane>1.6||away>90.||projected.w<=0.)discard;`)
    .replace('vec2(.030, .055)', 'vec2(.013, .037)')
    .replace('mix(.16, .022, pool)','mix(.088, .012, pool)')
    .replace('vec3(.030, .028, .036), 0.) * 1.55','vec3(.009), 0.) * .93')
    .replace('normalize(cameraPosition - world).y','dot(normalize(cameraPosition-world),surfacePlane.xyz)')
    .replace('vec4(reflection * strength, 1.)','vec4(reflection * strength * (1.-smoothstep(.22,1.6,offPlane)) * (1.-smoothstep(32.,90.,away)), 1.)');
  const normal=new T.Vector3(),direction=new T.Vector3(),forward=new T.Vector3(0,0,1);
  const next=new T.Vector3(),relative=new T.Vector3();
  function normalAt(i:number,out:T.Vector3){
    direction.subVectors(frames[Math.min(i+3,frames.length-1)].pos,frames[Math.max(i-3,0)].pos);
    return out.crossVectors(direction,frames[i].side).normalize();
  }
  return {
    resize(width:number){
      mirror.visible=width>0;
      if(width) mirror.getRenderTarget().setSize(width,Math.round(width*.5625));
    },
    update(eye:T.Vector3){
      if(!mirror.visible)return;
      let best=Infinity,at=0;
      for(let i=0;i<frames.length;i++){
        const d=frames[i].pos.distanceToSquared(eye);
        if(d<best){best=d;at=i;}
      }
      const f=frames[at];
      const neighbor=T.MathUtils.clamp(at+(relative.subVectors(eye,f.pos).dot(f.tangent)>0 ? 1 : -1),0,frames.length-1);
      const delta=direction.subVectors(frames[neighbor].pos,f.pos);
      const fraction=T.MathUtils.clamp(relative.dot(delta)/Math.max(.001,delta.lengthSq()),0,1);
      normalAt(at,normal).lerp(normalAt(neighbor,next),fraction).normalize();
      mirror.position.copy(f.pos).lerp(frames[neighbor].pos,fraction);
      mirror.quaternion.setFromUnitVectors(forward,normal);
      mirror.updateMatrix();
      inverse.copy(mirror.matrix).invert();
      plane.set(normal.x,normal.y,normal.z,-normal.dot(mirror.position));
    }
  };
}
