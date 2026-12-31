import { Box3, type BufferGeometry, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { DEFAULT_HOUSE_NUMBER, houseNumberText } from '../catalog/items/exterior';
import { daylightPart } from '../catalog/shades';
import { stackedPanes } from '../catalog/windows';
import { objectItem } from '../catalog/objectItem';
import { createPlacedObject, objectSize } from '../catalog/placement';
import { addCellar, addFloor, addLineObjects, applyShadeEverywhere, changeWallPanels, type EditorServices, endCornerWindow, loadProject, makeCornerWindow, placeCatalogItem, placeFromCatalog, setObjectProperties, setOpeningProperties, setPlinth, setRoomStrip, setFloorHeight, setShade, shiftFloor, removeFloor, toggleRoomSpots } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { fitEntranceSteps, houseAboveGround, setHouseAboveGround } from '../editor2d/plotActions';
import { projectFileV17 } from '../io/projectFile';
import { parseProject, serializeProject } from '../io/projectJson';
import { createSampleProject } from '../model/sampleProject';
import { fixedShadows, floorLamps } from '../viewer3d/lampChoice';
import { floorLivingArea } from '../model/atticPlan';
import { groundFloor, isBuried, lightWells, openGround } from '../model/cellar';
import { CELLAR_WINDOW, createEmptyProject, createOpening, createWall } from '../model/factory';
import { floorRoofSite } from '../model/buildingParts';
import { setRoof } from '../model/projectCommands';
import { roofSurface } from '../model/roofSurface';
import { DEFAULT_SOLAR, solarLayout } from '../model/solar';
import { movePoints } from '../model/commands';
import { canPlaceOpening } from '../model/openings';
import { balconyPosts, ceilingHoles, floorHoles, floorRailings } from '../model/platforms';
import { ProjectStore } from '../model/projectStore';
import { spotsInRoom } from '../model/roomSpots';
import { detectRooms, reconcileRooms, roomAreaSquareMeters } from '../model/rooms';
import { ceilingUnderside, stairwellRailings } from '../model/stairs';
import { MODEL_VERSION } from '../model/types';
import type { Floor, Opening, PlacedObject, Project, Roof, Vec2, Wall } from '../model/types';
import { computeWallOutlines } from '../model/wallOutlines';
import { commonStrip, facadeSpans, panelAt, reversedPanels, roomWallSpans } from '../model/wallPanels';
import { pointInPolygon } from '../utils/geometry';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { buildGutters, roofEaves } from '../viewer3d/gutters';
import { buildLightWells, cutHoles, flatGroundGeometry } from '../viewer3d/groundHoles';
import { buildRoof } from '../viewer3d/roofBuilder';
import { numeralModels } from '../viewer3d/houseNumber';
import { createMaterials } from '../viewer3d/materials';
import { type FloorLayout, type SceneContext, buildFloor } from '../viewer3d/sceneBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { trimGeometry } from '../viewer3d/trim';
import { type WallFace, wallFaces } from '../viewer3d/wallPieces';
import { buildDoors, buildObstacles, buildShades, buildWorld, moveWithCollisions, shadeObstacles, worldGround } from '../viewer3d/walk/physics';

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

describe('wall panels: half-height tiles, plinth and fields in the facade', () => {
  const area = (faces: readonly WallFace[], id?: string) =>
    faces.filter((face) => face.kind !== 'top' && face.panel?.materialId === id && (face.kind === 'left' || face.kind === 'right'))
      .reduce((sum, { corners: [a, b, c] }) => sum + Math.hypot(b.x - a.x, b.y - a.y) * (c.z - b.z), 0);
  const facesOf = (floor: Floor, index: number) =>
    wallFaces(floor.walls[index]!, computeWallOutlines(floor.walls).get(floor.walls[index]!.id)!, floor.openings);

  it('tile a room all around with one switch and spare doors', () => {
    const services = servicesFor(twoRooms({}));
    const room = floorOf(services).rooms[0]!;
    setRoomStrip(services, room.id, { materialId: 'tiles-white', height: 120 });
    const floor = floorOf(services);
    const spans = roomWallSpans(floor, room);
    // Four walls around the room, the long ones only as far as the room reaches
    expect(spans).toHaveLength(4);
    expect(spans.filter((span) => span.from !== undefined || span.to !== undefined)).toHaveLength(2);
    expect(commonStrip(spans)).toEqual({ materialId: 'tiles-white', height: 120 });
    expect(commonStrip(roomWallSpans(floor, floor.rooms[1]!))).toBeNull();
    // The middle wall is 4 m long (up to the wall axes) with a door of 1.2 m
    expect(area(facesOf(floor, 4), 'tiles-white')).toBeCloseTo((400 - 120) * 120, 0);
    setRoomStrip(services, room.id, null);
    expect(floorOf(services).walls.every((wall) => wall.panels === undefined)).toBe(true);
  });

  it('keep a field in the facade on top of the plinth, and survive saving', () => {
    const services = servicesFor(twoRooms());
    const wall = floorOf(services).walls[0]!;
    const outside = facadeSpans(floorOf(services)).find((span) => span.wall.id === wall.id)!.side;
    changeWallPanels(services, wall.id, [{ side: outside, materialId: 'larch-cladding', from: 100, to: 300, bottom: 0, top: 250 }]);
    setPlinth(services, { materialId: 'plaster-grey', height: 30 });
    const loaded = reload(floorOf(services));
    expect(loaded.walls[0]!.panels).toHaveLength(2);
    expect(panelAt(loaded.walls[0]!, outside, 200, 10)?.materialId).toBe('larch-cladding');
    expect(panelAt(loaded.walls[0]!, outside, 400, 10)?.materialId).toBe('plaster-grey');
    expect(area(facesOf(loaded, 0), 'larch-cladding')).toBeCloseTo(200 * 250, 0);
  });

  it('leave out broken entries and stay on their face when a wall is turned round', () => {
    const text = JSON.parse(serializeProject(projectWith(twoRooms())));
    text.floors[0].walls[0].panels = [{ side: 'left' }, { side: 'left', materialId: 'tiles-white', bottom: 100, top: 50 }, { side: 'right', materialId: 'tiles-white', bottom: 0, top: 100, from: 50, to: 90 }];
    const wall = parseProject(JSON.stringify(text)).floors[0]!.walls[0]!;
    expect(wall.panels).toHaveLength(1);
    expect(reversedPanels(wall)).toEqual([{ side: 'left', materialId: 'tiles-white', bottom: 0, top: 100, from: 510, to: 550 }]);
  });

  it('have no skirting in front of tiles', () => {
    const plain = twoRooms();
    const services = servicesFor(plain);
    setRoomStrip(services, plain.rooms[0]!.id, { materialId: 'tiles-white', height: 120 });
    const count = (floor: Floor) => trimGeometry(floor)!.getAttribute('position').count;
    expect(count(floorOf(services))).toBeCloseTo(count(plain) / 2, -2);
  });
});

describe('hip roof, gutters and chimney', () => {
  const HIP: Roof = { kind: 'hip', pitch: 45, overhang: 50, ridge: 'y', gutter: 'zinc' };
  const covering = (floor: Floor) => {
    const textures = new SurfaceMaterials(new TextureCache());
    const roof = buildRoof(floor, floor.roof!, textures, createMaterials().fascia)!;
    return new Box3().setFromObject(roof);
  };

  it('slopes to all four sides, with its ridge along the longer side', () => {
    const floor = reload({ ...twoRooms(), roof: HIP });
    expect(floor.roof).toEqual(HIP);
    // Outer faces: 6.3 × 4.3 m, so the ridge lies 2.15 m above the walls
    const box = covering(floor);
    const thickness = 0.22 * Math.SQRT2;
    expect(box.max.y).toBeCloseTo(2.5 + 2.15 + thickness, 2);
    expect(box.min.y).toBeCloseTo(2.5 - 0.5, 2);
    // In the middle as high as the ridge, one meter in from the short side only one meter up
    expect(roofSurface(floor, { x: 300, y: 200 })!.height).toBeCloseTo(250 + 215 + thickness * 100, 0);
  });

  it('has no rooms under its slope and keeps the solar modules on its long faces', () => {
    const roof: Roof = { ...HIP, solar: { ...DEFAULT_SOLAR, faces: ['a', 'b'] } };
    const floor = { ...twoRooms(), roof: { ...roof, knee: 100 } as Roof };
    expect(reload(floor).roof!.knee).toBeUndefined();
    const gable = solarLayout(floor, { ...roof, kind: 'gable', ridge: 'x' }).count;
    const hip = solarLayout(floor, roof).count;
    expect(hip).toBeGreaterThan(0);
    expect(hip).toBeLessThan(gable);
  });

  it('hangs gutters on every eave and leads the pipes past the floor below', () => {
    const upper: Floor = { ...twoRooms(), id: 'up', elevation: 275, roof: HIP };
    expect(roofEaves(HIP, floorRoofSite(upper, HIP)!)).toHaveLength(4);
    expect(roofEaves({ ...HIP, kind: 'shed' }, floorRoofSite(upper, HIP)!)).toHaveLength(1);
    const alone = new Box3().setFromObject(buildGutters(upper, undefined, [], createMaterials())!);
    expect(alone.min.y).toBeLessThan(-2.75);
    // An annex below one of the pipes: that pipe ends on its roof, the other one still reaches the ground
    expect(buildGutters({ ...upper, roof: { ...HIP, kind: 'flat' } }, undefined, [], createMaterials())).toBeNull();
    expect(buildGutters({ ...upper, roof: { kind: 'gable', pitch: 35, overhang: 50, ridge: 'x' } }, undefined, [], createMaterials())).toBeNull();
  });

  it.each(['gable', 'shed', 'hip'] as const)('leads the pipes of a %s roof below its edge, never through it', (kind) => {
    for (const pitch of [8, 25, 38, 60]) for (const overhang of [0, 8, 30, 50, 90]) {
      const roof: Roof = { kind, pitch, overhang, ridge: 'x', gutter: 'zinc' };
      const floor: Floor = { ...twoRooms(), elevation: 275, roof };
      const { bounds, base } = floorRoofSite(floor, roof)!;
      const fall = Math.tan((pitch * Math.PI) / 180);
      const position = (buildGutters(floor, undefined, [], createMaterials())!.children[0] as Mesh).geometry.getAttribute('position');
      let deepest = -Infinity;
      for (let i = 0; i < position.count; i++) {
        const [a, b] = [i, i % 3 === 2 ? i - 2 : i + 1].map((k) => new Vector3().fromBufferAttribute(position, k).multiplyScalar(100));
        for (let t = 0; t < 1; t += 0.05) {
          const p = a!.clone().lerp(b!, t);
          const out = Math.max(bounds.minY - p.z, p.z - bounds.maxY);
          // Below the overhang: compare with the underside of the roof there
          if (out > 0 && out < overhang && p.x > bounds.minX && p.x < bounds.maxX) deepest = Math.max(deepest, p.y - (base - out * fall));
        }
      }
      expect(deepest, `${pitch}° ${overhang} cm`).toBeLessThan(0);
    }
  });

  it('lets the chimney grow with the roof and keeps modules away from it', () => {
    const services = servicesFor({ ...twoRooms(), roof: { ...HIP, kind: 'gable', ridge: 'x', solar: { ...DEFAULT_SOLAR, faces: ['a', 'b'] } } });
    const before = solarLayout(floorOf(services), floorOf(services).roof!).count;
    const chimney = placeCatalogItem(services, 'chimney', { x: 300, y: 150 });
    const ridge = roofSurface(floorOf(services), { x: 300, y: 200 })!.highest;
    expect(objectSize(chimney).height).toBeCloseTo(ridge + 40, 0);
    expect(solarLayout(floorOf(services), floorOf(services).roof!).count).toBeLessThan(before);
    services.project.execute(setRoof(services.project.project, floorOf(services).id, { ...HIP, pitch: 25 }));
    expect(objectSize(floorOf(services).objects[0]!).height).toBeLessThan(ridge);
    services.project.execute(setRoof(services.project.project, floorOf(services).id, null));
    expect(objectSize(floorOf(services).objects[0]!).height).toBeCloseTo(floorOf(services).height, 0);
  });
});

describe('roller shutters and blinds', () => {
  const windowIn = (floor: Floor, index: number, extra: Partial<Opening> = {}): Opening => ({ ...createOpening('window', floor.walls[index]!.id, 200), ...extra });
  const withOpenings = (...make: ((floor: Floor) => Opening)[]): Floor => {
    const floor = twoRooms();
    return { ...floor, openings: make.map((create) => create(floor)) };
  };

  it('keep the daylight out as far as they are lowered', () => {
    const opening = { ...windowIn(twoRooms(), 0), height: 100, sillHeight: 100 };
    expect(daylightPart(opening)).toEqual({ share: 1, middle: 150 });
    expect(daylightPart({ ...opening, shade: { kind: 'shutter', closed: 50 } })).toEqual({ share: 0.5, middle: 125 });
    expect(daylightPart({ ...opening, shade: { kind: 'shutter', closed: 100 } }).share).toBe(0);
    expect(daylightPart({ ...opening, shade: { kind: 'raffstore', closed: 100 } }).share).toBe(0.25);
  });

  it('hang outside the window, down to where they are lowered', () => {
    const floor = withOpenings((f) => windowIn(f, 0, { shade: { kind: 'shutter', closed: 50 } }));
    const mesh = build(floor).getObjectByName('window-shades:0')!;
    const box = new Box3().setFromObject(mesh);
    // Wall 0 runs along y = 0 with the garden above it
    expect(box.max.z).toBeLessThan(0);
    expect(box.min.z).toBeGreaterThan(-0.15);
    const opening = floor.openings[0]!;
    expect(box.max.y).toBeCloseTo((opening.sillHeight + opening.height) / 100, 2);
    expect(box.min.y).toBeCloseTo(opening.sillHeight / 100, 2);
  });

  it('are copied to every outer window of the house and saved', () => {
    const services = servicesFor(withOpenings(
      (f) => windowIn(f, 0),
      (f) => windowIn(f, 2),
      (f) => ({ ...createOpening('door', f.walls[4]!.id, 200), doorStyle: 'terrace' }),
    ));
    setShade(services, [floorOf(services).openings[0]!.id], { kind: 'raffstore', closed: 70, color: 'grey' });
    applyShadeEverywhere(services, floorOf(services).openings[0]!);
    const openings = reload(floorOf(services)).openings;
    expect(openings[1]!.shade).toEqual({ kind: 'raffstore', closed: 70, color: 'grey' });
    // The glass door between two rooms stays free
    expect(openings[2]!.shade).toBeUndefined();
    setShade(services, [floorOf(services).openings[0]!.id], null);
    expect(reload(floorOf(services)).openings[0]!.shade).toBeUndefined();
  });

  it('close the way through a terrace door', () => {
    const door = (closed: number) => withOpenings((f) => ({ ...createOpening('door', f.walls[0]!.id, 150, { width: 100, height: 210, sillHeight: 0 }), doorStyle: 'terrace', shade: { kind: 'shutter', closed } }));
    const walk = (closed: number) => moveWithCollisions({ x: 1.5, y: 1 }, { x: 0, y: -2 }, 0, [...buildObstacles(door(closed)), ...shadeObstacles(buildShades(door(closed)))]).y;
    expect(walk(0)).toBeCloseTo(-1, 1);
    expect(walk(100)).toBeGreaterThan(0);
  });
});

describe('corner windows and fixed lower panes', () => {
  const start = (): EditorServices => {
    const floor = twoRooms();
    return servicesFor({ ...floor, openings: [{ ...createOpening('window', floor.walls[1]!.id, 300, { width: 120, height: 140, sillHeight: 80 }), frameOutside: 'black' }] });
  };

  it('go round the corner with one tap and leave no wall there', () => {
    const services = start();
    expect(makeCornerWindow(services, floorOf(services).openings[0]!.id)).toBe(true);
    const floor = reload(floorOf(services));
    const [first, second] = floor.openings;
    // From its far edge (2.4 m) to the corner at 4 m
    expect(first).toMatchObject({ corner: 'end', width: 160, offset: 320 });
    expect(second).toMatchObject({ corner: 'start', wallId: floor.walls[2]!.id, height: 140, sillHeight: 80, frameOutside: 'black' });
    expect(canPlaceOpening(floor.walls[1]!, floor.openings, first!, first!.id, floor.walls)).toBe(true);
    expect(canPlaceOpening(floor.walls[1]!, [], { width: 160, offset: 320 }, undefined, floor.walls)).toBe(false);
    // Nothing of the wall stands between the two at window height
    const faces = wallFaces(floor.walls[1]!, computeWallOutlines(floor.walls).get(floor.walls[1]!.id)!, floor.openings);
    const beside = faces.filter((face) => face.kind === 'left' && face.inside.y > 245 && face.inside.z > 80 && face.inside.z < 220);
    expect(beside).toEqual([]);
  });

  it('stay together: height, place and end of the pair', () => {
    const services = start();
    const id = floorOf(services).openings[0]!.id;
    makeCornerWindow(services, id);
    setOpeningProperties(services, [id], { height: 120, width: 200 });
    let [first, second] = floorOf(services).openings;
    expect(first).toMatchObject({ width: 200, offset: 300, height: 120 });
    expect(second!.height).toBe(120);
    // A wall that is moved takes them along
    services.project.execute(movePoints(floorOf(services), [{ from: { x: 600, y: 400 }, to: { x: 600, y: 500 } }, { from: { x: 0, y: 400 }, to: { x: 0, y: 500 } }]));
    [first, second] = floorOf(services).openings;
    expect(first!.offset).toBe(400);
    endCornerWindow(services, id);
    expect(floorOf(services).openings).toHaveLength(1);
    [first] = floorOf(services).openings;
    expect(first!.corner).toBeUndefined();
    expect(canPlaceOpening(floorOf(services).walls[1]!, [], first!, undefined, floorOf(services).walls)).toBe(true);
  });

  it('split a window into a fixed pane and the sashes above', () => {
    const opening = { ...createOpening('window', 'w', 100, { width: 120, height: 215, sillHeight: 0 }), fixedBelow: 90 };
    const [below, above] = stackedPanes(opening);
    expect(below).toMatchObject({ sillHeight: 0, height: 90, windowMode: 'fixed' });
    expect(above).toMatchObject({ id: opening.id, sillHeight: 90, height: 125 });
    expect(stackedPanes({ ...opening, fixedBelow: 200 })).toHaveLength(1);
  });
});

describe('balconies, roof terraces and open voids', () => {
  const wall = (id: string, a: [number, number], b: [number, number]): Wall => ({ id, start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness: 30, height: 250 });
  const box = (w: number, d: number, name: string) => [wall(`${name}1`, [0, 0], [w, 0]), wall(`${name}2`, [w, 0], [w, d]), wall(`${name}3`, [w, d], [0, d]), wall(`${name}4`, [0, d], [0, 0])];
  const put = (catalogId: string, x: number, y: number, extra: Partial<PlacedObject> = {}): PlacedObject => ({ ...createPlacedObject(findCatalogItem(catalogId), { x, y }), ...extra });
  const house = (upper: PlacedObject[], lower: PlacedObject[] = []): Project => {
    const text = JSON.stringify({ version: MODEL_VERSION, id: 'p', name: 'P', mode: 'offline', materials: [], site: { areas: [] }, floors: [
      { id: 'eg', name: 'EG', elevation: 0, height: 280, walls: box(900, 700, 'e'), openings: [], rooms: [], objects: lower },
      { id: 'og', name: 'OG', elevation: 280, height: 280, walls: box(900, 700, 'o'), openings: [], rooms: [], objects: upper },
    ] });
    return parseProject(text);
  };
  const lengths = (project: Project) => floorRailings(project.floors[0], project.floors[1]).map(({ segment: [a, b] }) => Math.round(Math.hypot(b.x - a.x, b.y - a.y)));

  it('rails the free sides of a balcony, not the wall', () => {
    const project = house([put('balcony', 400, 715 + 75)]);
    // Two sides of 150 cm less the inset, the front 360 less both insets
    expect(lengths(project).sort((a, b) => a - b)).toEqual([145, 145, 350]);
    expect(floorRailings(undefined, project.floors[1]).every((railing) => railing.style === 'steel')).toBe(true);
  });

  it('leaves the railing out between two balconies and with "none"', () => {
    const pair = house([put('balcony', 300, 790), put('balcony', 660, 790)]);
    expect(lengths(pair)).toHaveLength(4);
    expect(lengths(house([put('balcony', 400, 790, { railing: 'none' })]))).toEqual([]);
  });

  it('carries one on the balcony and stops at the railing', () => {
    const world = buildWorld(house([put('balcony', 400, 790)]));
    expect(worldGround(world)({ x: 4, y: 7.9 }, 2.8)).toBeCloseTo(2.78, 2);
    expect(world.obstacles.some((o) => o.top > 3.6 && o.bottom < 3 && pointInPolygon({ x: 4, y: 8.6 }, o.polygon))).toBe(true);
  });

  it('puts posts down to the ground under a balcony on posts', () => {
    const project = house([put('balcony-posts', 400, 815)]);
    expect(balconyPosts(project.floors[1]!)).toHaveLength(2);
    const group = build(project.floors[1]!);
    const posts = new Box3().setFromObject(group.getObjectByName('balcony-posts')!);
    expect(posts.min.y - group.position.y).toBeLessThan(-2.8);
  });

  it('cuts an open void out of the floor and the ceiling below and rails it', () => {
    const project = house([put('open-void', 450, 350)]);
    const [eg, og] = project.floors as [Floor, Floor];
    expect(floorHoles(eg, og)).toHaveLength(1);
    expect(ceilingHoles(eg, og)).toHaveLength(1);
    expect(ceilingHoles(og, undefined)).toHaveLength(0);
    expect(lengths(project)).toHaveLength(4);
    // One falls through, and beside it one stands on the floor
    const world = buildWorld(project);
    expect(worldGround(world)({ x: 4.5, y: 3.5 }, 2.8)).toBeCloseTo(0, 5);
    expect(worldGround(world)({ x: 1, y: 1 }, 2.8)).toBeCloseTo(2.8, 5);
    // Not part of the living area, but of the net area
    expect(floorLivingArea(og)).toBeCloseTo(roomAreaSquareMeters(og.rooms[0]!) - 7.5, 1);
  });

  it('leaves the railing of a void open along a wall and where a stair arrives', () => {
    expect(lengths(house([put('open-void', 165, 350)]))).toHaveLength(3);
    const stair = put('stair-straight', 450, 350, { scale: { x: 1, y: 1, z: 1 } });
    const withStair = lengths(house([put('open-void', 450, 350, { scale: { x: 1, y: 1.6, z: 1 } })], [stair]));
    const without = lengths(house([put('open-void', 450, 350, { scale: { x: 1, y: 1.6, z: 1 } })]));
    expect(withStair.reduce((a, b) => a + b, 0)).toBeLessThan(without.reduce((a, b) => a + b, 0) - 60);
  });

  it('keeps the chosen railing in the file, steel stays implicit', () => {
    const [glass, steel] = parseProject(serializeProject(house([put('balcony', 300, 790, { railing: 'glass' }), put('open-void', 450, 350, { railing: 'steel' })]))).floors[1]!.objects;
    expect(glass!.railing).toBe('glass');
    expect(steel!.railing).toBeUndefined();
  });

  it('asks for the upper floor when a void or balcony is placed on the ground floor', () => {
    const services = servicesFor(house([]).floors[0]!);
    expect(placeFromCatalog(services, 'open-void', { x: 400, y: 300 })).toBeNull();
    expect(placeFromCatalog(services, 'balcony', { x: 400, y: 300 })).toBeNull();
  });
});

describe('cellars', () => {
  const square = (w: number, d: number): Wall[] => {
    const corners = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x: 0, y: d }];
    return corners.map((start, i) => createWall(start, corners[(i + 1) % 4]!, { thickness: 30, height: 250 }));
  };
  const ground = (): Floor => {
    const walls = square(800, 600);
    return { ...createEmptyProject().floors[0]!, height: 275, walls, rooms: reconcileRooms([], detectRooms(walls)) };
  };
  const levels = (project: Project) => project.floors.map((floor) => [floor.name, floor.elevation]);
  const withCellar = (...windows: Array<Partial<Opening>>): Project => {
    const services = servicesFor(ground());
    addCellar(services);
    const project = services.project.project;
    return { ...project, floors: project.floors.map((floor, i) => (i === 0 ? { ...floor, openings: windows.map((extra) => ({ ...createOpening('window', floor.walls[2]!.id, 400, CELLAR_WINDOW), ...extra })) } : floor)) };
  };

  it('adds a cellar below, the ground floor stays at ±0', () => {
    const services = servicesFor(ground());
    addCellar(services);
    expect(levels(services.project.project)).toEqual([['Kellergeschoss', -275], ['Erdgeschoss', 0]]);
    expect(services.project.project.floors[0]!.rooms).toHaveLength(1);
    expect(services.editor.get().activeFloorId).toBe(services.project.project.floors[0]!.id);
    expect(groundFloor(services.project.project)?.name).toBe('Erdgeschoss');
    // A floor on top is still the first upper floor
    addFloor(services);
    expect(levels(services.project.project).at(-1)).toEqual(['Obergeschoss', 275]);
    services.project.undo();
    services.project.undo();
    expect(services.project.project.floors).toHaveLength(1);
  });

  it('keeps the ground floor in place when the cellar changes its height, swaps or goes', () => {
    const services = servicesFor(ground());
    addCellar(services);
    addFloor(services);
    const [cellar, eg, og] = services.project.project.floors;
    setFloorHeight(services, cellar!.id, 240);
    expect(levels(services.project.project)).toEqual([['Kellergeschoss', -240], ['Erdgeschoss', 0], ['Obergeschoss', 275]]);
    shiftFloor(services, eg!.id, 'down');
    expect(services.project.project.floors.map((floor) => floor.elevation)).toEqual([-275, 0, 240]);
    services.project.undo();
    removeFloor(services, eg!.id);
    // The upper floor takes the place of the ground floor
    expect(services.project.project.floors.map((floor) => [floor.id, floor.elevation])).toEqual([[cellar!.id, -240], [og!.id, 0]]);
    removeFloor(services, og!.id);
    expect(levels(services.project.project)).toEqual([['Kellergeschoss', 0]]);
  });

  it('opens the ground under the house, and only there', () => {
    const project = withCellar();
    const wide = { ...project, floors: project.floors.map((floor, i) => (i === 0 ? { ...floor, walls: square(1200, 600) } : floor)) };
    const dug = (at: Vec2, only = false) => openGround(wide, only).some((piece) => pointInPolygon(at, piece));
    expect(dug({ x: 400, y: 300 })).toBe(true);
    expect(dug({ x: 1000, y: 300 })).toBe(false);
    expect(dug({ x: 1000, y: 300 }, true)).toBe(true);
    expect(openGround(projectWith(ground()))).toEqual([]);
  });

  it('cuts the holes out of a flat and an indexed ground and keeps its texture', () => {
    const hole = [{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 600 }, { x: 0, y: 600 }];
    const whole = flatGroundGeometry();
    const cut = cutHoles(whole, [hole]);
    const area = (geometry: BufferGeometry) => {
      const position = geometry.getAttribute('position');
      const index = geometry.getIndex()!;
      let sum = 0;
      for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(position, index.getX(i + k))) as [Vector3, Vector3, Vector3];
        // Positive: facing up
        sum += b.sub(a).cross(c.sub(a)).y / 2;
      }
      return sum;
    };
    expect(area(whole)).toBeCloseTo(160000, 0);
    expect(area(cut)).toBeCloseTo(160000 - 48, 0);
    const uv = cut.getAttribute('uv');
    const position = cut.getAttribute('position');
    for (let i = 0; i < uv.count; i++) expect(uv.getX(i)).toBeCloseTo(position.getX(i) + 200, 2);
    expect(cutHoles(whole, [])).toBe(whole);
  });

  it('opens a house with a cellar on the ground floor', () => {
    const services = servicesFor(createEmptyProject().floors[0]!);
    const sample = createSampleProject();
    loadProject(services, sample);
    expect(sample.floors[0]!.name).toBe('Kellergeschoss');
    expect(services.editor.get().activeFloorId).toBe(sample.floors[1]!.id);
  });

  it('puts a light well in front of every cellar window, also where one wall runs along several rooms', () => {
    const base = withCellar({});
    const cellar = base.floors[0]!;
    const walls = [...square(1200, 600), createWall({ x: 400, y: 0 }, { x: 400, y: 600 }), createWall({ x: 800, y: 0 }, { x: 800, y: 600 })];
    const openings = [150, 600, 1050].map((offset) => createOpening('window', walls[0]!.id, offset, { width: 100, height: 50, sillHeight: 170 }));
    const project = { ...base, floors: [{ ...cellar, walls, rooms: reconcileRooms([], detectRooms(walls)), openings }, ...base.floors.slice(1)] };
    expect(project.floors[0]!.rooms).toHaveLength(3);
    expect(lightWells(project)).toHaveLength(3);
  });

  it('leaves out the railing across the first steps of the next flight', () => {
    const flight = (id: string) => ({ ...createPlacedObject(findCatalogItem(id), { x: 300, y: 300 }), railing: 'glass' as const });
    const floor = (objects: PlacedObject[]) => ({ ...createEmptyProject().floors[0]!, walls: [], rooms: [], openings: [], objects });
    const across = (objects: PlacedObject[]) => stairwellRailings({ ...floor([flight('stair-straight')]), walls: square(600, 600) }, floor(objects)).filter(({ segment: [a, b] }) => Math.abs(a.y - b.y) < 1);
    expect(across([])).toHaveLength(1);
    expect(across([flight('stair-straight')])).toHaveLength(0);
  });

  it('puts a light well in front of a cellar window, unless the ground is lower there', () => {
    const project = withCellar({});
    const [well] = lightWells(project);
    expect(well!.top).toBe(0);
    expect(well!.bottom).toBe(-275 + 170 - 15);
    // Outside of the wall at y = 600
    expect(Math.min(...well!.polygon.map((p) => p.y))).toBeCloseTo(615);
    const slope = { ...project, site: { ...project.site, terrain: { points: [{ id: 't', position: { x: 0, y: 0 }, height: -200 }] } } };
    expect(lightWells(slope)).toEqual([]);
    expect(buildLightWells([well!], createMaterials().railing, createMaterials().railing).children).toHaveLength(2);
  });

  it('lets one walk down into the cellar and stand on the lawn above what reaches out', () => {
    const project = withCellar();
    const cellar = project.floors[0]!;
    const walls = square(1200, 600);
    const stair = { ...createPlacedObject(findCatalogItem('stair-straight'), { x: 400, y: 300 }) };
    const wide = { ...project, floors: [{ ...cellar, walls, rooms: reconcileRooms([], detectRooms(walls)), objects: [stair] }, project.floors[1]!] };
    const at = worldGround(buildWorld(wide));
    expect(at({ x: 1, y: 1 }, 0)).toBeCloseTo(0, 5);
    expect(at({ x: 1, y: 1 }, -2.75)).toBeCloseTo(-2.75, 5);
    // In the stairwell one goes down step by step
    const hole = floorHoles(wide.floors[0], wide.floors[1])[0]!;
    const middle = { x: hole.reduce((sum, p) => sum + p.x, 0) / hole.length / 100, y: hole.reduce((sum, p) => sum + p.y, 0) / hole.length / 100 };
    expect(at(middle, 0)).toBeLessThan(-0.2);
    // Beside the house: lawn on top, cellar below
    expect(at({ x: 10, y: 3 }, 0)).toBeCloseTo(0, 5);
    expect(at({ x: 10, y: 3 }, -2.75)).toBeCloseTo(-2.75, 5);
    expect(isBuried(wide, wide.floors[0]!)).toBe(true);
  });
});

describe('files with the features of format 23', () => {
  it('writes a copy for the main version without what it does not know', async () => {
    const sample = createSampleProject();
    const [ground, upper] = sample.floors.slice(-2) as [Floor, Floor];
    const house: Project = {
      ...sample,
      floors: [ground, { ...upper, roof: { ...upper.roof!, kind: 'hip' }, objects: [...upper.objects, { ...createPlacedObject(findCatalogItem('open-void'), { x: 900, y: 500 }) }, { ...createPlacedObject(findCatalogItem('balcony'), { x: 1590, y: 700 }), railing: 'steel' }] }],
    };
    const text = await projectFileV17(house).blob.text();
    for (const word of ['"panels":', '"shade"', '"corner"', '"fixedBelow"', '"gutter"', '"passage"', '"hip"', '"steel"', 'open-void']) expect(text, word).not.toContain(word);
    const copy = JSON.parse(text) as Project;
    expect(copy.version).toBe(17);
    expect(copy.floors[1]!.roof!.kind).toBe('gable');
    // The passage is still an opening in its wall
    expect(copy.floors[0]!.openings).toHaveLength(ground.openings.length);
    expect(ground.walls.some((wall) => wall.panels)).toBe(true); // the open project keeps everything
  });

  it('puts a cellar without a height below the ground floor', () => {
    const cellar = (name: string) => {
      const data = JSON.parse(serializeProject(addCellarTo(createEmptyProject('Test')))) as { floors: Record<string, unknown>[] };
      data.floors.forEach((floor) => delete floor.elevation);
      data.floors[0]!.name = name;
      return parseProject(JSON.stringify(data)).floors.map((floor) => floor.elevation);
    };
    expect(cellar('Kellergeschoss')).toEqual([-275, 0]);
    expect(cellar('Erdgeschoss')).toEqual([0, 275]);
  });

  it('leaves lamp shadows to the rooms when the entrance and the garden are lit, too', () => {
    const lamps = floorLamps(createSampleProject().floors, false);
    const chosen = fixedShadows(lamps, { lamps: 4, spots: 2 });
    expect(chosen.filter((entry) => entry.outside).length).toBeLessThanOrEqual(2);
    // Nothing needs them inside: the garden may have them all
    expect(fixedShadows(lamps.filter((entry) => entry.outside), { lamps: 4, spots: 2 }).length).toBeGreaterThan(2);
  });
});

function addCellarTo(project: Project): Project {
  const services: EditorServices = { project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) };
  addCellar(services);
  return services.project.project;
}
