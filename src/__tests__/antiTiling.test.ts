import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findSurfaceMaterial } from '../catalog/materials';
import { PHOTO_TEXTURES, type PhotoFamily, photoFamilyOf, photoRepeat } from '../catalog/photoTextures';
import { type AntiTilingLook, antiTilingKey, antiTilingShader, applyAntiTiling, variationFor } from '../viewer3d/antiTiling';
import { photoLook } from '../viewer3d/textureCache';

const lawn: AntiTilingLook = { tiling: 'free', textureSize: 2, repeatSize: 2, patches: 0.16, dry: 0.45, level: 'full' };
const tiles: AntiTilingLook = { tiling: 'grid', textureSize: 1.5, repeatSize: 3, patches: 0.03, dry: 0, level: 'full' };

/** The fragment shader as onBeforeCompile sees it: #include lines not yet resolved. */
const physicalShader = () => THREE.ShaderLib.physical.fragmentShader;

function surface(id: string) {
  const material = findSurfaceMaterial(id, 'not-there');
  expect(material.id).toBe(id);
  return material;
}

describe('anti-tiling of the photo textures', () => {
  it('sorts the families: shifting pieces only where no joint grid would be cut', () => {
    const free = (Object.keys(PHOTO_TEXTURES) as PhotoFamily[]).filter((family) => PHOTO_TEXTURES[family].tiling === 'free');
    expect(free).toEqual(expect.arrayContaining(['grass', 'asphalt', 'gravel', 'plaster', 'paint', 'carpet', 'stoneWall']));
    for (const grid of ['tiles', 'brick', 'paving', 'woodFloor', 'roofTiles', 'metalRoof'] as PhotoFamily[]) {
      expect(PHOTO_TEXTURES[grid].tiling, grid).toBe('grid');
    }
  });

  it('replaces the color, roughness and normal reads, also inside the #include chunks', () => {
    const shader = antiTilingShader(physicalShader(), lawn);
    expect(shader).toContain('#define AT_SHIFT');
    expect(shader).toContain('#define AT_FAR');
    expect(shader).not.toContain('#include <map_fragment>');
    expect(shader).not.toContain('#include <roughnessmap_fragment>');
    expect(shader).not.toContain('#include <normal_fragment_maps>');
    expect(shader).toContain('atSample( roughnessMap )');
    expect(shader).toContain('atSample( normalMap )');
    expect(shader).not.toContain('texture2D( roughnessMap, vRoughnessMapUv )');
    expect(shader).not.toContain('texture2D( normalMap, vNormalMapUv )');
    // The helpers are declared before main, which uses them
    expect(shader.indexOf('vec4 atSample')).toBeLessThan(shader.indexOf('void main() {'));
  });

  it('keeps grids and the lowest quality on one plain read (no shifted pieces, no far blend)', () => {
    for (const look of [tiles, { ...lawn, level: 'light' } as const]) {
      const shader = antiTilingShader(physicalShader(), look);
      expect(shader).not.toContain('#define AT_SHIFT');
      expect(shader).not.toContain('#define AT_FAR');
      expect(shader).toContain('atSample( normalMap )'); // still scaled like the color
      expect(antiTilingKey(look)).toBe('anti-tiling|plain');
    }
    expect(antiTilingKey(lawn)).toBe('anti-tiling|shift|far');
  });

  it('makes 60 cm tiles from the photo of 30 cm tiles by a scale on the texture coordinates', () => {
    expect(photoFamilyOf('tiles-grey')).toBe('tiles');
    expect(photoRepeat('tiles-grey')).toBe(3);
    expect(photoRepeat('tiles-white')).toBe(1.5);
    expect(photoRepeat('grass')).toBe(PHOTO_TEXTURES.grass.size); // others: the photo's own size
    const look = photoLook(surface('tiles-grey'), 'tiles');
    expect(look.antiTiling).toMatchObject({ tiling: 'grid', textureSize: 1.5, repeatSize: 3 });
    const material = new THREE.MeshStandardMaterial();
    applyAntiTiling(material, look.antiTiling);
    const uniforms = material.userData.antiTilingUniforms as Record<string, { value: number }>;
    expect(uniforms.atUvScale?.value).toBe(0.5);
    expect(uniforms.atMeters?.value).toBe(3);
  });

  it('gives lawns dry spots and drops the shifting on the lowest quality', () => {
    const grass = { ...surface('paint-white'), id: 'grass' };
    expect(photoLook(grass, 'grass').antiTiling).toMatchObject({ tiling: 'free', dry: 0.45, level: 'full' });
    expect(photoLook(grass, 'grass', 'light').antiTiling?.level).toBe('light');
    expect(photoLook(surface('paint-white'), 'paint').antiTiling?.dry).toBe(0);
  });

  it('recompiles only when the variant changes and otherwise updates the numbers in place', () => {
    const material = new THREE.MeshStandardMaterial();
    const version = () => material.version;
    applyAntiTiling(material, lawn);
    expect(material.customProgramCacheKey()).toBe('anti-tiling|shift|far');
    const shader = { uniforms: {} as Record<string, { value: number }>, fragmentShader: physicalShader(), vertexShader: '' };
    material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(shader.uniforms.atPatches?.value).toBe(0.16);
    expect(shader.fragmentShader).toContain('#define AT_SHIFT');

    const before = version();
    applyAntiTiling(material, { ...lawn, patches: 0.05 });
    expect(version()).toBe(before); // same program
    expect(shader.uniforms.atPatches?.value).toBe(0.05); // the compiled program sees the new value

    applyAntiTiling(material, { ...lawn, level: 'light' });
    expect(version()).toBeGreaterThan(before);
    expect(material.customProgramCacheKey()).toBe('anti-tiling|plain');

    applyAntiTiling(material, null);
    expect(material.customProgramCacheKey()).toBe('');
  });
});

describe('anti-tiling on phones', () => {
  it('hides the repeats on every level but the lowest (a phone lawn showed the photo grid every 2–3 m)', () => {
    expect(variationFor('high')).toBe('full');
    expect(variationFor('medium')).toBe('full');
    expect(variationFor('low')).toBe('light');
  });
});
