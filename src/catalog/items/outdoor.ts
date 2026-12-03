import { C, PLANTER_PROFILE, ball, box, cone, cyl, disc, item, lamp, lathe, leafCrown, prism, rbox } from '../parts';
import type { CatalogItem, Part } from '../types';

/** Garden and terrace. Trees and parasols only collide with their trunk or pole (see physics). */

const TEAK = '#9c7b5a';

/** Slatted surface of `count` boards along x, with 1 cm gaps (garden table, bench seat). */
function slats(w: number, d: number, z: number, h: number, count: number, color: string, y0 = 0): Part[] {
  const board = (d - (count - 1)) / count;
  return Array.from({ length: count }, (_, i) => rbox(0, y0 - d / 2 + board / 2 + i * (board + 1), z, w, board, h, color, 0.5));
}

export const OUTDOOR_ITEMS: CatalogItem[] = [
  item('garden-table', 'Gartentisch', 'outdoor', [150, 90, 74], [
    ...[[-68, -38], [68, -38], [-68, 38], [68, 38]].map(([x, y]) => box(x!, y!, 0, 5, 5, 70, C.darkGrey)),
    box(0, -38, 64, 136, 3, 6, C.darkGrey),
    box(0, 38, 64, 136, 3, 6, C.darkGrey),
    ...slats(150, 90, 70, 4, 8, TEAK),
  ]),
  item('garden-chair', 'Gartenstuhl', 'outdoor', [55, 58, 88], [
    ...[[-24, -24], [24, -24], [-24, 25], [24, 25]].map(([x, y]) => box(x!, y!, 0, 4, 4, 42, C.darkGrey)),
    box(-24, 0, 38, 4, 52, 4, C.darkGrey),
    box(24, 0, 38, 4, 52, 4, C.darkGrey),
    ...slats(52, 50, 42, 2.5, 5, TEAK, 1),
    box(-24, -23, 42, 4, 4, 40, C.darkGrey, { pitch: 10 }),
    box(24, -23, 42, 4, 4, 40, C.darkGrey, { pitch: 10 }),
    // Back slats follow the tilted posts
    ...[56, 66, 76].map((z) => rbox(0, -23 - (z + 3.5 - 62) * 0.176 + 2.6, z, 48, 2.5, 7, TEAK, 0.5, { pitch: 10 })),
  ]),
  item('garden-bench', 'Gartenbank', 'outdoor', [150, 62, 85], [
    ...[-70, 70].flatMap((x) => [
      box(x, -22, 0, 5, 5, 85, C.blackMetal),
      box(x, 24, 0, 5, 5, 62, C.blackMetal),
      box(x, 0, 40, 5, 52, 4, C.blackMetal),
      rbox(x, 4, 60, 5, 44, 3, C.blackMetal, 1),
    ]),
    ...slats(136, 48, 44, 3, 5, TEAK, 2),
    ...[54, 64, 74].map((z) => rbox(0, -18.25, z, 136, 2.5, 7, TEAK, 0.5)),
  ]),
  item('lounger', 'Sonnenliege', 'outdoor', [70, 195, 75], [
    box(-32, 0, 22, 4, 190, 4, C.metal),
    box(32, 0, 22, 4, 190, 4, C.metal),
    ...[-88, 88].flatMap((y) => [box(-32, y, 0, 4, 4, 22, C.metal), box(32, y, 0, 4, 4, 22, C.metal)]),
    disc(-33, 90, 6, 12, 3, C.black, { rotation: 90 }),
    rbox(0, 25, 26, 66, 140, 7, '#d9cfbf', 3),
    // Backrest raised by 45°
    rbox(0, -68, 28, 66, 7, 50, '#d9cfbf', 3, { pitch: 45 }),
    rbox(0, -69.8, 57.4, 50, 8, 16, C.pillow, 4, { pitch: 45 }),
  ]),
  item('parasol', 'Sonnenschirm', 'outdoor', [250, 250, 245], [
    cyl(0, 0, 0, 50, 50, 8, C.concrete),
    cyl(0, 0, 8, 5, 5, 230, C.white),
    lathe(0, 0, 196, 250, 250, 44, C.canvas, [[0, 0], [0.5, 0], [0.49, 0.06], [0.3, 0.5], [0.04, 0.96], [0, 1]]),
    ball(0, 0, 238, 6, 6, 7, C.white),
  ], { collision: 'parts' }),
  item('tree', 'Baum', 'outdoor', [320, 320, 520], [
    lathe(0, 0, 0, 34, 34, 260, C.bark, [[0, 0], [0.5, 0], [0.4, 0.08], [0.34, 0.6], [0.24, 1], [0, 1]]),
    cyl(-25, 0, 195, 8, 8, 80, C.bark, { pitch: 35, rotation: -90 }),
    cyl(22, 10, 200, 7, 7, 70, C.bark, { pitch: 35, rotation: 114 }),
    ...leafCrown(0, 0, 200, 320, 320, 320),
  ], { collision: 'parts' }),
  item('shrub', 'Strauch', 'outdoor', [120, 120, 100], leafCrown(0, 0, 0, 120, 120, 100, [C.leafDark, C.leaf, C.leafDark])),
  item('hedge', 'Hecke', 'outdoor', [200, 60, 150], [
    rbox(0, 0, 0, 200, 60, 138, C.leafDark, 12),
    ...[-66, -22, 22, 66].map((x, i) => ball(x, i % 2 ? 4 : -4, 120, 64, 50, 30, i % 2 ? C.leaf : C.leafDark)),
  ]),
  item('grill', 'Grill', 'outdoor', [60, 55, 100], [
    ...[0, 120, 240].map((angle) => {
      const rad = (angle * Math.PI) / 180;
      return cyl(-Math.sin(rad) * 16, Math.cos(rad) * 16, 2, 3, 3, 62, C.black, { pitch: 12, rotation: angle });
    }),
    disc(-20, 14, 7, 14, 3, C.black, { rotation: 90 }),
    lathe(0, 0, 58, 54, 54, 24, C.black, [[0, 0], [0.22, 0], [0.42, 0.3], [0.5, 0.8], [0.5, 1], [0, 1]], { finish: 'lacquer' }),
    lathe(0, 0, 82, 54, 54, 15, C.black, [[0, 0], [0.5, 0], [0.48, 0.3], [0.35, 0.8], [0.15, 1], [0, 1]], { finish: 'lacquer' }),
    rbox(0, 0, 96.5, 14, 3, 3.5, C.chrome, 1.2),
  ]),
  item('raised-bed', 'Hochbeet', 'outdoor', [120, 80, 95], [
    ...[0, 20, 40, 60].flatMap((z) => [
      box(0, -38, z, 120, 4, 19.5, C.oak),
      box(0, 38, z, 120, 4, 19.5, C.oak),
      box(-58, 0, z, 4, 72, 19.5, C.oak),
      box(58, 0, z, 4, 72, 19.5, C.oak),
    ]),
    box(0, 0, 72, 112, 72, 6, C.soil),
    ...([[-35, -15], [-5, 12], [28, -12], [40, 18]] as const).map(([x, y], i) => ball(x, y, 76, 28, 26, 19, i % 2 ? C.leafLight : C.leaf)),
  ]),
  item('planter', 'Pflanzkübel', 'outdoor', [60, 60, 110], [
    lathe(0, 0, 0, 60, 60, 55, C.concrete, PLANTER_PROFILE),
    cyl(0, 0, 53.4, 52, 52, 1.8, C.soil),
    ...leafCrown(0, 0, 55, 60, 60, 55, [C.leaf, C.leafLight, C.leafDark]),
  ]),
  item('fire-bowl', 'Feuerschale', 'outdoor', [80, 80, 50], [
    ...[0, 120, 240].map((angle) => {
      const rad = (angle * Math.PI) / 180;
      return box(-Math.sin(rad) * 26, Math.cos(rad) * 26, 0, 4, 4, 22, C.blackMetal);
    }),
    prism(0, 0, 18, 80, 80, 20, C.blackMetal, { radius: 40, hollow: { rim: 1.5, depth: 16, radius: 38, taper: 8, bottomRadius: 8 } }),
    cyl(-8, 0, 8, 6, 6, 34, C.bark, { pitch: 90, rotation: 30 }),
    cyl(8, 0, 8, 6, 6, 34, C.bark, { pitch: 90, rotation: -30 }),
    cone(0, 0, 25, 16, 10, 22, C.fire, { glow: true }),
    cone(-8, 3, 25, 10, 7, 15, C.fire, { glow: true }),
    cone(8, -2, 25, 9, 7, 13, C.fire, { glow: true }),
  ], { light: lamp(0, 0, 35, 45) }),
  item('pool-round', 'Aufstellpool, rund', 'outdoor', [366, 366, 107], [
    prism(0, 0, 0, 366, 366, 107, '#4d7fa8', { radius: 183, hollow: { rim: 4, depth: 100, radius: 179, taper: 0, bottomRadius: 3 } }),
    cyl(0, 0, 7, 356, 356, 83, C.water, { opacity: 0.75 }),
  ]),
  item('bins', 'Mülltonnen', 'outdoor', [130, 75, 107], [
    ...[[-34, C.darkGrey], [34, '#3f6e9a']].flatMap(([x, color]) => [
      rbox(x as number, 0, 6, 58, 70, 94, color as string, 3),
      rbox(x as number, -1, 100, 62, 73, 4, color as string, 1.5),
      rbox(x as number, -35.5, 92, 40, 4, 3, C.black, 1.2),
      disc((x as number) - 24, -30, 7, 14, 4, C.black, { rotation: 90 }),
      disc((x as number) + 24, -30, 7, 14, 4, C.black, { rotation: 90 }),
    ]),
  ]),
  item('garden-shed', 'Gartenhaus', 'outdoor', [250, 210, 232], [
    box(0, 0, 0, 240, 190, 4, C.darkWood),
    box(0, 0, 4, 240, 190, 186, C.oak),
    // Gable ends in steps under the roof
    box(0, 0, 190, 240, 124, 12, C.oak),
    box(0, 0, 202, 240, 58, 12, C.oak),
    box(-40, 95.5, 4, 90, 1, 180, C.walnut),
    rbox(-5, 96.5, 90, 3, 2, 12, C.blackMetal, 0.6),
    box(65, 95.4, 90, 60, 1, 60, C.darkGlass),
    // Gable roof, 20° on both sides of the ridge
    box(0, -50, 206.4, 250, 115, 4, C.darkGrey, { pitch: 20 }),
    box(0, 50, 206.4, 250, 115, 4, C.darkGrey, { pitch: -20 }),
  ]),
];
