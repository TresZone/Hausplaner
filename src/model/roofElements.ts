import { findCatalogItem } from '../catalog/catalog';
import { createPlacedObject, objectSize } from '../catalog/placement';
import type { RoofElementKind } from '../catalog/types';
import { polygonArea } from '../utils/geometry';
import type { Vec2 } from '../utils/vec2';
import {
  type Attic,
  atticShape,
  DORMER_LIMITS,
  DORMER_WALL,
  intersectConvex,
  isRoofElement,
  LINING,
  onSlope,
  ROOF_WINDOW_LIMITS,
  roofElementKind,
  roofSlopes,
  type Slope,
  slopeAt,
  slopeHeight,
  upAtHeight,
} from './attic';
import { fitChimney } from './roofSurface';
import { loftHeight, MIN_LOFT_HEIGHT } from './building';
import { ceilingUnderside } from './stairs';
import type { Floor, Id, PlacedObject } from './types';

/**
 * Keeps roof windows and dormers (format 20) where they can be built: on a slope of the roof, looking down it,
 * between the outer wall and the ridge and not across the flat ceiling. Everything that places, moves or
 * resizes one, or changes the roof under it, goes through here.
 */

/** Clear distance of a window from the walls and from the ridge (cm, plan). */
const EDGE = 5;
/** A dormer needs at least this much height at its front wall (cm). */
const MIN_FRONT_HEIGHT = 75;

const clamp = (value: number, min: number, max: number): number => (max < min ? (min + max) / 2 : Math.min(Math.max(value, min), max));
const round = (value: number): number => Math.round(value * 100) / 100;

/** Stretches up a slope where something can lie: in the rooms, and in the loft above the flat ceiling. */
function zones(floor: Floor, slope: Slope, window: boolean): { from: number; to: number }[] {
  const gable = slope.roof.kind === 'gable';
  const from = window ? slope.wall + EDGE : 0;
  const to = gable ? slope.run - EDGE : slope.run - (window ? slope.wall + EDGE : slope.wall);
  if (slope.roof.open) return [{ from: window ? Math.max(from, upAtHeight(slope, 12)) : from, to }];
  const ceiling = ceilingUnderside(floor);
  const above = Math.max(floor.height, ceiling);
  const rooms = { from: window ? Math.max(from, upAtHeight(slope, 12)) : from, to: Math.min(to, upAtHeight(slope, window ? ceiling - 4 : above)) };
  const loft = { from: Math.max(from, upAtHeight(slope, window ? above + 12 : ceiling)), to };
  return [rooms, ...(loftHeight(floor) >= MIN_LOFT_HEIGHT ? [loft] : [])];
}

/** Least depth of a dormer in the plan (cm), so its front wall has room for a window. */
function minDepth(kind: RoofElementKind, slope: Slope): number {
  const own = kind === 'flat' ? 0.035 : kind === 'shed' ? Math.min(0.325, 0.32 * slope.tan) : 0;
  return Math.max(DORMER_LIMITS.depth[0], MIN_FRONT_HEIGHT / Math.max(slope.tan - own, 0.05));
}

/**
 * The object as it can be built, or null where it does not fit on the roof at all (no pitched roof, too low).
 * Applying it again changes nothing.
 */
export function fitRoofElement(floor: Floor, object: PlacedObject): PlacedObject | null {
  const kind = roofElementKind(object);
  if (!kind) return object;
  const place = onSlope(roofSlopes(floor), object);
  if (!place) return null;
  const { slope } = place;
  const isWindow = kind === 'window';
  const cos = 1 / Math.hypot(1, slope.tan);
  const least = isWindow ? ROOF_WINDOW_LIMITS.length[0] * cos : minDepth(kind, slope);
  const most = isWindow ? ROOF_WINDOW_LIMITS.length[1] * cos : DORMER_LIMITS.depth[1];
  const middle = (place.front + place.back) / 2;
  // The stretch it lies in, or the nearest one with enough room
  const fitting = zones(floor, slope, isWindow).filter((zone) => zone.to - zone.from >= least - 0.01);
  const distance = (zone: { from: number; to: number }) => Math.max(zone.from - middle, middle - zone.to, 0);
  const zone = fitting.reduce<{ from: number; to: number } | undefined>((best, next) => (!best || distance(next) < distance(best) ? next : best), undefined);
  if (!zone) return null;
  const depth = clamp(place.back - place.front, least, Math.min(most, zone.to - zone.from));
  const up = clamp(middle, zone.from + depth / 2, zone.to - depth / 2);
  const limits = isWindow ? ROOF_WINDOW_LIMITS.width : DORMER_LIMITS.width;
  const from = slope.start + slope.wall + (isWindow ? EDGE : 0);
  const to = slope.end - slope.wall - (isWindow ? EDGE : 0);
  if (to - from < limits[0]) return null;
  const width = clamp(place.width, limits[0], Math.min(limits[1], to - from));
  const along = clamp(place.along, from + width / 2, to - width / 2);
  const item = findCatalogItem(object.catalogId);
  const position = slope.at(along, up);
  const next: PlacedObject = {
    ...object,
    position: { x: round(position.x), y: round(position.y) },
    elevation: 0,
    rotation: Math.round(slope.rotation * 1000) / 1000 % 360,
    scale: { x: Math.round((width / item.width) * 1e4) / 1e4, y: Math.round((depth / item.depth) * 1e4) / 1e4, z: 1 },
  };
  return sameplace(object, next) ? object : next;
}

/** Differences below a tenth of a millimetre are rounding. */
function sameplace(a: PlacedObject, b: PlacedObject): boolean {
  return Math.abs(a.position.x - b.position.x) < 0.03 && Math.abs(a.position.y - b.position.y) < 0.03
    && Math.abs(a.scale.x - b.scale.x) < 2e-4 && Math.abs(a.scale.y - b.scale.y) < 2e-4
    && a.scale.z === 1 && a.elevation === 0 && Math.abs(a.rotation - b.rotation) < 0.01;
}

/** Height of the upper edge of new windows and of the ceiling at the front of new dormers (cm above the floor). */
const HEAD = 212;
const DORMER_HEAD = 232;
/** Up to this height of the flat ceiling a new flat dormer carries it on to its window (cm). */
const FLUSH_CEILING = 280;

/** A new roof window or dormer at a point of the plan, at a usual height above the floor; null: no room for it. */
export function newRoofElement(floor: Floor, catalogId: string, at: Vec2): PlacedObject | null {
  const item = findCatalogItem(catalogId);
  const kind = item.roofElement;
  const slope = slopeAt(roofSlopes(floor), at);
  if (!kind || !slope) return null;
  const { along, up } = slope.of(at);
  const cos = 1 / Math.hypot(1, slope.tan);
  const ceiling = ceilingUnderside(floor);
  const above = Math.max(floor.height, ceiling);
  // A click above the flat ceiling means the loft; so does a roof that begins above the rooms
  const loft = !slope.roof.open && loftHeight(floor) >= MIN_LOFT_HEIGHT && (slopeHeight(slope, slope.wall) > ceiling - 40 || slopeHeight(slope, up) > above + 60);
  const level = loft ? above : 0;
  let front: number;
  let depth: number;
  if (kind === 'window') {
    depth = item.depth * cos;
    front = upAtHeight(slope, level + (loft ? 150 : HEAD)) - depth;
  } else {
    front = Math.max(0, upAtHeight(slope, level + 85));
    const own = kind === 'flat' ? 0.035 : kind === 'shed' ? Math.min(0.325, 0.32 * slope.tan) : 0;
    // The roof of a flat dormer hardly rises towards the room: it must begin above the flat ceiling, or a lower
    // piece of ceiling would be left at the window
    const flush = kind === 'flat' && !slope.roof.open && ceiling <= FLUSH_CEILING ? ceiling + LINING + 1 : 0;
    const head = level + (loft ? 170 : Math.max(DORMER_HEAD, flush)) + (kind === 'gable' ? 20 : 0);
    depth = Math.max(minDepth(kind, slope), (head - slopeHeight(slope, front)) / Math.max(slope.tan - own, 0.05));
  }
  const object = createPlacedObject(item, slope.at(along, front + depth / 2), slope.rotation);
  return fitRoofElement(floor, { ...object, scale: { x: 1, y: depth / item.depth, z: 1 } });
}

/** Like newRoofElement, but beside what already lies in the roof: along the ridge, then on the other slope. */
export function freeRoofElement(floor: Floor, catalogId: string, at: Vec2): PlacedObject | null {
  const slopes = roofSlopes(floor);
  const near = slopeAt(slopes, at);
  if (!near) return null;
  const first = newRoofElement(floor, catalogId, at);
  for (const slope of [near, ...slopes.filter((other) => other !== near)]) {
    const { along, up } = near.of(at);
    for (let step = 0; step <= 40; step++) {
      const offset = Math.ceil(step / 2) * 45 * (step % 2 === 0 ? 1 : -1);
      if (along + offset < slope.start || along + offset > slope.end) continue;
      const object = newRoofElement(floor, catalogId, slope.at(along + offset, up));
      if (object && !overlappingRoofElements({ ...floor, objects: [...floor.objects, object] }).includes(object.id)) return object;
    }
  }
  return first;
}

/**
 * The objects of a floor after its roof, walls or height changed: roof windows keep their length up the slope,
 * and everything on the roof is moved to where it fits. What no longer fits stays as it is and is not built.
 */
export function refitRoofElements(before: Floor, after: Floor): Floor {
  return withFittedChimneys(refitOnSlopes(before, after));
}

function withFittedChimneys(floor: Floor): Floor {
  const objects = floor.objects.map((object) => fitChimney(floor, object));
  return objects.some((object, i) => object !== floor.objects[i]) ? { ...floor, objects } : floor;
}

function refitOnSlopes(before: Floor, after: Floor): Floor {
  if (!after.objects.some(isRoofElement)) return after;
  const oldTan = roofSlopes(before)[0]?.tan;
  const newTan = roofSlopes(after)[0]?.tan;
  if (newTan === undefined) return after;
  const stretch = oldTan === undefined ? 1 : Math.hypot(1, oldTan) / Math.hypot(1, newTan);
  let changed = false;
  const objects = after.objects.map((object) => {
    const kind = roofElementKind(object);
    if (!kind) return object;
    const scaled = kind === 'window' && Math.abs(stretch - 1) > 1e-6 ? { ...object, scale: { ...object.scale, y: object.scale.y * stretch } } : object;
    const next = fitRoofElement(after, scaled) ?? scaled;
    if (next !== object) changed = true;
    return next;
  });
  return changed ? { ...after, objects } : after;
}

/** Sizes of a roof window or dormer as shown in the panel (cm). */
export interface RoofElementSize {
  readonly kind: RoofElementKind;
  readonly width: number;
  /** Windows: length up the slope; dormers: depth in the plan. */
  readonly length: number;
  /** Height above the floor (of the loft, for what lies there) of the lower and upper edge of the window. */
  readonly sill: number | null;
  readonly head: number | null;
  /** Dormers: height of the ceiling at the front wall. */
  readonly inside: number | null;
  readonly loft: boolean;
}

export function roofElementSize(floor: Floor, object: PlacedObject): RoofElementSize | null {
  const kind = roofElementKind(object);
  const attic = atticShape(floor);
  const place = onSlope(roofSlopes(floor), object);
  if (!kind || !attic || !place) return null;
  const { width, depth } = objectSize(object);
  const { slope, front, back } = place;
  const loft = inLoft(attic, slopeHeight(slope, (front + back) / 2), kind, slopeHeight(slope, front));
  const level = loft ? Math.max(floor.height, attic.ceiling) : 0;
  if (kind === 'window') {
    return { kind, width, length: depth * Math.hypot(1, slope.tan), sill: slopeHeight(slope, front) - level, head: slopeHeight(slope, back) - level, inside: null, loft };
  }
  const dormer = attic.dormers.find((entry) => entry.id === object.id);
  const inside = dormer ? Math.max(...dormer.cells.map((cell) => {
    const p = slope.at(place.along, front + DORMER_WALL);
    return cell.plane.a * p.x + cell.plane.b * p.y + cell.plane.c;
  })) - level : null;
  const window = dormer?.window;
  return { kind, width, length: depth, sill: window ? window.sill - level : null, head: window ? window.sill + window.height - level : null, inside, loft };
}

const inLoft = (attic: Attic, middle: number, kind: RoofElementKind, front: number): boolean =>
  !attic.open && (kind === 'window' ? middle : front) >= attic.ceiling - 5;

/** Roof windows and dormers that lie on top of each other (ids). */
export function overlappingRoofElements(floor: Floor): Id[] {
  const attic = atticShape(floor);
  if (!attic) return [];
  const outlines = [
    ...attic.windows.map((window) => ({ id: window.id, polygon: window.corners as readonly Vec2[] })),
    ...attic.dormers.map((dormer) => ({ id: dormer.id, polygon: dormer.outline })),
  ];
  return outlines
    .filter((entry) => outlines.some((other) => other !== entry && polygonArea(intersectConvex(entry.polygon, other.polygon)) > 20))
    .map((entry) => entry.id);
}
