import { pointInPolygon } from '../utils/geometry';
import { add, normalize, perp, scale, sub } from '../utils/vec2';
import { outerSide } from './roofWall';
import type { Room, Wall } from './types';

export type WallSide = 'left' | 'right';

/** Room on each side of a wall (null = outside, the side belongs to the facade). */
export interface WallSideRooms {
  readonly left: Room | null;
  readonly right: Room | null;
}

/**
 * Finds the rooms next to a wall by testing points just beside the wall surface.
 * "left" is the wall's +normal side (normal = direction rotated by +90°), like Wall.materialLeftId.
 */
export function wallSideRooms(wall: Wall, rooms: readonly Room[]): WallSideRooms {
  const delta = sub(wall.end, wall.start);
  if (Math.hypot(delta.x, delta.y) < 1e-6) return { left: null, right: null };
  const normal = perp(normalize(delta));
  const offset = wall.thickness / 2 + 4;
  const find = (side: 1 | -1): Room | null => {
    for (const t of [0.5, 0.25, 0.75, 0.1, 0.9]) {
      const point = add(add(wall.start, scale(delta, t)), scale(normal, side * offset));
      const room = rooms.find((candidate) => pointInPolygon(point, candidate.polygon));
      if (room) return room;
    }
    return null;
  };
  // Dormers stand inside a room: one side is outside all the same
  const outer = outerSide(wall);
  return { left: outer === 'left' ? null : find(1), right: outer === 'right' ? null : find(-1) };
}
