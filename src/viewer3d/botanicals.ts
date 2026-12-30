import * as THREE from 'three';
import { C, box, cyl, lathe } from '../catalog/parts';
import type { ModelPart } from './seating';
import { pipe } from './profiles';
import type { Part } from '../catalog/types';

type XYZ=[number,number,number];
// Folded midribs, curled edges and variations in leaf colour are part
// of one instanced plant. No transparent cards to sort in stereo.
export function leaves(sprays:XYZ[][],fine:boolean,tree:boolean) {
  const pos:number[]=[], uv:number[]=[], color:number[]=[], faces:number[]=[];
  const steps=fine?6:3;
  sprays.forEach((spray,k)=>{
    const curve=new THREE.CatmullRomCurve3(spray.map(p=>new THREE.Vector3(...p)));
    const count=tree?(fine?21:13):12;
    for(let j=0;j<count;j++){
      const a=j*2.39+k*7.2;
      const t=.39+.61*j/(count-1);
      const start=curve.getPoint(t);
      const len=(tree?10:4.7)*(1+.17*Math.sin(a*4));
      const width=len*(tree ? .165 : .33);
      const tilt=Math.sin(j*3.1+k*4);
      const oy=.51+.44*Math.cos(a*2);
      const index=pos.length/3;
      for(let v=0;v<=steps;v++){
        const f=v/steps, l=len*f;
        const w=width*(.03+Math.sin(Math.PI*f)**.74);
        for(let i=-1;i<=1;i++){
          const s=i*w+width*.55*f*f;
          pos.push(
            (start.x+Math.cos(a)*l-Math.sin(a)*s)*.01,
            (start.z+l*(oy-f*.75)+s*tilt*.62+.29*w*Math.abs(i))*.01,
            (start.y+Math.sin(a)*l+Math.cos(a)*s)*.01
          );
          uv.push((i+1)*.025,f*.09);
          const value=Math.min(1,(.54+f*.42)*(.77+.21*Math.sin(a*19))*(i===0?1.13:1));
          color.push(255*value,245*value,200*value);
        }
        if(v)for(let i=0;i<2;i++){
          const b=index+3*(v-1)+i;
          faces.push(b,b+1,b+3,b+1,b+4,b+3);
        }
      }
    }
  });
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new THREE.Uint8BufferAttribute(color,3,true));
  g.setIndex(faces);g.computeVertexNormals();
  return g;
}

export function botanical(id:string,parts:readonly Part[],fine:boolean):ModelPart[]|undefined {
  const tree=id==='plant-large';
  if(!tree&&id!=='eucalyptus-vase')return;
  const result:ModelPart[]=tree?[
    lathe(0,0,0,38,38,38,'#b4a590',[[0,0],[.34,0],[.38,.05],[.45,.21],[.5,.74],[.484,.94],[.463,1],[.416,1],[.416,.9],[0,.9]],{finish:'terracotta'}),
    cyl(0,0,35,32,32,1.2,C.soil)
  ]:parts.filter(p=>p.shape==='lathe');
  const stem=(path:XYZ[],r:number)=>result.push({...cyl(0,0,0,1,1,1,C.bark),mesh:()=>pipe(path,r,false)});
  const sprays:XYZ[][]=[];
  const trunks=tree?4:8;
  for(let k=0;k<trunks;k++){
    const a=k*2.399, r=tree?(k===0?2:11):3;
    const h=tree?146-k*13:43+11*Math.sin(k*17);
    const from:XYZ=[Math.cos(a)*r*.27,Math.sin(a)*r*.27,tree?35:17];
    const bend:XYZ=[Math.cos(a)*r,Math.sin(a)*r,h*.64];
    const top:XYZ=[Math.cos(a)*r*.7,Math.sin(a)*r*.75,h];
    if(tree)stem([from,bend,top],k===0?1.36:.73);
    const count=tree?9:1;
    for(let i=0;i<count;i++){
      const u=i/count,angle=a+i*2.399;
      const b:XYZ=tree?[bend[0]*(1-.30*u),bend[1]*(1-.25*u),bend[2]+(h-bend[2])*u]:from;
      const radius=tree?19-u*6:12+Math.sin(k*19)*5;
      const path:XYZ[]=[b,[b[0]+radius*.48*Math.cos(angle),b[1]+radius*.56*Math.sin(angle),tree?b[2]+6:29],
        [Math.cos(angle)*radius,Math.sin(angle)*radius,tree?b[2]+14-i%4:h]];
      stem(path,tree ? .27 : .16);
      sprays.push(path);
    }
  }
  result.push({...box(0,0,0,2,2,2,tree?'#93a767':'#77946f',{finish:'plant'}),mesh:()=>leaves(sprays,fine,tree)});
  return result;
}
