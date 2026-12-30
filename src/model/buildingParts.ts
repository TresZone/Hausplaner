import { ShapeUtils, Vector2 } from 'three';
import { boundsOf, pointInPolygon, polygonArea, polygonCentroid, subtractConvexAll, type Bounds } from '../utils/geometry';
import { rotate, type Vec2 } from '../utils/vec2';
import { findCatalogItem } from '../catalog/catalog';
import { objectCorners } from '../catalog/placement';
import { eaveHeight, roofBase, roofBounds, roofTurn } from './roofShape';
import { detectOutlines } from './rooms';
import { wallSideRooms } from './surfaces';
import { computeWallOutlines } from './wallOutlines';
import type { AnnexRoof, Floor, Roof } from './types';

/**
 * Parts of a house (format 15): a floor with a floor above can have parts that the floor above does not
 * cover, e.g. a single-storey granny flat or garage next to a two-storey house. Each such part can get its
 * own roof (Floor.annexRoofs); parts without one get a plain flat roof (viewer3d/roofBuilder.ts).
 *
 * A part is a group of rooms (or the parts of rooms) outside the outline of the floor above; rooms that are
 * only separated by a wall belong to the same part. Its roof covers the rectangle around those rooms and
 * their outer walls; on sides where the part leans against the higher house the roof has no overhang.
 */

/** Parts smaller than this (cm², 1 m²) are slivers from walls that do not line up exactly. */
const MIN_PART_AREA = 10_000;
/** Outer wall thickness when a part has no outer walls to measure (cm). */
const FALLBACK_WALL = 30;
/** Step when looking for the higher house next to a side of a part (cm). */
const PROBE_STEP = 2;

/** One side of the rectangle under a roof, in the roof's own directions. */
export type RoofSide = 'minX' | 'maxX' | 'minY' | 'maxY';
export const ROOF_SIDES: readonly RoofSide[] = ['minX', 'maxX', 'minY', 'maxY'];

/** What a roof stands on: the rectangle it covers and the height of the walls below it. */
export interface RoofSite {
  /** Rectangle around the outer wall faces, in the roof's own (turned) directions (cm). */
  readonly bounds: Bounds;
  /** Height of the wall tops, relative to the floor (cm). */
  readonly base: number;
  /** Flat roofs follow these outlines of the house (plan cm); empty: they cover the rectangle. */
  readonly outlines: readonly (readonly Vec2[])[];
  /** Sides that lean against a higher part of the house: no overhang and no parapet there. */
  readonly attached: readonly RoofSide[];
  /** Roof windows and dormers seen from above: solar modules leave them out (plan cm). */
  readonly keepOut?: readonly (readonly Vec2[])[];
}

/** A part of a floor without a floor above it. */
export interface BuildingPart {
  /** The rooms (or parts of rooms) of the part as convex pieces (plan cm). */
  readonly pieces: readonly (readonly Vec2[])[];
  /** Floor area of those pieces (cm²). */
  readonly area: number;
  /** A point inside the part (plan cm): stored with its roof (AnnexRoof.at). */
  readonly anchor: Vec2;
}

/** A simple (possibly concave) polygon as convex pieces (triangles) of the same points. */
export function convexPieces<P extends Vec2>(polygon: readonly P[]): P[][] {
  if (polygon.length < 3) return [];
  const contour = polygon.map((p) => new Vector2(p.x, p.y));
  return ShapeUtils.triangulateShape(contour, []).map(([i, j, k]) => [polygon[i!]!, polygon[j!]!, polygon[k!]!]);
}

/**
 * The parts of `polygon` (plan cm) that lie outside the given convex pieces, as convex pieces.
 * A room may stick out only partly (a hallway reaching beyond the upper floor): only that part counts.
 */
export function outsideOf(polygon: readonly Vec2[], covered: readonly (readonly Vec2[])[]): Vec2[][] {
  // Slivers along shared edges are rounding noise
  return convexPieces(polygon)
    .flatMap((piece) => subtractConvexAll(piece, covered))
    .filter((piece) => polygonArea(piece) >= 1);
}

/** Convex pieces of the outlines of `above` (outer wall faces): what the floor above covers. */
export const coveredPieces = (above: Floor): Vec2[][] => detectOutlines(above.walls).flatMap(convexPieces);

/** Thickest wall of the floor (cm), at least the fallback for outer walls. */
const thickestWall = (floor: Floor): number => floor.walls.reduce((max, wall) => Math.max(max, wall.thickness), 0) || FALLBACK_WALL;

const overlaps = (a: Bounds, b: Bounds, gap: number): boolean =>
  a.minX - gap <= b.maxX && b.minX - gap <= a.maxX && a.minY - gap <= b.maxY && b.minY - gap <= a.maxY;

/** The parts of `floor` that `above` does not cover, largest first. */
export function annexParts(floor: Floor, above: Floor): BuildingPart[] {
  const covered = coveredPieces(above);
  const pieces = floor.rooms.flatMap((room) => outsideOf(room.polygon, covered));
  if (pieces.length === 0) return [];
  const boxes = pieces.map((piece) => boundsOf(piece)!);
  // Rooms separated by no more than a wall belong together
  const gap = thickestWall(floor) + 2;
  const group = pieces.map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i]!)));
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      if (overlaps(boxes[i]!, boxes[j]!, gap)) group[find(i)] = find(j);
    }
  }
  const byGroup = new Map<number, Vec2[][]>();
  pieces.forEach((piece, i) => byGroup.set(find(i), [...(byGroup.get(find(i)) ?? []), piece]));
  const parts: BuildingPart[] = [];
  for (const members of byGroup.values()) {
    const area = members.reduce((sum, piece) => sum + polygonArea(piece), 0);
    if (area < MIN_PART_AREA) continue;
    const largest = members.reduce((best, piece) => (polygonArea(piece) > polygonArea(best) ? piece : best));
    const centre = polygonCentroid(largest);
    parts.push({ pieces: members, area, anchor: { x: Math.round(centre.x), y: Math.round(centre.y) } });
  }
  return parts.sort((a, b) => b.area - a.area);
}

/** The part that contains `at`, if it still exists (walls may have moved since the roof was set). */
export function partAt(parts: readonly BuildingPart[], at: Vec2): BuildingPart | undefined {
  return (
    parts.find((part) => part.pieces.some((piece) => pointInPolygon(at, piece))) ??
    parts.find((part) => {
      const box = boundsOf(part.pieces.flat());
      return box !== null && overlaps(box, { minX: at.x, maxX: at.x, minY: at.y, maxY: at.y }, 0);
    })
  );
}

/** The own roof of a part, if it has one. */
export function annexRoofOf(floor: Floor, part: BuildingPart): AnnexRoof | undefined {
  return (floor.annexRoofs ?? []).find((roof) => partAt([part], roof.at) === part);
}

/** The roof of a whole floor (the top floor): the rectangle around its outer walls, as before format 15. */
export function floorRoofSite(floor: Floor, roof: Roof): RoofSite | null {
  // The house as built (model/building.ts) knows the site already: its floors differ from the stored ones
  const built = (floor as { readonly attic?: { readonly site: RoofSite } }).attic;
  if (built) return built.site;
  const bounds = roofBounds(floor, roof);
  if (!bounds) return null;
  const keepOut = floor.objects
    .filter((object) => {
      const item = findCatalogItem(object.catalogId);
      return item.mount === 'chimney' || (item.roofElement !== undefined && roof.kind !== 'flat');
    })
    .map((object) => objectCorners(object));
  return { bounds, base: eaveHeight(floor, roof), outlines: detectOutlines(floor.walls), attached: [], ...(keepOut.length > 0 ? { keepOut } : {}) };
}

/**
 * The roof of a part: the rectangle around its rooms and outer walls. Towards the higher house it ends at
 * that house's outer wall face; such sides count as attached (no overhang, no parapet).
 */
export function annexRoofSite(floor: Floor, above: Floor, part: BuildingPart, roof: Roof): RoofSite | null {
  const turn = roofTurn(roof);
  const toFrame = (p: Vec2): Vec2 => (turn === 0 ? p : rotate(p, -turn));
  const rooms = boundsOf(part.pieces.flat().map(toFrame));
  if (!rooms) return null;
  const covered = coveredPieces(above).map((piece) => piece.map(toFrame));
  const isCovered = (p: Vec2) => covered.some((piece) => pointInPolygon(p, piece));
  // Outer walls next to the part: the roof reaches over them
  const outlines = computeWallOutlines(floor.walls);
  let wall = 0;
  for (const candidate of floor.walls) {
    const sides = wallSideRooms(candidate, floor.rooms);
    if (sides.left !== null && sides.right !== null) continue;
    const box = boundsOf((outlines.get(candidate.id) ?? []).map(toFrame));
    if (box && overlaps(box, rooms, 2)) wall = Math.max(wall, candidate.thickness);
  }
  if (wall === 0) wall = FALLBACK_WALL;
  const extent = (side: RoofSide): { reach: number; attached: boolean } => {
    const vertical = side === 'minX' || side === 'maxX';
    const sign = side === 'minX' || side === 'minY' ? -1 : 1;
    const edge = rooms[side];
    let hit = Infinity;
    for (const fraction of [0.2, 0.5, 0.8]) {
      const along = vertical ? rooms.minY + (rooms.maxY - rooms.minY) * fraction : rooms.minX + (rooms.maxX - rooms.minX) * fraction;
      for (let d = PROBE_STEP; d <= wall + 10 && d < hit; d += PROBE_STEP) {
        const at = edge + sign * d;
        if (isCovered(vertical ? { x: at, y: along } : { x: along, y: at })) hit = d;
      }
    }
    return hit === Infinity ? { reach: wall, attached: false } : { reach: Math.max(0, Math.min(hit - PROBE_STEP / 2, wall)), attached: true };
  };
  const reach = Object.fromEntries(ROOF_SIDES.map((side) => [side, extent(side)])) as Record<RoofSide, { reach: number; attached: boolean }>;
  return {
    bounds: {
      minX: rooms.minX - reach.minX.reach,
      maxX: rooms.maxX + reach.maxX.reach,
      minY: rooms.minY - reach.minY.reach,
      maxY: rooms.maxY + reach.maxY.reach,
    },
    base: Math.max(floor.height, roofBase(floor)),
    outlines: [],
    attached: ROOF_SIDES.filter((side) => reach[side].attached),
  };
}

/** The four corners of a site's rectangle in the plan (plan cm). */
export function siteCorners(site: RoofSite, roof: Roof): Vec2[] {
  const { minX, minY, maxX, maxY } = site.bounds;
  const turn = roofTurn(roof);
  const corners = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
  return turn === 0 ? corners : corners.map((p) => rotate(p, turn));
}

/** Overhang of a roof on each side of its site: none where the part leans against the house. */
export function sideOverhangs(roof: Roof, site: RoofSite): Record<RoofSide, number> {
  const o = Math.max(roof.overhang, 0);
  return {
    minX: site.attached.includes('minX') ? 0 : o,
    maxX: site.attached.includes('maxX') ? 0 : o,
    minY: site.attached.includes('minY') ? 0 : o,
    maxY: site.attached.includes('maxY') ? 0 : o,
  };
}

/**
 * Good defaults for a new roof on a part: a shed roof leans against the house with its high side, a gable
 * roof runs its ridge away from the house, so it meets the wall with a gable.
 */
export function annexRoofDefaults(site: RoofSite | null, kind: Roof['kind']): Pick<Roof, 'ridge' | 'flipped'> {
  const side = site?.attached[0];
  if (!side) return { ridge: 'x' };
  const xSide = side === 'minX' || side === 'maxX';
  if (kind === 'gable') return { ridge: xSide ? 'x' : 'y' };
  // Shed roofs rise across the ridge; the high side is at the smaller coordinate unless flipped
  const ridge = xSide ? 'y' : 'x';
  return side === 'maxX' || side === 'maxY' ? { ridge, flipped: true } : { ridge };
}

/** Size of a part (m), e.g. "4,2 × 3,1 m", from the rectangle around its rooms. */
export function partSize(part: BuildingPart): string {
  const box = boundsOf(part.pieces.flat());
  if (!box) return '';
  const m = (cm: number) => (Math.round(cm / 10) / 10).toLocaleString('de-DE');
  return `${m(box.maxX - box.minX)} × ${m(box.maxY - box.minY)} m`;
}
