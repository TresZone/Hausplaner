import { box, cyl, item } from '../parts';
import type { CatalogItem } from '../types';

/**
 * Placeholders (format 7): plain blocks for anything the catalog does not have, such as a heat pump,
 * a ventilation unit, a meter cabinet or a built-in cupboard. They are 1 m in every direction, so the size
 * set in the panel is simply the scale; color and a label are stored with the placed object.
 */

export const PLACEHOLDER_COLOR = '#b9c2cc';
export const PLACEHOLDER_IDS = ['placeholder', 'placeholder-round'] as const;

export const PLACEHOLDER_ITEMS: CatalogItem[] = [
  item('placeholder', 'Platzhalter, eckig', 'placeholder', [100, 100, 100], [
    box(0, 0, 0, 100, 100, 100, PLACEHOLDER_COLOR, { finish: 'paint', sharp: true }),
  ]),
  item('placeholder-round', 'Platzhalter, rund', 'placeholder', [100, 100, 100], [
    cyl(0, 0, 0, 100, 100, 100, PLACEHOLDER_COLOR, { finish: 'paint' }),
  ]),
];

export const isPlaceholderId = (catalogId: string): boolean => (PLACEHOLDER_IDS as readonly string[]).includes(catalogId);
