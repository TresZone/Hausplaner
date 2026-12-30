import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CATALOG, findCatalogItem } from '../catalog/catalog';
import { decorPieces, describePieces, freeDecorPieces } from '../catalog/decoration';
import { createPlacedObject } from '../catalog/placement';
import { projectFileV17 } from '../io/projectFile';
import { parseProjectWithReport, serializeProject } from '../io/projectJson';
import { decorHosts, decorPlaces, floorDecor, setHouseDecor, setObjectDecor, setPlaceDecor } from '../model/decor';
import { createEmptyProject, createWall } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { detectRooms, reconcileRooms } from '../model/rooms';
import { createSampleProject } from '../model/sampleProject';
import type { Floor, PlacedObject, Project } from '../model/types';
import { takeOldDecorSwitch } from '../ui/preferences';
import { FurnitureLibrary, OBJECT_IDS } from '../viewer3d/furniture';
import { sameButDecor } from '../viewer3d/roomLight';

const p = (x: number, y: number) => ({ x, y });
const place = (id: string, catalogId: string, x: number, y: number, extra: Partial<PlacedObject> = {}): PlacedObject => ({
  ...createPlacedObject(findCatalogItem(catalogId), p(x, y)),
  ...extra,
  id,
});

/** Two rooms side by side (dining left, bedroom right) and a table outside. */
function house(): Project {
  const project = createEmptyProject('Test');
  const walls = [
    createWall(p(0, 0), p(1000, 0)),
    createWall(p(1000, 0), p(1000, 500)),
    createWall(p(1000, 500), p(0, 500)),
    createWall(p(0, 500), p(0, 0)),
    createWall(p(500, 0), p(500, 500)),
  ];
  const rooms = reconcileRooms([], detectRooms(walls)).map((room, i) => ({ ...room, id: ['dining', 'bed'][i]!, name: ['Essen', 'Schlafen'][i]! }));
  const objects = [
    place('table', 'dining-table', 250, 250),
    place('board', 'sideboard', 250, 60),
    place('chair', 'chair', 250, 330),
    place('night', 'nightstand', 700, 250),
    place('garden', 'garden-table', 300, 900),
  ];
  return { ...project, floors: [{ ...project.floors[0]!, id: 'eg', walls, rooms, objects }] };
}
const floorOf = (project: Project): Floor => project.floors[0]!;
const decorated = (project: Project) => [...floorDecor(floorOf(project)).keys()].sort();

describe('decoration by room', () => {
  it('lists every room with its furniture and what will stand there, before anything is switched on', () => {
    const places = decorPlaces(floorOf(house()));
    expect(places.map((entry) => entry.name)).toEqual(['Essen', 'Schlafen', 'Draußen']);
    expect(places[0]!.hosts.map((host) => [host.object.id, host.pieces, host.on])).toEqual([
      ['table', '4 Gedecke, Vase', false],
      ['board', 'Vase, Bücher', false],
    ]);
    expect(decorated(house())).toEqual([]);
  });

  it('decorates one room and leaves the others alone', () => {
    const project = setPlaceDecor(floorOf(house()), 'dining', true).apply(house());
    expect(decorated(project)).toEqual(['board', 'table']);
    expect(floorOf(project).rooms.find((room) => room.id === 'dining')!.decor).toBe(true);
    expect(decorated(setPlaceDecor(floorOf(project), 'dining', false).apply(project))).toEqual([]);
  });

  it('decorates the furniture outside without a room', () => {
    const project = setPlaceDecor(floorOf(house()), null, true).apply(house());
    expect(decorated(project)).toEqual(['garden']);
    expect(decorated(setPlaceDecor(floorOf(project), null, false).apply(project))).toEqual([]);
  });

  it('lets a single piece differ from its room until the room is switched again', () => {
    let project = setPlaceDecor(floorOf(house()), 'dining', true).apply(house());
    project = setObjectDecor(floorOf(project), ['board'], false).apply(project);
    expect(decorated(project)).toEqual(['table']);
    // Back to the setting of the room: no exception left behind
    const back = setObjectDecor(floorOf(project), ['board'], true).apply(project);
    expect(floorOf(back).objects.find((object) => object.id === 'board')!.decor).toBeUndefined();
    expect(decorated(setPlaceDecor(floorOf(project), 'dining', true).apply(project))).toEqual(['board', 'table']);
    // One piece in a room that is not decorated
    expect(decorated(setObjectDecor(floorOf(house()), ['night'], true).apply(house()))).toEqual(['night']);
  });

  it('gives new and moved furniture the setting of the room it stands in', () => {
    const project = setPlaceDecor(floorOf(house()), 'dining', true).apply(house());
    const floor = floorOf(project);
    const moved = { ...floor, objects: floor.objects.map((o) => (o.id === 'board' ? { ...o, position: p(750, 60) } : o.id === 'night' ? { ...o, position: p(80, 400) } : o)) };
    expect([...floorDecor(moved).keys()].sort()).toEqual(['night', 'table']);
  });

  it('switches the whole house in one step that can be undone', () => {
    const store = new ProjectStore(house());
    store.execute(setHouseDecor(store.project, true));
    expect(decorated(store.project)).toEqual(['board', 'garden', 'night', 'table']);
    store.undo();
    expect(decorated(store.project)).toEqual([]);
    store.redo();
    store.execute(setHouseDecor(store.project, false));
    expect(decorated(store.project)).toEqual([]);
  });
});

describe('what stands where', () => {
  it('stays on the furniture, at real size, whatever the size of the furniture', () => {
    for (const item of CATALOG) {
      for (const scale of [{ x: 1, y: 1, z: 1 }, { x: 1.6, y: 1.2, z: 1.1 }, { x: 0.7, y: 0.8, z: 0.9 }]) {
        const object = place('x', item.id, 0, 0, { scale });
        for (const { foot, parts, name } of decorPieces(object)) {
          expect(Math.abs(foot.x) + foot.w / 2, `${item.id} ${name}`).toBeLessThanOrEqual((item.width * scale.x) / 2 + 1);
          expect(Math.abs(foot.y) + foot.d / 2, `${item.id} ${name}`).toBeLessThanOrEqual((item.depth * scale.y) / 2 + 1);
          expect(foot.z).toBeLessThanOrEqual(item.height * scale.z + 0.01);
          expect(parts.length).toBeGreaterThan(0);
        }
      }
    }
    const plates = (x: number) => freeDecorPieces(place('t', 'dining-table', 0, 0, { scale: { x, y: 1, z: 1 } }), []).filter((piece) => piece.name === 'Gedeck');
    expect(plates(1)).toHaveLength(4);
    expect(plates(1.5)).toHaveLength(6);
    expect(plates(1.5)[0]!.foot.w).toBe(plates(1)[0]!.foot.w);
  });

  it('leaves room for things the user placed there, and only there', () => {
    const table = place('table', 'dining-table', 0, 0, { rotation: 90 });
    const vase = place('own', 'eucalyptus-vase', 0, 0, { elevation: 75 });
    expect(describePieces(freeDecorPieces(table, [table, vase]))).toBe('4 Gedecke');
    // A lamp above or a rug below takes no room on the table
    expect(describePieces(freeDecorPieces(table, [table, { ...vase, elevation: 160 }, place('rug', 'rug', 0, 0)]))).toBe('4 Gedecke, Vase');
    const tray = place('tray', 'coffee-tray', 0, 0, { elevation: 42, scale: { x: 3, y: 3, z: 1 } });
    const coffee = place('coffee', 'coffee-table', 0, 0);
    expect(freeDecorPieces(coffee, [coffee, tray])).toEqual([]);
  });

  it('decorates the furnished rooms of the example house', () => {
    const { floors } = createSampleProject();
    const on = floors.flatMap((floor) => decorPlaces(floor).filter((entry) => entry.hosts.some((host) => host.model)).map((entry) => entry.name));
    expect(on.sort()).toEqual(['Bad', 'Eltern', 'Wohnen / Essen / Kochen']);
    const names = floors.flatMap((floor) => decorPlaces(floor).map((entry) => entry.name));
    expect(names).toEqual(expect.arrayContaining(['Kind 1', 'Kind 2', 'Arbeiten', 'Draußen', 'Gäste-WC']));
  });
});

describe('decoration in 3D', () => {
  it('belongs to the furniture it stands on and shows in every look', () => {
    const project = setPlaceDecor(floorOf(house()), 'dining', true).apply(house());
    const floor = floorOf(project);
    for (const mode of ['planning', 'realistic'] as const) {
      const library = new FurnitureLibrary();
      library.configure({ mode, textureSize: 64, detailed: false });
      const meshes = (f: Floor) => library.build(f.objects, new Set(), f).children.filter((mesh) => mesh.name.startsWith('furniture:decoration')) as THREE.InstancedMesh[];
      expect(meshes(floorOf(house()))).toHaveLength(0);
      const shown = meshes(floor);
      expect(new Set(shown.flatMap((mesh) => mesh.userData[OBJECT_IDS] as string[]))).toEqual(new Set(['table', 'board']));
      const box = new THREE.Box3();
      for (const mesh of shown.filter((entry) => (entry.userData[OBJECT_IDS] as string[])[0] === 'table')) box.union(mesh.boundingSphere!.getBoundingBox(new THREE.Box3()));
      expect(box.getCenter(new THREE.Vector3()).x).toBeCloseTo(2.5, 0);
      library.dispose();
    }
  });
});

describe('light of the visit', () => {
  it('stays baked when only the decoration changes', () => {
    const plain = floorOf(house());
    const decorated = floorOf(setPlaceDecor(plain, 'dining', true).apply(house()));
    expect(sameButDecor(plain, decorated)).toBe(true);
    const moved = { ...decorated, objects: decorated.objects.map((o, i) => (i ? o : { ...o, position: { x: 1, y: 1 } })) };
    expect(sameButDecor(plain, moved)).toBe(false);
    expect(sameButDecor(plain, { ...decorated, walls: [...decorated.walls] })).toBe(false);
  });
});

describe('decoration in the file (format 22)', () => {
  it('is saved and read again; older plans have none', () => {
    let project = setPlaceDecor(floorOf(house()), 'dining', true).apply(house());
    project = setObjectDecor(floorOf(project), ['board'], false).apply(project);
    const read = parseProjectWithReport(serializeProject(project));
    expect(read.warnings).toEqual([]);
    expect(decorated(read.project)).toEqual(['table']);
    expect(floorOf(read.project).objects.find((object) => object.id === 'board')!.decor).toBe(false);

    const old = { ...JSON.parse(serializeProject(house())), version: 21 };
    const migrated = parseProjectWithReport(JSON.stringify(old));
    expect(migrated.warnings).toEqual([]);
    expect(migrated.project.version).toBeGreaterThanOrEqual(22);
    expect(migrated.project.floors[0]!.objects).toHaveLength(5);
    expect(decorHosts(floorOf(migrated.project)).some((host) => host.on)).toBe(false);
  });

  it('is left out of the copy for the stable version', async () => {
    const project = setHouseDecor(house(), true).apply(house());
    expect(await projectFileV17(project).blob.text()).not.toContain('decor"');
  });
});

describe('the old switch in the settings', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('is taken over once and leaves the other settings alone', () => {
    const stored = new Map([['hausplaner.settings', '{"version":2,"furnished":true,"startTool":"wall"}']]);
    vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) });
    expect(takeOldDecorSwitch()).toBe(true);
    expect(takeOldDecorSwitch()).toBe(false);
    expect(JSON.parse(stored.get('hausplaner.settings')!)).toEqual({ version: 2, startTool: 'wall' });
    stored.set('hausplaner.settings', '{"furnished":false}');
    expect(takeOldDecorSwitch()).toBe(false);
  });
});
