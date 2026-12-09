import type { Wall } from '../model/types';
import { wallEndpoints } from '../model/queries';
import { projectOnSegment } from '../utils/geometry';
import { cleanNumber, degToRad, roundToStep } from '../utils/math';
import {
  type Vec2,
  add,
  angleOf,
  distance,
  dot,
  fromAngle,
  length,
  nearlyEqual,
  normalize,
  scale,
  sub,
} from '../utils/vec2';

/** 'boundary': a corner or the line of the plot boundary (Grundstücksgrenze). */
export type SnapKind = 'none' | 'grid' | 'endpoint' | 'wall' | 'angle' | 'boundary';

export interface SnapResult {
  readonly point: Vec2;
  readonly kind: SnapKind;
  /** For 'angle': the point the angle is measured from (draws a guide line). */
  readonly anchor?: Vec2;
}

export interface SnapOptions {
  readonly enabled: boolean;
  readonly gridSize: number;
  /** Degrees; 0 = no angle snapping. */
  readonly angleStep: number;
  /** Catch radius for end points and walls (cm, already converted from screen pixels). */
  readonly tolerance: number;
  readonly walls: readonly Wall[];
  /** Previous point while drawing; enables angle + length snapping. */
  readonly anchor?: Vec2 | null;
  /** Points that are being moved and must not snap to themselves. */
  readonly excludePoints?: readonly Vec2[];
  readonly excludeWallIds?: ReadonlySet<string>;
  /** Further lines to snap to, like walls (the plot boundary): their corners and points on them. */
  readonly guides?: readonly (readonly [Vec2, Vec2])[];
}

const cleanPoint = (p: Vec2): Vec2 => ({ x: cleanNumber(p.x), y: cleanNumber(p.y) });

/**
 * Finds the best snap target for a raw cursor position.
 * Priority: wall end point > point on an existing wall > angle/length relative to the anchor > grid.
 */
export function snapPoint(raw: Vec2, options: SnapOptions): SnapResult {
  if (!options.enabled) return { point: cleanPoint(raw), kind: 'none' };

  const excluded = (p: Vec2) => options.excludePoints?.some((q) => nearlyEqual(p, q, 0.5)) ?? false;
  const candidateWalls = options.walls.filter((wall) => !options.excludeWallIds?.has(wall.id));

  // 1. End points of existing walls
  let best: Vec2 | null = null;
  let bestDistance = options.tolerance;
  for (const p of wallEndpoints(candidateWalls)) {
    if (excluded(p)) continue;
    const d = distance(raw, p);
    if (d <= bestDistance) {
      best = p;
      bestDistance = d;
    }
  }
  if (best) return { point: best, kind: 'endpoint' };

  // 1b. Corners of the plot boundary
  const guides = options.guides ?? [];
  bestDistance = options.tolerance;
  for (const [a] of guides) {
    if (excluded(a)) continue;
    const d = distance(raw, a);
    if (d <= bestDistance) {
      best = a;
      bestDistance = d;
    }
  }
  if (best) return { point: cleanPoint(best), kind: 'boundary' };

  // 2. Angle + length relative to the previous point
  const angleResult = options.anchor ? snapAngle(raw, options.anchor, options) : null;

  // 3. Points on a wall's center line (whole centimeters from the wall start)
  let wallPoint: Vec2 | null = null;
  bestDistance = options.tolerance;
  for (const wall of candidateWalls) {
    const projection = projectOnSegment(raw, wall.start, wall.end);
    if (projection.distance > bestDistance) continue;
    const direction = normalize(sub(wall.end, wall.start));
    const along = Math.round(distance(wall.start, projection.point));
    wallPoint = add(wall.start, scale(direction, along));
    bestDistance = projection.distance;
  }
  if (wallPoint) return { point: cleanPoint(wallPoint), kind: 'wall' };

  // 3b. Points on the plot boundary (exactly on the line: a driveway or hedge right up to the boundary)
  let guidePoint: Vec2 | null = null;
  bestDistance = options.tolerance;
  for (const [a, b] of guides) {
    const projection = projectOnSegment(raw, a, b);
    if (projection.distance > bestDistance) continue;
    guidePoint = projection.point;
    bestDistance = projection.distance;
  }
  if (guidePoint) return { point: cleanPoint(guidePoint), kind: 'boundary' };
  if (angleResult) return angleResult;

  // 4. Grid
  return {
    point: cleanPoint({ x: roundToStep(raw.x, options.gridSize), y: roundToStep(raw.y, options.gridSize) }),
    kind: 'grid',
  };
}

function snapAngle(raw: Vec2, anchor: Vec2, options: SnapOptions): SnapResult | null {
  const delta = sub(raw, anchor);
  if (length(delta) < 1e-6) return { point: anchor, kind: 'angle', anchor };
  if (options.angleStep <= 0) {
    // Free angle, but length rounded to the grid step
    const len = roundToStep(length(delta), options.gridSize);
    return { point: cleanPoint(add(anchor, scale(normalize(delta), len))), kind: 'grid' };
  }
  const step = degToRad(options.angleStep);
  const direction = fromAngle(Math.round(angleOf(delta) / step) * step);
  const len = Math.max(0, roundToStep(dot(delta, direction), options.gridSize));
  return { point: cleanPoint(add(anchor, scale(direction, len))), kind: 'angle', anchor };
}
