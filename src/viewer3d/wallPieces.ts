import { openingInterval } from '../model/openings';
import { wallLength } from '../model/queries';
import type { Opening, Wall } from '../model/types';
import type { WallOutline } from '../model/wallOutlines';
import { type Vec2, add, normalize, perp, scale, sub } from '../utils/vec2';

/**
 * A solid block of a wall: a quadrilateral footprint in the plan, extruded from `bottom` to `top` (cm).
 * Footprint order: left-start, left-end, right-end, right-start.
 */
export interface WallPiece {
  readonly footprint: readonly [Vec2, Vec2, Vec2, Vec2];
  readonly bottom: number;
  readonly top: number;
  /** True for the full-height parts, whose top face is the visible "cut" of the wall. */
  readonly reachesTop: boolean;
  /** Start and end of the block along the wall (cm from the wall's start point). */
  readonly from: number;
  readonly to: number;
}

/**
 * Splits a wall into solid blocks so that doors and windows become real holes:
 * full-height blocks between openings, plus a block below (sill) and above (lintel) each opening.
 * The wall ends use the mitered outline so corners close cleanly.
 */
export function wallPieces(wall: Wall, outline: WallOutline, openings: readonly Opening[]): WallPiece[] {
  const length = wallLength(wall);
  if (length < 1e-6) return [];
  const direction = normalize(sub(wall.end, wall.start));
  const normal = perp(direction);
  const half = wall.thickness / 2;

  /** Left and right footprint corners at position u along the wall. */
  const cut = (u: number): [Vec2, Vec2] => {
    if (u <= 1e-6) return [outline[0], outline[3]];
    if (u >= length - 1e-6) return [outline[1], outline[2]];
    const center = add(wall.start, scale(direction, u));
    return [add(center, scale(normal, half)), add(center, scale(normal, -half))];
  };
  const piece = (u0: number, u1: number, bottom: number, top: number): WallPiece | null => {
    if (u1 - u0 < 1e-6 || top - bottom < 1e-6) return null;
    const [l0, r0] = cut(u0);
    const [l1, r1] = cut(u1);
    return { footprint: [l0, l1, r1, r0], bottom, top, reachesTop: top >= wall.height - 1e-6, from: u0, to: u1 };
  };

  const own = openings
    .filter((opening) => opening.wallId === wall.id)
    .map((opening) => {
      const [from, to] = openingInterval(opening);
      return { from: Math.max(0, from), to: Math.min(length, to), opening };
    })
    .sort((a, b) => a.from - b.from);

  const pieces: Array<WallPiece | null> = [];
  let cursor = 0;
  for (const { from, to, opening } of own) {
    pieces.push(piece(cursor, from, 0, wall.height));
    const sill = Math.min(opening.sillHeight, wall.height);
    const head = Math.min(opening.sillHeight + opening.height, wall.height);
    pieces.push(piece(from, to, 0, sill));
    pieces.push(piece(from, to, head, wall.height));
    cursor = Math.max(cursor, to);
  }
  pieces.push(piece(cursor, length, 0, wall.height));
  return pieces.filter((p): p is WallPiece => p !== null);
}
