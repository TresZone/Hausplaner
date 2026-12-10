import { C, barHandleV, box, cabinet, cushion, cyl, item, legs, rbox, seat, shift, taperedLegs } from '../parts';
import type { CatalogItem, Part, Seat } from '../types';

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
