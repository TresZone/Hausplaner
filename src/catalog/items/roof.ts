import { box, C, cyl, fittedItem, item } from '../parts';
import type { CatalogItem, FitSize, Part } from '../types';

/**
 * Roof windows and dormers (format 20). In the plan they are placed objects like furniture: the footprint is what
 * they cover of the slope seen from above, the front looks down the slope. The 3D house does not use the parts
 * below (they are only the plan symbol): model/attic.ts turns the objects into holes in the roof, walls and
 * windows.
 */

const FRAME = '#5d636a';
const SKY = '#a9cde6';
const COVER = '#b9795f';
const COVER_LIGHT = '#c98d74';

/** Glass in a dark frame, seen from above. */
const windowSymbol = (w: number, d: number): Part[] => [
  box(0, 0, 0, w, d, 4, FRAME),
  box(0, 0, 4, w - 12, d - 12, 1, SKY, { finish: 'glass' }),
];

/** The dormer's own roof with its cheeks, and the window in the front. */
const dormerSymbol = (w: number, d: number, ridge: boolean): Part[] => [
  box(0, 0, 0, w, d, 10, COVER),
  box(0, d / 2 - 4, 10, w - 30, 8, 2, SKY, { finish: 'glass' }),
  ...(ridge
    ? [box(w / 4, 0, 10, w / 2, d - 16, 1, COVER_LIGHT), box(0, -4, 12, 2, d - 8, 1, FRAME)]
    : [box(0, -d / 2 + 2, 10, w, 2, 1, FRAME)]),
];

/** Plastered shaft through the house, clad with bricks where it stands above the roof, with cover and flue. */
export function chimney({ width: w, depth: d, height: h }: FitSize): Part[] {
  const clad = Math.min(170, h - 40);
  return [
    box(0, 0, 0, w - 4, d - 4, h - clad, C.white, { zone: 'body' }),
    box(0, 0, h - clad, w, d, clad - 26, '#9a5b46', { finish: 'stone', zone: 'top' }),
    box(0, 0, h - 26, w + 0, d + 0, 6, '#8d8f90', { finish: 'metal', zone: 'trim' }),
    cyl(0, 0, h - 20, Math.min(w, d) * 0.45, Math.min(w, d) * 0.45, 20, '#a9b0b5', { finish: 'metal', zone: 'trim' }),
  ];
}

export const ROOF_ITEMS: readonly CatalogItem[] = [
  item('roof-window', 'Dachfenster', 'roof', [78, 118, 10], windowSymbol(78, 118), {
    roofElement: 'window',
    keywords: ['Dachflächenfenster', 'Velux', 'Fenster', 'Dachschräge', 'Dach', 'Oberlicht'],
  }),
  item('dormer-gable', 'Giebelgaube', 'roof', [200, 200, 100], dormerSymbol(200, 200, true), {
    roofElement: 'gable',
    keywords: ['Gaube', 'Dachgaube', 'Satteldachgaube', 'Spitzgaube', 'Dach'],
  }),
  item('dormer-shed', 'Schleppgaube', 'roof', [260, 200, 100], dormerSymbol(260, 200, false), {
    roofElement: 'shed',
    keywords: ['Gaube', 'Dachgaube', 'Schleppdachgaube', 'Dach'],
  }),
  item('dormer-flat', 'Flachdachgaube', 'roof', [260, 200, 100], dormerSymbol(260, 200, false), {
    roofElement: 'flat',
    keywords: ['Gaube', 'Dachgaube', 'Kastengaube', 'Dach'],
  }),
  fittedItem('chimney', 'Schornstein', 'roof', [60, 60, 400], chimney, {
    mount: 'chimney',
    keywords: ['Kamin', 'Schlot', 'Abzug', 'Ofen', 'Rauchabzug', 'Esse', 'Dach'],
  }),
];
