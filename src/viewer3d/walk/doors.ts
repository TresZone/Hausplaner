import type { Ray } from 'three';
import { DOOR_OPEN_ANGLE, type DoorLayout, doorLeafFootprint, doorMovesSlowly, doorStartsOpen, isMovingHolderStyle } from '../../catalog/doors';
import { projectOnSegment } from '../../utils/geometry';
import { type Vec2, add, scale } from '../../utils/vec2';
import { type Obstacle, PLAYER, type WalkDoor, doorObstacle } from './physics';

/** Seconds a door needs to open or close completely. */
const SWING_SECONDS = 0.6;
// The spindle retracts the latch before the leaf moves. The same continuous
// path runs backwards on closing, even if the user reverses it mid-swing.
const LATCH = .2;
const ease = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};
/** Garage doors are motor-driven and take their time. */
const GARAGE_SECONDS = 3;
/** How far away (m) a door can be reached to open or close it. */
export const DOOR_REACH = 1.6;
/** A door counts as "in view" within about ±60° of the viewing direction. */
const VIEW_COS = 0.5;

/**
 * How far each door is open. This is not part of the house model (it is not saved and not undone):
 * like the camera, it belongs to the view. Doors start open, as drawn in the plan.
 */
export class DoorStates {
  private readonly doors = new Map<string, { angle: number; target: number }>();
  /** Doors that move slowly (garage doors). */
  private readonly slow = new Set<string>();

  private readonly hinged = new Set<string>();

  private travel(id: string): number {
    return this.doors.get(id)?.angle ?? DOOR_OPEN_ANGLE;
  }

  /** Actual leaf angle, shared by rendering, targeting and collision. */
  angle(id: string): number {
    const travel = this.travel(id);
    return this.hinged.has(id) ? DOOR_OPEN_ANGLE * ease((travel / DOOR_OPEN_ANGLE - LATCH) / (1 - LATCH)) : travel;
  }

  leverAngle(id: string): number {
    if (!this.hinged.has(id)) return 0;
    const t = this.travel(id) / DOOR_OPEN_ANGLE;
    return (Math.PI / 6) * ease(t / LATCH) * (1 - ease((t - .31) / .34));
  }

  ensureHinged(id: string): void {
    this.ensure(id, true);
    this.hinged.add(id);
  }

  /**
   * Sets the starting state of a door that has none yet (doors start open as drawn, garage doors closed).
   * Doors the player already moved keep their state.
   */
  ensure(id: string, open: boolean, slow = false): void {
    this.hinged.delete(id);
    if (slow) this.slow.add(id);
    else this.slow.delete(id);
    if (this.doors.has(id)) return;
    const angle = open ? DOOR_OPEN_ANGLE : 0;
    this.doors.set(id, { angle, target: angle });
  }

  /** True if the door is open or opening. */
  isOpen(id: string): boolean {
    return (this.doors.get(id)?.target ?? DOOR_OPEN_ANGLE) > 0;
  }

  toggle(id: string): void {
    this.set(id, !this.isOpen(id));
  }

  set(id: string, open: boolean): void {
    const angle = this.travel(id);
    this.doors.set(id, { angle, target: open ? DOOR_OPEN_ANGLE : 0 });
  }

  /** True while a door is still moving. */
  get moving(): boolean {
    for (const door of this.doors.values()) if (door.angle !== door.target) return true;
    return false;
  }

  /** Moves the doors towards their target angle; returns true if any of them moved. */
  step(dt: number): boolean {
    let moved = false;
    for (const [id, door] of this.doors) {
      if (door.angle === door.target) continue;
      const speed = (DOOR_OPEN_ANGLE / (this.slow.has(id) ? GARAGE_SECONDS : SWING_SECONDS)) * dt;
      const delta = door.target - door.angle;
      door.angle = Math.abs(delta) <= speed ? door.target : door.angle + Math.sign(delta) * speed;
      moved = true;
    }
    return moved;
  }
}

/** The parts of a door you can point at: the doorway (across the opening) and the leaf, in meters. */
function doorSegments(door: WalkDoor, angle: number): Array<[Vec2, Vec2]> {
  const { layout } = door;
  const half = layout.openingWidth / 2;
  const leaf = doorLeafFootprint(layout, angle);
  const toMeters = (p: Vec2) => scale(p, 0.01);
  return [
    [toMeters(add(layout.center, scale(layout.direction, -half))), toMeters(add(layout.center, scale(layout.direction, half)))],
    [toMeters(leaf[0]), toMeters(leaf[1])],
  ];
}

/**
 * The door the player means: within reach, on the player's floor and in front of them (or right next to
 * them). The nearest such door wins. `yaw` is the viewing direction (0 = towards −y in the plan).
 */
export function targetDoor(
  doors: readonly WalkDoor[],
  states: DoorStates,
  position: Vec2,
  feet: number,
  yaw: number,
): WalkDoor | null {
  const forward = { x: -Math.sin(yaw), y: -Math.cos(yaw) };
  let best: WalkDoor | null = null;
  let bestDistance = Infinity;
  for (const door of doors) {
    if (Math.abs(door.base - feet) > 1) continue;
    // Each part counts on its own: the open leaf next to you must not hide the doorway in front of you
    for (const [a, b] of doorSegments(door, states.angle(door.layout.openingId))) {
      const { point, distance } = projectOnSegment(position, a, b);
      if (distance > DOOR_REACH || distance >= bestDistance) continue;
      if (distance > 0.45) {
        const facing = (forward.x * (point.x - position.x) + forward.y * (point.y - position.y)) / distance;
        if (facing < VIEW_COS) continue;
      }
      best = door;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * How far (m) the view ray gets before it crosses a doorway or a door leaf (Infinity: no door ahead).
 * Whatever lies behind, e.g. a window, is not what the player means.
 */
export function doorAhead(doors: readonly WalkDoor[], states: DoorStates, { origin, direction }: Ray): number {
  let nearest = Infinity;
  for (const door of doors) {
    for (const [a, b] of doorSegments(door, states.angle(door.layout.openingId))) {
      const edge = { x: b.x - a.x, y: b.y - a.y };
      const determinant = edge.x * direction.z - edge.y * direction.x;
      if (Math.abs(determinant) < 1e-9) continue;
      const dx = a.x - origin.x, dy = a.y - origin.z;
      const distance = (edge.x * dy - edge.y * dx) / determinant;
      const along = (direction.x * dy - direction.z * dx) / determinant;
      const height = origin.y + direction.y * distance - door.base;
      if (distance > 0 && along >= 0 && along <= 1 && height >= 0 && height <= door.layout.openingHeight / 100) nearest = Math.min(nearest, distance);
    }
  }
  return nearest;
}

/**
 * Starting state of a door the player has not moved yet: open as drawn, but garage doors and
 * lift-and-slide doors closed; garage doors move slowly.
 */
export function ensureDoorStart(states: DoorStates, layout: DoorLayout): void {
  if (!isMovingHolderStyle(layout.style)) return states.ensureHinged(layout.openingId);
  states.ensure(layout.openingId, doorStartsOpen(layout.style), doorMovesSlowly(layout.style));
}

/** Obstacles of the door leaves near `position` (m), at their current angle (far doors cannot be touched). */
export function nearbyDoorObstacles(doors: readonly WalkDoor[], states: DoorStates, position: Vec2): Obstacle[] {
  const result: Obstacle[] = [];
  for (const door of doors) {
    // Garage doors are wide: measure from their middle with their half width added
    const reach = PLAYER.radius + 2.5 + door.layout.width / 200;
    const dx = door.layout.center.x / 100 - position.x;
    const dy = door.layout.center.y / 100 - position.y;
    if (dx * dx + dy * dy > reach * reach) continue;
    result.push(doorObstacle(door, states.angle(door.layout.openingId)));
  }
  return result;
}
