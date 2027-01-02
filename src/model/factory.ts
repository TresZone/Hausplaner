import { createId } from './ids';
import { pointInPolygon } from '../utils/geometry';
import { detectRooms, reconcileRooms } from './rooms';
import { wallSideRooms } from './surfaces';
import { MODEL_VERSION, type Floor, type Opening, type OpeningKind, type PlacedObject, type Project, type ProjectMode, type Room, type Vec2, type Wall } from './types';

export const DEFAULT_WALL_THICKNESS = 24;
export const DEFAULT_WALL_HEIGHT = 250;
export const DEFAULT_FLOOR_HEIGHT = 275;

export interface OpeningSize {
  readonly width: number;
  readonly height: number;
  readonly sillHeight: number;
}

/** Standard German shell opening sizes (Baurichtmaß), e.g. door 88,5 × 201 cm. */
export const DEFAULT_DOOR: OpeningSize = { width: 88.5, height: 201, sillHeight: 0 };
/** Usual cellar window, high up under the ceiling. */
export const CELLAR_WINDOW: OpeningSize = { width: 100, height: 50, sillHeight: 170 };
export const DEFAULT_WINDOW: OpeningSize = { width: 126, height: 138.5, sillHeight: 90 };

export function createFloor(name: string, elevation = 0): Floor {
  return {
    id: createId('floor'),
    name,
    elevation,
    height: DEFAULT_FLOOR_HEIGHT,
    walls: [],
    openings: [],
    rooms: [],
    objects: [],
  };
}

export function createEmptyProject(name = 'Neues Projekt', mode: ProjectMode = 'offline'): Project {
  return {
    version: MODEL_VERSION,
    id: createId('project'),
    name,
    floors: [createFloor('Erdgeschoss')],
    materials: [],
    site: { areas: [] },
    mode,
  };
}

export interface WallOptions {
  thickness?: number;
  height?: number;
}

export function createWall(start: Vec2, end: Vec2, options: WallOptions = {}): Wall {
  return {
    id: createId('wall'),
    start,
    end,
    thickness: options.thickness ?? DEFAULT_WALL_THICKNESS,
    height: options.height ?? DEFAULT_WALL_HEIGHT,
  };
}

export function createOpening(
  kind: OpeningKind,
  wallId: string,
  offset: number,
  size: OpeningSize = kind === 'door' ? DEFAULT_DOOR : DEFAULT_WINDOW,
  flags: Pick<Opening, 'swingFlipped' | 'hingeFlipped'> = {},
): Opening {
  return { id: createId(kind), wallId, kind, offset, ...size, ...flags };
}

/**
 * Small example floor (10 m × 8 m with interior walls, doors and windows), the ground floor of the first sample
 * house. Kept as a compact, well-known plan for tests; the sample house itself is built in sampleProject.ts.
 */
export function createSampleFloor(base: Floor): Floor {
  const walls = createSampleWalls();
  const [top, right, bottom, left, middle, innerRight, innerLeft, innerLeftVertical] = walls;
  const openings: Opening[] = [];
  if (top && right && bottom && left && middle && innerRight && innerLeft && innerLeftVertical) {
    openings.push(
      createOpening('door', bottom.id, 525, { width: 101, height: 213.5, sillHeight: 0 }),
      createOpening('window', top.id, 300, { width: 201, height: 138.5, sillHeight: 90 }),
      createOpening('window', top.id, 800),
      createOpening('window', right.id, 225),
      createOpening('window', right.id, 625),
      createOpening('window', left.id, 150, { width: 101, height: 126, sillHeight: 100 }),
      createOpening('door', middle.id, 85, DEFAULT_DOOR, { swingFlipped: true }),
      createOpening('door', middle.id, 650, DEFAULT_DOOR, { swingFlipped: true, hingeFlipped: true }),
      createOpening('door', innerLeft.id, 250, { width: 76, height: 201, sillHeight: 0 }),
    );
  }
  const rooms = reconcileRooms([], detectRooms(walls));
  const names: Array<[Vec2, string]> = [
    [{ x: 100, y: 100 }, 'Wohnen / Essen'],
    [{ x: 800, y: 200 }, 'Schlafen'],
    [{ x: 800, y: 600 }, 'Kind'],
    [{ x: 150, y: 650 }, 'Bad'],
  ];
  const namedRooms = rooms.map((room) => {
    const name = names.find(([point]) => pointInPolygon(point, room.polygon))?.[1] ?? room.name;
    return { ...room, name, ...SAMPLE_ROOM_MATERIALS[name]?.surfaces };
  });
  return {
    ...base,
    walls: applySampleWallMaterials(walls, namedRooms),
    openings,
    objects: createSampleFurniture(),
    rooms: namedRooms,
  };
}

/** Materials of the example house, so the realistic view shows some variety right away. */
const SAMPLE_ROOM_MATERIALS: Record<string, { surfaces?: Partial<Room>; walls?: string }> = {
  'Wohnen / Essen': { surfaces: { floorMaterialId: 'oak-parquet' } },
  Schlafen: { surfaces: { floorMaterialId: 'carpet-beige' }, walls: 'paint-sage' },
  Kind: { surfaces: { floorMaterialId: 'oak-light' }, walls: 'paint-blue' },
  Bad: { surfaces: { floorMaterialId: 'tiles-anthracite' }, walls: 'tiles-white' },
};

function applySampleWallMaterials(walls: readonly Wall[], rooms: readonly Room[]): Wall[] {
  return walls.map((wall) => {
    const sides = wallSideRooms(wall, rooms);
    const left = sides.left && SAMPLE_ROOM_MATERIALS[sides.left.name]?.walls;
    const right = sides.right && SAMPLE_ROOM_MATERIALS[sides.right.name]?.walls;
    return {
      ...wall,
      ...(left ? { materialLeftId: left } : {}),
      ...(right ? { materialRightId: right } : {}),
    };
  });
}

/** Walls of the example floor plan. */
export function createSampleWalls(): Wall[] {
  const outer = { thickness: 36.5 };
  const inner = { thickness: 11.5 };
  const p = (x: number, y: number): Vec2 => ({ x, y });
  return [
    createWall(p(0, 0), p(1000, 0), outer),
    createWall(p(1000, 0), p(1000, 800), outer),
    createWall(p(1000, 800), p(0, 800), outer),
    createWall(p(0, 800), p(0, 0), outer),
    createWall(p(600, 0), p(600, 800), { thickness: 17.5 }),
    createWall(p(600, 450), p(1000, 450), inner),
    createWall(p(0, 500), p(350, 500), inner),
    createWall(p(350, 500), p(350, 800), inner),
  ];
}

/** Furniture of the example floor plan (catalog ids from catalog/catalog.ts). */
export function createSampleFurniture(): PlacedObject[] {
  const place = (catalogId: string, x: number, y: number, rotation = 0, elevation = 0): PlacedObject => ({
    id: createId('object'),
    catalogId,
    position: { x, y },
    elevation,
    rotation,
    scale: { x: 1, y: 1, z: 1 },
  });
  return [
    // Wohnen / Essen: sofa corner in the west, dining area in the south-west,
    // a free path from the hallway along the stair to the bedroom door
    place('tv-board', 40.75, 180, 270),
    place('sofa-3', 300, 180, 90),
    place('rug', 165, 180, 90),
    place('coffee-table', 165, 180, 90),
    place('floor-lamp', 300, 315),
    place('bookshelf', 100, 35.75),
    place('plant-large', 240, 55),
    place('dining-table', 110, 385),
    place('chair-cantilever', 70, 315),
    place('chair-cantilever', 150, 315),
    place('chair-cantilever', 70, 455, 180),
    place('chair-cantilever', 150, 455, 180),
    place('pendant-lamp', 110, 385, 0, 160),
    // Treppe ins Obergeschoss: along the middle wall, bottom step in the north
    // (in front of the bedroom door), arrives in the south part of the gallery
    place('stair-straight', 541.25, 317.5, 180),
    // Schlafen (bed shifted east so the door swings freely)
    place('double-bed', 830, 120.75),
    place('nightstand', 717.5, 38.25),
    place('nightstand', 942.5, 38.25),
    place('wardrobe', 850, 414.25, 180),
    place('plant-small', 960, 85),
    // Kind
    place('single-bed', 879.25, 515, 90),
    place('desk', 760, 746.75, 180),
    place('office-chair', 760, 690, 180),
    place('rug-round', 850, 650),
    // Bad
    place('bathtub', 103.25, 744.25, 180),
    place('toilet', 313.25, 720, 90),
    place('washbasin', 42.25, 555, 270),
    place('washing-machine', 314.25, 640, 90),
    // Garten
    place('garden-table', 780, 960),
    place('garden-chair', 740, 885),
    place('garden-chair', 820, 885),
    place('garden-chair', 740, 1035, 180),
    place('garden-chair', 820, 1035, 180),
    place('parasol', 780, 960),
    place('tree', -260, 300),
    place('shrub', 1130, 700),
  ];
}
