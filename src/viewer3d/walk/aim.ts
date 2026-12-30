import { projectOnSegment } from '../../utils/geometry';
import type { Vec2 } from '../../utils/vec2';

/**
 * What somebody means who stands somewhere and looks somewhere. Doors, tables and seats count when they are within
 * reach and really in front of the eyes, not merely nearby: next to a door there can be switches, a window or a grill.
 */

/** Something wide is meant up to this angle beside it. */
export const AIM_ANGLE = (24 * Math.PI) / 180;
/** Closer than this (m) one stands right next to it and hardly looks at it straight. */
const BESIDE = 0.45;
const BESIDE_ANGLE = (65 * Math.PI) / 180;

export interface Aim {
  /** To the nearest point (m). */
  readonly distance: number;
  /** Between the view and the nearest edge (radians); 0: one looks at it. */
  readonly angle: number;
}

/** Heading of the view on the ground plane: yaw 0 looks towards −y in the plan. */
export const heading = (yaw: number): Vec2 => ({ x: -Math.sin(yaw), y: -Math.cos(yaw) });

/** Angle between two directions on the ground plane, without sign. */
function between(forward: Vec2, to: Vec2): number {
  const length = Math.hypot(to.x, to.y);
  if (length < 1e-6) return 0;
  return Math.acos(Math.min(1, Math.max(-1, (forward.x * to.x + forward.y * to.y) / length)));
}

/** How somebody at `position` looks at the line from `a` to `b` (all in plan meters). */
export function aimAtLine(position: Vec2, yaw: number, a: Vec2, b: Vec2): Aim {
  const forward = heading(yaw);
  const { point, distance } = projectOnSegment(position, a, b);
  const edge = { x: b.x - a.x, y: b.y - a.y };
  const cross = edge.x * forward.y - edge.y * forward.x;
  if (Math.abs(cross) > 1e-9) {
    const from = { x: a.x - position.x, y: a.y - position.y };
    const ahead = (edge.x * from.y - edge.y * from.x) / cross;
    const along = (forward.x * from.y - forward.y * from.x) / cross;
    if (ahead > 1e-6 && along >= 0 && along <= 1) return { distance, angle: 0 };
  }
  const angle = Math.min(...[point, a, b].map((p) => between(forward, { x: p.x - position.x, y: p.y - position.y })));
  // On the line itself, e.g. in a doorway: what counts is where the rest of it is
  if (distance < 1e-6) return { distance, angle: Math.min(...[a, b].map((p) => between(forward, { x: p.x - position.x, y: p.y - position.y }))) };
  return { distance, angle };
}

/** Whether something within `reach` (m) is meant. */
export const isMeant = ({ distance, angle }: Aim, reach: number): boolean =>
  distance <= reach && angle <= (distance < BESIDE ? BESIDE_ANGLE : AIM_ANGLE);

/** Of several the one that is looked at best and nearest (smaller is better). */
export const aimScore = ({ distance, angle }: Aim): number => distance + angle * 1.5;
