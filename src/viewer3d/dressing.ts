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
    case 'bathtub-freestanding':
      return [
        ...[-1, 0, 1].map((n) => rbox(-45 + n * 7.2, 0, h, 6.8, 80, 1.8, C.walnut, 0.5)),
        ...[-1, 1].map((n) => box(-45, n * 29, h - 2, 21, 3, 2, C.walnut)),
        ...[-1, 1].map((n) => rbox(-45, -15, h + 1.8 + (n + 1) * 1.8, 18, 26, 3.7, n === 1 ? C.towel : C.towelBlue, 1.7)),
        cyl(-47, 16, h + 1.8, 9, 9, 9, C.potGrey),
        cyl(-47, 16, h + 10.8, 7.8, 7.8, 0.12, C.linen),
        cyl(-47, 16, h + 10.9, 0.45, 0.45, 1, C.black),
      ];
    case 'washbasin-double':
    case 'washbasin': {
      const x = item.width / 2 - 5;
      return [
        cyl(x, -10, 84, 6, 6, 12, '#754029', { finish: 'screen' }),
        cyl(x, -10, 87, 6.08, 6.08, 5.5, C.offWhite),
        cyl(x, -10, 96, 3, 3, 1.4, C.blackMetal),
        cyl(x, -10, 97.4, 1, 1, 2.4, C.chrome),
        rbox(x - 1.6, -10, 99.8, 5.5, 1.5, 0.9, C.blackMetal, 0.35),
        cyl(-x, -9, 84, 6.8, 6.8, 9, C.ceramic),
        ...[-1, 1].map((n) => rbox(-x + 1.4 * n, -9, 92.8, 1, 1.3, 9, n === 1 ? C.oak : C.fabricGreen, 0.42, { finish: 'plastic' })),
      ];
    }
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
        ...(item.id.split('|')[0] === 'round-table' ? [0] : [-34, 34]).flatMap((x) =>
          [-1, 1].flatMap((side) => placeSetting(x, side, h)),
        ),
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

/** The cutlery faces the diner on either side of the table. Sizes in cm. */
function placeSetting(x: number, side: number, h: number): Part[] {
  const y = side * 27;
  const fork = x - 15 * side;
  const knife = x + 15 * side;
  return [
    rbox(x, y, h, 43, 31, 0.38, C.fabricGreen, 0.18),
    lathe(x, y, h + 0.38, 25, 25, 2.4, C.ceramic, [
      [0, 0],
      [0.32, 0],
      [0.48, 0.76],
      [0.5, 0.96],
      [0.49, 1],
      [0.35, 0.27],
      [0.3, 0.22],
      [0, 0.22],
    ]),
    rbox(x, y, h + 0.92, 8, 15, 0.9, C.linen, 0.42, { rotation: side * 5 }),
    rbox(x, y, h + 1.82, 8.25, 2.1, 0.19, C.brass, 0.08, { rotation: side * 5 }),
    box(fork, y + side * 2.7, h + 0.4, 1.15, 15, 0.38, C.chrome, { sharp: true }),
    box(fork, y - side * 5.7, h + 0.4, 2.4, 2.2, 0.36, C.chrome, { sharp: true }),
    ...[-1, 0, 1].map((n) => box(fork + n * 0.97, y - side * 8.6, h + 0.4, 0.38, 3.8, 0.26, C.chrome, { sharp: true })),
    box(knife, y + side * 5, h + 0.4, 1.5, 10, 0.63, C.chrome, { sharp: true }),
    box(knife, y - side * 5, h + 0.52, 1.75, 10, 0.28, C.chrome, { sharp: true }),
    lathe(
      x + 17 * side,
      side * 15.8,
      h + 0.38,
      7.6,
      7.6,
      10,
      C.glass,
      [
        [0, 0],
        [0.4, 0],
        [0.5, 1],
        [0.47, 1],
        [0.36, 0.1],
        [0, 0.1],
      ],
      { opacity: 0.42 },
    ),
  ];
}
