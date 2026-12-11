import { C, barHandle, barHandleV, box, cabinet, cyl, disc, fittedItem, item, lamp, lathe, prism, rbox, seat, shift } from '../parts';
import { foldParts } from '../folding';
import type { CatalogItem, FitSize, FoldHinge, Part } from '../types';

/**
 * Kitchen. Every base unit follows the usual measures: 60 cm deep, worktop at 90 cm (4 cm stone on
 * 86 cm units with a 10 cm plinth), wall cabinets from 145 cm. The units are also combined into a
 * complete kitchen run (Küchenzeile).
 */

const BASE = 86;
const TOP = 4;
const PLINTH = 10;

/** Worktop of width w and depth d (front edge at y = d / 2) centered at x. */
const worktop = (x: number, w: number, d = 60): Part => box(x, 0, BASE, w, d, TOP, C.stone, { role: 'worktop' });

/** Base unit with drawers or doors; the fronts end 2 cm behind the worktop edge. */
function baseUnit(x: number, w: number, rows: readonly number[], columns = 1): Part[] {
  return [...shift(cabinet(w, 58, BASE, C.white, C.offWhite, { rows, columns, plinth: PLINTH }), x, -1, 0), worktop(x, w)];
}

/** Sink unit: worktop with a cut-out, steel sink with a hollow, high arch mixer. */
function sinkUnit(x: number, w = 80): Part[] {
  const side = (w - 50) / 2;
  return [
    ...shift(cabinet(w, 58, BASE, C.white, C.offWhite, { rows: [BASE - PLINTH], columns: 2, plinth: PLINTH }), x, -1, 0),
    // Worktop around the cut-out
    box(x, -26, BASE, w, 8, TOP, C.stone, { role: 'worktop' }),
    box(x, 26, BASE, w, 8, TOP, C.stone, { role: 'worktop' }),
    box(x - 25 - side / 2, 0, BASE, side, 44, TOP, C.stone, { role: 'worktop' }),
    box(x + 25 + side / 2, 0, BASE, side, 44, TOP, C.stone, { role: 'worktop' }),
    prism(x, 0, 70, 50, 44, 20.4, C.metal, { radius: 2, hollow: { rim: 3, depth: 19, radius: 5, taper: 1, bottomRadius: 3 } }),
    cyl(x, 0, 71.4, 6, 6, 0.3, C.chrome),
    cyl(x, -26, 90, 5.5, 5.5, 2, C.chrome),
    cyl(x, -26, 92, 3.4, 3.4, 19, C.chrome),
    rbox(x, -19.5, 108, 3.4, 16, 3.4, C.chrome, 1.6),
    cyl(x, -12.5, 101, 2.6, 2.6, 7.5, C.chrome),
    rbox(x + 3.5, -26, 103, 4, 1.6, 1.6, C.chrome, 0.7),
  ];
}

/** Thickness of the folding table's top and depth of the batten it hangs on (cm). */
const LEAF = 3;
const BATTEN = 4;
const BATTEN_HEIGHT = 10;

/**
 * Wall-mounted folding table (Klapptisch): a batten on the wall carries the top on hinges; open, a folding
 * leg holds the front. Folding, the leg first folds against the underside and slides together, then the
 * top swings down in front of the batten. The open parts carry their hinges (Part.fold), so the 3D view can
 * fold them while walking; `folded` gives the parts in the folded state (plan symbol, walking).
 * A deep top that would hit the floor stops at the angle where it almost touches it.
 */
export function wallTable({ width: w, depth: d, height: h, folded }: FitSize): Part[] {
  const back = -d / 2;
  const underside = h - LEAF;
  const leafDepth = d - BATTEN;
  const leafAngle = leafDepth <= underside - 1 ? 90 : (Math.asin(Math.max(0, underside - 1) / leafDepth) * 180) / Math.PI;
  // First the leg folds against the underside, then the top swings down
  const leaf: FoldHinge = { y: back + BATTEN, z: underside, angle: leafAngle, from: 0.4 };
  const legY = d / 2 - 10;
  const legHinge: FoldHinge = { y: legY, z: underside - 1.5, angle: 90, to: 0.4 };
  // Folded, the leg lies between the top and the wall, up to just below the batten
  const legLength = underside - 1.5;
  const shrink = Math.min(1, Math.max(0.1, (legY - leaf.y - BATTEN_HEIGHT - 1) / legLength));
  const withTop = { fold: { hinges: [leaf] } };
  const withLeg = { fold: { hinges: [legHinge, leaf], shrink } };
  const parts: Part[] = [
    box(0, back + BATTEN / 2, underside - BATTEN_HEIGHT, w, BATTEN, BATTEN_HEIGHT, C.oak),
    // Hinge knuckles on the front edge of the batten
    ...[-1, 1].map((side) => cyl(side * (w / 2 - 12), back + BATTEN, underside - 5, 2, 2, 8, C.metal, { pitch: 90, rotation: 90 })),
    { ...rbox(0, back + BATTEN + leafDepth / 2, underside, w, leafDepth, LEAF, C.oak, 0.5), ...withTop },
    // Folding leg in the middle of the front edge, with its hinge plate and a rubber foot
    { ...box(0, legY, underside - 1.5, 10, 6, 1.5, C.metal), ...withTop },
    { ...cyl(0, legY, 1, 3.5, 3.5, underside - 2.5, C.metal), ...withLeg },
    { ...cyl(0, legY, 0, 5, 5, 1, C.darkGrey), ...withLeg },
  ];
  return folded ? foldParts(parts) : parts;
}

/** Oven with a glass window below a ceramic hob. */
function stoveUnit(x: number): Part[] {
  return [
    box(x, -5, 0, 58, 46, PLINTH, C.darkGrey, { role: 'plinth' }),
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

/** Base unit with three drawers and a flush black induction hob with touch controls. */
function inductionUnit(x: number, w = 80): Part[] {
  return [
    ...baseUnit(x, w, [25, 25, 26]),
    box(x, 0, 90, w - 4, 52, 0.4, C.hob),
    box(x, 22, 90.4, w * 0.5, 3, 0.05, '#3a3e44'),
    ...[[-0.22, -10], [0.22, -10], [-0.22, 10], [0.22, 10]].map(([fx, fy]) => cyl(x + fx! * w, fy!, 90.4, 19, 19, 0.05, '#2a2d31')),
  ];
}

/** Hob with a downdraft extractor in the middle (no hood needed) on a base unit. */
function downdraftUnit(x: number, w = 80): Part[] {
  return [
    ...baseUnit(x, w, [25, 25, 26]),
    box(x, 0, 90, w - 4, 52, 0.4, C.hob),
    box(x, -2, 90.2, 12, 46, 0.3, '#3a3e44'),
    ...[-1, 1].flatMap((side) => [cyl(x + side * w * 0.27, -11, 90.4, 18, 18, 0.05, '#2a2d31'), cyl(x + side * w * 0.27, 11, 90.4, 18, 18, 0.05, '#2a2d31')]),
    box(x, 22, 90.4, 10, 3, 0.05, '#3a3e44'),
  ];
}

/** Gap between neighbouring fronts (cm). */
const FRONT_GAP = 0.4;

/**
 * L-shaped corner base unit (Eckunterschrank) for the back-left corner: one leg along the back wall, one
 * along the left wall, both as deep as the other base units. The two fronts meet at the inner corner and
 * open together as a folding door (Falttür), behind it there is room for a carousel. The worktop and the
 * plinth run around the corner and join the units next to it (see kitchenRuns.ts). Mirror it for the
 * right-hand corner.
 */
export function cornerBaseUnit({ width: w, depth: d, height: h }: FitSize): Part[] {
  const leg = Math.max(20, Math.min(60, w - 10, d - 10));
  const left = -w / 2;
  const back = -d / 2;
  const body = h - TOP;
  // Like the straight units: fronts 4 cm behind the worktop edge, plinth 9 cm behind the fronts
  const frontFace = leg - 4;
  const plinthDepth = leg - 13;
  const doorZ = PLINTH + FRONT_GAP;
  const doorH = body - PLINTH - FRONT_GAP * 2;
  const backDoorW = w / 2 - FRONT_GAP - (left + frontFace - 2);
  const sideDoorD = d / 2 - FRONT_GAP - (back + frontFace + FRONT_GAP);
  return [
    // Plinth along both walls
    box(0, back + 1 + plinthDepth / 2, 0, w - 2, plinthDepth, PLINTH, C.darkGrey, { role: 'plinth' }),
    box(left + 1 + plinthDepth / 2, (back + 1 + plinthDepth + d / 2 - 1) / 2, 0, plinthDepth, d / 2 - 1 - (back + 1 + plinthDepth), PLINTH, C.darkGrey, {
      role: 'plinth',
    }),
    // Carcass: both legs, the fronts overlap it a little
    box(0, back + (frontFace - 1.95) / 2, PLINTH, w, frontFace - 1.95, body - PLINTH, C.white),
    box(left + (frontFace - 1.95) / 2, (back + frontFace - 2 + d / 2) / 2, PLINTH, frontFace - 1.95, d / 2 - (back + frontFace - 2), body - PLINTH, C.white),
    // Folding door: one front along each leg, meeting at the inner corner
    box(w / 2 - FRONT_GAP - backDoorW / 2, back + frontFace - 1, doorZ, backDoorW, 2, doorH, C.offWhite),
    box(left + frontFace - 1, back + frontFace + FRONT_GAP + sideDoorD / 2, doorZ, 2, sideDoorD, doorH, C.offWhite),
    barHandleV(w / 2 - 6, back + frontFace, body - 22, Math.min(30, doorH * 0.4)),
    // Worktop around the corner
    box(0, back + leg / 2, body, w, leg, TOP, C.stone, { role: 'worktop' }),
    box(left + leg / 2, (back + leg + d / 2) / 2, body, leg, d / 2 - back - leg, TOP, C.stone, { role: 'worktop' }),
  ];
}

/**
 * L-shaped corner wall cabinet (Eck-Oberschrank) for the back-left corner, as deep as the other wall
 * cabinets, with a folding door at the inner corner and the handle at the bottom.
 */
export function cornerWallUnit({ width: w, depth: d, height: h }: FitSize): Part[] {
  const leg = Math.max(15, Math.min(35, w - 10, d - 10));
  const left = -w / 2;
  const back = -d / 2;
  const carcass = leg - 2;
  const doorH = h - FRONT_GAP * 2;
  const backDoorW = w / 2 - FRONT_GAP - (left + carcass);
  const sideDoorD = d / 2 - FRONT_GAP - (back + leg + FRONT_GAP);
  return [
    box(0, back + (carcass + 0.05) / 2, 0, w, carcass + 0.05, h, C.white),
    box(left + (carcass + 0.05) / 2, (back + carcass + d / 2) / 2, 0, carcass + 0.05, d / 2 - back - carcass, h, C.white),
    box(w / 2 - FRONT_GAP - backDoorW / 2, back + carcass + 1, FRONT_GAP, backDoorW, 2, doorH, C.offWhite),
    box(left + carcass + 1, back + leg + FRONT_GAP + sideDoorD / 2, FRONT_GAP, 2, sideDoorD, doorH, C.offWhite),
    barHandleV(w / 2 - 6, back + leg, 16, Math.min(20, doorH * 0.3)),
  ];
}

/**
 * Kitchen island without an overhang: cabinets with drawers on the front, a closed back and a worktop
 * flush with the body. It adapts to its size: one column of drawers about every 60 cm.
 */
function flushIsland({ width: w, depth: d, height: h }: FitSize): Part[] {
  const columns = Math.max(1, Math.round(w / 60));
  const body = h - TOP;
  const drawers = body - PLINTH;
  const rows = [drawers * 0.3, drawers * 0.33, drawers * 0.37];
  return [
    ...shift(cabinet(w, d, body, C.white, C.offWhite, { rows, columns, plinth: PLINTH, handle: 'none' }), 0, 0, 0),
    // Closed back and sides (the plinth is recessed all around)
    box(0, -d / 2 + 1, PLINTH, w, 2, drawers, C.white),
    box(0, 0, body, w, d, TOP, C.stone, { role: 'worktop' }),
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
    box(0, -5, 0, 58, 50, PLINTH, C.darkGrey, { role: 'plinth' }),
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
    box(0, 0, 88, 180, 90, TOP, C.stone, { role: 'worktop' }),
  ]),
  fittedItem('kitchen-corner', 'Eckunterschrank, groß', 'kitchen', [110, 110, 90], cornerBaseUnit, {
    againstWall: true,
    keywords: ['Eckschrank', 'Ecke', 'L-Form', 'Falttür', 'Karussell'],
  }),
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
  ], { seats: [seat(0, 0, 75)] }),
  item('fridge-side-by-side', 'Side-by-Side-Kühlschrank', 'kitchen', [91, 72, 178], [
    rbox(0, -3, 0, 91, 66, 178, C.metal, 1.5),
    // Freezer on the left (with water and ice dispenser), fridge on the right
    box(-22.6, 31, 2, 45, 2, 174, C.fridgeDoor),
    box(22.6, 31, 2, 45, 2, 174, C.fridgeDoor),
    barHandleV(-2.5, 32, 120, 60),
    barHandleV(2.5, 32, 120, 60),
    box(-23, 32.1, 100, 20, 0.6, 32, C.darkGlass),
    box(-23, 32.2, 126, 12, 0.5, 4, C.screen),
  ], { againstWall: true, keywords: ['Kühlschrank', 'Side by Side', 'amerikanisch', 'zwei Türen', 'Eiswürfel', 'Kühl-Gefrier-Kombination'] }),
  item('cooktop-induction', 'Induktionskochfeld mit Schubladen', 'kitchen', [80, 60, 91], inductionUnit(0), { againstWall: true }),
  item('cooktop-downdraft', 'Kochfeld mit Muldenlüfter', 'kitchen', [80, 60, 91], downdraftUnit(0), { againstWall: true }),
  item('tall-fridge-cabinet', 'Hochschrank mit Einbaukühlschrank', 'kitchen', [60, 60, 220], [
    ...cabinet(60, 60, 220, C.white, C.offWhite, { rows: [122, 40, 48], plinth: PLINTH }),
  ], { againstWall: true }),
  item('tall-cabinet-double', 'Hochschrank, doppelt', 'kitchen', [120, 60, 220], cabinet(120, 60, 220, C.white, C.offWhite, { rows: [100, 110], columns: 2, plinth: PLINTH }), {
    againstWall: true,
  }),
  item('wall-cabinet-glass', 'Oberschrank mit Glastür', 'kitchen', [60, 35, 70], [
    box(0, -2.5, 0, 60, 30, 70, C.white),
    // Door frame around the glass, a glass shelf inside
    box(0, 13.5, 0.6, 59, 2, 2.6, C.offWhite),
    box(0, 13.5, 66.8, 59, 2, 2.6, C.offWhite),
    box(-28.2, 13.5, 3.2, 2.6, 2, 63.6, C.offWhite),
    box(28.2, 13.5, 3.2, 2.6, 2, 63.6, C.offWhite),
    box(0, 13.5, 3.2, 53.8, 1, 63.6, C.glass, { opacity: 0.35 }),
    box(0, -2.5, 34, 56, 28, 1.5, C.white),
    barHandle(0, 14.5, 6, 16),
  ], { againstWall: true, elevation: 145 }),
  item('wall-shelf-kitchen', 'Wandboard mit Gläsern', 'kitchen', [80, 25, 28], [
    ...[-30, 30].map((x) => box(x, -10, 0, 3, 5, 6, C.blackMetal)),
    box(0, 0, 6, 80, 25, 3, C.oak),
    ...[-28, -18, -8].map((x) => lathe(x, 0, 9, 8, 8, 16, C.glass, [[0, 0], [0.45, 0], [0.5, 0.9], [0.4, 1], [0, 1]], { opacity: 0.5 })),
    ...[10, 22, 32].map((x, i) => lathe(x, 0, 9, 10, 10, 12 + i * 2, i % 2 ? C.ceramic : '#d8d2c6', [[0, 0], [0.5, 0], [0.5, 1], [0, 1]])),
  ], { againstWall: true, elevation: 144 }),
  fittedItem('kitchen-island-flush', 'Kücheninsel ohne Überstand', 'kitchen', [180, 90, 92], flushIsland),
  fittedItem('wall-table', 'Klapptisch', 'kitchen', [80, 60, 75], wallTable, {
    againstWall: true,
    collision: 'parts',
    foldable: true,
    keywords: ['Wandklapptisch', 'Tisch', 'klappbar', 'Esstisch', 'Wandtisch', 'zuklappen', 'aufklappen'],
  }),
  item('fridge-french-door', 'Kühlschrank mit Doppeltür (French Door)', 'kitchen', [91, 74, 178], [
    rbox(0, -3, 0, 91, 68, 178, C.metal, 1.5),
    // Two fridge doors that meet in the middle, a wide freezer drawer below
    box(-22.6, 32, 70, 45, 2, 106, C.fridgeDoor),
    box(22.6, 32, 70, 45, 2, 106, C.fridgeDoor),
    box(0, 32, 2, 90.4, 2, 66, C.fridgeDoor),
    barHandleV(-3.5, 33, 140, 55),
    barHandleV(3.5, 33, 140, 55),
    barHandle(0, 33, 60, 60),
    box(-30, 33.15, 155, 10, 0.3, 5, C.screen),
  ], { againstWall: true, keywords: ['Kühlschrank', 'Side by Side', 'amerikanisch', 'Doppeltür', 'Kühl-Gefrier-Kombination'] }),
  fittedItem('kitchen-corner-carousel', 'Eckunterschrank mit Karussell', 'kitchen', [90, 90, 90], cornerBaseUnit, {
    againstWall: true,
    keywords: ['Eckschrank', 'Ecke', 'L-Form', 'Falttür', 'Drehboden', 'Unterschrank'],
  }),
  fittedItem('wall-cabinet-corner', 'Eck-Oberschrank', 'kitchen', [65, 65, 70], cornerWallUnit, {
    againstWall: true,
    elevation: 145,
    keywords: ['Eckschrank', 'Ecke', 'Hängeschrank', 'Hängeschrank Ecke', 'L-Form', 'Falttür', 'Oberschrank'],
  }),
];
