import { describe, expect, it } from 'vitest';
import { CATALOG, findCatalogItem } from '../catalog/catalog';
import { WHEELBARROW, wheelbarrowHandleZ } from '../catalog/items/outdoor';
import { C } from '../catalog/parts';
import { partBounds, partOutline } from '../catalog/shapes';
import type { Part } from '../catalog/types';

interface Point {
  readonly x: number;
  readonly y: number;
}

/** A flat, upward-facing surface of a part: its height and the top-view area it covers (a disc or a ring). */
interface FlatTop {
  readonly z: number;
  readonly outer: Point[];
  readonly inner?: Point[];
}

/** Outline of a lathe part at radius `r` (share of w and d, like the profile). */
const latheRing = (part: Part, r: number): Point[] => partOutline({ ...part, profile: [[r, 0]] }).outer;

/**
 * Upward-facing flat surfaces of a part. A lathe has one wherever its profile runs inwards at the same
 * height (a lid, a rim, the floor of a bowl); boxes, cylinders and prisms have their top.
 */
function flatTops(part: Part): FlatTop[] {
  if (part.pitch) return [];
  if (part.shape === 'box' || part.shape === 'cylinder' || part.shape === 'prism') {
    return [{ z: part.z + part.h, outer: partOutline(part).outer }];
  }
  if (part.shape !== 'lathe') return [];
  const profile = part.profile ?? [[0.5, 0], [0.5, 1]];
  const tops: FlatTop[] = [];
  for (let i = 1; i < profile.length; i++) {
    const [r0, t0] = profile[i - 1]!;
    const [r1, t1] = profile[i]!;
    if (t0 !== t1 || r1 >= r0) continue;
    tops.push({ z: part.z + t0 * part.h, outer: latheRing(part, r0), ...(r1 > 0.01 ? { inner: latheRing(part, r1) } : {}) });
  }
  return tops;
}

function inside(point: Point, polygon: readonly Point[]): boolean {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) result = !result;
  }
  return result;
}

const covers = (top: FlatTop, point: Point): boolean => inside(point, top.outer) && !(top.inner && inside(point, top.inner));

/** Sample points on a flat surface: its middle, or points halfway across a ring. */
function samples(top: FlatTop): Point[] {
  const mid = (polygon: readonly Point[]) => ({
    x: polygon.reduce((sum, p) => sum + p.x, 0) / polygon.length,
    y: polygon.reduce((sum, p) => sum + p.y, 0) / polygon.length,
  });
  if (!top.inner) return [mid(top.outer)];
  return top.outer.map((p, i) => {
    const q = top.inner![Math.round((i / top.outer.length) * top.inner!.length) % top.inner!.length]!;
    return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  });
}

describe('no flickering surfaces in furniture', () => {
  it('never puts flat tops of two differently coloured parts in the same plane on top of each other', () => {
    // Two surfaces at exactly the same height fight over every pixel: the picture flickers in stripes
    // or pie slices (soil in the wheelbarrow) depending on how the triangles happen to lie
    const clashes: string[] = [];
    for (const item of CATALOG) {
      const tops = item.parts.map(flatTops);
      for (let i = 0; i < item.parts.length; i++) {
        for (let j = i + 1; j < item.parts.length; j++) {
          if (item.parts[i]!.color === item.parts[j]!.color) continue;
          for (const a of tops[i]!) {
            for (const b of tops[j]!) {
              if (Math.abs(a.z - b.z) > 0.01) continue;
              if (samples(a).some((p) => covers(b, p)) || samples(b).some((p) => covers(a, p))) {
                clashes.push(`${item.id}: parts ${i} and ${j} at ${a.z} cm`);
              }
            }
          }
        }
      }
    }
    expect(clashes).toEqual([]);
  });
});

describe('wheelbarrow', () => {
  const parts = findCatalogItem('wheelbarrow').parts;
  const tub = parts.find((part) => part.shape === 'lathe' && part.color !== C.soil)!;
  const soil = parts.find((part) => part.color === C.soil)!;
  const handles = parts.filter((part) => part.color === C.blackMetal && part.shape === 'box' && part.pitch);
  const legs = parts.filter((part) => part.color === C.blackMetal && !part.pitch && part.z === 0);
  const contains = (part: Part, [x, y, z]: [number, number, number], margin = 0.5) => {
    const { min, max } = partBounds(part);
    return x >= min[0] - margin && x <= max[0] + margin && y >= min[1] - margin && y <= max[1] + margin && z >= min[2] - margin && z <= max[2] + margin;
  };

  it('has an open tub, so the soil inside shows below the rim instead of fighting with a lid', () => {
    const rim = tub.z + tub.h;
    const floor = Math.min(...flatTops(tub).map((top) => top.z));
    const soilTop = soil.z + soil.h;
    expect(floor).toBeLessThan(rim - 3);
    expect(soilTop).toBeGreaterThan(floor + 1);
    expect(soilTop).toBeLessThanOrEqual(rim - 1);
    // The edge of the soil reaches into the tub wall, so no gap shows between them
    const wall = tub.profile!.find(([r, t]) => t < 1 && r < 0.5 && r > 0.4)!;
    const soilEdge = Math.max(...soil.profile!.map(([r]) => r));
    expect(soilEdge).toBeGreaterThan(wall[0]);
    expect(soilEdge).toBeLessThan(0.5);
  });

  it('has two handles that run from the axle to the grips', () => {
    expect(handles).toHaveLength(2);
    for (const handle of handles) {
      expect(contains(handle, [handle.x, WHEELBARROW.wheelY, WHEELBARROW.axleZ])).toBe(true);
      expect(contains(handle, [handle.x, WHEELBARROW.gripY, WHEELBARROW.gripZ])).toBe(true);
    }
  });

  it('holds the wheel on an axle that reaches both handles', () => {
    const axle = parts.find(
      (part) => part.color === C.blackMetal && handles.every((handle) => contains(part, [handle.x, WHEELBARROW.wheelY, WHEELBARROW.axleZ])),
    );
    expect(axle).toBeDefined();
    expect(contains(axle!, [0, WHEELBARROW.wheelY, WHEELBARROW.axleZ])).toBe(true);
  });

  it('has legs that stand on the ground and reach up into the handles', () => {
    expect(legs).toHaveLength(2);
    for (const leg of legs) {
      const handleZ = wheelbarrowHandleZ(leg.y);
      expect(leg.z + leg.h).toBeGreaterThanOrEqual(handleZ - 1);
      expect(leg.z + leg.h).toBeLessThanOrEqual(handleZ + 1.5);
      expect(handles.some((handle) => handle.x === leg.x)).toBe(true);
    }
  });

  it('rests the tub on a bracket that stands on the handles', () => {
    const bracket = parts.find(
      (part) =>
        !part.pitch &&
        part.color === C.blackMetal &&
        part.z + part.h >= tub.z &&
        part.z <= wheelbarrowHandleZ(part.y) &&
        part.y > 0 &&
        part.y < WHEELBARROW.wheelY,
    );
    expect(bracket).toBeDefined();
    expect(bracket!.w).toBeGreaterThanOrEqual(44);
  });
});
