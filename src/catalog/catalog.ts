import { COLLECTION } from './items/collection';
import { ATTIC_LADDER } from './items/atticLadder';
import { BATH_ITEMS } from './items/bath';
import { DECOR_ITEMS } from './items/decor';
import { EXTERIOR_ITEMS, OPEN_VOID } from './items/exterior';
import { GARAGE_ITEMS } from './items/garage';
import { KITCHEN_ITEMS } from './items/kitchen';
import { LIGHTING_ITEMS } from './items/lighting';
import { LIVING_ITEMS } from './items/living';
import { OFFICE_ITEMS } from './items/office';
import { OUTDOOR_ITEMS } from './items/outdoor';
import { PLACEHOLDER_ITEMS } from './items/placeholder';
import { ROOF_ITEMS } from './items/roof';
import { SLEEPING_ITEMS } from './items/sleeping';
import { SWITCH_ITEMS } from './items/switches';
import { UTILITY_ITEMS } from './items/utility';
import { C, box } from './parts';
import { STAIR_ITEMS } from './stairs';
import type { CatalogItem, Category, CategoryId } from './types';

export { partFinish } from './parts';

export const CATEGORIES: readonly Category[] = [
  { id: 'living', name: 'Wohnen' },
  { id: 'sleeping', name: 'Schlafen' },
  { id: 'kitchen', name: 'Küche' },
  { id: 'bath', name: 'Bad' },
  { id: 'office', name: 'Büro' },
  { id: 'lighting', name: 'Beleuchtung' },
  { id: 'switches', name: 'Schalter & Steckdosen' },
  { id: 'decor', name: 'Pflanzen & Deko' },
  { id: 'utility', name: 'Technik & Haushalt' },
  { id: 'exterior', name: 'Haus außen' },
  { id: 'outdoor', name: 'Garten' },
  { id: 'garage', name: 'Garage & Auto' },
  { id: 'stairs', name: 'Treppen' },
  { id: 'roof', name: 'Dachfenster & Gauben' },
  { id: 'placeholder', name: 'Platzhalter' },
];

/**
 * All catalog items. The ids are stored in project files: never rename or remove one, only add new ones.
 * The items themselves live in items/<category>.ts, their building blocks in parts.ts.
 */
export const CATALOG: readonly CatalogItem[] = [
  ...LIVING_ITEMS,
  ...SLEEPING_ITEMS,
  ...KITCHEN_ITEMS,
  ...BATH_ITEMS,
  ...OFFICE_ITEMS,
  ...LIGHTING_ITEMS,
  ...SWITCH_ITEMS,
  ...DECOR_ITEMS,
  ...UTILITY_ITEMS,
  ...EXTERIOR_ITEMS,
  ...OUTDOOR_ITEMS,
  ...GARAGE_ITEMS,
  ...STAIR_ITEMS,
  ATTIC_LADDER,
  OPEN_VOID,
  ...ROOF_ITEMS,
  ...COLLECTION,
  ...PLACEHOLDER_ITEMS,
];

const BY_ID = new Map(CATALOG.map((entry) => [entry.id, entry]));

/** Shown for objects whose catalog item is unknown (e.g. file from a newer version). */
export const UNKNOWN_ITEM: CatalogItem = {
  id: 'unknown',
  name: 'Unbekanntes Objekt',
  category: 'decor',
  width: 50,
  depth: 50,
  height: 50,
  parts: [box(0, 0, 0, 50, 50, 50, C.grey)],
};

export function findCatalogItem(id: string): CatalogItem {
  return BY_ID.get(id) ?? UNKNOWN_ITEM;
}

export function itemsInCategory(category: CategoryId): CatalogItem[] {
  return CATALOG.filter((entry) => entry.category === category);
}

/** Text for searching: lower case, without spaces, hyphens and other signs ("Side by Side" = "Side-by-Side"). */
export const searchText = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Whether the item's name or one of its keywords contains the search text. */
export function matchesSearch(item: CatalogItem, query: string): boolean {
  const search = searchText(query);
  if (!search) return true;
  return [item.name, ...(item.keywords ?? [])].some((word) => searchText(word).includes(search));
}
