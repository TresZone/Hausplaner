import * as THREE from 'three';
import type { Bounds } from '../utils/geometry';

// A distant, unlit backdrop beyond the design. Keep the sky and its solar
// direction, ground, paths and vegetation. Fade out when orbiting above
// or outside the site. No depth write, light or shadow pass.
export class Horizon {
  private readonly ground = new THREE.Vector3();
  private readonly daylight = { value: 1 };
  private readonly material = new THREE.ShaderMaterial({
    uniforms:{ daylight:this.daylight, panorama:{value:null}, origin:{value:this.ground} },
    transparent:true, depthWrite:false, side:THREE.BackSide,
    vertexShader:`
      varying vec3 world;
      void main(){
        vec4 p=modelMatrix*vec4(position,1.);
        world=p.xyz;
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader:`
      uniform vec3 origin;
      uniform sampler2D panorama;
      uniform float daylight;
      varying vec3 world;
      void main(){
        vec3 delta=world-origin;
        float radius=length(delta.xz);
        float h=delta.y/radius;
        float fade=(1.-smoothstep(.24,.63,h))*smoothstep(-.012,.025,h);
        fade*=1.-smoothstep(.29,.64,length(cameraPosition-origin)/radius);
        vec2 st=vec2(atan(delta.z,delta.x)/6.2831853+.63,.46+atan(h*2.35)/3.141593);
        vec3 c=texture2D(panorama,st).rgb;
        vec3 day=vec3(.11,.155,.19)+c*1.95;
        vec3 night=vec3(.002,.004,.009)+c*vec3(.015,.028,.058);
        gl_FragColor=vec4(mix(night,day,daylight),fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  private mesh?: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  private map?: THREE.Texture;
  private enabled=false;
  private disposed=false;
  update(scene:THREE.Scene,bounds:Bounds,active:boolean,day:number,redraw:()=>void){
    this.enabled=active;
    this.daylight.value=day;
    if(!active){ if(this.mesh)this.mesh.visible=false;return; }
    if(!this.mesh){
      const mesh=this.mesh=new THREE.Mesh(new THREE.CylinderGeometry(1,1,.68,96,1,true),this.material);
      mesh.name='panorama';
      mesh.renderOrder=-10;
      scene.add(mesh);
      this.map=new THREE.TextureLoader().load('./textures/v1/landscape/meadow-1536.webp',texture=>{
        if(this.disposed)return;
        texture.wrapS=THREE.RepeatWrapping;
        texture.colorSpace=THREE.SRGBColorSpace;
        this.material.uniforms['panorama']!.value=texture;
        mesh.visible=this.enabled;
        redraw();
      },undefined,()=>{mesh.visible=false;});
    }
    const r=Math.max(52,Math.hypot(bounds.maxX-bounds.minX,bounds.maxY-bounds.minY)*.011+18);
    this.ground.set((bounds.minX+bounds.maxX)*.005,0,(bounds.minY+bounds.maxY)*.005);
    this.mesh.position.copy(this.ground).y=r*.32;
    this.mesh.scale.setScalar(r);
    this.mesh.visible=!!this.material.uniforms['panorama']!.value;
  }
  dispose(){
    this.disposed=true;
    this.mesh?.removeFromParent();
    this.mesh?.geometry.dispose();
    this.material.dispose();
    this.map?.dispose();
  }
}
