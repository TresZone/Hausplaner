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

/** Height from the wall tops to the ridge (cm); 0 for flat roofs. */
export function roofRise(roof: Roof, bounds: Bounds): number {
  if (roof.kind === 'flat') return 0;
  const span = roof.ridge === 'x' ? bounds.maxY - bounds.minY : bounds.maxX - bounds.minX;
  const run = roof.kind === 'gable' ? span / 2 : span;
  return run * Math.tan((Math.min(Math.max(roof.pitch, 0), 60) * Math.PI) / 180);
}


/** Thickness of the roof (rafters + covering), measured vertically (cm). */
export const ROOF_THICKNESS = 22;
/** Thickness of a flat roof slab and width of its parapet (cm). */
export const FLAT_THICKNESS = 30;
export const PARAPET_WIDTH = 20;
/** Height of the parapet of a flat roof (cm). */
export const PARAPET_HEIGHT = 35;
