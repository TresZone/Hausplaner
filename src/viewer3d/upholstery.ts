import * as THREE from 'three';
import { C, box } from '../catalog/parts';
import type { Part } from '../catalog/types';
import type { ModelPart } from './seating';
import { place } from './profiles';
const bell=(n:number)=>Math.exp(-n*n);
const {abs,sin,cos,pow}=Math;

// The seam follows the edge of two inflated fabric panels. The filling
// compresses at the seat and where the corners fall inwards.
function scatter(p: Part, fine: boolean, striped: boolean) {
  const n=fine?52:24, seed=p.x*.13;
  const g=new THREE.BoxGeometry(2,2,2,n,n,2);
  const a=g.getAttribute('position'),uv=g.getAttribute('uv');
  const tones=new THREE.Uint8BufferAttribute(new Uint8Array(3*a.count),3,true);
  for(let i=0;i<a.count;i++){
    const u=a.getX(i),v=a.getY(i),f=a.getZ(i),x=abs(u),y=abs(v);
    const top=Math.max(0,v);
    const seam=bell((Math.max(x,y)-.94)*32);
    const pinch=bell((u+.13*sin(seed))*4.2)*top**3;
    const folds=bell((x-.82)*6)*sin(21*v+seed+8*x+2*sin(17*v))
      +bell((y-.79)*6)*cos(24*u+5*v+seed+2*sin(15*u));
    const fullness=pow(Math.max(0,(1-x*x)*(1-y*y)),.44);
    const px=u*p.w*.005*(.89+.065*y**4+.025*cos(5*v+seed))+top*top*.035*sin(seed);
    const py=v*p.h*.005*(.92+.072*x**6)-pinch*.041+.009*x*sin(3*u+seed)*v;
    const pz=f*p.d*.005*(.038+fullness*(1.12-.07*seam-.36*pinch+.068*folds))
      +.021*top*top*sin(5*u+seed)+.015*v*v*sin(5*v+seed);
    a.setXYZ(i,px,py,pz);
    uv.setXY(i,px+.015*sin(v*4),py+f*.001);
    const shade=Math.min(1,(.74+.11*v+.2*fullness)*(1-.25*seam-.24*pinch+.065*folds));
    const band=striped&&Math.cos(29*u)>.23;
    tones.setXYZ(i,shade*(band? .45:1),shade*(band? .27:1),shade*(band? .16:1));
  }
  g.setAttribute('color',tones);
  g.clearGroups();
  g.computeVertexNormals();
  return place(g,p);
}

export function accentCushion(p:Part,fine:boolean,striped=false):ModelPart {
  return {...p,mesh:()=>scatter(p,fine,striped)};
}

// Follow the front edge of the chaise with a quarter circle and let the
// vertical folds of the throw hang independently of the seat.
function throwMesh(p:Part,fine:boolean){
  const nx=fine?88:42, nz=fine?72:36;
  const g=new THREE.BoxGeometry(2,.011,1,nx,1,nz);
  const a=g.getAttribute('position'),uv=g.getAttribute('uv');
  const tint=new THREE.Uint8BufferAttribute(new Uint8Array(3*a.count),3,true);
  const side=Math.sign(p.x)||1;
  for(let i=0;i<a.count;i++){
    const u=a.getX(i),t=a.getZ(i)+.5;
    const s=t*(1.01+.023*sin(13*u))-.64+.13*u*(1-t);
    const phi=Math.min(Math.PI*.5,Math.max(0,s/.069));
    const hang=Math.max(0,s-Math.PI*.0345);
    const wave=14*u+1.4*sin(7*t+4*u)+2.4*t;
    const fold=.013*sin(wave)+.011*cos(wave*1.72)+.004*sin(wave*3+4*t);
    const hem=bell((abs(u)-.95)*31)+bell((t-.026)*88)+bell((t-.976)*89);
    const depth=a.getY(i);
    const bump=depth+.019+fold*.74+.003*hem+.019*abs(u)**3+.015*bell((t-.28)*7);
    const px=p.x*.01+side*(u*.302+.04-.045*cos(4*t)+.014*sin(9*t+u));
    const py=(p.z+p.h)*.01-.067+(.069+bump)*cos(phi)-hang;
    const pz=(p.y+p.d*.5)*.01-.058+Math.min(s,0)+(.069+bump)*sin(phi);
    a.setXYZ(i,px,py,pz);uv.setXY(i,u*.34+depth,t*1.18+depth);
    const shade=Math.min(1,.79+fold*9+.09*hem);
    const stripe=t<.045||t>.94||abs(t-.1)<.017||abs(t-.88)<.014;
    tint.setXYZ(i,shade*(stripe?1:.21),shade*(stripe? .81:.285),shade*(stripe? .55:.18));
  }
  if(side<0 && g.index) {
    for(let i=0;i<g.index.count;i+=3){
      const v=g.index.getX(i);
      g.index.setX(i,g.index.getX(i+1));
      g.index.setX(i+1,v);
    }
  }
  g.clearGroups();
  g.setAttribute('color',tint);
  g.computeVertexNormals();
  return g;
}

export function chaiseThrow(p:Part,fine:boolean):ModelPart{
  return {...box(p.x,0,45,65,84,4,C.towel),mesh:()=>throwMesh(p,fine)};
}
