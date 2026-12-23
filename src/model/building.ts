import { ATTIC_LADDER } from '../catalog/items/atticLadder';
import { findCatalogItem } from '../catalog/catalog';
import { objectItem } from '../catalog/objectItem';
import { localToPlan } from '../catalog/placement';
import type { Vec2 } from '../utils/vec2';
import { wallSideRooms } from './surfaces';
import {
  type Attic,
  type AtticFloor,
  atticShape,
  type Dormer,
  DORMER_WALL,
  hasAtticRooms,
  isRoofElement,
  LINING,
  nearestRafter,
  RAFTER_DEPTH,
  RIDGE_BEAM,
  lowerAttic,
  roofAt,
  roofSlopes,
  slopeHeight,
  type Slope,
  upAtHeight,
  windowHeight,
} from './attic';
import type { RoofWall } from './roofWall';
import { ceilingUnderside, floorsBottomUp } from './stairs';
import type { FrameColor, Floor, Id, Opening, PlacedObject, Project, Room, Wall } from './types';

/**
 * The house as it is built for the 3D view, walking and VR (format 20). Roof windows and dormers are objects in the
 * project; here they become holes, walls and windows. A floor under a pitched roof with an attic ladder gets the
 * space under the ridge as a storey of its own ("Dachboden"), so one can climb up there. Nothing of this is stored:
 * it follows from the project and is worked out again after every change.
 */

/** Suffix of the ids of what is added here. */
const LOFT = ':loft';
/** The space under the ridge needs at least this height in the middle to climb into (cm). */
export const MIN_LOFT_HEIGHT = 110;
/** The boards of the loft end where the roof is this low (cm). */
const LOFT_EDGE = 8;

export const isLoft = (floor: Pick<Floor, 'id'>): boolean => floor.id.endsWith(LOFT);
/** The floor of the project a floor of the house belongs to (the loft belongs to the floor below it). */
export const storedFloorId = (id: Id): Id => (id.endsWith(LOFT) ? id.slice(0, -LOFT.length) : id);

export const isAtticLadder = (object: Pick<PlacedObject, 'catalogId'>): boolean => object.catalogId === ATTIC_LADDER.id;

/** Height of the space under the ridge above the flat ceiling of a floor (cm); 0 when there is none. */
export function loftHeight(floor: Floor): number {
  const slope = roofSlopes(floor)[0];
  if (!slope || floor.roof?.open) return 0;
  return Math.max(0, slopeHeight(slope, slope.run) - Math.max(floor.height, ceilingUnderside(floor)));
}

/** Where an attic ladder of `floor` leads to. */
export type LadderTarget = 'floor' | 'loft' | 'low' | 'open' | 'none';

export function ladderTarget(project: Project, floor: Floor): LadderTarget {
  if (floorsBottomUp(project).at(-1)?.id !== floor.id) return 'floor';
  if (roofSlopes(floor).length === 0) return 'none';
  if (floor.roof?.open) return 'open';
  return loftHeight(floor) >= MIN_LOFT_HEIGHT ? 'loft' : 'low';
}

/** Headroom where one steps off an attic ladder into the loft (cm). */
export function landingHeadroom(floor: Floor, ladder: PlacedObject): number {
  const attic = atticShape(floor);
  if (!attic) return 0;
  const depth = objectItem(ladder).depth;
  const landing = localToPlan(ladder, { x: 0, y: -depth / 2 - 30 / ladder.scale.y });
  return roofAt(attic, landing) - Math.max(floor.height, ceilingUnderside(floor));
}

/** Rotation (degrees) in which one steps off a ladder at `ladder` with the most room under the roof; its own if that is enough. */
export function bestLadderRotation(floor: Floor, ladder: PlacedObject): number {
  if (roofSlopes(floor).length === 0) return ladder.rotation;
  const turned = [0, 90, 180, 270].map((turn) => ({ ...ladder, rotation: (ladder.rotation + turn) % 360 }));
  return turned.reduce((best, next) => (landingHeadroom(floor, next) > Math.min(landingHeadroom(floor, best), 200) + 5 ? next : best)).rotation;
}

const built = new WeakMap<Project, Project>();
interface BuiltFloor {
  readonly top: boolean;
  readonly frames: string;
  readonly floors: readonly Floor[];
}
/** Built floors per stored floor: other changes of the project keep the same objects (and their light). */
const builtFloors = new WeakMap<Floor, BuiltFloor>();

export function buildingProject(project: Project): Project {
  const cached = built.get(project);
  if (cached) return cached;
  const top = floorsBottomUp(project).at(-1);
  const frames = commonFrames(project);
  const floors = project.floors.flatMap((floor) => {
    const isTop = floor === top;
    let entry = builtFloors.get(floor);
    if (!entry || entry.top !== isTop || (isTop && entry.frames !== frames.key)) {
      entry = { top: isTop, frames: frames.key, floors: buildFloors(floor, isTop, frames) };
      builtFloors.set(floor, entry);
    }
    return entry.floors;
  });
  const same = floors.length === project.floors.length && floors.every((floor, i) => floor === project.floors[i]);
  const result = same ? project : { ...project, floors };
  built.set(project, result);
  if (!same) built.set(result, result);
  return result;
}

function buildFloors(floor: Floor, top: boolean, frames: Frames): readonly Floor[] {
  const ladders = floor.objects.some(isAtticLadder);
  const elements = floor.objects.some(isRoofElement);
  // The ladder always ends at the ceiling, whatever its stored height is
  const ceiling = ceilingUnderside(floor);
  const objects = ladders || elements
    ? floor.objects.filter((object) => !isRoofElement(object)).map((object) => {
        const z = ceiling / ATTIC_LADDER.height;
        return isAtticLadder(object) && (object.scale.z !== z || object.elevation !== 0) ? { ...object, elevation: 0, scale: { ...object.scale, z } } : object;
      })
    : floor.objects;
  const changed = objects.length !== floor.objects.length || objects.some((object, i) => object !== floor.objects[i]);
  const plain: Floor = changed ? { ...floor, objects } : floor;
  if (!top || !(hasAtticRooms(floor) || ladders)) return [plain];
  const attic = atticShape(floor);
  if (!attic) return [plain];
  const height = Math.max(floor.height, ceiling);
  const loft = loftHeight(floor) >= MIN_LOFT_HEIGHT && (ladders || attic.dormers.some((dormer) => dormer.inLoft) || attic.windows.some((window) => windowHeight(window) > height));
  // Without anything to see in the rooms (only a ladder), the floor below the loft keeps its plain ceiling
  const shape: Attic = { ...attic, ...(frames.inside ? { frame: frames.inside } : {}) };
  const dormers = shape.dormers.filter((dormer) => !dormer.inLoft || !loft);
  const fitted: Floor = { ...plain, openings: openingsUnderRoof(floor, shape) };
  const under: AtticFloor = { ...fitted, rooms: roomsWithReveals(floor.rooms, dormers), attic: shape, ...dormerWalls(fitted, facadeMaterialId(floor), dormers, frames) };
  if (!loft) return [under];
  const { roof, ...below } = under;
  return [below, loftFloor(floor, shape, height, frames)];
}

/** Space between a window or door and the slope above it, and the least height worth building (cm). */
const LINTEL = 6;
const MIN_WINDOW = 35;
const MIN_DOOR = 120;

/** Height a door or window can reach under the slopes (cm above the floor). */
export function openingRoom(floor: Floor, attic: Attic, opening: Opening): number {
  const wall = floor.walls.find((candidate) => candidate.id === opening.wallId);
  if (!wall) return Infinity;
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) || 1;
  const along = { x: (wall.end.x - wall.start.x) / length, y: (wall.end.y - wall.start.y) / length };
  const sides = wallSideRooms(wall, floor.rooms);
  // Outer walls end at the main slope, inner walls go up into dormers
  const outer = !sides.left || !sides.right;
  const height = (p: Vec2) => (outer ? Math.min(...attic.slopes.map((cell) => cell.plane.a * p.x + cell.plane.b * p.y + cell.plane.c)) : roofAt(attic, p));
  return Math.min(...[-1, 1].flatMap((end) => [-1, 1].map((side) => {
    const s = opening.offset + (end * opening.width) / 2;
    const d = (side * wall.thickness) / 2;
    return height({ x: wall.start.x + along.x * s - along.y * d, y: wall.start.y + along.y * s + along.x * d });
  }))) - LINTEL;
}

/** Doors and windows end below the slopes; where no usable height is left the wall stays closed. */
function openingsUnderRoof(floor: Floor, attic: Attic): readonly Opening[] {
  let changed = false;
  const openings = floor.openings.flatMap((opening) => {
    const height = Math.min(opening.height, openingRoom(floor, attic, opening) - opening.sillHeight);
    if (height >= opening.height) return [opening];
    changed = true;
    return height >= (opening.kind === 'door' ? MIN_DOOR : MIN_WINDOW) ? [{ ...opening, height }] : [];
  });
  return changed ? openings : floor.openings;
}

// ------------------------------------------------------------ dormers

interface Frames {
  readonly key: string;
  readonly inside?: FrameColor;
  readonly outside?: FrameColor;
}

/** Frame colors most windows of the house have: the windows of dormers match them. */
export function commonFrames(project: Pick<Project, 'floors'>): Frames {
  const counts = new Map<string, { frames: Frames; count: number }>();
  for (const floor of project.floors) {
    for (const opening of floor.openings) {
      if (opening.kind !== 'window') continue;
      const key = `${opening.frameInside ?? ''}|${opening.frameOutside ?? ''}`;
      const entry = counts.get(key) ?? {
        frames: { key, ...(opening.frameInside ? { inside: opening.frameInside } : {}), ...(opening.frameOutside ? { outside: opening.frameOutside } : {}) },
        count: 0,
      };
      entry.count += 1;
      counts.set(key, entry);
    }
  }
  return [...counts.values()].reduce<{ frames: Frames; count: number }>((best, entry) => (entry.count > best.count ? entry : best), { frames: { key: '|' }, count: 0 }).frames;
}

/** Material most outer wall faces of a floor have. */
export function facadeMaterialId(floor: Floor): Id | undefined {
  const counts = new Map<Id | undefined, number>();
  for (const wall of floor.walls) {
    const rooms = wallSideRooms(wall, floor.rooms);
    if (!rooms.left) counts.set(wall.materialLeftId, (counts.get(wall.materialLeftId) ?? 0) + 1);
    if (!rooms.right) counts.set(wall.materialRightId, (counts.get(wall.materialRightId) ?? 0) + 1);
  }
  let best: Id | undefined;
  let most = 0;
  for (const [id, count] of counts) if (count > most) [best, most] = [id, count];
  return best;
}

/** Walls and openings of a floor together with those of its dormers. */
function dormerWalls(floor: Pick<Floor, 'walls' | 'openings'>, facade: Id | undefined, dormers: readonly Dormer[], frames: Frames): Pick<Floor, 'walls' | 'openings'> {
  if (dormers.length === 0) return { walls: floor.walls, openings: floor.openings };
  const walls: Wall[] = [];
  const openings: Opening[] = [];
  for (const dormer of dormers) {
    const built = wallsOf(dormer, facade);
    walls.push(...built);
    if (!dormer.window) continue;
    openings.push({
      id: dormer.id,
      wallId: built[0]!.id,
      kind: 'window',
      offset: dormer.window.offset,
      width: dormer.window.width,
      height: dormer.window.height,
      sillHeight: dormer.window.sill,
      ...(frames.inside ? { frameInside: frames.inside } : {}),
      ...(frames.outside ? { frameOutside: frames.outside } : {}),
    });
  }
  return { walls: [...floor.walls, ...walls], openings: [...floor.openings, ...openings] };
}

/** Dormers whose front stands on the outer wall: the room behind goes on over that wall up to the window. */
function roomsWithReveals(rooms: readonly Room[], dormers: readonly Dormer[]): readonly Room[] {
  const deep = dormers.filter((dormer) => dormer.reveal > DORMER_WALL);
  if (deep.length === 0) return rooms;
  return rooms.map((room) => {
    const polygon = deep.reduce<readonly Vec2[]>(withReveal, room.polygon);
    return polygon === room.polygon ? room : { ...room, polygon };
  });
}

/** Partitions ending below a dormer: both rooms reach this far over them (cm). */
const PARTITION = 7;

function withReveal(polygon: readonly Vec2[], { front: [a, b], out, reveal }: Dormer): readonly Vec2[] {
  const width = Math.hypot(b.x - a.x, b.y - a.y);
  const along = { x: (b.x - a.x) / width, y: (b.y - a.y) / width };
  const local = (p: Vec2) => ({ u: (p.x - a.x) * along.x + (p.y - a.y) * along.y, depth: -(p.x - a.x) * out.x - (p.y - a.y) * out.y });
  const at = (u: number, depth: number): Vec2 => ({ x: a.x + along.x * u - out.x * depth, y: a.y + along.y * u - out.y * depth });
  for (let i = 0; i < polygon.length; i++) {
    const p = local(polygon[i]!);
    const q = local(polygon[(i + 1) % polygon.length]!);
    if (Math.abs(p.depth - reveal) > 1.5 || Math.abs(q.depth - reveal) > 1.5) continue;
    const from = Math.max(0, Math.min(p.u, q.u));
    const to = Math.min(width, Math.max(p.u, q.u));
    if (to - from < 5) continue;
    const start = from > 0 ? from - PARTITION : 0;
    const end = to < width ? to + PARTITION : width;
    // Up into the front wall, so nothing is open between them
    const notch = [at(from, reveal), at(start, DORMER_WALL / 2), at(end, DORMER_WALL / 2), at(to, reveal)];
    const points = [...polygon.slice(0, i + 1), ...(p.u < q.u ? notch : notch.reverse()), ...polygon.slice(i + 1)];
    return points.filter((point, k) => {
      const next = points[(k + 1) % points.length]!;
      return Math.hypot(next.x - point.x, next.y - point.y) > 0.01;
    });
  }
  return polygon;
}

/** Front wall and both cheeks of a dormer; the front wall comes first. */
function wallsOf(dormer: Dormer, facade: Id | undefined): RoofWall[] {
  const { front: [left, right], out, depth } = dormer;
  const half = DORMER_WALL / 2;
  const move = (p: Vec2, along: number, inwards: number): Vec2 => {
    const length = Math.hypot(right.x - left.x, right.y - left.y);
    return {
      x: p.x + ((right.x - left.x) / length) * along - out.x * inwards,
      y: p.y + ((right.y - left.y) / length) * along - out.y * inwards,
    };
  };
  const heights = dormer.cells.flatMap((cell) => cell.polygon.map((p) => cell.plane.a * p.x + cell.plane.b * p.y + cell.plane.c));
  const bottom = dormer.slope.a * left.x + dormer.slope.b * left.y + dormer.slope.c;
  const wall = (name: string, start: Vec2, end: Vec2, outer: 'left' | 'right'): RoofWall => ({
    id: `${dormer.id}:${name}`,
    start, end,
    thickness: DORMER_WALL,
    height: Math.max(...heights) + 1,
    bottom,
    // A little lower than the slope, so the lining of the ceiling meets it without a gap
    above: { ...dormer.slope, c: dormer.slope.c - LINING - 0.1 },
    outer,
    ...(facade ? (outer === 'left' ? { materialLeftId: facade } : { materialRightId: facade }) : {}),
  });
  // From the left end to the right one, seen from inside looking out: the wall's left (+normal) side is inside or
  // outside depending on nothing but this order. perp() turns the direction by +90° in the plan (y down).
  const direction = { x: right.x - left.x, y: right.y - left.y };
  const outerFront = -direction.y * out.x + direction.x * out.y > 0 ? 'left' : 'right';
  const other = outerFront === 'left' ? 'right' : 'left';
  return [
    wall('front', move(left, 0, half), move(right, 0, half), outerFront),
    // Both cheeks run from the front up the slope
    wall('left', move(left, half, DORMER_WALL), move(left, half, depth), other),
    wall('right', move(right, -half, DORMER_WALL), move(right, -half, depth), outerFront),
  ];
}

// ------------------------------------------------------------ the space under the ridge

function loftFloor(floor: Floor, attic: Attic, height: number, frames: Frames): AtticFloor {
  const slopes = roofSlopes(floor);
  const first = slopes[0]!;
  const t = first.wall;
  const inset = (slope: Slope) => Math.max(t, upAtHeight(slope, height + LOFT_EDGE));
  const low = inset(first);
  const high = slopes[1] ? 2 * first.run - inset(slopes[1]) : first.run - t;
  const facade = facadeMaterialId(floor);
  const lowered = lowerAttic(attic, height);
  const ridge = lowered.ridge;
  const at = (along: number, up: number) => {
    const p = first.at(along, up);
    return { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 };
  };
  const room: Room = {
    id: `${floor.id}${LOFT}:room`,
    name: 'Dachboden',
    floorMaterialId: 'oak-light',
    polygon: [at(first.start + t, low), at(first.end - t, low), at(first.end - t, high), at(first.start + t, high)],
  };
  // The outer walls around the whole roof; the slopes cut them to gables
  const far = slopes[1] ? 2 * first.run : first.run;
  const corners = [at(first.start + t / 2, t / 2), at(first.end - t / 2, t / 2), at(first.end - t / 2, far - t / 2), at(first.start + t / 2, far - t / 2)];
  const walls = corners.map((start, i): Wall => ({
    id: `${floor.id}${LOFT}:wall${i}`,
    start,
    end: corners[(i + 1) % 4]!,
    thickness: t,
    height: ridge,
  })).map((wall): Wall => {
    const sides = wallSideRooms(wall, [room]);
    const outside = sides.left ? 'materialRightId' : 'materialLeftId';
    return { ...wall, materialLeftId: 'plaster-grey', materialRightId: 'plaster-grey', [outside]: facade };
  });
  return {
    id: `${floor.id}${LOFT}`,
    name: 'Dachboden',
    elevation: floor.elevation + height,
    height: ridge,
    ...dormerWalls({ walls, openings: [] }, facade, lowered.dormers.filter((dormer) => dormer.inLoft), frames),
    rooms: [room],
    objects: loftLamp(floor, lowered, first, ridge),
    ...(floor.roof ? { roof: floor.roof } : {}),
    attic: { ...lowered, open: true, ceiling: ridge, loft: true, windows: lowered.windows },
  };
}

const LAMP = findCatalogItem('ceiling-lamp');

/** A plain lamp under the ridge, away from the way up: without a window it would be dark up there. */
function loftLamp(floor: Floor, attic: Attic, slope: Slope, ridge: number): PlacedObject[] {
  const ladder = floor.objects.find(isAtticLadder);
  const middle = (slope.start + slope.end) / 2;
  const wanted = ((ladder ? slope.of(ladder.position).along : middle) + middle) / 2;
  const size = 0.55;
  const height = LAMP.height * size;
  // Under the ridge beam; without one (shed roof) under the nearest rafter, clear of it on its low side
  const gable = slope.roof.kind === 'gable';
  const position = slope.at(gable ? wanted : nearestRafter(slope, wanted), gable ? slope.run : slope.run * 0.7);
  const under = gable
    ? ridge - RAFTER_DEPTH - RIDGE_BEAM
    : roofAt(attic, position) - RAFTER_DEPTH - (slope.tan * LAMP.depth * size) / 2;
  return [{
    id: `${floor.id}${LOFT}:lamp`,
    catalogId: LAMP.id,
    position,
    elevation: under - height,
    rotation: 0,
    scale: { x: size, y: size, z: size },
  }];
}
