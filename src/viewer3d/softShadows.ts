import { ShaderChunk } from 'three';

// Three uses comparison samplers for hardware PCF. Probe increasingly distant
// blocker depths with that same sampler. No second depth map or scene render.
// The spot camera near plane is 5 cm (see lampLights).
const softSpot = /* glsl */ `
#if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF) && NUM_SPOT_LIGHT_SHADOWS > 0 && !defined(USE_REVERSED_DEPTH_BUFFER)
float hpSpotShadow(sampler2DShadow depth,vec2 size,float strength,float bias,float radius,vec4 projected) {
  if(projected.w<=.05) return 1.;
  vec3 coord=projected.xyz/projected.w;
  if(any(lessThan(coord,vec3(0.))) || any(greaterThan(coord,vec3(1.)))) return 1.;
  coord.z+=bias;
  float d=projected.w;
  // A separation h along the light axis changes the perspective depth by
  // near*h/(d*(d-h)). Sample four directions at each of two thresholds.
  vec2 h=min(vec2(.09,.46),vec2(d*.75));
  vec2 testZ=coord.zz-.05*h/(d*(d-h));
  vec2 blocked=vec2(0.);
  float phase=interleavedGradientNoise(gl_FragCoord.xy)*PI2;
  for(int j=0;j<4;j++) {
    vec2 sampleUv=coord.xy+vogelDiskSample(j,4,phase)*radius*1.15/size;
    blocked+=1.-vec2(texture(depth,vec3(sampleUv,testZ.x)),texture(depth,vec3(sampleUv,testZ.y)));
  }
  // The silhouette of a high worktop blurs on the floor while the
  // contact at a stool foot or a cup stays sharp.
  float penumbra=radius*(.19+dot(blocked*.25,vec2(.48,1.44)));
  float visibility=0.;
  for(int j=0;j<16;j++) {
    vec2 uv=coord.xy+vogelDiskSample(j,16,phase)*penumbra/size;
    visibility+=texture(depth,vec3(uv,coord.z));
  }
  return mix(1.,visibility/16.,strength);
}
#else
#define hpSpotShadow getShadow
#endif
`;

export function softSpotShadows(fragment: string): string {
  const lighting = ShaderChunk.lights_fragment_begin;
  const call = 'getShadow( spotShadowMap[';
  if (!lighting.includes(call) || !fragment.includes('#include <shadowmap_pars_fragment>')) return fragment;
  return fragment
    .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n' + softSpot)
    .replace('#include <lights_fragment_begin>', lighting.replace(call, 'hpSpotShadow( spotShadowMap['));
}
