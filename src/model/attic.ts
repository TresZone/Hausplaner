import { objectItem } from '../catalog/objectItem';
import { objectSize } from '../catalog/placement';
import type { RoofElementKind } from '../catalog/types';
import { clipToHalfPlane, pointInPolygon, polygonArea, polygonCentroid, subtractConvexAll } from '../utils/geometry';
import { type Vec2, add, rotate, scale } from '../utils/vec2';
import { convexPieces, floorRoofSite, type RoofSite } from './buildingParts';
import { outerWallThickness, ROOF_THICKNESS, roofBase, roofTan, roofTurn } from './roofShape';
import { planeAt, type Plane } from './roofWall';
import type { Floor, FrameColor, Id, PlacedObject, Roof, RoofFaceId, Room } from './types';

/**
 * Attic floors (format 20): the shape of the room under a pitched roof. From the roof (Roof.knee, Roof.open) and
 * the roof windows and dormers placed on the floor this module works out how high the roof is over every point of
 * the plan. Everything else asks here: sloped ceilings and walls in 3D, light, walking, the 1 m and 2 m lines in
 * the plan, the living area and the solar modules. All heights are in cm above the finished floor.
 */

/** The lining of the slopes and the front of rafters lie this far below the underside of the roof (cm). */
export const LINING = 2;
/** Depth of the bare rafters in the loft, below the underside of the roof (cm). */
export const RAFTER_DEPTH = 14;
/** The bare rafters: width and distance (cm). */
export const RAFTER = { width: 8, spacing: 78 } as const;
/** The ridge beam reaches this far below the rafters (cm). */
export const RIDGE_BEAM = 14;
/** Thickness of the front wall and the cheeks of a dormer (cm). */
export const DORMER_WALL = 14;

/** Part of the plan under one plane of the roof. */
export interface SlopeCell {
  /** Convex polygon (plan cm). */
  readonly polygon: readonly Vec2[];
  /** Underside of the roof there. */
  readonly plane: Plane;
}

/** A window lying in the slope. */
export interface RoofWindow {
  readonly id: Id;
  /** Corners on the underside of the roof (plan cm): lower left, lower right, upper right, upper left as seen from inside. */
  readonly corners: readonly [Vec2, Vec2, Vec2, Vec2];
  readonly plane: Plane;
  readonly width: number;
  /** Length up the slope (cm). */
  readonly length: number;
}

export interface Dormer {
  readonly id: Id;
  readonly kind: Exclude<RoofElementKind, 'window'>;
  /** Hole in the slope: where the dormer's ceiling is higher than the slope (convex, plan cm). */
  readonly outline: readonly Vec2[];
  /** The raised ceiling inside the outline. */
  readonly cells: readonly SlopeCell[];
  /** The dormer's own roof with its overhang. */
  readonly cover: readonly SlopeCell[];
  /** The slope it stands on. */
  readonly slope: Plane;
  /** Outer face of the front wall, from left to right seen from inside looking out (plan cm). */
  readonly front: readonly [Vec2, Vec2];
  /** Unit vector out of the front (down the slope). */
  readonly out: Vec2;
  /** It stands above the flat ceiling and belongs to the loft. */
  readonly inLoft: boolean;
  /** The front stands on the outer wall: this far behind it the room begins (cm). */
  readonly reveal: number;
  /** Length of the cheeks (cm, plan). */
  readonly depth: number;
  /** Window in the front: distance of its middle from the start of `front`, size and height above the floor; null: too low for one. */
  readonly window: { readonly offset: number; readonly width: number; readonly height: number; readonly sill: number } | null;
}

/** Everything about the space under a pitched roof. Plain data: it is sent to the light worker as it is. */
export interface Attic {
  readonly site: RoofSite;
  /** Thickness of the roof measured vertically (cm). */
  readonly thickness: number;
  /** The two slopes (one for shed roofs) over the whole roof and beyond. */
  readonly slopes: readonly SlopeCell[];
  /** The same area with the dormers: disjoint pieces with the ceiling height over each. */
  readonly cells: readonly SlopeCell[];
  readonly windows: readonly RoofWindow[];
  readonly dormers: readonly Dormer[];
  /** Underside of the flat ceiling; not used when `open`. */
  readonly ceiling: number;
  readonly open: boolean;
  /** Underside of the roof at its highest line. */
  readonly ridge: number;
  /** The space under the ridge above the flat ceiling ("Dachboden"): bare rafters instead of a lining. */
  readonly loft: boolean;
  /** Color of the roof windows' frames inside, like most windows of the house. Missing = white. */
  readonly frame?: FrameColor;
}

/** Floor of the house as built (model/building.ts), with the space under its roof worked out. */
export interface AtticFloor extends Floor {
  readonly attic?: Attic;
}

export const atticOf = (floor: Floor): Attic | undefined => (floor as AtticFloor).attic;

/** Highest point of the rooms of a floor (cm): the flat ceiling, or the ridge where the rooms are open up to it. */
export function roomTop(floor: Floor): number {
  const attic = atticOf(floor);
  if (attic) return attic.open ? attic.ridge : attic.ceiling;
  return roofBase(floor) || floor.height;
}

// ------------------------------------------------------------ the slopes in their own directions

/**
 * One slope of a roof. Points on it are given by `along` (parallel to the ridge) and `up` (distance from the outer
 * wall face at the eave towards the ridge, measured in the plan).
 */
export interface Slope {
  readonly id: RoofFaceId;
  readonly roof: Roof;
  /** Extent along the ridge: outer wall faces. */
  readonly start: number;
  readonly end: number;
  /** From the eave wall's outer face to the ridge (or the high wall's outer face), in the plan. */
  readonly run: number;
  /** Underside of the roof at `up` = 0. */
  readonly base: number;
  readonly tan: number;
  /** Thickness of the outer walls (cm). */
  readonly wall: number;
  /** Plan point of (along, up). */
  readonly at: (along: number, up: number) => Vec2;
  /** (along, up) of a plan point. */
  readonly of: (p: Vec2) => { readonly along: number; readonly up: number };
  /** Rotation of an object whose front looks down the slope (degrees). */
  readonly rotation: number;
}

/** Slopes with less than this pitch have no room for windows and dormers (degrees). */
export const MIN_ATTIC_PITCH = 10;

/** Roofs that can have rooms with slopes, roof windows and dormers. A hip roof always sits on top of full-height walls. */
export const isPitched = (roof: Roof | undefined): roof is Roof => roof !== undefined && roof.kind !== 'flat' && roof.kind !== 'hip' && roof.pitch >= MIN_ATTIC_PITCH;

/** The slopes of a floor's own roof; empty without a pitched roof. */
export function roofSlopes(floor: Floor, roof: Roof | undefined = floor.roof): Slope[] {
  if (!isPitched(roof)) return [];
  const site = floorRoofSite(floor, roof);
  if (!site) return [];
  const { bounds, base } = site;
  const alongX = roof.ridge === 'x';
  const turn = roofTurn(roof);
  const start = alongX ? bounds.minX : bounds.minY;
  const end = alongX ? bounds.maxX : bounds.maxY;
  const a0 = alongX ? bounds.minY : bounds.minX;
  const a1 = alongX ? bounds.maxY : bounds.maxX;
  const slope = (id: RoofFaceId, low: number, high: number): Slope => {
    const sign = Math.sign(high - low) || 1;
    const at = (along: number, up: number) => {
      const across = low + sign * up;
      return rotate(alongX ? { x: along, y: across } : { x: across, y: along }, turn);
    };
    const origin = at(0, 0);
    const down = at(0, -1);
    const direction = { x: down.x - origin.x, y: down.y - origin.y };
    return {
      id, roof, start, end, base,
      run: Math.abs(high - low),
      tan: roofTan(roof),
      wall: outerWallThickness(floor),
      at,
      of: (p) => {
        const local = rotate(p, -turn);
        return { along: alongX ? local.x : local.y, up: sign * ((alongX ? local.y : local.x) - low) };
      },
      rotation: ((((Math.atan2(-direction.x, direction.y) * 180) / Math.PI) % 360) + 360) % 360,
    };
  };
  if (roof.kind === 'gable') {
    const middle = (a0 + a1) / 2;
    return [slope('a', a0, middle), slope('b', a1, middle)];
  }
  return [roof.flipped ? slope('a', a0, a1) : slope('a', a1, a0)];
}

/** Slope over (or nearest to) a point of the plan. */
export function slopeAt(slopes: readonly Slope[], p: Vec2): Slope | undefined {
  return slopes.reduce<Slope | undefined>((best, slope) => (!best || slope.of(p).up < best.of(p).up ? slope : best), undefined);
}

/** Plane with the given heights: `atEave` at up = 0, rising by `up` per cm towards the ridge and by `along` per cm along it. */
function planeOn(slope: Slope, atEave: number, up: number, along = 0): Plane {
  // Linear in the plan: work it out from three points
  const origin = { x: 0, y: 0 };
  const height = (p: Vec2) => {
    const local = slope.of(p);
    return atEave + local.up * up + local.along * along;
  };
  const c = height(origin);
  return { a: height({ x: 1, y: 0 }) - c, b: height({ x: 0, y: 1 }) - c, c };
}

/** Height of the roof underside over a point of a slope. */
export const slopeHeight = (slope: Slope, up: number): number => slope.base + up * slope.tan;
/** Distance up a slope where its underside reaches `height`. */
export const upAtHeight = (slope: Slope, height: number): number => (height - slope.base) / slope.tan;

/** Positions along the ridge of the rafters under a slope: evenly between the gables. */
export function raftersAlong(slope: Slope): number[] {
  const from = slope.start + slope.wall;
  const to = slope.end - slope.wall;
  const count = Math.max(1, Math.round((to - from) / RAFTER.spacing));
  return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
}

export const nearestRafter = (slope: Slope, along: number): number =>
  raftersAlong(slope).reduce((best, next) => (Math.abs(next - along) < Math.abs(best - along) ? next : best));

// ------------------------------------------------------------ roof windows and dormers

export const roofElementKind = (object: Pick<PlacedObject, 'catalogId'>): RoofElementKind | undefined =>
  objectItem({ catalogId: object.catalogId }).roofElement;
export const isRoofElement = (object: Pick<PlacedObject, 'catalogId'>): boolean => roofElementKind(object) !== undefined;

/** Smallest and largest sizes (cm): width, and length up the slope (windows) or depth in the plan (dormers). */
export const ROOF_WINDOW_LIMITS = { width: [45, 200], length: [55, 300] } as const;
export const DORMER_LIMITS = { width: [110, 1200], depth: [40, 800] } as const;
/** Lowest window in the front of a dormer (cm). */
const MIN_WINDOW = 35;
/** Thickness of the window board inside a dormer (cm). */
export const SILL_BOARD = 2.8;
/** A dormer's front wall is at least this much higher than the slope it stands on (cm). */
const MIN_FRONT = 60;

/** Where an object lies on its slope: middle along the ridge, distance up of its front and back edge. */
export interface OnSlope {
  readonly slope: Slope;
  readonly along: number;
  readonly width: number;
  readonly front: number;
  readonly back: number;
}

export function onSlope(slopes: readonly Slope[], object: PlacedObject): OnSlope | null {
  const slope = slopeAt(slopes, object.position);
  if (!slope) return null;
  const { width, depth } = objectSize(object);
  const { along, up } = slope.of(object.position);
  return { slope, along, width, front: up - depth / 2, back: up + depth / 2 };
}

/** How steep the dormer's own roof is (tangent), falling to the front (shed, flat) or to both sides (gable). */
function dormerTan(kind: Dormer['kind'], slope: Slope, front: number, back: number, width: number): number {
  if (kind === 'flat') return 0.035;
  if (kind === 'shed') return Math.min(Math.tan((18 * Math.PI) / 180), 0.32 * slope.tan);
  // As steep as the house, but the eaves stay well above the slope
  const room = (back - front) * slope.tan - MIN_FRONT - 15;
  return Math.max(0.18, Math.min(slope.tan, 0.85, room / (width / 2)));
}

function buildDormer(attic: { readonly ceiling: number; readonly open: boolean; readonly loftLevel: number }, place: OnSlope, id: Id, kind: Dormer['kind']): Dormer | null {
  const { slope, along, width, front, back } = place;
  const depth = back - front;
  const tan = dormerTan(kind, slope, front, back, width);
  const top = slopeHeight(slope, back);
  const main = planeOn(slope, slope.base, slope.tan);
  const planes = kind === 'gable'
    ? [-1, 1].map((side) => planeOn(slope, top + side * along * tan, 0, -side * tan))
    : [planeOn(slope, top - back * tan, tan)];
  /** The dormer's ceiling (or roof) over a strip of the plan, as far as it is higher than the slope. */
  const cellsOver = (overSide: number, overFront: number): SlopeCell[] =>
    planes.flatMap((plane, i) => {
      const half = width / 2 + overSide;
      const from = kind === 'gable' && i === 1 ? along : along - half;
      const to = kind === 'gable' && i === 0 ? along : along + half;
      const strip = [slope.at(from, front - overFront), slope.at(to, front - overFront), slope.at(to, back + 1), slope.at(from, back + 1)];
      const polygon = keepWhere(strip, difference(plane, main));
      return polygon.length >= 3 && polygonArea(polygon) > 1 ? [{ polygon, plane }] : [];
    });
  const cells = cellsOver(0, 0);
  if (cells.length === 0) return null;
  // The union of the cells is convex: front corners, then up the sides to the valley and the ridge
  const outline = planes.reduce<Vec2[]>(
    (polygon, plane) => keepWhere(polygon, difference(plane, main)),
    [slope.at(along - width / 2, front), slope.at(along + width / 2, front), slope.at(along + width / 2, back + 1), slope.at(along - width / 2, back + 1)],
  );
  // Seen from inside looking out (down the slope): which end of the front is on the left
  const a = slope.at(along - width / 2, front);
  const b = slope.at(along + width / 2, front);
  const foot = slope.at(along, front - 1);
  const middle = slope.at(along, front);
  const out = { x: foot.x - middle.x, y: foot.y - middle.y };
  const aIsLeft = (b.x - a.x) * -out.y + (b.y - a.y) * out.x > 0;
  // Window: as wide as the front allows, between the slope (or a comfortable sill) and the dormer's ceiling
  const stands = slopeHeight(slope, front + DORMER_WALL);
  const clear = width - 2 * DORMER_WALL - 16;
  const windowWidth = kind === 'gable' ? Math.min(clear, Math.max(80, width * 0.62)) : clear;
  const under = kind === 'gable' ? top - (windowWidth / 2) * tan : top - depth * tan;
  // A dormer above the flat ceiling gives light to the loft: its window counts from the floor there
  const inLoft = !attic.open && slopeHeight(slope, front) >= attic.ceiling - 5;
  const head = Math.min(under - 14, attic.open || inLoft ? Infinity : attic.ceiling - 8);
  // Where the front stands on the outer wall, the window board covers that wall: level, just above its inner edge
  const ledge = slopeHeight(slope, slope.wall) + SILL_BOARD + 0.2;
  const lowest = slope.wall - front > DORMER_WALL && head - ledge >= MIN_WINDOW ? ledge : stands + 9;
  const sill = Math.max(lowest, Math.min(88 + (inLoft ? attic.loftLevel : 0), head - 90));
  const height = Math.min(head - sill, 160);
  return {
    id, kind, outline, cells,
    cover: cellsOver(kind === 'gable' ? 18 : 14, 22),
    slope: main,
    front: aIsLeft ? [a, b] : [b, a],
    out,
    // A gable's cheeks end where its roof runs into the slope; further up they would show in the ceiling
    depth: kind === 'gable' ? Math.min(depth, upAtHeight(slope, top - (width / 2 - DORMER_WALL) * tan) - front) : depth,
    reveal: Math.max(0, slope.wall - front),
    inLoft,
    window: height >= MIN_WINDOW && windowWidth >= 40 ? { offset: width / 2, width: windowWidth, height, sill } : null,
  };
}

function buildWindow(place: OnSlope, id: Id): RoofWindow {
  const { slope, along, width, front, back } = place;
  const cos = 1 / Math.hypot(1, slope.tan);
  const a = [slope.at(along - width / 2, front), slope.at(along + width / 2, front), slope.at(along + width / 2, back), slope.at(along - width / 2, back)] as const;
  // Lower left as seen from inside, looking down the slope to the outside
  const out = { x: a[0].x - a[3].x, y: a[0].y - a[3].y };
  const aIsLeft = (a[1].x - a[0].x) * -out.y + (a[1].y - a[0].y) * out.x > 0;
  return {
    id,
    corners: aIsLeft ? a : [a[1], a[0], a[3], a[2]],
    plane: planeOn(slope, slope.base, slope.tan),
    width,
    length: (back - front) / cos,
  };
}

const difference = (p: Plane, q: Plane): Plane => ({ a: p.a - q.a, b: p.b - q.b, c: p.c - q.c });

/** The part of a convex polygon where `plane` is not negative. */
export function keepWhere(polygon: readonly Vec2[], plane: Plane): Vec2[] {
  const result: Vec2[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i]!;
    const q = polygon[(i + 1) % polygon.length]!;
    const hp = planeAt(plane, p);
    const hq = planeAt(plane, q);
    if (hp >= -1e-6) result.push(p);
    if ((hp > 1e-6 && hq < -1e-6) || (hp < -1e-6 && hq > 1e-6)) {
      const t = hp / (hp - hq);
      result.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  }
  return result;
}

/** The common part of two convex polygons. */
export function intersectConvex(polygon: readonly Vec2[], clip: readonly Vec2[]): Vec2[] {
  const centre = polygonCentroid(clip);
  let result: Vec2[] = [...polygon];
  for (let i = 0; i < clip.length && result.length >= 3; i++) {
    const a = clip[i]!;
    const b = clip[(i + 1) % clip.length]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) continue;
    const keepLeft = (b.x - a.x) * (centre.y - a.y) - (b.y - a.y) * (centre.x - a.x) >= 0;
    result = clipToHalfPlane(result, a, b, keepLeft);
  }
  return result.length >= 3 ? result : [];
}

// ------------------------------------------------------------ the whole space under the roof

const FAR = 2000;
const shapes = new WeakMap<Floor, { attic: Attic | null }>();

/**
 * The space under the roof of a floor with a pitched roof; null without one. `floor` is the floor as stored in the
 * project (with its roof windows and dormers among the objects) and must be the top floor.
 */
export function atticShape(floor: Floor): Attic | null {
  const known = atticOf(floor);
  if (known) return known;
  let entry = shapes.get(floor);
  if (!entry) {
    entry = { attic: buildAttic(floor) };
    shapes.set(floor, entry);
  }
  return entry.attic;
}

/** Whether the roof comes down into the rooms of the floor or has windows or dormers for them. */
export const hasAtticRooms = (floor: Floor): boolean =>
  isPitched(floor.roof) && (floor.roof.knee !== undefined || !!floor.roof.open || floor.objects.some(isRoofElement));

function buildAttic(floor: Floor): Attic | null {
  const roof = floor.roof;
  const slopes = roofSlopes(floor);
  if (!roof || slopes.length === 0) return null;
  const site = floorRoofSite(floor, roof)!;
  const open = !!roof.open;
  const ceiling = roofBase(floor);
  const main = slopes.map((slope): SlopeCell => {
    const top = slopes.length > 1 ? slope.run : slope.run + FAR;
    return {
      polygon: [slope.at(slope.start - FAR, -FAR), slope.at(slope.end + FAR, -FAR), slope.at(slope.end + FAR, top), slope.at(slope.start - FAR, top)],
      plane: planeOn(slope, slope.base, slope.tan),
    };
  });
  const windows: RoofWindow[] = [];
  const dormers: Dormer[] = [];
  for (const object of floor.objects) {
    const kind = roofElementKind(object);
    if (!kind) continue;
    const place = onSlope(slopes, object);
    if (!place) continue;
    if (kind === 'window') windows.push(buildWindow(place, object.id));
    else {
      const dormer = buildDormer({ ceiling, open, loftLevel: Math.max(floor.height, ceiling) }, place, object.id, kind);
      if (dormer) dormers.push(dormer);
    }
  }
  const cells: SlopeCell[] = [];
  const taken: (readonly Vec2[])[] = [];
  for (const dormer of dormers) {
    for (const cell of dormer.cells) {
      for (const polygon of subtractConvexAll(cell.polygon, taken)) cells.push({ polygon, plane: cell.plane });
    }
    taken.push(dormer.outline);
  }
  for (const cell of main) {
    for (const polygon of subtractConvexAll(cell.polygon, taken)) cells.push({ polygon, plane: cell.plane });
  }
  return {
    site,
    thickness: ROOF_THICKNESS / Math.cos(Math.atan(slopes[0]!.tan)),
    slopes: main,
    cells,
    windows,
    dormers,
    ceiling,
    open,
    ridge: slopeHeight(slopes[0]!, slopes[0]!.run),
    loft: false,
  };
}

/** Everything `lift` cm lower: the same roof seen from a floor that much higher. */
export function lowerAttic(attic: Attic, lift: number): Attic {
  const plane = (p: Plane): Plane => ({ ...p, c: p.c - lift });
  const cell = (c: SlopeCell): SlopeCell => ({ ...c, plane: plane(c.plane) });
  return {
    ...attic,
    site: { ...attic.site, base: attic.site.base - lift },
    slopes: attic.slopes.map(cell),
    cells: attic.cells.map(cell),
    windows: attic.windows.map((w) => ({ ...w, plane: plane(w.plane) })),
    dormers: attic.dormers.map((d) => ({
      ...d,
      cells: d.cells.map(cell),
      cover: d.cover.map(cell),
      slope: plane(d.slope),
      window: d.window && { ...d.window, sill: d.window.sill - lift },
    })),
    ceiling: attic.ceiling - lift,
    ridge: attic.ridge - lift,
  };
}

/** Underside of the roof over a point, with the dormers (cm above the floor). */
export function roofAt(attic: Attic, p: Vec2): number {
  for (const dormer of attic.dormers) {
    if (!pointInPolygon(p, dormer.outline)) continue;
    return Math.min(...dormer.cells.map((cell) => planeAt(cell.plane, p)));
  }
  return Math.min(...attic.slopes.map((cell) => planeAt(cell.plane, p)));
}

/** Ceiling of the rooms over a point: the roof, or the flat ceiling below it. */
export const ceilingAt = (attic: Attic, p: Vec2): number => (attic.open ? roofAt(attic, p) : Math.min(attic.ceiling, roofAt(attic, p)));

/** A piece of a room's ceiling: convex, at the height of its plane. */
export interface CeilingPiece extends SlopeCell {
  readonly flat: boolean;
}

/** The ceiling over a (possibly concave) room as flat pieces: under the slopes, in dormers and the flat part between. */
export function ceilingPieces(attic: Attic, polygon: readonly Vec2[]): CeilingPiece[] {
  const pieces: CeilingPiece[] = [];
  const keep = (part: Vec2[], plane: Plane, flat: boolean) => {
    if (part.length >= 3 && polygonArea(part) > 0.5) pieces.push({ polygon: part, plane, flat });
  };
  for (const convex of convexPieces(polygon)) {
    for (const cell of attic.cells) {
      const part = intersectConvex(convex, cell.polygon);
      if (part.length < 3) continue;
      if (attic.open) {
        keep(part, cell.plane, false);
        continue;
      }
      const flat: Plane = { a: 0, b: 0, c: attic.ceiling };
      keep(keepWhere(part, difference(flat, cell.plane)), cell.plane, false);
      keep(keepWhere(part, difference(cell.plane, flat)), flat, true);
    }
  }
  return pieces;
}

/** Whether a room's ceiling is flat all over: only there a suspended ceiling with light (Room.cove) fits. */
export const hasFlatCeiling = (attic: Attic | undefined, room: Pick<Room, 'polygon'>): boolean =>
  !attic || (!attic.open && ceilingPieces(attic, room.polygon).every((piece) => piece.flat));

/** Height of the middle of a roof window (cm). */
export const windowHeight = (window: RoofWindow): number => (planeAt(window.plane, window.corners[0]) + planeAt(window.plane, window.corners[2])) / 2;
export const windowCentre = (window: RoofWindow): Vec2 => ({ x: (window.corners[0].x + window.corners[2].x) / 2, y: (window.corners[0].y + window.corners[2].y) / 2 });

/** The roof windows that give light to the rooms of a floor (above a flat ceiling they belong to the loft). */
export function roomWindows(attic: Attic): RoofWindow[] {
  const top = attic.open ? Infinity : attic.ceiling;
  return attic.windows.filter((window) => windowHeight(window) > 0 && windowHeight(window) < top);
}

/** Area of a room where the ceiling is at least `height` high (cm²). */
export function areaAbove(attic: Attic, polygon: readonly Vec2[], height: number): number {
  return ceilingPieces(attic, polygon).reduce((sum, piece) => {
    const part = keepWhere(piece.polygon, { ...piece.plane, c: piece.plane.c - height });
    return sum + (part.length >= 3 ? polygonArea(part) : 0);
  }, 0);
}

/**
 * Living area under a sloped ceiling (cm²) as the German Wohnflächenverordnung counts it: below 1 m not at all,
 * between 1 m and 2 m half, above that in full.
 */
export function livingArea(attic: Attic, polygon: readonly Vec2[]): number {
  return (areaAbove(attic, polygon, 100) + areaAbove(attic, polygon, 200)) / 2;
}

/** Lines on the floor of a room where the ceiling is exactly `height` high (plan cm). */
export function heightLines(attic: Attic, polygon: readonly Vec2[], height: number): [Vec2, Vec2][] {
  const lines: [Vec2, Vec2][] = [];
  for (const piece of ceilingPieces(attic, polygon)) {
    if (piece.flat) continue;
    const crossings: Vec2[] = [];
    piece.polygon.forEach((p, i) => {
      const q = piece.polygon[(i + 1) % piece.polygon.length]!;
      const hp = planeAt(piece.plane, p) - height;
      const hq = planeAt(piece.plane, q) - height;
      if ((hp < 0 && hq >= 0) || (hp >= 0 && hq < 0)) crossings.push(add(p, scale({ x: q.x - p.x, y: q.y - p.y }, hp / (hp - hq))));
    });
    if (crossings.length === 2 && Math.hypot(crossings[0]!.x - crossings[1]!.x, crossings[0]!.y - crossings[1]!.y) > 1) lines.push([crossings[0]!, crossings[1]!]);
  }
  return lines;
}
