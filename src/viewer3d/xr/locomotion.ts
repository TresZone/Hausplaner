import { pointInPolygon } from '../../utils/geometry';
import type { Vec2 } from '../../utils/vec2';
import { type GroundHeight, type Obstacle, PLAYER, isFree } from '../walk/physics';

/**
 * Moving in VR, without three.js: the headset reports the head relative to the play area (the "rig").
 * Walking, turning and teleporting move and turn the rig; the head moves with it. All in meters, world
 * coordinates (plan x = world x, plan y = world z, y = up).
 */

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Where the play area is in the house: its floor point and its turn around the vertical axis (radians). */
export interface RigPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

/** One snap turn: 30°, a common comfortable step. */
export const SNAP_TURN = Math.PI / 6;

/** A point of the play area (e.g. the head) in the world. Same rotation as three.js' rotation.y. */
export function rigToWorld(rig: RigPose, local: Vec3): Vec3 {
  const cos = Math.cos(rig.yaw);
  const sin = Math.sin(rig.yaw);
  return { x: rig.x + cos * local.x + sin * local.z, y: rig.y + local.y, z: rig.z - sin * local.x + cos * local.z };
}

/** A direction of the play area in the world (no move, only the turn). */
export function rigDirectionToWorld(rig: RigPose, local: Vec3): Vec3 {
  return rigToWorld({ x: 0, y: 0, z: 0, yaw: rig.yaw }, local);
}

/** Moves the play area so that the head (`headLocal`) is above `target` (plan meters); the height stays. */
export function placeHeadAt(rig: RigPose, headLocal: Vec3, target: Vec2): RigPose {
  const head = rigToWorld(rig, headLocal);
  return { ...rig, x: rig.x + target.x - head.x, z: rig.z + target.y - head.z };
}

/** Turns the play area by `angle` (radians, positive = to the left) around the head, so the head stays put. */
export function turnAroundHead(rig: RigPose, headLocal: Vec3, angle: number): RigPose {
  const head = rigToWorld(rig, headLocal);
  const turned = { ...rig, yaw: rig.yaw + angle };
  return placeHeadAt(turned, headLocal, { x: head.x, y: head.z });
}

/**
 * Heading of the head on the ground (radians, like WalkMode: 0 = looking towards −z, positive = turned left),
 * from the head's orientation in the play area (quaternion) and the play area's turn.
 */
export function headHeading(rig: RigPose, orientation: { x: number; y: number; z: number; w: number }): number {
  const { x, y, z, w } = orientation;
  // Forward (−z) turned by the quaternion, projected onto the ground
  const fx = -(2 * (x * z + w * y));
  const fz = -(1 - 2 * (x * x + y * y));
  return Math.atan2(-fx, -fz) + rig.yaw;
}

/** Walking direction on the plan from the stick (x = right, y = forward) and the heading. */
export function moveDirection(stick: Vec2, heading: number): Vec2 {
  const forward = { x: -Math.sin(heading), y: -Math.cos(heading) };
  const right = { x: Math.cos(heading), y: -Math.sin(heading) };
  const direction = { x: forward.x * stick.y + right.x * stick.x, y: forward.y * stick.y + right.y * stick.x };
  const length = Math.hypot(direction.x, direction.y);
  return length > 1 ? { x: direction.x / length, y: direction.y / length } : direction;
}

// ---------------------------------------------------------------- sitting

/**
 * Real head height (m) counted at least when sitting down: a player who happens to crouch while pressing
 * the trigger does not end up floating above the seat once they straighten up.
 */
const MIN_SITTING_HEAD = 0.9;

/** Where a seat puts the head: plan position (m), view direction (like WalkMode) and eye height (m, world). */
export interface SeatView {
  readonly position: Vec2;
  readonly yaw: number;
  readonly eyeHeight: number;
}

/**
 * Sitting down in VR without crouching for real: turns the play area so the head looks the seat's way,
 * moves it so the head is above the seat and lowers it so the real head height becomes the seated eye
 * height. The headset keeps moving the head inside it, so leaning and crouching still work.
 */
export function seatedRig(rig: RigPose, headLocal: Vec3, orientation: { x: number; y: number; z: number; w: number }, seat: SeatView): RigPose {
  const heading = headHeading({ ...rig, yaw: 0 }, orientation);
  const turned = placeHeadAt({ ...rig, yaw: seat.yaw - heading }, headLocal, seat.position);
  return { ...turned, y: seat.eyeHeight - Math.max(headLocal.y, MIN_SITTING_HEAD) };
}

// ---------------------------------------------------------------- teleport

/** Launch speed (m/s) and gravity of the teleport arc: about 7 m far when aimed at 45° from hand height. */
const ARC_SPEED = 7;
const ARC_GRAVITY = 9.8;
const ARC_STEP = 0.025;
const ARC_POINTS = 120;
/** A teleport target must be at least this far away (m), otherwise a slight push of the stick would jump. */
const MIN_TELEPORT = 0.3;

/** The thrown arc from the controller (world coordinates), until it is far below the ground. */
export function teleportArc(origin: Vec3, direction: Vec3): Vec3[] {
  const length = Math.hypot(direction.x, direction.y, direction.z) || 1;
  const v = { x: (direction.x / length) * ARC_SPEED, y: (direction.y / length) * ARC_SPEED, z: (direction.z / length) * ARC_SPEED };
  const points: Vec3[] = [];
  for (let i = 0; i < ARC_POINTS; i++) {
    const t = i * ARC_STEP;
    const point = { x: origin.x + v.x * t, y: origin.y + v.y * t - 0.5 * ARC_GRAVITY * t * t, z: origin.z + v.z * t };
    points.push(point);
    if (point.y < origin.y - 20) break;
  }
  return points;
}

export interface TeleportTarget {
  /** The arc up to where it ends (for drawing). */
  readonly path: readonly Vec3[];
  /** Where it lands: plan position and floor height, or null if it hits a wall or nothing. */
  readonly landing: Vec3 | null;
  /** True if the player may stand there (free, not too close). */
  readonly valid: boolean;
}

/**
 * Follows the arc until it reaches a floor, a stair step, the garden or a wall, using the same world as the
 * walking physics: you can only land where you could also stand.
 */
export function findTeleportTarget(
  arc: readonly Vec3[],
  ground: GroundHeight,
  obstacles: readonly Obstacle[],
  from: Vec2,
): TeleportTarget {
  const path: Vec3[] = [];
  for (const point of arc) {
    const plan = { x: point.x, y: point.z };
    const floor = ground(plan, point.y);
    if (point.y <= floor) {
      const landing = { x: point.x, y: floor, z: point.z };
      path.push(landing);
      const far = Math.hypot(plan.x - from.x, plan.y - from.y) >= MIN_TELEPORT;
      return { path, landing, valid: far && isFree(plan, obstacles, floor) };
    }
    // Walls, doors and furniture stop the arc (their top counts as ground just above, see above)
    if (obstacles.some((o) => point.y > o.bottom && point.y < o.top && pointInPolygon(plan, o.polygon))) {
      path.push(point);
      return { path, landing: null, valid: false };
    }
    path.push(point);
  }
  return { path, landing: null, valid: false };
}

/** Eye height used before the headset reports a real one (m). */
export const DEFAULT_EYE_HEIGHT = PLAYER.eyeHeight;
