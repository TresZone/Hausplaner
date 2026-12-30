import { Vector4 } from 'three';
import { describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { createPlacedObject } from '../catalog/placement';
import { createFloor } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import { stairCutouts } from '../model/stairs';
import type { Floor, Vec2 } from '../model/types';
import { polygonCentroid } from '../utils/geometry';
import { stairLight } from '../viewer3d/stairLight';

const room = (id: string, x0: number, x1: number) => ({
  id, name: id, polygon: [
    { x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: 1000 }, { x: x0, y: 1000 },
  ],
});
const base = { ...createFloor('EG'), rooms: [room('unten', 0, 1000)] };
const upper = { ...createFloor('OG', base.height), rooms: [room('oben', 120, 950)] };
const area = new Vector4(0, 0, .1, .1);
const upperArea = new Vector4(1, -.4, 1 / 9, 1 / 11);
function sample(mask: Uint8Array, bounds: Vector4, p: Vec2, channel: number) {
  const size = Math.sqrt(mask.length / 4);
  const x = Math.floor((p.x * .01 - bounds.x) * bounds.z * size);
  const z = Math.floor((p.y * .01 - bounds.y) * bounds.w * size);
  return mask[4 * (z * size + x) + channel]!;
}
function withStair(id: string, rotation: number): Floor {
  const stair = createPlacedObject(findCatalogItem(id), { x: 500, y: 500 });
  return { ...base, objects: [{ ...stair, rotation }] };
}

describe('light through open stairwells', () => {
  it.each([96, 128, 192])('keeps the light inside the example stair hall at size %i', size => {
    const floors = createSampleProject().floors.slice(-2);
    const grid = new Vector4(-.2, -.2, 1 / 15.4, 1 / 10.4);
    const [eg, og] = stairLight(floors, [grid, grid], size);
    expect(eg!.above).toBe(1);
    expect(og!.above).toBe(-1);
    const center = polygonCentroid(stairCutouts(floors[0])[0]!);
    expect(sample(eg!.mask, grid, center, 0)).toBe(255);
    expect(sample(og!.mask, grid, center, 1)).toBe(255);
    // Across the wall in the living room and beneath the solid floor.
    expect(sample(eg!.mask, grid, { x: 735, y: 745 }, 0)).toBe(0);
    expect(sample(eg!.mask, grid, { x: 475, y: 473 }, 0)).toBe(0);
  });

  it.each(['stair-straight', 'stair-l-left', 'stair-l-right', 'stair-spiral'])(
    'matches every cutout of a rotated %s with different storey grids', id => {
      const lower = withStair(id, 32);
      const [up, down] = stairLight([upper, lower], [upperArea, area], 96);
      expect(down!.above).toBe(0);
      for (const cut of stairCutouts(lower)) {
        const p = polygonCentroid(cut);
        expect(sample(down!.mask, area, p, 0)).toBe(255);
        expect(sample(up!.mask, upperArea, p, 1)).toBe(255);
        expect(sample(up!.mask, upperArea, p, 0)).toBe(0);
      }
    },
  );

  it('does not connect a solid ceiling, missing storey or stair ending outdoors', () => {
    const lower = withStair('stair-straight', 0);
    for (const floors of [[base, upper], [lower], [lower, { ...upper, elevation: 550 }],
      [lower, { ...upper, rooms: [room('other', 780, 950)] }]]) {
      for (const link of stairLight(floors, [area, upperArea], 96)) {
        expect(link.above).toBe(-1);
        expect(link.mask.some(Boolean)).toBe(false);
      }
    }
  });
});
