import { describe, expect, it } from 'vitest';
import { CATALOG, CATEGORIES, findCatalogItem, itemsInCategory } from '../catalog/catalog';
import { fittedVariant, objectItem } from '../catalog/objectItem';
import { createPlacedObject, objectSize } from '../catalog/placement';
import { addLineObjects, hedgeObjects, type EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import type { PlacedObject, Project } from '../model/types';
import { buildSeats, SEAT_REACH, targetSeat } from '../viewer3d/walk/seats';

const services = (project: Project): EditorServices => ({ project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) });

const withObjects = (objects: PlacedObject[]): Project => {
  const empty = createEmptyProject('Test', 'offline');
  return { ...empty, floors: [{ ...empty.floors[0]!, objects }] };
};

/** Real extent (cm) of the parts of a placed object along x, after scaling them back. */
function realWidths(object: PlacedObject): number[] {
  return objectItem(object).parts.map((part) => part.w * object.scale.x);
}

describe('new furniture (package 4)', () => {
  it('has the new items in their categories, with unique ids', () => {
    const ids = CATALOG.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(CATEGORIES.map((category) => category.id)).toContain('utility');
    const utility = itemsInCategory('utility').map((item) => item.id);
    for (const id of ['inverter', 'home-battery', 'meter-cabinet', 'heat-pump', 'robot-vacuum', 'drying-rack']) {
      expect(utility).toContain(id);
    }
    expect(itemsInCategory('stairs').map((item) => item.id)).toContain('attic-ladder');
    for (const id of ['fridge-side-by-side', 'cooktop-induction', 'cooktop-downdraft', 'kitchen-island-flush', 'wall-cabinet-glass']) {
      expect(findCatalogItem(id).category).toBe('kitchen');
    }
    for (const id of ['lawn-mower', 'robot-mower', 'wheelbarrow', 'garden-tools', 'tool-shed', 'hedge-low', 'privacy-screen']) {
      expect(findCatalogItem(id).category).toBe('outdoor');
    }
    expect(findCatalogItem('shelf-open').category).toBe('living');
  });

  it('builds fitted items at their default size from `fit`', () => {
    for (const item of CATALOG.filter((entry) => entry.fit)) {
      expect(item.fit!({ width: item.width, depth: item.depth, height: item.height })).toEqual(item.parts);
    }
  });
});

describe('items that grow with their size instead of stretching', () => {
  it('gives a longer hedge more bushes of the same size', () => {
    const base = createPlacedObject(findCatalogItem('hedge'), { x: 0, y: 0 });
    const long = { ...base, scale: { x: 3, y: 1, z: 1 } };
    const short = objectItem(base);
    const fitted = objectItem(long);
    expect(fitted.id).toBe('hedge@600x60x150');
    expect(fitted.parts.length).toBeGreaterThan(short.parts.length * 2);
    // The bushes keep their real size: about as wide as at the default size, not three times as wide
    const bush = Math.max(...realWidths(base).slice(1));
    const bushLong = Math.max(...realWidths(long).slice(1));
    expect(Math.abs(bushLong - bush) / bush).toBeLessThan(0.15);
    // The object keeps its size, and every part stays inside it
    expect(objectSize(long, fitted)).toEqual({ width: 600, depth: 60, height: 150 });
    for (const part of fitted.parts) {
      expect(Math.abs(part.x * 3) + (part.w * 3) / 2).toBeLessThanOrEqual(300.01);
    }
  });

  it('shares one variant for objects of the same size and leaves other items alone', () => {
    const shelf = findCatalogItem('shelf-open');
    const a = fittedVariant(shelf, { x: 2, y: 1, z: 1 });
    expect(fittedVariant(shelf, { x: 2, y: 1, z: 1 })).toBe(a);
    expect(fittedVariant(shelf, { x: 1, y: 1, z: 1 })).toBe(shelf);
    // A 160 cm shelf gets a middle wall instead of 3 cm boards stretched to 6 cm walls
    const walls = a.parts.filter((part) => part.h === shelf.height && part.d === shelf.depth);
    expect(walls).toHaveLength(3);
    expect(walls.every((part) => part.w * 2 === 3)).toBe(true);
    const sofa = findCatalogItem('sofa-3');
    expect(objectItem({ catalogId: 'sofa-3', scale: { x: 2, y: 1, z: 1 } })).toBe(sofa);
  });

  it('gives a wider flush kitchen island more drawers and no overhang', () => {
    const island = findCatalogItem('kitchen-island-flush');
    const wide = fittedVariant(island, { x: 2, y: 1, z: 1 });
    const fronts = (parts: typeof island.parts, sx: number) => parts.filter((part) => part.d === 2 && part.w * sx < 70 && part.h > 10);
    expect(fronts(wide.parts, 2).length).toBe(2 * fronts(island.parts, 1).length);
    const top = island.parts[island.parts.length - 1]!;
    expect(top.w).toBe(island.width);
    expect(top.d).toBe(island.depth);
  });
});

describe('drawing hedges with the garden tool', () => {
  it('turns every segment of the line into a hedge along it, closing the corners', () => {
    const hedges = hedgeObjects([
      { x: 0, y: 0 },
      { x: 600, y: 0 },
      { x: 600, y: 400 },
    ]);
    expect(hedges).toHaveLength(2);
    const [first, second] = hedges as [PlacedObject, PlacedObject];
    expect(first.rotation).toBe(0);
    expect(second.rotation).toBe(90);
    // 600 cm plus half the hedge depth past the corner; the open end stops at the point
    expect(objectSize(first).width).toBeCloseTo(630);
    expect(first.position.x).toBeCloseTo(315);
    expect(objectSize(second).width).toBeCloseTo(430);
    expect(second.position.y).toBeCloseTo(185);
  });

  it('closes a ring and skips tiny segments', () => {
    const ring = hedgeObjects(
      [
        { x: 0, y: 0 },
        { x: 400, y: 0 },
        { x: 400, y: 300 },
        { x: 0, y: 300 },
      ],
      true,
    );
    expect(ring).toHaveLength(4);
    expect(ring.map((hedge) => Math.round(objectSize(hedge).width))).toEqual([460, 360, 460, 360]);
    expect(hedgeObjects([{ x: 0, y: 0 }, { x: 5, y: 0 }])).toHaveLength(0);
  });

  it('adds the hedges in one undo step on the ground floor', () => {
    const project = withObjects([]);
    const s = services(project);
    const hedges = addLineObjects(s, [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
      { x: 300, y: 300 },
    ]);
    expect(s.project.project.floors[0]!.objects.map((object) => object.id)).toEqual(hedges.map((hedge) => hedge.id));
    s.project.undo();
    expect(s.project.project.floors[0]!.objects).toHaveLength(0);
  });
});

describe('sitting down while walking', () => {
  it('offers the seats of chairs, sofas and benches, inside their footprint', () => {
    for (const id of ['chair', 'sofa-3', 'sofa-2', 'corner-sofa', 'armchair', 'bench', 'bar-stool', 'office-chair', 'garden-chair', 'garden-bench']) {
      const item = findCatalogItem(id);
      expect(item.seats?.length, id).toBeGreaterThan(0);
      for (const seat of item.seats!) {
        expect(Math.abs(seat.x)).toBeLessThanOrEqual(item.width / 2);
        expect(Math.abs(seat.y)).toBeLessThanOrEqual(item.depth / 2);
        expect(seat.z).toBeLessThanOrEqual(item.height);
      }
    }
    expect(findCatalogItem('sofa-3').seats).toHaveLength(3);
  });

  it('places seats in walk coordinates and looks the way the chair faces', () => {
    const chair = { ...createPlacedObject(findCatalogItem('chair'), { x: 200, y: 100 }), rotation: 90 };
    const [seat] = buildSeats(withObjects([chair]));
    // Turned by 90° clockwise, the chair's front (+y) faces −x: looking along −x is yaw π/2
    expect(seat!.yaw).toBeCloseTo(Math.PI / 2);
    expect(seat!.height).toBeCloseTo(0.49);
    expect(seat!.position.x).toBeCloseTo(1.98);
    expect(seat!.position.y).toBeCloseTo(1);
    // Facing front (rotation 0): looking towards +y is yaw π
    const front = buildSeats(withObjects([createPlacedObject(findCatalogItem('chair'), { x: 0, y: 0 })]));
    expect(Math.abs(front[0]!.yaw)).toBeCloseTo(Math.PI);
  });

  it('chooses the seat in front of the player within reach on the same floor', () => {
    const left = createPlacedObject(findCatalogItem('chair'), { x: -100, y: 0 });
    const right = createPlacedObject(findCatalogItem('chair'), { x: 100, y: 0 });
    const seats = buildSeats(withObjects([left, right]));
    // Standing in the middle and looking right (yaw −π/2 looks along +x)
    expect(targetSeat(seats, { x: 0, y: 0 }, 0, -Math.PI / 2)?.objectId).toBe(right.id);
    expect(targetSeat(seats, { x: 0, y: 0 }, 0, Math.PI / 2)?.objectId).toBe(left.id);
    // Looking away from both: nothing
    expect(targetSeat(seats, { x: 0, y: 0 }, 0, 0)).toBeNull();
    // Too far away, or on another floor
    expect(targetSeat(seats, { x: 1 + SEAT_REACH + 0.2, y: 0 }, 0, Math.PI / 2)).toBeNull();
    expect(targetSeat(seats, { x: 0.5, y: 0 }, 2.8, -Math.PI / 2)).toBeNull();
  });

  it('mirrors the seats of a mirrored corner sofa', () => {
    const sofa = createPlacedObject(findCatalogItem('corner-sofa'), { x: 0, y: 0 });
    const normal = objectItem(sofa).seats!;
    const mirrored = objectItem({ ...sofa, mirrored: true }).seats!;
    expect(mirrored.map((seat) => seat.x)).toEqual(normal.map((seat) => -seat.x));
    expect(mirrored.find((seat) => seat.facing)?.facing).toBe(90);
  });
});
