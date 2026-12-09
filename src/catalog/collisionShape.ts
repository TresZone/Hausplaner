import type { CatalogItem, Part } from './types';

/** Rectangle in the item's own axes (cm), centered at (x, y). */
export interface FootprintRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly d: number;
}

/** Parts lower than this (cm) never block walking (rugs, the base plate of a shower). */
const LOW_PART = 15;
/** Below this share of the bounding rectangle the item counts as not rectangular (e.g. an L-shaped sofa). */
const RECTANGULAR_SHARE = 0.75;
/** Size of one cell when the footprint is sampled (cm); at most MAX_CELLS cells per side. */
const CELL = 8;
const MAX_CELLS = 64;

const cache = new WeakMap<CatalogItem, readonly FootprintRect[] | null>();

/**
 * Walking collision of an item without its own collision rule: most furniture is a box, but L-shaped items
 * (corner sofa, corner bath, corner desk …) would block the free corner as well. For those, the footprint of
 * the parts is sampled on a grid and returned as a few rectangles in the item's axes.
 * Returns null when the plain bounding rectangle fits well enough.
 */
export function solidFootprint(item: CatalogItem): readonly FootprintRect[] | null {
  if (cache.has(item)) return cache.get(item)!;
  const result = computeSolidFootprint(item);
  cache.set(item, result);
  return result;
}

function computeSolidFootprint(item: CatalogItem): readonly FootprintRect[] | null {
  const { width, depth } = item;
  const blocking = item.parts.filter((part) => part.z + part.h >= LOW_PART && !part.passable);
  if (blocking.length === 0 || width <= 0 || depth <= 0) return null;
  const columns = Math.min(MAX_CELLS, Math.max(4, Math.ceil(width / CELL)));
  const rows = Math.min(MAX_CELLS, Math.max(4, Math.ceil(depth / CELL)));
  const cellW = width / columns;
  const cellD = depth / rows;
  const filled: boolean[][] = [];
  let count = 0;
  for (let row = 0; row < rows; row += 1) {
    const line: boolean[] = [];
    const y = -depth / 2 + (row + 0.5) * cellD;
    for (let column = 0; column < columns; column += 1) {
      const x = -width / 2 + (column + 0.5) * cellW;
      const inside = blocking.some((part) => partCovers(part, x, y));
      if (inside) count += 1;
      line.push(inside);
    }
    filled.push(line);
  }
  // Nothing sampled (very thin parts) or nearly the whole box: the bounding rectangle is good enough
  if (count === 0 || count / (rows * columns) >= RECTANGULAR_SHARE) return null;

  // Runs of filled cells per row, merged with identical runs in the rows below
  interface Run {
    start: number;
    end: number; // exclusive
    firstRow: number;
    lastRow: number;
  }
  const open: Run[] = [];
  const done: Run[] = [];
  for (let row = 0; row < rows; row += 1) {
    const runs: Array<[number, number]> = [];
    let column = 0;
    while (column < columns) {
      if (!filled[row]![column]) {
        column += 1;
        continue;
      }
      const start = column;
      while (column < columns && filled[row]![column]) column += 1;
      runs.push([start, column]);
    }
    const next: Run[] = [];
    for (const [start, end] of runs) {
      const index = open.findIndex((run) => run.start === start && run.end === end && run.lastRow === row - 1);
      if (index >= 0) {
        const run = open.splice(index, 1)[0]!;
        run.lastRow = row;
        next.push(run);
      } else {
        next.push({ start, end, firstRow: row, lastRow: row });
      }
    }
    done.push(...open);
    open.length = 0;
    open.push(...next);
  }
  done.push(...open);
  return done.map((run) => ({
    x: -width / 2 + ((run.start + run.end) / 2) * cellW,
    y: -depth / 2 + ((run.firstRow + run.lastRow + 1) / 2) * cellD,
    w: (run.end - run.start) * cellW,
    d: (run.lastRow - run.firstRow + 1) * cellD,
  }));
}

/** Whether a point (item axes, cm) lies on the footprint of a part: a rectangle or, for round shapes, an ellipse. */
function partCovers(part: Part, x: number, y: number): boolean {
  const angle = ((part.rotation ?? 0) * Math.PI) / 180;
  const dx = x - part.x;
  const dy = y - part.y;
  // Into the part's own axes (its rotation is clockwise in the plan)
  const lx = dx * Math.cos(angle) + dy * Math.sin(angle);
  const ly = -dx * Math.sin(angle) + dy * Math.cos(angle);
  const hw = part.w / 2;
  const hd = part.d / 2;
  if (part.shape === 'box' || part.shape === 'prism' || part.shape === 'cushion') return Math.abs(lx) <= hw && Math.abs(ly) <= hd;
  if (hw <= 0 || hd <= 0) return false;
  return (lx / hw) ** 2 + (ly / hd) ** 2 <= 1;
}
