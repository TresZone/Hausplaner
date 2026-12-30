import { describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { DEFAULT_HOUSE_NUMBER, houseNumberText } from '../catalog/items/exterior';
import { objectItem } from '../catalog/objectItem';
import { createPlacedObject, objectSize } from '../catalog/placement';
import { addLineObjects, type EditorServices, placeCatalogItem, setObjectProperties, toggleRoomSpots } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { fitEntranceSteps, houseAboveGround, setHouseAboveGround } from '../editor2d/plotActions';
import { parseProject, serializeProject } from '../io/projectJson';
import { createEmptyProject, createOpening, createWall } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { spotsInRoom } from '../model/roomSpots';
import { detectRooms, reconcileRooms } from '../model/rooms';
import { ceilingUnderside } from '../model/stairs';
import type { Floor, Opening, Project, Wall } from '../model/types';
import { pointInPolygon } from '../utils/geometry';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { numeralModels } from '../viewer3d/houseNumber';
import { createMaterials } from '../viewer3d/materials';
import { type FloorLayout, type SceneContext, buildFloor } from '../viewer3d/sceneBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { trimGeometry } from '../viewer3d/trim';
import { buildDoors, buildObstacles, moveWithCollisions } from '../viewer3d/walk/physics';

/** Things modern houses have (format 23): open passages, facade fields, balconies, blinds, cellars … */

function context(): SceneContext {
  const textures = new TextureCache();
  return { materials: createMaterials(), surfaces: new SurfaceMaterials(textures), furniture: new FurnitureLibrary(), mode: 'planning', maxLamps: 0, lampsOn: false };
}
const build = (floor: Floor, layout?: FloorLayout) => buildFloor(floor, new Set(), context(), layout);

/** Two rooms side by side (6 × 4 m), a wall in between at x = 300. */
function twoRooms(opening?: Partial<Opening>): Floor {
  const outer = { thickness: 30, height: 250 };
  const corner = [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 400 }, { x: 0, y: 400 }];
  const walls: Wall[] = corner.map((start, i) => createWall(start, corner[(i + 1) % 4]!, outer));
  const middle = createWall({ x: 300, y: 0 }, { x: 300, y: 400 }, { thickness: 12, height: 250 });
  walls.push(middle);
  const openings = opening ? [{ ...createOpening('door', middle.id, 200, { width: 120, height: 210, sillHeight: 0 }), ...opening }] : [];
  return { ...createEmptyProject().floors[0]!, walls, openings, rooms: reconcileRooms([], detectRooms(walls)) };
}
const projectWith = (floor: Floor): Project => ({ ...createEmptyProject(), floors: [floor] });
const servicesFor = (floor: Floor): EditorServices => ({ project: new ProjectStore(projectWith(floor)), editor: new EditorStore(floor.id) });
const floorOf = (services: EditorServices): Floor => services.project.project.floors[0]!;
const reload = (floor: Floor): Floor => parseProject(serializeProject(projectWith(floor))).floors[0]!;

describe('open passages', () => {
  it('are saved, keep both rooms and never get a door leaf', () => {
    const floor = reload(twoRooms({ doorStyle: 'passage' }));
    expect(floor.openings[0]!.doorStyle).toBe('passage');
    expect(floor.rooms).toHaveLength(2);
    const names: string[] = [];
    build(floor).traverse((object) => names.push(object.name));
    expect(names.filter((name) => /^door:|door-frames|door-pivot/.test(name))).toEqual([]);
  });

  it('can be walked through and have nothing to open', () => {
    const floor = twoRooms({ doorStyle: 'passage' });
    expect(buildDoors(floor)).toEqual([]);
    const end = moveWithCollisions({ x: 2, y: 2 }, { x: 2, y: 0 }, 0, buildObstacles(floor));
    expect(end.x).toBeCloseTo(4, 1);
  });

  it('let the skirting run right up to the edge', () => {
    const strip = (style: Opening['doorStyle']) => {
      const geometry = trimGeometry(twoRooms({ doorStyle: style }))!;
      const position = geometry.getAttribute('position');
      let edge = 0;
      for (let i = 0; i < position.count; i++) {
        // Along the wall in the middle, before the opening (z 1.4 m)
        if (Math.abs(position.getX(i) - 3) < 0.09 && position.getZ(i) < 2) edge = Math.max(edge, position.getZ(i));
      }
      return edge;
    };
    expect(strip('passage')).toBeCloseTo(1.4, 3);
    expect(strip('flat')).toBeCloseTo(1.35, 3);
  });
});

describe('recessed spots and built-in fireplaces', () => {
  it('sit in the ceiling and reach up to it when placed', () => {
    const services = servicesFor(twoRooms());
    const ceiling = ceilingUnderside(floorOf(services));
    const spot = placeCatalogItem(services, 'downlight', { x: 100, y: 100 });
    expect(spot.elevation + objectSize(spot).height).toBeCloseTo(ceiling, 3);
    const fireplace = placeCatalogItem(services, 'fireplace-wall', { x: 100, y: 60 });
    expect(fireplace.elevation).toBe(0);
    expect(objectSize(fireplace).height).toBeCloseTo(ceiling, 3);
  });

  it('are spread over a room and removed again with one switch, each in one undo step', () => {
    const services = servicesFor(twoRooms());
    const room = floorOf(services).rooms[0]!;
    toggleRoomSpots(services, room.id);
    const rows = spotsInRoom(floorOf(services), room);
    expect(rows.length).toBeGreaterThan(1);
    // Every single spot is inside this room
    for (const row of rows) {
      const { width } = objectSize(row);
      const along = row.rotation % 180 === 0 ? { x: width / 2, y: 0 } : { x: 0, y: width / 2 };
      for (const sign of [-0.95, 0.95]) {
        expect(pointInPolygon({ x: row.position.x + sign * along.x, y: row.position.y + sign * along.y }, room.polygon)).toBe(true);
      }
    }
    toggleRoomSpots(services, room.id);
    expect(floorOf(services).objects).toHaveLength(0);
    services.project.undo();
    services.project.undo();
    expect(floorOf(services).objects).toHaveLength(0);
  });
});

describe('outside of the house', () => {
  it('writes the house number with its own digits, also after saving', () => {
    const number = { ...createPlacedObject(findCatalogItem('house-number'), { x: 300, y: 416 }), label: '12a' };
    const loaded = reload({ ...twoRooms(), objects: [number] }).objects[0]!;
    expect(loaded.label).toBe('12a');
    const one = objectItem({ ...number, label: '1' });
    expect(objectItem(loaded).width).toBeGreaterThan(one.width);
    expect(numeralModels(objectItem(loaded))).not.toBeNull();
    expect(houseNumberText('  12 A! ')).toBe('12a');
    expect(houseNumberText('')).toBe(DEFAULT_HOUSE_NUMBER);
  });

  it('keeps an awning at the wall when it is pulled out', () => {
    const services = servicesFor(twoRooms());
    const awning = placeCatalogItem(services, 'awning', { x: 300, y: 500 });
    const back = awning.position.y - objectSize(awning).depth / 2;
    setObjectProperties(services, [awning.id], { depth: 60 });
    const pulledIn = floorOf(services).objects[0]!;
    expect(objectSize(pulledIn).depth).toBeCloseTo(60);
    expect(pulledIn.position.y - 30).toBeCloseTo(back);
  });

  it('fits the entrance steps between ground and door, and one can walk up them', () => {
    const services = servicesFor(twoRooms());
    setHouseAboveGround(services, 51);
    expect(houseAboveGround(services)).toBe(51);
    const steps = placeCatalogItem(services, 'entrance-steps', { x: 300, y: 475 });
    fitEntranceSteps(services, [steps.id]);
    const fitted = floorOf(services).objects[0]!;
    expect(objectSize(fitted).height).toBeCloseTo(51);
    expect(fitted.elevation).toBeCloseTo(-51);
    const treads = buildObstacles(floorOf(services)).filter((obstacle) => obstacle.walkable);
    const tops = [...new Set(treads.map((tread) => Math.round(tread.top * 100)))].sort((a, b) => a - b);
    expect(tops).toEqual([-34, -17, 0]);
  });

  it('draws fences and garden walls along a line, one long piece per side', () => {
    const services = servicesFor(twoRooms());
    services.editor.set({ lineItemId: 'fence-mesh' });
    addLineObjects(services, [{ x: -300, y: 900 }, { x: 700, y: 900 }, { x: 700, y: 1500 }]);
    const fences = floorOf(services).objects;
    expect(fences.map((fence) => fence.catalogId)).toEqual(['fence-mesh', 'fence-mesh']);
    expect(Math.round(objectSize(fences[0]!).width / 100)).toBe(10);
  });
});
