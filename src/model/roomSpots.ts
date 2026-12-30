import { createPlacedObject, normalizeRotation } from '../catalog/placement';
import { findCatalogItem } from '../catalog/catalog';
import { boundsOf, pointInPolygon } from '../utils/geometry';
import { rotate } from '../utils/vec2';
import { mountToCeiling } from './mounting';
import type { Floor, PlacedObject, Room } from './types';

/** Recessed spots spread over the ceiling of a room (format 23): even rows along its longest wall. */

const ROW_ID = 'downlight-row';
/** Distance between two rows (cm), and the shortest row worth having. */
const ROW_DISTANCE = 160;
const SHORTEST_ROW = 70;

const isSpot = (object: PlacedObject) => object.catalogId === ROW_ID || object.catalogId === 'downlight';

/** The recessed spots that are in a room already. */
export const spotsInRoom = (floor: Floor, room: Room): PlacedObject[] =>
  floor.objects.filter((object) => isSpot(object) && pointInPolygon(object.position, room.polygon));

/** Rows of spots for a room, each from wall to wall (the row itself keeps half a distance at its ends). */
export function spotRowsFor(floor: Floor, room: Room): PlacedObject[] {
  const item = findCatalogItem(ROW_ID);
  let angle = 0;
  let longest = 0;
  room.polygon.forEach((a, i) => {
    const b = room.polygon[(i + 1) % room.polygon.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > longest + 0.5) [longest, angle] = [length, Math.atan2(b.y - a.y, b.x - a.x)];
  });
  // In the room's own axes the rows run along x
  const polygon = room.polygon.map((p) => rotate(p, -angle));
  const box = boundsOf(polygon);
  if (!box) return [];
  const depth = box.maxY - box.minY;
  const count = Math.max(1, Math.round(depth / ROW_DISTANCE));
  const rows: PlacedObject[] = [];
  for (let i = 0; i < count; i++) {
    const y = box.minY + (depth * (i + 0.5)) / count;
    const cuts = polygon.flatMap((a, k) => {
      const b = polygon[(k + 1) % polygon.length]!;
      return a.y > y !== b.y > y ? [a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)] : [];
    }).sort((p, q) => p - q);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      const width = cuts[k + 1]! - cuts[k]!;
      if (width < SHORTEST_ROW) continue;
      const created = createPlacedObject(item, rotate({ x: (cuts[k]! + cuts[k + 1]!) / 2, y }, angle), normalizeRotation((angle * 180) / Math.PI));
      rows.push(mountToCeiling(floor, { ...created, scale: { ...created.scale, x: Math.round(width) / item.width } }));
    }
  }
  return rows;
}
