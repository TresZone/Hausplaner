import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { createGradedOutputPass, type PostProcessingOptions } from './postProcessing';
import { mobileRatio, type MobilePhase } from './mobileView';
import type { QualityLevel } from './renderSettings';
import { TemporalPicture } from './temporal';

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
uniform bool together;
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
  vec3 limit=max(vec3(.002),c*.16);
  vec3 sharp=c+clamp((c-average)*detail,-limit,limit);
  if(together){
    // Put together from many pictures: the edges are smooth already. Bring back the drawing of the surfaces,
    // without a halo beyond the colours around.
    vec3 lower=min(c,min(min(left,right),min(top,bottom)));
    vec3 upper=max(c,max(max(left,right),max(top,bottom)));
    sharp=clamp(c+(c-average)*detail,lower-.12*(upper-lower),upper+.12*(upper-lower));
  }else if(range>.04){
    // Use the two existing extra taps along the edge. Frames, cables and
    // counter tops have long, shallow steps that the nearest texel misses.
    // Pull the taps back to subpixel distance at curves and corners.
    vec2 tangent=vec2(t-b,l-r);
    float major=max(abs(tangent.x),abs(tangent.y));
    tangent/=max(.012,major);
    float aligned=1.-smoothstep(.10,.82,min(abs(tangent.x),abs(tangent.y)));
    bool horizontal=abs(tangent.x)>abs(tangent.y);
    vec2 axis=horizontal?sign(tangent.x)*dx:sign(tangent.y)*dy;
    vec2 offset=mix(.58*tangent*sourcePixel,5.5*axis,aligned);
    vec3 along=.5*(sampleScene(uv-offset)+sampleScene(uv+offset));

    // Constrain the long taps to local colours so unrelated highlights
    // cannot streak through thin dark objects.
    vec3 lower=min(c,min(min(left,right),min(top,bottom)));
    vec3 upper=max(c,max(max(left,right),max(top,bottom)));
    float edge=smoothstep(.10,.65,major/range);
    vec3 mid=.5*(horizontal?left+right:top+bottom);
    vec3 aa=mix(c,clamp(along,lower,upper),mix(.77,.53,aligned)*edge);
    aa=mix(aa,mid,aligned*.32*edge);
    aa=mix(aa,average,mix(.32,.16,edge));
    sharp=mix(sharp,min(aa,c*2.+.12),smoothstep(.04,.145,range));
  }
  if(withAccents){
    vec4 effects=texture2D(accents,uv);
    vec3 halo=texture2D(accents,uv,1.8).rgb*.64+texture2D(accents,uv,3.2).rgb*.36;
    sharp=sharp*(1.-.25*effects.a)+.75*halo;
  }
  return max(vec3(0.),sharp);
}`;

// Multisample color and depth must use the same sample count. Some mobile
// drivers expose only 4x or none for half-float even if MAX_SAMPLES is high.
function supportedSamples(renderer: THREE.WebGLRenderer): number[] {
  const gl = renderer.getContext();
  if (!('getInternalformatParameter' in gl) || gl.isContextLost()) return [];
  const counts = (format: number): Int32Array | null => gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES);
  const hdr = counts(gl.RGBA16F);
  const depth = counts(gl.DEPTH_COMPONENT24);
  return [2, 4].filter((n) => hdr?.includes(n) && depth?.includes(n));
}

function sceneTarget() {
  return new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    samples: 0,
  });
}

const keepDepth = (target: THREE.WebGLRenderTarget, keep: boolean) => {
  target.resolveDepthBuffer = target.storeMultisampledDepthBuffer = keep;
};

/** Layer of whatever moves in front of the held picture, and of the lights that shine on it. */
const PARTS_LAYER = 3;

/** Puts the held picture and its depth back, so parts drawn afterwards disappear behind walls as usual. */
const restore = () => new THREE.ShaderMaterial({
  uniforms: { hdr: { value: null as THREE.Texture | null }, depthMap: { value: null as THREE.Texture | null } },
  depthFunc: THREE.AlwaysDepth,
  blending: THREE.NoBlending,
  vertexShader: `varying vec2 uv0; void main(){ uv0=uv; gl_Position=vec4(position.xy,0.,1.); }`,
  fragmentShader: `
    uniform sampler2D hdr;
    uniform highp sampler2D depthMap;
    varying vec2 uv0;
    void main(){
      gl_FragColor=texture2D(hdr,uv0);
      gl_FragDepth=texture2D(depthMap,uv0).r;
    }`,
});

/** Mobile only. Two persistent sizes avoid reallocating a full framebuffer at
 * the start and end of every swipe. Mirrors still see the original scene. */
export class MobilePost {
  private readonly output = createGradedOutputPass();
  private readonly moving = sceneTarget();
  /** Puts the small pictures in motion together to one as sharp as at rest. */
  private readonly temporal = new TemporalPicture();
  private readonly still = sceneTarget();
  private supported?: number[];
  private checkStill = false;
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
  private held?: FullScreenQuad;
  /** The held picture with the moving parts. Its own one, so a first step does not have to resize `moving`. */
  private front?: THREE.WebGLRenderTarget;
  private occlusion = false;
  private readonly detail = { value: 0.22 };
  private readonly withAccents = { value: false };
  private readonly together = { value: false };
  private width = 1;
  private height = 1;
  private displayRatio = 1;
  private level: QualityLevel = 'medium';
  phase: MobilePhase = 'still';
  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    /** Mipmap levels that the materials choose finer (see RoomLight). */
    private readonly finer = { value: 0 },
  ) {
    const out = this.output;
    out.renderToScreen = true;
    Object.assign(out.uniforms, {
      sourcePixel: this.data.pixel,
      detail: this.detail,
      accents: { value: this.effects.texture },
      withAccents: this.withAccents,
      together: this.together,
    });
    out.material.fragmentShader = out.material.fragmentShader
      .replace('void main() {', resolve + '\nvoid main() {')
      .replace('// tone mapping', 'gl_FragColor.rgb = reconstruct(gl_FragColor.rgb,vUv);\n// tone mapping');
  }
  configure(options: PostProcessingOptions, level: QualityLevel) {
    this.level = level;
    // Motion begins without multisampling (see MobileFrames). Never allocate a
    // multisampled target for the effects or copy depth when AO is off.
    const wanted = options.antialiasSamples;
    const available = (this.supported ??= supportedSamples(this.renderer));
    const samples = wanted < 2 ? 0 : (available.find((n) => n >= wanted) ?? available.at(-1) ?? 0);
    if (this.still.samples !== samples) {
      this.temporal.forget();
      this.still.dispose();
      this.still.samples = samples;
      this.checkStill = samples > 0;
    }
    this.occlusion = options.ambientOcclusion;
    for (const target of [this.still, this.moving]) keepDepth(target, this.occlusion);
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
    const w = Math.max(1, Math.floor(width * ratio)),
      h = Math.max(1, Math.floor(height * ratio));
    if (this.still.width !== w || this.still.height !== h) this.checkStill = this.still.samples > 0;
    this.still.setSize(w, h);
    this.temporal.setSize(w, h);
    this.effects.setSize(Math.max(1, Math.floor((width * ratio) / 4)), Math.max(1, Math.floor((height * ratio) / 4)));
    // Release the old orientation's buffer without allocating it until needed.
    this.fitMoving();
  }
  /** Size of the pictures in motion for the current phase. */
  private fitMoving() {
    const ratio = mobileRatio(this.level, this.phase === 'still' ? 'moving' : this.phase, this.displayRatio, this.width, this.height);
    this.moving.setSize(Math.max(1, Math.floor(this.width * ratio)), Math.max(1, Math.floor(this.height * ratio)));
  }
  get sourceSize() {
    return this.phase === 'still' ? this.still : this.moving;
  }
  render() {
    const prev = this.renderer.getRenderTarget();
    try {
      if (this.phase === 'still') {
        this.drawScene(this.still, prev);
        this.finish(this.still);
        this.temporal.begin(this.still.texture, this.camera);
        return;
      }
      this.fitMoving();
      this.finer.value = Math.log2(this.moving.width / this.still.width) - 0.5;
      const picture = this.temporal.render(this.renderer, this.camera, this.moving, () => this.drawScene(this.moving, prev));
      this.finish(this.moving, picture);
    } finally {
      this.finer.value = 0;
      this.renderer.setRenderTarget(prev);
    }
  }

  /** Draws the scene as it is now (without the parts about to move) and keeps it for `renderParts`. */
  hold() {
    const prev = this.renderer.getRenderTarget();
    keepDepth(this.still, true);
    try {
      this.drawScene(this.still, prev);
      this.temporal.begin(this.still.texture, this.camera);
    } finally {
      keepDepth(this.still, this.occlusion);
      this.renderer.setRenderTarget(prev);
    }
  }

  /** The held picture with `parts` in front, in full resolution: costs next to nothing, however large the house is. */
  renderParts(parts: readonly THREE.Object3D[]) {
    const { renderer: r, scene, camera, still } = this;
    const { autoClear } = r, { background } = scene, { mask } = camera.layers, prev = r.getRenderTarget();
    const front = (this.front ??= sceneTarget());
    front.setSize(still.width, still.height);
    this.held ??= new FullScreenQuad(restore());
    const { uniforms } = this.held.material as THREE.ShaderMaterial;
    uniforms['hdr']!.value = still.texture;
    uniforms['depthMap']!.value = still.depthTexture;
    // The same lights, or every material would need another shader
    scene.traverse((object) => {
      if (object instanceof THREE.Light) object.layers.enable(PARTS_LAYER);
    });
    for (const part of parts) part.traverse((object) => object.layers.enable(PARTS_LAYER));
    try {
      r.setRenderTarget(front);
      this.held.render(r);
      r.autoClear = false;
      scene.background = null;
      camera.layers.set(PARTS_LAYER);
      r.render(scene, camera);
      r.autoClear = autoClear;
      this.finish(front);
    } finally {
      r.autoClear = autoClear;
      scene.background = background;
      camera.layers.mask = mask;
      r.setRenderTarget(prev);
    }
  }

  /** The held picture is no longer needed: its memory comes back. */
  release() {
    this.front?.dispose();
    this.front = undefined;
  }

  private drawScene(sceneTarget: THREE.WebGLRenderTarget, prev: THREE.WebGLRenderTarget | null) {
    const r = this.renderer;
    r.setRenderTarget(sceneTarget);
    if (sceneTarget === this.still && this.checkStill) {
      // Check the actual attachment combination once after allocation.
      // Fall back to the spatial filter if the device cannot back this size.
      this.checkStill = false;
      const gl = r.getContext();
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) {
        this.supported = [];
        r.setRenderTarget(prev);
        sceneTarget.dispose();
        sceneTarget.samples = 0;
        r.setRenderTarget(sceneTarget);
      }
    }
    r.render(this.scene, this.camera);
  }

  /** Contact shade, glow and tone mapping, from the picture to the screen. `sharp`: the same one put together. */
  private finish(sceneTarget: THREE.WebGLRenderTarget, sharp = sceneTarget) {
    const r = this.renderer;
    const uniforms = this.data;
    uniforms.pixel.value.set(1 / sceneTarget.width, 1 / sceneTarget.height);
    this.together.value = sharp !== sceneTarget;
    this.detail.value = this.together.value ? 1 : 0.18;
    if (this.withAccents.value) {
      uniforms.hdr.value = sceneTarget.texture;
      uniforms.depthMap.value = sceneTarget.depthTexture;
      uniforms.clipRange.value.set(this.camera.near, this.camera.far);
      uniforms.heightScale.value = sceneTarget.height * 0.043 * this.camera.projectionMatrix.elements[5]!;
      r.setRenderTarget(this.effects);
      this.quad.render(r);
    }
    uniforms.pixel.value.set(1 / sharp.width, 1 / sharp.height);
    this.output.render(r, sharp, sharp, 0, false);
  }
  dispose() {
    this.still.dispose();
    this.moving.dispose();
    this.temporal.dispose();
    this.release();
    this.effects.dispose();
    this.screenEffect.dispose();
    this.quad.dispose();
    (this.held?.material as THREE.Material | undefined)?.dispose();
    this.held?.dispose();
    this.output.dispose();
  }
}
