import { createEmptyProject, createOpening, createSampleFloor, createWall, DEFAULT_DOOR } from './factory';
import { createId } from './ids';
import { addFloorOnTop, createSiteArea, DEFAULT_ROOF } from './projectCommands';
import { detectRooms, reconcileRooms } from './rooms';
import { pointInPolygon } from '../utils/geometry';
import type { Floor, Parcel, PlacedObject, Project, Vec2 } from './types';

/**
 * Example house: ground floor (see createSampleFloor), an upper floor reached by a straight stair,
 * a gable roof and a garden with terrace, path, flower bed and pond.
 */
export function createSampleProject(): Project {
  const empty = createEmptyProject('Beispielhaus');
  const ground = createSampleFloor(empty.floors[0]!);
  const withGround: Project = { ...empty, floors: [ground] };
  const { command } = addFloorOnTop(withGround);
  const stacked = command.apply(withGround);
  const upper = stacked.floors[1]!;
  const floors = [stacked.floors[0]!, createSampleUpperFloor(upper)];
  return {
    ...stacked,
    floors: floors.map((floor, i) => (i === floors.length - 1 ? { ...floor, roof: { ...DEFAULT_ROOF } } : floor)),
    site: { areas: createSampleGarden(), parcels: createSampleParcels() },
  };
}

/**
 * A made-up plot around the house and garden with three neighbours (no real place, no map link), so the
 * sample and the tour show what a loaded plot looks like without contacting any server.
 */
function createSampleParcels(): Parcel[] {
  const p = (x: number, y: number): Vec2 => ({ x, y });
  const parcel = (main: boolean, number: string, polygon: Vec2[]): Parcel => ({
    id: createId('parcel'),
    main,
    label: `Flurstück ${number}`,
    district: 'Musterhausen',
    flur: '1',
    number,
    polygon,
  });
  return [
    parcel(true, '123/4', [p(-620, -480), p(1320, -520), p(1360, 1520), p(-600, 1480)]),
    parcel(false, '123/3', [p(-2100, -450), p(-620, -480), p(-600, 1480), p(-2080, 1450)]),
    parcel(false, '124', [p(1320, -520), p(2850, -550), p(2880, 1550), p(1360, 1520)]),
    parcel(false, '131/2', [p(-2080, 1450), p(2880, 1550), p(2900, 2900), p(-2060, 2850)]),
  ];
}

/** Upper floor: open gallery around the stairwell, bathroom, two bedrooms. */
function createSampleUpperFloor(base: Floor): Floor {
  const p = (x: number, y: number): Vec2 => ({ x, y });
  const inner = { thickness: 11.5 };
  const middle = createWall(p(600, 0), p(600, 800), { thickness: 17.5 });
  const right = createWall(p(600, 450), p(1000, 450), inner);
  const bathTop = createWall(p(0, 500), p(350, 500), inner);
  const bathSide = createWall(p(350, 500), p(350, 800), inner);
  const walls = [...base.walls, middle, right, bathTop, bathSide];
  const outer = (x: number, y: number) =>
    base.walls.find((wall) => Math.abs(wall.start.x - x) < 1 && Math.abs(wall.start.y - y) < 1);
  const top = outer(0, 0);
  const rightOuter = outer(1000, 0);
  const bottom = outer(1000, 800);
  const left = outer(0, 800);
  const openings = [
    createOpening('door', middle.id, 85, DEFAULT_DOOR, { swingFlipped: true }),
    createOpening('door', middle.id, 650, DEFAULT_DOOR, { swingFlipped: true, hingeFlipped: true }),
    createOpening('door', bathSide.id, 150, { width: 76, height: 201, sillHeight: 0 }),
    ...(top ? [createOpening('window', top.id, 250, { width: 201, height: 138.5, sillHeight: 90 }), createOpening('window', top.id, 800)] : []),
    ...(rightOuter ? [createOpening('window', rightOuter.id, 225), createOpening('window', rightOuter.id, 625)] : []),
    ...(bottom ? [createOpening('window', bottom.id, 200), createOpening('window', bottom.id, 525)] : []),
    ...(left ? [createOpening('window', left.id, 150, { width: 101, height: 126, sillHeight: 100 })] : []),
  ];
  const names: Array<[Vec2, string, Partial<Floor['rooms'][number]>]> = [
    [p(100, 100), 'Galerie', { floorMaterialId: 'oak-light' }],
    [p(800, 200), 'Eltern', { floorMaterialId: 'carpet-grey' }],
    [p(800, 600), 'Gäste', { floorMaterialId: 'oak-parquet' }],
    [p(150, 650), 'Bad OG', { floorMaterialId: 'tiles-sand' }],
  ];
  const rooms = reconcileRooms([], detectRooms(walls)).map((room) => {
    const entry = names.find(([point]) => pointInPolygon(point, room.polygon));
    return entry ? { ...room, name: entry[1], ...entry[2] } : room;
  });
  return { ...base, walls, openings, rooms, objects: createSampleUpperFurniture() };
}

function createSampleUpperFurniture(): PlacedObject[] {
  const place = (catalogId: string, x: number, y: number, rotation = 0, elevation = 0): PlacedObject => ({
    id: createId('object'),
    catalogId,
    position: { x, y },
    elevation,
    rotation,
    scale: { x: 1, y: 1, z: 1 },
  });
  return [
    // Galerie
    place('desk', 150, 53.25),
    place('office-chair', 150, 115, 180),
    place('office-shelf', 38.25, 200, 270),
    place('armchair', 330, 300, 200),
    place('rug-round', 250, 260),
    place('ceiling-lamp', 250, 260, 0, 238),
    // Eltern
    place('double-bed', 830, 120.75),
    place('nightstand', 717.5, 38.25),
    place('nightstand', 942.5, 38.25),
    place('wardrobe', 850, 414.25, 180),
    place('ceiling-lamp', 830, 225, 0, 238),
    // Gäste
    place('single-bed', 936.75, 600, 0),
    place('dresser', 700, 774.25, 180),
    place('ceiling-lamp', 800, 625, 0, 238),
    // Bad OG
    place('shower', 63.25, 563.25),
    place('toilet', 313.25, 720, 90),
    place('washbasin', 150, 757.75, 180),
  ];
}

function createSampleGarden() {
  const p = (x: number, y: number): Vec2 => ({ x, y });
  return [
    createSiteArea('terrace', [p(620, 818), p(980, 818), p(980, 1120), p(620, 1120)]),
    // Path centered on the front door (door center x = 475)
    createSiteArea('paving', [p(420, 818), p(530, 818), p(530, 1350), p(420, 1350)]),
    createSiteArea('bed', [p(-160, 80), p(-50, 80), p(-50, 720), p(-160, 720)]),
    createSiteArea('water', [p(-420, 520), p(-300, 470), p(-200, 540), p(-210, 680), p(-330, 720), p(-430, 640)]),
    createSiteArea('gravel', [p(1018, 0), p(1080, 0), p(1080, 818), p(1018, 818)]),
  ];
}
