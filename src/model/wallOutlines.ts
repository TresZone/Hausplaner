import type { Wall } from './types';
import { samePoint } from './queries';
import { lineIntersection } from '../utils/geometry';
import { type Vec2, add, angleOf, distance, normalize, perp, scale, sub } from '../utils/vec2';

/** Corner points of a wall outline in order: start-left, end-left, end-right, start-right. */
export type WallOutline = readonly [Vec2, Vec2, Vec2, Vec2];

/** Miter corners further away than this multiple of the wall thickness are cut off (very sharp angles). */
const MITER_LIMIT = 4;

/** Triangle that fills the center of a joint where three or more walls meet. */
export type JointCap = readonly [Vec2, Vec2, Vec2];

interface OutlineData {
  readonly outlines: Map<string, WallOutline>;
  readonly caps: Map<string, JointCap[]>;
}

const cache = new WeakMap<readonly Wall[], OutlineData>();

/**
 * Computes the outline of every wall. Where walls meet at a shared end point the corners are mitered,
 * so connected walls form clean corners instead of overlapping rectangles. Results are cached per
 * walls array (the model is immutable, so a new array means something changed).
 */
export function computeWallOutlines(walls: readonly Wall[]): Map<string, WallOutline> {
  return outlineData(walls).outlines;
}

/**
 * Joint caps per wall. Where three or more walls share an end point, the mitered outlines leave a small
 * polygon at the center of the joint uncovered. Each wall contributes the triangle between its two end
 * corners and the joint point; together these triangles close the gap. Two-wall corners need no cap.
 */
export function computeJointCaps(walls: readonly Wall[]): Map<string, JointCap[]> {
  return outlineData(walls).caps;
}

function outlineData(walls: readonly Wall[]): OutlineData {
  const cached = cache.get(walls);
  if (cached) return cached;

  const outlines = new Map<string, WallOutline>();
  const caps = new Map<string, JointCap[]>();
  for (const wall of walls) {
    if (distance(wall.start, wall.end) < 1e-6) continue;
    const direction = normalize(sub(wall.end, wall.start));
    const atStart = endCorners(wall, wall.start, direction, walls);
    const atEnd = endCorners(wall, wall.end, scale(direction, -1), walls);
    // At the end the "away" direction is reversed, so its +side is the wall's right side.
    outlines.set(wall.id, [atStart.plus, atEnd.minus, atEnd.plus, atStart.minus]);
    const wallCaps: JointCap[] = [];
    if (atStart.neighborCount >= 2) wallCaps.push([atStart.plus, atStart.minus, wall.start]);
    if (atEnd.neighborCount >= 2) wallCaps.push([atEnd.plus, atEnd.minus, wall.end]);
    if (wallCaps.length > 0) caps.set(wall.id, wallCaps);
  }
  const data = { outlines, caps };
  cache.set(walls, data);
  return data;
}

interface EndCorners {
  /** Corner on the +normal side (normal = away-direction rotated by +90°). */
  readonly plus: Vec2;
  readonly minus: Vec2;
  /** Number of other walls ending at the same point. */
  readonly neighborCount: number;
}

interface Neighbor {
  readonly away: Vec2;
  readonly half: number;
  /** Angle from our away-direction to the neighbor's, in (0, 2π). */
  readonly angle: number;
}

/**
 * Corners of one wall end. `away` points from the end point into the wall.
 * The +side corner is shared with the next neighbor rotating in + direction,
 * the −side corner with the next neighbor rotating in − direction.
 */
function endCorners(wall: Wall, point: Vec2, away: Vec2, walls: readonly Wall[]): EndCorners {
  const half = wall.thickness / 2;
  const normal = perp(away);
  const plusLine = add(point, scale(normal, half));
  const minusLine = add(point, scale(normal, -half));

  const baseAngle = angleOf(away);
  const neighbors: Neighbor[] = [];
  for (const other of walls) {
    if (other.id === wall.id) continue;
    let otherAway: Vec2 | null = null;
    if (samePoint(other.start, point)) otherAway = normalize(sub(other.end, other.start));
    else if (samePoint(other.end, point)) otherAway = normalize(sub(other.start, other.end));
    if (!otherAway) continue;
    let angle = angleOf(otherAway) - baseAngle;
    while (angle <= 0) angle += 2 * Math.PI;
    while (angle > 2 * Math.PI) angle -= 2 * Math.PI;
    if (angle < 1e-3 || angle > 2 * Math.PI - 1e-3) continue; // overlapping walls
    neighbors.push({ away: otherAway, half: other.thickness / 2, angle });
  }
  if (neighbors.length === 0) return { plus: plusLine, minus: minusLine, neighborCount: 0 };

  const nextPlus = neighbors.reduce((a, b) => (b.angle < a.angle ? b : a));
  const nextMinus = neighbors.reduce((a, b) => (b.angle > a.angle ? b : a));

  const miter = (ownLine: Vec2, neighbor: Neighbor, neighborSide: 1 | -1, fallback: Vec2): Vec2 => {
    const neighborLine = add(point, scale(perp(neighbor.away), neighbor.half * neighborSide));
    const corner = lineIntersection(ownLine, away, neighborLine, neighbor.away);
    if (!corner) return fallback; // collinear continuation
    const limit = MITER_LIMIT * Math.max(half, neighbor.half);
    return distance(corner, point) > limit ? fallback : corner;
  };

  return {
    plus: miter(plusLine, nextPlus, -1, plusLine),
    minus: miter(minusLine, nextMinus, 1, minusLine),
    neighborCount: neighbors.length,
  };
}
