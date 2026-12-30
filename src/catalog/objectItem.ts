import type { OpenSides, PlacedObject } from '../model/types';
import { box,C } from './parts';
import { floating, hoverHeight } from './accents';
import { designItem } from './design';
import { findCatalogItem } from './catalog';
import { HOUSE_NUMBER_ID, houseNumberItem, houseNumberText } from './items/exterior';
import { isPlaceholderId } from './items/placeholder';
import { CUSTOM_STAIR_ID, customStairItem } from './stairs';
import type { CatalogItem, Part, StairRailPoint } from './types';

type ItemSource = Pick<PlacedObject, 'catalogId' | 'mirrored' | 'label' | 'color' | 'stair' | 'openSides' | 'folded' | 'design' | 'indirect'> & { readonly scale?: PlacedObject['scale']; readonly shorterCord?: number };

/** An object as it hangs in the 3D view: derived from the plan, never saved (see accentLines.ts). */
export interface HungObject extends PlacedObject {
  /** Pendant lamps below a suspended ceiling: shortens the cord (catalog cm); the shade stays where it is. */
  readonly shorterCord?: number;
}

/**
 * The catalog item a placed object is drawn and built from (format 7). Mostly this is simply the catalog
 * entry, but some objects carry their own variant:
 * - a stair made to measure is generated from its dimensions (PlacedObject.stair),
 * - a placeholder takes its own color, a house number (format 23) its own digits,
 * - an item that adapts to its size (hedge, open shelf, flush kitchen island) is rebuilt for the real size,
 * - an open shelf without one or both side panels (format 16) is rebuilt without them,
 * - a folded folding table (format 17) is rebuilt in its folded state,
 * - a furniture design (format 18) applies surfaces and profiles to the resulting model,
 * - an illuminated floating bed (format 19) has a recessed pedestal,
 * - a pendant lamp below a suspended ceiling has a shorter cord,
 * - a mirrored object (e.g. a corner sofa) gets every part mirrored left–right.
 * Variants get their own id, so 3D models are still built once and shared by all objects that look the same.
 */
export function objectItem(object: ItemSource): CatalogItem {
  let item = object.catalogId === CUSTOM_STAIR_ID ? customStairItem(object.stair) : findCatalogItem(object.catalogId);
  const open = item.openSides ? object.openSides : undefined;
  const folded = !!item.foldable && !!object.folded;
  if (item.fit && (object.scale || open || folded)) {
    // Left and right as seen from the front: on a mirrored object they are swapped before mirroring
    const sides = open && object.mirrored && open !== 'both' ? (open === 'left' ? 'right' : 'left') : open;
    item = fittedVariant(item, object.scale ?? { x: 1, y: 1, z: 1 }, sides, folded);
  }
  if (object.color && isPlaceholderId(object.catalogId)) item = recolored(item, object.color);
  // A mirrored number would be unreadable
  if (object.catalogId === HOUSE_NUMBER_ID) item = houseNumber(item, object.label);
  else if (object.mirrored && !item.device) item = mirroredItem(item);
  if (object.shorterCord) item = withShorterCord(item, object.shorterCord);
  if (floating(object)) {
    const parts = item.parts
      .filter((p) => !(p.z === 0 && p.h <= 10 && p.w < 10 && p.d < 10))
      .map((p) => (p.z <= 10 && p.d > 100 ? { ...p, z: hoverHeight, h: p.z + p.h - hoverHeight } : p));
    // Recessed load-bearing pedestal. Mattress, seats and headboard stay put.
    parts.push(
      box(0, 0, 0, item.width * 0.56, item.depth * 0.66, hoverHeight, C.blackMetal, { zone: 'fixed', hideInPlan: true }),
    );
    item = { ...item, id: item.id + '|floating', parts };
  }
  return designItem(item, object.design);
}

const numberCache = new Map<string, CatalogItem>();

function houseNumber(item: CatalogItem, label: string | undefined): CatalogItem {
  const text = houseNumberText(label);
  let result = numberCache.get(text);
  if (!result) numberCache.set(text, (result = houseNumberItem(item, text)));
  return result;
}

function withShorterCord(item: CatalogItem, by: number): CatalogItem {
  return { ...item, id: `${item.id}|cord=${by}`, height: item.height - by, shorterCord: by };
}

/**
 * A part of a pendant lamp whose cord is shorter (see CatalogItem.shorterCord): the canopy comes down with the
 * ceiling, the cord ends at it and the shade keeps its place. Works for every model of the lamp.
 */
export function cordPart<T extends Part>(item: CatalogItem, part: T): T {
  const by = item.shorterCord;
  if (!by) return part;
  const canopy = (item.height + by) * 0.9;
  if (part.z >= canopy) return { ...part, z: part.z - by };
  return part.z + part.h > canopy ? { ...part, h: part.h - by } : part;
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

const fittedCache = new Map<string, CatalogItem>();
const FITTED_CACHE_LIMIT = 400;

/**
 * The item rebuilt for the object's real size. Its parts are built in real cm and then divided by the
 * object's scale, so every user of the item (3D model, plan symbol, walking) scales them back to exactly
 * the built size. The item keeps its catalog width, depth and height for the same reason.
 * Folding items: the hinges of the open parts (Part.fold) stay in real cm, for the 3D view (furniture.ts).
 */
export function fittedVariant(item: CatalogItem, scale: PlacedObject['scale'], openSides?: OpenSides, folded = false): CatalogItem {
  const fit = item.fit;
  if (!fit) return item;
  const width = Math.max(1, Math.round(item.width * scale.x));
  const depth = Math.max(1, Math.round(item.depth * scale.y));
  const height = Math.max(1, Math.round(item.height * scale.z));
  if (width === item.width && depth === item.depth && height === item.height && !openSides && !folded) return item;
  const id = `${item.id}@${width}x${depth}x${height}${openSides ? `~${openSides}` : ''}${folded ? '~folded' : ''}`;
  let result = fittedCache.get(id);
  if (!result) {
    const sx = width / item.width;
    const sy = depth / item.depth;
    const sz = height / item.height;
    const largest = Math.max(sx, sy, sz);
    const openLeft = openSides === 'left' || openSides === 'both';
    const openRight = openSides === 'right' || openSides === 'both';
    const size = { width, depth, height, ...(openLeft ? { openLeft } : {}), ...(openRight ? { openRight } : {}), ...(folded ? { folded } : {}) };
    const parts = fit(size).map(
      (part): Part => ({
        ...part,
        x: part.x / sx,
        y: part.y / sy,
        z: part.z / sz,
        w: part.w / sx,
        d: part.d / sy,
        h: part.h / sz,
        // Rounded edges are scaled with the part: keep them at most as round as built
        ...(part.radius !== undefined ? { radius: part.radius / largest } : {}),
      }),
    );
    result = { ...item, id, parts };
    if (fittedCache.size >= FITTED_CACHE_LIMIT) fittedCache.clear();
    fittedCache.set(id, result);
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
      ...(item.seats ? { seats: item.seats.map((place) => ({ ...place, x: -place.x, ...(place.facing ? { facing: -place.facing } : {}) })) } : {}),
      ...(item.stair
        ? {
            stair: {
              // Mirroring reverses the corner order; keep every piece in its original turning direction
              cutouts: item.stair.cutouts.map((piece) => piece.map((p) => ({ x: -p.x, y: p.y })).reverse()),
              railingSides: item.stair.railingSides.map((side) => side.map(flipRail)),
              ...(item.stair.hatch ? { hatch: true } : {}),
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
