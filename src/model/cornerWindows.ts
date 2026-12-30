import { cross, normalize, sub } from '../utils/vec2';
import { createId } from './ids';
import { blockedIntervals, openingInterval } from './openings';
import { samePoint, wallLength } from './queries';
import type { Id, Opening, Vec2, Wall } from './types';

/**
 * Corner windows (Opening.corner, format 23): two windows of the same height in two walls that meet at a corner of
 * the house. Each knows at which end of its wall it goes round the corner; its place follows from that, so the
 * pair stays at the corner however the walls are moved.
 */

export type WallEnd = 'start' | 'end';
export interface Corner {
  readonly end: WallEnd;
  readonly point: Vec2;
  /** The other wall of the corner, and which of its ends lies there. */
  readonly wall: Wall;
  readonly otherEnd: WallEnd;
}

/** Narrowest part of a corner window, measured from the wall axis (cm). */
const MIN_PART = 60;
/** A window set free again keeps this distance from the other wall (cm). */
const BESIDE = 20;

/** The other wall at one end of a wall, when exactly two walls meet there at roughly a right angle. */
export function cornerAt(wall: Wall, end: WallEnd, walls: readonly Wall[]): Corner | null {
  const point = wall[end];
  const others = walls.filter((other) => other.id !== wall.id && (samePoint(other.start, point) || samePoint(other.end, point)));
  const other = others[0];
  if (!other || others.length !== 1) return null;
  const turn = Math.abs(cross(normalize(sub(wall.end, wall.start)), normalize(sub(other.end, other.start))));
  if (turn < 0.7) return null;
  return { end, point, wall: other, otherEnd: samePoint(other.start, point) ? 'start' : 'end' };
}

export const cornerOffset = (wall: Wall, width: number, end: WallEnd): number => (end === 'start' ? width / 2 : wallLength(wall) - width / 2);

/** The other half of a corner window. */
export function cornerPartner(opening: Opening, walls: readonly Wall[], openings: readonly Opening[]): Opening | undefined {
  const wall = opening.corner && walls.find((candidate) => candidate.id === opening.wallId);
  const corner = wall && opening.corner ? cornerAt(wall, opening.corner, walls) : null;
  return corner ? openings.find((other) => other.kind === 'window' && other.wallId === corner.wall.id && other.corner === corner.otherEnd) : undefined;
}

/** What both halves always share. */
const shared = ({ height, sillHeight }: Opening) => ({ height, sillHeight });

/**
 * Puts corner windows back at their corner and gives both halves the same height. A half that lost its partner or
 * its corner becomes an ordinary window beside it. Returns the same array if nothing changed.
 */
export function fitCornerWindows(walls: readonly Wall[], openings: readonly Opening[]): readonly Opening[] {
  if (!openings.some((opening) => opening.corner)) return openings;
  const done = new Set<Id>();
  let result = openings;
  const change = (id: Id, values: Partial<Opening>) => {
    const opening = result.find((candidate) => candidate.id === id)!;
    if (Object.entries(values).every(([key, value]) => opening[key as keyof Opening] === value)) return;
    result = result.map((candidate) => (candidate.id === id ? { ...candidate, ...values } : candidate));
  };
  for (const opening of openings) {
    if (!opening.corner || done.has(opening.id)) continue;
    const wall = walls.find((candidate) => candidate.id === opening.wallId);
    if (!wall) continue;
    const partner = cornerPartner(opening, walls, openings);
    if (!partner) {
      const { corner: end, ...single } = opening;
      const length = wallLength(wall);
      const gap = blockedIntervals(wall, walls).reduce((most, [from, to]) => (end === 'start' ? (from <= 0.5 ? Math.max(most, to) : most) : (to >= length - 0.5 ? Math.max(most, length - from) : most)), 0) + BESIDE;
      const offset = end === 'start' ? Math.max(opening.offset, gap + opening.width / 2) : Math.min(opening.offset, length - gap - opening.width / 2);
      const next = offset - opening.width / 2 >= -0.01 && offset + opening.width / 2 <= length + 0.01 ? { ...single, offset } : null;
      result = result.flatMap((candidate) => (candidate.id !== opening.id ? [candidate] : next ? [next] : []));
      continue;
    }
    const other = walls.find((candidate) => candidate.id === partner.wallId)!;
    done.add(opening.id).add(partner.id);
    change(opening.id, { offset: cornerOffset(wall, opening.width, opening.corner) });
    change(partner.id, { ...shared(opening), offset: cornerOffset(other, partner.width, partner.corner!) });
  }
  return result;
}

/** Corners a window can go round, the nearer one first. */
export function cornersFor(opening: Opening, walls: readonly Wall[], openings: readonly Opening[]): Corner[] {
  const wall = walls.find((candidate) => candidate.id === opening.wallId);
  if (!wall || opening.kind !== 'window' || opening.corner) return [];
  const [from, to] = openingInterval(opening);
  const near: { corner: Corner; distance: number }[] = [];
  for (const end of ['start', 'end'] as const) {
    const corner = cornerAt(wall, end, walls);
    if (!corner) continue;
    const between = openings.some((other) => other.id !== opening.id && other.wallId === wall.id && (end === 'start' ? other.offset < opening.offset : other.offset > opening.offset));
    if (between || freeAt(corner, openings, walls) < MIN_PART) continue;
    near.push({ corner, distance: end === 'start' ? from : wallLength(wall) - to });
  }
  return near.sort((a, b) => a.distance - b.distance).map((entry) => entry.corner);
}

/** Free length of the other wall next to the corner. */
function freeAt(corner: Corner, openings: readonly Opening[], walls: readonly Wall[]): number {
  const length = wallLength(corner.wall);
  /** Distance of the nearer edge of a stretch from the corner. */
  const distance = ([a, b]: readonly [number, number]) => (corner.otherEnd === 'start' ? a : length - b);
  const stops = [
    ...openings.filter((other) => other.wallId === corner.wall.id).map((other) => distance(openingInterval(other))),
    // Walls further along, not the one of the corner itself
    ...blockedIntervals(corner.wall, walls).map(distance).filter((u) => u > 0.5),
  ];
  return Math.min(length, ...stops) - 10;
}

/** The window lengthened to the corner, and its new other half in the next wall. */
export function aroundCorner(opening: Opening, corner: Corner, walls: readonly Wall[], openings: readonly Opening[]): readonly [Opening, Opening] {
  const wall = walls.find((candidate) => candidate.id === opening.wallId)!;
  const [from, to] = openingInterval(opening);
  const width = Math.round(corner.end === 'start' ? to : wallLength(wall) - from);
  const first: Opening = { ...opening, width, offset: cornerOffset(wall, width, corner.end), corner: corner.end };
  const second = Math.round(Math.min(width, freeAt(corner, openings, walls)));
  const other: Opening = {
    ...first,
    id: createId('window'),
    wallId: corner.wall.id,
    width: second,
    offset: cornerOffset(corner.wall, second, corner.otherEnd),
    corner: corner.otherEnd,
  };
  return [first, other];
}
