import { C, box, cabinet, cyl, deckTap, disc, item, lamp, lathe, prism, rbox, shift } from '../parts';
import type { CatalogItem, Part } from '../types';

/**
 * Bathroom. Tubs, basins and trays are hollow prisms with a real hollow (rim, sloping walls, rounded
 * bottom), so they look like what they are in 3D and show their opening in the plan.
 */

const ceramic = C.ceramic;

/** Toilet bowl with water and the seat ring; `y` = middle of the bowl, `top` = height of the bowl's rim. */
function toiletBowl(y: number, top: number): Part[] {
  return [
    prism(0, y, top - 12, 37, 50, 12, ceramic, { radius: 18, hollow: { rim: 4, depth: 10, radius: 12, taper: 4, bottomRadius: 4 } }),
    cyl(0, y + 3, top - 8.6, 12, 15, 0.5, C.water),
    // The seat rests on the flat top of the rim, a little inside its rounded edge: flush edges would meet in
    // a sharp crease that the shadow maps draw as a dotted dark line
    prism(0, y + 1, top, 34, 44, 2.5, C.white, { radius: 16.5, hollow: { rim: 5, depth: 0, radius: 11, through: true } }),
  ];
}

export const BATH_ITEMS: CatalogItem[] = [
  item('toilet', 'WC', 'bath', [40, 62, 80], [
    // Oval foot, bowl with water, seat ring and the lid leaning against the cistern
    lathe(0, 4, 0, 26, 36, 29, ceramic, [[0, 0], [0.44, 0], [0.4, 0.35], [0.4, 0.7], [0.5, 1], [0, 1]]),
    rbox(0, -24, 10, 22, 14, 30, ceramic, 4),
    ...toiletBowl(5, 40),
    rbox(0, -24, 40, 38, 14, 39, ceramic, 3),
    cyl(0, -24, 79, 7, 7, 1, C.chrome),
    rbox(0, -15.4, 43.5, 35, 2, 35, C.white, 1, { pitch: 6 }),
  ], { againstWall: true }),
  item('toilet-wall', 'WC, wandhängend', 'bath', [38, 58, 116], [
    // Hangs from the wall; the flush plate sits on the wall above
    rbox(0, -22, 18, 24, 14, 22, ceramic, 5),
    ...toiletBowl(2, 40),
    rbox(0, -14, 43.5, 35, 2, 35, C.white, 1, { pitch: 4 }),
    rbox(0, -28.5, 96, 24, 1, 16, C.white, 0.4),
    rbox(-5, -27.6, 99, 9, 0.8, 10, C.chrome, 0.3),
    rbox(5, -27.6, 99, 9, 0.8, 10, C.chrome, 0.3),
  ], { againstWall: true }),
  item('washbasin', 'Waschtisch mit Unterschrank, hängend', 'bath', [70, 48, 103], [
    // Wall-hung vanity with two drawers, ceramic top with a basin, mixer tap
    ...shift(cabinet(70, 46, 50, C.oak, C.oak, { rows: [25, 25], handle: 'bar', handleColor: C.blackMetal }), 0, -1, 20),
    prism(0, 1, 70, 70, 46, 14, ceramic, { radius: 3, hollow: { rim: 9, depth: 11, radius: 10, taper: 3, bottomRadius: 5 } }),
    cyl(0, 3, 73, 3.5, 3.5, 0.3, C.chrome),
    ...deckTap(0, -17, 84, 16, 11),
  ], { againstWall: true, keywords: ['Waschbecken', 'Unterschrank', 'Waschtisch'] }),
  item('washbasin-double', 'Doppelwaschtisch', 'bath', [140, 50, 103], [
    ...shift(cabinet(140, 48, 50, C.white, C.offWhite, { rows: [25, 25], columns: 2, handle: 'bar' }), 0, -1, 20),
    ...[-35, 35].flatMap((x) => [
      prism(x, 1, 70, 70, 48, 14, ceramic, { radius: 3, hollow: { rim: 9, depth: 11, radius: 10, taper: 3, bottomRadius: 5 } }),
      cyl(x, 3, 73, 3.5, 3.5, 0.3, C.chrome),
      ...deckTap(x, -18, 84, 16, 11),
    ]),
  ], { againstWall: true }),
  item('washbasin-vanity', 'Waschtisch mit Unterschrank, stehend', 'bath', [80, 48, 112], [
    // Standing vanity with two doors on a plinth, wooden top and a basin standing on it (Aufsatzbecken)
    ...shift(cabinet(80, 46, 82, C.white, C.offWhite, { rows: [74], columns: 2, plinth: 8, handleColor: C.blackMetal }), 0, -1, 0),
    box(0, 0, 82, 80, 48, 3, C.oak),
    prism(0, 4, 85, 46, 36, 14, ceramic, { radius: 16, hollow: { rim: 1.5, depth: 11, radius: 14, taper: 3, bottomRadius: 6 } }),
    cyl(0, 4, 88, 3.5, 3.5, 0.3, C.chrome),
    ...deckTap(0, -19, 85, 27, 15),
  ], { againstWall: true, keywords: ['Waschbecken', 'Unterschrank', 'Aufsatzbecken', 'Waschtisch'] }),
  item('handbasin', 'Handwaschbecken', 'bath', [45, 32, 100], [
    prism(0, 1, 76, 45, 30, 12, ceramic, { radius: 4, hollow: { rim: 6, depth: 9, radius: 8, taper: 2, bottomRadius: 4 } }),
    cyl(0, 3, 79, 3, 3, 0.3, C.chrome),
    // Siphon below and the pipe into the wall
    cyl(0, 2, 50, 4, 4, 26, C.chrome),
    rbox(0, -7, 48, 4, 18, 4, C.chrome, 1.8),
    ...deckTap(0, -10.5, 88, 12, 8),
  ], { againstWall: true }),
  item('bathtub', 'Badewanne', 'bath', [170, 75, 70], [
    prism(0, 0, 0, 170, 75, 58, ceramic, { radius: 5, hollow: { rim: 9, depth: 44, radius: 24, taper: 4, bottomRadius: 10 } }),
    cyl(-58, 0, 14, 6, 6, 0.4, C.chrome),
    ...deckTap(0, -33, 58, 12, 10),
  ], { againstWall: true }),
  item('bathtub-corner', 'Eckbadewanne', 'bath', [140, 140, 70], [
    // Against two walls (back and left), the front right corner is one big curve
    prism(0, 0, 0, 140, 140, 58, ceramic, {
      corners: [{ x: -0.5, y: -0.5, r: 4 }, { x: 0.5, y: -0.5, r: 4 }, { x: 0.5, y: 0.5, r: 90 }, { x: -0.5, y: 0.5, r: 4 }],
      hollow: { rim: 12, depth: 42, radius: 22, taper: 4, bottomRadius: 10 },
    }),
    cyl(-30, -30, 16, 6, 6, 0.4, C.chrome),
    ...deckTap(-20, -64, 58, 12, 10),
  ], { againstWall: true }),
  item('bathtub-freestanding', 'Freistehende Badewanne', 'bath', [175, 80, 60], [
    prism(0, 0, 0, 163, 68, 4, ceramic, { radius: 33 }),
    prism(0, 0, 4, 175, 80, 56, ceramic, { radius: 39, hollow: { rim: 3.5, depth: 46, radius: 30, taper: 5, bottomRadius: 14 } }),
    cyl(0, 0, 14, 6, 6, 0.4, C.chrome),
  ]),
  item('bath-tap-floor', 'Standarmatur', 'bath', [25, 25, 110], [
    cyl(0, 0, 0, 12, 12, 1.5, C.chrome),
    cyl(0, 0, 1.5, 3.6, 3.6, 98, C.chrome),
    cyl(0, 0, 99.5, 5, 5, 8, C.chrome),
    rbox(0, 5.5, 96, 3.4, 12, 3.4, C.chrome, 1.5),
    rbox(0, -3, 106.5, 1.8, 7, 1.5, C.chrome, 0.6, { pitch: -20 }),
    rbox(-6.5, 0, 55, 3.5, 3.5, 22, C.chrome, 1.6),
  ]),
  item('shower', 'Dusche', 'bath', [90, 90, 200], [
    prism(0, 0, 0, 90, 90, 4, ceramic, { radius: 1, hollow: { rim: 4, depth: 2, radius: 3, taper: 1, bottomRadius: 1 } }),
    cyl(0, 0, 2, 10, 10, 0.3, C.chrome),
    // Glass on the two open sides with a chrome corner profile; the front pane is the door you walk through
    box(-0.4, 44.5, 4, 87.6, 1, 196, C.glass, { opacity: 0.3, passable: true }),
    box(44.5, -0.4, 4, 1, 87.6, 196, C.glass, { opacity: 0.3 }),
    box(44.3, 44.3, 4, 1.4, 1.4, 196, C.chrome),
    // Rain shower on an arm from the back wall, riser rail with a hand shower and the mixer
    rbox(0, -27.5, 193, 2.4, 35, 2.4, C.chrome, 1),
    cyl(0, -10, 191, 25, 25, 1.2, C.chrome),
    cyl(0, -10, 192.2, 3, 3, 0.8, C.chrome),
    cyl(-30, -43, 80, 2, 2, 100, C.chrome),
    rbox(-30, -40.5, 130, 3.5, 3.5, 22, C.chrome, 1.6, { pitch: -12 }),
    rbox(-30, -43, 95, 14, 4, 6, C.chrome, 1.8),
  ], { againstWall: true, collision: 'parts' }),
  item('shower-walkin', 'Walk-in-Dusche', 'bath', [140, 90, 200], [
    prism(0, 0, 0, 140, 90, 3, C.concrete, { radius: 1, hollow: { rim: 3, depth: 1.2, radius: 2, taper: 0.5, bottomRadius: 0.5 } }),
    box(0, -38, 1.8, 70, 4, 0.4, C.chrome),
    // Glass around the corner with the shower head: a long pane in front, a side pane from the wall; the other end is the way in
    box(-25, 44.5, 3, 90, 1, 196, C.glass, { opacity: 0.3 }),
    box(-69.5, -0.5, 3, 1, 89, 196, C.glass, { opacity: 0.3 }),
    box(-69.2, 44.2, 2.6, 1.5, 1.5, 196.7, C.chrome),
    box(-69.1, -44.3, 2.6, 1.7, 1.3, 196.7, C.chrome),
    rbox(15, 0, 196, 1.6, 88, 1.6, C.chrome, 0.7),
    cyl(-40, -15, 191, 30, 30, 1.2, C.chrome),
    rbox(-40, -31, 193, 2.4, 28, 2.4, C.chrome, 1),
    cyl(-40, -15, 192.2, 3, 3, 0.8, C.chrome),
    rbox(-40, -43.5, 110, 25, 3, 8, C.chrome, 1.5),
  ], { againstWall: true, collision: 'parts' }),
  item('washing-machine', 'Waschmaschine', 'bath', [60, 60, 85], [
    rbox(0, -1, 0, 60, 58, 85, C.white, 1.5),
    box(0, 28.6, 71, 57, 0.8, 11, C.offWhite),
    box(-17, 28.9, 73, 18, 1, 7, C.white),
    box(12, 29.2, 74, 12, 0.6, 5, C.screen),
    disc(22, 29.3, 76.5, 5, 1.4, C.chrome),
    // Porthole: ring, dark glass and the drum behind it
    prism(0, 28.75, 38.75, 40, 40, 2.5, C.grey, { radius: 20, hollow: { rim: 6, depth: 0, through: true, radius: 14 }, pitch: 90 }),
    disc(0, 28.5, 40, 29, 2, C.darkGlass),
  ], { againstWall: true }),
  item('towel-radiator', 'Handtuchheizkörper', 'bath', [50, 12, 120], [
    cyl(-23, 0, 0, 3, 3, 120, C.white),
    cyl(23, 0, 0, 3, 3, 120, C.white),
    ...[6, 13, 20, 27, 44, 51, 58, 80, 87, 94, 101, 113].map((z) => rbox(0, 0, z, 46, 2.4, 2.4, C.white, 1.1)),
    // A towel folded over one bar
    rbox(5, 2.6, 28, 30, 1.4, 32, C.towelBlue, 0.6),
    rbox(5, 0, 59.2, 30, 6.6, 3, C.towelBlue, 1.4),
    rbox(5, -2.6, 36, 30, 1.4, 24, C.towelBlue, 0.6),
  ], { againstWall: true, elevation: 20 }),
  item('mirror-cabinet', 'Spiegelschrank', 'bath', [80, 15, 70], [
    box(0, -1, 1, 80, 13, 69, C.white),
    box(-20, 6.25, 0.3, 39.6, 1.5, 69.4, C.mirror),
    box(20, 6.25, 0.3, 39.6, 1.5, 69.4, C.mirror),
    box(0, 0, 0, 72, 8, 1, C.shade, { glow: true }),
  ], { againstWall: true, elevation: 130, light: lamp(0, 2, -3, 25, 70) }),
  item('bath-tall-cabinet', 'Hochschrank Bad', 'bath', [40, 33, 170], cabinet(40, 33, 170, C.white, C.oak, { rows: [26, 136], plinth: 8, handleColor: C.blackMetal }), { againstWall: true }),
  item('bath-mat', 'Badvorleger', 'bath', [80, 50, 1.5], [rbox(0, 0, 0, 80, 50, 1.5, C.towelBlue, 0.7)]),
];
