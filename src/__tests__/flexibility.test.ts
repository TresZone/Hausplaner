import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { PLACEHOLDER_COLOR } from '../catalog/items/placeholder';
import { mirroredItem, objectItem } from '../catalog/objectItem';
import { createPlacedObject, objectSize } from '../catalog/placement';
import { CUSTOM_STAIR_ID, customStairItem, normalizeStairConfig, stairConfigWithScale } from '../catalog/stairs';
import { doorLayout } from '../catalog/doors';
import {
  duplicateObjects,
  makeStairsCustom,
  mirrorObjects,
  rotateView,
  rotateWholePlan,
  setObjectColor,
  setObjectLabel,
  setStairConfig,
  type EditorServices,
} from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { fitBounds, rotateViewAt, screenToWorld, worldToScreen, zoomAt } from '../editor2d/viewport';
import { parseProject, parseProjectWithReport, serializeProject } from '../io/projectJson';
import { createEmptyProject, createWall } from '../model/factory';
import { rotatePlan, turnRoof } from '../model/projectCommands';
import { ProjectStore } from '../model/projectStore';
import { detectOutlines, detectRooms, reconcileRooms, roomAreaSquareMeters } from '../model/rooms';
import { stairCutouts, stairHolesLocal, stairwellRailings } from '../model/stairs';
import { objectHandles } from '../editor2d/furnitureRenderer';
import { MODEL_VERSION, type Floor, type PlacedObject, type Project, type Roof, type StairConfig, type Vec2, type Wall } from '../model/types';
import { boundsOf, offsetPolygon, pointInPolygon, polygonArea } from '../utils/geometry';
import { rotate as rotateVec } from '../utils/vec2';
import { createMaterials } from '../viewer3d/materials';
import { buildFloorRoof, buildRoof, roofBounds, uncoveredAreas } from '../viewer3d/roofBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';

const loop = (points: readonly Vec2[], thickness = 30): Wall[] =>
  points.map((p, i) => createWall(p, points[(i + 1) % points.length]!, { thickness, height: 255 }));

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

function floorWith(walls: Wall[], extra: Partial<Floor> = {}): Floor {
  const base = createEmptyProject().floors[0]!;
  return { ...base, height: 280, walls, rooms: reconcileRooms([], detectRooms(walls)), ...extra };
}

function servicesFor(project: Project): EditorServices {
  return { project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) };
}

function projectWithObjects(objects: PlacedObject[]): Project {
  const project = createEmptyProject();
  return { ...project, floors: [{ ...project.floors[0]!, objects }] };
}

const surfaces = () => new SurfaceMaterials(new TextureCache(() => undefined));

describe('file format 7', () => {
  it('opens format 6 files unchanged and saves them as format 7', () => {
    const v6 = {
      format: 'hausplaner',
      version: 6,
      id: 'p',
      name: 'Alt',
      mode: 'offline',
      floors: [{ id: 'f', name: 'EG', walls: [], openings: [], rooms: [], objects: [{ id: 'o', catalogId: 'corner-sofa', position: { x: 0, y: 0 } }] }],
      materials: [],
      site: { areas: [] },
    };
    const project = parseProject(JSON.stringify(v6));
    expect(project.version).toBe(MODEL_VERSION);
    expect(MODEL_VERSION).toBeGreaterThanOrEqual(7);
    const sofa = project.floors[0]!.objects[0]!;
    expect(sofa.mirrored).toBeUndefined();
    expect(JSON.parse(serializeProject(project)).version).toBe(MODEL_VERSION);
  });

  it('keeps mirrored furniture, placeholders and stairs made to measure when saving and loading', () => {
    const stair: StairConfig = { shape: 'u', turn: 'right', width: 95, risers: 17, tread: 27, landingAfter: 8, landingDepth: 110, gap: 15 };
    const objects: PlacedObject[] = [
      { ...createPlacedObject(findCatalogItem('corner-sofa'), { x: 0, y: 0 }), mirrored: true },
      { ...createPlacedObject(findCatalogItem('placeholder'), { x: 300, y: 0 }), label: 'Wärmepumpe', color: '#9fc3e6' },
      { ...createPlacedObject(findCatalogItem(CUSTOM_STAIR_ID), { x: 600, y: 0 }), stair },
    ];
    const loaded = parseProject(serializeProject(projectWithObjects(objects))).floors[0]!.objects;
    expect(loaded[0]!.mirrored).toBe(true);
    expect(loaded[1]).toMatchObject({ label: 'Wärmepumpe', color: '#9fc3e6' });
    expect(loaded[2]!.stair).toEqual(stair);
  });

  it('repairs broken values of the new fields', () => {
    const file = {
      version: 7,
      floors: [
        {
          height: 275,
          objects: [
            { catalogId: 'placeholder', position: { x: 0, y: 0 }, color: 'red', label: '   ' },
            { catalogId: 'sofa-3', position: { x: 0, y: 0 }, label: 'nur Platzhalter haben eine Beschriftung' },
            { catalogId: 'stair-custom', position: { x: 0, y: 0 }, stair: { shape: 'spiral', width: 5000, risers: 2, tread: 'x' } },
          ],
        },
      ],
    };
    const [placeholder, sofa, stair] = parseProject(JSON.stringify(file)).floors[0]!.objects;
    expect(placeholder!.color).toBeUndefined();
    expect(placeholder!.label).toBeUndefined();
    expect(sofa!.label).toBeUndefined();
    expect(stair!.stair).toMatchObject({ shape: 'straight', width: 250, risers: 3 });
    // Stairs made to measure follow the floor height like catalog stairs
    expect(objectSize(stair!).height).toBeCloseTo(275, 6);
  });

  it('keeps a turned roof', () => {
    const file = { version: 7, floors: [{ walls: [], roof: { kind: 'gable', pitch: 30, overhang: 40, ridge: 'x', angle: 372.5 } }] };
    expect(parseProject(JSON.stringify(file)).floors[0]!.roof?.angle).toBeCloseTo(12.5, 6);
  });
});

describe('import warnings for files written by other tools', () => {
  it('keeps a wall that is written twice only once and moves the doors and windows of the copy onto it', () => {
    const copy = { id: 'b', start: { x: 400, y: 0 }, end: { x: 0, y: 0 }, thickness: 24, materialLeftId: 'brick-light' };
    const openings = [
      { id: 'tuer', wallId: 'b', kind: 'door', offset: 100, width: 88.5, height: 201 },
      { id: 'fenster', wallId: 'b', kind: 'window', offset: 300, width: 100, height: 120, sillHeight: 90 },
    ];
    const file = {
      version: 7,
      floors: [
        {
          walls: [{ id: 'a', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, thickness: 12.5 }, copy, { id: 'c', start: { x: 0.4, y: 0 }, end: { x: 400, y: 0.3 } }],
          openings,
        },
      ],
    };
    const { project, warnings } = parseProjectWithReport(JSON.stringify(file));
    const floor = project.floors[0]!;
    expect(floor.walls.map((wall) => wall.id)).toEqual(['a']);
    // The thicker of the two, the copy's material on the same real side (its left is the kept wall's right)
    expect(floor.walls[0]).toMatchObject({ thickness: 24, materialRightId: 'brick-light' });
    expect(warnings.some((w) => w.includes('zusammengefasst') && w.includes('„b“ in „a“'))).toBe(true);
    // Door and window stay where they were, the door opens to the same side with the hinge at the same end
    const door = floor.openings.find((opening) => opening.id === 'tuer')!;
    const window = floor.openings.find((opening) => opening.id === 'fenster')!;
    expect(door.wallId).toBe('a');
    expect(door.offset).toBeCloseTo(300, 6);
    expect(window.offset).toBeCloseTo(100, 6);
    const alone = parseProjectWithReport(JSON.stringify({ version: 7, floors: [{ walls: [copy], openings }] })).project.floors[0]!;
    const before = doorLayout(alone.walls[0]!, alone.openings[0]!, alone.rooms)!;
    const after = doorLayout(floor.walls[0]!, door, floor.rooms)!;
    expect(after.swing.y).toBeCloseTo(before.swing.y, 6);
    expect(after.hinge.x).toBeCloseTo(before.hinge.x, 1);
  });

  it('merges the two walls written twice in the reported file', () => {
    const walls = loop(rect(0, 0, 600, 400)).map((wall, i) => ({ ...wall, id: `w${i}` }));
    const twice = { ...walls[0]!, id: 'eg_wall_18_1', start: walls[0]!.end, end: walls[0]!.start };
    const { project, warnings } = parseProjectWithReport(JSON.stringify({ version: 7, floors: [{ walls: [...walls, twice] }] }));
    expect(project.floors[0]!.walls).toHaveLength(4);
    expect(project.floors[0]!.rooms).toHaveLength(1);
    expect(warnings.filter((w) => w.includes('zusammengefasst'))).toHaveLength(1);
  });

  it('turns round a garage door that would run out of the garage, like in the reported file', () => {
    // Garage to the right of a wall running downwards: its left side (+90°) is outside
    const walls = [
      { id: 'w1', start: { x: 0, y: 0 }, end: { x: 0, y: 600 }, thickness: 24 },
      { id: 'w2', start: { x: 0, y: 600 }, end: { x: 600, y: 600 }, thickness: 24 },
      { id: 'w3', start: { x: 600, y: 600 }, end: { x: 600, y: 0 }, thickness: 24 },
      { id: 'w4', start: { x: 600, y: 0 }, end: { x: 0, y: 0 }, thickness: 24 },
    ];
    const door = { id: 'tor', wallId: 'w1', kind: 'door', offset: 300, width: 500, height: 212.5, doorStyle: 'garage' };
    const flipped = parseProjectWithReport(JSON.stringify({ version: 7, floors: [{ walls, openings: [{ ...door, swingFlipped: true }] }] }));
    expect(flipped.warnings.some((w) => w.includes('Garagentor') && w.includes('„tor“'))).toBe(true);
    const fixed = flipped.project.floors[0]!;
    expect(fixed.openings[0]!.swingFlipped).toBeUndefined();
    expect(doorLayout(fixed.walls[0]!, fixed.openings[0]!, fixed.rooms)!.swing.x).toBeGreaterThan(0.99);
    // A garage door between two rooms (garage → workshop) keeps its setting
    const split = [...walls, { id: 'w5', start: { x: 300, y: 0 }, end: { x: 300, y: 600 }, thickness: 24 }];
    const inner = parseProjectWithReport(
      JSON.stringify({ version: 7, floors: [{ walls: split, openings: [{ ...door, wallId: 'w5', swingFlipped: true }] }] }),
    );
    expect(inner.project.floors[0]!.openings[0]!.swingFlipped).toBe(true);
    const plain = parseProjectWithReport(JSON.stringify({ version: 7, floors: [{ walls, openings: [door] }] }));
    expect(plain.warnings).toEqual([]);
    // Without the flag the door runs into the garage (to +x), whatever the wall direction
    const floor = plain.project.floors[0]!;
    const layout = doorLayout(floor.walls[0]!, floor.openings[0]!, floor.rooms)!;
    expect(layout.swing.x).toBeGreaterThan(0.99);
  });
});

describe('stairs made to measure', () => {
  const base: StairConfig = { shape: 'straight', turn: 'left', width: 100, risers: 16, tread: 26, landingAfter: 0, landingDepth: 100, gap: 10 };

  it('computes the footprint of every shape from its dimensions', () => {
    expect(customStairItem(base)).toMatchObject({ width: 100, depth: 16 * 26 });
    expect(customStairItem({ ...base, landingAfter: 8, landingDepth: 120 })).toMatchObject({ width: 100, depth: 15 * 26 + 120 });
    expect(customStairItem({ ...base, shape: 'l', landingAfter: 7 })).toMatchObject({ width: 100 + 8 * 26, depth: 100 + 7 * 26 });
    expect(customStairItem({ ...base, shape: 'u', landingAfter: 7, gap: 20 })).toMatchObject({ width: 220, depth: 100 + 8 * 26 });
  });

  it('builds one step block per riser, the top one level with the floor above', () => {
    for (const shape of ['straight', 'l', 'u'] as const) {
      const item = customStairItem({ ...base, shape, landingAfter: shape === 'straight' ? 5 : 7 });
      const steps = item.parts.filter((part) => part.shape === 'box');
      expect(steps).toHaveLength(16);
      expect(Math.max(...steps.map((part) => part.z + part.h))).toBeCloseTo(item.height, 6);
      // Everything inside the footprint
      for (const part of steps) {
        expect(Math.abs(part.x) + part.w / 2).toBeLessThanOrEqual(item.width / 2 + 1.01);
        expect(Math.abs(part.y) + part.d / 2).toBeLessThanOrEqual(item.depth / 2 + 1.01);
      }
      for (const side of item.stair!.railingSides) {
        for (const point of side) expect(Math.abs(point.x)).toBeLessThanOrEqual(item.width / 2 + 0.01);
      }
    }
  });

  it('turns right as the mirror image of turning left', () => {
    const left = customStairItem({ ...base, shape: 'u', landingAfter: 7 });
    const right = customStairItem({ ...base, shape: 'u', turn: 'right', landingAfter: 7 });
    const xs = (item: typeof left) => item.parts.map((part) => Math.round(part.x * 100) / 100).sort((a, b) => a - b);
    expect(xs(right)).toEqual(xs(left).map((x) => -x).sort((a, b) => a - b));
  });

  it('keeps every value in its range and the landing inside the stair', () => {
    expect(normalizeStairConfig({ shape: 'l', risers: 10, landingAfter: 50 }).landingAfter).toBe(8);
    expect(normalizeStairConfig({ shape: 'u', landingAfter: 0 }).landingAfter).toBe(1);
    expect(normalizeStairConfig({ shape: 'straight', landingAfter: 0 }).landingAfter).toBe(0);
    expect(normalizeStairConfig({ tread: 3, width: 9999 })).toMatchObject({ tread: 15, width: 250 });
  });

  it('cuts its stairwell into the floor above', () => {
    const stair = { ...createPlacedObject(findCatalogItem(CUSTOM_STAIR_ID), { x: 0, y: 0 }), stair: { ...base, shape: 'u' as const, landingAfter: 7 } };
    const floor = { ...floorWith([]), objects: [{ ...stair, scale: { x: 1, y: 1, z: 280 / 275 } }] };
    const holes = stairCutouts(floor);
    expect(holes.length).toBeGreaterThan(0);
    const bounds = boundsOf(holes.flat())!;
    expect(bounds.maxX - bounds.minX).toBeLessThanOrEqual(210 + 0.01);
  });

  it('turns a catalog stair into one made to measure and changes its dimensions with undo', () => {
    const stair = { ...createPlacedObject(findCatalogItem('stair-l-left'), { x: 0, y: 0 }), scale: { x: 0.83, y: 0.91, z: 1 } };
    const services = servicesFor(projectWithObjects([stair]));
    makeStairsCustom(services, [stair.id]);
    const custom = () => services.project.project.floors[0]!.objects[0]!;
    expect(custom().catalogId).toBe(CUSTOM_STAIR_ID);
    expect(custom().stair).toMatchObject({ shape: 'l', turn: 'left', width: 83 });
    setStairConfig(services, [stair.id], { shape: 'u' });
    expect(custom().stair).toMatchObject({ shape: 'u', landingAfter: 7 });
    setStairConfig(services, [stair.id], { risers: 18 });
    expect(custom().stair!.risers).toBe(18);
    expect(objectItem(custom()).parts.filter((part) => part.shape === 'box')).toHaveLength(18);
    services.project.undo();
    services.project.undo();
    services.project.undo();
    expect(custom().catalogId).toBe('stair-l-left');
  });
});

describe('U stair with landing (reported: railings across the stairwell)', () => {
  // The stair from the reported file: U, turning right, 15 risers, landing after 7, 10 cm eye
  const reported: StairConfig = { shape: 'u', turn: 'right', width: 83, risers: 15, tread: 22.7, landingAfter: 7, landingDepth: 100, gap: 10 };
  const room = loop(rect(0, 0, 500, 500));
  const stairAt = (config: StairConfig, rotation = 180): PlacedObject => ({
    ...createPlacedObject(findCatalogItem(CUSTOM_STAIR_ID), { x: 250, y: 250 }),
    rotation,
    railing: 'rods',
    stair: config,
    scale: { x: 1, y: 1, z: 280 / 275 },
  });

  it('keeps the eye between the two flights inside the stairwell', () => {
    for (const turn of ['left', 'right'] as const) {
      const config = { ...reported, turn };
      const object = stairAt(config, 0);
      const item = objectItem(object);
      const holes = stairHolesLocal(object, item, floorWith(room, { objects: [object] }));
      // Middle of the eye, just in front of the landing and near the top of the second flight
      for (const y of [-item.depth / 2 + 110, item.depth / 2 - 10]) {
        expect(holes.some((hole) => pointInPolygon({ x: 0, y }, hole))).toBe(true);
      }
    }
  });

  it('puts railings only on real edges of the stairwell, never across it or on a strip between the flights', () => {
    for (const turn of ['left', 'right'] as const) {
      for (const gap of [10, 40]) {
        const object = stairAt({ ...reported, turn, gap });
        const below = floorWith(room, { objects: [object] });
        const upper = floorWith(room);
        const holes = stairCutouts(below);
        const inHole = (p: Vec2) => holes.some((hole) => pointInPolygon(p, hole));
        const railings = stairwellRailings(below, upper);
        expect(railings.length).toBeGreaterThan(0);
        for (const { segment: [a, b] } of railings) {
          const length = Math.hypot(b.x - a.x, b.y - a.y);
          const normal = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
          for (const t of [0.1, 0.5, 0.9]) {
            const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
            // Hole on one side, floor on the other
            const sides = [inHole({ x: p.x + normal.x * 3, y: p.y + normal.y * 3 }), inHole({ x: p.x - normal.x * 3, y: p.y - normal.y * 3 })];
            expect(sides[0]).not.toBe(sides[1]);
          }
        }
      }
    }
  });

  it('takes a stretch (scale) of a stair made to measure into its dimensions when opening a file', () => {
    const file = JSON.parse(serializeProject(projectWithObjects([stairAt(reported)])));
    file.floors[0].objects[0].scale = { x: 1.25, y: 1.0042487446890693, z: 1.018181818181818 };
    const before = customStairItem(reported);
    const { project, warnings } = parseProjectWithReport(JSON.stringify(file));
    const object = project.floors[0]!.objects[0]!;
    expect(object.scale).toEqual({ x: 1, y: 1, z: 1.018181818181818 });
    expect(object.stair).toMatchObject({ width: 103.8, gap: 12.5, tread: 22.8, landingDepth: 100.4, risers: 15, landingAfter: 7 });
    // Same footprint as the stretched stair
    const item = objectItem(object);
    expect(item.width).toBeCloseTo(before.width * 1.25, 0);
    expect(item.depth).toBeCloseTo(before.depth * 1.0042, 0);
    expect(warnings.some((warning) => warning.includes('gestreckt'))).toBe(true);
    // Unstretched stairs stay as they are, without a warning
    const plain = parseProjectWithReport(serializeProject(projectWithObjects([stairAt(reported)])));
    expect(plain.project.floors[0]!.objects[0]!.stair).toEqual(normalizeStairConfig(reported));
    expect(plain.warnings.some((warning) => warning.includes('gestreckt'))).toBe(false);
  });

  it('solves width and tread of a stretched L stair so the footprint stays', () => {
    const l: StairConfig = { ...reported, shape: 'l', turn: 'left', width: 90, tread: 25, landingAfter: 5 };
    const item = customStairItem(l);
    const folded = customStairItem(stairConfigWithScale(normalizeStairConfig(l), 1.05, 0.98));
    expect(folded.width).toBeCloseTo(item.width * 1.05, 0);
    expect(folded.depth).toBeCloseTo(item.depth * 0.98, 0);
    // No sensible exact answer (the flight would get too narrow): an even stretch instead
    const even = stairConfigWithScale(normalizeStairConfig(l), 1.1, 0.95);
    expect(even.width).toBeCloseTo(90 * Math.sqrt(1.1 * 0.95), 0);
    expect(even.tread).toBeCloseTo(25 * Math.sqrt(1.1 * 0.95), 0);
    expect(stairConfigWithScale(normalizeStairConfig(l), 1, 1)).toEqual(normalizeStairConfig(l));
  });

  it('has no corner handles in the plan, its size comes from the dimensions in the panel', () => {
    const view = { scale: 1, offsetX: 0, offsetY: 0 };
    expect(objectHandles(stairAt(reported), view).corners).toHaveLength(0);
    const sofa = createPlacedObject(findCatalogItem('corner-sofa'), { x: 0, y: 0 });
    expect(objectHandles(sofa, view).corners).toHaveLength(4);
  });
});

describe('mirrored furniture', () => {
  it('mirrors every part left–right and back again', () => {
    const sofa = findCatalogItem('corner-sofa');
    const mirrored = mirroredItem(sofa);
    expect(mirrored.id).not.toBe(sofa.id);
    expect(mirrored.parts.map((part) => -part.x)).toEqual(sofa.parts.map((part) => part.x));
    // The chaise of the corner sofa is on the right; mirrored on the left
    const chaise = (item: typeof sofa) => item.parts.find((part) => part.d === 180)!;
    expect(chaise(sofa).x).toBeGreaterThan(0);
    expect(chaise(mirrored).x).toBeLessThan(0);
    expect(mirroredItem(sofa)).toBe(mirrored); // cached: one 3D model for all mirrored sofas
  });

  it('toggles with undo and keeps the setting when duplicating', () => {
    const sofa = createPlacedObject(findCatalogItem('corner-sofa'), { x: 0, y: 0 });
    const services = servicesFor(projectWithObjects([sofa]));
    mirrorObjects(services, [sofa.id]);
    expect(services.project.project.floors[0]!.objects[0]!.mirrored).toBe(true);
    duplicateObjects(services, [sofa.id]);
    expect(services.project.project.floors[0]!.objects[1]!.mirrored).toBe(true);
    services.project.undo();
    mirrorObjects(services, [sofa.id]);
    expect(services.project.project.floors[0]!.objects[0]!.mirrored).toBeUndefined();
  });
});

describe('placeholders', () => {
  it('are 1 m blocks whose scale is their size, with their own color', () => {
    const block = { ...createPlacedObject(findCatalogItem('placeholder'), { x: 0, y: 0 }), scale: { x: 0.7, y: 0.65, z: 1.9 } };
    expect(objectSize(block)).toEqual({ width: 70, depth: 65, height: 190 });
    expect(objectItem(block).parts[0]!.color).toBe(PLACEHOLDER_COLOR);
    const colored = objectItem({ ...block, color: '#ff0000' });
    expect(colored.parts[0]!.color).toBe('#ff0000');
    expect(colored.id).not.toBe('placeholder');
  });

  it('get a label and a color in the panel, other furniture does not', () => {
    const block = createPlacedObject(findCatalogItem('placeholder'), { x: 0, y: 0 });
    const sofa = createPlacedObject(findCatalogItem('sofa-3'), { x: 300, y: 0 });
    const services = servicesFor(projectWithObjects([block, sofa]));
    setObjectLabel(services, [block.id, sofa.id], '  Zählerschrank ');
    setObjectColor(services, [block.id, sofa.id], '#AABBCC');
    const [a, b] = services.project.project.floors[0]!.objects;
    expect(a).toMatchObject({ label: 'Zählerschrank', color: '#aabbcc' });
    expect(b!.label).toBeUndefined();
    expect(b!.color).toBeUndefined();
  });
});

describe('turning the whole plan', () => {
  /** Two floors and a shed roof: an L-shaped ground floor and a smaller upper floor. */
  function twoFloors(): Project {
    const project = createEmptyProject();
    const ground = floorWith(loop([{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 400 }, { x: 400, y: 400 }, { x: 400, y: 900 }, { x: 0, y: 900 }]), {
      objects: [{ ...createPlacedObject(findCatalogItem('sofa-3'), { x: 200, y: 200 }), rotation: 0 }],
    });
    const upper = { ...floorWith(loop(rect(0, 0, 800, 400))), id: 'upper', elevation: 280, roof: { kind: 'shed', pitch: 15, overhang: 40, ridge: 'x' } as Roof };
    return {
      ...project,
      floors: [ground, upper],
      site: { areas: [{ id: 'terrace', kind: 'terrace', polygon: rect(820, 0, 1000, 300) }], parcels: [{ id: 'plot', main: true, label: 'Flurstück', polygon: rect(-500, -500, 1500, 1500) }] },
    };
  }

  it('keeps a garage door running into the garage when the plan is turned by an odd angle', () => {
    const walls = loop(rect(0, 0, 600, 600));
    const garage = floorWith(walls, {
      openings: [{ id: 'tor', wallId: walls[3]!.id, kind: 'door', offset: 300, width: 500, height: 212.5, sillHeight: 0, doorStyle: 'garage' }],
    });
    const project = { ...createEmptyProject(), floors: [garage] };
    const swingOf = (floor: Floor) => doorLayout(floor.walls[3]!, floor.openings[0]!, floor.rooms)!.swing;
    // Before: the left wall, the door runs into the garage (+x)
    expect(swingOf(garage).x).toBeGreaterThan(0.99);
    const turned = rotatePlan(project, 182.5).apply(project).floors[0]!;
    const expected = rotateVec({ x: 1, y: 0 }, (182.5 * Math.PI) / 180);
    expect(swingOf(turned).x).toBeCloseTo(expected.x, 3);
    expect(swingOf(turned).y).toBeCloseTo(expected.y, 3);
  });

  it('turns walls, rooms, furniture and garden around the middle of the house, the plot stays', () => {
    const project = twoFloors();
    const command = rotatePlan(project, 90);
    const turned = command.apply(project);
    const ground = turned.floors[0]!;
    // Middle of the house: (400, 450). (0, 0) → (850, 50)
    expect(ground.walls[0]!.start).toEqual({ x: 850, y: 50 });
    expect(ground.objects[0]!.rotation).toBe(90);
    // Areas do not change
    const area = (floor: Floor) => floor.rooms.reduce((sum, room) => sum + roomAreaSquareMeters(room), 0);
    expect(area(ground)).toBeCloseTo(area(project.floors[0]!), 6);
    expect(turned.site.areas[0]!.polygon[0]).toEqual({ x: 850, y: 870 });
    expect(turned.site.parcels).toBe(project.site.parcels);
    // Undo gives back the original
    expect(command.revert(turned)).toEqual(project);
  });

  it('turns the roof with the house: quarter turns swap the ridge, the rest becomes the roof angle', () => {
    const shed: Roof = { kind: 'shed', pitch: 15, overhang: 40, ridge: 'x' };
    expect(turnRoof(shed, 90)).toEqual({ ...shed, ridge: 'y', flipped: true });
    expect(turnRoof(shed, 180)).toEqual({ ...shed, flipped: true });
    expect(turnRoof(turnRoof(shed, 90), 270)).toEqual(shed);
    expect(turnRoof(shed, 30)).toEqual({ ...shed, angle: 30 });
    expect(turnRoof({ ...shed, angle: 30 }, 75)).toEqual({ ...shed, ridge: 'y', flipped: true, angle: 15 });
    expect(turnRoof({ ...shed, angle: 30 }, -30)).toEqual(shed);
  });

  it('builds a roof turned with the house at an odd angle', () => {
    const floor = floorWith(loop(rect(0, 0, 600, 400)));
    const roof: Roof = { kind: 'gable', pitch: 30, overhang: 0, ridge: 'x' };
    const project = { ...createEmptyProject(), floors: [{ ...floor, roof }] };
    const turned = rotatePlan(project, 30).apply(project).floors[0]!;
    expect(turned.roof?.angle).toBe(30);
    // Measured in its own directions the turned roof is as big as before
    const bounds = roofBounds(turned, turned.roof)!;
    expect(bounds.maxX - bounds.minX).toBeCloseTo(630, 0);
    expect(bounds.maxY - bounds.minY).toBeCloseTo(430, 0);
    const group = buildRoof(turned, turned.roof!, surfaces(), createMaterials().fascia)!;
    expect(group.rotation.y).toBeCloseTo((-30 * Math.PI) / 180, 6);
  });

  it('runs as one undo step from the panel', () => {
    const services = servicesFor(twoFloors());
    const before = services.project.project;
    rotateWholePlan(services, 45);
    expect(services.project.project).not.toBe(before);
    services.project.undo();
    expect(services.project.project).toEqual(before);
    const undone = services.project.project;
    rotateWholePlan(services, 360);
    expect(services.project.project).toBe(undone);
  });
});

describe('turning the 2D view', () => {
  const view = { scale: 0.5, offsetX: 100, offsetY: 50, rotation: 30 };

  it('converts between plan and screen both ways', () => {
    const p = { x: 123, y: -456 };
    const back = screenToWorld(view, worldToScreen(view, p));
    expect(back.x).toBeCloseTo(p.x, 6);
    expect(back.y).toBeCloseTo(p.y, 6);
    // A quarter turn clockwise: plan x points down on screen
    const quarter = { scale: 1, offsetX: 0, offsetY: 0, rotation: 90 };
    const s = worldToScreen(quarter, { x: 100, y: 0 });
    expect(s.x).toBeCloseTo(0, 6);
    expect(s.y).toBeCloseTo(100, 6);
  });

  it('keeps the point under the finger when zooming and turning', () => {
    const anchor = { x: 400, y: 300 };
    const world = screenToWorld(view, anchor);
    for (const next of [zoomAt(view, anchor, 1.7), rotateViewAt(view, anchor, 120)]) {
      const s = worldToScreen(next, world);
      expect(s.x).toBeCloseTo(anchor.x, 6);
      expect(s.y).toBeCloseTo(anchor.y, 6);
    }
    expect(rotateViewAt(view, anchor, 360).rotation).toBeUndefined();
  });

  it('fits a plan into the canvas also when the view is turned', () => {
    const fitted = fitBounds({ minX: 0, minY: 0, maxX: 1000, maxY: 200 }, 800, 600, 50, 90);
    for (const corner of rect(0, 0, 1000, 200)) {
      const s = worldToScreen(fitted, corner);
      expect(s.x).toBeGreaterThanOrEqual(49.9);
      expect(s.x).toBeLessThanOrEqual(750.1);
      expect(s.y).toBeGreaterThanOrEqual(49.9);
      expect(s.y).toBeLessThanOrEqual(550.1);
    }
  });

  it('only changes the view, not the plan', () => {
    const services = servicesFor(createEmptyProject());
    services.editor.set({ viewportWidth: 800, viewportHeight: 600 });
    const project = services.project.project;
    rotateView(services, 90);
    expect(services.editor.get().view.rotation).toBe(90);
    rotateView(services, null);
    expect(services.editor.get().view.rotation).toBeUndefined();
    expect(services.project.project).toBe(project);
  });
});

describe('roofs that follow the house', () => {
  it('finds the outer outline of an L-shaped house along the outer wall faces', () => {
    const walls = loop([{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 400 }, { x: 400, y: 400 }, { x: 400, y: 900 }, { x: 0, y: 900 }]);
    const [outline] = detectOutlines(walls);
    expect(outline).toHaveLength(6);
    expect(boundsOf(outline!)).toEqual({ minX: -15, minY: -15, maxX: 815, maxY: 915 });
    // L-shape: much less than the rectangle around it
    expect(polygonArea(outline!)).toBeCloseTo(830 * 430 + 430 * 500, 0);
    expect(polygonArea(offsetPolygon(rect(0, 0, 100, 100), 10))).toBeCloseTo(120 * 120, 6);
  });

  it('builds the flat roof of an L-shaped house only over the house', () => {
    const floor = floorWith(loop([{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 400 }, { x: 400, y: 400 }, { x: 400, y: 900 }, { x: 0, y: 900 }]));
    const roof: Roof = { kind: 'flat', pitch: 0, overhang: 0, ridge: 'x' };
    const group = buildRoof(floor, roof, surfaces(), createMaterials().fascia)!;
    const covering = group.getObjectByName('roof-covering') as THREE.Mesh;
    // No roof over the empty corner (600, 650) of the L: cast a ray down there
    const ray = new THREE.Raycaster(new THREE.Vector3(6, 10, 6.5), new THREE.Vector3(0, -1, 0));
    expect(ray.intersectObject(covering)).toHaveLength(0);
    const inside = new THREE.Raycaster(new THREE.Vector3(2, 10, 6.5), new THREE.Vector3(0, -1, 0));
    expect(inside.intersectObject(covering).length).toBeGreaterThan(0);
  });

  it('gives the parts of a lower floor without a floor above a flat roof (garage next to the house)', () => {
    // Ground floor: house 0..800 × 0..600 plus garage 800..1400; upper floor only over the house
    const groundWalls = [
      ...loop(rect(0, 0, 1400, 600)),
      createWall({ x: 800, y: 0 }, { x: 800, y: 600 }, { thickness: 24, height: 255 }),
    ];
    const ground = floorWith(groundWalls);
    const upper = floorWith(loop(rect(0, 0, 800, 600)));
    const garage = uncoveredAreas(ground, upper);
    expect(garage.length).toBeGreaterThan(0);
    expect(boundsOf(garage.flat())!.minX).toBeGreaterThan(800);
    const garageRoom = ground.rooms.find((room) => boundsOf(room.polygon)!.minX > 800)!;
    // All of the garage except the 3 cm under the outer face of the upper floor's wall
    expect(garage.reduce((sum, piece) => sum + polygonArea(piece), 0)).toBeGreaterThan(polygonArea(garageRoom.polygon) * 0.99);
    const group = buildFloorRoof(ground, upper, surfaces(), createMaterials().fascia)!;
    const box = new THREE.Box3().setFromObject(group);
    expect(box.min.x).toBeGreaterThan(7.9); // nothing over the two-storey part
    expect(box.max.y).toBeGreaterThan(2.8); // on top of the ceiling slab, with a parapet
    // The top floor keeps its normal roof; a floor without walls above has none
    expect(buildFloorRoof(upper, undefined, surfaces(), createMaterials().fascia)).toBeNull();
  });

  it('also roofs the part of a room that reaches out from under the upper floor (reported: slot in the roof)', () => {
    // Like the reported house: a hallway runs from under the upper floor out to the granny flat. Its label
    // point lies under the upper floor, so it used to count as covered and its outer part stayed open.
    // The plan is also turned by 182.5°, so no wall runs along an axis.
    const turnAll = (points: readonly Vec2[]) => points.map((p) => rotateVec(p, (182.5 * Math.PI) / 180));
    const wall = (a: Vec2, b: Vec2) => createWall(turnAll([a])[0]!, turnAll([b])[0]!, { thickness: 24, height: 255 });
    const groundWalls = [
      // Outer walls split where the inner walls meet them, as in the reported file
      ...turnAll([
        { x: 0, y: 0 }, { x: 800, y: 0 }, { x: 1400, y: 0 }, { x: 1400, y: 200 }, { x: 1400, y: 300 }, { x: 1400, y: 600 },
        { x: 800, y: 600 }, { x: 0, y: 600 }, { x: 0, y: 300 }, { x: 0, y: 200 },
      ]).map((p, i, all) => createWall(p, all[(i + 1) % all.length]!, { thickness: 30, height: 255 })),
      wall({ x: 0, y: 200 }, { x: 1400, y: 200 }), // hallway 0..1400 × 200..300 across the whole house
      wall({ x: 0, y: 300 }, { x: 1400, y: 300 }),
      wall({ x: 800, y: 0 }, { x: 800, y: 200 }),
      wall({ x: 800, y: 300 }, { x: 800, y: 600 }),
    ];
    const ground = floorWith(groundWalls);
    const upper = floorWith(turnAll(rect(0, 0, 800, 600)).map((p, i, all) => createWall(p, all[(i + 1) % all.length]!, { thickness: 30, height: 255 })));
    const hallway = ground.rooms.find((room) => {
      const b = boundsOf(turnAll(room.polygon))!;
      return b.maxX - b.minX > 1000;
    })!;
    expect(hallway).toBeDefined();
    const group = buildFloorRoof(ground, upper, surfaces(), createMaterials().fascia)!;
    const covering = group.getObjectByName('roof-covering')!;
    group.updateMatrixWorld(true);
    // Every point of the flat part of the house (x 830..1370 before turning) is under the covering
    const missed: Vec2[] = [];
    for (let x = 830; x <= 1370; x += 20) {
      for (let y = 20; y <= 580; y += 20) {
        const p = turnAll([{ x, y }])[0]!;
        const ray = new THREE.Raycaster(new THREE.Vector3(p.x / 100, 10, p.y / 100), new THREE.Vector3(0, -1, 0));
        if (ray.intersectObject(covering).length === 0) missed.push({ x, y });
      }
    }
    expect(missed).toEqual([]);
    // The parapet runs without notches along the outer walls, also where inner walls meet them
    // (reported: steps and wedges in the parapet edge)
    const parapet = group.getObjectByName('roof-gables')!;
    const gaps: Vec2[] = [];
    const along = [
      ...Array.from({ length: 28 }, (_, i) => ({ x: 830 + i * 20, y: 7 })), // back wall, inner half
      ...Array.from({ length: 28 }, (_, i) => ({ x: 830 + i * 20, y: 593 })), // front wall, inner half
      ...Array.from({ length: 116 }, (_, i) => ({ x: 1393, y: 10 + i * 5 })), // end wall across the hallway joints
    ];
    for (const point of along) {
      const p = turnAll([point])[0]!;
      const ray = new THREE.Raycaster(new THREE.Vector3(p.x / 100, 10, p.y / 100), new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObject(parapet)[0];
      if (!hit || Math.abs(hit.point.y - (280 + 35) / 100) > 0.01) gaps.push(point);
    }
    expect(gaps).toEqual([]);
    // Nothing on top of the two-storey part
    const under = turnAll([{ x: 400, y: 250 }])[0]!;
    const ray = new THREE.Raycaster(new THREE.Vector3(under.x / 100, 10, under.y / 100), new THREE.Vector3(0, -1, 0));
    expect(ray.intersectObject(group, true).length).toBe(0);
  });
});
