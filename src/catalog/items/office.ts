import { C, ball, box, cabinet, cyl, item, rbox, seat, shift } from '../parts';
import type { CatalogItem, Part } from '../types';

/** Office: desks with metal frames, a real office chair, shelves with folders, screen and laptop. */

/** Five spokes of an office chair base with casters at the ends. */
function starBase(radius: number, z: number): Part[] {
  const parts: Part[] = [];
  for (let i = 0; i < 5; i++) {
    const angle = i * 72;
    const rad = (angle * Math.PI) / 180;
    const dir = { x: -Math.sin(rad), y: Math.cos(rad) };
    parts.push(rbox(dir.x * radius * 0.5, dir.y * radius * 0.5, z, 4.5, radius, 3, C.blackMetal, 1.2, { rotation: angle }));
    parts.push(ball(dir.x * (radius - 2), dir.y * (radius - 2), 0, 5, 5, 5, C.black));
  }
  return parts;
}

/** Folders standing on a board (spines to the front). */
function folders(x0: number, count: number, y: number, z: number, colors: readonly string[]): Part[] {
  return Array.from({ length: count }, (_, i) => box(x0 + i * 8.2, y, z, 7.6, 28, 31, colors[i % colors.length]!, { finish: 'plastic' }));
}

/** Desk frame: two sled-shaped legs of flat steel. */
function sledFrame(w: number, d: number, h: number): Part[] {
  return [-1, 1].flatMap((side) => {
    const x = side * (w / 2 - 6);
    return [
      box(x, -d / 2 + 6, 0, 4, 4, h, C.blackMetal),
      box(x, d / 2 - 6, 0, 4, 4, h, C.blackMetal),
      box(x, 0, 0, 4, d - 8, 2, C.blackMetal),
      box(x, 0, h - 4, 4, d - 8, 4, C.blackMetal),
    ];
  });
}

export const OFFICE_ITEMS: CatalogItem[] = [
  item('desk', 'Schreibtisch', 'office', [140, 70, 75], [
    ...sledFrame(140, 70, 72),
    box(0, -28, 60, 120, 3, 12, C.blackMetal),
    rbox(0, 0, 72, 140, 70, 3, C.white, 0.8),
  ], { againstWall: true }),
  item('standing-desk', 'Sitz-Steh-Schreibtisch', 'office', [160, 80, 75], [
    ...[-1, 1].flatMap((side) => [
      rbox(side * 62, 0, 0, 7, 70, 3, C.darkGrey, 1),
      box(side * 62, 0, 3, 8, 6, 40, C.darkGrey),
      box(side * 62, 0, 43, 6.6, 4.6, 27, C.darkGrey),
    ]),
    box(0, 0, 66, 124, 6, 4, C.darkGrey),
    rbox(0, 0, 70, 160, 80, 2.5, C.oak, 0.8),
    rbox(58, 36, 67, 9, 3, 2.5, C.black, 0.6),
  ], { againstWall: true }),
  item('office-chair', 'Bürostuhl', 'office', [62, 62, 110], [
    ...starBase(30, 3),
    cyl(0, 0, 6, 6, 6, 8, C.blackMetal),
    cyl(0, 0, 14, 4.5, 4.5, 26, C.chrome),
    box(0, -2, 38, 22, 22, 3, C.blackMetal),
    rbox(0, 2, 41, 50, 48, 8, C.darkGrey, 3, { finish: 'fabric' }),
    box(0, -21, 44, 5, 8, 16, C.blackMetal),
    rbox(0, -23.5, 54, 46, 5, 54, C.darkGrey, 3, { pitch: 10, finish: 'fabric' }),
    ...[-1, 1].flatMap((side) => [
      box(side * 24, -2, 46, 3, 4, 18, C.black),
      rbox(side * 24, 1, 64, 6, 24, 3, C.black, 1.2),
    ]),
  ], { seats: [seat(0, 4, 49)] }),
  item('office-shelf', 'Regal', 'office', [80, 40, 180], [
    box(-38.5, 0, 0, 3, 40, 180, C.lightWood),
    box(38.5, 0, 0, 3, 40, 180, C.lightWood),
    box(0, -19.5, 0, 74, 1, 180, C.lightWood),
    ...[0, 44, 88, 132, 177].map((z) => box(0, 0.5, z, 74, 39, 3, C.lightWood)),
    ...folders(-32, 6, 4, 3, ['#3f5f8a', '#c9a35d', '#3f5f8a']),
    ...folders(-30, 5, 4, 47, ['#5f7f63', '#5f7f63', '#e4dfd6']),
    ...folders(-10, 4, 4, 91, ['#a0594a', '#3f4a5a']),
  ], { againstWall: true }),
  item('file-cabinet', 'Rollcontainer', 'office', [42, 58, 60], [
    ...[[-17, -24], [17, -24], [-17, 24], [17, 24]].map(([x, y]) => ball(x!, y!, 0, 5, 5, 5, C.black)),
    ...shift(cabinet(42, 58, 54, C.white, C.white, { rows: [14, 14, 26] }), 0, 0, 5.5),
  ]),
  item('monitor', 'Bildschirm', 'office', [62, 22, 46], [
    rbox(0, 3, 0, 22, 16, 1.2, C.blackMetal, 0.5),
    box(0, -3, 1.2, 4, 3, 16, C.blackMetal),
    box(0, -0.5, 10, 62, 2.5, 36, C.black),
    box(0, 0.9, 10.6, 60.6, 0.3, 34.8, C.screen),
  ], { againstWall: true, elevation: 75 }),
  item('laptop', 'Laptop', 'office', [34, 24, 24], [
    rbox(0, 0.5, 0, 34, 23, 1.5, C.metal, 0.5),
    box(0, 2, 1.5, 28, 10, 0.2, C.black),
    rbox(0, -9.5, 1.6, 34, 0.6, 21, C.metal, 0.25, { pitch: 10 }),
  ], { elevation: 75 }),
];
