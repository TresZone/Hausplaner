import { C, box, cabinet, cyl, disc, fireLight, fittedItem, item, lathe, legs, rbox, seat, shift, taperedLegs, woodFire } from '../parts';
import { CHAIR_ITEMS } from './chairs';
import { TABLE_BENCHES, TABLE_ITEMS } from './tables';
import type { CatalogItem, Finish, FitSize, Part, Seat } from '../types';

/** Living and dining: sofas with real cushions, tables, storage, TV, fireplace, piano. */

/**
 * Sofa facing the front (+y): legs, upholstered base, rounded backrest and armrests, separate seat
 * cushions, back cushions leaning back and two throw pillows.
 */
export function sofa(
  w: number,
  d: number,
  h: number,
  seats: number,
  fabric: string,
  cushion: string,
  options: { finish?: Finish; pillow?: string; legColor?: string } = {},
): Part[] {
  const finish = { finish: options.finish ?? 'fabric' } as const;
  const arm = 18;
  const back = 20;
  const innerW = w - 2 * arm;
  const seatW = innerW / seats;
  const parts: Part[] = [
    ...taperedLegs(w - 8, d - 8, 12, 4.5, options.legColor ?? C.walnut),
    rbox(0, 0, 12, w, d, 22, fabric, 3, finish),
    rbox(0, -d / 2 + back / 2, 12, w, back, h - 12, fabric, 5, finish),
    rbox(-w / 2 + arm / 2, back / 2, 12, arm, d - back, 50, fabric, 6, finish),
    rbox(w / 2 - arm / 2, back / 2, 12, arm, d - back, 50, fabric, 6, finish),
  ];
  for (let i = 0; i < seats; i++) {
    const x = -innerW / 2 + seatW * (i + 0.5);
    parts.push(rbox(x, back / 2 + 1, 34, seatW - 1.5, d - back - 4, 13, cushion, 5, finish));
    // Back cushions lean back against the backrest
    parts.push(rbox(x, -d / 2 + back + 7, 47, seatW - 3, 14, h - 52, cushion, 6, { ...finish, pitch: 12 }));
  }
  if (options.pillow && innerW > 80) {
    for (const side of [-1, 1]) {
      parts.push(rbox(side * (innerW / 2 - 24), -d / 2 + back + 20, 47, 42, 12, 36, options.pillow, 7, { pitch: 20 }));
    }
  }
  return parts;
}

/** Places to sit on a sofa made by `sofa()`: one per seat cushion, on top of the cushion. */
export function sofaSeats(w: number, d: number, seats: number): Seat[] {
  const innerW = w - 36;
  const seatW = innerW / seats;
  return Array.from({ length: seats }, (_, i) => seat(-innerW / 2 + seatW * (i + 0.5), Math.min(d / 2 - 28, 12), 47));
}

/** Where the glass of a built-in fireplace begins and how high it is (cm). */
const HEARTH = { z: 42, h: 48 };
const BREAST = { color: '#ece8e0', extra: { finish: 'paint', zone: 'body', sharp: true } } as const;
const FIREBRICK = { finish: 'stone', zone: 'fixed' } as const;

/**
 * Built-in fireplace in a chimney breast up to the ceiling: a wide glass front on a floating hearth shelf, a
 * niche for logs beside it. Wider ones get a wider fire; the glass keeps its height.
 */
export function wallFireplace({ width: w, depth: d, height: h }: FitSize): Part[] {
  const { z, h: glass } = HEARTH;
  const niche = w >= 150 ? 34 : 0;
  const fire = Math.min(110, w - niche - 50);
  // The fire sits in the middle of what the niche leaves
  const x = -niche / 2;
  const front = d / 2 - 4;
  const block = (from: number, to: number, bottom: number, top: number): Part =>
    box((from + to) / 2, -2, bottom, to - from, d - 4, top - bottom, BREAST.color, BREAST.extra);
  const left = x - fire / 2, right = x + fire / 2;
  const nicheLeft = w / 2 - niche - 9, nicheRight = w / 2 - 9;
  const parts: Part[] = [
    block(-w / 2, w / 2, 0, z - 6),
    block(-w / 2, left, z, z + glass),
    block(right, niche ? nicheLeft : w / 2, z, z + glass),
    block(-w / 2, w / 2, z + glass, h),
    // Firebox behind the glass, lined with firebrick
    box(x, -d / 2 + 2, z, fire, 4, glass, '#3a3632', FIREBRICK),
    ...[-1, 1].map((side) => box(x + side * (fire / 2 - 0.6), 0, z, 1.2, d - 8, glass, '#3a3632', FIREBRICK)),
    box(x, front + 0.6, z + 1, fire - 2, 0.6, glass - 2, C.darkGlass, { opacity: 0.22 }),
    ...[z, z + glass - 2].map((at) => box(x, front + 0.6, at, fire + 3, 1.6, 2, C.blackMetal)),
    ...[-1, 1].map((side) => box(x + side * (fire / 2 + 0.6), front + 0.6, z, 1.8, 1.6, glass, C.blackMetal)),
    // Hearth shelf over the whole width
    rbox(0, 0, z - 6, w, d, 6, C.stone, 0.6, { finish: 'stone', zone: 'top' }),
    ...woodFire(x, 0, z + 0.5, Math.min(60, fire * 0.55), 22, 24),
  ];
  if (niche) {
    parts.push(
      block(nicheRight, w / 2, z, z + glass),
      box((nicheLeft + nicheRight) / 2, -d / 2 + 2, z, niche, 4, glass, '#3a3632', FIREBRICK),
      // Split logs, their pale ends to the front
      ...[0, 1, 2, 3].flatMap((row) => [0, 1, 2].map((column) =>
        disc(nicheLeft + 6 + column * 11 + (row % 2 ? 3 : 0), 2, z + 5.4 + row * 9.4, 9.6, d - 14, column % 2 ? C.lightWood : C.wood, { finish: 'wood', zone: 'fixed' }))),
    );
  }
  return parts;
}

/** Built-in fireplace in a free corner of the breast: glass on the front and on the right side. */
export function cornerFireplace({ width: w, depth: d, height: h }: FitSize): Part[] {
  const { z, h: glass } = HEARTH;
  const back = Math.max(14, w * 0.18);
  const fire = w - back;
  const x = back / 2;
  const rear = 8;
  return [
    box(0, 0, 0, w, d, z - 6, BREAST.color, BREAST.extra),
    rbox(0, 0, z - 6, w, d, 6, C.stone, 0.6, { finish: 'stone', zone: 'top' }),
    box(-w / 2 + back / 2, 0, z, back, d, glass, BREAST.color, BREAST.extra),
    box(x, -d / 2 + rear / 2, z, fire, rear, glass, '#3a3632', FIREBRICK),
    box(0, 0, z + glass, w, d, h - z - glass, BREAST.color, BREAST.extra),
    box(x, d / 2 - 1.4, z + 1, fire - 3, 0.6, glass - 2, C.darkGlass, { opacity: 0.22 }),
    box(w / 2 - 1.4, rear / 2, z + 1, 0.6, d - rear - 3, glass - 2, C.darkGlass, { opacity: 0.22 }),
    ...[z, z + glass - 2].flatMap((at) => [
      box(x, d / 2 - 1.2, at, fire, 1.8, 2, C.blackMetal),
      box(w / 2 - 1.2, rear / 2, at, 1.8, d - rear, 2, C.blackMetal),
    ]),
    box(-w / 2 + back + 0.8, d / 2 - 1.2, z, 1.6, 1.8, glass, C.blackMetal),
    ...woodFire(x, 4, z + 0.5, Math.min(56, fire * 0.55), 24, 24),
  ];
}

/**
 * Open shelf without books that adapts to its size: a side wall every 100 cm at most and a board about
 * every 36 cm, so a wider or taller shelf gets more compartments instead of stretched ones.
 */
export function openShelf({ width: w, depth: d, height: h, openLeft, openRight }: FitSize, color: string): Part[] {
  const sides = Math.max(1, Math.ceil((w - 6) / 100));
  const bay = (w - 3) / sides;
  // Without a side panel the boards and the back reach the edge, so they join the next shelf
  const left = openLeft ? -w / 2 : -w / 2 + 3;
  const right = openRight ? w / 2 : w / 2 - 3;
  const parts: Part[] = [box((left + right) / 2, -d / 2 + 0.5, 0, right - left, 1, h, color)];
  for (let i = 0; i <= sides; i++) {
    if ((i === 0 && openLeft) || (i === sides && openRight)) continue;
    parts.push(box(-w / 2 + 1.5 + bay * i, 0, 0, 3, d, h, color));
  }
  const boards = Math.max(1, Math.round((h - 3) / 36));
  const step = (h - 3) / boards;
  for (let i = 0; i <= boards; i++) parts.push(box((left + right) / 2, 0.5, step * i, right - left, d - 1, 3, color));
  return parts;
}

/**
 * Open corner shelf (Eckregal) for an inner corner: one arm along the back wall, one along the left wall,
 * the boards run through the corner without a panel in between. The arm ends have side panels unless they
 * are left out (left = end of the left arm at the front, right = end of the back arm).
 */
export function cornerShelf({ width: w, depth: d, height: h, openLeft, openRight }: FitSize, color: string): Part[] {
  const arm = Math.min(35, w / 2, d / 2);
  const back = -d / 2;
  const side = -w / 2;
  const right = openRight ? w / 2 : w / 2 - 3;
  const front = openLeft ? d / 2 : d / 2 - 3;
  const parts: Part[] = [
    // Back panels along both walls
    box((side + 1 + right) / 2, back + 0.5, 0, right - side - 1, 1, h, color),
    box(side + 0.5, (back + front) / 2, 0, 1, front - back, h, color),
  ];
  if (!openRight) parts.push(box(w / 2 - 1.5, back + arm / 2, 0, 3, arm, h, color));
  if (!openLeft) parts.push(box(side + arm / 2, d / 2 - 1.5, 0, arm, 3, h, color));
  const boards = Math.max(1, Math.round((h - 3) / 36));
  const step = (h - 3) / boards;
  for (let i = 0; i <= boards; i++) {
    const z = step * i;
    parts.push(
      box((side + 1 + right) / 2, back + 1 + (arm - 1) / 2, z, right - side - 1, arm - 1, 3, color),
      box(side + 1 + (arm - 1) / 2, (back + arm + front) / 2, z, arm - 1, front - back - arm, 3, color),
    );
  }
  return parts;
}

/** Rows of books on a shelf board: varied widths, heights and colors (always the same pattern). */
function books(x0: number, x1: number, y: number, z: number, maxH: number, depth: number, seed: number): Part[] {
  const colors = ['#a0594a', '#56708f', '#c9a35d', '#5f7f63', '#e4dfd6', '#3f4a5a', '#b5835a'];
  const parts: Part[] = [];
  let x = x0;
  let n = seed;
  while (x < x1 - 2) {
    n = (n * 9301 + 49297) % 233280;
    const r = n / 233280;
    const w = 2 + r * 3;
    if (x + w > x1) break;
    const h = maxH * (0.72 + ((r * 7) % 1) * 0.26);
    // Leave a gap now and then
    if (r > 0.9) {
      x += 8;
      continue;
    }
    parts.push(box(x + w / 2, y, z, w - 0.2, depth - ((r * 13) % 1) * 3, h, colors[Math.floor(r * 70) % colors.length]!));
    x += w;
  }
  return parts;
}

/** Shelf with side walls, back and boards (boards are 3 cm, `count` compartments). */
function shelfWithBooks(w: number, d: number, h: number, count: number, color: string, filled: readonly number[]): Part[] {
  const parts: Part[] = [
    box(-w / 2 + 1.5, 0, 0, 3, d, h, color),
    box(w / 2 - 1.5, 0, 0, 3, d, h, color),
    box(0, -d / 2 + 0.5, 0, w - 6, 1, h, color),
  ];
  const step = (h - 3) / count;
  for (let i = 0; i <= count; i++) parts.push(box(0, 0.5, step * i, w - 6, d - 1, 3, color));
  for (const i of filled) {
    parts.push(...books(-w / 2 + 4 + (i % 2) * 6, w / 2 - 4 - ((i + 1) % 2) * 14, 1, step * i + 3, step - 8, d - 8, 7 + i * 31));
  }
  return parts;
}

export const LIVING_ITEMS: CatalogItem[] = [
  item('sofa-3', 'Sofa, 3-Sitzer', 'living', [220, 92, 85], sofa(220, 92, 85, 3, C.fabricBlue, '#8aa0b9', { pillow: C.fabricSand }), { againstWall: true, seats: sofaSeats(220, 92, 3) }),
  item('sofa-2', 'Sofa, 2-Sitzer', 'living', [165, 90, 85], sofa(165, 90, 85, 2, C.fabricGrey, '#b1b1ab', { pillow: C.fabricRust }), { againstWall: true, seats: sofaSeats(165, 90, 2) }),
  item('corner-sofa', 'Ecksofa', 'living', [260, 180, 85], [
    ...([[-126, -86], [126, -86], [126, 86], [42, 86], [-126, -2], [42, -2]] as const).map(([x, y]) =>
      lathe(x, y, 0, 4.5, 4.5, 12, C.blackMetal, [[0, 0], [0.3, 0], [0.5, 1], [0, 1]])),
    rbox(-46, -44, 12, 168, 92, 22, C.fabricSand, 3),
    rbox(84, 0, 12, 92, 180, 22, C.fabricSand, 3),
    rbox(0, -80, 12, 260, 20, 73, C.fabricSand, 5),
    rbox(-121, -34, 12, 18, 72, 50, C.fabricSand, 6),
    ...[-74.5, 0.5].flatMap((x) => [
      rbox(x, -34, 34, 73.5, 70, 13, '#d8c8b1', 5, { finish: 'fabric' }),
      rbox(x, -63, 47, 72, 14, 33, '#d8c8b1', 6, { pitch: 12, finish: 'fabric' }),
    ]),
    rbox(84, 10, 34, 90, 156, 13, '#d8c8b1', 5, { finish: 'fabric' }),
    rbox(84, -63, 47, 86, 14, 33, '#d8c8b1', 6, { pitch: 12, finish: 'fabric' }),
    rbox(-96, -55, 47, 42, 12, 36, C.fabricGreen, 7, { pitch: 20 }),
    rbox(60, -55, 47, 42, 12, 36, C.fabricRust, 7, { pitch: 20 }),
  ], { againstWall: true, seats: [seat(-74.5, -30, 47), seat(0.5, -30, 47), seat(84, -30, 47), seat(84, 50, 47, -90)] }),
  item('armchair', 'Ledersessel', 'living', [85, 85, 90], sofa(85, 85, 90, 1, C.leather, C.leather, { finish: 'leather', legColor: C.blackMetal }), { seats: sofaSeats(85, 85, 1) }),
  item('armchair-fabric', 'Sessel', 'living', [80, 82, 95], sofa(80, 82, 95, 1, C.fabricGreen, '#93a68c', { legColor: C.oak }), { seats: sofaSeats(80, 82, 1) }),
  item('pouf', 'Pouf', 'living', [50, 50, 42], [
    lathe(0, 0, 0, 50, 50, 42, C.fabricRust, [[0, 0], [0.42, 0], [0.49, 0.15], [0.5, 0.5], [0.49, 0.85], [0.42, 1], [0, 1]]),
  ], { seats: [seat(0, 0, 42)] }),
  item('coffee-table', 'Couchtisch', 'living', [110, 60, 42], [
    ...taperedLegs(104, 54, 38, 4, C.oak),
    box(0, 0, 12, 100, 50, 2.5, C.oak),
    rbox(0, 0, 38, 110, 60, 4, C.oak, 1.5),
  ]),
  item('coffee-table-round', 'Couchtisch, rund', 'living', [80, 80, 40], [
    lathe(0, 0, 0, 50, 50, 36, C.blackMetal, [[0, 0], [0.5, 0], [0.48, 0.04], [0.14, 0.25], [0.1, 0.8], [0.3, 1], [0, 1]]),
    cyl(0, 0, 36, 80, 80, 4, C.marble),
  ]),
  item('tv-board', 'TV-Board mit Fernseher', 'living', [180, 45, 125], [
    ...legs(172, 37, 8, 3, C.blackMetal),
    ...shift(cabinet(180, 43, 42, C.walnut, C.walnut, { columns: 3, handle: 'none' }), 0, -1, 8),
    box(0, 2, 50, 36, 18, 1.2, C.blackMetal),
    box(0, 0, 51.2, 6, 3, 6, C.blackMetal),
    box(0, 0, 57, 122, 3.5, 68, C.black),
    box(0, 1.85, 58.2, 119, 0.3, 66.6, C.screen),
    rbox(0, 16, 50, 90, 8, 6, C.black, 2.5),
  ], { againstWall: true }),
  item('tv-wall', 'Fernseher an der Wand', 'living', [145, 5, 84], [
    box(0, -1.5, 22, 30, 2, 40, C.blackMetal),
    box(0, 0.5, 0, 145, 3, 84, C.black),
    box(0, 2.15, 1, 143, 0.3, 82, C.screen),
  ], { againstWall: true, elevation: 100 }),
  item('bookshelf', 'Bücherregal', 'living', [100, 35, 200], shelfWithBooks(100, 35, 200, 5, C.white, [0, 1, 2, 3, 4]), { againstWall: true }),
  item('sideboard', 'Sideboard', 'living', [180, 45, 80], [
    ...taperedLegs(170, 37, 16, 4, C.walnut),
    ...shift(cabinet(180, 43, 64, C.walnut, C.walnut, { columns: 4, handleColor: C.brass }), 0, -1, 16),
  ], { againstWall: true }),
  item('dining-table', 'Esstisch', 'living', [160, 90, 75], [
    ...taperedLegs(152, 82, 71, 6, C.oak, 1),
    box(0, 0, 63, 140, 70, 8, C.oak),
    rbox(0, 0, 71, 160, 90, 4, C.oak, 1.2),
  ]),
  item('round-table', 'Esstisch, rund', 'living', [110, 110, 75], [
    lathe(0, 0, 0, 60, 60, 71, C.white, [[0, 0], [0.5, 0], [0.48, 0.05], [0.13, 0.3], [0.09, 0.85], [0.25, 1], [0, 1]]),
    cyl(0, 0, 71, 110, 110, 4, C.lightWood),
  ]),
  ...TABLE_ITEMS,
  item('chair', 'Holzstuhl, klassisch', 'living', [45, 50, 90], [
    ...taperedLegs(44, 48, 42, 3.6, C.darkWood, 1),
    rbox(0, 1, 42, 45, 46, 4, C.wood, 1),
    rbox(0, 2, 46, 41, 41, 3, C.fabricSand, 1.4),
    rbox(0, -20.5, 48, 42, 3, 42, C.wood, 1.2, { pitch: 8 }),
  ], { seats: [seat(0, 2, 49)] }),
  ...CHAIR_ITEMS,
  item('bench', 'Sitzbank', 'living', [140, 40, 46], [
    box(-62, 0, 0, 4, 36, 42, C.oak),
    box(62, 0, 0, 4, 36, 42, C.oak),
    rbox(0, 0, 42, 140, 40, 4, C.oak, 1),
  ], { seats: [seat(-42, 0, 46), seat(0, 0, 46), seat(42, 0, 46)] }),
  ...TABLE_BENCHES,
  item('rug', 'Teppich', 'living', [200, 140, 1], [
    rbox(0, 0, 0, 200, 140, 0.8, C.rugEdge, 0.3),
    rbox(0, 0, 0, 186, 126, 1, C.rug, 0.3),
  ]),
  item('rug-round', 'Teppich, rund', 'living', [160, 160, 1], [
    cyl(0, 0, 0, 160, 160, 0.8, C.rugEdge),
    cyl(0, 0, 0, 146, 146, 1, C.rugBlue),
  ]),
  item('fireplace-stove', 'Kaminofen', 'living', [55, 45, 110], [
    // Firebox built from walls so the fire shows through the glass
    box(0, 0, 0, 50, 40, 8, C.blackMetal),
    box(0, 0, 8, 55, 45, 20, C.blackMetal),
    box(0, -19.5, 28, 55, 6, 38, C.blackMetal),
    box(-24.5, 0, 28, 6, 45, 38, C.blackMetal),
    box(24.5, 0, 28, 6, 45, 38, C.blackMetal),
    box(0, 0, 66, 55, 45, 24, C.blackMetal),
    box(0, 21, 28, 43, 1, 38, C.darkGlass, { opacity: 0.35 }),
    cyl(0, -6, 90, 15, 15, 20, C.blackMetal),
    ...woodFire(0, 2, 28.5, 36, 24, 21),
  ], { light: fireLight(0, 4, 46, 40) }),
  fittedItem('fireplace-wall', 'Kamin, eingebaut', 'living', [180, 50, 250], wallFireplace, {
    againstWall: true, mount: 'full', light: fireLight(0, 6, 62, 45), keywords: ['Kamin', 'Heizkamin', 'Ofen', 'Kaminwand', 'Feuer'] }),
  fittedItem('fireplace-corner', 'Eckkamin, eingebaut', 'living', [120, 60, 250], cornerFireplace, {
    againstWall: true, mount: 'full', light: fireLight(20, 6, 62, 45), keywords: ['Kamin', 'Heizkamin', 'Ofen', 'Panoramakamin', 'Feuer'] }),
  item('piano', 'Klavier', 'living', [150, 60, 125], [
    box(0, -12, 0, 150, 36, 125, C.black, { finish: 'lacquer' }),
    box(-71.5, 10, 0, 7, 40, 74, C.black, { finish: 'lacquer' }),
    box(71.5, 10, 0, 7, 40, 74, C.black, { finish: 'lacquer' }),
    box(0, 15, 64, 136, 22, 6, C.black, { finish: 'lacquer' }),
    box(0, 17, 70, 124, 15, 2, C.ceramic),
    ...Array.from({ length: 36 }, (_, i) => {
      // Black keys in groups of 2 and 3 over the 52 white keys
      const octave = Math.floor(i / 5);
      const inOctave = i % 5;
      const position = octave * 7 + [0.7, 1.7, 3.7, 4.7, 5.7][inOctave]!;
      return box(-62 + (position / 52) * 124, 13.5, 72, 1.2, 9, 1.2, C.black);
    }),
    rbox(0, 8, 88, 70, 2, 26, C.black, 0.5, { pitch: 12, finish: 'lacquer' }),
    ...[-6, 0, 6].map((x) => box(x, 18, 4, 2.5, 6, 1.5, C.brass)),
  ], { againstWall: true }),
  fittedItem('shelf-open', 'Regal ohne Bücher', 'living', [80, 35, 180], (size) => openShelf(size, C.white), {
    againstWall: true,
    openSides: true,
    keywords: ['leer', 'offenes Regal', 'Schrank'],
  }),
  fittedItem('shelf-open-oak', 'Regal ohne Bücher, Eiche', 'living', [120, 35, 180], (size) => openShelf(size, C.oak), {
    againstWall: true,
    openSides: true,
    keywords: ['leer', 'offenes Regal', 'Schrank', 'Holz'],
  }),
  fittedItem('shelf-corner', 'Eckregal', 'living', [100, 100, 180], (size) => cornerShelf(size, C.white), {
    againstWall: true,
    openSides: true,
    keywords: ['Ecke', 'Regal', 'L-Form', 'Eckschrank', 'leer'],
  }),
  fittedItem('shelf-corner-oak', 'Eckregal, Eiche', 'living', [100, 100, 180], (size) => cornerShelf(size, C.oak), {
    againstWall: true,
    openSides: true,
    keywords: ['Ecke', 'Regal', 'L-Form', 'Eckschrank', 'leer', 'Holz'],
  }),
];
