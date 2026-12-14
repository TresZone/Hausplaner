import { C, box, cyl, lathe, rbox } from '../catalog/parts';
import type { CatalogItem, Part } from '../catalog/types';

// Tabletop objects only live inside the render template. No separate hit tests,
// collision bodies or model IDs, and no mutations of the editable catalogue.
export function dressing(item: CatalogItem): Part[] {
  const h = item.height;
  const vase = (x: number, y: number, z: number): Part[] => [
    lathe(
      x,
      y,
      z,
      16,
      16,
      23,
      C.potGrey,
      [
        [0, 0],
        [0.26, 0],
        [0.44, 0.14],
        [0.5, 0.4],
        [0.44, 0.62],
        [0.2, 0.82],
        [0.19, 1],
        [0.14, 1],
        [0.13, 0.77],
        [0, 0.6],
      ],
      { finish: 'ceramic' },
    ),
    ...[-1, 0, 1].flatMap((side, i) => [
      cyl(x + side * 2, y, z + 19, 0.42, 0.42, 19 + i * 2, C.leafDark, { pitch: side * 13, rotation: 90 }),
      ...[0, 1, 2].map((n) => ({
        shape: 'sphere' as const,
        x: x + side * (4 + n) + 2.4 * (n % 2 ? 1 : -1),
        y,
        z: z + 30 + i * 2 + n * 3,
        w: 8,
        d: 3,
        h: 1.6,
        color: n === 1 ? C.leafDark : C.leaf,
        rotation: n * 37,
        pitch: side * 15,
      })),
    ]),
  ];
  const book = (x: number, y: number, z: number, rotation: number, color: string): Part[] => [
    box(x, y, z, 25, 18, 0.3, color, { rotation }),
    box(x, y, z + 0.3, 24.5, 17.4, 2.1, C.pillow, { rotation, finish: 'paint' }),
    box(x, y, z + 2.4, 25, 18, 0.3, color, { rotation }),
    box(x, y, z + 2.7, 10, 1, 0.05, C.brass, { rotation }),
  ];
  switch (item.id.split('|')[0]) {
    case 'coffee-table':
    case 'coffee-table-round':
      return [
        ...book(-12, 1, h, 6, C.darkGrey),
        ...book(-11, 1, h + 2.8, -8, C.fabricRust),
        cyl(18, -3, h, 15, 15, 1.3, C.walnut),
        cyl(18, -3, h + 1.3, 9, 9, 10, C.ceramic),
        cyl(18, -3, h + 11.3, 7, 7, 0.2, C.offWhite),
      ];
    case 'dining-table':
    case 'round-table':
      return [
        ...vase(0, 0, h),
        ...[-1, 1].flatMap((side) => [
          rbox(0, side * 28, h, 38, 27, 0.45, C.linen, 0.2),
          lathe(0, side * 28, h + 0.5, 23, 23, 2, C.ceramic, [
            [0, 0],
            [0.38, 0],
            [0.5, 0.95],
            [0.48, 1],
            [0.36, 0.3],
            [0, 0.3],
          ]),
          box(14, side * 28, h + 0.5, 1.6, 20, 0.4, C.metal),
        ]),
      ];
    case 'sideboard':
    case 'console-slats':
      return [...vase(-54, 0, h), ...book(42, 1, h, 2, C.fabricGreen), ...book(43, 1, h + 2.8, 11, C.walnut)];
    case 'kitchen-island':
      return [rbox(0, 0, h, 41, 26, 2, C.oak, 1), cyl(9, 0, h + 2, 9, 9, 12, C.ceramic)];
    case 'tv-board':
      return [...book(-65, 0, 50, 0, C.fabricGreen), ...book(-64, 0, 52.8, -5, C.linen)];
    default:
      return [];
  }
}
