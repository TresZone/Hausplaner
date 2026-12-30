import { shadeOf } from '../catalog/shades';
import { Vector4 } from 'three';
import type { Floor } from '../model/types';
import { pointInPolygon } from '../utils/geometry';

// Analytic window shapes in rough wood, stone and tile. Room and storey
// prevent a reflection on a floor behind another room's wall.
const MAX_WINDOWS=24;
export class SpecularWindows {
  readonly uniforms={
    hpLights:{value:Array.from({length:MAX_WINDOWS},()=>new Vector4())},
    hpWindows:{value:Array.from({length:MAX_WINDOWS},()=>new Vector4())},
    hpCount:{value:0},
  };
  prepare(floors:Floor[]){
    let n=0;
    for(const [layer,floor] of floors.entries()){
      for(const o of floor.openings){
        if(o.kind!=='window'&&!['glass','terrace','lift-slide'].includes(o.doorStyle??''))continue;
        const free=shadeOf(o)?1-shadeOf(o)!.closed/100:1;
        if(free<.05)continue;
        const wall=floor.walls.find(w=>w.id===o.wallId);
        if(!wall)continue;
        const dx=wall.end.x-wall.start.x,dz=wall.end.y-wall.start.y;
        const len=Math.hypot(dx,dz);
        if(len<.1)continue;
        const x=wall.start.x+dx*o.offset/len,z=wall.start.y+dz*o.offset/len,offset=.5*wall.thickness+3;
        const sides=[1,-1].map(s=>floor.rooms.findIndex(room=>pointInPolygon({x:x+s*dz*offset/len,y:z-s*dx*offset/len},room.polygon)));
        const room=Math.max(...sides);
        if(room<0||room>=254||Math.min(...sides)>=0||n>=MAX_WINDOWS)continue;
        this.uniforms.hpLights.value[n]!.set(x*.01,(o.sillHeight+.5*o.height*free)*.01,z*.01,layer*256+room+1);
        this.uniforms.hpWindows.value[n]!.set(dx/len,dz/len,o.width*.005,o.height*free*.005);
        n++;
      }
    }
    this.uniforms.hpCount.value=n;
  }
}
export const windowUniforms=`
uniform vec4 hpLights[${MAX_WINDOWS}];
uniform vec4 hpWindows[${MAX_WINDOWS}];
uniform int hpCount;
`;
export const windowHighlight=`
if (hpNormal.y > .7 && daylight>.01 && rough<.88) {
  // Broaden both the reveal and the mullion with distance and roughness.
  float roomKey = float(layer)*256.+floor(surfaceInfo.a*255.+.5);
  float reflectionSum=0.;
  for(int j=0;j<${MAX_WINDOWS};j++){
    if(j>=hpCount)break;
    vec4 aperture=hpLights[j];
    if(abs(aperture.w-roomKey)>.25)continue;
    vec4 pane=hpWindows[j];
    vec2 axis=vec2(-pane.y,pane.x);
    vec3 delta = aperture.xyz-vec3(hpWorld.x,hpWorld.y-limits.x,hpWorld.z);
    float denom=dot(ray.xz,axis);
    if(abs(denom)<.035)continue;
    float t=dot(axis,delta.xz)/denom;
    if(t<.05 || t>18.)continue;
    vec3 offset=ray*t-delta;
    vec2 uv=abs(vec2(dot(offset.xz,pane.xy),offset.y));
    float blur=.064+t*(.034+.64*rough*rough);
    vec2 edge=1.-smoothstep(pane.zw-blur,pane.zw+blur,uv);
    float muntin=1.-.6*(1.-smoothstep(0.,blur+.025,uv.x))/(1.+blur*5.);
    reflectionSum+=edge.x*edge.y*muntin*min(1.,pane.z*pane.w/(blur*blur+.01));
  }
  reflectedLight.indirectSpecular+=skyLight*daylight*reflectionSum*contact*inside*openSky*
    (.085+.56*gloss+.68*grazing);
}
`;
