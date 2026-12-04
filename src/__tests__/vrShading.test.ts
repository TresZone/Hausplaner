import { describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { createPlacedObject } from '../catalog/placement';
import { createEmptyProject, createFloor, createOpening, createWall } from '../model/factory';
import { detectRooms, reconcileRooms } from '../model/rooms';
import type { Floor, PlacedObject, Project } from '../model/types';
import { boundsOf } from '../utils/geometry';
import { ceilingShadeShapes, floorShadeShapes, lampHalos, shadeArea } from '../viewer3d/xr/vrShading';

/** A 5 × 4 m room with a door in the lower wall (plan y = 400, from x = 200 to 290). */
function roomFloor(objects: PlacedObject[] = [], elevation = 0): Floor {
  const walls = [
    createWall({ x: 0, y: 0 }, { x: 500, y: 0 }),
    createWall({ x: 500, y: 0 }, { x: 500, y: 400 }),
    createWall({ x: 500, y: 400 }, { x: 0, y: 400 }),
    createWall({ x: 0, y: 400 }, { x: 0, y: 0 }),
  ];
  const door = createOpening('door', walls[2]!.id, 255, { width: 90, height: 201, sillHeight: 0 });
  const base = createFloor('Test', elevation);
  return { ...base, walls, openings: [door], objects, rooms: reconcileRooms([], detectRooms(walls)) };
}

const place = (id: string, x: number, y: number, extra: Partial<PlacedObject> = {}): PlacedObject => ({
  ...createPlacedObject(findCatalogItem(id), { x, y }),
  ...extra,
});

/** Does any shape cover the plan point? (bounding box test is enough for the axis-aligned test walls) */
const covered = (shapes: ReturnType<typeof floorShadeShapes>, x: number, y: number) =>
  shapes.some((shape) => {
    const b = boundsOf([...shape.polygon])!;
    return x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
  });

describe('VR shade (stand-in for ambient occlusion)', () => {
  it('shades along the walls but leaves the doorway open on the floor', () => {
    const shapes = floorShadeShapes(roomFloor());
    expect(covered(shapes, 100, 400)).toBe(true);
    expect(covered(shapes, 500, 200)).toBe(true);
    // Middle of the door opening: nothing stands on the floor there
    expect(covered(shapes, 245, 400)).toBe(false);
  });

  it('shades the lintel over the door at the ceiling', () => {
    expect(covered(ceilingShadeShapes(roomFloor()), 245, 400)).toBe(true);
  });

  it('gives standing furniture a contact shadow, but not rugs or wall-mounted items', () => {
    const sofa = place('sofa', 250, 200);
    const rug = place('rug', 120, 120);
    const hanging = place('sofa', 380, 120, { elevation: 120 });
    const shapes = floorShadeShapes(roomFloor([sofa, rug, hanging]));
    expect(covered(shapes, 250, 200)).toBe(true);
    expect(covered(shapes, 120, 120)).toBe(false);
    expect(covered(shapes, 380, 120)).toBe(false);
  });

  it('only uses the posts of objects that collide part by part (carport roof casts no contact shadow)', () => {
    const carport = place('carport-double', 1000, 1000);
    const shapes = floorShadeShapes({ ...roomFloor([carport]), walls: [], openings: [], rooms: [] });
    expect(shapes.length).toBeGreaterThan(1);
    // The middle under the roof stays free
    expect(covered(shapes, 1000, 1000)).toBe(false);
  });

  it('keeps the shade picture small enough for the headset (at most 2048 pixels)', () => {
    const small = shadeArea(roomFloor())!;
    expect(small.pixelsX).toBe(Math.round(small.width / 2));
    const huge = shadeArea({ ...roomFloor(), walls: [createWall({ x: 0, y: 0 }, { x: 20000, y: 0 })] })!;
    expect(Math.max(huge.pixelsX, huge.pixelsY)).toBeLessThanOrEqual(2048);
    expect(shadeArea(createFloor('Leer'))).toBeNull();
  });
});

describe('VR lamp glow (stand-in for bloom)', () => {
  it('puts a glow on every lamp that is switched on, at the height of its floor', () => {
    const lamp = place('floor-lamp', 100, 100);
    const off = place('floor-lamp', 300, 100, { brightness: 0 });
    const upper = place('floor-lamp', 100, 100);
    const project: Project = { ...createEmptyProject(), floors: [roomFloor([lamp, off]), roomFloor([upper], 300)] };
    const halos = lampHalos(project);
    expect(halos).toHaveLength(2);
    expect(halos[0]!.position.x).toBeCloseTo(1);
    expect(halos[0]!.position.y).toBeCloseTo(1.5);
    expect(halos[1]!.position.y).toBeCloseTo(4.5);
    for (const halo of halos) {
      expect(halo.size).toBeGreaterThan(0.3);
      expect(halo.size).toBeLessThanOrEqual(1.4);
      expect(halo.strength).toBeLessThanOrEqual(1);
    }
  });
});
