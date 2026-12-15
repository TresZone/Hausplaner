import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Separate guides allow smoothing noisy indirect light without washing away
// cabinet edges, wood grain or the seam between a wall and the floor.
const fragmentShader = `
uniform sampler2D radiance, normals, depthMap, albedo;
uniform vec2 pixel, clipPlanes;
uniform float stridePx;
varying vec2 vUv;

float distanceAt(vec2 uv) {
  float z = texture2D(depthMap,uv).r;
  return clipPlanes.x*clipPlanes.y / mix(clipPlanes.y,clipPlanes.x,z);
}
float luma(vec3 x){return dot(x,vec3(.2126,.7152,.0722));}
void main() {
  vec3 center = max(vec3(0.),texture2D(radiance,vUv).rgb);
  vec3 base = sqrt(texture2D(albedo,vUv).rgb);
  vec3 n = texture2D(normals,vUv).rgb;
  float d = distanceAt(vUv);
  // Once isolated outliers have been removed, use geometry alone for one
  // pass so uneven sampling of many lamps doesn't turn into a mottled surface.
  if(stridePx==0.){
    vec3 mean=vec3(0.);
    float mass=0.;
    for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){
      vec2 offset=vec2(float(x),float(y));
      vec2 uv=vUv+offset*pixel;
      vec3 dn=texture2D(normals,uv).rgb-n;
      vec3 da=sqrt(texture2D(albedo,uv).rgb)-base;
      float dz=(distanceAt(uv)-d)/(d*(.008+pixel.y*5.));
      vec3 sampleLight=max(vec3(0.),texture2D(radiance,uv).rgb);
      float weight=exp(-dot(offset,offset)*.25-dot(dn,dn)*28.-dot(da,da)*24.-dz*dz);
      mean+=weight*min(sampleLight,vec3(8.));
      mass+=weight;
    }
    gl_FragColor=vec4(mean/max(.001,mass),1.);
    return;
  }
  // A noisy center must not reject its neighbours. Bound isolated outliers
  // before calculating range weights. Leave continuous highlights intact.
  if(stridePx==1.){
    // Estimate local brightness in log space. Even two adjacent bright
    // paths must not validate each other as a real highlight.
    float logSum=0.;
    float support=0.;
    for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){
      if(x==0 && y==0) continue;
      vec2 uv=vUv+vec2(float(x),float(y))*pixel;
      float neighbour=max(0.,luma(texture2D(radiance,uv).rgb));
      logSum+=log2(.016+neighbour);
      support+=step(.42*luma(center),neighbour);
    }
    float localMean=max(0.,exp2(logSum/24.)-.016);
    float limit=.014+localMean*1.45;
    center*=mix(min(1.,limit/max(1e-6,luma(center))),1.,smoothstep(5.,11.,support));
  }
  vec3 sum=center*4.;
  float total=4.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    if(x==0 && y==0) continue;
    vec2 uv=vUv+vec2(float(x),float(y))*pixel*stridePx;
    vec3 other=max(vec3(0.),texture2D(radiance,uv).rgb);
    vec3 dn=texture2D(normals,uv).rgb-n;
    vec3 da=sqrt(texture2D(albedo,uv).rgb)-base;
    float dz=abs(distanceAt(uv)-d)/(d*(.008+stridePx*pixel.y*3.));
    float diff=abs(luma(center)-luma(other))/(.06+luma(center)+luma(other));
    float weight=exp(-dot(dn,dn)*28.-dot(da,da)*24.-dz*dz-diff*diff*(1.+stridePx*2.8));
    weight*=x==0 || y==0 ? 2. : 1.;
    if(stridePx==1.) other*=min(1.,(.05+2.*luma(center))/max(1e-6,luma(other)));
    sum+=other*weight;
    total+=weight;
  }
  gl_FragColor=vec4(sum/total,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function filterPhoto(renderer: THREE.WebGLRenderer, scene: THREE.Scene, lens: THREE.PerspectiveCamera, input: THREE.Texture) {
  const { x: w, y: h } = renderer.getDrawingBufferSize(new THREE.Vector2());
  const normals = new THREE.WebGLRenderTarget(w, h, { depthTexture: new THREE.DepthTexture(w, h) });
  const albedo = new THREE.WebGLRenderTarget(w, h);
  const a = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
  const b = a.clone();
  const normal = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
  const surfaces = new Map<THREE.MeshStandardMaterial, THREE.MeshBasicMaterial>();
  const filter = new THREE.ShaderMaterial({
    uniforms: {
      normals: { value: normals.texture },
      depthMap: { value: normals.depthTexture },
      albedo: { value: albedo.texture },
      pixel: { value: new THREE.Vector2(1 / w, 1 / h) },
      clipPlanes: { value: new THREE.Vector2(lens.near, lens.far) },
      radiance: { value: input },
      stridePx: { value: 1 },
    },
    vertexShader: 'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new FullScreenQuad(filter);
  // Use only snapshot geometry, skipping transparent panes so the guide
  // follows the furniture or garden behind the glass.
  const guide = new THREE.Scene();
  try {
    scene.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial) || o.material.opacity < 0.65) return;
      const m = o.material;
      let flat = surfaces.get(m);
      if (!flat) {
        flat = new THREE.MeshBasicMaterial({ color: m.color, map: m.map, side: THREE.DoubleSide });
        surfaces.set(m, flat);
      }
      const mesh = new THREE.Mesh(o.geometry, flat);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(o.matrixWorld);
      guide.add(mesh);
    });
    renderer.setRenderTarget(albedo);
    renderer.render(guide, lens);
    guide.overrideMaterial = normal;
    renderer.setRenderTarget(normals);
    renderer.render(guide, lens);
    // Linear HDR ping-pong. Three applies the display transform on the final pass only.
    let texture = input;
    for (const [i, target] of [a, b, a, b, null].entries()) {
      filter.uniforms['radiance']!.value = texture;
      filter.uniforms['stridePx']!.value = [1, 0, 2, 4, 8][i]!;
      renderer.setRenderTarget(target);
      quad.render(renderer);
      if (target) texture = target.texture;
    }
  } finally {
    renderer.setRenderTarget(null);
    for (const resource of [quad, filter, normal, normals, albedo, a, b, ...surfaces.values()]) resource.dispose();
  }
}
