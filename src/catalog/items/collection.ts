import { C, box, cyl, disc, item, lamp, lathe, legs, rbox, seat, taperedLegs } from '../parts';
import type { CatalogItem, Part } from '../types';
import { sofa, sofaSeats } from './living';

const oakFins = (count: number, pitch: number, depth: number, height: number, z: number, y: number): Part[] =>
  Array.from({ length: count }, (_, i) => box((i - (count - 1) / 2) * pitch, y, z, pitch * 0.68, depth, height, C.oak));

const pedestal = (x: number, d: number, h: number) =>
  lathe(x, 0, 0, d, d, h, C.walnut, [
    [0, 0],
    [0.5, 0],
    [0.49, 0.05],
    [0.37, 0.68],
    [0.38, 0.95],
    [0.42, 1],
    [0, 1],
  ]);

export const COLLECTION: CatalogItem[] = [
  item(
    'sofa-lounge',
    'Loungesofa, Bouclé',
    'living',
    [300, 110, 88],
    sofa(300, 110, 88, 3, C.fabricSand, C.fabricSand, { pillow: C.fabricGreen, legColor: C.darkWood }),
    { seats: sofaSeats(300, 110, 3), againstWall: true },
  ),
  item(
    'bench-hall',
    'Garderobenbank mit Ablage',
    'living',
    [116, 42, 46],
    [
      ...legs(112, 38, 34, 4, C.walnut),
      box(0, 0, 9, 108, 34, 2, C.walnut),
      rbox(0, 0, 34, 116, 42, 3, C.walnut, 1),
      rbox(0, 0, 37, 114, 40, 9, C.fabricGreen, 4),
    ],
    { seats: [seat(-29, 0, 46), seat(29, 0, 46)], againstWall: true },
  ),
  item(
    'table-pair',
    'Satztische, Marmor und Nussbaum',
    'living',
    [119, 75, 43],
    [pedestal(-22, 38, 32), cyl(-22, 0, 32, 75, 75, 3, C.marble), pedestal(34, 26, 40), cyl(34, 0, 40, 51, 51, 3, C.walnut)],
  ),
  item(
    'console-slats',
    'Lamellen-Sideboard',
    'living',
    [160, 44, 74],
    [
      ...legs(142, 36, 14, 3, C.blackMetal),
      box(0, -1, 14, 160, 42, 57, C.darkWood),
      ...oakFins(40, 4, 2, 56, 14.5, 21),
      rbox(0, 0, 71, 160, 44, 3, C.oak, 0.6),
    ],
    { againstWall: true },
  ),
  item(
    'acoustic-oak',
    'Akustikpaneel, Eiche auf Filz',
    'decor',
    [60, 2.4, 240],
    [box(0, -0.7, 0, 60, 1, 240, C.black), ...oakFins(15, 4, 1.4, 240, 0, 0.5)],
    { againstWall: true },
  ),
  item(
    'wall-desk',
    'Schminktisch mit Rundspiegel',
    'sleeping',
    [110, 48, 150],
    [
      ...taperedLegs(104, 42, 63, 4, C.oak),
      rbox(0, 0, 63, 110, 45, 12, C.offWhite, 2),
      box(0, 0, 75, 110, 48, 2, C.oak),
      disc(0, -22.5, 114, 70, 3, C.brass),
      disc(0, -20.8, 114, 67, 0.5, C.mirror),
      ...[-27, 27].map((x) => box(x, 23.5, 68, 16, 1, 1, C.brass)),
    ],
    { againstWall: true },
  ),
  item(
    'kitchen-wine',
    'Weinkühlschrank, Unterbau',
    'kitchen',
    [60, 60, 86],
    [
      box(0, -1.5, 0, 60, 57, 86, C.blackMetal),
      box(0, 27.6, 9, 56, 1, 72, C.black),
      ...Array.from({ length: 6 }, (_, i) => box(0, 28.5, 12 + i * 11, 52, 1, 1.4, C.oak)),
      box(0, 29, 9, 56, 0.5, 72, C.darkGlass, { opacity: 0.43 }),
      box(-24, 29.5, 18, 1, 1, 53, C.metal),
      ...[1, 3, 5].map((z) => box(0, 27.5, z, 54, 1, 0.6, C.metal)),
    ],
    { againstWall: true },
  ),
  item(
    'coffee-machine',
    'Siebträgermaschine',
    'kitchen',
    [32, 38, 38],
    [
      rbox(0, -8, 4, 32, 22, 32, C.metal, 2),
      rbox(0, 0, 0, 32, 38, 4, C.blackMetal, 1),
      rbox(0, -2, 25, 32, 34, 13, C.metal, 2),
      disc(-7, 15.4, 32, 7, 0.8, C.black),
      disc(-7, 15.9, 32, 5.8, 0.4, C.offWhite),
      disc(8, 15.6, 32, 4, 1.5, C.blackMetal),
      cyl(0, 7, 21, 10, 10, 4, C.chrome),
      cyl(11, 10, 8, 1, 1, 17, C.chrome),
      cyl(0, 7, 4, 8, 8, 7, C.ceramic),
      cyl(0, 7, 11, 7, 7, 0.2, C.darkWood),
    ],
    { elevation: 90 },
  ),
  item(
    'globe-brass',
    'Pendelkugel, Opalglas',
    'lighting',
    [32, 32, 76],
    [
      cyl(0, 0, 73, 10, 10, 3, C.brass),
      cyl(0, 0, 34, 0.5, 0.5, 39, C.blackMetal),
      cyl(0, 0, 30, 7, 7, 5, C.brass),
      { shape: 'sphere', x: 0, y: 0, z: 0, w: 32, d: 32, h: 32, color: C.shade, finish: 'ceramic', glow: true },
    ],
    { elevation: 174, light: lamp(0, 0, 15, 54) },
  ),
  item(
    'bath-ladder',
    'Handtuchleiter',
    'bath',
    [50, 14, 166],
    [
      ...[-23, 23].map((x) => box(x, 0, 0, 4, 4, 166, C.oak)),
      ...[24, 54, 84, 114, 144].map((z) => box(0, 0, z, 44, 3, 3, C.oak)),
      rbox(0, 3, 105, 38, 2, 43, C.towel, 1),
      rbox(0, 3, 45, 38, 2, 43, C.towelBlue, 1),
    ],
    { againstWall: true },
  ),
  item(
    'rack-19',
    '19-Zoll-Netzwerkschrank, 12 HE',
    'utility',
    [60, 60, 64],
    [
      box(0, -2, 0, 60, 56, 64, C.blackMetal),
      ...[-27, 27].map((x) => box(x, 27, 1, 3, 2, 62, C.metal)),
      ...[8, 14, 44, 50, 56].flatMap((z) => [
        box(0, 27, z, 50, 2, 4, C.darkGrey),
        box(-5, 28.5, z + 1, 36, 1, 2, C.black),
        box(20, 28.5, z + 1, 2, 1, 1, C.leafLight),
      ]),
      box(0, 29.5, 1, 58, 1, 62, C.darkGlass, { opacity: 0.4 }),
    ],
    { againstWall: true, elevation: 120 },
  ),
  item(
    'pergola-slat',
    'Lamellenpergola',
    'outdoor',
    [400, 320, 260],
    [
      ...legs(400, 320, 246, 12, C.blackMetal),
      ...[-154, 154].map((y) => box(0, y, 246, 400, 12, 14, C.blackMetal)),
      ...[-194, 194].map((x) => box(x, 0, 246, 12, 296, 14, C.blackMetal)),
      ...Array.from({ length: 18 }, (_, i) => box(0, (i - 8.5) * 16, 250, 376, 15, 2, C.grey, { pitch: 30, passable: true })),
    ],
    { collision: 'parts' },
  ),
  item(
    'garden-lounge',
    'Gartenlounge, Teak',
    'outdoor',
    [224, 86, 80],
    [
      ...legs(218, 80, 24, 6, C.oak),
      box(0, 0, 24, 224, 86, 5, C.oak),
      ...[-108, 108].map((x) => box(x, 0, 29, 6, 80, 24, C.oak)),
      box(0, -40, 29, 222, 6, 51, C.oak),
      ...[-52, 52].flatMap((x) => [rbox(x, 7, 29, 102, 70, 14, C.fabricSand, 5), rbox(x, -27, 43, 102, 16, 36, C.linen, 6)]),
    ],
    { seats: [seat(-52, 10, 43), seat(52, 10, 43)] },
  ),
];
