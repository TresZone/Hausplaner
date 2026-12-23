import type { Wall } from './types';

/** Height of a sloped surface over the plan: a·x + b·y + c (cm, relative to the floor). */
export interface Plane {
  readonly a: number;
  readonly b: number;
  readonly c: number;
}

export const planeAt = (plane: Plane, p: { readonly x: number; readonly y: number }): number => plane.a * p.x + plane.b * p.y + plane.c;

/**
 * Wall of a dormer (model/attic.ts). It exists only in the house as built for the 3D view, never in the project:
 * it stands on the slope instead of the floor, and one side is outside although the room lies around it.
 */
export interface RoofWall extends Wall {
  /** Lowest point of the wall above the floor (cm). */
  readonly bottom: number;
  /** The wall starts where it comes out of this slope. */
  readonly above: Plane;
  readonly outer: 'left' | 'right';
}

export const roofWall = (wall: Wall): RoofWall | null => ('above' in wall ? (wall as RoofWall) : null);
/** Side of a wall that is outside although a room lies there (dormers); undefined for ordinary walls. */
export const outerSide = (wall: Wall): 'left' | 'right' | undefined => roofWall(wall)?.outer;
