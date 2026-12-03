import { distance, nearlyEqual } from '../utils/vec2';
import type { Floor, Id, Project, Vec2, Wall } from './types';

/** Two wall end points closer than this (cm) count as connected. */
export const JOINT_TOLERANCE = 0.5;

export function findFloor(project: Project, floorId: Id): Floor | undefined {
  return project.floors.find((floor) => floor.id === floorId);
}

export function findWall(floor: Floor, wallId: Id): Wall | undefined {
  return floor.walls.find((wall) => wall.id === wallId);
}

export const wallLength = (wall: Wall): number => distance(wall.start, wall.end);

export const samePoint = (a: Vec2, b: Vec2): boolean => nearlyEqual(a, b, JOINT_TOLERANCE);

/** All distinct wall end points of a floor. */
export function wallEndpoints(walls: readonly Wall[]): Vec2[] {
  const points: Vec2[] = [];
  for (const wall of walls) {
    for (const p of [wall.start, wall.end]) {
      if (!points.some((q) => samePoint(p, q))) points.push(p);
    }
  }
  return points;
}
