import { findCatalogItem } from '../catalog/catalog';
import { localToPlan } from '../catalog/placement';
import type { Floor, PlacedObject, Project } from './types';
import type { Vec2 } from '../utils/vec2';
import { pointInPolygon, projectOnSegment } from '../utils/geometry';
import { computeWallOutlines } from './wallOutlines';

/** True for stairs from the catalog (category "Treppen"). */
export const isStair = (object: PlacedObject): boolean => findCatalogItem(object.catalogId).stair !== undefined;

/**
 * Holes that the stairs of `floor` cut into its ceiling and into the floor above (plan cm).
 * Each hole is convex; an L-shaped stairwell consists of two holes.
 */
export function stairCutouts(floor: Floor | undefined): Vec2[][] {
  if (!floor) return [];
  const holes: Vec2[][] = [];
  for (const object of floor.objects) {
    const stair = findCatalogItem(object.catalogId).stair;
    if (!stair) continue;
    for (const cutout of stair.cutouts) holes.push(cutout.map((point) => localToPlan(object, point)));
  }
  return holes;
}

/** Floors sorted from bottom to top. */
export function floorsBottomUp(project: Project): Floor[] {
  return [...project.floors].sort((a, b) => a.elevation - b.elevation);
}

export function floorBelow(project: Project, floor: Floor): Floor | undefined {
  const floors = floorsBottomUp(project);
  const index = floors.findIndex((candidate) => candidate.id === floor.id);
  return index > 0 ? floors[index - 1] : undefined;
}

export function floorAbove(project: Project, floor: Floor): Floor | undefined {
  const floors = floorsBottomUp(project);
  const index = floors.findIndex((candidate) => candidate.id === floor.id);
  return index >= 0 ? floors[index + 1] : undefined;
}

/** Height of the railing around a stairwell (cm). */
export const RAILING_HEIGHT = 95;

/**
 * Railings around the stairwells in `upper` (the floor the stairs of `below` lead to), as line segments
 * in plan cm. Left open: the side where the stair arrives (next to its top step), edges inside an
 * L-shaped stairwell and edges along walls of the upper floor.
 */
export function stairRailings(below: Floor | undefined, upper: Floor | undefined): Array<[Vec2, Vec2]> {
  if (!below || !upper) return [];
  const outlines = [...computeWallOutlines(upper.walls).values()];
  const segments: Array<[Vec2, Vec2]> = [];
  for (const object of below.objects) {
    const item = findCatalogItem(object.catalogId);
    if (!item.stair) continue;
    const steps = item.parts.filter((part) => part.shape === 'box');
    const top = steps.reduce((best, part) => (part.z + part.h > best.z + best.h ? part : best), steps[0]!);
    const topCorners = partCorners(top);
    const holes = item.stair.cutouts;
    holes.forEach((hole, index) => {
      for (let i = 0; i < hole.length; i++) {
        const a = hole[i]!;
        const b = hole[(i + 1) % hole.length]!;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length < 1) continue;
        // Normal pointing out of the hole (holes may run either way round)
        let normal = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
        if (pointInConvex({ x: mid.x + normal.x, y: mid.y + normal.y }, hole)) normal = { x: -normal.x, y: -normal.y };
        const inside = { x: mid.x - normal.x * 2, y: mid.y - normal.y * 2 };
        const outside = { x: mid.x + normal.x * 2, y: mid.y + normal.y * 2 };
        // Edge between two pieces of the same stairwell
        if (holes.some((other, j) => j !== index && (pointInConvex(outside, other) || pointInConvex(inside, other)))) continue;
        // Where the stair arrives
        if (distanceToPolygon(mid, topCorners) <= 35) continue;
        // Along a wall of the upper floor
        const planOutside = localToPlan(object, { x: mid.x + normal.x * 6, y: mid.y + normal.y * 6 });
        if (outlines.some((outline) => pointInPolygon(planOutside, outline))) continue;
        segments.push([localToPlan(object, a), localToPlan(object, b)]);
      }
    });
  }
  return segments;
}

function partCorners(part: { x: number; y: number; w: number; d: number; rotation?: number }): Vec2[] {
  const angle = ((part.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([cx, cy]) => {
    const lx = (cx! * part.w) / 2;
    const ly = (cy! * part.d) / 2;
    return { x: part.x + lx * cos - ly * sin, y: part.y + lx * sin + ly * cos };
  });
}

function pointInConvex(p: Vec2, polygon: readonly Vec2[]): boolean {
  let sign = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const c = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (Math.abs(c) < 1e-9) continue;
    if (sign === 0) sign = Math.sign(c);
    else if (Math.sign(c) !== sign) return false;
  }
  return true;
}

function distanceToPolygon(p: Vec2, polygon: readonly Vec2[]): number {
  if (pointInPolygon(p, polygon)) return 0;
  let min = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    min = Math.min(min, projectOnSegment(p, polygon[i]!, polygon[(i + 1) % polygon.length]!).distance);
  }
  return min;
}
