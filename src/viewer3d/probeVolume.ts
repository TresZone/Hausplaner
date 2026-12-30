import { Color, type Vector4 } from 'three';
import { atticOf, ceilingAt } from '../model/attic';
import type { Floor } from '../model/types';
import { localToPlan } from '../catalog/placement';
import { objectItem } from '../catalog/objectItem';
import { partFinish } from '../catalog/parts';
import { findSurfaceMaterial, DEFAULT_MATERIALS } from '../catalog/materials';

export interface RadiantSource {
  x: number;
  y: number;
  flux: number;
  altitude: number;
  lamp?: { axis: number; outer: number; inner: number };
}

const cache = new WeakMap<Floor, Map<number, Uint8Array[]>>();
const sat = (x:number) => Math.min(1,Math.max(0,x));
const byte = (x:number) => Math.round(sat(x)*255);
const tone = new Color();
function albedo(color:string){
  tone.set(color);
  return .11+.66*(.3*tone.r+.6*tone.g+.1*tone.b);
}

// Trace a sparse grid of diffuse probes once at build time. The slice count
// sets the vertical spacing for visibility and both bounces. Room data is
// in cm, light distances are in metres.
export function bakeVolume(floor:Floor,area:Vector4,n:number,layers:number,height:number,rooms:Int32Array,sources:RadiantSource[][]){
  const cached=cache.get(floor)?.get(n);
  if(cached && cached.length===layers)return cached;
  const work=volumeInSteps(floor,area,n,layers,height,rooms,sources);
  let step=work.next();
  while(!step.done)step=work.next();
  const entries=cache.get(floor)??new Map<number,Uint8Array[]>();
  entries.set(n,step.value);
  cache.set(floor,entries);
  return step.value;
}

/** The same in small steps. With `rooms` naming only some of the rooms, only their light is worked out:
 * that is how a light switch gets along without baking the whole storey again (see bakeRoom). */
export function* volumeInSteps(floor:Floor,area:Vector4,n:number,layers:number,height:number,rooms:Int32Array,sources:RadiantSource[][]):Generator<void,Uint8Array[]>{
  const stride=n*n, length=stride*layers;
  const cellX=1/(n*area.z), cellZ=1/(n*area.w), cellY=height/layers;
  const solid=new Uint8Array(length);
  const surface=new Float32Array(length);
  const floorTone=floor.rooms.map(r=>albedo(findSurfaceMaterial(r.floorMaterialId,DEFAULT_MATERIALS.floor).color));
  const gridX=(cm:number)=>(cm*.01-area.x)/cellX;
  const gridZ=(cm:number)=>(cm*.01-area.y)/cellZ;
  // Rasterise each piece separately to leave space under tables and between
  // shelves. Ignore moving parts, glass and small fittings.
  for(const obj of floor.objects){
    const item=objectItem(obj);
    if(item.foldable||item.light||obj.elevation>height*100)continue;
    const yaw=obj.rotation*Math.PI/180;
    const c=Math.cos(yaw),s=Math.sin(yaw);
    for(const p of item.parts){
      const w=p.w*.005,d=p.d*.005;
      const finish=partFinish(p);
      if((p.opacity??1)<.8||p.glow||finish==='glass'||finish==='plant'||p.passable)continue;
      if(Math.min(w*obj.scale.x,d*obj.scale.y)<.035||w*d*obj.scale.x*obj.scale.y<.012)continue;
      const low=(obj.elevation+obj.scale.z*p.z)*.01;
      const high=low+p.h*.01*obj.scale.z;
      if(high<.08||low>=height||high<0)continue;
      // Millimetres of trim should not close an entire cell. For a thin
      // shelf, retain only the slice containing its centre.
      const inset=Math.min(.37*cellY,(high-low)*.49);
      const bottom=Math.max(0,Math.min(layers-1,Math.floor((low+inset)/cellY)));
      const top=Math.max(bottom,Math.min(layers-1,Math.floor((high-inset)/cellY)));
      const center=localToPlan(obj,p);
      const x=gridX(center.x),z=gridZ(center.y);
      const radius=Math.hypot(w,d)*Math.max(obj.scale.x,obj.scale.y);
      const a=(p.rotation??0)*Math.PI/180, ca=Math.cos(a),sa=Math.sin(a);
      const round=p.shape==='lathe'||p.shape==='cylinder';
      const reflect=albedo(p.color);
      for(let v=Math.max(0,Math.floor(z-radius/cellZ));v<Math.min(n,z+radius/cellZ);v++)
        for(let u=Math.max(0,Math.floor(x-radius/cellX));u<Math.min(n,x+radius/cellX);u++){
          const dx=(u+.5-x)*cellX,dz=(v+.5-z)*cellZ;
          const rx=(dx*c+dz*s)/obj.scale.x,rz=(dz*c-dx*s)/obj.scale.y;
          const fx=(rx*ca+rz*sa)/w,fz=(rz*ca-rx*sa)/d;
          if(round?fx*fx+fz*fz>1:Math.max(Math.abs(fx),Math.abs(fz))>1)continue;
          for(let l=bottom;l<=top;l++){
            const idx=l*stride+v*n+u;
            solid[idx]=1;
            surface[idx]=reflect;
          }
        }
    }
  }
  // Above a sloped ceiling there is no air. At least the lowest layer stays open, so the floor under the eaves
  // is not black.
  const attic=atticOf(floor);
  if(attic)for(let i=0;i<stride;i++){
    if(!rooms[i])continue;
    const top=ceilingAt(attic,{x:((i%n+.5)*cellX+area.x)*100,y:((Math.floor(i/n)+.5)*cellZ+area.y)*100})*.01;
    for(let l=Math.max(1,Math.ceil(top/cellY-.35));l<layers;l++){
      solid[l*stride+i]=1;
      surface[l*stride+i]=.74;
    }
  }
  const sky=new Float32Array(length),lamp=new Float32Array(length);
  const vis=new Float32Array(length);
  const ids=new Int32Array(length);
  const nearest=new Float32Array(length);
  const open:number[]=[];
  yield;
  let traced=0;
  for(let i=0;i<stride;i++){
    const id=rooms[i]!;
    if(!id)continue;
    if(++traced%40===0)yield;
    const x=i%n+.5,z=Math.floor(i/n)+.5;
    for(let l=0;l<layers;l++){
      const idx=l*stride+i;
      if(solid[idx])continue;
      open.push(idx);
      ids[idx]=id;
      const y=l+.5;
      let seen=0,total=0;
      for(const source of sources[id-1]!){
        const dx=gridX(source.x)-x,dz=gridZ(source.y)-z,dy=source.altitude/cellY-y;
        const d2=(dx*cellX)**2+(dz*cellZ)**2+(dy*cellY)**2;
        const bulb=source.lamp;
        let flux=source.flux/(.48+d2);
        if(bulb){
          if(d2>36)continue;
          if(bulb.outer>-1){
            const cos=bulb.axis*dy*cellY/Math.sqrt(d2+.0001);
            const q=sat((cos-bulb.outer)/Math.max(.0001,bulb.inner-bulb.outer));
            flux*=q*q*(3-2*q);
          }
        }else total+=flux;
        if(flux<.0002)continue;
        // Stop just short of window reveals and lamp casings.
        const steps=Math.ceil(Math.max(Math.abs(dx),Math.abs(dz),Math.abs(dy)));
        let blocked=false;
        for(let j=1;j<steps;j++){
          const t=j/steps;
          const k=Math.floor(z+dz*t)*n+Math.floor(x+dx*t);
          const row=Math.min(layers-1,Math.max(0,Math.floor(y+dy*t)));
          if(solid[row*stride+k] || (rooms[k]!==id && (1-t)**2*d2>.09)){blocked=true;break;}
        }
        if(blocked)continue;
        if(bulb)lamp[idx]=lamp[idx]!+flux;
        else seen+=flux;
      }
      vis[idx]=total>.00001?seen/total:0;
      sky[idx]=Math.min(3,seen);
      lamp[idx]=Math.min(4,lamp[idx]!);
    }
  }
  // Sweep from the far end of each discrete ray. Adjacent probes share
  // the same first hit, so even long sight lines cost just one lookup per
  // direction. Keep sky and lamp transport separate for live light changes.
  const sumSky=new Float32Array(length),sumLamp=new Float32Array(length);
  const runSky=new Float32Array(length),runLamp=new Float32Array(length);
  const hit=new Float32Array(length);
  let lightSky=sky,lightLamp=lamp;
  const directions:[number,number,number][]=[];
  for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++)for(let x=-1;x<=1;x++){
    if(x||y||z)directions.push([x,z,y]);
  }
  for(let bounce=0;bounce<2;bounce++){
    const nextSky=new Float32Array(length),nextLamp=new Float32Array(length);
    for(const [x,z,y] of directions){
      const offset=x+z*n+y*stride;
      const forward=offset<0;
      const decay=Math.exp(-.095*Math.hypot(cellX*x,cellZ*z,cellY*y));
      const falloff=decay**17;
      for(let step=0;step<open.length;step++){
        const i=open[forward?step:open.length-1-step]!;
        const j=i+offset;
        if(ids[j]===ids[i]){
          runSky[i]=runSky[j]!*decay;
          runLamp[i]=runLamp[j]!*decay;
          if(!bounce)hit[i]=hit[j]!*falloff;
        }else{
          const reflect=j<0 ? floorTone[ids[i]!-1]! : j>=length ? .78 : solid[j] ? surface[j]! : .64;
          runSky[i]=lightSky[i]!*reflect;
          runLamp[i]=lightLamp[i]!*reflect;
          if(!bounce)hit[i]=solid[j]?1:0;
        }
        if(!bounce) nearest[i]=nearest[i]!+hit[i]!/directions.length;
        nextSky[i]=nextSky[i]!+runSky[i]!/directions.length;
        nextLamp[i]=nextLamp[i]!+runLamp[i]!/directions.length;
      }
      yield;
    }
    for(const i of open){
      sumSky[i]=sumSky[i]!+nextSky[i]!;
      sumLamp[i]=sumLamp[i]!+nextLamp[i]!;
    }
    lightSky=nextSky;
    lightLamp=nextLamp;
  }
  // Filter within the same room. Extend illumination into occupied
  // boundary cells so that interpolation does not leave black silhouettes.
  const panels=Array.from({length:layers},()=>new Uint8Array(stride*4));
  const neighbors=[0,-1,1,-n,n,-1-n,-1+n,1-n,1+n,-stride,stride];
  for(let i=0;i<length;i++){
    const room=rooms[i%stride]!;
    if(!room)continue;
    let a=0,b=0,c=0,d=0,w=0;
    for(const shift of neighbors){
      const j=i+shift;
      if(ids[j]!==room)continue;
      const f=!shift ? 4 : Math.abs(shift)===stride ? .55 : 1;
      a+=sumSky[j]!*f;
      b+=sumLamp[j]!*f;
      c+=nearest[j]!*f;
      d+=vis[j]!*f;
      w+=f;
    }
    const row=panels[Math.floor(i/stride)]!,k=i%stride*4;
    row[k]=byte(a/(w+a||1));
    row[k+1]=byte(b/(w+b||1));
    row[k+2]=byte(w?c/w:.7);
    row[k+3]=byte(w?d/w:0);
  }
  return panels;
}
