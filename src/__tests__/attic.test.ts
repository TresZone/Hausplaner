import { describe, expect, it } from 'vitest';
import { placeFromCatalog, setRoof, setRoofElementSize, type EditorServices } from '../editor2d/actions';
import { projectFileV17 } from '../io/projectFile';
import { parseProject, parseProjectWithReport, serializeProject } from '../io/projectJson';
import { atticOf, atticShape, ceilingAt, hasAtticRooms, isRoofElement } from '../model/attic';
import { atticPlan, floorLivingArea } from '../model/atticPlan';
import { buildingProject, isLoft } from '../model/building';
import { fitRoofElement, newRoofElement, roofElementSize } from '../model/roofElements';
import { solarLayout } from '../model/solar';
import { MODEL_VERSION, type Floor, type Project, type Roof } from '../model/types';
import { hitsPart } from '../model/solarYield';
import { objectCorners } from '../catalog/placement';
import { polygonArea } from '../utils/geometry';
import { EditorStore } from '../editor2d/editorState';
import { ProjectStore } from '../model/projectStore';
import { withSharedCorners } from '../viewer3d/atticScene';
import { shadeSources } from '../viewer3d/solarObstacles';
import houseExample from '../../docs/beispiel-haus-komplett.hausplan.json?raw';
import { ATTIC_ROOF, atticHouse, placed, topFloor } from './atticHouse';

const TAN = Math.tan((42 * Math.PI) / 180);
const servicesFor = (project: Project): EditorServices => ({ project: new ProjectStore(project), editor: new EditorStore(topFloor(project).id) });
const objectsOf = (project: Project, catalogId: string) => topFloor(project).objects.filter((object) => object.catalogId === catalogId);

describe('space under the roof', () => {
  it('starts at the knee wall and rises with the pitch up to the flat ceiling', () => {
    const attic = atticShape(topFloor(atticHouse()))!;
    // The outer walls are 30 cm thick, their inner face is at y = 30
    expect(ceilingAt(attic, { x: 300, y: 30 })).toBeCloseTo(100, 0);
    expect(ceilingAt(attic, { x: 300, y: 130 })).toBeCloseTo(100 + 100 * TAN, 0);
    expect(ceilingAt(attic, { x: 300, y: 670 })).toBeCloseTo(100 + 100 * TAN, 0);
    expect(ceilingAt(attic, { x: 300, y: 400 })).toBe(250);
    const open = atticShape(topFloor(atticHouse({ roof: { open: true } })))!;
    expect(ceilingAt(open, { x: 300, y: 400 })).toBeCloseTo(100 + 370 * TAN, 0);
  });

  it('follows a ridge in the other direction and a shed roof', () => {
    const across = atticShape(topFloor(atticHouse({ roof: { ridge: 'y', pitch: 30 } })))!;
    expect(ceilingAt(across, { x: 30, y: 400 })).toBeCloseTo(100, 0);
    expect(ceilingAt(across, { x: 300, y: 30 })).toBe(250);
    const shed = atticShape(topFloor(atticHouse({ roof: { kind: 'shed', pitch: 15, open: true } })))!;
    const heights = [30, 770].map((y) => ceilingAt(shed, { x: 300, y }));
    expect(Math.min(...heights)).toBeCloseTo(100, 0);
    expect(Math.max(...heights)).toBeCloseTo(100 + 740 * Math.tan(Math.PI / 12), 0);
  });

  it('leaves houses without attic settings exactly as they were', () => {
    const { knee: _knee, ...plain } = ATTIC_ROOF;
    const house = atticHouse();
    const project = { ...house, floors: [house.floors[0]!, { ...topFloor(house), roof: plain as Roof }] };
    expect(hasAtticRooms(topFloor(project))).toBe(false);
    expect(buildingProject(project)).toBe(project);
    expect(atticPlan(topFloor(project))).toBeNull();
  });

  it('counts the living area: nothing below 1 m, half below 2 m', () => {
    const floor = topFloor(atticHouse({ inner: false, roof: { knee: 40 } }));
    const under = (height: number) => (height - 40) / TAN;
    // The room is 940 × 740 cm; on both sides 1 m high after under(100), 2 m high after under(200)
    const expected = (940 * (740 - 2 * under(200)) + 2 * 940 * (under(200) - under(100)) * 0.5) / 10000;
    expect(floorLivingArea(floor)).toBeCloseTo(expected, 1);
    const lines = atticPlan(floor)!.lines;
    expect(lines.map((line) => line.height)).toEqual([100, 200]);
    for (const line of lines) {
      expect(line.segments.reduce((sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0)).toBeCloseTo(2 * 940, 0);
    }
  });
});

describe('roof windows and dormers', () => {
  const KINDS = ['roof-window', 'dormer-gable', 'dormer-shed', 'dormer-flat'];

  it('are set on the slope, looking down it, and fitting them again changes nothing', () => {
    const floor = topFloor(atticHouse());
    for (const id of KINDS) {
      for (const [y, rotation] of [[150, 180], [650, 0]] as const) {
        const object = newRoofElement(floor, id, { x: 300, y })!;
        expect(object.rotation, id).toBe(rotation);
        expect(fitRoofElement(floor, object), id).toBe(object);
        for (const corner of objectCorners(object)) {
          expect(corner.y, id).toBeGreaterThanOrEqual(-0.1);
          expect(corner.y, id).toBeLessThanOrEqual(800.1);
          expect(corner.x, id).toBeGreaterThanOrEqual(29);
        }
      }
    }
  });

  it('are moved back onto the roof when an assistant puts them across the ridge or the wall', () => {
    const floor = topFloor(atticHouse());
    for (const id of KINDS) {
      const fitted = fitRoofElement(floor, placed(id, 20, 395, 77, { elevation: 120 }))!;
      expect(fitted.elevation).toBe(0);
      expect(fitted.rotation).toBe(180);
      const ys = objectCorners(fitted).map((corner) => corner.y);
      expect(Math.max(...ys), id).toBeLessThanOrEqual(400.1);
    }
  });

  it('raise the ceiling inside a dormer and nowhere else', () => {
    const plain = atticShape(topFloor(atticHouse()))!;
    for (const id of KINDS.slice(1)) {
      const project = atticHouse({ elements: [[id, 300, 650]] });
      const attic = atticShape(topFloor(project))!;
      const [dormer] = attic.dormers;
      const { x } = objectsOf(project, id)[0]!.position;
      expect(ceilingAt(attic, { x, y: 740 }), id).toBeGreaterThan(ceilingAt(plain, { x, y: 740 }) + 60);
      expect(ceilingAt(attic, { x: 800, y: 740 }), id).toBeCloseTo(ceilingAt(plain, { x: 800, y: 740 }), 3);
      expect(dormer!.window!.height, id).toBeGreaterThan(40);
    }
  });

  it('stay out of the roof of a flat house', () => {
    const house = atticHouse({ roof: { kind: 'flat', pitch: 0 } });
    expect(newRoofElement(topFloor(house), 'dormer-gable', { x: 300, y: 650 })).toBeNull();
  });
});

describe('the house as built', () => {
  it('has a loft to walk in above the flat ceiling once there is an attic ladder', () => {
    expect(buildingProject(atticHouse()).floors.some(isLoft)).toBe(false);
    const project = atticHouse({ objects: [placed('attic-ladder', 300, 400)] });
    const built = buildingProject(project);
    expect(built.floors.filter(isLoft)).toHaveLength(1);
    expect(built.floors.find(isLoft)!.elevation).toBeGreaterThanOrEqual(topFloor(project).elevation + 250);
    // Rooms open up to the ridge have no loft
    expect(buildingProject(atticHouse({ roof: { open: true }, objects: [placed('attic-ladder', 300, 400)] })).floors.some(isLoft)).toBe(false);
  });

  it('takes roof windows and dormers out of the furniture and into the shape', () => {
    const project = atticHouse({ elements: [['roof-window', 300, 150], ['dormer-shed', 300, 650]] });
    const top = buildingProject(project).floors[1]!;
    expect(top.objects.some(isRoofElement)).toBe(false);
    const attic = atticOf(top)!;
    expect(attic.windows).toHaveLength(1);
    expect(attic.dormers).toHaveLength(1);
    // Front and two cheeks
    expect(top.walls.length).toBe(topFloor(project).walls.length + 3);
    // The stored project is not touched
    expect(topFloor(project).walls).toHaveLength(5);
  });

  it('ends the cheeks of a gable dormer where its roof runs into the slope, so nothing shows in the ceiling', () => {
    const project = atticHouse({ elements: [['dormer-gable', 300, 650]] });
    const { position, scale } = objectsOf(project, 'dormer-gable')[0]!;
    const cheeks = buildingProject(project).floors[1]!.walls.filter((wall) => /:(left|right)$/.test(wall.id));
    expect(cheeks).toHaveLength(2);
    const ridgeEnd = position.y - (200 * scale.y) / 2;
    for (const cheek of cheeks) expect(Math.min(cheek.start.y, cheek.end.y)).toBeGreaterThan(ridgeEnd + 30);
  });

  it('joins pieces of a ceiling whose corners differ by rounding only', () => {
    const [a, b] = withSharedCorners([
      [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }],
      [{ x: 100.004, y: 0 }, { x: 200, y: 0 }, { x: 99.996, y: 100.003 }],
    ]);
    expect(b).toContain(a![1]);
    expect(b).toContain(a![2]);
  });

  it('keeps windows in the gable and drops or lowers those under the eave', () => {
    const house = atticHouse();
    const south = house.floors[1]!.walls[2]!;
    const tall = { ...house.floors[1]!.openings[0]!, id: 'eave', wallId: south.id, offset: 300 };
    const top: Floor = { ...topFloor(house), openings: [...topFloor(house).openings, tall] };
    const built = buildingProject({ ...house, floors: [house.floors[0]!, top] }).floors[1]!;
    for (const opening of topFloor(house).openings.filter((entry) => entry.kind === 'window')) {
      expect(built.openings).toContainEqual(expect.objectContaining({ id: opening.id, height: opening.height }));
    }
    const eave = built.openings.find((opening) => opening.id === 'eave');
    expect(eave ? eave.sillHeight + eave.height : 0).toBeLessThanOrEqual(100);
  });
});

describe('solar modules and an attic floor', () => {
  const solar = { faces: ['b' as const], module: { length: 172, width: 113, watts: 430 }, portrait: true, margin: 30 };

  it('keep clear of roof windows and dormers', () => {
    const count = (project: Project) => solarLayout(topFloor(project), topFloor(project).roof!).count;
    const plain = atticHouse({ roof: { solar } });
    const busy = atticHouse({ roof: { solar }, elements: [['dormer-gable', 300, 650], ['roof-window', 700, 650]] });
    expect(count(busy)).toBeGreaterThan(0);
    expect(count(busy)).toBeLessThan(count(plain));
  });

  it('are shaded by dormers but not by walls below the slopes', () => {
    const project = atticHouse({ elements: [['dormer-gable', 300, 650]] });
    const top = topFloor(project);
    const sources = shadeSources(project, { x: 500, y: 600 }, 0, 0);
    const hits = (x: number, y: number, z: number) => sources
      .filter((source) => source.parts.some((part) => hitsPart(part, { x, y, z: top.elevation + z }, { x: 0, y: 0, z: 1 })))
      .map((source) => source.name);
    const { position } = objectsOf(project, 'dormer-gable')[0]!;
    // From just above the slope next to the front of the dormer straight up: through its roof
    expect(hits(position.x + 5, 740, 160)).toContain('Gauben');
    // Beside the dormer nothing is above the slope: the 2.5 m walls end below the roof
    expect(hits(800, 740, 160)).toEqual([]);
  });
});

describe('changing an attic floor', () => {
  it('places, resizes and undoes roof windows and dormers', () => {
    const services = servicesFor(atticHouse());
    const window = placeFromCatalog(services, 'roof-window', { x: 300, y: 150 })!;
    const dormer = placeFromCatalog(services, 'dormer-gable', { x: 300, y: 650 })!;
    expect(objectsOf(services.project.project, 'roof-window')).toHaveLength(1);
    setRoofElementSize(services, [window.id], { width: 114, length: 140 });
    const size = roofElementSize(topFloor(services.project.project), objectsOf(services.project.project, 'roof-window')[0]!)!;
    expect(size.width).toBeCloseTo(114, 0);
    expect(size.length).toBeCloseTo(140, 0);
    services.project.undo();
    services.project.undo();
    expect(topFloor(services.project.project).objects.map((object) => object.id)).toEqual([window.id]);
    services.project.redo();
    expect(topFloor(services.project.project).objects.map((object) => object.id)).toEqual([window.id, dormer.id]);
  });

  it('keeps the length of roof windows when the pitch changes, and undo restores everything', () => {
    const services = servicesFor(atticHouse({ elements: [['roof-window', 300, 150]] }));
    const before = services.project.project;
    const length = (project: Project) => roofElementSize(topFloor(project), objectsOf(project, 'roof-window')[0]!)!.length;
    setRoof(services, { ...topFloor(before).roof!, pitch: 50 });
    expect(length(services.project.project)).toBeCloseTo(length(before), 0);
    expect(objectsOf(services.project.project, 'roof-window')[0]!.scale.y).toBeLessThan(objectsOf(before, 'roof-window')[0]!.scale.y);
    services.project.undo();
    expect(topFloor(services.project.project).objects).toEqual(topFloor(before).objects);
    expect(topFloor(services.project.project).roof).toEqual(topFloor(before).roof);
  });

  it('puts an attic ladder in folded and turned to the high side', () => {
    const services = servicesFor(atticHouse());
    const ladder = placeFromCatalog(services, 'attic-ladder', { x: 300, y: 300 })!;
    expect(ladder.folded).toBe(true);
    expect(buildingProject(services.project.project).floors.some(isLoft)).toBe(true);
  });
});

describe('plan files with an attic floor (format 20)', () => {
  it('opens a file of format 19 without changing the roof, the walls or the attic ladder in it', () => {
    const house = atticHouse({ objects: [placed('attic-ladder', 300, 400, 90)] });
    const { knee: _knee, ...roof } = ATTIC_ROOF;
    const old = { format: 'hausplaner', ...house, version: 19, floors: [house.floors[0]!, { ...topFloor(house), roof }] };
    const { project, warnings } = parseProjectWithReport(JSON.stringify(old));
    expect(warnings).toEqual([]);
    expect(project.version).toBe(MODEL_VERSION);
    expect(topFloor(project).roof).toEqual(roof);
    expect(topFloor(project).walls).toEqual(topFloor(house).walls);
    expect(topFloor(project).objects).toEqual(topFloor(house).objects);
    expect(topFloor(project).objects[0]!.folded).toBeUndefined();
  });

  it('writes and reads knee wall, open rooms, roof windows and dormers', () => {
    const house = atticHouse({ roof: { open: true, knee: 60 }, elements: [['roof-window', 300, 150], ['dormer-flat', 750, 650]] });
    const again = parseProject(serializeProject(house));
    expect(topFloor(again).roof).toEqual(topFloor(house).roof);
    expect(topFloor(again).objects).toEqual(topFloor(house).objects);
  });

  it('ignores the knee wall where there is none and limits it', () => {
    const read = (roof: object) => topFloor(parseProject(JSON.stringify({ ...atticHouse(), floors: [{ ...topFloor(atticHouse()), roof }] }))).roof!;
    expect(read({ kind: 'flat', knee: 100, open: true })).not.toHaveProperty('knee');
    expect(read({ kind: 'gable', knee: -20 }).knee).toBe(0);
    expect(read({ kind: 'gable', knee: 9999 }).knee).toBe(400);
    expect(read({ kind: 'gable', open: 'yes' })).not.toHaveProperty('open');
  });

  it('leaves everything the release cannot build out of the copy for it', async () => {
    const house = atticHouse({ roof: { open: true }, elements: [['roof-window', 300, 150]], objects: [placed('desk', 300, 400)] });
    const copy = JSON.parse(await projectFileV17(house).blob.text()) as Project;
    expect(topFloor(copy).roof).toEqual({ kind: 'gable', pitch: 42, overhang: 50, ridge: 'x' });
    expect(topFloor(copy).objects.map((object) => object.catalogId)).toEqual(['desk']);
  });

  it('builds the attic floor of the big example with dormer, roof windows and loft', () => {
    const project = parseProject(houseExample);
    const built = buildingProject(project);
    expect(built.floors.filter(isLoft)).toHaveLength(1);
    const top = topFloor(project);
    const attic = atticShape(top)!;
    expect(attic.windows).toHaveLength(3);
    expect(attic.dormers).toHaveLength(1);
    expect(floorLivingArea(top)).toBeLessThan(top.rooms.reduce((sum, room) => sum + polygonArea(room.polygon), 0) / 10000);
  });
});
