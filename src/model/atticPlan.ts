import { objectItem } from '../catalog/objectItem';
import { objectCorners } from '../catalog/placement';
import type { Vec2 } from '../utils/vec2';
import { atticShape, ceilingAt, hasAtticRooms, heightLines, isRoofElement, livingArea, roofSlopes, upAtHeight } from './attic';
import { voidArea } from './platforms';
import { roomAreaSquareMeters } from './rooms';
import type { Floor, Id, PlacedObject } from './types';

/**
 * What the plan and the panels show of an attic floor (format 20): the lines where the slopes are 1 m and 2 m high,
 * the ridge and the living area, of which only the higher parts of the rooms count.
 */
export interface AtticPlan {
  readonly lines: readonly { readonly height: 100 | 200; readonly segments: readonly (readonly [Vec2, Vec2])[] }[];
  readonly ridge: readonly [Vec2, Vec2] | null;
  /** Living area of each room (m²), as the German Wohnflächenverordnung counts it. */
  readonly living: ReadonlyMap<Id, number>;
}

const plans = new WeakMap<Floor, { plan: AtticPlan | null }>();

/** null on floors without slopes or open voids in their rooms. */
export function atticPlan(floor: Floor): AtticPlan | null {
  let entry = plans.get(floor);
  if (!entry) {
    entry = { plan: build(floor) };
    plans.set(floor, entry);
  }
  return entry.plan;
}

function build(floor: Floor): AtticPlan | null {
  const attic = hasAtticRooms(floor) ? atticShape(floor) : null;
  const voids = new Map(floor.rooms.map((room) => [room.id, voidArea(floor, room.polygon) / 10000]));
  if (!attic) {
    // Without slopes only an open void takes something off the living area
    if (![...voids.values()].some((area) => area > 0)) return null;
    return { lines: [], ridge: null, living: new Map(floor.rooms.map((room) => [room.id, Math.max(0, roomAreaSquareMeters(room) - voids.get(room.id)!)])) };
  }
  const slope = roofSlopes(floor)[0]!;
  const segments = (height: number) => floor.rooms.flatMap((room) => heightLines(attic, room.polygon, height));
  // The ridge is only seen in rooms that are open up to it
  const ridge = attic.open && slope.roof.kind === 'gable' && upAtHeight(slope, 0) < slope.run
    ? [slope.at(slope.start + slope.wall, slope.run), slope.at(slope.end - slope.wall, slope.run)] as const
    : null;
  return {
    lines: ([100, 200] as const).map((height) => ({ height, segments: segments(height) })),
    ridge,
    living: new Map(floor.rooms.map((room) => [room.id, Math.max(0, livingArea(attic, room.polygon) / 10000 - voids.get(room.id)!)])),
  };
}

/** Living area of a floor (m²): the net area of its rooms, less what lies under low slopes. */
export function floorLivingArea(floor: Floor): number {
  const plan = atticPlan(floor);
  return floor.rooms.reduce((sum, room) => sum + (plan?.living.get(room.id) ?? roomAreaSquareMeters(room)), 0);
}

/** Free height (cm) over a piece of furniture that is too high for the slope above it; null when it fits. */
export function tooHighForSlope(floor: Floor, object: PlacedObject): number | null {
  if (!hasAtticRooms(floor) || isRoofElement(object)) return null;
  const item = objectItem(object);
  // A chimney goes through the roof on purpose
  if (item.stair || item.mount === 'chimney') return null;
  const attic = atticShape(floor);
  if (!attic) return null;
  const free = Math.min(...objectCorners(object).map((p) => ceilingAt(attic, p)));
  return object.elevation + item.height * object.scale.z > free + 2 && free < attic.ceiling - 1 ? Math.max(0, Math.round(free)) : null;
}
