import { C, barHandleV, box, cabinet, cushion, cyl, fittedItem, item, legs, rbox, seat, shift, taperedLegs } from '../parts';
import type { CatalogItem, FitSize, Part, Seat } from '../types';

/** Bedroom: upholstered beds with mattress, duvet and pillows, wardrobes, children's furniture. */

/**
 * Puffy pillow lying flat on a mattress whose top is at `mattressTop`: it sinks in, so its thin seam rests
 * just above the mattress and the full middle bulges up.
 */
const pillow = (x: number, y: number, mattressTop: number, w: number): Part =>
  cushion(x, y, mattressTop - 4, w, 42, 12, C.pillow);

/** Bed with the headboard at the back (against the wall), d = length. */
function bed(w: number, d: number, frame: string, pillows: number, options: { duvet?: string; throw?: string } = {}): Part[] {
  const parts: Part[] = [
    ...legs(w - 6, d - 6, 10, 5, C.darkWood, 2),
    rbox(0, 4, 10, w, d - 8, 25, frame, 2),
    rbox(0, -d / 2 + 4, 10, w, 8, 85, frame, 3),
    rbox(0, 5, 33, w - 8, d - 18, 20, C.pillow, 5),
    // Duvet a little wider than the mattress, folded back at the head end
    rbox(0, d * 0.1, 50, w - 2, d * 0.66, 7, options.duvet ?? C.blanket, 3),
    rbox(0, -d * 0.24, 52, w - 4, 10, 6.5, options.duvet ?? C.blanket, 3),
  ];
  if (options.throw) parts.push(rbox(0, d / 2 - 24, 55.5, w - 4, 32, 3, options.throw, 1.5));
  // Soft pillows (80 × 40 cm style), lying flat in front of the headboard
  const pillowW = (w - 14) / pillows;
  for (let i = 0; i < pillows; i++) {
    parts.push(pillow(-w / 2 + 7 + pillowW * (i + 0.5), -d / 2 + 30, 53, Math.min(pillowW - 4, 80)));
  }
  return parts;
}

/**
 * Places to sit on a bed of width `w` and length `d` with its top at `z` (cm): on the edge of each long
 * side, looking out of the bed, and at the foot end, looking forward.
 */
export function bedSeats(w: number, d: number, z: number): Seat[] {
  const side = w / 2 - 25;
  return [seat(-side, 15, z, 90), seat(side, 15, z, -90), seat(0, d / 2 - 25, z)];
}

// ------------------------------------------------------------ open wardrobes

/** Thickness of the boards and side panels of open wardrobes (cm). */
const BOARD = 2.5;
/** Height of the recessed plinth below the bottom board. */
const WARDROBE_PLINTH = 8;
const CLOTHES = ['#3f4a5a', '#e4dfd6', '#7d93ad', '#a0594a', '#cdbba2', '#5f7f63', '#2c2e33', '#b5835a', '#f1efea', '#8fa6b8'];

/** Small deterministic random numbers (0 … 1), so the clothes always look the same. */
function randomSequence(seed: number): () => number {
  let n = seed;
  return () => {
    n = (n * 9301 + 49297) % 233280;
    return n / 233280;
  };
}

/**
 * Shirts, dresses and coats hanging on a rail from `from` to `to` (along x, or along y when `alongY`),
 * `across` = position of the rail across that direction, `railZ` its height, `bottom` the lowest they may reach.
 */
function hangingClothes(from: number, to: number, across: number, railZ: number, bottom: number, depth: number, alongY: boolean, seed: number): Part[] {
  const random = randomSequence(seed);
  const parts: Part[] = [];
  let pos = from + 3;
  while (pos < to - 4) {
    const r = random();
    const thick = 2.5 + r * 3;
    if (pos + thick > to - 2) break;
    const length = Math.min(55 + random() * 55, railZ - 1 - bottom);
    const deep = depth * (0.85 + random() * 0.15);
    const color = CLOTHES[Math.floor(random() * CLOTHES.length)]!;
    const center = pos + thick / 2;
    const z = railZ - 1 - length;
    parts.push(
      alongY
        ? box(across, center, z, deep, thick - 0.4, length, color, { finish: 'fabric' })
        : box(center, across, z, thick - 0.4, deep, length, color, { finish: 'fabric' }),
    );
    pos += thick + 0.6 + (r > 0.85 ? 4 : 0);
  }
  return parts;
}

/**
 * Round clothes rail centered at (x, y) with its middle at height z, along x (or y). A rounded box rather than
 * a turned cylinder, so it keeps its length when a fitted wardrobe is rebuilt for another size.
 */
const rail = (x: number, y: number, z: number, length: number, alongY: boolean): Part =>
  alongY ? rbox(x, y, z - 1.25, 2.5, length, 2.5, C.chrome, 1.2) : rbox(x, y, z - 1.25, length, 2.5, 2.5, C.chrome, 1.2);

/** Folded clothes and boxes on a board from x0 to x1 (top of the board at z, shelf depth d). */
function foldedStacks(x0: number, x1: number, y: number, z: number, d: number, maxH: number, seed: number): Part[] {
  const random = randomSequence(seed);
  const parts: Part[] = [];
  const count = Math.max(1, Math.floor((x1 - x0) / 34));
  const slot = (x1 - x0) / count;
  for (let i = 0; i < count; i++) {
    const h = Math.min(maxH, 10 + random() * 14);
    parts.push(rbox(x0 + slot * (i + 0.5), y, z, slot - 6, Math.min(32, d - 8), h, CLOTHES[Math.floor(random() * CLOTHES.length)]!, 1.5, { finish: 'fabric' }));
  }
  return parts;
}

/**
 * Open modern wardrobe (begehbarer Kleiderschrank, offen): side panels, a top and a bottom board on a recessed
 * plinth, no doors and no back. Bays of about 80 cm alternate between a clothes rail under a hat shelf
 * and shelves with folded clothes; side panels can be left out to join the next unit.
 */
export function openWardrobe({ width: w, depth: d, height: h, openLeft, openRight }: FitSize, color: string): Part[] {
  const bays = Math.max(1, Math.round((w - BOARD) / 80));
  const pitch = (w - BOARD) / bays;
  const left = openLeft ? -w / 2 : -w / 2 + BOARD;
  const right = openRight ? w / 2 : w / 2 - BOARD;
  const top = h - BOARD;
  const parts: Part[] = [
    box((left + right) / 2, -2, 0, right - left, d - 10, WARDROBE_PLINTH, C.darkGrey),
    box((left + right) / 2, 0, WARDROBE_PLINTH, right - left, d, BOARD, color),
    box((left + right) / 2, 0, top, right - left, d, BOARD, color),
  ];
  for (let i = 0; i <= bays; i++) {
    if ((i === 0 && openLeft) || (i === bays && openRight)) continue;
    parts.push(box(-w / 2 + BOARD / 2 + pitch * i, 0, 0, BOARD, d, h, color));
  }
  const floorTop = WARDROBE_PLINTH + BOARD;
  for (let i = 0; i < bays; i++) {
    // Inner edges of the bay (to the edge of the unit where a side panel is left out)
    const x0 = i === 0 && openLeft ? -w / 2 : -w / 2 + BOARD + pitch * i;
    const x1 = i === bays - 1 && openRight ? w / 2 : -w / 2 + pitch * (i + 1);
    const center = (x0 + x1) / 2;
    if (bays === 1 || i % 2 === 0) {
      // Hat shelf, rail with clothes below it and a few shoes on the bottom
      const shelfZ = top - Math.min(38, (top - floorTop) * 0.2);
      const railZ = shelfZ - 7;
      parts.push(
        box(center, 0, shelfZ, x1 - x0, d - 2, BOARD, color),
        rail(center, 0, railZ, x1 - x0, false),
        ...hangingClothes(x0, x1, 0, railZ, floorTop + 18, d - 12, false, 7 + i * 31),
        ...foldedStacks(x0, x1, 0, shelfZ + BOARD, d, top - shelfZ - BOARD - 4, 3 + i),
      );
      for (let shoe = 0; shoe < Math.floor((x1 - x0) / 22); shoe++) {
        const x = x0 + 12 + shoe * 22;
        parts.push(rbox(x, 4, floorTop, 9, 27, 9, CLOTHES[(shoe * 3 + i) % CLOTHES.length]!, 3, { finish: 'leather' }));
      }
    } else {
      const shelves = Math.max(2, Math.round((top - floorTop) / 38));
      const step = (top - floorTop) / shelves;
      for (let k = 0; k < shelves; k++) {
        const z = floorTop + step * k;
        if (k > 0) parts.push(box(center, 0, z - BOARD, x1 - x0, d - 2, BOARD, color));
        parts.push(...foldedStacks(x0, x1, 0, z, d, step - BOARD - 6, 11 + k * 5 + i));
      }
    }
  }
  return parts;
}

/**
 * Open corner wardrobe for an inner corner: one arm along the back wall and one along the left wall, each
 * with a clothes rail, and shelves in the corner square where both arms meet (no panel in between).
 * Left = end of the left arm at the front, right = end of the back arm, as with the corner shelf.
 */
export function openCornerWardrobe({ width: w, depth: d, height: h, openLeft, openRight }: FitSize, color: string): Part[] {
  const arm = Math.min(58, w / 2, d / 2);
  const back = -d / 2;
  const side = -w / 2;
  const right = openRight ? w / 2 : w / 2 - BOARD;
  const front = openLeft ? d / 2 : d / 2 - BOARD;
  const top = h - BOARD;
  const floorTop = WARDROBE_PLINTH + BOARD;
  const shelfZ = top - Math.min(38, (top - floorTop) * 0.2);
  const railZ = shelfZ - 7;
  // Both arms as rectangles: back arm across the full width, left arm in front of the corner square
  const backArm = { x: (side + right) / 2, y: back + arm / 2, w: right - side, d: arm };
  const leftArm = { x: side + arm / 2, y: (back + arm + front) / 2, w: arm, d: front - back - arm };
  const parts: Part[] = [];
  for (const a of [backArm, leftArm]) {
    parts.push(
      box(a.x, a.y, 0, a.w - 8, a.d - 8, WARDROBE_PLINTH, C.darkGrey),
      box(a.x, a.y, WARDROBE_PLINTH, a.w, a.d, BOARD, color),
      box(a.x, a.y, top, a.w, a.d, BOARD, color),
      box(a.x, a.y, shelfZ, a.w, a.d, BOARD, color),
    );
  }
  if (!openRight) parts.push(box(w / 2 - BOARD / 2, back + arm / 2, 0, BOARD, arm, h, color));
  if (!openLeft) parts.push(box(side + arm / 2, d / 2 - BOARD / 2, 0, arm, BOARD, h, color));
  // Corner square: shelves with folded clothes
  const shelves = Math.max(2, Math.round((shelfZ - floorTop) / 38));
  const step = (shelfZ - floorTop) / shelves;
  for (let k = 0; k < shelves; k++) {
    const z = floorTop + step * k;
    if (k > 0) parts.push(box(side + arm / 2, back + arm / 2, z - BOARD, arm, arm, BOARD, color));
    parts.push(...foldedStacks(side + 2, side + arm - 2, back + arm / 2, z, arm, step - BOARD - 6, 21 + k));
  }
  // Rails along both arms, starting next to the corner square
  const backRail = { from: side + arm, to: right };
  parts.push(
    rail((backRail.from + backRail.to) / 2, back + arm / 2, railZ, backRail.to - backRail.from, false),
    ...hangingClothes(backRail.from, backRail.to, back + arm / 2, railZ, floorTop + 18, arm - 12, false, 41),
    rail(side + arm / 2, (back + arm + front) / 2, railZ, front - back - arm, true),
    ...hangingClothes(back + arm, front, side + arm / 2, railZ, floorTop + 18, arm - 12, true, 59),
    ...foldedStacks(backRail.from, backRail.to, back + arm / 2, shelfZ + BOARD, arm, top - shelfZ - BOARD - 4, 5),
  );
  return parts;
}

export const SLEEPING_ITEMS: CatalogItem[] = [
  item('double-bed', 'Doppelbett', 'sleeping', [180, 205, 95], bed(180, 205, C.oak, 2, { throw: C.fabricRust }), { againstWall: true, seats: bedSeats(180, 205, 55) }),
  item('single-bed', 'Einzelbett', 'sleeping', [90, 205, 95], bed(90, 205, C.white, 1, { duvet: C.fabricGreen }), { againstWall: true, seats: bedSeats(90, 205, 55) }),
  item('boxspring-bed', 'Boxspringbett', 'sleeping', [180, 210, 120], [
    ...[[-82, -96], [82, -96], [-82, 96], [82, 96]].map(([x, y]) => cyl(x!, y!, 0, 5, 5, 6, C.blackMetal)),
    rbox(0, 4, 6, 176, 200, 28, C.velvet, 3),
    rbox(0, 4, 34, 176, 200, 22, C.velvet, 4),
    rbox(0, 4, 56, 172, 196, 7, C.pillow, 3),
    rbox(0, -101, 0, 180, 8, 120, C.velvet, 3),
    rbox(0, 22, 62, 178, 150, 7, C.linen, 3),
    rbox(0, 70, 68.5, 174, 34, 3, C.fabricSand, 1.5),
    ...[-42, 42].map((x) => pillow(x, -72, 63, 78)),
  ], { againstWall: true, seats: bedSeats(180, 210, 66) }),
  item('bunk-bed', 'Etagenbett', 'sleeping', [100, 208, 165], [
    ...[[-47, -101], [47, -101], [-47, 101], [47, 101]].map(([x, y]) => box(x!, y!, 0, 6, 6, 165, C.lightWood)),
    // Two bed frames with slats and mattresses
    ...[20, 110].flatMap((z) => [
      box(-47, 0, z, 6, 196, 14, C.lightWood),
      box(47, 0, z, 6, 196, 14, C.lightWood),
      box(0, -101, z, 88, 6, 14, C.lightWood),
      box(0, 101, z, 88, 6, 14, C.lightWood),
      rbox(0, 0, z + 4, 88, 196, 14, C.pillow, 4),
      rbox(0, 20, z + 17.5, 86, 140, 4, C.blanket, 2),
      pillow(0, -76, z + 18, 62),
    ]),
    // Guard rail above and the ladder at the foot end
    box(-47, 0, 150, 6, 196, 6, C.lightWood),
    box(0, -101, 150, 88, 6, 6, C.lightWood),
    box(47, -30, 140, 6, 136, 6, C.lightWood),
    box(47, 60, 40, 5, 4, 125, C.lightWood),
    box(47, 90, 40, 5, 4, 125, C.lightWood),
    ...[60, 85, 110, 135].map((z) => box(47, 75, z, 5, 26, 3, C.lightWood)),
  ], { againstWall: true }),
  item('nightstand', 'Nachttisch', 'sleeping', [45, 40, 50], [
    ...taperedLegs(41, 34, 18, 3, C.oak, 1),
    ...shift(cabinet(45, 38, 32, C.oak, C.oak, { rows: [16, 16], handleColor: C.brass }), 0, -1, 18),
  ], { againstWall: true }),
  item('wardrobe', 'Kleiderschrank', 'sleeping', [200, 60, 220], cabinet(200, 60, 220, C.white, C.offWhite, { rows: [210], columns: 4, plinth: 10, handle: 'vertical' }), {
    againstWall: true,
  }),
  item('wardrobe-sliding', 'Schwebetürenschrank', 'sleeping', [220, 65, 230], [
    box(0, -3, 0, 220, 59, 230, C.white),
    box(0, 27, 0, 220, 1, 6, C.metal),
    box(0, 27, 224, 220, 1, 6, C.metal),
    // Two sliding doors on two rails: one in wood, one mirrored
    box(-54.5, 29.5, 6, 110, 2, 218, C.oak),
    barHandleV(-2, 30.5, 110, 60, C.blackMetal),
    box(54.5, 27.5 - 0.5, 6, 110, 1, 218, C.offWhite),
    box(54.5, 28.2, 9, 104, 0.4, 212, C.mirror),
  ], { againstWall: true }),
  fittedItem('wardrobe-open', 'Kleiderschrank, offen', 'sleeping', [160, 55, 210], (size) => openWardrobe(size, C.oak), {
    againstWall: true,
    openSides: true,
    keywords: ['Kleiderstange', 'offen', 'Ankleide', 'Garderobe', 'begehbar', 'Regal'],
  }),
  fittedItem('wardrobe-open-white', 'Kleiderschrank, offen, weiß', 'sleeping', [160, 55, 210], (size) => openWardrobe(size, C.white), {
    againstWall: true,
    openSides: true,
    keywords: ['Kleiderstange', 'offen', 'Ankleide', 'Garderobe', 'begehbar', 'Regal'],
  }),
  fittedItem('wardrobe-open-corner', 'Kleiderschrank, offen, Ecke', 'sleeping', [170, 170, 210], (size) => openCornerWardrobe(size, C.oak), {
    againstWall: true,
    openSides: true,
    keywords: ['Kleiderstange', 'offen', 'Ankleide', 'Ecke', 'Eckschrank', 'L-Form', 'begehbar'],
  }),
  item('dresser', 'Kommode', 'sleeping', [120, 50, 85], [
    ...taperedLegs(112, 42, 15, 4, C.lightWood),
    ...shift(cabinet(120, 48, 70, C.lightWood, C.white, { rows: [23, 23, 24], handleColor: C.brass }), 0, -1, 15),
  ], { againstWall: true }),
  item('crib', 'Kinderbett', 'sleeping', [75, 145, 90], [
    ...[[-35, -70], [35, -70], [-35, 70], [35, 70]].map(([x, y]) => box(x!, y!, 0, 5, 5, 90, C.white)),
    box(0, 0, 22, 66, 136, 6, C.white),
    rbox(0, 0, 28, 66, 136, 10, C.pillow, 3),
    rbox(0, 20, 38, 62, 70, 4, C.towelBlue, 2),
    // Bars on all four sides with a rail on top
    ...[-35, 35].flatMap((x) => [
      box(x, 0, 84, 4, 135, 4, C.white),
      box(x, 0, 24, 4, 135, 3, C.white),
      ...Array.from({ length: 13 }, (_, i) => cyl(x, -60 + i * 10, 27, 2.5, 2.5, 57, C.white)),
    ]),
    ...[-70, 70].flatMap((y) => [
      box(0, y, 84, 65, 4, 4, C.white),
      box(0, y, 24, 65, 4, 3, C.white),
      ...Array.from({ length: 6 }, (_, i) => cyl(-25 + i * 10, y, 27, 2.5, 2.5, 57, C.white)),
    ]),
  ], { againstWall: true }),
];
