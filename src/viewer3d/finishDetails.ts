import * as THREE from 'three';
import { C } from '../catalog/parts';
import type { Finish } from '../catalog/types';
import type { FinishPattern } from '../catalog/texturePixels';
import type { TextureCache } from './textureCache';

// All instances of a finish share a neutral map. Differences in lacquer colour
// or metal tint are uniforms, so they cost no additional texture memory.
const micro: Partial<Record<Finish, [FinishPattern, number, number]>> = {
  steel: ['satinSteel', 0.32, 0.24],
  metal: ['satinSteel', 0.32, 0.24],
  ceramic: ['glaze', 0.23, 0.42],
  plastic: ['polymer', 0.49, 0.19],
  lacquer: ['satinPaint', 0.39, 0.33],
  terracotta: ['clay', 0.79, 0.29],
};

export function applyFinishDetail(material: THREE.MeshStandardMaterial, kind: Finish, color: string, textures: TextureCache) {
  const blackMetal = color === C.blackMetal;
  const profile = blackMetal ? (['powder', 0.44, 0.21] as const) : micro[kind];
  if (!profile) return false;
  const [pattern, roughness, metres] = profile;
  if (blackMetal) material.metalness = 0.33;
  if (kind === 'steel' || kind === 'metal') {
    material.metalness = 0.82;
    material.envMapIntensity = 1.12;
  }
  textures.use({ pattern, color: '#ffffff', roughness }, 256, material, (set) => {
    // Smooth metal has gloss variation only. No embossed colour or normal bands.
    if (pattern !== 'satinSteel') {
      material.map = set.map;
      material.normalMap = set.normalMap;
    }
    material.roughnessMap = set.roughnessMap;
    material.roughness = 1;
    for (const texture of [set.map, set.normalMap, set.roughnessMap]) texture.repeat.setScalar(1 / metres);
  });
  return true;
}

/** Glass gets optically denser at grazing angles. No transmission buffer or
 * screen-space sampling, so the two eyes of a headset remain independent. */
export function grazingGlass(material: THREE.MeshPhysicalMaterial) {
  material.ior = 1.51;
  material.specularIntensity = 1;
  material.envMapIntensity = 1.35;
  material.forceSinglePass = true;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      float edge = pow(1.0 - clamp(abs(dot(normal,normalize(vViewPosition))),0.0,1.0), 4.0);
      diffuseColor.a = mix(diffuseColor.a, .82, edge);
      #include <opaque_fragment>
    `,
    );
  };
  material.customProgramCacheKey = () => 'visitGlass';
  return material;
}

export function finishResponse(m: THREE.MeshPhysicalMaterial, kind: Finish, color: string) {
  if (kind === 'glass') {
    grazingGlass(m);
    m.roughness = 0.075;
    if (color === C.glass) m.opacity = Math.max(0.085, m.opacity * 0.64);
  } else if (kind === 'ceramic') {
    m.clearcoat = 0.62;
    m.clearcoatRoughness = 0.105;
    m.ior = 1.53;
  } else if (kind === 'wood') {
    m.clearcoat = 0.26;
    m.clearcoatRoughness = 0.33;
  } else if (kind === 'lacquer') {
    m.clearcoat = 0.31;
    m.clearcoatRoughness = 0.27;
  } else if (kind === 'screen') {
    m.roughness = 0.14;
    m.clearcoat = 0.68;
    m.clearcoatRoughness = 0.08;
  } else if (kind === 'leather') {
    m.clearcoat = 0.145;
    m.clearcoatRoughness = 0.34;
    m.sheen = 0.19;
    m.sheenColor.set(color);
    m.sheenRoughness = 0.57;
  } else if (kind === 'fabric') {
    // Soften the previous near-white sheen that washed out the weave.
    const velvet = color === C.velvet || color === C.velvetGreen;
    m.sheen = velvet ? 0.85 : 0.49;
    m.sheenColor.set(color).lerp(new THREE.Color('#fff8eb'), 0.16);
    m.sheenRoughness = velvet ? 0.43 : 0.72;
  }
}
