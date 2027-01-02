import { C, box, cyl, item, lathe, rbox, seat, taperedLegs } from '../parts';
import type { CatalogItem, Part } from '../types';

/**
 * Modern dining chairs, facing +y. These simple parts draw the plan symbol and the planning view; the realistic visit
 * builds them as real chairs (viewer3d/diningChairs.ts).
 */

/** Darker than the chrome of taps: a long bright tube would look like white paint in a light room. */
export const CHROME = '#9aa1a8';
const fabric = { finish: 'fabric' } as const;

const metal = (color: string) => (color === CHROME ? ({ finish: 'chrome' } as const) : {});
/** Frame of a cantilever chair: runners on the floor, uprights only at the front. */
function cantilever(x: number, back: number, front: number, top: number, color: string): Part[] {
  const middle = (front + back) / 2, length = front - back;
  return [
    ...[-x, x].flatMap((side) => [box(side, middle, 0, 2.5, length, 2.5, color, metal(color)), box(side, front - 1.25, 2.5, 2.5, 2.5, top - 2.5, color, metal(color))]),
    box(0, back + 1.25, 0, 2 * x - 2.5, 2.5, 2.5, color, metal(color)),
  ];
}

const keywords = (...more: string[]): { readonly keywords: readonly string[] } => ({ keywords: ['Esszimmerstuhl', 'Esstischstuhl', 'modern', ...more] });

export const CHAIR_ITEMS: readonly CatalogItem[] = [
  item('chair-cantilever', 'Schwingstuhl, gepolstert', 'living', [47, 56, 88], [
    ...cantilever(21, -25, 25, 42, CHROME),
    rbox(0, 1.5, 42.5, 44, 45, 5.5, C.fabricSlate, 2, fabric), rbox(0, -20.5, 49, 43, 5, 38.5, C.fabricSlate, 2, { ...fabric, pitch: 9 }),
  ], { seats: [seat(0, 3, 48)], ...keywords('Freischwinger', 'Schwinger', 'Chrom') }),
  item('chair-cantilever-arms', 'Schwingstuhl mit Armlehnen', 'living', [57, 60, 89], [
    ...cantilever(26.5, -24, 26, 65, C.blackMetal),
    ...[-26.5, 26.5].map((x) => rbox(x, 3, 65, 4, 42, 2.5, C.walnut, 1)),
    rbox(0, 1, 42, 46, 46, 6, '#a7653f', 2.4, { finish: 'leather' }), rbox(0, -21.5, 49, 46, 6, 39, '#a7653f', 2.4, { finish: 'leather', pitch: 10 }),
  ], { seats: [seat(0, 3, 48)], ...keywords('Freischwinger', 'Schwinger', 'Leder', 'Armlehnstuhl') }),
  item('chair-cane', 'Schwingstuhl mit Geflecht', 'living', [47, 54, 82], [
    ...cantilever(21.5, -24, 24, 42, CHROME),
    rbox(0, 1, 42.5, 46, 43, 3, C.oak, 1.2), box(0, 1, 45.4, 38, 35, 0.3, C.rattan, { zone: 'fixed' }),
    rbox(0, -22, 60, 46, 3, 21.5, C.oak, 1.2, { pitch: 12 }), box(0, -20.5, 63.5, 38, 0.5, 14, C.rattan, { zone: 'fixed', pitch: 12 }),
  ], { seats: [seat(0, 3, 46)], ...keywords('Freischwinger', 'Schwinger', 'Wiener Geflecht', 'Rattan', 'Bauhaus') }),
  item('chair-shell', 'Schalenstuhl mit Holzbeinen', 'living', [47, 54, 82], [
    ...taperedLegs(44, 48, 42, 3.4, C.oak, 1),
    rbox(0, 2, 41, 45, 44, 3, C.white, 1.4), rbox(0, 2, 44, 38, 36, 3, C.fabricGrey, 1.4, fabric),
    rbox(0, -21, 44, 43, 2.5, 38, C.white, 1.2, { pitch: 12 }),
  ], { seats: [seat(0, 3, 47)], ...keywords('Schale', 'skandinavisch', 'Kunststoff') }),
  item('chair-armchair', 'Polsterstuhl mit Armlehnen', 'living', [60, 60, 82], [
    ...taperedLegs(48, 48, 39, 3.2, C.blackMetal, 1),
    rbox(0, 1, 38, 54, 54, 10, C.fabricSand, 3, fabric),
    rbox(0, -25, 42, 46, 7, 40, C.fabricSand, 3, fabric), ...[-26, 26].map((x) => rbox(x, -3, 42, 7, 46, 23, C.fabricSand, 3, fabric)),
  ], { seats: [seat(0, 3, 48)], ...keywords('Armlehnstuhl', 'Schalensessel', 'Bouclé') }),
  item('chair-velvet', 'Samtstuhl mit runder Lehne', 'living', [54, 55, 78], [
    ...taperedLegs(44, 44, 41, 3, C.brass, 1),
    lathe(0, 2, 40, 49, 49, 9, C.velvetGreen, [[0, 0], [0.46, 0], [0.5, 0.25], [0.5, 0.7], [0.45, 0.95], [0, 1]], fabric),
    rbox(0, -22, 50, 42, 6, 28, C.velvetGreen, 2.6, fabric), ...[-21.5, 21.5].map((x) => rbox(x, -10, 50, 6, 24, 24, C.velvetGreen, 2.6, fabric)),
    ...[-16, 16].map((x) => cyl(x, -21, 41, 2, 2, 12, C.brass)),
  ], { seats: [seat(0, 4, 49)], ...keywords('Samt', 'Velvet', 'Messing', 'Glamour') }),
];
