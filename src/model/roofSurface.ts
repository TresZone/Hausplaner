import { objectItem } from '../catalog/objectItem';
import type { Vec2 } from '../utils/vec2';
import { floorRoofSite } from './buildingParts';
import { PARAPET_HEIGHT } from './roofShape';
import { faceAxes, faceHeight, facePoint, roofFaces } from './solar';
import { ceilingUnderside } from './stairs';
import type { Floor, PlacedObject } from './types';

/** Heights on top of a roof, and the chimney that stands through it (format 23). */

/** Top of the covering over a point of the plan, relative to the floor (cm); null without a roof. */
export function roofSurface(floor: Floor, p: Vec2): { readonly height: number; readonly highest: number } | null {
  const roof = floor.roof;
  const site = roof && floorRoofSite(floor, roof);
  if (!roof || !site) return null;
  const faces = roofFaces(floor, roof, site);
  if (faces.length === 0) return null;
  let height = Infinity;
  let highest = -Infinity;
  for (const face of faces) {
    const low = facePoint(face, (face.l0 + face.l1) / 2, 0);
    const { up } = faceAxes(face);
    const run = (p.x - low.x) * up.x + (p.y - low.y) * up.y;
    height = Math.min(height, faceHeight(face, run / Math.cos((face.tilt * Math.PI) / 180)));
    highest = Math.max(highest, faceHeight(face, face.slopeLength));
  }
  return roof.kind === 'flat' && roof.overhang < 5 ? { height, highest: highest + PARAPET_HEIGHT } : { height, highest };
}

/** A chimney ends 40 cm above the ridge, or 1 m above the roof around it where that is lower (cm). */
const ABOVE_RIDGE = 40;
const ABOVE_SURFACE = 100;

/**
 * Height of a chimney: on the top floor through the roof, on the floors below up to the next floor. It follows
 * every change of the roof, so nobody has to work it out.
 */
export function fitChimney(floor: Floor, object: PlacedObject): PlacedObject {
  const item = objectItem(object);
  if (item.mount !== 'chimney') return object;
  const surface = roofSurface(floor, object.position);
  const top = surface ? Math.min(surface.highest + ABOVE_RIDGE, surface.height + ABOVE_SURFACE) : Math.max(floor.height, ceilingUnderside(floor));
  const z = Math.round((Math.max(top, 100) / item.height) * 1e4) / 1e4;
  return object.elevation === 0 && Math.abs(object.scale.z - z) < 2e-4 ? object : { ...object, elevation: 0, scale: { ...object.scale, z } };
}
