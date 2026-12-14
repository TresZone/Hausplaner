import * as THREE from 'three';
import type { PhotoTiling } from '../catalog/photoTextures';

/**
 * Hides the repeats of the photo textures ("Realistisch"): a photo covers only 1–3 m, so a lawn or a street
 * shows the same piece every few meters, and the eye sees the grid at once. Three things in the shader take
 * that away:
 *
 * 1. Shifted pieces ("free" surfaces such as lawn, asphalt, plaster, carpet): a smooth noise picks for every
 *    spot one of eight randomly shifted copies of the photo and blends to the next one (the technique of
 *    Inigo Quilez, "texture repetition"). Color, roughness and bumps use the same pieces, so they stay together.
 *    Surfaces with joints in a grid (tiles, bricks, boards) keep their grid: shifting would cut the joints.
 * 2. Large soft patches: brightness changes slowly over several meters, on lawns with drier, yellowish spots.
 * 3. Two scales: from far away the photo is mixed with a four times larger copy of itself, so no grid shows at
 *    a distance either.
 *
 * Costs a few more texture reads per pixel on these surfaces only; on the lowest quality only the patches
 * (2) are drawn.
 */

export type VariationLevel = 'full' | 'light';

/**
 * How much of the anti-tiling a quality level gets. Phones get all of it from "medium" on: with only the soft
 * patches a lawn on the phone showed the photo's grid every 2–3 m. Only the lowest level (chosen by hand, or by
 * the automatic quality when frames get slow) keeps the cheaper patches.
 */
export function variationFor(quality: 'low' | 'medium' | 'high'): VariationLevel {
  return quality === 'low' ? 'light' : 'full';
}

export interface AntiTilingLook {
  readonly tiling: PhotoTiling;
  /** Floors with continuous veins or parallel board courses in the visit. */
  readonly layout?: 'veins' | 'boards';
  /** Size of one repeat of the photo's textures as set on the textures (m). */
  readonly textureSize: number;
  /** Size of one repeat wanted for this material (m), e.g. 60 cm tiles from a photo of 30 cm tiles. */
  readonly repeatSize: number;
  /** Strength of the large light and dark patches (0–0.3). */
  readonly patches: number;
  /** Lawns: share of drier, yellowish spots (0–1). */
  readonly dry: number;
  readonly level: VariationLevel;
}

const NOISE = /* glsl */ `
uniform float atUvScale;
uniform float atMeters;
uniform float atPatches;
uniform float atDry;
vec2 atOffA = vec2(0.0);
vec2 atOffB = vec2(0.0);
float atMix = 0.0;
vec2 atUv = vec2(0.0);
vec2 atDx = vec2(0.0);
vec2 atDy = vec2(0.0);
float atHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float atNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(atHash(i), atHash(i + vec2(1.0, 0.0)), u.x), mix(atHash(i + vec2(0.0, 1.0)), atHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec4 atSample(sampler2D tex) {
#ifdef AT_SHIFT
  return mix(textureGrad(tex, atUv + atOffA, atDx, atDy), textureGrad(tex, atUv + atOffB, atDx, atDy), atMix);
#elif defined(AT_BOARDS)
  return textureGrad(tex, atUv, atDx, atDy);
#else
  return texture2D(tex, atUv);
#endif
}
`;

const MAP = /* glsl */ `
#ifdef USE_MAP
  atUv = vMapUv * atUvScale;
  vec2 atPlace = atUv * atMeters;
  #ifdef AT_VEINS
    // Continuous low-frequency displacement preserves connected mineral seams.
    atUv += .27*vec2(atNoise(atPlace*.52),atNoise(atPlace*.47+13.8))-.135;
  #endif
  atDx = dFdx(atUv);
  atDy = dFdy(atUv);
  #ifdef AT_BOARDS
    // Shift only at the long joint. Preserve derivatives across the discontinuity.
    atUv.y += atHash(vec2(floor(atUv.x),13.1));
  #endif
  #ifdef AT_SHIFT
    float atK = atNoise(atUv * 0.9) * 8.0;
    float atI = floor(atK);
    atOffA = sin(vec2(3.0, 7.0) * atI);
    atOffB = sin(vec2(3.0, 7.0) * (atI + 1.0));
    vec4 atA = textureGrad(map, atUv + atOffA, atDx, atDy);
    vec4 atB = textureGrad(map, atUv + atOffB, atDx, atDy);
    atMix = smoothstep(0.2, 0.8, fract(atK) - 0.1 * dot(atA.rgb - atB.rgb, vec3(1.0)));
    vec4 sampledDiffuseColor = mix(atA, atB, atMix);
  #elif defined(AT_BOARDS)
    vec4 sampledDiffuseColor = textureGrad(map, atUv, atDx, atDy);
  #else
    vec4 sampledDiffuseColor = texture2D(map, atUv);
  #endif
  #ifdef AT_FAR
    float atFar = smoothstep(5.0, 28.0, length(vViewPosition)) * 0.55;
    vec3 atCoarse = texture2D(map, atUv * 0.27 + vec2(0.37, 0.71)).rgb;
    sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, atCoarse, atFar);
  #endif
  float atPatch = atNoise(atPlace / 6.5) * 0.65 + atNoise(atPlace / 2.3 + 17.0) * 0.35;
  sampledDiffuseColor.rgb *= 1.0 + atPatches * (atPatch * 2.0 - 1.0);
  float atDrySpot = atDry * smoothstep(0.5, 0.85, atNoise(atPlace / 9.0 + 41.0));
  sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, sampledDiffuseColor.rgb * vec3(1.3, 1.12, 0.55), atDrySpot);
  diffuseColor *= sampledDiffuseColor;
#endif
`;

/** Key of the shader variant (materials with the same key share one compiled program). */
export function antiTilingKey(look: AntiTilingLook): string {
  if (look.layout) return 'anti-tiling|' + look.layout;
  return `anti-tiling|${shifted(look) ? 'shift|far' : 'plain'}`;
}

/** Shifted pieces and the far blend: only on "free" surfaces and not on the lowest quality. */
function shifted(look: AntiTilingLook): boolean {
  return look.level === 'full' && look.tiling === 'free';
}

/**
 * The fragment shader of a MeshStandard/PhysicalMaterial with the anti-tiling code. onBeforeCompile sees the
 * shader before three.js resolves its #include lines, so the roughness and normal map chunks are inlined here
 * first: they must read the same (scaled and shifted) pieces as the color.
 */
export function antiTilingShader(fragmentShader: string, look: AntiTilingLook): string {
  const defines = look.layout === 'boards' ? '#define AT_BOARDS\n'
    : look.layout === 'veins' ? '#define AT_VEINS\n'
    : shifted(look) ? '#define AT_SHIFT\n#define AT_FAR\n' : '';
  return fragmentShader
    .replace('void main() {', `${defines}${NOISE}\nvoid main() {`)
    .replace('#include <map_fragment>', MAP)
    .replace('#include <roughnessmap_fragment>', THREE.ShaderChunk.roughnessmap_fragment)
    .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps)
    .replace('texture2D( roughnessMap, vRoughnessMapUv )', 'atSample( roughnessMap )')
    .replaceAll('texture2D( normalMap, vNormalMapUv )', 'atSample( normalMap )');
}

export function applyAntiTiling(material: THREE.MeshStandardMaterial, look: AntiTilingLook | null): void {
  const key = look ? antiTilingKey(look) : '';
  const previous = (material.userData.antiTiling as string | undefined) ?? '';
  const uniforms = {
    atUvScale: { value: look ? look.textureSize / look.repeatSize : 1 },
    atMeters: { value: look ? look.repeatSize : 1 },
    atPatches: { value: look ? look.patches : 0 },
    atDry: { value: look ? look.dry : 0 },
  };
  material.userData.antiTilingUniforms = uniforms;
  if (key === previous) {
    // Same program: only the numbers change (they are read when the material is drawn)
    const live = material.userData.liveAntiTiling as typeof uniforms | undefined;
    if (live) for (const name of Object.keys(uniforms) as Array<keyof typeof uniforms>) live[name].value = uniforms[name].value;
    return;
  }
  material.userData.antiTiling = key;
  if (!look) {
    material.onBeforeCompile = () => undefined;
    material.customProgramCacheKey = () => '';
  } else {
    material.onBeforeCompile = (shader) => {
      const current = material.userData.antiTilingUniforms as typeof uniforms;
      Object.assign(shader.uniforms, current);
      material.userData.liveAntiTiling = current;
      shader.fragmentShader = antiTilingShader(shader.fragmentShader, look);
    };
    material.customProgramCacheKey = () => key;
  }
  material.needsUpdate = true;
}
