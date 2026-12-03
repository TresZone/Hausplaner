import { partBounds } from '../catalog/shapes';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CATALOG, CATEGORIES, findCatalogItem, UNKNOWN_ITEM } from '../catalog/catalog';
import { createPlacedObject, objectContains, objectCorners, snapObject } from '../catalog/placement';
import { parseProject, serializeProject } from '../io/projectJson';
import { addObjects, deleteItems, updateObjects } from '../model/commands';
import { createEmptyProject, createSampleFloor, createSampleFurniture, createWall } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { FurnitureLibrary, OBJECT_IDS } from '../viewer3d/furniture';
import { buildObstacles, moveWithCollisions } from '../viewer3d/walk/physics';

const item = (id: string) => findCatalogItem(id);
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe('catalog', () => {
  it('has items in every category and unique ids', () => {
    for (const category of CATEGORIES) {
      expect(CATALOG.some((entry) => entry.category === category.id)).toBe(true);
    }
    expect(new Set(CATALOG.map((entry) => entry.id)).size).toBe(CATALOG.length);
  });

  it('keeps every part inside the item size', () => {
    for (const entry of CATALOG) {
      for (const part of entry.parts) {
        const label = `${entry.id}: ${JSON.stringify(part)}`;
        const { min, max } = partBounds(part);
        expect(Math.max(-min[0], max[0]), label).toBeLessThanOrEqual(entry.width / 2 + 0.05);
        expect(Math.max(-min[1], max[1]), label).toBeLessThanOrEqual(entry.depth / 2 + 0.05);
        expect(min[2], label).toBeGreaterThanOrEqual(-0.05);
        expect(max[2], label).toBeLessThanOrEqual(entry.height + 0.05);
      }
    }
  });

  it('knows every item used in the example house', () => {
    for (const object of createSampleFurniture()) expect(findCatalogItem(object.catalogId)).not.toBe(UNKNOWN_ITEM);
  });
});

describe('placement', () => {
  it('computes the rotated footprint', () => {
    const bed = { ...createPlacedObject(item('single-bed'), { x: 100, y: 100 }), rotation: 90 };
    // 90 x 205 cm turned by 90°: 205 cm along x, 90 cm along y
    const xs = objectCorners(bed).map((p) => p.x);
    const ys = objectCorners(bed).map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(205);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(90);
    expect(objectContains(bed, { x: 190, y: 100 })).toBe(true);
    expect(objectContains(bed, { x: 100, y: 160 })).toBe(false);
  });

  it('turns a sofa with its back to a nearby wall and puts it flush against it', () => {
    // Vertical wall at x = 0, room on the right side
    const wall = createWall({ x: 0, y: -300 }, { x: 0, y: 300 }, { thickness: 24 });
    const sofa = createPlacedObject(item('sofa-3'), { x: 0, y: 0 });
    const placement = snapObject(sofa, { x: 70, y: 13 }, { enabled: true, gridSize: 10, wallTolerance: 30, walls: [wall] });
    expect(placement.wallId).toBe(wall.id);
    expect(placement.rotation).toBe(270); // front faces +x, into the room
    near(placement.position, { x: 12 + 46, y: 10 });
  });

  it('snaps other furniture to the grid only', () => {
    const wall = createWall({ x: 0, y: -300 }, { x: 0, y: 300 });
    const table = createPlacedObject(item('dining-table'), { x: 0, y: 0 });
    const placement = snapObject(table, { x: 63, y: 17 }, { enabled: true, gridSize: 10, wallTolerance: 30, walls: [wall] });
    expect(placement).toEqual({ position: { x: 60, y: 20 }, rotation: 0, wallId: null });
  });
});

describe('furniture commands and file format', () => {
  it('adds, changes, deletes and undoes furniture', () => {
    const store = new ProjectStore(createEmptyProject());
    const floor = () => store.project.floors[0]!;
    const chair = createPlacedObject(item('chair'), { x: 0, y: 0 });
    store.execute(addObjects(floor(), [chair]));
    store.execute(updateObjects(floor(), new Map([[chair.id, { rotation: 90 }]])));
    expect(floor().objects[0]?.rotation).toBe(90);
    store.execute(deleteItems(floor(), [chair.id]));
    expect(floor().objects).toHaveLength(0);
    store.undo();
    store.undo();
    expect(floor().objects[0]?.rotation).toBe(0);
    store.undo();
    expect(floor().objects).toHaveLength(0);
  });

  it('saves and loads furniture and skips broken entries', () => {
    const project = createEmptyProject();
    const floor = createSampleFloor(project.floors[0]!);
    const text = serializeProject({ ...project, floors: [floor] });
    expect(parseProject(text).floors[0]?.objects).toEqual(floor.objects);

    const data = JSON.parse(text);
    data.floors[0].objects.push({ id: 'broken' }, { catalogId: 'chair', position: { x: 1, y: 2 }, scale: { x: -1 } });
    const loaded = parseProject(JSON.stringify(data)).floors[0]!;
    expect(loaded.objects).toHaveLength(floor.objects.length + 1);
    expect(loaded.objects.at(-1)?.scale).toEqual({ x: 1, y: 1, z: 1 });
  });
});

describe('furniture in 3D and walking', () => {
  it('draws furniture with one instanced mesh per item and material', () => {
    const library = new FurnitureLibrary();
    const objects = [0, 1, 2].map((i) => createPlacedObject(item('chair'), { x: i * 60, y: 0 }));
    const group = library.build(objects, new Set([objects[0]!.id]));
    const meshes = group.children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh);
    expect(meshes.length).toBeGreaterThan(0);
    for (const mesh of meshes) {
      expect(mesh.count).toBe(3);
      expect(mesh.userData[OBJECT_IDS]).toEqual(objects.map((o) => o.id));
    }
    expect(group.children.some((child) => child instanceof THREE.LineSegments)).toBe(true); // selection box
    library.dispose();
  });

  it('blocks the player at furniture but not at a rug', () => {
    const floor = createEmptyProject().floors[0]!;
    const sofa = { ...createPlacedObject(item('sofa-3'), { x: 0, y: 0 }) };
    const rug = { ...createPlacedObject(item('rug'), { x: 0, y: 0 }) };
    const walk = (objects: typeof floor.objects) =>
      moveWithCollisions({ x: 0, y: -1.5 }, { x: 0, y: 3 }, 0, buildObstacles({ ...floor, objects }));
    expect(walk([sofa]).y).toBeLessThan(-0.46);
    expect(walk([rug]).y).toBeCloseTo(1.5, 5);
  });
});
