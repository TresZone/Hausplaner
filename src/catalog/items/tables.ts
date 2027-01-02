import { C, box, item, prism, rbox, seat } from '../parts';
import type { CatalogItem, Corner, Part } from '../types';

/**
 * Solid wood tables and benches. These simple parts draw the plan symbol and the planning view; the realistic visit
 * builds them with a real live edge and welded steel frames (viewer3d/diningTables.ts).
 */

const metal = { finish: 'plastic', zone: 'trim' } as const;
/** Waney outline seen from above, as shares of the size. */
const OUTLINE: readonly Corner[] = ([
  [-0.5, -0.45], [-0.3, -0.49], [0, -0.5], [0.28, -0.475], [0.5, -0.43], [0.5, 0.45], [0.22, 0.5], [-0.1, 0.485], [-0.5, 0.435],
] as const).map(([x, y]) => ({ x, y, r: 0.5 }));

export const slab = (w: number, d: number, top: number, thick: number, color: string): Part =>
  prism(0, 0, top - thick, w, d, thick, color, { corners: OUTLINE, finish: 'wood', zone: 'top', slab: true });

/** U-shaped runner on both sides: uprights, a bar on the floor and one below the top. */
const runners = (x: number, half: number, height: number, w: number, t: number): Part[] => [-x, x].flatMap((side) => [
  box(side, 0, 0, w, 2 * half, t, C.blackMetal, metal), box(side, 0, height - 1, w, 2 * half, 1, C.blackMetal, metal),
  ...[-1, 1].map((s) => box(side, s * (half - t / 2), t, w, t, height - t - 1, C.blackMetal, metal)),
]);
/** Upright bar that leans by `run` cm from its foot to its head; turned around the vertical axis by `turn` degrees. */
const leaning = (x: number, y: number, height: number, run: number, w: number, t: number, turn = 0): Part => {
  // Its corners reach the floor and the top, not beyond
  const angle = Math.atan2(run, height), length = (height - t * Math.abs(Math.sin(angle))) / Math.cos(angle);
  return box(x, y, (height - length) / 2, w, t, length, C.blackMetal, { ...metal, pitch: (angle * 180) / Math.PI, rotation: turn });
};

const words = (...more: string[]): { readonly keywords: readonly string[] } => ({ keywords: ['Esstisch', 'Massivholz', 'Baumkante', 'Baumkantentisch', 'Holztisch', 'Industrial', ...more] });
const places = (w: number): CatalogItem['seats'] => [-1, 0, 1].map((i) => seat(i * (w / 3.3), 0, 46));

export const TABLE_ITEMS: readonly CatalogItem[] = [
  item('table-slab-x', 'Massivholztisch mit X-Beinen', 'living', [200, 100, 75], [
    ...[-68, 68].flatMap((x) => [leaning(x, 0, 70, 62, 8, 6), leaning(x, 0, 70, -62, 8, 6)]),
    slab(200, 100, 75, 5, C.oak),
  ], words('Mango', 'Wildeiche', 'Kreuzgestell')),
  item('table-slab-star', 'Massivholztisch mit Sternfuß', 'living', [220, 100, 75], [
    ...[-1, 1].flatMap((s) => [leaning(0, 0, 70, 92, 7, 7, s * 55), leaning(0, 0, 70, -92, 7, 7, s * 55)]),
    slab(220, 100, 75, 5, C.walnut),
  ], words('Mittelfuß', 'Spider', 'Mikado', 'Nussbaum')),
  item('table-slab-skid', 'Massivholztisch mit Kufen', 'living', [180, 90, 75], [
    ...runners(62, 36, 71, 9, 4), slab(180, 90, 75, 4, C.lightWood),
  ], words('U-Gestell', 'Kufengestell', 'Esche')),
  item('table-slab-large', 'Massivholztisch, groß', 'living', [300, 110, 75], [
    ...[-98, 98].flatMap((x) => [box(x, 0, 0, 12, 80, 5, C.blackMetal, metal), ...[-1, 1].map((s) => leaning(x, s * 33, 67, -s * 16, 12, 5))]),
    slab(300, 110, 75, 8, C.wood),
  ], words('XXL', 'Tafel', '3 m', 'Bohle')),
];

export const TABLE_BENCHES: readonly CatalogItem[] = [
  item('bench-slab', 'Sitzbank mit Baumkante', 'living', [160, 38, 46], [
    ...runners(58, 15, 42, 7, 3), slab(160, 38, 46, 4, C.oak),
  ], { seats: places(160)!, keywords: ['Holzbank', 'Massivholz', 'Esszimmerbank', 'Baumkante'] }),
  item('bench-padded', 'Polsterbank mit Lehne', 'living', [170, 62, 87], [
    ...runners(66, 24, 36, 5, 2.5),
    rbox(0, 2, 36, 168, 56, 12, C.fabricSlate, 3, { finish: 'fabric' }),
    rbox(0, -24, 46, 168, 8, 40.5, C.fabricSlate, 3, { finish: 'fabric', pitch: 8 }),
  ], { seats: places(170)!.map((place) => ({ ...place, y: 5, z: 49 })), keywords: ['Esszimmerbank', 'Küchenbank', 'Sitzbank', 'gepolstert', 'modern'] }),
];
