import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { createGradedOutputPass, type PostProcessingOptions } from './postProcessing';
import { mobileRatio, type MobilePhase } from './mobileView';
import type { QualityLevel } from './renderSettings';

// The primary HDR draw already has the depth of every opaque surface. Reuse
// it for local contact shading rather than rendering all geometry a second
// time. Opposite pairs cancel the slope of a flat surface. Discontinuous
// depths (e.g. behind a chair leg) lose their influence beyond 24 cm.
const relief = `
uniform sampler2D hdr, depthMap;
uniform vec2 pixel;
uniform vec2 clipRange;
uniform float heightScale;
uniform bool glow;
uniform bool occlusion;
varying vec2 uv0;
float eyeDepth(vec2 uv) {
  float z=texture2D(depthMap,uv).r;
  return clipRange.x*clipRange.y/max(.000001,clipRange.y-z*(clipRange.y-clipRange.x));
}
float crease(vec2 stepUV,float d){
  float a=d-eyeDepth(uv0+stepUV);
  float b=d-eyeDepth(uv0-stepUV);
  float reach=max(abs(a),abs(b));
  return smoothstep(.003,.071,a+b)*(1.-smoothstep(.085,.24,reach));
}
vec3 bright(vec2 offset){
  vec3 c=texture2D(hdr,uv0+pixel*offset).rgb;
  if(!all(lessThanEqual(abs(c),vec3(65504.))))return vec3(0.);
  return min(c,vec3(9.))*smoothstep(3.,5.2,dot(c,vec3(.2126,.7152,.0722)));
}
void main(){
  float occ=0.;
  if(occlusion){
    float d=eyeDepth(uv0);
    if(d<15.){
      vec2 s=pixel*clamp(heightScale/max(.2,d),2.,18.);
      occ=.25*(crease(vec2(s.x,0.),d)+crease(vec2(0.,s.y),d)
              + crease(s*.49,d)+crease(vec2(s.x,-s.y)*.49,d));
    }
  }
  vec3 light=vec3(0.);
  if(glow)light=(bright(vec2(-1.,-1.))+bright(vec2(-1.,1.))+bright(vec2(1.,-1.))+bright(vec2(1.,1.)))/36.;
  gl_FragColor=vec4(light,occ);
}`;

// Reconstruct at the display resolution. Work in a bounded brightness space
// for edge detection, so a hot LED doesn't sharpen a dark outline into a halo.
const resolve = `
uniform sampler2D accents;
uniform vec2 sourcePixel;
uniform float detail;
uniform bool withAccents;
float valueOf(vec3 c){
  float l=dot(c,vec3(.25,.65,.1));
  return l/(.12+l);
}
vec3 sampleScene(vec2 p){return finiteColor(texture2D(tDiffuse,p)).rgb;}
vec3 reconstruct(vec3 c,vec2 uv){
  vec2 dx=vec2(sourcePixel.x,0.),dy=vec2(0.,sourcePixel.y);
  vec3 left=sampleScene(uv-dx),right=sampleScene(uv+dx);
  vec3 top=sampleScene(uv+dy),bottom=sampleScene(uv-dy);
  float l=valueOf(left),r=valueOf(right),t=valueOf(top),b=valueOf(bottom);
  float middle=valueOf(c);
  float range=max(middle,max(max(l,r),max(t,b)))-min(middle,min(min(l,r),min(t,b)));
  vec3 average=.25*(left+right+top+bottom);
  vec3 limit=max(vec3(.002),c*.19);
  vec3 sharp=c+clamp((c-average)*detail,-limit,limit);
  if(range>.04){
    vec2 tangent=vec2(t-b,l-r);
    tangent*=.78*sourcePixel/max(.015,max(abs(tangent.x),abs(tangent.y)));
    vec3 smoothEdge=.5*(sampleScene(uv-tangent)+sampleScene(uv+tangent));
    vec3 subpixel=clamp(average-c,-.7*c,.4*c+.08);
    vec3 aa=mix(c,smoothEdge,.68)+.17*subpixel;
    sharp=mix(sharp,aa,smoothstep(.04,.23,range));
  }
  if(withAccents){
    vec4 effects=texture2D(accents,uv);
    vec3 halo=texture2D(accents,uv,1.8).rgb*.64+texture2D(accents,uv,3.2).rgb*.36;
    sharp=sharp*(1.-.25*effects.a)+.75*halo;
  }
  return max(vec3(0.),sharp);
}`;

function sceneTarget() {
  return new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    samples: 0,
  });
}

/** Mobile only. Two persistent sizes avoid reallocating a full framebuffer at
 * the start and end of every swipe. Mirrors still see the original scene. */
export class MobilePost {
  private readonly output = createGradedOutputPass();
  private readonly moving = sceneTarget();
  private readonly still = sceneTarget();
  private readonly effects = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.UnsignedByteType,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  private readonly data = {
    hdr: { value: null as THREE.Texture | null },
    depthMap: { value: null as THREE.Texture | null },
    clipRange: { value: new THREE.Vector2() },
    heightScale: { value: 0 },
    pixel: { value: new THREE.Vector2() },
    glow: { value: false },
    occlusion: { value: false },
  };
  private readonly screenEffect = new THREE.ShaderMaterial({
    uniforms: this.data,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    vertexShader: `varying vec2 uv0; void main(){ uv0=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: relief,
  });
  private readonly quad = new FullScreenQuad(this.screenEffect);
  private readonly detail = { value: 0.22 };
  private readonly withAccents = { value: false };
  private width = 1;
  private height = 1;
  private displayRatio = 1;
  private level: QualityLevel = 'medium';
  phase: MobilePhase = 'still';
  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
  ) {
    const out = this.output;
    out.renderToScreen = true;
    Object.assign(out.uniforms, {
      sourcePixel: this.data.pixel,
      detail: this.detail,
      accents: { value: this.effects.texture },
      withAccents: this.withAccents,
    });
    out.material.fragmentShader = out.material.fragmentShader
      .replace('void main() {', resolve + '\nvoid main() {')
      .replace('// tone mapping', 'gl_FragColor.rgb = reconstruct(gl_FragColor.rgb,vUv);\n// tone mapping');
  }
  configure(options: PostProcessingOptions, level: QualityLevel) {
    this.level = level;
    this.data.occlusion.value = options.ambientOcclusion;
    this.data.glow.value = options.bloom;
    this.withAccents.value = options.ambientOcclusion || options.bloom;
  }
  setGrading(value: number) {
    this.output.uniforms['gradingStrength']!.value = value;
  }
  setSize(width: number, height: number, ratio: number) {
    this.width = width;
    this.height = height;
    this.displayRatio = ratio;
    this.still.setSize(Math.max(1, Math.floor(width * ratio)), Math.max(1, Math.floor(height * ratio)));
    this.effects.setSize(Math.max(1, Math.floor((width * ratio) / 4)), Math.max(1, Math.floor((height * ratio) / 4)));
    // Release the old orientation's buffer without allocating it until needed.
    const next = this.ratio();
    this.moving.setSize(Math.max(1, Math.floor(width * next)), Math.max(1, Math.floor(height * next)));
  }
  private ratio() {
    return mobileRatio(
      this.level,
      this.phase === 'still' ? 'moving' : this.phase,
      this.displayRatio,
      this.width,
      this.height,
    );
  }
  get sourceSize() {
    return this.phase === 'still' ? this.still : this.moving;
  }
  render() {
    const sceneTarget = this.sourceSize;
    if (sceneTarget === this.moving) {
      const ratio = this.ratio();
      sceneTarget.setSize(Math.max(1, Math.floor(this.width * ratio)), Math.max(1, Math.floor(this.height * ratio)));
    }
    const r = this.renderer,
      prev = r.getRenderTarget();
    try {
      r.setRenderTarget(sceneTarget);
      r.render(this.scene, this.camera);
      const uniforms = this.data;
      uniforms.pixel.value.set(1 / sceneTarget.width, 1 / sceneTarget.height);
      this.detail.value = this.phase === 'still' ? 0.18 : 0.32;
      if (this.withAccents.value) {
        uniforms.hdr.value = sceneTarget.texture;
        uniforms.depthMap.value = sceneTarget.depthTexture;
        uniforms.clipRange.value.set(this.camera.near, this.camera.far);
        uniforms.heightScale.value = sceneTarget.height * 0.043 * this.camera.projectionMatrix.elements[5]!;
        r.setRenderTarget(this.effects);
        this.quad.render(r);
      }
      this.output.render(r, sceneTarget, sceneTarget, 0, false);
    } finally {
      r.setRenderTarget(prev);
    }
  }
  dispose() {
    this.still.dispose();
    this.moving.dispose();
    this.effects.dispose();
    this.screenEffect.dispose();
    this.quad.dispose();
    this.output.dispose();
  }
}
