import { projectOnSegment, segmentIntersection } from '../utils/geometry';
import { JOINT_TOLERANCE, wallLength } from './queries';
import type { Opening, Wall } from './types';

export interface OpeningPlacement {
  readonly wallId: string;
  readonly offset: number;
}

/** Start and end of an opening measured along its wall from the wall's start point (cm). */
export const openingInterval = (opening: Pick<Opening, 'offset' | 'width'>): [number, number] => [
  opening.offset - opening.width / 2,
  opening.offset + opening.width / 2,
];

/** Keeps the opening inside the wall. Returns null if the wall is too short for it. */
export function clampOffset(wall: Wall, width: number, offset: number): number | null {
  const length = wallLength(wall);
  if (length < width) return null;
  return Math.min(length - width / 2, Math.max(width / 2, offset));
}

/**
 * Parts of a wall (measured from its start) where other walls are attached or cross it.
 * Doors and windows must not be placed there, otherwise they would cut into the other wall.
 */
export function blockedIntervals(wall: Wall, walls: readonly Wall[]): Array<[number, number]> {
  const length = wallLength(wall);
  const blocked: Array<[number, number]> = [];
  for (const other of walls) {
    if (other.id === wall.id) continue;
    const half = other.thickness / 2;
    const positions: number[] = [];
    for (const p of [other.start, other.end]) {
      const projection = projectOnSegment(p, wall.start, wall.end);
      if (projection.distance <= JOINT_TOLERANCE) positions.push(projection.t * length);
    }
    const crossing = segmentIntersection(wall.start, wall.end, other.start, other.end);
    if (crossing) positions.push(crossing.t * length);
    for (const position of positions) blocked.push([position - half, position + half]);
  }
  return blocked;
}

/**
 * True if the opening fits into the wall without overlapping other openings of the same wall
 * or walls attached to it (pass `walls` to check those).
 */
export function canPlaceOpening(
  wall: Wall,
  openings: readonly Opening[],
  candidate: Pick<Opening, 'offset' | 'width' | 'corner'>,
  ignoreId?: string,
  walls: readonly Wall[] = [],
): boolean {
  const [from, to] = openingInterval(candidate);
  if (from < -0.01 || to > wallLength(wall) + 0.01) return false;
  const overlaps = ([a, b]: [number, number]) => to > a + 0.01 && from < b - 0.01;
  // A corner window goes round the wall at its end
  const { corner } = candidate;
  const passes = ([a, b]: [number, number]) => (corner === 'start' ? a < 0.5 : corner === 'end' && b > wallLength(wall) - 0.5);
  if (blockedIntervals(wall, walls).some((interval) => overlaps(interval) && !passes(interval))) return false;
  return openings.every((other) => {
    if (other.wallId !== wall.id || other.id === ignoreId) return true;
    const [otherFrom, otherTo] = openingInterval(other);
    return to <= otherFrom + 0.01 || from >= otherTo - 0.01;
  });
}

/**
 * Called after walls changed: removes openings whose wall is gone or became too short
 * and moves openings back inside a shortened wall. Returns the same array if nothing changed.
 */
export function fitOpenings(walls: readonly Wall[], openings: readonly Opening[]): readonly Opening[] {
  const byId = new Map(walls.map((wall) => [wall.id, wall]));
  let changed = false;
  const result: Opening[] = [];
  for (const opening of openings) {
    const wall = byId.get(opening.wallId);
    const offset = wall ? clampOffset(wall, opening.width, opening.offset) : null;
    if (offset === null) {
      changed = true;
      continue;
    }
    if (Math.abs(offset - opening.offset) > 1e-6) {
      changed = true;
      result.push({ ...opening, offset });
    } else result.push(opening);
  }
  return changed ? result : openings;
}
