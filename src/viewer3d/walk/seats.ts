import { objectItem } from '../../catalog/objectItem';
import { localToPlan } from '../../catalog/placement';
import type { Project } from '../../model/types';
import type { Vec2 } from '../../utils/vec2';

/**
 * Sitting down while walking: chairs, sofas, armchairs and benches offer seats (CatalogItem.seats).
 * The player looks at a seat within reach and sits down with F, a click or the seat button; any movement
 * gets them up again at the spot where they stood.
 */

/** A place to sit in walk coordinates (meters, absolute heights). */
export interface WalkSeat {
  readonly objectId: string;
  /** Plan position of the seat (m). */
  readonly position: Vec2;
  /** Height of the seat surface above the ground (m). */
  readonly height: number;
  /** View direction when sitting (camera yaw, radians; 0 looks towards −plan y). */
  readonly yaw: number;
}

/** Eye height above the seat surface when sitting (m). */
export const SEATED_EYE_HEIGHT = 0.75;
/** Seats this far away (m, from the player's middle) can be chosen. */
export const SEAT_REACH = 1.5;
/** Seats must lie within this angle of the view (cosine of 55°) unless the player stands right in front of them. */
const SEAT_VIEW_COS = Math.cos((55 * Math.PI) / 180);

/** All seats of the house. */
export function buildSeats(project: Project): WalkSeat[] {
  const seats: WalkSeat[] = [];
  for (const floor of project.floors) {
    for (const object of floor.objects) {
      const item = objectItem(object);
      if (!item.seats) continue;
      for (const seat of item.seats) {
        const plan = localToPlan(object, seat);
        const turn = ((object.rotation + (seat.facing ?? 0)) * Math.PI) / 180;
        seats.push({
          objectId: object.id,
          position: { x: plan.x / 100, y: plan.y / 100 },
          height: (floor.elevation + object.elevation + seat.z * object.scale.z) / 100,
          yaw: normalizeYaw(Math.PI - turn),
        });
      }
    }
  }
  return seats;
}

const normalizeYaw = (yaw: number): number => Math.atan2(Math.sin(yaw), Math.cos(yaw));

/** The seat the player looks at within reach, on their own level (null if none). */
export function targetSeat(seats: readonly WalkSeat[], position: Vec2, feet: number, yaw: number): WalkSeat | null {
  const forward = { x: -Math.sin(yaw), y: -Math.cos(yaw) };
  let best: WalkSeat | null = null;
  let bestScore = Infinity;
  for (const seat of seats) {
    // Seats from the floor up to a bar stool, not those of the floor above or below
    const above = seat.height - feet;
    if (above < 0.1 || above > 1.1) continue;
    const dx = seat.position.x - position.x;
    const dy = seat.position.y - position.y;
    const distance = Math.hypot(dx, dy);
    if (distance > SEAT_REACH) continue;
    const facing = distance > 1e-6 ? (forward.x * dx + forward.y * dy) / distance : 1;
    if (distance > 0.5 && facing < SEAT_VIEW_COS) continue;
    // Prefer what is straight ahead over what is merely close
    const score = distance * (2 - facing);
    if (score < bestScore) {
      best = seat;
      bestScore = score;
    }
  }
  return best;
}
