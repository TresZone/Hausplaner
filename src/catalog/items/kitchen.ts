import { C, barHandle, barHandleV, box, cabinet, cyl, disc, item, lamp, lathe, prism, rbox, shift } from '../parts';
import type { CatalogItem, Part } from '../types';

/**
 * Kitchen. Every base unit follows the usual measures: 60 cm deep, worktop at 90 cm (4 cm stone on
 * 86 cm units with a 10 cm plinth), wall cabinets from 145 cm. The units are also combined into a
 * complete kitchen run (Küchenzeile).
 */

const BASE = 86;
const TOP = 4;
const PLINTH = 10;

/** Worktop of width w and depth d (front edge at y = d / 2) centered at x. */
const worktop = (x: number, w: number, d = 60): Part => box(x, 0, BASE, w, d, TOP, C.stone);

/** Base unit with drawers or doors; the fronts end 2 cm behind the worktop edge. */
function baseUnit(x: number, w: number, rows: readonly number[], columns = 1): Part[] {
  return [...shift(cabinet(w, 58, BASE, C.white, C.offWhite, { rows, columns, plinth: PLINTH }), x, -1, 0), worktop(x, w)];
}

/** Sink unit: worktop with a cut-out, steel sink with a hollow, high arch mixer. */
function sinkUnit(x: number, w = 80): Part[] {
  const side = (w - 50) / 2;
  return [
    ...shift(cabinet(w, 58, BASE, C.white, C.offWhite, { rows: [BASE - PLINTH], columns: 2, plinth: PLINTH }), x, -1, 0),
    box(x, -26, BASE, w, 8, TOP, C.stone),
    box(x, 26, BASE, w, 8, TOP, C.stone),
    box(x - 25 - side / 2, 0, BASE, side, 44, TOP, C.stone),
    box(x + 25 + side / 2, 0, BASE, side, 44, TOP, C.stone),
    prism(x, 0, 70, 50, 44, 20.4, C.metal, { radius: 2, hollow: { rim: 3, depth: 19, radius: 5, taper: 1, bottomRadius: 3 } }),
    cyl(x, 0, 71.4, 6, 6, 0.3, C.chrome),
    cyl(x, -26, 90, 5.5, 5.5, 2, C.chrome),
    cyl(x, -26, 92, 3.4, 3.4, 19, C.chrome),
    rbox(x, -19.5, 108, 3.4, 16, 3.4, C.chrome, 1.6),
    cyl(x, -12.5, 101, 2.6, 2.6, 7.5, C.chrome),
    rbox(x + 3.5, -26, 103, 4, 1.6, 1.6, C.chrome, 0.7),
  ];
}

/** Oven with a glass window below a ceramic hob. */
function stoveUnit(x: number): Part[] {
  return [
    box(x, -5, 0, 58, 46, PLINTH, C.darkGrey),
    box(x, -2, PLINTH, 60, 56, BASE - PLINTH, C.blackMetal),
    box(x, 26.5, 12, 59, 1, 63.6, C.metal),
    box(x, 27.2, 22, 44, 0.6, 36, C.darkGlass),
    barHandle(x, 27, 70, 44),
    box(x, 26.5, 76, 59, 1, 9, C.blackMetal),
    ...[-20, -8, 8, 20].map((dx) => disc(x + dx, 27.5, 80.5, 3.4, 1.6, C.chrome)),
    worktop(x, 60),
    box(x, 0, 90, 56, 50, 0.6, C.hob),
    cyl(x - 14, -11, 90.6, 18, 18, 0.1, C.darkGrey),
    cyl(x + 14, -11, 90.6, 14, 14, 0.1, C.darkGrey),
    cyl(x - 14, 11, 90.6, 14, 14, 0.1, C.darkGrey),
    cyl(x + 14, 11, 90.6, 18, 18, 0.1, C.darkGrey),
  ];
}

/** Integrated dishwasher: one tall front with the handle at the top, like the cabinets next to it. */
function dishwasherUnit(x: number): Part[] {
  return [...shift(cabinet(60, 58, BASE, C.white, C.offWhite, { rows: [BASE - PLINTH], plinth: PLINTH }), x, -1, 0), worktop(x, 60)];
}

/** Fridge-freezer: rounded steel body, two doors with long handles. */
function fridgeUnit(x: number, depth = 68): Part[] {
  const front = depth / 2 - 4;
  return [
    rbox(x, -2, 0, 60, depth - 4, 200, C.metal, 1.5),
    box(x, front + 1, 2, 58, 2, 126, C.fridgeDoor),
    box(x, front + 1, 129.4, 58, 2, 68.6, C.fridgeDoor),
    barHandleV(x - 24, front + 2, 100, 50),
    barHandleV(x - 24, front + 2, 152, 30),
    box(x + 15, front + 2.2, 170, 14, 0.4, 7, C.screen),
  ];
}

/** Wall cabinet row piece (doors with handles at the bottom). */
const wallUnit = (x: number, w: number, z: number, doors = w > 60 ? 2 : 1): Part[] =>
  shift(cabinet(w, 35, 70, C.white, C.offWhite, { rows: [70], columns: doors, handleLow: true }), x, 0, z);

/** Chimney hood: steel canopy with lights below and the chimney up to `top`. */
function hood(x: number, y: number, z: number, top: number): Part[] {
  return [
    rbox(x, y, z + 0.4, 60, 48, 7, C.metal, 1.5),
    box(x, y - 10, z + 7.4, 26, 24, top - z - 7.4, C.metal),
    box(x - 18, y + 10, z, 12, 4, 0.4, C.shade, { glow: true }),
    box(x + 18, y + 10, z, 12, 4, 0.4, C.shade, { glow: true }),
  ];
}

export const KITCHEN_ITEMS: CatalogItem[] = [
  item('kitchen-base', 'Unterschrank', 'kitchen', [60, 60, 90], baseUnit(0, 60, [60, 16]), { againstWall: true }),
  item('kitchen-drawers', 'Schubladenschrank', 'kitchen', [60, 60, 90], baseUnit(0, 60, [25, 25, 26]), { againstWall: true }),
  item('kitchen-sink', 'Spüle', 'kitchen', [80, 60, 112], sinkUnit(0), { againstWall: true }),
  item('stove', 'Herd mit Kochfeld', 'kitchen', [60, 60, 91], stoveUnit(0), { againstWall: true }),
  item('dishwasher', 'Geschirrspüler', 'kitchen', [60, 60, 90], dishwasherUnit(0), { againstWall: true }),
  item('fridge', 'Kühlschrank', 'kitchen', [60, 68, 200], fridgeUnit(0), { againstWall: true }),
  item('tall-cabinet', 'Hochschrank', 'kitchen', [60, 60, 220], cabinet(60, 60, 220, C.white, C.offWhite, { rows: [100, 110], plinth: PLINTH }), {
    againstWall: true,
  }),
  item('tall-oven', 'Hochschrank mit Backofen', 'kitchen', [60, 60, 220], [
    box(0, -5, 0, 58, 50, PLINTH, C.darkGrey),
    box(0, -2, PLINTH, 60, 56, 210, C.white),
    box(0, 27, PLINTH + 0.4, 59.2, 2, 59.2, C.offWhite),
    barHandle(0, 28, 60, 30),
    // Oven and microwave at eye level
    box(0, 26.5, 70.4, 59, 1, 59.2, C.metal),
    box(0, 27.2, 78, 44, 0.6, 36, C.darkGlass),
    barHandle(0, 27, 122, 44),
    box(0, 26.5, 130, 59, 1, 38, C.metal),
    box(-6, 27.2, 134, 38, 0.6, 28, C.darkGlass),
    box(20, 27.2, 140, 8, 0.6, 18, C.screen),
    box(0, 27, 168.4, 59.2, 2, 51.2, C.offWhite),
    barHandle(0, 28, 175, 30),
  ], { againstWall: true }),
  item('wall-cabinet', 'Oberschrank', 'kitchen', [80, 35, 70], wallUnit(0, 80, 0), { againstWall: true, elevation: 145 }),
  item('range-hood', 'Dunstabzugshaube', 'kitchen', [60, 50, 90], hood(0, 1, 0, 90), {
    againstWall: true,
    elevation: 150,
    light: lamp(0, 10, -2, 20, 60),
  }),
  item('kitchen-island', 'Kücheninsel', 'kitchen', [180, 90, 92], [
    // Cabinets on the kitchen side, overhang for bar stools on the other
    ...shift(cabinet(160, 60, 88, C.white, C.offWhite, { rows: [62, 16], columns: 4, plinth: PLINTH }), 0, 15, 0),
    box(0, 0, 88, 180, 90, TOP, C.stone),
  ]),
  item('kitchen-corner', 'Eckunterschrank', 'kitchen', [110, 110, 90], [
    // L-shaped: along the back wall and down the left wall; doors on the inside
    ...shift(cabinet(50, 58, BASE, C.white, C.offWhite, { rows: [60, 16], plinth: PLINTH }), 30, -26, 0),
    box(-25, -26, PLINTH, 60, 58, BASE - PLINTH, C.white),
    ...shift(cabinet(50, 58, BASE, C.white, C.offWhite, { rows: [60, 16], plinth: PLINTH }), 0, 0, 0).map((p) => ({
      ...p,
      // turn the unit by 90°: it faces right, along the left wall
      x: -26 + p.y,
      y: 30 + p.x,
      w: p.d,
      d: p.w,
    })),
    box(0, -25, BASE, 110, 60, TOP, C.stone),
    box(-25, 30, BASE, 60, 50, TOP, C.stone),
  ], { againstWall: true }),
  item('kitchen-row', 'Küchenzeile, komplett', 'kitchen', [300, 65, 220], [
    // Fridge | sink | dishwasher | stove | drawers, wall cabinets and hood above
    ...fridgeUnit(-120, 65),
    ...shift([...sinkUnit(-50), ...dishwasherUnit(20), ...stoveUnit(80), ...baseUnit(130, 40, [25, 25, 26])], 0, 2.5, 0),
    ...wallUnit(-50, 80, 145).map((p) => ({ ...p, y: p.y - 15 })),
    ...wallUnit(20, 60, 145).map((p) => ({ ...p, y: p.y - 15 })),
    ...wallUnit(130, 40, 145).map((p) => ({ ...p, y: p.y - 15 })),
    ...hood(80, -7.5, 150, 220),
    box(-120, -2, 200, 60, 61, 20, C.white),
  ], { againstWall: true, light: lamp(80, 3, 148, 20, 60) }),
  item('bar-stool', 'Barhocker', 'kitchen', [40, 40, 75], [
    cyl(0, 0, 0, 36, 36, 1.5, C.chrome),
    cyl(0, 0, 1.5, 5, 5, 63, C.chrome),
    prism(0, 0, 25, 34, 34, 2, C.chrome, { radius: 17, hollow: { rim: 2.5, depth: 0, through: true, radius: 14 } }),
    lathe(0, 0, 64, 38, 38, 11, C.leather, [[0, 0], [0.3, 0], [0.47, 0.5], [0.5, 0.9], [0.45, 1], [0, 1]]),
  ]),
];
