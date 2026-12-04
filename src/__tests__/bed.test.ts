import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { partBounds, partOutline } from '../catalog/shapes';
import { SURFACE_MATERIALS } from '../catalog/materials';
import { FABRIC_THREADS, generateTexturePixels, type TexturePattern } from '../catalog/texturePixels';
import { lampShadowNormalBias } from '../viewer3d/sceneBuilder';
import { cushionGeometry } from '../viewer3d/furniture';

/** Share of a texture's detail that is finer than 4 pixels (it shimmers and turns into wavy moiré lines). */
function fineDetailShare(pattern: TexturePattern, size = 256, color = '#ffffff', accent?: string): number {
  const pixels = generateTexturePixels({ pattern, color, ...(accent ? { accent } : {}), roughness: 0.9 }, size);
  let fine = 0;
  let total = 0;
  for (let y = 0; y < size; y += 8) {
    const row = Array.from({ length: size }, (_, x) => pixels.color[(y * size + x) * 4]!);
    const mean = row.reduce((sum, value) => sum + value, 0) / size;
    for (let k = 1; k <= size / 2; k++) {
      let re = 0;
      let im = 0;
      for (let x = 0; x < size; x++) {
        const angle = (2 * Math.PI * k * x) / size;
        re += (row[x]! - mean) * Math.cos(angle);
        im -= (row[x]! - mean) * Math.sin(angle);
      }
      const power = re * re + im * im;
      total += power;
      if (k > size / 4) fine += power;
    }
  }
  return total > 0 ? fine / total : 0;
}

/** Time limit for tests that generate and analyse many full-size textures (ms). */
const TEXTURE_ANALYSIS_TIMEOUT_MS = 60_000;

describe('fabric texture without moiré', () => {
  it('draws every thread at least 8 pixels wide', () => {
    expect(256 / FABRIC_THREADS).toBeGreaterThanOrEqual(8);
  });

  it('has almost no detail finer than 4 pixels (that caused the waves on the headboard)', () => {
    // Before: 76 % of the fabric pattern and 50 % of brushed metal were in this range
    expect(fineDetailShare('fabric')).toBeLessThan(0.1);
    expect(fineDetailShare('brushed')).toBeLessThan(0.15);
  });

  it('keeps every texture free of detail that is too fine for its pixels', () => {
    // Plank and tile joints are thin, sharp lines on purpose (at least 1.5 px wide), which counts as fine
    // detail here; everything else is noise or weave and must stay coarser than 4 pixels.
    const withJoints = new Set(['wood', 'cladding', 'tiles', 'brick']);
    const seen = new Set<string>();
    for (const material of SURFACE_MATERIALS) {
      if (seen.has(material.pattern)) continue;
      seen.add(material.pattern);
      const limit = withJoints.has(material.pattern) ? 0.3 : 0.15;
      for (const size of [256, 512]) {
        expect(fineDetailShare(material.pattern, size, material.color, material.accent), `${material.pattern} @ ${size}`).toBeLessThan(limit);
      }
    }
    // Generates and analyses every texture at full size: about 4 s here, slower on the GitHub runner,
    // so it gets more than the default 5 s
  }, TEXTURE_ANALYSIS_TIMEOUT_MS);

  it('still tiles seamlessly', () => {
    const size = 256;
    const { color } = generateTexturePixels({ pattern: 'fabric', color: '#ffffff', roughness: 0.9 }, size);
    let seam = 0;
    let inside = 0;
    for (let y = 0; y < size; y++) {
      const at = (x: number) => color[(y * size + x) * 4]!;
      seam += Math.abs(at(size - 1) - at(0));
      inside += Math.abs(at(size / 2) - at(size / 2 - 1));
    }
    expect(seam).toBeLessThan(inside * 2 + size);
  });
});

describe('bed pillows', () => {
  it('are soft cushions lying flat on the mattress, not rolls', () => {
    for (const id of ['single-bed', 'double-bed', 'boxspring-bed', 'bunk-bed']) {
      const item = findCatalogItem(id);
      const pillows = item.parts.filter((part) => part.shape === 'cushion');
      expect(pillows.length, id).toBeGreaterThan(0);
      for (const pillow of pillows) {
        // Flat and wide like a real pillow, lying flat (not leaning)
        expect(pillow.w / pillow.h, id).toBeGreaterThan(3);
        expect(pillow.d / pillow.h, id).toBeGreaterThan(2.5);
        expect(pillow.pitch ?? 0, id).toBe(0);
        // Inside the bed
        const bounds = partBounds(pillow);
        expect(bounds.min[0]).toBeGreaterThanOrEqual(-item.width / 2);
        expect(bounds.max[0]).toBeLessThanOrEqual(item.width / 2);
        expect(bounds.min[1]).toBeGreaterThanOrEqual(-item.depth / 2);
        expect(bounds.max[2]).toBeLessThanOrEqual(item.height);
      }
    }
  });

  it('builds a closed, smooth pillow shape of the requested size', () => {
    const geometry = cushionGeometry(24, 12);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    expect(box.min.x).toBeCloseTo(-0.5, 2);
    expect(box.max.x).toBeCloseTo(0.5, 2);
    expect(box.max.y).toBeCloseTo(0.5, 2);
    expect(box.min.z).toBeCloseTo(-0.5, 2);
    const normal = geometry.getAttribute('normal');
    const position = geometry.getAttribute('position');
    const n = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i < normal.count; i++) {
      n.fromBufferAttribute(normal, i);
      p.fromBufferAttribute(position, i);
      expect(n.length()).toBeCloseTo(1, 4);
      // Normals point outwards
      if (p.length() > 0.05) expect(n.dot(p)).toBeGreaterThan(0);
    }
    // Almost square from above: a point near the corner is still inside the outline
    const outline = partOutline({ shape: 'cushion', x: 0, y: 0, z: 0, w: 80, d: 40, h: 15, color: '#ffffff' }).outer;
    const xs = outline.map((q) => q.x);
    expect(Math.max(...xs)).toBeCloseTo(40, 1);
    const corner = outline.reduce((best, q) => (q.x + q.y > best.x + best.y ? q : best));
    expect(corner.x).toBeGreaterThan(30);
    expect(corner.y).toBeGreaterThan(14);
  });
});

describe('lamp shadows without stripes', () => {
  it('lifts the shadow test off lit surfaces by about the width of the soft-shadow pattern', () => {
    // Before: 0, which gave stepped stripes on doors, drawer fronts and headboards that a lamp light grazes
    for (const size of [256, 512, 1024]) {
      const bias = lampShadowNormalBias(size);
      expect(bias).toBeGreaterThanOrEqual((2.5 * 3) / size); // 3 texels at 2.5 m
      expect(bias).toBeLessThanOrEqual(0.05); // shadows stay attached to small things like handles
    }
    expect(lampShadowNormalBias(256)).toBeGreaterThan(lampShadowNormalBias(1024));
  });
});
