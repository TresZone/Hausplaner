import { createId } from '../model/ids';
import type { Id, PlacedObject, Wall } from '../model/types';
import { degToRad, radToDeg, roundToStep } from '../utils/math';
import { type Vec2, add, dot, normalize, perp, rotate, scale, sub } from '../utils/vec2';
import { objectItem } from './objectItem';
import type { CatalogItem } from './types';

/**
 * Geometry of placed furniture.
 * An object's scale factors are relative to its catalog size: x = width, y = depth, z = height.
 * Rotation is in degrees, clockwise on screen (plan y points down); 0° = front faces down (+y).
 */

export interface ObjectSize {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

export function objectSize(object: PlacedObject, item: CatalogItem = objectItem(object)): ObjectSize {
  return {
    width: item.width * object.scale.x,
    depth: item.depth * object.scale.y,
    height: item.height * object.scale.z,
  };
}

/** Converts a point in the item's local coordinates (cm at default size) to plan coordinates. */
export function localToPlan(object: PlacedObject, local: Vec2): Vec2 {
  const scaled = { x: local.x * object.scale.x, y: local.y * object.scale.y };
  return add(object.position, rotate(scaled, degToRad(object.rotation)));
}

/** Plan point relative to the object, in rotated but unscaled object axes (cm). */
export function planToObjectAxes(object: PlacedObject, p: Vec2): Vec2 {
  return rotate(sub(p, object.position), -degToRad(object.rotation));
}

/** Footprint corners: back-left, back-right, front-right, front-left. */
export function objectCorners(object: PlacedObject): [Vec2, Vec2, Vec2, Vec2] {
  const { width, depth } = objectSize(object);
  const angle = degToRad(object.rotation);
  const corner = (x: number, y: number) => add(object.position, rotate({ x, y }, angle));
  return [corner(-width / 2, -depth / 2), corner(width / 2, -depth / 2), corner(width / 2, depth / 2), corner(-width / 2, depth / 2)];
}

export function objectContains(object: PlacedObject, p: Vec2, tolerance = 0): boolean {
  const { width, depth } = objectSize(object);
  const local = planToObjectAxes(object, p);
  return Math.abs(local.x) <= width / 2 + tolerance && Math.abs(local.y) <= depth / 2 + tolerance;
}

/** Normalizes an angle to 0 … < 360 degrees, without floating point noise. */
export function normalizeRotation(degrees: number): number {
  const value = ((degrees % 360) + 360) % 360;
  const rounded = Math.round(value * 1000) / 1000;
  return rounded >= 360 ? 0 : rounded;
}

export function createPlacedObject(item: CatalogItem, position: Vec2, rotation = 0): PlacedObject {
  return {
    id: createId('object'),
    catalogId: item.id,
    position,
    elevation: item.elevation ?? 0,
    rotation: normalizeRotation(rotation),
    scale: { x: 1, y: 1, z: 1 },
  };
}

export interface ObjectSnapOptions {
  readonly enabled: boolean;
  readonly gridSize: number;
  /** Distance (cm) within which an object jumps against a wall. */
  readonly wallTolerance: number;
  readonly walls: readonly Wall[];
  /** Lines of the plot boundary: hedges and screens (CatalogItem.againstBoundary) line up along them. */
  readonly boundary?: readonly (readonly [Vec2, Vec2])[];
}

export interface ObjectPlacement {
  readonly position: Vec2;
  readonly rotation: number;
  /** Id of the wall the object was placed against, if any. */
  readonly wallId: Id | null;
}

/**
 * Where an object ends up when it is moved to `position`:
 * items that belong against a wall (sofa, bed, cabinets …) turn their back to a nearby wall and sit flush
 * against its surface; hedges and privacy screens do the same along the plot boundary, on the side where
 * they are; everything else snaps its center to the grid.
 */
export function snapObject(
  object: PlacedObject,
  position: Vec2,
  options: ObjectSnapOptions,
): ObjectPlacement {
  const item = objectItem(object);
  if (!options.enabled) return { position, rotation: object.rotation, wallId: null };
  const grid = (value: number) => roundToStep(value, options.gridSize);

  const lines: Pick<Wall, 'id' | 'start' | 'end' | 'thickness'>[] = [
    ...(item.againstWall ? options.walls : []),
    ...(item.againstBoundary ? (options.boundary ?? []).map(([start, end], i) => ({ id: `boundary-${i}`, start, end, thickness: 0 })) : []),
  ];
  if (lines.length > 0) {
    const { width, depth } = objectSize(object, item);
    let best: { wall: (typeof lines)[number]; gap: number; along: number; side: 1 | -1 } | null = null;
    for (const wall of lines) {
      const delta = sub(wall.end, wall.start);
      const length = Math.hypot(delta.x, delta.y);
      if (length < 1) continue;
      const direction = normalize(delta);
      const relative = sub(position, wall.start);
      const along = dot(relative, direction);
      // The object's center must lie in front of the wall (a little overhang at the ends is fine)
      if (along < -width / 4 || along > length + width / 4) continue;
      const across = dot(relative, perp(direction));
      const side: 1 | -1 = across >= 0 ? 1 : -1;
      const gap = Math.abs(across) - wall.thickness / 2 - depth / 2;
      if (Math.abs(gap) <= options.wallTolerance && (!best || Math.abs(gap) < Math.abs(best.gap))) {
        best = { wall, gap, along, side };
      }
    }
    if (best) {
      const { wall, along, side } = best;
      const direction = normalize(sub(wall.end, wall.start));
      const front = scale(perp(direction), side);
      const rotation = normalizeRotation(radToDeg(Math.atan2(-front.x, front.y)));
      const snappedAlong = grid(along);
      const center = add(
        add(wall.start, scale(direction, snappedAlong)),
        scale(front, wall.thickness / 2 + depth / 2),
      );
      return { position: center, rotation, wallId: wall.thickness > 0 ? wall.id : null };
    }
  }
  return { position: { x: grid(position.x), y: grid(position.y) }, rotation: object.rotation, wallId: null };
}

