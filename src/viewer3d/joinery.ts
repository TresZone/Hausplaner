import * as THREE from 'three';
import { C, box, cyl, disc, lathe, rbox } from '../catalog/parts';
import type { Part } from '../catalog/types';
import { loft, pipe, seatPad } from './profiles';
import type { ModelPart } from './seating';

const bronze = '#886240';
const ash = '#8d6246';
const reveal = '#291d17';
const timber = { finish: 'wood' as const };
const brass = { finish: 'chrome' as const };
type Point = [number, number, number];

function bent(path: Point[], radius: number, fine: boolean): ModelPart {
  return { ...cyl(0,0,0,radius*2,radius*2,1,ash,timber), mesh: () => pipe(path,radius,fine) };
}

// A continuous concave crest with rolled ends. The central fork and the two
// rear legs carry it. All offsets are relative to the seat centre in cm.
function wishbone(fine: boolean): ModelPart[] {
  const seat = rbox(0,1.7,43,42,42,6,'#ccb096',2.4,{finish:'fabric'});
  const parts: ModelPart[] = [{ ...seat, mesh: () => seatPad(seat,false,fine,false) }];
  const rail: Point[] = [
    [-20,8,66],[-20.6,-4,71],[-18,-14,79],[-10,-21,85],[0,-22.6,86],
    [10,-21,85],[18,-14,79],[20.6,-4,71],[20,8,66]
  ];
  parts.push(bent(rail,1.95,fine));
  for (const s of [-1,1]) {
    parts.push(
      bent([[s*19,-20,0],[s*16,-16,38],[s*18,-14,60],[s*18,-14,79]],1.54,fine),
      bent([[s*20,21,0],[s*18,16,38],[s*20,8,66]],1.56,fine),
      bent([[0,-18.5,46],[s*0.6,-20,63],[s*3,-21,75],[s*10,-21,85]],1.32,fine),
      bent([[s*18,16,42],[s*20,0,41],[s*16,-16,42]],1.9,fine),
      bent([[s*19.2,18.8,18],[s*18.6,-.5,17],[s*17,-18,18]],1.05,fine),
      bent([[-17,s*16,41],[0,s*19+1,41],[17,s*16,41]],2.2,fine),
    );
  }
  parts.push(bent([[-18,-10,17],[0,-10,17],[18,-10,17]],1.05,fine));
  return parts;
}

// One indexed sheet per door with a continuous round-over on each rib.
// The back is solid wood. Keep the gaps between separate drawer leaves.
function flutes(p: Part, fine: boolean): THREE.BufferGeometry {
  const n = Math.max(2,Math.round(p.w/2.5)), steps = fine ? 8 : 4;
  const g = new THREE.PlaneGeometry(1,1,n*steps,1);
  const a = g.getAttribute('position'), uv = g.getAttribute('uv');
  for (let i=0; i<a.count; i++) {
    const u = i%(n*steps+1), t = u/(n*steps);
    const wave = Math.sin((u%steps)/steps*Math.PI);
    const x = (t-.5)*p.w, h = (a.getY(i)+.5)*p.h;
    const y = p.y+.92+.69*Math.pow(Math.max(0,wave),.68);
    a.setXYZ(i,(x+p.x)*.01,(p.z+h)*.01,.01*y);
    uv.setXY(i,h*.011+p.z*.01,x*.014+p.x*.018);
  }
  g.computeVertexNormals();
  return g;
}

function island(p: Part, fine: boolean): ModelPart[] {
  const {w,d,x,y,z,h}=p;
  if (p.role==='worktop') return [
    {...p,radius:.43},
    box(0,14.4,86.8,160.4,59.6,1.2,reveal),
    ...[-1,1].flatMap(s=>[
      rbox(s*87.95,0,.4,4,89.9,87.6,C.marble,.32),
      box(s*82.9,13.6,10,5.9,57,77,C.walnut),
      box(0,s===1?41.9:-15.25,9.3,159.9,.45,.74,C.brass),
    ])
  ];
  if (p.color===C.chrome) return [];
  if (d===2 && p.color===C.offWhite) {
    const panel = {...p,color:ash,...timber,h:h-.55,z:z+.23};
    return [
      {...p,color:reveal,radius:.26,zone:'fixed'},
      {...panel,mesh:()=>flutes(panel,fine)},
      rbox(x,y+1.6,z+h-1.6,Math.min(w*.6,43),1.95,1.35,bronze,.26,brass),
    ];
  }
  if (p.role==='plinth') return [{...p,color:C.blackMetal}];
  return [{...p,color:C.walnut}];
}

// Downward shade with fluted exterior, a rolled brass rim and an opaline diffuser.
function pendant(fine: boolean): ModelPart[] {
  const shell = lathe(0,0,4,40,40,24,C.blackMetal,[[0,0],[.5,0],[0,1]]);
  const rows: [number,number,number][] = [
    [19.65,19.65,4],[19.85,19.85,4.7],[19.6,19.6,6.6],[18.6,18.6,10.5],[16,16,15],
    [12.9,12.9,18.4],[9,9,20.8],[5.1,5.1,22.2],[3,3,22.6],[0,0,22.6]
  ];
  return [
    cyl(0,0,23,.66,.66,65,C.blackMetal),
    cyl(0,0,86.9,11.8,11.8,3.1,C.blackMetal),
    cyl(0,0,86.6,9,9,.3,C.brass),
    cyl(0,0,21,5.4,5.4,8.5,C.brass),
    cyl(0,0,29.4,3.4,3.4,2.7,C.blackMetal),
    {...shell,mesh:()=>loft(rows,fine?192:96,1,(x,y,z,k,a)=>{
      const f=1-(.5-.5*Math.cos(a*48))*.018*(k>0&&k<8?1:0);
      return [x*f,y,z*f];
    })},
    lathe(0,0,3.8,39.6,39.6,1.25,C.brass,[[.5,0],[.5,1],[.48,1],[.47,.2],[.39,.2],[.39,0],[.5,0]]),
    lathe(0,0,0,31.8,31.8,5,C.shade,[[0,0],[.24,.12],[.42,.43],[.5,.87],[.5,1],[0,1]],{glow:true,finish:'ceramic'}),
  ];
}

// Painted cut-paper landscape. Work in cm on the front of the stretched
// canvas. Each silhouette uses one indexed sheet, so the frame can be
// viewed from the side without adding textures to the material budget.
function picture(): ModelPart[] {
  function hill(y:number, tint:string, curve:number[]): ModelPart {
    const part = box(0,y,5,70,.045,50,tint,{finish:'paint'});
    return {...part, mesh:()=>{
      const s = new THREE.Shape();
      s.moveTo(-.35,.05);
      s.lineTo(-.35,curve[0]!*.01);
      s.bezierCurveTo(-.12,curve[1]!*.01,.10,curve[2]!*.01,.35,curve[3]!*.01);
      s.lineTo(.35,.05);
      s.closePath();
      return new THREE.ShapeGeometry(s,24).translate(0,0,y*.01);
    }};
  }
  return [
    rbox(0,-.9,0,80,3,60,C.walnut,.3),
    box(0,.79,1.15,77.7,.55,57.7,'#ece5d4',{finish:'fabric'}),
    box(0,1.1,5,70,.09,50,'#dbc6aa',{finish:'paint'}),
    disc(12,1.21,37,18,.08,'#b55332',{finish:'paint'}),
    hill(1.33,'#b38463',[26,20,43,33]),
    hill(1.44,'#687466',[32,40,12,23]),
    hill(1.56,'#354945',[13,13,28,25]),
    hill(1.68,'#293534',[18,21,6,15]),
  ];
}

const cabinetIds = new Set(['kitchen-base','kitchen-drawers','kitchen-sink','dishwasher','wall-cabinet','kitchen-row','tall-oven']);
export function joinery(id: string, parts: readonly Part[], fine: boolean): ModelPart[] | undefined {
  if (id==='picture') return picture();
  if (id==='chair') return wishbone(fine);
  if (id==='pendant-lamp') return pendant(fine);
  if (id==='kitchen-island') return parts.flatMap(p=>island(p,fine));
}

export function cabinetFinish(id: string,p: Part): ModelPart[] | undefined {
  if (!cabinetIds.has(id)) return;
  if (p.color===C.chrome && p.d===2 && p.shape==='box' && p.h===1.5) {
    return [{...p,color:bronze,finish:'chrome',radius:.33}];
  }
  if (p.color!==C.offWhite || p.shape!=='box' || p.d!==2) return;
  const veneer = id==='wall-cabinet'||id==='tall-oven'||(id==='kitchen-row'&&p.z>=140);
  return [
    {...p,color:veneer?ash:'#b9ad9b',finish:veneer?'wood':'lacquer',radius:.31},
    box(p.x,p.y-.72,p.z-.32,p.w+.59,.15,p.h+.64,reveal,{sharp:true}),
  ];
}
