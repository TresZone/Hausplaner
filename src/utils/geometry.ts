import { type Vec2, add, cross, dot, distance, scale, sub } from './vec2';

/**
 * Intersection of two infinite lines given as point + direction.
 * Returns null when the lines are (nearly) parallel.
 */
export function lineIntersection(p: Vec2, d: Vec2, q: Vec2, e: Vec2): Vec2 | null {
  const denominator = cross(d, e);
  if (Math.abs(denominator) < 1e-9) return null;
  const t = cross(sub(q, p), e) / denominator;
  return add(p, scale(d, t));
}

export interface SegmentProjection {
  /** Closest point on the segment. */
  readonly point: Vec2;
  /** Position along the segment, 0 = a, 1 = b. */
  readonly t: number;
  readonly distance: number;
}

export function projectOnSegment(p: Vec2, a: Vec2, b: Vec2): SegmentProjection {
  const ab = sub(b, a);
  const lengthSquared = dot(ab, ab);
  const t = lengthSquared < 1e-12 ? 0 : Math.min(1, Math.max(0, dot(sub(p, a), ab) / lengthSquared));
  const point = add(a, scale(ab, t));
  return { point, t, distance: distance(p, point) };
}

export interface Bounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export function boundsOf(points: readonly Vec2[]): Bounds | null {
  if (points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Signed area (shoelace formula). Positive when the points run counter-clockwise in math orientation
 * (x right, y up) – on screen, where y points down, that appears clockwise.
 */
export function signedArea(polygon: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

export const polygonArea = (polygon: readonly Vec2[]): number => Math.abs(signedArea(polygon));

export function polygonPerimeter(polygon: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) sum += distance(polygon[i]!, polygon[(i + 1) % polygon.length]!);
  return sum;
}

export function pointInPolygon(p: Vec2, polygon: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Area centroid of a simple polygon. */
export function polygonCentroid(polygon: readonly Vec2[]): Vec2 {
  const area = signedArea(polygon);
  if (Math.abs(area) < 1e-9) {
    const n = Math.max(polygon.length, 1);
    return {
      x: polygon.reduce((s, p) => s + p.x, 0) / n,
      y: polygon.reduce((s, p) => s + p.y, 0) / n,
    };
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const f = a.x * b.y - b.x * a.y;
    cx += (a.x + b.x) * f;
    cy += (a.y + b.y) * f;
  }
  return { x: cx / (6 * area), y: cy / (6 * area) };
}

/**
 * A point that is guaranteed to lie inside the polygon, used for labels.
 * Centroid if it is inside (convex rooms), otherwise the middle of the widest
 * horizontal span through the centroid's height (L-shaped rooms etc.).
 */
export function labelPoint(polygon: readonly Vec2[]): Vec2 {
  const centroid = polygonCentroid(polygon);
  if (pointInPolygon(centroid, polygon)) return centroid;
  const bounds = boundsOf(polygon);
  if (!bounds) return centroid;
  let best: Vec2 = centroid;
  let bestWidth = -1;
  for (const fraction of [0.5, 0.35, 0.65, 0.2, 0.8]) {
    const y = bounds.minY + (bounds.maxY - bounds.minY) * fraction;
    const xs: number[] = [];
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i]!;
      const b = polygon[(i + 1) % polygon.length]!;
      if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const width = xs[i + 1]! - xs[i]!;
      if (width > bestWidth) {
        bestWidth = width;
        best = { x: (xs[i]! + xs[i + 1]!) / 2, y };
      }
    }
  }
  return best;
}

/** Intersection point of two segments if they cross (including touching), otherwise null. */
export function segmentIntersection(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): { point: Vec2; t: number; u: number } | null {
  const d = sub(a2, a1);
  const e = sub(b2, b1);
  const denominator = cross(d, e);
  if (Math.abs(denominator) < 1e-9) return null;
  const t = cross(sub(b1, a1), e) / denominator;
  const u = cross(sub(b1, a1), d) / denominator;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return { point: add(a1, scale(d, t)), t, u };
}

/** Keeps the part of a polygon on the left side of the directed line a → b (Sutherland–Hodgman step). */
export function clipToHalfPlane(polygon: readonly Vec2[], a: Vec2, b: Vec2, keepLeft: boolean): Vec2[] {
  const side = (p: Vec2) => {
    const value = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    return keepLeft ? value : -value;
  };
  const result: Vec2[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const current = polygon[i]!;
    const next = polygon[(i + 1) % polygon.length]!;
    const sc = side(current);
    const sn = side(next);
    if (sc >= 0) result.push(current);
    if ((sc > 0 && sn < 0) || (sc < 0 && sn > 0)) {
      const t = sc / (sc - sn);
      result.push({ x: current.x + (next.x - current.x) * t, y: current.y + (next.y - current.y) * t });
    }
  }
  return result;
}

/**
 * Cuts a convex polygon out of a (possibly concave) polygon, e.g. a stairwell out of a room floor.
 * Returns the remaining pieces; together they cover `polygon` minus `convex`.
 * Works edge by edge: what lies outside an edge of the hole is kept, the rest is cut further.
 */
export function subtractConvex(polygon: readonly Vec2[], convex: readonly Vec2[]): Vec2[][] {
  if (convex.length < 3) return [[...polygon]];
  // Counter-clockwise in math terms (positive signed area) so "inside" is on the left of each edge
  const hole = signedArea(convex) >= 0 ? convex : [...convex].reverse();
  const pieces: Vec2[][] = [];
  let rest: Vec2[] = [...polygon];
  for (let i = 0; i < hole.length && rest.length >= 3; i++) {
    const a = hole[i]!;
    const b = hole[(i + 1) % hole.length]!;
    const outside = clipToHalfPlane(rest, a, b, false);
    if (outside.length >= 3 && polygonArea(outside) > 1e-6) pieces.push(outside);
    rest = clipToHalfPlane(rest, a, b, true);
  }
  // What is left in `rest` lies inside the hole and is dropped
  return pieces;
}

/** Subtracts several convex holes one after the other. */
export function subtractConvexAll(polygon: readonly Vec2[], holes: readonly (readonly Vec2[])[]): Vec2[][] {
  let pieces: Vec2[][] = [[...polygon]];
  for (const hole of holes) pieces = pieces.flatMap((piece) => subtractConvex(piece, hole));
  return pieces;
}

/**
 * Moves every edge of a simple polygon outwards by `amount` (negative: inwards), with mitered corners.
 * Works for both orientations. Very sharp corners are not clipped, which is fine for house outlines.
 */
export function offsetPolygon(polygon: readonly Vec2[], amount: number): Vec2[] {
  if (polygon.length < 3 || amount === 0) return [...polygon];
  const outwardSign = signedArea(polygon) > 0 ? -1 : 1;
  const lines: { origin: Vec2; direction: Vec2 }[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-6) continue;
    const direction = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const normal = { x: -direction.y * outwardSign, y: direction.x * outwardSign };
    lines.push({ origin: { x: a.x + normal.x * amount, y: a.y + normal.y * amount }, direction });
  }
  const result: Vec2[] = [];
  for (let i = 0; i < lines.length; i++) {
    const previous = lines[(i - 1 + lines.length) % lines.length]!;
    const current = lines[i]!;
    const corner = lineIntersection(previous.origin, previous.direction, current.origin, current.direction);
    // Parallel neighbours (a straight run split in two): the start of the current edge is the corner
    result.push(corner ?? current.origin);
  }
  return result;
}
