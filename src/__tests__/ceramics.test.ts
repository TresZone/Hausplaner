import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CATALOG, findCatalogItem } from '../catalog/catalog';
import { hollowRings, prismCorners, rimBevel, roundedOutline } from '../catalog/shapes';
import { QUALITY_PROFILES } from '../viewer3d/renderSettings';
import { prismGeometry } from '../viewer3d/furniture';

/** Signed area of the triangle a, b, c in the plan (positive = counter-clockwise). */
const turn = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

describe('basins, tubs and toilets', () => {
  const hollowParts = CATALOG.flatMap((item) =>
    item.parts.filter((part) => part.shape === 'prism' && part.hollow && !part.hollow.through).map((part) => ({ item, part })),
  );

  it('has hollow parts to check', () => {
    expect(hollowParts.length).toBeGreaterThan(8);
  });

  it('never folds the outline of a deep hollow over itself (it left holes in the bottom)', () => {
    for (const { part } of hollowParts) {
      const corners = prismCorners(part);
      // Every ring of the hollow, from the rim down to the bottom (as the 3D model builds them)
      const maxInset = Math.max(0, Math.min(part.w, part.d) / 2 - 0.5);
      for (const ring of hollowRings(part)) {
        const outline = roundedOutline(corners, part.w, part.d, Math.min(ring.inset, maxInset), 6, part.hollow!.radius);
        const center = outline.reduce((sum, p) => ({ x: sum.x + p.x / outline.length, y: sum.y + p.y / outline.length }), { x: 0, y: 0 });
        const signs = outline.map((p, i) => Math.sign(Math.round(turn(center, p, outline[(i + 1) % outline.length]!) * 1e6)));
        // Every step around the outline turns the same way (zero-length steps are fine)
        expect(signs.includes(1) && signs.includes(-1)).toBe(false);
      }
    }
  });

  it('closes the bottom of every hollow: all its triangles face up', () => {
    for (const { item, part } of hollowParts) {
      const geometry = prismGeometry(part, true);
      const position = geometry.getAttribute('position');
      const index = geometry.getIndex()!;
      const depth = Math.min(part.hollow!.depth, part.h - 1);
      const bottom = (part.h - depth - part.h / 2) / 100;
      const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      let checked = 0;
      for (let i = 0; i < index.count; i += 3) {
        corners.forEach((corner, k) => corner.fromBufferAttribute(position, index.getX(i + k)));
        if (!corners.every((corner) => Math.abs(corner.y - bottom) < 1e-6)) continue;
        const triangle = new THREE.Triangle(corners[0], corners[1], corners[2]);
        if (triangle.getArea() < 1e-10) continue; // zero-length steps of a fully rounded end
        checked += 1;
        expect(triangle.getNormal(new THREE.Vector3()).y, `${item.id}`).toBeGreaterThan(0.99);
      }
      expect(checked, item.id).toBeGreaterThan(0);
    }
  });

  it('rests the toilet seat on the flat top of the bowl, inside its rounded edge', () => {
    for (const id of ['toilet', 'toilet-wall']) {
      const item = findCatalogItem(id);
      const bowl = item.parts.find((part) => part.shape === 'prism' && part.hollow && !part.hollow.through)!;
      const seat = item.parts.find((part) => part.shape === 'prism' && part.hollow?.through)!;
      expect(seat.z).toBeCloseTo(bowl.z + bowl.h, 6);
      const edge = rimBevel(bowl.hollow!.rim);
      expect(seat.w / 2).toBeLessThanOrEqual(bowl.w / 2 - edge);
      expect(seat.y + seat.d / 2).toBeLessThanOrEqual(bowl.y + bowl.d / 2 - edge);
      expect(seat.y - seat.d / 2).toBeGreaterThanOrEqual(bowl.y - bowl.d / 2 + edge);
    }
  });

  it('computes ambient occlusion sharp enough that thin creases do not turn into dotted lines', () => {
    for (const profile of [QUALITY_PROFILES.medium, QUALITY_PROFILES.high]) {
      if (profile.ambientOcclusion) expect(profile.ambientOcclusionScale).toBeGreaterThanOrEqual(0.75);
    }
  });
});
