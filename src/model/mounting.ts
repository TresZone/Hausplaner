import { objectItem } from '../catalog/objectItem';
import { objectSize } from '../catalog/placement';
import { add, rotate, scale } from '../utils/vec2';
import { fitChimney } from './roofSurface';
import { ceilingUnderside } from './stairs';
import type { Floor, PlacedObject } from './types';

/**
 * Things that belong to the ceiling (CatalogItem.mount): lamps and recessed spots hang right below it, a built-in
 * fireplace reaches up to it. Without walls there is no ceiling yet, then they keep their catalog height.
 */
export function mountToCeiling(floor: Floor, object: PlacedObject): PlacedObject {
  const item = objectItem(object);
  if (item.mount === 'chimney') return fitChimney(floor, object);
  if (!item.mount || floor.walls.length === 0) return object;
  const ceiling = ceilingUnderside(floor);
  if (item.mount === 'full') {
    return { ...object, elevation: 0, scale: { ...object.scale, z: ceiling / item.height } };
  }
  return { ...object, elevation: Math.max(0, ceiling - item.height * object.scale.z) };
}

/** Center of an object that keeps its back where it is while its depth changes to `depth` (cm). */
export function keepBack(object: PlacedObject, depth: number): PlacedObject['position'] {
  const front = rotate({ x: 0, y: 1 }, (object.rotation * Math.PI) / 180);
  return add(object.position, scale(front, (depth - objectSize(object).depth) / 2));
}
