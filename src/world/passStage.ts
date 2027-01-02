import * as THREE from 'three';
import { SegmentField } from './SegmentField';
import { useGround } from './height';
import { clamp, smoothstep } from '../util/math';
import type { CarPhysics, Wreck } from '../car/CarPhysics';

export const passWidth = (s:number) => 6.2 + 3.3 * (1 - smoothstep(42, 96, s));

/** The road climbs to here, runs level over the top and goes down the far side of the mountain. */
export const SUMMIT = { from: 1745, to: 2010 };
/**
 * Stretches where the rail on the valley side is gone, and how far past the edge line there is still something to drive on.
 * Four of them go round the outside of a hairpin. On the way up, the second and the fourth are open as you arrive, for whoever
 * brakes too late. On the way down, the sixth and the eighth are open as you leave, for whoever runs wide.
 */
const DANGER: [number,number][] = [[520,646],[1170,1302],[1476,1640],[2036,2196],[2358,2500],[2754,2902],[2992,3078],[3186,3372]];
export const LEDGE = 1.5;
/** Over so many metres the end of a rail bends away from the road, so nobody meets it head on. */
const FLARE = 10;

/** The start line lies a little up the road, so that the whole grid fits behind it. The finish is this far from the beginning. */
const START = 24, FINISH = 3800;

export function passStage() {
  const collision = new SegmentField();
  const points = [new THREE.Vector3()];
  const bends: {from:number;to:number;side:number;radius:number}[] = [];
  let yaw = 0, s = 0, pitch = 0;
  // Integrate circular arcs and grade together. Distances include the vertical component.
  function run(m:number, angle=0) {
    if (angle) bends.push({from:s,to:s+m,side:Math.sign(angle),radius:m/Math.abs(angle)});
    const n = Math.ceil(m/3), step = m/n;
    for(let i=0;i<n;i++){
      // Up one side of the mountain, down the other. Hairpins are easier than the straights between them.
      const up=.118*smoothstep(45,105,s)*(1-smoothstep(SUMMIT.from-25,SUMMIT.from+35,s));
      const down=.118*smoothstep(SUMMIT.to-10,SUMMIT.to+60,s)*(1-smoothstep(3610,3780,s));
      const grade=(down-up)*(Math.abs(angle)>2 ? .68 : 1);
      pitch += (grade-pitch)*.21;
      const a = yaw + angle/(2*n);
      points.push(points.at(-1)!.clone().addScaledVector(new THREE.Vector3(Math.sin(a),-pitch,Math.cos(a)).normalize(),step));
      yaw += angle/n;
      s += step;
    }
  }
  const hairpin=(radius:number,dir:number)=>run(Math.PI*radius,dir*Math.PI);
  const esses=(r:number,a:number)=>{
    run(r*a,a); run(2*r*a,-2*a); run(r*a,a);
  };
  run(290); hairpin(34,1);
  run(187); hairpin(31,-1);
  run(212); hairpin(37,1);
  run(224); hairpin(35,-1);
  run(85); esses(108,.58); run(87); hairpin(46,1);
  run(90); esses(80,.68); run(97); hairpin(32,-1);
  run(198); hairpin(42,1);
  run(195); hairpin(35,-1);
  run(108); esses(98,.61); run(58); hairpin(36,1);
  run(FINISH+200-s);
  const curve = new THREE.CatmullRomCurve3(points);
  curve.arcLengthDivisions=8000;
  const length = curve.getLength();
  const frames=Array.from({length:2026},(_,i)=>{
    const d=(i-25)*length/2000;
    const pos=d<0?new THREE.Vector3(0,0,d):curve.getPointAt(d/length);
    const tangent=curve.getTangentAt(clamp(d/length,0,1)).setY(0).normalize();
    const side = new THREE.Vector3(tangent.z,0,-tangent.x);
    const at=(offset:number,h=0)=>{const v=pos.clone().addScaledVector(side,offset);v.y+=h;return v;};
    return {pos,d,tangent,side,at,w:passWidth(d),
      // Which way the mountain falls: back towards the start on the way up, on towards the finish on the way down.
      valley:Math.sign(side.x)*(d<(SUMMIT.from+SUMMIT.to)/2?-1:1)};
  });
  const frameAt=(d:number)=>frames[clamp(Math.round(d*2000/length)+25,0,frames.length-1)];
  const drops=DANGER.map(([from,to])=>({from,to,side:frameAt((from+to)/2).valley}));
  /** Whether the outside of a bend is open for part of the way round. */
  const bare=(b:{from:number;to:number;side:number})=>drops.some(z=>z.side===-b.side&&z.from<b.to-5&&z.to>b.from+5);
  /** Metres from the middle of the road to the rail on side `k`. Nothing where there is none. */
  function rail(d:number,k:number):number|undefined {
    const w=passWidth(d);
    for(const z of drops){
      if(z.side!==k||d<z.from-FLARE||d>z.to+FLARE)continue;
      if(d>z.from&&d<z.to)return undefined;
      return w+(LEDGE+.5)*(1-Math.min(Math.abs(d-z.from),Math.abs(d-z.to))/FLARE)**1.5;
    }
    return w;
  }
  const cells = new Map<number,number[]>();
  for(let i=0;i<frames.length-1;i++){
    const a=frames[i],b=frames[i+1];
    for(const k of [-1,1]){
      const m=rail(a.d,k),n=rail(b.d,k);
      if(m===undefined||n===undefined)continue;
      const p=a.at(m*k),q=b.at(n*k);
      collision.addWall(p.x,p.z,q.x,q.z,a.pos.x,a.pos.z);
    }
    const cx=Math.floor(a.pos.x/24),cz=Math.floor(a.pos.z/24);
    for(let x=cx-1;x<=cx+1;x++) for(let z=cz-1;z<=cz+1;z++){
      const key=x*1024+z;
      if(!cells.has(key)) cells.set(key,[]);
      cells.get(key)!.push(i);
    }
  }
  for(const f of [frames[0],frames.at(-1)!]){
    const p=f.at(-f.w),q=f.at(f.w);
    collision.addWall(p.x,p.z,q.x,q.z,f.pos.x+f.tangent.x*(f.d<0?1:-1),f.pos.z+f.tangent.z*(f.d<0?1:-1));
  }
  const found={y:0,d:0,off:0,away:Infinity};
  /** The nearest place on the road: its height, its distance from the start and how far to the left of its middle this is. */
  function nearest(x:number,z:number){
    found.y=found.d=found.off=0;found.away=Infinity;
    const near=cells.get(Math.floor(x/24)*1024+Math.floor(z/24));
    if(!near)return found;
    let best=Infinity;
    for(const i of near){
      const p=frames[i].pos,q=frames[i+1].pos;
      const dx=q.x-p.x,dz=q.z-p.z;
      const t=clamp(((x-p.x)*dx+(z-p.z)*dz)/(dx*dx+dz*dz),0,1);
      const ds=(x-p.x-t*dx)**2+(z-p.z-t*dz)**2;
      if(ds<best){
        best=ds;found.y=p.y+t*(q.y-p.y);found.d=frames[i].d+t*(frames[i+1].d-frames[i].d);
        found.off=((x-p.x)*dz-(z-p.z)*dx)/Math.hypot(dx,dz);
      }
    }
    found.away=Math.sqrt(best);
    return found;
  }
  const height=(x:number,z:number)=>nearest(x,z).y;
  useGround(height);
  const openTo=(d:number,off:number)=>drops.some(z=>d>z.from-2&&d<z.to+2&&off*z.side>0);
  const stage={curve,length,finishDistance:FINISH-START,collision,bends,frames,frameAt,drops,bare,rail,spawn:{x:0,z:START,yaw:0},laps:1,
    // Without a rail to lean on everybody who knows the road leaves themselves a little more room.
    clearance:(d:number)=>passWidth(d)-(drops.some(z=>d>z.from-20&&d<z.to+12)?.75:0),
    ease:.9,gripAt:()=>.94,
    ground(car:CarPhysics){
      const x=1.5*Math.sin(car.yaw),z=1.5*Math.cos(car.yaw);
      car.slope=(height(car.x+x,car.z+z)-height(car.x-x,car.z-z))/3;
      car.deck=height(car.x,car.z);
      car.traction=.94;
    },
    /** Over the edge once its middle is. */
    fate(car:CarPhysics):Wreck|undefined{
      const {d,off,away}=nearest(car.x,car.z);
      return away<40&&openTo(d,off)&&Math.abs(off)>passWidth(d)+LEDGE-.45?'fall':undefined;
    },
    /** The mountainside below, once there is one. */
    land:undefined as ((x:number,z:number)=>number)|undefined,
    terrain(x:number,z:number):number{
      const {y,d,off,away}=nearest(x,z),edge=passWidth(d)+(openTo(d,off)?LEDGE:3);
      if(away<edge)return y;
      return stage.land?.(x,z)??y-Math.min(26,(away-edge)*2.2+1);
    }};
  return stage;
}
