import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/catalog';
import { DOOR_STYLES } from '../catalog/doors';
import { sunShadowNormalBias } from '../viewer3d/lighting';
import { QUALITY_ORDER, QUALITY_PROFILES } from '../viewer3d/renderSettings';
import {
  LAMP_SHADE_CAP_RADIUS,
  LAMP_SHADOW_RADIUS,
  SPOT_MAX_NORMAL_BIAS,
  WIDE_SHADE_BEAM,
  lampShadeCapGeometry,
  lampShadowNormalBias,
  spotShadowNormalBias,
  spotShadowSize,
} from '../viewer3d/sceneBuilder';

/**
 * Faint stepped bands on door leaves and drawer fronts ("waves") come from soft-shadow samples that reach
 * farther to the side than the board is thick plus the normal bias: they land on the board's own back side.
 * These tests keep every light's sample reach below that limit.
 */
const THINNEST_DOOR = Math.min(...DOOR_STYLES.filter((style) => style.thickness > 0).map((style) => style.thickness)) / 100; // m

describe('no shadow bands on doors and drawer fronts', () => {
  it('lamps: the samples of the cube shadow map stay within door thickness plus bias', () => {
    for (const quality of QUALITY_ORDER) {
      const size = QUALITY_PROFILES[quality].lampShadowSize;
      if (!size) continue;
      const distance = 2.5; // m, a typical lamp distance
      const texel = (2 * distance) / size; // a cube face spans 90°
      const reach = (distance * LAMP_SHADOW_RADIUS) / size + texel; // sample disk plus hardware filtering
      expect(reach).toBeLessThan(THINNEST_DOOR + lampShadowNormalBias(size));
    }
  });

  it('sun: the normal bias grows with the shadow texels, for houses up to 15 m', () => {
    for (const quality of QUALITY_ORDER) {
      const { shadowMapSize, shadowRadius } = QUALITY_PROFILES[quality];
      for (const houseSize of [6, 10, 15]) {
        const radius = houseSize * 0.75 + 4; // as in Lighting.fitTo
        const texel = (2 * radius) / shadowMapSize;
        const reach = (shadowRadius + 1) * texel;
        expect(reach).toBeLessThanOrEqual(THINNEST_DOOR + sunShadowNormalBias(radius, shadowMapSize, shadowRadius) + 1e-9);
      }
    }
    // Never so much that shadows come loose from the things that cast them
    expect(sunShadowNormalBias(100, 512, 8)).toBeLessThanOrEqual(0.05);
    expect(sunShadowNormalBias(5, 4096, 1)).toBeGreaterThanOrEqual(0.02);
  });
});

describe('lamps with a shade', () => {
  it('spot lamps: the normal bias follows the texel size of their shadow map', () => {
    for (const quality of QUALITY_ORDER) {
      const lampSize = QUALITY_PROFILES[quality].lampShadowSize;
      if (!lampSize) continue;
      const size = spotShadowSize(lampSize);
      expect(size).toBeGreaterThan(lampSize); // one flat map instead of six: it can be finer
      for (const item of CATALOG) {
        const beam = item.light?.beam;
        if (beam === undefined || beam >= WIDE_SHADE_BEAM) continue;
        // Texels of the flat map at 2.5 m, 40° off the axis (1 / cos² 40°), sample disk plus filtering
        const texel = (2 * Math.tan(THREE.MathUtils.degToRad(beam)) * 2.5) / size / Math.cos(THREE.MathUtils.degToRad(40)) ** 2;
        const reach = (LAMP_SHADOW_RADIUS + 1) * texel;
        const bias = spotShadowNormalBias(beam, size);
        expect(bias).toBeLessThanOrEqual(SPOT_MAX_NORMAL_BIAS);
        if (bias < SPOT_MAX_NORMAL_BIAS) expect(reach).toBeLessThan(THINNEST_DOOR + bias);
      }
    }
    // Wider cones and smaller maps need more
    expect(spotShadowNormalBias(70, 1024)).toBeGreaterThan(spotShadowNormalBias(55, 1024));
    expect(spotShadowNormalBias(55, 512)).toBeGreaterThan(spotShadowNormalBias(55, 1024));
  });

  it('the ceiling lamp cap covers every direction above the horizon and nothing below', () => {
    const position = lampShadeCapGeometry().getAttribute('position');
    let lowest = Infinity;
    let highest = -Infinity;
    for (let i = 0; i < position.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(position, i);
      expect(v.length()).toBeCloseTo(LAMP_SHADE_CAP_RADIUS, 6);
      lowest = Math.min(lowest, v.y);
      highest = Math.max(highest, v.y);
    }
    expect(lowest).toBeCloseTo(0, 6); // down to the horizon
    expect(highest).toBeCloseTo(LAMP_SHADE_CAP_RADIUS, 6); // closed straight up
  });

  it('sits outside the shadow camera near plane (5 cm), so the cube map sees it', () => {
    expect(LAMP_SHADE_CAP_RADIUS).toBeGreaterThan(0.05);
  });

  it('only the very wide catalog shades (ceiling lamps) become point lights', () => {
    const wide = CATALOG.filter((item) => (item.light?.beam ?? 0) >= WIDE_SHADE_BEAM).map((item) => item.id);
    expect(wide).toContain('ceiling-lamp');
    expect(wide).not.toContain('pendant-lamp');
  });
});
