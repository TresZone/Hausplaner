import type { Vec2 } from './vec2';

/** Axis-aligned rectangle (x0 < x1, y0 < y1). */
export interface AxisRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** One connected area of a union: its outline and the holes in it (both without repeated first point). */
export interface UnionArea {
  readonly outer: Vec2[];
  readonly holes: Vec2[][];
}

/**
 * Groups values that lie within `tolerance` of each other (each group spans at most `tolerance`) and
 * returns the mean of its group for every value. Closes tiny gaps and steps between neighbouring rectangles.
 */
function snapValues(values: readonly number[], tolerance: number): Map<number, number> {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const result = new Map<number, number>();
  let group: number[] = [];
  const flush = () => {
    const mean = group.reduce((sum, v) => sum + v, 0) / group.length;
    for (const v of group) result.set(v, mean);
    group = [];
  };
  for (const value of sorted) {
    if (group.length > 0 && value - group[0]! > tolerance) flush();
    group.push(value);
  }
  if (group.length > 0) flush();
  return result;
}

const signedArea = (loop: readonly Vec2[]): number => {
  let area = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
};

function insidePolygon(p: Vec2, loop: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i]!;
    const b = loop[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Drops corners where the outline goes straight on. */
function withoutStraightCorners(loop: Vec2[]): Vec2[] {
  return loop.filter((point, i) => {
    const prev = loop[(i + loop.length - 1) % loop.length]!;
    const next = loop[(i + 1) % loop.length]!;
    const cross = (point.x - prev.x) * (next.y - point.y) - (point.y - prev.y) * (next.x - point.x);
    return Math.abs(cross) > 1e-9;
  });
}

/**
 * Outline of the union of axis-aligned rectangles, e.g. the worktops of kitchen units standing side by side.
 * Edges closer than `tolerance` are moved together first, so units with a small gap still give one area.
 * Outer outlines run counter-clockwise (x right, y up), holes clockwise.
 */
export function unionOfRects(rects: readonly AxisRect[], tolerance = 0): UnionArea[] {
  const xMap = snapValues(rects.flatMap((r) => [r.x0, r.x1]), tolerance);
  const yMap = snapValues(rects.flatMap((r) => [r.y0, r.y1]), tolerance);
  const snapped = rects
    .map((r) => ({ x0: xMap.get(r.x0)!, x1: xMap.get(r.x1)!, y0: yMap.get(r.y0)!, y1: yMap.get(r.y1)! }))
    .filter((r) => r.x1 - r.x0 > 1e-6 && r.y1 - r.y0 > 1e-6);
  if (snapped.length === 0) return [];
  const xs = [...new Set(snapped.flatMap((r) => [r.x0, r.x1]))].sort((a, b) => a - b);
  const ys = [...new Set(snapped.flatMap((r) => [r.y0, r.y1]))].sort((a, b) => a - b);
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const covered: boolean[] = new Array<boolean>(nx * ny).fill(false);
  for (let i = 0; i < nx; i++) {
    const cx = (xs[i]! + xs[i + 1]!) / 2;
    for (let j = 0; j < ny; j++) {
      const cy = (ys[j]! + ys[j + 1]!) / 2;
      covered[i * ny + j] = snapped.some((r) => cx > r.x0 && cx < r.x1 && cy > r.y0 && cy < r.y1);
    }
  }
  const isCovered = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && covered[i * ny + j]!;

  // Border edges of the covered cells, directed so the area lies on their left; corners as grid indices
  type Edge = { from: [number, number]; to: [number, number]; used: boolean };
  const edges: Edge[] = [];
  const byStart = new Map<string, Edge[]>();
  const add = (from: [number, number], to: [number, number]) => {
    const edge = { from, to, used: false };
    edges.push(edge);
    const key = `${from[0]},${from[1]}`;
    byStart.set(key, [...(byStart.get(key) ?? []), edge]);
  };
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      if (!isCovered(i, j)) continue;
      if (!isCovered(i, j - 1)) add([i, j], [i + 1, j]);
      if (!isCovered(i + 1, j)) add([i + 1, j], [i + 1, j + 1]);
      if (!isCovered(i, j + 1)) add([i + 1, j + 1], [i, j + 1]);
      if (!isCovered(i - 1, j)) add([i, j + 1], [i, j]);
    }
  }

  const loops: Vec2[][] = [];
  for (const first of edges) {
    if (first.used) continue;
    const loop: Vec2[] = [];
    let edge: Edge | undefined = first;
    while (edge && !edge.used) {
      edge.used = true;
      loop.push({ x: xs[edge.from[0]]!, y: ys[edge.from[1]]! });
      const current: Edge = edge;
      const dx = current.to[0] - current.from[0];
      const dy = current.to[1] - current.from[1];
      // Where two areas touch only at a corner, take the sharpest left turn: each area keeps its own outline
      edge = (byStart.get(`${current.to[0]},${current.to[1]}`) ?? [])
        .filter((next) => !next.used)
        .sort((a, b) => turn(dx, dy, b) - turn(dx, dy, a))[0];
    }
    const simple = withoutStraightCorners(loop);
    if (simple.length >= 3) loops.push(simple);
  }

  const outers = loops.filter((loop) => signedArea(loop) > 0).map((outer) => ({ outer, holes: [] as Vec2[][] }));
  for (const hole of loops.filter((loop) => signedArea(loop) < 0)) {
    const probe = hole[0]!;
    const owner = outers
      .filter((area) => insidePolygon(probe, area.outer))
      .sort((a, b) => signedArea(a.outer) - signedArea(b.outer))[0];
    owner?.holes.push(hole);
  }
  return outers;
}

/** Turn from direction (dx, dy) into the next edge: positive = left. */
function turn(dx: number, dy: number, next: { from: [number, number]; to: [number, number] }): number {
  const ndx = next.to[0] - next.from[0];
  const ndy = next.to[1] - next.from[1];
  return dx * ndy - dy * ndx;
}
