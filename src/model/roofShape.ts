import type { Floor, Roof } from './types';
import { computeWallOutlines } from './wallOutlines';
import { boundsOf, type Bounds } from '../utils/geometry';
import { rotate } from '../utils/vec2';

/**
 * The shape of a roof (Phase 7): a rectangle around the outer wall faces, in the roof's own directions,
 * with its height. Shared by the 3D roof and the solar modules on it.
 */

/** Turn of the roof in the plan (radians, clockwise); 0 = ridge along x or y as stored. */
export const roofTurn = (roof: Roof | undefined): number => ((roof?.angle ?? 0) * Math.PI) / 180;

/**
 * Rectangle around the outer faces of a floor's walls (plan cm), or null without walls.
 * For a turned roof (Roof.angle) the rectangle is measured in the roof's own, turned directions.
 */
export function roofBounds(floor: Floor, roof?: Roof): Bounds | null {
  const turn = roofTurn(roof);
  const points = [...computeWallOutlines(floor.walls).values()].flat();
  return boundsOf(turn === 0 ? points : points.map((p) => rotate(p, -turn)));
}

/** Height of the wall tops the roof sits on, relative to the floor (cm). */
export function roofBase(floor: Floor): number {
  return floor.walls.reduce((max, wall) => Math.max(max, wall.height), 0);
}

/** Thickness of a floor's outer walls (cm). */
export const outerWallThickness = (floor: Floor): number => Math.max(...floor.walls.map((wall) => wall.thickness), 10);

/** Rise of a pitched roof per cm in the plan. */
export const roofTan = (roof: Roof): number => (roof.kind === 'flat' ? 0 : Math.tan((Math.min(Math.max(roof.pitch, 0), 60) * Math.PI) / 180));

/**
 * Height of the roof's underside at the outer face of the eave wall, relative to the floor (cm). Without a knee
 * wall (Roof.knee) the roof sits on the wall tops; with one it comes down into the storey.
 */
export function eaveHeight(floor: Floor, roof: Roof): number {
  const walls = roofBase(floor);
  if (roof.kind === 'flat' || roof.kind === 'hip' || roof.knee === undefined) return walls;
  return Math.min(walls, Math.max(0, roof.knee - outerWallThickness(floor) * roofTan(roof)));
}

/** Direction of the ridge: all four faces of a hip roof are equally steep, so its ridge follows the longer side. */
export const ridgeDirection = (roof: Roof, bounds: Bounds): Roof['ridge'] =>
  roof.kind === 'hip' ? (bounds.maxX - bounds.minX >= bounds.maxY - bounds.minY ? 'x' : 'y') : roof.ridge;

/** Height from the wall tops to the ridge (cm); 0 for flat roofs. */
export function roofRise(roof: Roof, bounds: Bounds): number {
  if (roof.kind === 'flat') return 0;
  const span = roof.ridge === 'x' ? bounds.maxY - bounds.minY : bounds.maxX - bounds.minX;
  if (roof.kind === 'hip') return (Math.min(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) / 2) * roofTan(roof);
  const run = roof.kind === 'gable' ? span / 2 : span;
  return run * roofTan(roof);
}


/** Thickness of the roof (rafters + covering), measured vertically (cm). */
export const ROOF_THICKNESS = 22;
/** Thickness of a flat roof slab and width of its parapet (cm). */
export const FLAT_THICKNESS = 30;
export const PARAPET_WIDTH = 20;
/** Height of the parapet of a flat roof (cm). */
export const PARAPET_HEIGHT = 35;
