import type { Opening, Wall } from '../model/types';
import { type Vec2, add, dot, normalize, perp, scale, sub } from '../utils/vec2';

/** World-space frame of an opening, used for drawing and picking. */
export interface OpeningFrame {
  readonly center: Vec2;
  /** Unit vector along the wall (start -> end). */
  readonly direction: Vec2;
  /** Unit vector across the wall (+ = wall's left side). */
  readonly normal: Vec2;
  readonly halfWidth: number;
  readonly halfThickness: number;
  /** Jambs on the center line: `a` towards the wall start, `b` towards the wall end. */
  readonly a: Vec2;
  readonly b: Vec2;
}

export function openingFrame(wall: Wall, opening: Pick<Opening, 'offset' | 'width'>): OpeningFrame {
  const direction = normalize(sub(wall.end, wall.start));
  const normal = perp(direction);
  const center = add(wall.start, scale(direction, opening.offset));
  const halfWidth = opening.width / 2;
  return {
    center,
    direction,
    normal,
    halfWidth,
    halfThickness: wall.thickness / 2,
    a: add(center, scale(direction, -halfWidth)),
    b: add(center, scale(direction, halfWidth)),
  };
}

/** True if `p` lies on the opening (inside the wall thickness plus `tolerance`). */
export function hitsOpening(frame: OpeningFrame, p: Vec2, tolerance: number): boolean {
  const local = sub(p, frame.center);
  return (
    Math.abs(dot(local, frame.direction)) <= frame.halfWidth + tolerance * 0.5 &&
    Math.abs(dot(local, frame.normal)) <= frame.halfThickness + tolerance
  );
}

/** Door leaf geometry: hinge on the wall face, leaf drawn opened by 90°. */
export function doorLeaf(frame: OpeningFrame, opening: Opening): { hinge: Vec2; leafEnd: Vec2; closedEnd: Vec2 } {
  const side = opening.swingFlipped ? -1 : 1;
  const faceOffset = scale(frame.normal, side * frame.halfThickness);
  const hingeJamb = opening.hingeFlipped ? frame.b : frame.a;
  const otherJamb = opening.hingeFlipped ? frame.a : frame.b;
  const hinge = add(hingeJamb, faceOffset);
  return {
    hinge,
    leafEnd: add(hinge, scale(frame.normal, side * opening.width)),
    closedEnd: add(otherJamb, faceOffset),
  };
}
