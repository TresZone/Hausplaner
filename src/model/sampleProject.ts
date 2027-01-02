import { findCatalogItem } from '../catalog/catalog';
import { cornerOffset } from './cornerWindows';
import { createEmptyProject, createOpening, createWall, type OpeningSize } from './factory';
import { createId } from './ids';
import { addCellarBelow, addFloorOnTop, createSiteArea, DEFAULT_ROOF } from './projectCommands';
import { newRoofElement } from './roofElements';
import { DEFAULT_SOLAR, goodFaces } from './solar';
import { gableRoof } from './neighbourRoof';
import { withSwitches } from './sampleSwitches';
import { splitSidewalks } from './surroundings';
import { detectRooms, reconcileRooms } from './rooms';
import { fitChimney } from './roofSurface';
import { facadeSpans, roomWallSpans, withStrip } from './wallPanels';
import { pointInPolygon } from '../utils/geometry';
import type { DesignEntry, DoorFinish, DoorStyle, Floor, Opening, OpenSides, Parcel, PlacedObject, Project, Roof, Room, SavedDesign, SiteArea, StairConfig, StairRailingStyle, Terrain, Vec2, Wall, WindowMode } from './types';

/**
 * The example house ("Beispielhaus"): a family house of 15 × 10 m with a cellar, a ground floor, an attic floor
 * under a gable roof and a loft one climbs into on an attic ladder. It is meant to show what the app can do, so new
 * features belong in here.
 *
 * Cellar: below the hallway and the living area, with light wells in front of its windows. Hobby room with a stove,
 * guest room, bathroom, wine cellar and a hall with the network cabinet.
 *
 * Ground floor: integrated garage with an SUV and a sectional door, utility room, pantry with a corner shelf and
 * a sliding door, guest WC, hallway with an open straight stair (glass railing, the cellar stair runs below it) and
 * a large open living, dining and kitchen area with a built-in fireplace, a lift-and-slide door and an awning. The
 * dining area opens into a garden room with a corner window; its flat roof carries the parents' roof terrace. A
 * single-storey annex with its own shed roof holds the technical equipment (heat pump, battery, inverter). The
 * entrance has a canopy, a lamp, the house number and a letter box on a strip of larch boards; an open passage
 * leads from the hallway to the living area.
 * Attic floor ("Dachgeschoss"): sloped ceilings over a knee wall, one dormer of each kind and roof windows;
 * parents' bedroom, two children's rooms, study with a balcony, a gallery open to the living area, a big bathroom
 * and an L-shaped landing around the stairwell, with the ladder to the loft ("Dachboden"). Outside: driveway with a
 * second car, path with a garden gate, terrace with a pergola, a garden rising gently to the back with a pond, raised
 * beds, garden shed, trees, hedges and a fence on a made-up plot with three neighbours.
 *
 * Switches, sockets, thermostats and smoke detectors of all floors are in sampleSwitches.ts.
 *
 * Plan: x to the right, y downwards (cm). The street is at the bottom (large y), the garden at the top and right.
 */
export function createSampleProject(): Project {
  const empty = createEmptyProject('Beispielhaus');
  const ground = createSampleGroundFloor(empty.floors[0]!);
  const withGround: Project = { ...empty, floors: [ground] };
  const { command } = addFloorOnTop(withGround);
  const stacked = command.apply(withGround);
  const withAttic: Project = { ...stacked, floors: [ground, createSampleAtticFloor(stacked.floors[1]!)] };
  const withCellar = addCellarBelow(withAttic).command.apply(withAttic);
  const [cellar, ...above] = withCellar.floors;
  return withSwitches({
    ...withCellar,
    floors: [createSampleCellar(cellar!), ...above].map(showLighting).map(showDecor),
    designs: [sampleKitchenDesign(showLighting(ground))],
    site: {
      areas: [...createSampleSurroundings(), ...createSampleGarden()],
      parcels: createSampleParcels(),
      terrain: createSampleTerrain(),
    },
  });
}

// Fixtures are opt-in for existing plans. Only a fresh example demonstrates
// these settings without changing a user's previous copy.
function showLighting(floor: Floor): Floor {
  const warm = { color: '#ffbb76', power: 0.85 };
  const neutral = { color: '#ffedd5', power: 0.86 };
  return {
    ...floor,
    rooms: floor.rooms.map((room) =>
      room.name === 'Wohnen / Essen / Kochen' ? { ...room, cove: { ...warm, power: 0.78, gap: 17, drop: 13 } } : room,
    ),
    objects: floor.objects.map((o) => {
      switch (o.catalogId) {
        case 'wall-cabinet':
          return { ...o, design: { upper: 'walnut', trim: 'black' }, indirect: { task: neutral } };
        case 'tall-oven':
          return { ...o, design: { body: 'walnut', trim: 'black' }, indirect: { base: warm } };
        case 'stove':
          return { ...o, design: { splash: 'marble' }, indirect: { base: warm } };
        case 'kitchen-base':
        case 'kitchen-sink':
        case 'kitchen-drawers':
        case 'dishwasher':
          return { ...o, design: { body: 'sand', trim: 'black', splash: 'marble' }, indirect: { base: warm } };
        case 'kitchen-island':
          return { ...o, design: { style: 'atelier', trim: 'black' }, indirect: { base: warm } };
        case 'boxspring-bed':
          return { ...o, indirect: { base: warm } };
        case 'mirror-round':
        case 'mirror-cabinet':
          return { ...o, indirect: { back: neutral } };
        case 'tv-board':
          return { ...o, indirect: { back: { color: '#95caff', power: 0.88 }, base: warm } };
        case 'stair-custom':
          return { ...o, indirect: { step: warm } };
        default:
          return o;
      }
    }),
  };
}

/** Rooms of the example that are decorated; the others show how it looks without. */
const DECORATED = ['Wohnen / Essen / Kochen', 'Bad', 'Eltern'];
const showDecor = (floor: Floor): Floor => ({
  ...floor,
  rooms: floor.rooms.map((room) => (DECORATED.includes(room.name) ? { ...room, decor: true } : room)),
});

/** The look of the kitchen as a template of its own ("Meine Designs"), to be used on other cabinets. */
function sampleKitchenDesign(ground: Floor): SavedDesign {
  const entries = new Map<string, DesignEntry>();
  for (const { catalogId, design } of ground.objects) {
    if (design && findCatalogItem(catalogId).category === 'kitchen') entries.set(catalogId, { catalogId, design });
  }
  return { name: 'Küche Sand und Nussbaum', entries: [...entries.values()] };
}

// ------------------------------------------------------------------ helpers

const p = (x: number, y: number): Vec2 => ({ x, y });

const OUTER = { thickness: 36.5 };
const BEARING = { thickness: 17.5 };
const PARTITION = { thickness: 11.5 };

const WINDOW: OpeningSize = { width: 126, height: 138.5, sillHeight: 90 };
const WIDE_WINDOW: OpeningSize = { width: 201, height: 138.5, sillHeight: 90 };
const HIGH_WINDOW: OpeningSize = { width: 101, height: 101, sillHeight: 110 };
const DOOR: OpeningSize = { width: 88.5, height: 201, sillHeight: 0 };
const NARROW_DOOR: OpeningSize = { width: 76, height: 201, sillHeight: 0 };
const OUTER_DOOR: OpeningSize = { width: 101, height: 213.5, sillHeight: 0 };
const GARAGE_DOOR: OpeningSize = { width: 250, height: 212.5, sillHeight: 0 };

const PASSAGE: OpeningSize = { width: 120, height: 210, sillHeight: 0 };
/** Down to the floor, with a railing in front of it upstairs. */
const TALL_WINDOW: OpeningSize = { width: 126, height: 213.5, sillHeight: 0 };
const LIFT_SLIDE_DOOR: OpeningSize = { width: 240, height: 215, sillHeight: 0 };
const TERRACE_DOOR: OpeningSize = { width: 126, height: 213.5, sillHeight: 0 };
const WIDE_PASSAGE: OpeningSize = { width: 230, height: 225, sillHeight: 0 };
/** Low sill, so one looks into the garden sitting down. */
const CORNER_WINDOW = { height: 183.5, sillHeight: 45 } as const;
const CELLAR_WINDOW: OpeningSize = { width: 100, height: 50, sillHeight: 190 };

/** A window with white frames inside and anthracite ones outside, like all windows of the house. */
const windowAt = (wall: Wall, offset: number, size: OpeningSize = WINDOW, windowMode?: WindowMode): Opening => ({
  ...createOpening('window', wall.id, offset, size),
  frameOutside: 'anthracite',
  ...(windowMode ? { windowMode } : {}),
});

/** Both halves of a window that goes round the corner where wall `a` ends and wall `b` starts. */
const cornerWindow = (a: Wall, widthA: number, b: Wall, widthB: number): Opening[] => [
  { ...windowAt(a, cornerOffset(a, widthA, 'end'), { ...CORNER_WINDOW, width: widthA }, 'fixed'), corner: 'end' },
  { ...windowAt(b, cornerOffset(b, widthB, 'start'), { ...CORNER_WINDOW, width: widthB }, 'fixed'), corner: 'start' },
];

/**
 * A door whose leaf swings towards `into` (a point in the room it opens into). `hingeAtEnd` puts the hinge at
 * the jamb nearer to the wall's end point.
 */
function door(wall: Wall, offset: number, into: Vec2, size: OpeningSize = DOOR, extra: { style?: DoorStyle; finish?: DoorFinish; hingeAtEnd?: boolean } = {}): Opening {
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  // The wall's left side (+normal) is perp(direction) = (−dy, dx)
  const side = -dy * (into.x - wall.start.x) + dx * (into.y - wall.start.y);
  const flags: Pick<Opening, 'swingFlipped' | 'hingeFlipped'> = {
    ...(side < 0 ? { swingFlipped: true } : {}),
    ...(extra.hingeAtEnd ? { hingeFlipped: true } : {}),
  };
  const opening = createOpening('door', wall.id, offset, size, flags);
  return {
    ...opening,
    ...(extra.style ? { doorStyle: extra.style } : {}),
    ...(extra.style === 'lift-slide' || extra.style === 'terrace' ? { frameOutside: 'anthracite' as const } : {}),
    ...(extra.finish ? { doorFinish: extra.finish } : {}),
  };
}

interface PlaceOptions {
  readonly elevation?: number;
  readonly railing?: StairRailingStyle;
  readonly folded?: boolean;
  readonly openSides?: OpenSides;
}

/** A catalog object at (x, y); rotation clockwise, 0 = front faces down. Height above the floor: the item's default. */
function place(catalogId: string, x: number, y: number, rotation = 0, options: PlaceOptions = {}): PlacedObject {
  return {
    id: createId('object'),
    catalogId,
    position: p(x, y),
    elevation: options.elevation ?? findCatalogItem(catalogId).elevation ?? 0,
    rotation,
    scale: { x: 1, y: 1, z: 1 },
    ...(options.railing ? { railing: options.railing } : {}),
    ...(options.folded ? { folded: true } : {}),
    ...(options.openSides ? { openSides: options.openSides } : {}),
  };
}

/** Stretched to a real size (cm) instead of the one in the catalog. */
function sized(object: PlacedObject, size: { readonly width?: number; readonly depth?: number }): PlacedObject {
  const item = findCatalogItem(object.catalogId);
  const share = (value: number | undefined, own: number) => (value === undefined ? 1 : Math.round((value / own) * 1e4) / 1e4);
  return { ...object, scale: { ...object.scale, x: share(size.width, item.width), y: share(size.depth, item.depth) } };
}

/** Both stairs of the house: the same straight flight one above the other, 100 cm wide with 15 steps. */
const SAMPLE_STAIR: StairConfig = { shape: 'straight', turn: 'left', width: 100, risers: 15, tread: 25, landingAfter: 0, landingDepth: 50, gap: 0 };
const sampleStair = (construction: 'open' | 'storage'): PlacedObject => ({
  ...place('stair-custom', SAMPLE_STAIR_CENTER.x, SAMPLE_STAIR_CENTER.y, 180, { railing: 'glass' }),
  stair: { ...SAMPLE_STAIR, construction },
});

interface RoomStyle {
  readonly name: string;
  /** A point inside the room. */
  readonly at: Vec2;
  readonly floor?: string;
  readonly walls?: string;
}

/** Detects the rooms of the walls and gives them names, floor materials and wall paint. */
function furnishRooms(walls: readonly Wall[], styles: readonly RoomStyle[]): { walls: Wall[]; rooms: Room[] } {
  const rooms = reconcileRooms([], detectRooms(walls)).map((room) => {
    const style = styles.find((entry) => pointInPolygon(entry.at, room.polygon));
    return style ? { ...room, name: style.name, ...(style.floor ? { floorMaterialId: style.floor } : {}) } : room;
  });
  const paint = (room: Room | null) => (room ? styles.find((style) => style.name === room.name)?.walls : undefined);
  const painted = walls.map((wall) => {
    // A wall side gets the room's paint only if that room is all along it: an outer wall that borders the
    // bathroom and the bedroom keeps its plain paint (a side has one material for its whole length)
    const left = paint(roomAlong(wall, rooms, 1));
    const right = paint(roomAlong(wall, rooms, -1));
    return { ...wall, ...(left ? { materialLeftId: left } : {}), ...(right ? { materialRightId: right } : {}) };
  });
  return { walls: painted, rooms };
}

/** Tiles up to 1.20 m on all walls of a room, paint above. */
function tileHalfway(floor: Floor, name: string, materialId: string): Wall[] {
  const room = floor.rooms.find((candidate) => candidate.name === name);
  const panels = room ? withStrip(roomWallSpans(floor, room), { materialId, height: 120 }) : new Map<string, never>();
  return floor.walls.map((wall) => (panels.has(wall.id) ? { ...wall, panels: panels.get(wall.id)! } : wall));
}

/** Grey plinth around the house. */
function withPlinth(floor: Floor): Wall[] {
  const panels = withStrip(facadeSpans(floor), { materialId: 'plaster-grey', height: 30 });
  return floor.walls.map((wall) => (panels.has(wall.id) ? { ...wall, panels: panels.get(wall.id)! } : wall));
}

/** The room on one side of a wall (1 = left, −1 = right) if it is the same along the whole wall, else null. */
function roomAlong(wall: Wall, rooms: readonly Room[], side: 1 | -1): Room | null {
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return null;
  const offset = wall.thickness / 2 + 4;
  const nx = (-dy / length) * side * offset;
  const ny = (dx / length) * side * offset;
  let found: Room | null = null;
  let hits = 0;
  for (const t of [0.05, 0.25, 0.5, 0.75, 0.95]) {
    const point = { x: wall.start.x + dx * t + nx, y: wall.start.y + dy * t + ny };
    const room = rooms.find((candidate) => pointInPolygon(point, candidate.polygon));
    // Near the ends a probe may land in a crossing wall: no room there, look at the others
    if (!room) continue;
    if (found && room.id !== found.id) return null;
    found = room;
    hits += 1;
  }
  return hits >= 3 ? found : null;
}

// ------------------------------------------------------------------ ground floor

/**
 * Center of the straight stair in the hallway, along the hallway's east wall. It starts at the back of the
 * hallway (bottom step in the north, with room in front of it) and arrives upstairs above the entrance,
 * where the landing leads on to every room. The stair to the cellar runs right below it, so the one in the
 * hallway has open treads.
 */
export const SAMPLE_STAIR_CENTER: Vec2 = p(641.25, 697.5);

/** Middle of the annex' west wall. */
const ANNEX_WEST = -330;
/** Middles of the garden room's outer walls: east and south. */
const GARDEN_ROOM = { east: 1860, south: 420 } as const;

function createSampleGroundFloor(base: Floor): Floor {
  const top = createWall(p(0, 0), p(1500, 0), OUTER);
  const right = createWall(p(1500, 0), p(1500, 1000), OUTER);
  const bottom = createWall(p(1500, 1000), p(0, 1000), OUTER);
  const left = createWall(p(0, 1000), p(0, 0), OUTER);
  const garageWall = createWall(p(380, 0), p(380, 1000), { thickness: 24 });
  const hallWall = createWall(p(700, 0), p(700, 1000), BEARING);
  const utilityWall = createWall(p(0, 300), p(380, 300), BEARING);
  const pantryWall = createWall(p(380, 230), p(700, 230), PARTITION);
  const hallNorth = createWall(p(380, 400), p(700, 400), PARTITION);
  // Annex for the technical equipment on the west side: one storey only, so it gets a roof of its own
  const annexNorth = createWall(p(ANNEX_WEST, 0), p(0, 0), OUTER);
  const annexWest = createWall(p(ANNEX_WEST, 300), p(ANNEX_WEST, 0), OUTER);
  const annexSouth = createWall(p(0, 300), p(ANNEX_WEST, 300), OUTER);
  // Garden room beside the dining area, one storey with a flat roof
  const gardenNorth = createWall(p(1500, 0), p(GARDEN_ROOM.east, 0), OUTER);
  const gardenEast = createWall(p(GARDEN_ROOM.east, 0), p(GARDEN_ROOM.east, GARDEN_ROOM.south), OUTER);
  const gardenSouth = createWall(p(GARDEN_ROOM.east, GARDEN_ROOM.south), p(1500, GARDEN_ROOM.south), OUTER);
  const raw = [top, right, bottom, left, garageWall, hallWall, utilityWall, pantryWall, hallNorth, annexNorth, annexWest, annexSouth, gardenNorth, gardenEast, gardenSouth];

  const openings: Opening[] = [
    // Street side: garage door, front door, living room windows
    door(bottom, 1310, p(190, 800), GARAGE_DOOR, { style: 'garage' }),
    door(bottom, 1030, p(470, 900), OUTER_DOOR, { style: 'entrance', finish: 'anthracite' }),
    windowAt(bottom, 600),
    { ...windowAt(bottom, 250, WIDE_WINDOW, 'left'), shade: { kind: 'raffstore', closed: 25 } },
    // Garden side (east): open to the garden room, wide lift-and-slide door to the terrace, tall living room
    // window with a fixed pane below
    door(right, 210, p(1400, 210), WIDE_PASSAGE, { style: 'passage' }),
    { ...door(right, 640, p(1400, 640), LIFT_SLIDE_DOOR, { style: 'lift-slide' }), shade: { kind: 'raffstore', closed: 0 } },
    { ...windowAt(right, 845, TALL_WINDOW), fixedBelow: 90 },
    // Garden room: window round the corner towards the terrace
    ...cornerWindow(gardenEast, 260, gardenSouth, 220),
    windowAt(gardenNorth, 185),
    // North: utility room, pantry, kitchen (above the worktop), dining
    { ...windowAt(top, 190, HIGH_WINDOW), shade: { kind: 'shutter', closed: 0 } },
    windowAt(top, 540, { width: 76, height: 101, sillHeight: 110 }),
    windowAt(top, 940, { width: 151, height: 101, sillHeight: 110 }, 'fixed'),
    windowAt(top, 1270),
    // Small garage window in the west wall
    windowAt(left, 350, { width: 101, height: 63.5, sillHeight: 150 }),
    // Inside
    door(utilityWall, 300, p(300, 150)),
    door(garageWall, 700, p(500, 700), DOOR, { hingeAtEnd: true }),
    door(hallNorth, 120, p(500, 315), NARROW_DOOR),
    // Slides in front of the wall on the pantry's side, away from its shelves
    door(hallWall, 135, p(500, 135), NARROW_DOOR, { style: 'sliding', finish: 'oak' }),
    door(hallWall, 462, p(800, 462), PASSAGE, { style: 'passage' }),
    // Annex: from the utility room and from outside
    door(left, 875, p(-150, 125), NARROW_DOOR),
    door(annexSouth, 90, p(-90, 150), DOOR, { style: 'entrance', finish: 'anthracite' }),
    windowAt(annexWest, 90, { width: 76, height: 63.5, sillHeight: 160 }),
  ];

  const { walls, rooms } = furnishRooms(raw, [
    { name: 'Wohnen / Essen / Kochen', at: p(1100, 500), floor: 'oak-parquet' },
    { name: 'Diele', at: p(500, 700), floor: 'tiles-grey' },
    { name: 'Gäste-WC', at: p(500, 315), floor: 'tiles-anthracite', walls: 'paint-sage' },
    { name: 'Vorrat', at: p(500, 120), floor: 'tiles-grey' },
    { name: 'Hauswirtschaft', at: p(190, 150), floor: 'tiles-grey' },
    { name: 'Garage', at: p(190, 650), floor: 'concrete', walls: 'plaster-grey' },
    { name: 'Technik', at: p(-150, 150), floor: 'concrete' },
    { name: 'Wintergarten', at: p(1680, 210), floor: 'tiles-sand' },
  ]);
  // Larch boards beside the front door (the outside is on the right of this wall)
  const clad = walls.map((wall) => (wall.id === bottom.id ? { ...wall, panels: [{ side: 'right' as const, materialId: 'larch-cladding', bottom: 0, top: wall.height, from: 895, to: 1105 }] } : wall));
  const plain: Floor = { ...base, walls: clad, openings, rooms };
  return {
    ...base,
    walls: withPlinth({ ...plain, walls: tileHalfway(plain, 'Gäste-WC', 'tiles-white') }),
    openings,
    rooms,
    objects: [...createGroundFurniture(), ...createOutdoorObjects()],
    // The high side of the shed roof is at the house wall
    annexRoofs: [{ at: p(-150, 150), kind: 'shed', pitch: 8, overhang: 30, ridge: 'y', flipped: true, materialId: 'roof-metal', gutter: 'anthracite' }],
  };
}

function createGroundFurniture(): PlacedObject[] {
  return [
    // Garage: SUV parked nose out, heavy-duty shelf, wallbox at the charging side, bicycles along the wall
    place('car-suv', 212, 625),
    place('bicycle', 50, 470),
    place('e-bike', 50, 700),
    place('garage-shelf', 190, 334),
    place('wallbox', 361, 520, 90),
    place('ceiling-lamp', 190, 640),
    // Hauswirtschaft
    place('washing-machine', 60, 48.25),
    place('dryer', 125, 49.25),
    place('bath-tall-cabinet', 280, 34.75),
    place('office-shelf', 38.25, 220, 270),
    place('wall-table', 338, 120, 90, { folded: true }),
    place('ceiling-lamp', 190, 150),
    // Technik: heat pump with its water tank, ventilation, solar battery and inverter, meter cabinet
    place('heat-pump-indoor', -278, 53.25),
    place('hot-water-tank', -208, 52.25),
    place('ventilation-unit', -138, 45.75),
    place('home-battery', -298.75, 120, 270),
    place('inverter', -301.75, 120, 270, { elevation: 140 }),
    place('meter-cabinet', -240, 270.75, 180),
    place('ceiling-lamp', -165, 160),
    // Vorrat: the shelf runs on into the corner unit without a double side
    place('shelf-corner', 442, 68.25, 0, { openSides: 'left' }),
    place('shelf-open', 409.5, 158.25, 270, { openSides: 'right' }),
    place('fridge', 620, 52.25),
    // Gäste-WC
    place('toilet-wall', 662.25, 315, 90),
    place('handbasin', 440, 251.75),
    place('downlight', 545, 315),
    place('mirror-round', 440, 237.75),
    // Diele: open stair with glass railing, coat bench, mirror, plant
    sampleStair('open'),
    place('bench', 412, 530, 270),
    place('mirror', 394, 860, 270),
    place('plant-small', 415, 780),
    place('downlight-row', 490, 820, 90),
    place('downlight-row', 490, 545, 90),
    // Küche: tall units, worktop with sink under the window, island with bar stools
    place('fridge', 738.75, 52.25),
    place('tall-oven', 798.75, 48.25),
    place('kitchen-drawers', 858.75, 48.25),
    place('kitchen-sink', 928.75, 48.25),
    place('dishwasher', 998.75, 48.25),
    place('stove', 1058.75, 48.25),
    place('range-hood', 1058.75, 43.25),
    place('kitchen-base', 1118.75, 48.25),
    place('wall-cabinet', 1128.75, 35.75),
    place('coffee-machine', 848, 43),
    place('kitchen-island', 950, 230),
    place('bar-stool', 890, 300),
    place('bar-stool', 950, 300),
    place('bar-stool', 1010, 300),
    place('pendant-lamp', 890, 230),
    place('pendant-lamp', 1010, 230),
    place('fruit-bowl', 950, 230, 0, { elevation: 92 }),
    // Essen: a little to the left, so the way to the garden room stays free behind the chair
    place('table-slab-x', 1250, 230),
    place('eucalyptus-vase', 1250, 230),
    ...[1190,1350].map(x=>({...place('curtain',x,25),scale:{x:.36,y:1,z:.996}})),
    // Cantilever chairs, those at the ends of the table with armrests
    ...[1184, 1250, 1316].flatMap((x) => [place('chair-cantilever', x, 156), place('chair-cantilever', x, 304, 180)].map((chair) => ({ ...chair, design: { trim: 'black' } }))),
    place('chair-cantilever-arms', 1123, 230, 270),
    place('chair-cantilever-arms', 1377, 230, 90),
    place('pendant-lamp', 1250, 230),
    place('sideboard', 1459.25, 425, 90),
    // Wintergarten: two armchairs at the corner window, plants
    place('rug-round', 1690, 215),
    place('chair-wrap', 1625, 270, 235),
    place('chair-wrap', 1765, 170, 55),
    place('coffee-table-round', 1700, 225),
    place('plant-large', 1800, 65),
    place('plant-monstera', 1575, 345),
    place('vase-branches', 1550, 50),
    place('globe-brass', 1690, 215),
    // Wohnen: corner sofa facing the TV below the gallery, built-in fireplace, reading corner
    place('tv-board', 731.25, 740, 270),
    place('corner-sofa', 1060, 735, 90),
    {...place('rug', 904, 727, 90),scale:{x:1.55,y:1.52,z:1.55}},
    place('coffee-table', 880, 735, 90),
    sized(place('fireplace-corner', 1427.75, 951.75, 180), { width: 108 }),
    place('armchair', 1300, 880, 200),
    place('floor-lamp', 1220, 940),
    place('bookshelf', 780, 964.25, 180),
    place('plant-monstera', 1434, 830),
    place('plant-large', 760, 560),
    place('ceiling-lamp', 780, 735),
    place('ceiling-lamp', 1300, 780),
    place('coffee-tray', 880, 735, 98),
    ...[1015,1075,1135].map(x=>place('acoustic-oak',x,980,180)),
    place('picture', 1075, 976.8, 180),
    ...[827,972,1185,1352].map(x=>({...place('curtain',x,975,180),scale:{x:.23,y:1,z:.996}})),
  ];
}

// ------------------------------------------------------------------ cellar

/** Below the hallway and the living area only: under the garage, the annex and the garden room there is none. */
function createSampleCellar(base: Floor): Floor {
  // Every room has its own piece of the outer wall, so its paint goes all around
  const wineTop = createWall(p(380, 0), p(700, 0), OUTER);
  const guestTop = createWall(p(700, 0), p(1100, 0), OUTER);
  const bathTop = createWall(p(1100, 0), p(1500, 0), OUTER);
  const bathRight = createWall(p(1500, 0), p(1500, 420), OUTER);
  const hobbyRight = createWall(p(1500, 420), p(1500, 1000), OUTER);
  const hobbyBottom = createWall(p(1500, 1000), p(700, 1000), OUTER);
  const hallBottom = createWall(p(700, 1000), p(380, 1000), OUTER);
  const hallLeft = createWall(p(380, 1000), p(380, 420), OUTER);
  const wineLeft = createWall(p(380, 420), p(380, 0), OUTER);
  const hallWall = createWall(p(700, 420), p(700, 1000), BEARING);
  const guestWest = createWall(p(700, 0), p(700, 420), BEARING);
  const wineWall = createWall(p(380, 420), p(700, 420), BEARING);
  const guestSouth = createWall(p(700, 420), p(1100, 420), BEARING);
  const bathSouth = createWall(p(1100, 420), p(1500, 420), BEARING);
  const guestBath = createWall(p(1100, 0), p(1100, 420), PARTITION);
  const openings: Opening[] = [
    // High and small, each with a light well: in the gravel strip in the north, beside the front garden bed
    windowAt(wineTop, 165, { ...CELLAR_WINDOW, width: 76 }),
    windowAt(guestTop, 200, CELLAR_WINDOW),
    windowAt(bathTop, 200, CELLAR_WINDOW),
    windowAt(hobbyBottom, 350, CELLAR_WINDOW),
    windowAt(hobbyBottom, 650, CELLAR_WINDOW),
    door(wineWall, 100, p(480, 200), DOOR, { style: 'country', finish: 'oak' }),
    door(hallWall, 62, p(800, 482), DOOR, { style: 'glass' }),
    door(guestSouth, 150, p(850, 200)),
    door(bathSouth, 80, p(1180, 200)),
  ];
  const { walls, rooms } = furnishRooms(
    [wineTop, guestTop, bathTop, bathRight, hobbyRight, hobbyBottom, hallBottom, hallLeft, wineLeft, hallWall, guestWest, wineWall, guestSouth, bathSouth, guestBath],
    [
      { name: 'Kellerflur', at: p(500, 700), floor: 'tiles-grey' },
      { name: 'Weinkeller', at: p(545, 200), floor: 'tiles-anthracite', walls: 'stone-wall' },
      { name: 'Gäste', at: p(900, 200), floor: 'oak-light', walls: 'paint-sand' },
      { name: 'Kellerbad', at: p(1300, 200), floor: 'tiles-anthracite', walls: 'tiles-white' },
      { name: 'Hobbyraum', at: p(1100, 700), floor: 'oak-herringbone', walls: 'paint-warm-grey' },
    ],
  );
  return { ...base, walls, rooms, openings, objects: createCellarFurniture() };
}

function createCellarFurniture(): PlacedObject[] {
  return [
    // Kellerflur: stair with green sides and a cupboard below it, network cabinet, garden tools
    { ...sampleStair('storage'), design: { top: 'oak', body: 'sage' } },
    place('rack-19', 428.25, 880, 270),
    place('distribution-box', 404.25, 800, 270),
    place('garden-tools', 409.25, 640, 270),
    place('ceiling-lamp', 490, 700),
    // Weinkeller: two wine fridges, shelves, a table to taste
    place('kitchen-wine', 661.25, 48.25, 90),
    place('kitchen-wine', 661.25, 108.25, 90),
    place('shelf-open-oak', 415.75, 79, 270, { openSides: 'left' }),
    place('shelf-open-oak', 415.75, 199, 270, { openSides: 'right' }),
    place('round-table', 555, 190),
    place('chair-cane', 555, 115),
    place('chair-cane', 555, 265, 180),
    place('downlight-row', 550, 190),
    // Gäste
    place('double-bed', 900, 120.75),
    place('nightstand', 780, 38.25),
    place('nightstand', 1020, 38.25),
    place('wardrobe-open-white', 1066.75, 320, 90),
    place('ceiling-lamp', 900, 240),
    // Kellerbad
    place('shower', 1150.75, 63.25),
    place('toilet', 1240, 49.25),
    place('washbasin-vanity', 1410, 42.25),
    place('bathtub', 1444.25, 320, 90),
    place('ceiling-lamp', 1290, 220),
    // Hobbyraum: sofa in front of the TV, piano, games table, stove on the same chimney as the fireplace above
    place('tv-wall', 711.25, 740, 270),
    place('console-slats', 730.75, 740, 270),
    place('rug', 880, 740, 90),
    place('table-pair', 870, 740, 90),
    place('sofa-lounge', 1020, 740, 90),
    place('piano', 990, 458.75),
    place('pouf', 990, 515),
    place('table-oval', 1320, 580),
    place('chair-velvet', 1275, 510),
    place('chair-velvet', 1365, 510),
    place('chair-velvet', 1275, 650, 180),
    place('chair-velvet', 1365, 650, 180),
    place('fireplace-stove', 1451, 959.25, 180),
    place('chair-wrap', 1340, 860, 220),
    place('wall-clock', 1300, 430.75),
    place('ceiling-lamp', 870, 740),
    place('spot-rail', 1320, 580),
  ];
}

// ------------------------------------------------------------------ attic floor

/**
 * Anthracite gable roof coming down to a knee wall of 1.20 m: 2 m of headroom about 1 m into the rooms, a flat
 * ceiling in the middle and more than 2 m under the ridge in the loft above it.
 */
const SAMPLE_ROOF: Roof = { ...DEFAULT_ROOF, pitch: 38, knee: 120, materialId: 'roof-tiles-anthracite', gutter: 'anthracite' };

/** Roof windows and dormers: catalog id, middle along the ridge (x), a point on the slope (y) and the width (cm). */
const ROOF_ELEMENTS: readonly (readonly [catalogId: string, x: number, y: number, width: number])[] = [
  // Garden side (north): child 2, bathroom dormer above the tub, parents' windows above the bed and their dormer
  ['roof-window', 195, 90, 114],
  ['dormer-shed', 620, 0, 270],
  ['roof-window', 1090, 90, 78],
  ['roof-window', 1210, 90, 78],
  ['dormer-gable', 1375, 0, 185],
  // Street side (south): study, landing (headroom where one steps off the stair), gallery, child 1
  ['roof-window', 130, 910, 94],
  ['roof-window', 260, 910, 94],
  ['dormer-flat', 540, 1000, 336],
  ['roof-window', 925, 910, 78],
  ['roof-window', 1035, 910, 78],
  ['dormer-gable', 1275, 1000, 230],
];

function createSampleAtticFloor(base: Floor): Floor {
  // Only the main house has this floor, the annex ends below it
  const top = createWall(p(0, 0), p(1500, 0), OUTER);
  const right = createWall(p(1500, 0), p(1500, 1000), OUTER);
  const bottom = createWall(p(1500, 1000), p(0, 1000), OUTER);
  const left = createWall(p(0, 1000), p(0, 0), OUTER);
  const west = createWall(p(380, 0), p(380, 1000), BEARING);
  const childStudy = createWall(p(0, 560), p(380, 560), PARTITION);
  const landingNorth = createWall(p(380, 420), p(1500, 420), BEARING);
  const bathParents = createWall(p(800, 0), p(800, 420), PARTITION);
  const childWall = createWall(p(1100, 420), p(1100, 1000), PARTITION);
  const galleryNorth = createWall(p(700, 650), p(1100, 650), PARTITION);
  const galleryWest = createWall(p(700, 650), p(700, 1000), BEARING);
  const raw = [top, right, bottom, left, west, childStudy, landingNorth, bathParents, childWall, galleryNorth, galleryWest];

  const openings: Opening[] = [
    // Windows stand in the gables; the eave sides get their light through the roof
    // Parents: out onto the roof terrace; child 1: down to the floor with a railing in front; study: onto the balcony
    { ...door(right, 300, p(1400, 300), TERRACE_DOOR, { style: 'terrace' }), shade: { kind: 'shutter', closed: 0 } },
    { ...windowAt(right, 710, TALL_WINDOW), shade: { kind: 'shutter', closed: 0 } },
    door(left, 240, p(100, 760), { ...TERRACE_DOOR, width: 101 }, { style: 'terrace' }),
    { ...windowAt(left, 600), shade: { kind: 'shutter', closed: 35 } },
    // Doors keep away from the eaves, where the slope is too low for them
    door(landingNorth, 120, p(500, 300), NARROW_DOOR),
    door(landingNorth, 620, p(1000, 300), DOOR, { style: 'panels' }),
    door(childWall, 115, p(1300, 535), DOOR, { style: 'panels' }),
    door(galleryNorth, 77, p(777, 800), { width: 100, height: 210, sillHeight: 0 }, { style: 'passage' }),
    door(west, 480, p(200, 480), DOOR, { style: 'panels', hingeAtEnd: true }),
    door(west, 700, p(200, 700), DOOR, { style: 'glass' }),
  ];

  const { walls, rooms } = furnishRooms(raw, [
    { name: 'Flur', at: p(500, 600), floor: 'oak-light' },
    { name: 'Bad', at: p(600, 200), floor: 'tiles-sand', walls: 'tiles-white' },
    { name: 'Eltern', at: p(1150, 200), floor: 'carpet-beige', walls: 'paint-sage' },
    { name: 'Kind 1', at: p(1300, 700), floor: 'oak-light', walls: 'paint-blue' },
    { name: 'Galerie', at: p(780, 820), floor: 'oak-parquet', walls: 'paint-sand' },
    { name: 'Kind 2', at: p(190, 280), floor: 'oak-light', walls: 'paint-terracotta' },
    { name: 'Arbeiten', at: p(190, 780), floor: 'carpet-grey', walls: 'paint-warm-grey' },
  ]);
  const plain: Floor = { ...base, name: 'Dachgeschoss', walls, openings, rooms, roof: SAMPLE_ROOF, objects: createAtticFurniture() };
  const floor: Floor = { ...plain, objects: [...plain.objects.map((object) => fitChimney(plain, object)), ...createRoofElements(plain)] };
  return { ...floor, roof: { ...SAMPLE_ROOF, solar: { ...DEFAULT_SOLAR, portrait: false, faces: goodFaces(floor, SAMPLE_ROOF) } } };
}

/** Roof windows and dormers where the roof lets them be built (heights and depths follow from the slope). */
function createRoofElements(floor: Floor): PlacedObject[] {
  return ROOF_ELEMENTS.flatMap(([catalogId, x, y, width]) => {
    const element = newRoofElement(floor, catalogId, p(x, y));
    if (!element) return [];
    const scale = Math.round((width / findCatalogItem(catalogId).width) * 1e4) / 1e4;
    return [{ ...element, scale: { ...element.scale, x: scale } }];
  });
}

/** Opening in the floor of the gallery: along its north and east wall, above the sofa. */
const GALLERY_VOID = { x: 972.125, y: 767.875, width: 244.25, depth: 224.25 } as const;

/** Furniture under the slopes: high pieces stand towards the middle of the house, beds and desks at the eaves. */
function createAtticFurniture(): PlacedObject[] {
  return [
    // Bad: freestanding tub in the dormer, walk-in shower, double washbasin, wall-hung WC
    { ...place('shower-walkin', 433.75, 200, 270), mirrored: true },
    place('bathtub-freestanding', 620, 90),
    place('bath-tap-floor', 620, 150),
    place('washbasin-double', 769.25, 250, 90),
    place('vanity-set', 770, 250, 90),
    {...place('mirror-cabinet', 786.75, 250, 90),scale:{x:1.7,y:1,z:1}},
    place('toilet-wall', 417.75, 325, 270),
    place('towel-radiator', 620, 405.25, 180),
    place('bath-mat', 620, 250),
    place('plant-small', 760, 390),
    place('ceiling-lamp', 590, 260),
    // Eltern: bed with its head at the knee wall under the roof windows, reading corner in the dormer
    place('boxspring-bed', 1150, 123.25),
    place('nightstand', 1037.5, 38.25),
    place('nightstand', 1262.5, 38.25),
    place('table-lamp', 1037.5, 38.25, 0, { elevation: 50 }),
    place('table-lamp', 1262.5, 38.25, 0, { elevation: 50 }),
    {...place('rug', 1150, 265),scale:{x:1.45,y:1.2,z:1}},
    place('armchair-fabric', 1390, 110, 15),
    {...place('curtain',1475,215,90),scale:{x:.28,y:1,z:.996}},
    {...place('curtain',1475,385,90),scale:{x:.28,y:1,z:.996}},
    place('wardrobe-sliding', 838.25, 290, 270),
    place('dresser', 1150, 386.25, 180),
    {...place('picture',1150,409.75,180,{elevation:130}),scale:{x:1.3,y:1,z:1.1}},
    {...place('led-cove',1150,406.25,180,{elevation:224}),scale:{x:2.45,y:1,z:1}},
    place('ceiling-lamp', 1150, 290),
    // Kind 1: desk in the dormer
    place('single-bed', 1436.75, 531.25),
    place('desk', 1275, 946.75, 180),
    place('office-chair', 1275, 885, 180),
    place('wardrobe', 1135.75, 745, 270),
    place('rug-round', 1290, 700),
    place('bookshelf', 1464.25, 828, 90),
    place('ceiling-lamp', 1290, 700),
    // Galerie: the floor is open to the living area, books and a reading chair around the opening
    sized(place('open-void', GALLERY_VOID.x, GALLERY_VOID.y, 0, { railing: 'glass' }), GALLERY_VOID),
    place('shelf-open-oak', 727.25, 790, 270),
    place('armchair', 770, 915, 215),
    place('plant-small', 1055, 930),
    place('ceiling-lamp', 780, 760),
    // Kind 2
    place('bunk-bed', 68.25, 190),
    place('desk', 53.25, 400, 270),
    place('office-chair', 115, 400, 90),
    place('wardrobe', 341.25, 250, 90),
    place('rug-round', 210, 300),
    place('ceiling-lamp', 195, 287),
    // Arbeiten: the desk stands beside the way to the balcony
    place('standing-desk', 150, 606),
    place('monitor', 150, 588),
    place('office-chair', 150, 680, 180),
    place('office-shelf', 300, 585.75),
    place('file-cabinet', 47.25, 880, 270),
    place('plant-monstera', 320, 890),
    place('ceiling-lamp', 195, 720),
    // Roof terrace of the parents on the garden room, balcony of the study above the way along the garage
    sized(place('roof-terrace', 1680, 210, 270, { railing: 'glass' }), { width: 383, depth: 323 }),
    place('balcony', -93.25, 760, 90),
    place('lounger', 1760, 290, 180, { elevation: 8 }),
    place('planter', 1800, 45, 0, { elevation: 8 }),
    // Railing in front of the tall window of child 1, chimney of the fireplace below
    place('juliet-balcony', 1523.25, 710, 270),
    place('chimney', 1451, 951),
    // Flur: the ladder to the loft hangs open, so the way up is seen at once
    place('attic-ladder', 830, 536, 270),
    place('plant-large', 1060, 460),
    place('picture', 760, 430.25),
    place('ceiling-lamp', 490, 700),
    place('ceiling-lamp', 1000, 535),
  ];
}

// ------------------------------------------------------------------ garden and plot

function createSampleGarden(): SiteArea[] {
  return [
    // Driveway in front of the garage with the path to the front door
    createSiteArea('paving', [p(10, 1018), p(530, 1018), p(530, 1150), p(370, 1150), p(370, 1830), p(10, 1830)]),
    // Terrace in front of the lift-and-slide door, up to the garden room
    createSiteArea('terrace', [p(1518, 438), p(2130, 438), p(2130, 960), p(1518, 960)]),
    // Gravel strip along the north wall, with the light wells of the cellar, and a flower bed on the street side
    createSiteArea('gravel', [p(-350, -80), p(1880, -80), p(1880, -18), p(-350, -18)]),
    // Way along the garage to the door of the annex
    createSiteArea('paving', [p(-150, 320), p(-30, 320), p(-30, 1150), p(10, 1150), p(10, 1270), p(-150, 1270)]),
    createSiteArea('bed', [p(780, 1085), p(1460, 1085), p(1460, 1175), p(780, 1175)]),
    // Pond and vegetable beds in the back garden
    createSiteArea('water', [p(900, -620), p(1080, -680), p(1260, -620), p(1300, -470), p(1150, -380), p(950, -420)]),
    createSiteArea('bed', [p(120, -560), p(620, -560), p(620, -420), p(120, -420)]),
  ];
}

/** Outside furniture: cars, bins, terrace, garden. Belongs to the ground floor (the garden lies on its level). */
function createOutdoorObjects(): PlacedObject[] {
  const hedge = (x: number) => place('hedge', x, 1790);
  // The boards of the terrace lie this high above the ground
  const deck = { elevation: 6 };
  return [
    // Entrance: canopy with a lamp, house number, letter box and wall lamp on the larch boards
    place('canopy-flat', 470, 1073.25),
    { ...place('house-number', 566, 1019.45), label: '3' },
    place('mailbox-wall', 566, 1024.75),
    place('outdoor-light', 407, 1024.75),
    // Low wall beside the driveway, lamps along it
    { ...place('garden-wall', 490, 1790), scale: { x: 0.8, y: 1, z: 0.9 } },
    ...[1330, 1560].map((y) => place('path-light', 395, y)),
    place('car-small', 190, 1420),
    place('bins', 700, 1062),
    // Outdoor unit of the heat pump beside the annex
    place('heat-pump', -410, 150, 90),
    // Terrace: awning over the door, lounge below it, dining set under the slatted pergola, grill
    place('awning', 1643.25, 650, 270),
    place('garden-lounge', 1660, 880, 180, deck),
    ...[1620, 1800].map((x) => place('privacy-screen', x, 950, 0, deck)),
    place('planter', 1555, 925, 0, deck),
    place('pergola-slat', 1950, 700, 90, deck),
    place('garden-table', 1950, 700, 90, deck),
    place('garden-chair', 1870, 650, 270, deck),
    place('garden-chair', 1870, 750, 270, deck),
    place('garden-chair', 2030, 650, 90, deck),
    place('garden-chair', 2030, 750, 90, deck),
    place('grill', 2090, 480, 90, deck),
    // Lawn beside the garden room
    place('lounger', 2040, 230),
    place('parasol', 2130, 170),
    // Fence and gate between front garden and back garden, wire fence along the west boundary
    sized(place('garden-gate', -84, 1000), { width: 130 }),
    sized(place('fence-boards', -374, 1000), { width: 448 }),
    ...[0, 1, 2, 3, 4, 5, 6].map((i) => place('fence-mesh', -600, -628 + i * 250, 90)),
    ...[-520, -370, -220, -70].map((x) => place('hedge-low', x, 1795)),
    // Garden
    place('tree', -300, -400),
    place('tree', 2000, -250),
    place('tree', -350, 1450),
    place('garden-shed', 1950, -680, 180),
    // Not in the catalog: a placeholder with its own size, color and label
    { ...place('placeholder', 1690, -730), label: 'Brennholz', color: '#9a7448', scale: { x: 2, y: 0.6, z: 1.3 } },
    place('robot-mower', 1905, 60, 270),
    place('raised-bed', 200, -700),
    place('raised-bed', 420, -700),
    place('fire-bowl', 1600, -300),
    place('garden-bench', 1600, -440),
    place('shrub', 1700, 1300),
    place('shrub', 2000, 1100),
    place('shrub', -380, 600),
    place('shrub', 1600, 1500),
    ...[700, 900, 1100, 1300, 1500, 1700, 1900, 2100].map(hedge),
  ];
}

/**
 * The surroundings of the made-up plot: the street in front (south) with sidewalks on both sides, and the
 * houses of the neighbours, two of them with a gable roof.
 */
function createSampleSurroundings(): SiteArea[] {
  const WEST = -2400;
  const EAST = 4040;
  // The street land follows the plots' front boundary and is 10 m deep; it goes on at both ends
  const street = [p(WEST, 1810), p(-600, 1840), p(2260, 1880), p(EAST, 1910), p(EAST, 2910), p(WEST, 2810)];
  const meters = street.map((q) => ({ x: q.x / 100, y: q.y / 100 }));
  const split = splitSidewalks(meters, [], (a, b) => Math.abs(a.x - b.x) < 0.01);
  const toPlan = (ring: readonly Vec2[]) => ring.map((q) => p(Math.round(q.x * 100), Math.round(q.y * 100)));
  const house = (label: string, height: number, polygon: Vec2[], eaves?: number): SiteArea => ({
    ...createSiteArea('neighbour', polygon),
    height,
    label,
    ...(eaves ? { roof: gableRoof(polygon, eaves, height) } : {}),
  });
  return [
    { ...createSiteArea('road', toPlan(split.road)), label: 'Musterweg' },
    ...split.sidewalks.map((sidewalk) => createSiteArea('sidewalk', toPlan(sidewalk))),
    house('Wohnhaus · Musterweg 1', 850, [p(-1900, 100), p(-1000, 100), p(-1000, 1100), p(-1900, 1100)], 480),
    house('Wohnhaus · Musterweg 5', 950, [p(2900, 150), p(3700, 150), p(3700, 1150), p(2900, 1150)], 600),
    house('Garage', 280, [p(2450, 1100), p(2750, 1100), p(2750, 1700), p(2450, 1700)]),
    house('Wohnhaus · Lindenweg 2', 650, [p(200, -2300), p(1400, -2300), p(1400, -1700), p(800, -1700), p(800, -1300), p(200, -1300)]),
  ];
}

/** Level around the house and towards the street; the back garden rises by 45 cm. */
function createSampleTerrain(): Terrain {
  const row = (y: number, height: number) => [-2400, 4040].map((x) => ({ id: createId('height'), position: p(x, y), height }));
  return { points: [...row(-2700, 45), ...row(-760, 45), ...row(-250, 0), ...row(2910, 0)] };
}

/**
 * A made-up plot around the house and garden with three neighbours (no real place, no map link), so the
 * sample and the tour show what a loaded plot looks like without contacting any server.
 */
function createSampleParcels(): Parcel[] {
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
    parcel(true, '123/4', [p(-620, -820), p(2220, -860), p(2260, 1880), p(-600, 1840)]),
    parcel(false, '123/3', [p(-2400, -790), p(-620, -820), p(-600, 1840), p(-2380, 1810)]),
    parcel(false, '124', [p(2220, -860), p(4000, -890), p(4040, 1910), p(2260, 1880)]),
    parcel(false, '131/2', [p(-2420, -2600), p(3960, -2700), p(4000, -890), p(-2400, -790)]),
  ];
}
