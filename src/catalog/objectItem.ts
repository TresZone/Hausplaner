import type { PlacedObject } from '../model/types';
import { findCatalogItem } from './catalog';
import { isPlaceholderId } from './items/placeholder';
import { CUSTOM_STAIR_ID, customStairItem } from './stairs';
import type { CatalogItem, Part, StairRailPoint } from './types';

/**
 * The catalog item a placed object is drawn and built from (format 7). Mostly this is simply the catalog
 * entry, but some objects carry their own variant:
 * - a stair made to measure is generated from its dimensions (PlacedObject.stair),
 * - a placeholder takes its own color,
 * - a mirrored object (e.g. a corner sofa) gets every part mirrored left–right.
 * Variants get their own id, so 3D models are still built once and shared by all objects that look the same.
 */
export function objectItem(object: Pick<PlacedObject, 'catalogId' | 'mirrored' | 'color' | 'stair'>): CatalogItem {
  let item = object.catalogId === CUSTOM_STAIR_ID ? customStairItem(object.stair) : findCatalogItem(object.catalogId);
  if (object.color && isPlaceholderId(object.catalogId)) item = recolored(item, object.color);
  if (object.mirrored) item = mirroredItem(item);
  return item;
}

const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
export const isHexColor = (value: unknown): value is string => typeof value === 'string' && COLOR_PATTERN.test(value);

const recoloredCache = new Map<string, CatalogItem>();

function recolored(item: CatalogItem, color: string): CatalogItem {
  if (!isHexColor(color)) return item;
  const id = `${item.id}#${color.toLowerCase()}`;
  let result = recoloredCache.get(id);
  if (!result) {
    result = { ...item, id, parts: item.parts.map((part) => ({ ...part, color })) };
    recoloredCache.set(id, result);
  }
  return result;
}

const mirrorCache = new WeakMap<CatalogItem, CatalogItem>();

/** The item mirrored left–right (x → −x): parts, lamp, stairwell and railings. */
export function mirroredItem(item: CatalogItem): CatalogItem {
  let result = mirrorCache.get(item);
  if (!result) {
    const flipRail = (point: StairRailPoint): StairRailPoint => ({ ...point, x: -point.x });
    result = {
      ...item,
      id: `${item.id}|mirrored`,
      parts: item.parts.map(mirrorPart),
      ...(item.light ? { light: { ...item.light, x: -item.light.x } } : {}),
      ...(item.stair
        ? {
            stair: {
              // Mirroring reverses the corner order; keep every piece in its original turning direction
              cutouts: item.stair.cutouts.map((piece) => piece.map((p) => ({ x: -p.x, y: p.y })).reverse()),
              railingSides: item.stair.railingSides.map((side) => side.map(flipRail)),
            },
          }
        : {}),
    };
    mirrorCache.set(item, result);
  }
  return result;
}

function mirrorPart(part: Part): Part {
  return {
    ...part,
    x: -part.x,
    ...(part.rotation ? { rotation: -part.rotation } : {}),
    // Prism corners are clockwise: mirrored they would run the other way, so the order is reversed too
    ...(part.corners ? { corners: part.corners.map((corner) => ({ ...corner, x: -corner.x })).reverse() } : {}),
  };
}
