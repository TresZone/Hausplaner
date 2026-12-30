import { openingInterval } from '../model/openings';
import { wallLength } from '../model/queries';
import { roofWall } from '../model/roofWall';
import { panelAt, panelRange } from '../model/wallPanels';
import type { Opening, Wall, WallPanel } from '../model/types';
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
  // The walls of dormers stand on the slope of the roof
  const base = roofWall(wall)?.bottom ?? 0;

  /** Left and right footprint corners at position u along the wall. */
  const cut = (u: number): [Vec2, Vec2] => {
    if (u <= 1e-6) return [outline[0], outline[3]];
    if (u >= length - 1e-6) return [outline[1], outline[2]];
    const center = add(wall.start, scale(direction, u));
    return [add(center, scale(normal, half)), add(center, scale(normal, -half))];
  };
  const piece = (u0: number, u1: number, bottom: number, top: number): WallPiece | null => {
    bottom = Math.max(bottom, base);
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

/** Which surface of the wall a face belongs to (decides its material). */
export type WallFaceKind = 'left' | 'right' | 'reveal' | 'top' | 'sill' | 'bottom';

/** One rectangular face of a wall: four corners in plan cm with a height each, plus a point inside the solid. */
export interface WallFace {
  readonly kind: WallFaceKind;
  readonly corners: readonly [WallCorner, WallCorner, WallCorner, WallCorner];
  /** A point inside the wall next to the face; the face points away from it. */
  readonly inside: WallCorner;
  /** Panel with a surface of its own that covers this part of the wall side. */
  readonly panel?: WallPanel;
}

export interface WallCorner {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * The visible faces of a wall with its door and window holes.
 *
 * The wall is divided into a grid: one column boundary at every opening edge, one row boundary at every
 * sill and head height. Every face is made of whole grid cells, so neighboring faces always share their
 * corners. (Blocks of different heights side by side would leave "T-junctions" where the graphics card
 * can show hairline cracks.) Faces inside the solid wall – where two cells touch – are left out.
 */
export function wallFaces(wall: Wall, outline: WallOutline, openings: readonly Opening[]): WallFace[] {
  const length = wallLength(wall);
  if (length < 1e-6 || wall.height < 1e-6) return [];
  const direction = normalize(sub(wall.end, wall.start));
  const normal = perp(direction);
  const half = wall.thickness / 2;
  const holes = openings
    .filter((opening) => opening.wallId === wall.id)
    .map((opening) => {
      const [from, to] = openingInterval(opening);
      const bottom = Math.min(Math.max(opening.sillHeight, 0), wall.height);
      return {
        from: Math.max(0, from),
        to: Math.min(length, to),
        bottom,
        top: Math.min(opening.sillHeight + opening.height, wall.height),
      };
    })
    .filter((hole) => hole.to - hole.from > 1e-6 && hole.top - hole.bottom > 1e-6);

  const panels = wall.panels ?? [];
  const height = (h: number) => Math.min(Math.max(h, 0), wall.height);
  const columns = uniqueSorted([0, length, ...holes.flatMap((hole) => [hole.from, hole.to]), ...panels.flatMap((panel) => panelRange(wall, panel))]);
  const rows = uniqueSorted([0, wall.height, ...holes.flatMap((hole) => [hole.bottom, hole.top]), ...panels.flatMap((panel) => [height(panel.bottom), height(panel.top)])]);
  const solid = (column: number, row: number): boolean => {
    if (column < 0 || column >= columns.length - 1 || row < 0 || row >= rows.length - 1) return false;
    const u = (columns[column]! + columns[column + 1]!) / 2;
    const h = (rows[row]! + rows[row + 1]!) / 2;
    return !holes.some((hole) => u > hole.from && u < hole.to && h > hole.bottom && h < hole.top);
  };
  /** Left and right corner at a column boundary (the wall ends follow the mitered outline). */
  const edge = (u: number): [Vec2, Vec2] => {
    if (u <= 1e-6) return [outline[0], outline[3]];
    if (u >= length - 1e-6) return [outline[1], outline[2]];
    const center = add(wall.start, scale(direction, u));
    return [add(center, scale(normal, half)), add(center, scale(normal, -half))];
  };
  const at = (p: Vec2, z: number): WallCorner => ({ x: p.x, y: p.y, z });

  const faces: WallFace[] = [];
  for (let column = 0; column < columns.length - 1; column++) {
    const u0 = columns[column]!;
    const u1 = columns[column + 1]!;
    const [l0, r0] = edge(u0);
    const [l1, r1] = edge(u1);
    const middle = add(wall.start, scale(direction, (u0 + u1) / 2));
    for (let row = 0; row < rows.length - 1; row++) {
      if (!solid(column, row)) continue;
      const h0 = rows[row]!;
      const h1 = rows[row + 1]!;
      const inside = at(middle, (h0 + h1) / 2);
      const side = (kind: 'left' | 'right', corners: WallFace['corners']) => {
        const panel = panels.length > 0 ? panelAt(wall, kind, (u0 + u1) / 2, inside.z) : undefined;
        faces.push({ kind, corners, inside, ...(panel ? { panel } : {}) });
      };
      side('left', [at(l0, h0), at(l1, h0), at(l1, h1), at(l0, h1)]);
      side('right', [at(r0, h0), at(r1, h0), at(r1, h1), at(r0, h1)]);
      // Wall ends and the sides of doors and windows
      if (column === 0 || !solid(column - 1, row)) {
        faces.push({ kind: 'reveal', corners: [at(l0, h0), at(r0, h0), at(r0, h1), at(l0, h1)], inside });
      }
      if (column === columns.length - 2 || !solid(column + 1, row)) {
        faces.push({ kind: 'reveal', corners: [at(l1, h0), at(r1, h0), at(r1, h1), at(l1, h1)], inside });
      }
      // Top of the wall (the "cut" seen from above) or a window sill; underside of a lintel
      if (!solid(column, row + 1)) {
        const kind = row === rows.length - 2 ? 'top' : 'sill';
        faces.push({ kind, corners: [at(l0, h1), at(l1, h1), at(r1, h1), at(r0, h1)], inside });
      }
      if (!solid(column, row - 1)) {
        faces.push({ kind: 'bottom', corners: [at(l0, h0), at(l1, h0), at(r1, h0), at(r0, h0)], inside });
      }
    }
  }
  return faces;
}

/** Sorted values without near-duplicates (closer than 1/1000 cm). */
function uniqueSorted(values: readonly number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const result: number[] = [];
  for (const value of sorted) {
    if (result.length === 0 || value - result[result.length - 1]! > 1e-3) result.push(value);
  }
  return result;
}
