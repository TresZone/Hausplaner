import type { Terrain, TerrainGrid, TerrainPoint, Vec2 } from './types';

/**
 * Height of the ground from the height points of the terrain (format 12).
 *
 * Between the points the ground runs in straight slopes: the points are joined to a net of triangles (Delaunay
 * triangulation, like surveyors draw a terrain) and every spot gets the height of the plane through the three
 * corners of its triangle. Beyond the outer points the ground keeps the height of the nearest outer edge, so it
 * levels out instead of rising or falling forever. One point lifts or lowers the whole ground; two points make
 * an even slope between them.
 *
 * An imported terrain model (format 13, a raster of heights from a GeoTIFF) replaces the points: between the
 * cell centers the height is interpolated, beyond the raster it keeps the height of the nearest edge.
 *
 * All heights in cm above ±0 (finished floor of the ground floor); plan coordinates in cm.
 */

/** Points closer than this (cm) count as one; their heights are averaged. */
const SAME_SPOT = 1;

export interface TerrainSurface {
  /** False when every point has the same height (the ground is level, perhaps raised or lowered). */
  readonly sloped: boolean;
  readonly minHeight: number;
  readonly maxHeight: number;
  /** Rectangle around the points (cm). */
  readonly bounds: Bounds;
  readonly triangles: readonly Triangle[];
  heightAt(point: Vec2): number;
}

export interface Bounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Corners of a triangle of the net, as indices into the merged points. */
export type Triangle = readonly [number, number, number];

interface Spot {
  readonly x: number;
  readonly y: number;
  readonly h: number;
}

/** True when the terrain describes anything else than the default flat ground at ±0. */
export function hasTerrain(terrain: Terrain | undefined): terrain is Terrain {
  return terrain !== undefined && (terrain.points.length > 0 || terrain.grid !== undefined);
}

const surfaces = new WeakMap<Terrain, TerrainSurface>();

/** The surface of a terrain, computed once per terrain object (the model is immutable). */
export function terrainSurface(terrain: Terrain): TerrainSurface {
  let surface = surfaces.get(terrain);
  if (!surface) {
    surface = terrain.grid ? gridSurface(terrain.grid) : buildSurface(terrain.points);
    surfaces.set(terrain, surface);
  }
  return surface;
}

/** Height of the ground (cm above ±0) at a point; 0 without terrain. */
export function groundHeightAt(terrain: Terrain | undefined, point: Vec2): number {
  return hasTerrain(terrain) ? terrainSurface(terrain).heightAt(point) : 0;
}

/** Plan position (cm) of a spot of the raster given in cells (column, row; may be fractional). */
export function gridToPlan(grid: TerrainGrid, column: number, row: number): Vec2 {
  const turn = (grid.angle * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const u = column * grid.step;
  const v = row * grid.step;
  return { x: grid.origin.x + u * cos - v * sin, y: grid.origin.y + u * sin + v * cos };
}

/** Raster cells (column, row; fractional) of a plan point (cm). */
export function planToGrid(grid: TerrainGrid, point: Vec2): { readonly column: number; readonly row: number } {
  const turn = (grid.angle * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const dx = point.x - grid.origin.x;
  const dy = point.y - grid.origin.y;
  return { column: (dx * cos + dy * sin) / grid.step, row: (-dx * sin + dy * cos) / grid.step };
}

function gridSurface(grid: TerrainGrid): TerrainSurface {
  const { columns, rows, heights } = grid;
  let minHeight = Infinity;
  let maxHeight = -Infinity;
  for (const h of heights) {
    if (h < minHeight) minHeight = h;
    if (h > maxHeight) maxHeight = h;
  }
  const corners = [gridToPlan(grid, 0, 0), gridToPlan(grid, columns - 1, 0), gridToPlan(grid, 0, rows - 1), gridToPlan(grid, columns - 1, rows - 1)];
  const bounds: Bounds = {
    minX: Math.min(...corners.map((c) => c.x)),
    minY: Math.min(...corners.map((c) => c.y)),
    maxX: Math.max(...corners.map((c) => c.x)),
    maxY: Math.max(...corners.map((c) => c.y)),
  };
  const at = (column: number, row: number) => heights[row * columns + column]!;
  const heightAt = (point: Vec2): number => {
    const cell = planToGrid(grid, point);
    // Beyond the raster: the height of the nearest edge
    const c = Math.min(Math.max(cell.column, 0), columns - 1);
    const r = Math.min(Math.max(cell.row, 0), rows - 1);
    const c0 = Math.min(Math.floor(c), Math.max(columns - 2, 0));
    const r0 = Math.min(Math.floor(r), Math.max(rows - 2, 0));
    const c1 = Math.min(c0 + 1, columns - 1);
    const r1 = Math.min(r0 + 1, rows - 1);
    const fc = c - c0;
    const fr = r - r0;
    const top = at(c0, r0) * (1 - fc) + at(c1, r0) * fc;
    const bottom = at(c0, r1) * (1 - fc) + at(c1, r1) * fc;
    return top * (1 - fr) + bottom * fr;
  };
  return { sloped: maxHeight - minHeight > 0.01, minHeight, maxHeight, bounds, triangles: [], heightAt };
}

function mergeSpots(points: readonly TerrainPoint[]): Spot[] {
  const groups: Array<{ x: number; y: number; sum: number; count: number }> = [];
  for (const point of points) {
    const group = groups.find((g) => Math.hypot(g.x - point.position.x, g.y - point.position.y) < SAME_SPOT);
    if (group) {
      group.sum += point.height;
      group.count += 1;
    } else groups.push({ x: point.position.x, y: point.position.y, sum: point.height, count: 1 });
  }
  return groups.map((g) => ({ x: g.x, y: g.y, h: g.sum / g.count }));
}

function buildSurface(points: readonly TerrainPoint[]): TerrainSurface {
  const spots = mergeSpots(points);
  const heights = spots.map((s) => s.h);
  const minHeight = heights.length > 0 ? Math.min(...heights) : 0;
  const maxHeight = heights.length > 0 ? Math.max(...heights) : 0;
  const bounds: Bounds = {
    minX: Math.min(...spots.map((s) => s.x)),
    minY: Math.min(...spots.map((s) => s.y)),
    maxX: Math.max(...spots.map((s) => s.x)),
    maxY: Math.max(...spots.map((s) => s.y)),
  };
  const base = { sloped: maxHeight - minHeight > 0.01, minHeight, maxHeight, bounds };
  if (spots.length === 0) return { ...base, bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 }, triangles: [], heightAt: () => 0 };
  // One point, or all at the same height: level ground at that height
  const level = spots[0]!.h;
  if (!base.sloped) return { ...base, triangles: [], heightAt: () => level };
  const triangles = delaunay(spots);
  if (triangles.length === 0) return { ...base, triangles, heightAt: lineHeight(spots) };
  return { ...base, triangles, heightAt: netHeight(spots, triangles) };
}

/** All points on one line (or two points): an even slope along the line, level across it. */
function lineHeight(spots: readonly Spot[]): (point: Vec2) => number {
  // The two points farthest apart span the line
  let a = spots[0]!;
  let b = spots[1]!;
  for (const p of spots) {
    for (const q of spots) {
      if (Math.hypot(p.x - q.x, p.y - q.y) > Math.hypot(a.x - b.x, a.y - b.y)) [a, b] = [p, q];
    }
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  // Heights along the line, sorted: the ground runs straight from point to point
  const along = spots.map((s) => ({ t: ((s.x - a.x) * dx + (s.y - a.y) * dy) / length2, h: s.h })).sort((p, q) => p.t - q.t);
  return (point) => {
    const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2;
    if (t <= along[0]!.t) return along[0]!.h;
    for (let i = 1; i < along.length; i++) {
      const p = along[i - 1]!;
      const q = along[i]!;
      if (t <= q.t) return q.t - p.t < 1e-9 ? q.h : p.h + ((t - p.t) / (q.t - p.t)) * (q.h - p.h);
    }
    return along[along.length - 1]!.h;
  };
}

/** Heights from the triangle net; outside it, the height of the nearest spot on its outer edges. */
function netHeight(spots: readonly Spot[], triangles: readonly Triangle[]): (point: Vec2) => number {
  const hull = outerEdges(triangles);
  const index = new TriangleIndex(spots, triangles);
  return (point) => {
    for (const t of index.candidates(point)) {
      const tri = triangles[t]!;
      const w = barycentric(point, spots[tri[0]]!, spots[tri[1]]!, spots[tri[2]]!);
      if (w && w[0] >= -1e-7 && w[1] >= -1e-7 && w[2] >= -1e-7) {
        return w[0] * spots[tri[0]]!.h + w[1] * spots[tri[1]]!.h + w[2] * spots[tri[2]]!.h;
      }
    }
    let best = Infinity;
    let height = 0;
    for (const [i, j] of hull) {
      const a = spots[i]!;
      const b = spots[j]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
      const d = Math.hypot(a.x + t * dx - point.x, a.y + t * dy - point.y);
      if (d < best) {
        best = d;
        height = a.h + t * (b.h - a.h);
      }
    }
    return height;
  };
}

function barycentric(p: Vec2, a: Spot, b: Spot, c: Spot): [number, number, number] | null {
  const det = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
  if (Math.abs(det) < 1e-9) return null;
  const wa = ((b.y - c.y) * (p.x - c.x) + (c.x - b.x) * (p.y - c.y)) / det;
  const wb = ((c.y - a.y) * (p.x - c.x) + (a.x - c.x) * (p.y - c.y)) / det;
  return [wa, wb, 1 - wa - wb];
}

/** Edges that belong to only one triangle: the outline of the net. */
function outerEdges(triangles: readonly Triangle[]): Array<[number, number]> {
  const count = new Map<string, [number, number, number]>();
  for (const [a, b, c] of triangles) {
    for (const [i, j] of [[a, b], [b, c], [c, a]] as const) {
      const key = i < j ? `${i},${j}` : `${j},${i}`;
      const entry = count.get(key);
      if (entry) entry[2] += 1;
      else count.set(key, [i, j, 1]);
    }
  }
  return [...count.values()].filter((e) => e[2] === 1).map(([i, j]) => [i, j]);
}

/** Triangles sorted into the cells of a coarse grid, so a lookup tests only a few of them. */
class TriangleIndex {
  private readonly cells = new Map<number, number[]>();
  private readonly minX: number;
  private readonly minY: number;
  private readonly size: number;

  constructor(spots: readonly Spot[], triangles: readonly Triangle[]) {
    const xs = spots.map((s) => s.x);
    const ys = spots.map((s) => s.y);
    this.minX = Math.min(...xs);
    this.minY = Math.min(...ys);
    const extent = Math.max(Math.max(...xs) - this.minX, Math.max(...ys) - this.minY, 1);
    this.size = Math.max(extent / Math.max(4, Math.sqrt(triangles.length)), 10);
    triangles.forEach((tri, t) => {
      const corners = tri.map((i) => spots[i]!);
      const x0 = this.cell(Math.min(...corners.map((c) => c.x)), this.minX);
      const x1 = this.cell(Math.max(...corners.map((c) => c.x)), this.minX);
      const y0 = this.cell(Math.min(...corners.map((c) => c.y)), this.minY);
      const y1 = this.cell(Math.max(...corners.map((c) => c.y)), this.minY);
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const key = x * 100_003 + y;
          const list = this.cells.get(key);
          if (list) list.push(t);
          else this.cells.set(key, [t]);
        }
      }
    });
  }

  private cell(value: number, origin: number): number {
    return Math.floor((value - origin) / this.size);
  }

  candidates(point: Vec2): readonly number[] {
    return this.cells.get(this.cell(point.x, this.minX) * 100_003 + this.cell(point.y, this.minY)) ?? [];
  }
}

/**
 * Delaunay triangulation (Bowyer–Watson): every triangle's circumcircle holds no other point, which gives the
 * "fairest" triangles (no long slivers). Returns no triangles when all points lie on one line.
 */
export function delaunay(points: readonly Vec2[]): Triangle[] {
  const n = points.length;
  if (n < 3) return [];
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const span = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY, 1);
  const cx = minX + span / 2;
  const cy = minY + span / 2;
  // A huge triangle around all points; its corners are removed at the end
  const all: Vec2[] = [...points, { x: cx - 40 * span, y: cy - 30 * span }, { x: cx + 40 * span, y: cy - 30 * span }, { x: cx, y: cy + 40 * span }];
  interface Tri {
    readonly v: Triangle;
    readonly x: number;
    readonly y: number;
    readonly r2: number;
  }
  const circle = (v: Triangle): Tri | null => {
    const [a, b, c] = v.map((i) => all[i]!) as [Vec2, Vec2, Vec2];
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    if (Math.abs(d) < 1e-12) return null;
    const a2 = a.x * a.x + a.y * a.y;
    const b2 = b.x * b.x + b.y * b.y;
    const c2 = c.x * c.x + c.y * c.y;
    const x = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
    const y = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
    return { v, x, y, r2: (a.x - x) ** 2 + (a.y - y) ** 2 };
  };
  let tris: Tri[] = [circle([n, n + 1, n + 2])!];
  for (let i = 0; i < n; i++) {
    const p = all[i]!;
    const bad: Tri[] = [];
    const keep: Tri[] = [];
    for (const t of tris) {
      if ((p.x - t.x) ** 2 + (p.y - t.y) ** 2 < t.r2 * (1 + 1e-12)) bad.push(t);
      else keep.push(t);
    }
    // The hole left by the bad triangles: its edges are the ones only one bad triangle has
    const edges = new Map<string, [number, number] | null>();
    for (const t of bad) {
      for (const [a, b] of [[t.v[0], t.v[1]], [t.v[1], t.v[2]], [t.v[2], t.v[0]]] as const) {
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        edges.set(key, edges.has(key) ? null : [a, b]);
      }
    }
    for (const edge of edges.values()) {
      if (!edge) continue;
      const t = circle([edge[0], edge[1], i]);
      if (t) keep.push(t);
    }
    tris = keep;
  }
  return tris
    .map((t) => t.v)
    .filter((v) => v.every((i) => i < n))
    .filter((v) => {
      // Drop slivers of points on one line
      const [a, b, c] = v.map((i) => points[i]!) as [Vec2, Vec2, Vec2];
      return Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) > 1e-6;
    });
}

// ------------------------------------------------------------ contour lines

/** A piece of a contour line ("Höhenlinie") in the plan. */
export interface ContourSegment {
  readonly a: Vec2;
  readonly b: Vec2;
  /** Height of the line (cm above ±0). */
  readonly height: number;
  /** Whole meters: drawn a little stronger. */
  readonly major: boolean;
}

/** Distance between contour lines (cm): 50 cm, on steep or large slopes 1 m or 2 m. */
export function contourStep(surface: TerrainSurface): number {
  const range = surface.maxHeight - surface.minHeight;
  if (range > 2500) return 200;
  if (range > 1000) return 100;
  return 50;
}

const contourCache = new WeakMap<Terrain, readonly ContourSegment[]>();

/**
 * Contour lines of the terrain around its points (and a margin), traced on a grid of samples (marching
 * squares). Computed once per terrain.
 */
export function terrainContours(terrain: Terrain): readonly ContourSegment[] {
  const cached = contourCache.get(terrain);
  if (cached) return cached;
  const surface = terrainSurface(terrain);
  const segments = surface.sloped ? traceContours(surface, contourStep(surface)) : [];
  contourCache.set(terrain, segments);
  return segments;
}

/** Margin around the points in which contour lines are drawn (cm). */
const CONTOUR_MARGIN = 500;

function traceContours(surface: TerrainSurface, step: number): ContourSegment[] {
  const { minX, minY, maxX, maxY } = surface.bounds;
  const x0 = minX - CONTOUR_MARGIN;
  const y0 = minY - CONTOUR_MARGIN;
  const width = maxX - minX + 2 * CONTOUR_MARGIN;
  const depth = maxY - minY + 2 * CONTOUR_MARGIN;
  // About 250 cells along the longer side, never finer than 20 cm
  const cell = Math.max(20, Math.max(width, depth) / 250);
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(depth / cell);
  const h = new Float64Array((cols + 1) * (rows + 1));
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) h[j * (cols + 1) + i] = surface.heightAt({ x: x0 + i * cell, y: y0 + j * cell });
  }
  const first = Math.ceil(surface.minHeight / step) * step;
  const segments: ContourSegment[] = [];
  for (let level = first; level <= surface.maxHeight; level += step) {
    // Shift exact hits a hair, so a line through a grid point is traced once
    const l = level + 1e-6;
    const major = Math.abs(level % 100) < 1e-6;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const corners: Array<[number, number, number]> = [
          [i, j, h[j * (cols + 1) + i]!],
          [i + 1, j, h[j * (cols + 1) + i + 1]!],
          [i + 1, j + 1, h[(j + 1) * (cols + 1) + i + 1]!],
          [i, j + 1, h[(j + 1) * (cols + 1) + i]!],
        ];
        const cuts: Vec2[] = [];
        for (let k = 0; k < 4; k++) {
          const [ax, ay, ah] = corners[k]!;
          const [bx, by, bh] = corners[(k + 1) % 4]!;
          if ((ah < l) !== (bh < l)) {
            const t = (l - ah) / (bh - ah);
            cuts.push({ x: x0 + (ax + t * (bx - ax)) * cell, y: y0 + (ay + t * (by - ay)) * cell });
          }
        }
        if (cuts.length === 2) segments.push({ a: cuts[0]!, b: cuts[1]!, height: level, major });
        else if (cuts.length === 4) {
          segments.push({ a: cuts[0]!, b: cuts[1]!, height: level, major }, { a: cuts[2]!, b: cuts[3]!, height: level, major });
        }
      }
    }
  }
  return segments;
}

/** Height as shown to the user: "+1,20 m", "−0,45 m", "±0,00 m". */
export function formatTerrainHeight(height: number): string {
  const meters = Math.round(height) / 100;
  if (Math.abs(meters) < 0.005) return '±0,00 m';
  const text = Math.abs(meters).toFixed(2).replace('.', ',');
  return `${meters > 0 ? '+' : '−'}${text} m`;
}

/** A height above sea level (cm) as "312,45 m ü. NHN". */
export function formatSeaLevel(height: number): string {
  const meters = Math.round(height) / 100;
  return `${meters.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })} m ü. NHN`;
}
