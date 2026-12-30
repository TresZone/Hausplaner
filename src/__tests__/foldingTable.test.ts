import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findCatalogItem, UNKNOWN_ITEM } from '../catalog/catalog';
import { foldPart, foldParts } from '../catalog/folding';
import { wallTable } from '../catalog/items/kitchen';
import { objectItem } from '../catalog/objectItem';
import { createPlacedObject } from '../catalog/placement';
import type { Part } from '../catalog/types';
import { type EditorServices, placeCatalogItem, setFolded } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { parseProject, serializeProject } from '../io/projectJson';
import { updateObjects } from '../model/commands';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { MODEL_VERSION, type PlacedObject, type Project } from '../model/types';
import { FOLD_RIG, type FoldRigData, FurnitureLibrary, OBJECT_IDS, applyFold } from '../viewer3d/furniture';
import { DoorStates } from '../viewer3d/walk/doors';
import { FoldStates, foldableObstacles, targetFoldable } from '../viewer3d/walk/folding';
import { type WalkStatus, WalkMode } from '../viewer3d/walk/WalkMode';
import { buildWorld, isFree } from '../viewer3d/walk/physics';

const services = (project: Project = createEmptyProject()): EditorServices => ({
  project: new ProjectStore(project),
  editor: new EditorStore(project.floors[0]!.id),
});
const objectsOf = (s: EditorServices) => s.project.project.floors[0]!.objects;

/** Bounds of parts in item coordinates (cm): x, y (depth), z (height). */
function partBounds(parts: readonly Part[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const part of parts) {
    const pitch = ((part.pitch ?? 0) * Math.PI) / 180;
    const halfD = (Math.abs(Math.cos(pitch)) * part.d + Math.abs(Math.sin(pitch)) * part.h) / 2;
    const halfH = (Math.abs(Math.cos(pitch)) * part.h + Math.abs(Math.sin(pitch)) * part.d) / 2;
    // Quarter turns about the vertical axis only (hinge knuckles)
    const turned = Math.abs(Math.round((part.rotation ?? 0) / 90)) % 2 === 1;
    const half = new THREE.Vector3(turned ? halfD : part.w / 2, turned ? part.w / 2 : halfD, halfH);
    const center = new THREE.Vector3(part.x, part.y, part.z + part.h / 2);
    box.expandByPoint(center.clone().sub(half));
    box.expandByPoint(center.clone().add(half));
  }
  return box;
}

describe('one folding table (Klapptisch)', () => {
  it('is one catalog item that can fold; the separate folded item is gone', () => {
    const table = findCatalogItem('wall-table');
    expect(table.name).toBe('Klapptisch');
    expect(table.foldable).toBe(true);
    expect(findCatalogItem('wall-table-folded')).toBe(UNKNOWN_ITEM);
    // The open parts carry their hinges, so the 3D view can fold them
    expect(table.parts.filter((part) => part.fold).length).toBeGreaterThanOrEqual(3);
  });

  it('folds up and down with the panel button, keeps place, size and turn, and undoes it', () => {
    const s = services();
    const placed = placeCatalogItem(s, 'wall-table', { x: 100, y: 200 });
    const floor = s.project.project.floors[0]!;
    s.project.execute(updateObjects(floor, new Map([[placed.id, { scale: { x: 1.5, y: 80 / 60, z: 1 }, rotation: 90 }]])));
    setFolded(s, [placed.id], true);
    const after = objectsOf(s)[0]!;
    expect(after).toMatchObject({ catalogId: 'wall-table', folded: true, position: placed.position, rotation: 90, scale: { x: 1.5, y: 80 / 60, z: 1 } });
    expect(s.project.get().undoLabel).toBe('Zuklappen');
    // The plan symbol and walking use the folded parts
    expect(objectItem(after).id).toContain('~folded');
    setFolded(s, [placed.id], false);
    expect(objectsOf(s)[0]!.folded).toBeUndefined();
    s.project.undo();
    expect(objectsOf(s)[0]!.folded).toBe(true);
    // Other furniture cannot fold
    const chair = placeCatalogItem(s, 'chair', { x: 300, y: 200 });
    setFolded(s, [chair.id], true);
    expect(objectsOf(s).find((object) => object.id === chair.id)?.folded).toBeUndefined();
  });

  it('saves the folded state and turns the old folded item of format 16 into the folding table', () => {
    expect(MODEL_VERSION).toBeGreaterThanOrEqual(17);
    const s = services();
    const placed = placeCatalogItem(s, 'wall-table', { x: 0, y: 0 });
    setFolded(s, [placed.id], true);
    expect(parseProject(serializeProject(s.project.project)).floors[0]!.objects[0]!.folded).toBe(true);

    const data = JSON.parse(serializeProject(createEmptyProject()));
    data.version = 16;
    data.floors[0].objects = [
      { id: 'a', catalogId: 'wall-table-folded', position: { x: 0, y: 0 }, scale: { x: 1.5, y: 1, z: 1 } },
      { id: 'b', catalogId: 'wall-table', position: { x: 200, y: 0 } },
      { id: 'c', catalogId: 'chair', position: { x: 400, y: 0 }, folded: true },
    ];
    const [a, b, c] = parseProject(JSON.stringify(data)).floors[0]!.objects;
    expect(a).toMatchObject({ catalogId: 'wall-table', folded: true, scale: { x: 1.5, y: 1, z: 1 } });
    expect(b!.folded).toBeUndefined();
    expect(c!.folded).toBeUndefined();
  });
});

describe('folding table geometry', () => {
  it('has a leg at the front when open and hangs flat at the wall when folded', () => {
    for (const size of [{ width: 80, depth: 60, height: 75 }, { width: 140, depth: 70, height: 75 }]) {
      const open = wallTable(size);
      const top = open.find((part) => part.w === size.width && part.h === 3)!;
      expect(top.z + top.h).toBeCloseTo(size.height);
      expect(top.y + top.d / 2).toBeCloseTo(size.depth / 2);
      const leg = open.find((part) => part.shape === 'cylinder' && part.h > 50)!;
      expect(leg.y).toBeGreaterThan(size.depth / 2 - 15);
      const folded = wallTable({ ...size, folded: true });
      for (const part of folded) {
        expect(part.fold).toBeUndefined();
        // Close to the wall, above the floor, nothing behind the wall
        expect(part.y + part.d / 2).toBeLessThan(-size.depth / 2 + 10);
        expect(part.y - part.d / 2).toBeGreaterThanOrEqual(-size.depth / 2 - 0.01);
        expect(part.z).toBeGreaterThanOrEqual(-0.01);
      }
    }
  });

  it('folds the leg first, then the top, without going through the wall or the floor', () => {
    for (const size of [{ width: 80, depth: 60, height: 75 }, { width: 120, depth: 80, height: 90 }]) {
      const open = wallTable(size);
      const top = open.find((part) => part.h === 3 && part.fold)!;
      // Half way through the leg's part, the top has not moved yet
      expect(foldPart(top, 0.2)).toMatchObject({ y: top.y, z: top.z });
      for (let t = 0; t <= 1.0001; t += 0.05) {
        const bounds = partBounds(foldParts(open, t));
        expect(bounds.min.y, `t = ${t}`).toBeGreaterThanOrEqual(-size.depth / 2 - 0.5);
        expect(bounds.min.z, `t = ${t}`).toBeGreaterThanOrEqual(-0.5);
      }
    }
  });

  it('stops a deep top before it hits the floor', () => {
    const folded = wallTable({ width: 100, depth: 100, height: 75, folded: true });
    const bounds = partBounds(folded);
    expect(bounds.min.z).toBeGreaterThan(0);
    expect(bounds.max.y).toBeLessThan(50);
  });

  it('folds parts about their hinges, telescoping the leg', () => {
    const part: Part = {
      shape: 'box', x: 0, y: 10, z: 50, w: 20, d: 20, h: 2, color: '#ffffff',
      fold: { hinges: [{ y: 0, z: 50, angle: 90 }] },
    };
    expect(foldPart(part, 0)).toMatchObject({ y: 10, z: 50, d: 20, h: 2 });
    // Folded down: hangs below the hinge, 2 cm deep, 20 cm high
    const down = foldPart(part, 1);
    expect(down.y).toBeCloseTo(1);
    expect(down.z).toBeCloseTo(30);
    expect([down.d, down.h]).toEqual([2, 20]);
    expect(down.fold).toBeUndefined();
    const leg: Part = { shape: 'cylinder', x: 0, y: 0, z: 0, w: 4, d: 4, h: 40, color: '#ffffff', fold: { hinges: [{ y: 0, z: 40, angle: 180 }], shrink: 0.5 } };
    const up = foldPart(leg, 1);
    expect(up.h).toBeCloseTo(20);
    expect(up.z).toBeCloseTo(40);
    expect(foldParts([leg, { ...part, fold: undefined }], 1)[1]).toMatchObject({ y: 10, z: 50 });
  });
});

describe('folding table in 3D', () => {
  const tableScene = (object: PlacedObject) => {
    const library = new FurnitureLibrary();
    const group = library.build([object], new Set());
    const scene = new THREE.Scene();
    scene.add(group);
    scene.updateMatrixWorld(true);
    let rig: { object: THREE.Object3D; data: FoldRigData } | null = null;
    group.traverse((node) => {
      if (node.userData[FOLD_RIG]) rig = { object: node, data: node.userData[FOLD_RIG] as FoldRigData };
    });
    return { scene, rig: rig as unknown as { object: THREE.Object3D; data: FoldRigData } };
  };
  const meshBounds = (root: THREE.Object3D) => {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    root.traverse((node) => node instanceof THREE.Mesh && box.expandByObject(node));
    return box;
  };
  /** Plan bounds of an item's parts (cm) turned into world meters for an unturned object at the origin. */
  const worldBounds = (parts: readonly Part[]) => {
    const b = partBounds(parts);
    return new THREE.Box3(new THREE.Vector3(b.min.x / 100, b.min.z / 100, b.min.y / 100), new THREE.Vector3(b.max.x / 100, b.max.z / 100, b.max.y / 100));
  };

  it('is a model of its own with hinges that folds to exactly the folded parts', () => {
    const object = { ...createPlacedObject(findCatalogItem('wall-table'), { x: 0, y: 0 }), scale: { x: 1.25, y: 1, z: 1 } };
    const { rig } = tableScene(object);
    expect(rig.data.id).toBe(object.id);
    expect(rig.data.folded).toBe(false);
    expect(rig.data.pivots.length).toBeGreaterThanOrEqual(3);
    // Picking works on its plain meshes
    rig.object.traverse((node) => node instanceof THREE.Mesh && expect(node.userData[OBJECT_IDS]).toEqual([object.id]));
    const size = { width: 100, depth: 60, height: 75 };
    const close = (a: THREE.Box3, b: THREE.Box3) => {
      for (const key of ['x', 'y', 'z'] as const) {
        expect(a.min[key]).toBeCloseTo(b.min[key], 2);
        expect(a.max[key]).toBeCloseTo(b.max[key], 2);
      }
    };
    close(meshBounds(rig.object), worldBounds(wallTable(size)));
    applyFold(rig.data, 1);
    close(meshBounds(rig.object), worldBounds(wallTable({ ...size, folded: true })));
    applyFold(rig.data, 0.5);
    close(meshBounds(rig.object), worldBounds(foldParts(wallTable(size), 0.5)));
  });

  it('starts folded when it is stored folded', () => {
    const object = { ...createPlacedObject(findCatalogItem('wall-table'), { x: 0, y: 0 }), folded: true };
    const { rig } = tableScene(object);
    expect(rig.data.folded).toBe(true);
    expect(meshBounds(rig.object).max.y).toBeLessThan(0.75);
    expect(meshBounds(rig.object).max.z).toBeLessThan(-0.2);
  });
});

describe('folding the table while walking and in VR', () => {
  it('starts as stored, folds smoothly, follows the panel and keeps a fold for a try', () => {
    const states = new FoldStates();
    states.sync('t', false);
    expect(states.share('t')).toBe(0);
    states.toggle('t');
    expect(states.isFolded('t')).toBe(true);
    states.step(0.3);
    expect(states.share('t')).toBeGreaterThan(0);
    expect(states.share('t')).toBeLessThan(1);
    expect(states.moving).toBe(true);
    states.step(2);
    expect(states.share('t')).toBe(1);
    // The plan did not change: the fold for a try stays
    states.sync('t', false);
    expect(states.isFolded('t')).toBe(true);
    // The panel folds it up and opens it again: the table follows
    states.sync('t', true);
    states.sync('t', false);
    expect(states.isFolded('t')).toBe(false);
    // A new table starts as stored, without moving
    states.sync('u', true);
    expect(states.share('u')).toBe(1);
  });

  it('can be pointed at from the front and blocks the way open, but not folded', () => {
    const project = createEmptyProject();
    const floor = project.floors[0]!;
    // A table against a wall at y = 0, its front edge 60 cm into the room
    const table = { ...createPlacedObject(findCatalogItem('wall-table'), { x: 0, y: 30 }), id: 'table' };
    const withTable: Project = { ...project, floors: [{ ...floor, objects: [table] }] };
    const world = buildWorld(withTable);
    expect(world.foldables).toHaveLength(1);
    // Not among the fixed obstacles: it blocks the way as it is at the moment
    const underTop = { x: 0, y: 0.45 };
    expect(isFree(underTop, world.obstacles)).toBe(true);
    const states = new FoldStates();
    states.sync('table', false);
    expect(isFree(underTop, [...world.obstacles, ...foldableObstacles(world.foldables!, states)])).toBe(false);
    // Standing 1 m in front, looking at it (towards −y)
    expect(targetFoldable(world.foldables!, states, { x: 0, y: 1.6 }, 0, 0)?.id).toBe('table');
    // Looking away, or too far away: not meant
    expect(targetFoldable(world.foldables!, states, { x: 0, y: 1.6 }, 0, Math.PI)).toBeNull();
    expect(targetFoldable(world.foldables!, states, { x: 0, y: 3 }, 0, 0)).toBeNull();
    states.toggle('table');
    states.step(2);
    expect(isFree(underTop, [...world.obstacles, ...foldableObstacles(world.foldables!, states)])).toBe(true);
    // Folded, it is still within reach from where the player stands
    expect(targetFoldable(world.foldables!, states, { x: 0, y: 1.6 }, 0, 0)?.id).toBe('table');
  });
});

describe('folding the table with F or the button while walking', () => {
  type Listener = (event: unknown) => void;
  let listeners: Map<string, Listener[]>;
  beforeEach(() => {
    listeners = new Map();
    const add = (type: string, listener: Listener) => listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    vi.stubGlobal('window', { addEventListener: add, removeEventListener: () => undefined });
    vi.stubGlobal('document', { addEventListener: () => undefined, removeEventListener: () => undefined, visibilityState: 'visible' });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows the table in front, folds it with F and says it is folded now', () => {
    const events = { addEventListener: () => undefined, removeEventListener: () => undefined };
    const element = { ...events, ownerDocument: { ...events, pointerLockElement: null }, requestPointerLock: () => undefined } as unknown as HTMLElement;
    const project = createEmptyProject();
    const floor = { ...project.floors[0]!, objects: [{ ...createPlacedObject(findCatalogItem('wall-table'), { x: 0, y: 30 }), id: 'table' }] };
    const withTable: Project = { ...project, floors: [floor] };
    let status: WalkStatus | null = null;
    const folds = new FoldStates();
    folds.sync('table', false);
    const walk = new WalkMode(new THREE.PerspectiveCamera(60, 1.5, 0.05, 500), element, (next) => (status = next), new DoorStates(), folds);
    // Standing 1 m in front of the table, looking at it
    walk.start(withTable, floor, true, { projectId: withTable.id, floorId: floor.id, position: { x: 0, y: 1.6 }, feet: 0, yaw: 0, pitch: 0 });
    walk.update(1 / 60);
    const shown = () => status!.actions!.map((action) => action.label);
    expect(shown()).toEqual(['Tisch zuklappen']);
    (listeners.get('keydown') ?? []).forEach((listener) => listener({ code: 'KeyF', key: 'f', repeat: false, target: null, preventDefault: vi.fn() }));
    expect(folds.isFolded('table')).toBe(true);
    expect(shown()).toEqual(['Tisch aufklappen']);
    // The touch button does the same
    walk.act(status!.actions![0]!.id);
    expect(folds.isFolded('table')).toBe(false);
    walk.stop();
    expect(shown()).toEqual([]);
  });
});
