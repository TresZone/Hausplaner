import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { findCatalogItem } from '../catalog/catalog';
import { objectItem } from '../catalog/objectItem';
import { createPlacedObject, localToPlan } from '../catalog/placement';
import { addObjects } from '../model/commands';
import { createEmptyProject, createWall } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import {
  addFloorOnTop,
  addSiteArea,
  createSiteArea,
  deleteFloor,
  DEFAULT_ROOF,
  setFloorHeight,
  setRoof,
  stackFloors,
} from '../model/projectCommands';
import { buildingProject } from '../model/building';
import { createSampleProject } from '../model/sampleProject';
import { ceilingUnderside, floorsBottomUp, STAIR_HEADROOM, stairCutouts, stairRailings } from '../model/stairs';
import type { Project, Vec2 } from '../model/types';
import { MODEL_VERSION } from '../model/types';
import { parseProject, serializeProject } from '../io/projectJson';
import { pointInPolygon, polygonArea, subtractConvex, subtractConvexAll } from '../utils/geometry';
import { buildRoof, roofBounds, roofRise } from '../viewer3d/roofBuilder';
import { buildFloor } from '../viewer3d/sceneBuilder';
import { buildWorld, PLAYER, stepBody, worldGround, type BodyState } from '../viewer3d/walk/physics';
import { createMaterials } from '../viewer3d/materials';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { FurnitureLibrary } from '../viewer3d/furniture';

const square = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** A 6 × 4 m box of walls on the ground floor. */
function boxProject(): Project {
  const project = createEmptyProject();
  const floor = project.floors[0]!;
  const corners = square(0, 0, 600, 400);
  const walls = corners.map((p, i) => createWall(p, corners[(i + 1) % 4]!, { thickness: 24 }));
  const store = new ProjectStore(project);
  store.execute(addObjects({ ...floor }, []));
  return { ...project, floors: [{ ...floor, walls, rooms: [] }] };
}

describe('file format version 2', () => {
  it('converts version 1 files (no garden yet)', () => {
    const v1 = { format: 'hausplaner', version: 1, id: 'p', name: 'Alt', floors: [{ id: 'f', name: 'EG', walls: [], openings: [], rooms: [], objects: [] }], materials: [] };
    const project = parseProject(JSON.stringify(v1));
    expect(project.version).toBe(MODEL_VERSION);
    expect(project.site.areas).toEqual([]);
  });

  it('saves and loads floors, roof, stairs and garden unchanged', () => {
    const project = createSampleProject();
    expect(parseProject(serializeProject(project))).toEqual(project);
  });
});

describe('cutting holes into polygons', () => {
  it('keeps the area of a room minus a hole inside it', () => {
    const pieces = subtractConvex(square(0, 0, 400, 300), square(100, 100, 200, 250));
    const area = pieces.reduce((sum, piece) => sum + polygonArea(piece), 0);
    expect(area).toBeCloseTo(400 * 300 - 100 * 150, 6);
  });

  it('handles holes touching the room edge and holes outside the room', () => {
    const touching = subtractConvex(square(0, 0, 400, 300), square(300, 0, 400, 300));
    expect(touching.reduce((sum, piece) => sum + polygonArea(piece), 0)).toBeCloseTo(300 * 300, 6);
    const outside = subtractConvex(square(0, 0, 400, 300), square(500, 0, 600, 100));
    expect(outside.reduce((sum, piece) => sum + polygonArea(piece), 0)).toBeCloseTo(400 * 300, 6);
  });

  it('subtracts several holes (L-shaped stairwell in two pieces)', () => {
    const pieces = subtractConvexAll(square(0, 0, 500, 500), [square(0, 0, 100, 300), square(100, 0, 300, 100)]);
    expect(pieces.reduce((sum, piece) => sum + polygonArea(piece), 0)).toBeCloseTo(500 * 500 - 30000 - 20000, 6);
  });
});

describe('floors', () => {
  it('adds a floor on top with the outer walls and moves the roof up', () => {
    const base = boxProject();
    const withRoof = setRoof(base, base.floors[0]!.id, DEFAULT_ROOF).apply(base);
    const { command, floorId } = addFloorOnTop(withRoof);
    const project = command.apply(withRoof);
    const upper = project.floors.find((floor) => floor.id === floorId)!;
    expect(upper.elevation).toBe(withRoof.floors[0]!.height);
    expect(upper.walls).toHaveLength(4);
    expect(upper.rooms).toHaveLength(1);
    expect(upper.roof).toEqual(DEFAULT_ROOF);
    expect(project.floors[0]!.roof).toBeUndefined();
    // Undo restores the single floor
    expect(command.revert(project).floors).toEqual(withRoof.floors);
  });

  it('restacks floors after a height change or a deletion', () => {
    const base = boxProject();
    let project = addFloorOnTop(base).command.apply(base);
    project = addFloorOnTop(project).command.apply(project);
    const [ground, first, second] = floorsBottomUp(project);
    project = setFloorHeight(project, ground!.id, 300).apply(project);
    expect(floorsBottomUp(project).map((floor) => floor.elevation)).toEqual([0, 300, 575]);
    project = deleteFloor(project, first!.id)!.apply(project);
    expect(floorsBottomUp(project).map((floor) => floor.id)).toEqual([ground!.id, second!.id]);
    expect(floorsBottomUp(project)[1]!.elevation).toBe(300);
    expect(stackFloors(project.floors)).toHaveLength(2);
  });

  it('never deletes the last floor', () => {
    const project = boxProject();
    expect(deleteFloor(project, project.floors[0]!.id)).toBeNull();
  });

  it('keeps stairs as high as the floor', () => {
    const project = createSampleProject();
    const ground = floorsBottomUp(project)[1]!;
    const changed = setFloorHeight(project, ground.id, 300).apply(project);
    const stair = floorsBottomUp(changed)[1]!.objects.find((object) => object.catalogId === 'stair-custom')!;
    expect(objectItem(stair).height * stair.scale.z).toBeCloseTo(300, 6);
  });
});

describe('stairs', () => {
  it('cuts a stairwell into the floor above', () => {
    const project = createSampleProject();
    const [, ground] = floorsBottomUp(project);
    const holes = stairCutouts(ground);
    expect(holes).toHaveLength(1);
    // Only as long as headroom needs it: over the lowest steps the upper floor stays closed
    const area = polygonArea(holes[0]!);
    expect(area).toBeLessThan(100 * 375);
    expect(area).toBeGreaterThan(100 * 250);
  });

  it('leaves the upper floor closed where 2 m headroom remain above a step', () => {
    const project = createSampleProject();
    const [, ground] = floorsBottomUp(project);
    const stair = ground!.objects.find((object) => object.catalogId === 'stair-custom')!;
    const item = objectItem(stair);
    const hole = stairCutouts(ground)[0]!;
    const underside = ceilingUnderside(ground!);
    for (const step of item.parts.filter((part) => part.shape === 'box')) {
      const center = localToPlan(stair, { x: step.x, y: step.y });
      const top = stair.elevation + (step.z + step.h) * stair.scale.z;
      expect(pointInPolygon(center, hole)).toBe(top + STAIR_HEADROOM > underside);
    }
  });

  it('keeps the whole stairwell when the ceiling is low everywhere', () => {
    const project = createSampleProject();
    const [, ground] = floorsBottomUp(project);
    const low = { ...ground!, walls: ground!.walls.map((wall) => ({ ...wall, height: 150 })) };
    expect(polygonArea(stairCutouts(low)[0]!)).toBeCloseTo(100 * 375, 3);
  });

  it('every stair reaches the default floor height with comfortable steps', () => {
    for (const id of ['stair-straight', 'stair-l-left', 'stair-l-right', 'stair-spiral']) {
      const item = findCatalogItem(id);
      expect(item.stair).toBeDefined();
      const tops = item.parts.filter((part) => part.shape === 'box').map((part) => part.z + part.h).sort((a, b) => a - b);
      expect(tops[tops.length - 1]).toBeCloseTo(item.height, 6);
      for (let i = 1; i < tops.length; i++) expect(tops[i]! - tops[i - 1]!).toBeLessThan(PLAYER.stepHeight * 100);
    }
  });

  it('can be walked up to the upper floor', () => {
    const project = buildingProject(createSampleProject());
    const world = buildWorld(project);
    const ground = worldGround(world);
    // Start in front of the bottom step (stair runs from y = 510 up to y = 885 at x = 641, the hallway's east wall)
    let body: BodyState = { position: { x: 6.41, y: 4.4 }, feet: 0, velocityY: 0, onGround: true };
    for (let i = 0; i < 400; i++) {
      body = stepBody(body, { direction: { x: 0, y: 1 }, run: false, jump: false }, world.obstacles, 1 / 60, ground);
    }
    const upper = floorsBottomUp(project)[2]!;
    expect(body.feet).toBeCloseTo(upper.elevation / 100, 2);
    expect(body.position.y).toBeGreaterThan(8.85);
  });

  it('puts railings around the stairwell, open where the stair arrives and along walls', () => {
    const project = createSampleProject();
    const [, ground, upper] = floorsBottomUp(project);
    const railings = stairRailings(ground, upper);
    // Straight stair along the middle wall: railing on the open long side, across the bottom end and on the
    // stretch of the other side in front of the wall, which begins 90 cm further back
    expect(railings).toHaveLength(3);
    const lengths = railings.map(([a, b]) => Math.round(Math.hypot(b.x - a.x, b.y - a.y))).sort((a, b) => a - b);
    expect(lengths[0]).toBeGreaterThan(75);
    expect(lengths[0]).toBeLessThan(95);
    expect(lengths[1]).toBe(100);
    // The long side is as long as the (shortened) stairwell, which is 100 cm wide
    expect(lengths[2]).toBe(Math.round(polygonArea(stairCutouts(ground)[0]!) / 100));
  });

  it('falls through the stairwell, not through the floor', () => {
    const world = buildWorld(createSampleProject());
    const ground = worldGround(world);
    expect(ground({ x: 2.5, y: 2.5 }, 2.75)).toBeCloseTo(2.75, 6); // upper floor
    expect(ground({ x: 6.41, y: 7.0 }, 2.75)).toBeLessThan(2.0); // above the middle of the stair: a lower step
    expect(ground({ x: 6.41, y: 6.0 }, 2.75)).toBeLessThan(1.0); // above a low step at the start of the hole
    expect(ground({ x: 6.41, y: 5.2 }, 2.75)).toBeCloseTo(2.75, 6); // above the bottom step the floor is closed
  });
});

describe('roof and garden', () => {
  it('builds every roof kind over the outer walls', () => {
    const project = boxProject();
    const floor = project.floors[0]!;
    const surfaces = new SurfaceMaterials(new TextureCache(() => undefined));
    const materials = createMaterials();
    for (const kind of ['gable', 'shed', 'flat'] as const) {
      const roof = { ...DEFAULT_ROOF, kind };
      const group = buildRoof(floor, roof, surfaces, materials.fascia)!;
      const box = new THREE.Box3().setFromObject(group);
      const bounds = roofBounds(floor)!;
      expect(box.min.x).toBeLessThan(bounds.minX / 100);
      expect(box.max.y).toBeGreaterThan((250 + roofRise(roof, bounds)) / 100 - 0.01);
    }
    expect(roofRise({ ...DEFAULT_ROOF, kind: 'gable', pitch: 45, ridge: 'x' }, { minX: 0, maxX: 600, minY: 0, maxY: 400 })).toBeCloseTo(200, 6);
  });

  it('adds garden areas with undo', () => {
    const store = new ProjectStore(createEmptyProject());
    const area = createSiteArea('terrace', square(0, 0, 300, 200));
    store.execute(addSiteArea(store.project, area));
    expect(store.project.site.areas).toEqual([area]);
    store.undo();
    expect(store.project.site.areas).toEqual([]);
  });

  it('builds the floors of the sample house with stairwell holes', () => {
    const project = createSampleProject();
    const [, ground, upper] = floorsBottomUp(project);
    const context = {
      materials: createMaterials(),
      surfaces: new SurfaceMaterials(new TextureCache(() => undefined)),
      furniture: new FurnitureLibrary(),
      mode: 'planning' as const,
      maxLamps: 0,
      lampsOn: false,
    };
    const group = buildFloor(upper!, new Set(), context, { floorAbove: false, floorHoles: stairCutouts(ground), ceilingHoles: [] });
    // The landing's floor is split around the stairwell: more than one piece
    const gallery = upper!.rooms.find((room) => room.name === 'Flur')!;
    const pieces = group.children.filter((child) => child.name === `room-floor:${gallery.id}`);
    expect(pieces.length).toBeGreaterThan(1);
    const lower = buildFloor(ground!, new Set(), context, { floorAbove: true, floorHoles: [], ceilingHoles: stairCutouts(ground) });
    expect(lower.getObjectByName('stairwell-edges')).toBeDefined();
    // A stair placed in the plan gets the floor height
    expect(createPlacedObject(findCatalogItem('stair-spiral'), { x: 0, y: 0 }).scale.z).toBe(1);
  });
});
