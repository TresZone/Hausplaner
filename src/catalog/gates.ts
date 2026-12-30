import type { PlacedObject } from '../model/types';
import { degToRad } from '../utils/math';
import { type Vec2, add, rotate, scale } from '../utils/vec2';
import { findCatalogItem } from './catalog';
import type { DoorLayout } from './doors';
import type { CatalogItem, FitSize } from './types';

/**
 * Gates in the garden open like the doors of the house. Each leaf becomes a door layout in the plan, so the 3D view,
 * aiming and collision treat it like any other door leaf. Both leaves of a wide gate share the id of the object:
 * they open together.
 */

/** Real size of an object, in the whole centimeters its parts are built for. */
export const objectFitSize = ({ scale: s }: PlacedObject, item: CatalogItem): FitSize => ({
  width: Math.max(1, Math.round(item.width * s.x)),
  depth: Math.max(1, Math.round(item.depth * s.y)),
  height: Math.max(1, Math.round(item.height * s.z)),
});

/** The leaves of a gate as doors in the plan; none for everything else. */
export function gateLayouts(object: PlacedObject): DoorLayout[] {
  const item = findCatalogItem(object.catalogId);
  if (!item.leaves) return [];
  const size = objectFitSize(object, item);
  const angle = degToRad(object.rotation);
  const mirror = object.mirrored ? -1 : 1;
  const turned = (x: number, y: number): Vec2 => rotate({ x, y }, angle);
  return item.leaves(size).map(({ hinge, to, width, thickness, bottom, height }): DoorLayout => {
    const x = hinge * mirror;
    const closed = turned(to * mirror, 0);
    return {
      openingId: object.id,
      name: item.name,
      startsClosed: true,
      style: 'flat',
      finish: 'anthracite',
      center: add(add(object.position, turned(x, 0)), scale(closed, width / 2)),
      direction: turned(1, 0),
      hinge: add(object.position, turned(x, -thickness / 2)),
      closed,
      swing: turned(0, -1),
      width,
      height,
      thickness,
      bottom,
      outside: 0,
      wallThickness: size.depth,
      wallHeight: size.height,
      openingWidth: width,
      openingHeight: bottom + height,
    };
  });
}
