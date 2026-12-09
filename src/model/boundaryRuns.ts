import { formatMeters, formatMetersRough } from '../utils/format';
import type { Vec2 } from './types';

/**
 * Sides of a plot boundary for the plan: the land registry stores curves (e.g. at a street corner) as many
 * short straight pieces. For the plan, such pieces are joined into one arc with its length and radius, so
 * a curve gets one dimension instead of a dozen tiny ones; real corners stay single sides.
 */
export interface BoundaryRun {
  readonly kind: 'side' | 'arc';
  /** Index of the first corner; the run goes along `count` sides from there (wrapping around). */
  readonly start: number;
  readonly count: number;
  /** Length along the boundary (cm). */
  readonly length: number;
  /** Arcs: radius of the circle that fits the curve (cm). */
  readonly radius?: number;
  /** Corners from start to end of the run (count + 1 points). */
  readonly points: readonly Vec2[];
}

/** Pieces longer than this (cm) are real sides, not parts of a curve. */
export const MAX_ARC_PIECE = 400;
/** Turn (degrees) between two pieces of one curve at most; a sharper bend is a corner. */
const MAX_ARC_TURN = 35;
/** A curve has at least this many pieces and turns at least this much (degrees) in total. */
const MIN_ARC_PIECES = 3;
const MIN_ARC_TOTAL_TURN = 15;
/** Turns below this (degrees) count as straight: they keep a curve going in either direction. */
const STRAIGHT_TURN = 0.5;

/** Splits a closed boundary into single sides and arcs (curves made of short pieces). */
export function boundaryRuns(polygon: readonly Vec2[]): BoundaryRun[] {
  const n = polygon.length;
  if (n < 3) return [];
  const corner = (i: number) => polygon[((i % n) + n) % n]!;
  const pieceLength = (i: number) => Math.hypot(corner(i + 1).x - corner(i).x, corner(i + 1).y - corner(i).y);
  // Turn (degrees, signed) at corner i, between piece i-1 and piece i
  const turn = (i: number) => {
    const a = corner(i - 1);
    const b = corner(i);
    const c = corner(i + 1);
    const angle = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
    return (((angle * 180) / Math.PI + 540) % 360) - 180;
  };
  const short = (i: number) => pieceLength(i) <= MAX_ARC_PIECE;

  // Start at a corner where no curve passes through, so a curve is never split at index 0
  let first = 0;
  for (let i = 0; i < n; i++) {
    if (!short(i) || !short(i - 1) || Math.abs(turn(i)) > MAX_ARC_TURN) {
      first = i;
      break;
    }
  }

  const runs: BoundaryRun[] = [];
  const side = (i: number): BoundaryRun => ({ kind: 'side', start: i % n, count: 1, length: pieceLength(i), points: [corner(i), corner(i + 1)] });
  let i = first;
  while (i < first + n) {
    if (!short(i)) {
      runs.push(side(i));
      i += 1;
      continue;
    }
    // Grow a curve: further short pieces, each with a gentle turn in the same direction
    let end = i + 1;
    let direction = 0;
    let total = 0;
    while (end < first + n && short(end)) {
      const t = turn(end);
      if (Math.abs(t) > MAX_ARC_TURN) break;
      if (Math.abs(t) >= STRAIGHT_TURN) {
        if (direction !== 0 && Math.sign(t) !== direction) break;
        direction = Math.sign(t);
      }
      total += t;
      end += 1;
    }
    const count = end - i;
    if (count >= MIN_ARC_PIECES && Math.abs(total) >= MIN_ARC_TOTAL_TURN) {
      let length = 0;
      const points: Vec2[] = [corner(i)];
      for (let k = i; k < end; k++) {
        length += pieceLength(k);
        points.push(corner(k + 1));
      }
      // The pieces between the curve's ends turn by `total`; the whole curve turns by about one piece more
      const radians = (Math.abs(total) * Math.PI) / 180;
      const radius = (length * (count - 1)) / count / radians;
      runs.push({ kind: 'arc', start: i % n, count, length, radius, points });
      i = end;
    } else {
      runs.push(side(i));
      i += 1;
    }
  }
  return runs;
}

/** "Bogen 6,12 m · r 4,3 m": length along a curved side and the radius of the curve. */
export function arcLabel(run: Pick<BoundaryRun, 'length' | 'radius'>): string {
  const radius = run.radius !== undefined && Number.isFinite(run.radius) ? ` · r ${formatMetersRough(run.radius)}` : '';
  return `Bogen ${formatMeters(run.length)}${radius}`;
}
