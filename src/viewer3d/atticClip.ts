import type { Attic, SlopeCell } from '../model/attic';
import { wallSideRooms } from '../model/surfaces';
import { roofWall, type Plane } from '../model/roofWall';
import type { Floor, Room, Wall } from '../model/types';
import type { Vec2 } from '../utils/vec2';
import type { WallCorner, WallPiece } from './wallPieces';

/** Cuts walls along the sloped roof over them (attic floors, see model/attic.ts). Heights in cm above the floor. */

/** A linear function over space; the part where it is positive is kept. */
interface HalfSpace {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly d: number;
}

const valueAt = (half: HalfSpace, p: WallCorner): number => half.x * p.x + half.y * p.y + half.z * p.z + half.d;

/** The part of a flat convex polygon in space on the positive side of a plane (Sutherland–Hodgman). */
function cut(polygon: readonly WallCorner[], half: HalfSpace): WallCorner[] {
  const result: WallCorner[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i]!;
    const q = polygon[(i + 1) % polygon.length]!;
    const vp = valueAt(half, p);
    const vq = valueAt(half, q);
    if (vp >= -1e-6) result.push(p);
    if ((vp > 1e-6 && vq < -1e-6) || (vp < -1e-6 && vq > 1e-6)) {
      const t = vp / (vp - vq);
      result.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t });
    }
  }
  return result;
}

const below = (plane: Plane): HalfSpace => ({ x: plane.a, y: plane.b, z: -1, d: plane.c });
const above = (plane: Plane): HalfSpace => ({ x: -plane.a, y: -plane.b, z: 1, d: -plane.c });

/** The sides of a convex plan polygon as half spaces (inside is positive, distances in cm). */
function sidesOf(polygon: readonly Vec2[]): HalfSpace[] {
  const middle = polygon.reduce((sum, p) => ({ x: sum.x + p.x / polygon.length, y: sum.y + p.y / polygon.length }), { x: 0, y: 0 });
  return polygon.flatMap((a, i) => {
    const b = polygon[(i + 1) % polygon.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-6) return [];
    const half = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length, z: 0, d: 0 };
    const d = -(half.x * a.x + half.y * a.y);
    const sign = half.x * middle.x + half.y * middle.y + d >= 0 ? 1 : -1;
    return [{ x: half.x * sign, y: half.y * sign, z: 0, d: d * sign }];
  });
}

const cellSides = new WeakMap<SlopeCell, readonly HalfSpace[]>();
function insideCell(polygon: readonly WallCorner[], cell: SlopeCell): readonly WallCorner[] {
  let sides = cellSides.get(cell);
  if (!sides) {
    sides = sidesOf(cell.polygon);
    cellSides.set(cell, sides);
  }
  let result = polygon;
  for (const side of sides) {
    result = cut(result, side);
    if (result.length < 3) return [];
  }
  return result;
}

/** A face that is not a sliver. */
function isFace(polygon: readonly WallCorner[]): boolean {
  if (polygon.length < 3) return false;
  let x = 0, y = 0, z = 0;
  const o = polygon[0]!;
  for (let i = 1; i + 1 < polygon.length; i++) {
    const a = polygon[i]!, b = polygon[i + 1]!;
    const ax = a.x - o.x, ay = a.y - o.y, az = a.z - o.z;
    const bx = b.x - o.x, by = b.y - o.y, bz = b.z - o.z;
    x += ay * bz - az * by;
    y += az * bx - ax * bz;
    z += ax * by - ay * bx;
  }
  return Math.hypot(x, y, z) > 0.02;
}

/** The parts of a flat face that lie under the roof (and above `from`, for the walls of dormers). */
export function clipFace(face: readonly WallCorner[], cells: readonly SlopeCell[], from?: Plane): WallCorner[][] {
  const start = from ? cut(face, above(from)) : face;
  if (start.length < 3) return [];
  const result: WallCorner[][] = [];
  for (const cell of cells) {
    const part = cut(insideCell(start, cell), below(cell.plane));
    if (isFace(part)) result.push(part);
  }
  return result;
}

/** The sloped tops where the roof cuts a solid block of a wall off. */
export function slopedTops(piece: Pick<WallPiece, 'footprint' | 'bottom' | 'top'>, cells: readonly SlopeCell[], from?: Plane): WallCorner[][] {
  const result: WallCorner[][] = [];
  for (const cell of cells) {
    let part: readonly WallCorner[] = insideCell(piece.footprint.map((p) => ({ ...p, z: 0 })), cell);
    if (part.length < 3) continue;
    part = part.map((p) => ({ x: p.x, y: p.y, z: cell.plane.a * p.x + cell.plane.b * p.y + cell.plane.c }));
    part = cut(cut(part, { x: 0, y: 0, z: 1, d: -piece.bottom }), { x: 0, y: 0, z: -1, d: piece.top });
    if (from) part = cut(part, above(from));
    if (isFace(part)) result.push([...part]);
  }
  return result;
}

/** The undersides of the walls of a dormer, along the slope they stand on. */
export function slopedBottoms(piece: Pick<WallPiece, 'footprint'>, cells: readonly SlopeCell[], from: Plane): WallCorner[][] {
  return clipFace(piece.footprint.map((p) => ({ x: p.x, y: p.y, z: from.a * p.x + from.b * p.y + from.c })), cells);
}

/** A solid block cut off by the roof: its faces, each with a point inside the block next to it. */
export function clippedPrism(footprint: readonly Vec2[], bottom: number, top: number, cells: readonly SlopeCell[], from?: Plane): { readonly points: WallCorner[]; readonly inside: WallCorner }[] {
  const middle = footprint.reduce((sum, p) => ({ x: sum.x + p.x / footprint.length, y: sum.y + p.y / footprint.length }), { x: 0, y: 0 });
  const at = (p: Vec2, z: number): WallCorner => ({ x: p.x, y: p.y, z });
  const inside = at(middle, bottom + 0.01);
  const faces = footprint.map((p, i) => {
    const q = footprint[(i + 1) % footprint.length]!;
    return [at(p, bottom), at(q, bottom), at(q, top), at(p, top)];
  });
  faces.push(footprint.map((p) => at(p, top)), footprint.map((p) => at(p, bottom)));
  const result = faces.flatMap((face, i) => clipFace(face, cells, from).map((points) => ({ points, inside: i === faces.length - 1 ? at(middle, bottom + 1) : inside })));
  const block = { footprint: footprint as WallPiece['footprint'], bottom, top };
  return [...result, ...slopedTops(block, cells, from).map((points) => ({ points, inside }))];
}

/**
 * The slopes a wall reaches up to: outer walls stay below the main roof (a dormer has a front wall of its own
 * above them), walls inside the house and the walls of dormers reach up into the dormers.
 */
export function cellsForWall(attic: Attic, wall: Wall, rooms: readonly Room[]): readonly SlopeCell[] {
  if (roofWall(wall)) return attic.cells;
  const sides = wallSideRooms(wall, rooms);
  return sides.left && sides.right ? attic.cells : attic.slopes;
}

/** Whether a wall has the outside of the house on one side. */
export function isOuterWall(wall: Wall, rooms: readonly Room[]): boolean {
  const sides = wallSideRooms(wall, rooms);
  return !sides.left || !sides.right;
}

/**
 * How high the walls of an attic floor are built before the slopes cut them: as in the plan while the house is cut
 * open above the floor; with the roof on, outer walls go on up to it, and inner walls too where the rooms are open.
 */
export function atticWalls(floor: Floor, attic: Attic, roofShown: boolean): Floor['walls'] {
  if (!roofShown) return floor.walls;
  return floor.walls.map((wall) =>
    !roofWall(wall) && wall.height >= attic.ceiling - 0.5 && wall.height < attic.ridge && (attic.open || isOuterWall(wall, floor.rooms))
      ? { ...wall, height: attic.ridge + 1 }
      : wall);
}
