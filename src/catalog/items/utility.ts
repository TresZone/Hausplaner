import { C, beam, box, cyl, disc, item, lathe, prism, rbox } from '../parts';
import type { CatalogItem, Part } from '../types';

/**
 * Building services and household: solar inverter, battery storage, meter cabinet, heat pump (outside and
 * inside), hot water tank, ventilation, robot vacuum, clothes horse, dryer and a folding attic ladder.
 */

const DEVICE = '#eceae6';

/** Folding attic ladder pulled down from a ceiling hatch at height `h`: rails from the floor at the front up to the hatch. */
function atticLadder(w: number, d: number, h: number): Part[] {
  const front = d / 2 - 6;
  const back = -d / 2 + 12;
  const parts: Part[] = [
    // Hatch frame in the ceiling and the opened lid hanging down behind it
    box(0, -d / 2 + 30, h - 4, w, 60, 4, C.white),
    box(0, -d / 2 + 30, h - 4.6, w - 12, 50, 0.5, '#3a342d'),
    box(0, back - 6, h - 64, w - 14, 3, 60, C.white),
  ];
  for (const side of [-1, 1]) parts.push(beam(side * (w / 2 - 10), front, 2, back, h - 4, 4, 8, C.wood));
  const steps = Math.round(h / 24);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const y = front + (back - front) * t;
    parts.push(box(0, y, (h - 4) * t - 1, w - 24, 10, 2.5, C.wood));
  }
  return parts;
}

export const UTILITY_ITEMS: CatalogItem[] = [
  item('inverter', 'Wechselrichter (PV)', 'utility', [52, 20, 68], [
    // Cable glands at the bottom, cooling fins on the sides, display at the front
    ...[-12, -4, 4, 12].map((x) => cyl(x, 0, 0, 3, 3, 6, C.darkGrey)),
    rbox(0, -1, 6, 50, 18, 62, DEVICE, 2),
    ...[-1, 1].flatMap((side) => Array.from({ length: 6 }, (_, i) => box(side * 25.2, -2, 12 + i * 9, 1.5, 14, 5, C.grey))),
    box(0, 8.2, 50, 22, 0.6, 9, C.screen),
    box(-12, 8.2, 61, 2, 0.6, 2, '#3d9a4f', { glow: true }),
  ], { againstWall: true, elevation: 114, keywords: ['Photovoltaik', 'Solar', 'PV'] }),
  item('home-battery', 'Batteriespeicher', 'utility', [62, 26, 125], [
    rbox(0, 0, 0, 60, 24, 6, C.darkGrey, 1),
    // Three stacked modules with a control unit on top
    ...[0, 1, 2].map((i) => rbox(0, 0, 6 + i * 33, 60, 24, 32.5, DEVICE, 1.5)),
    rbox(0, 0, 105, 60, 24, 20, '#d7d4ce', 1.5),
    box(0, 12.1, 113, 30, 0.5, 2, '#3d9a4f', { glow: true }),
  ], { againstWall: true, keywords: ['Stromspeicher', 'PV-Speicher', 'Akku', 'Solar'] }),
  item('meter-cabinet', 'Zählerschrank / Verteilerkasten', 'utility', [80, 22, 110], [
    rbox(0, -1, 0, 80, 20, 110, C.white, 1),
    box(-20, 9.6, 2, 38, 1.2, 106, '#f6f5f2'),
    box(20, 9.6, 2, 38, 1.2, 106, '#f6f5f2'),
    // Inspection windows for the meters and two locks
    box(-20, 10.3, 66, 26, 0.4, 18, C.darkGlass),
    disc(-3, 10.4, 56, 3, 1, C.chrome),
    disc(3, 10.4, 56, 3, 1, C.chrome),
  ], { againstWall: true, elevation: 50, keywords: ['Sicherungskasten', 'Stromkasten', 'Hausanschluss'] }),
  item('distribution-box', 'Unterverteilung (klein)', 'utility', [40, 12, 50], [
    rbox(0, -0.5, 0, 40, 11, 50, C.white, 1),
    box(0, 5.4, 2, 36, 1, 46, '#f6f5f2'),
    box(0, 5.7, 22, 28, 0.2, 8, C.darkGlass, { opacity: 0.6 }),
    disc(15, 5.8, 25, 2.5, 0.4, C.chrome),
  ], { againstWall: true, elevation: 140, keywords: ['Sicherungskasten', 'Sicherungen'] }),
  item('heat-pump', 'Wärmepumpe, Außengerät', 'utility', [110, 45, 95], [
    ...[-45, 45].map((x) => box(x, 0, 0, 10, 45, 8, C.darkGrey)),
    rbox(0, 0, 8, 110, 42, 87, '#d9d9d6', 2, { finish: 'steel' }),
    // Big fan behind a round grille on the front
    prism(-10, 21.2, 50.75, 64, 64, 1.5, C.darkGrey, { radius: 32, hollow: { rim: 4, depth: 0, through: true, radius: 28 }, pitch: 90 }),
    disc(-10, 20.8, 51.5, 56, 0.6, C.darkGlass),
    disc(-10, 21.6, 51.5, 10, 1.2, C.darkGrey),
    box(40, 21.2, 20, 18, 0.5, 60, '#c9c9c5'),
  ], { keywords: ['Heizung', 'Luftwärmepumpe', 'Außeneinheit', 'WP'] }),
  item('heat-pump-indoor', 'Wärmepumpe, Innengerät mit Speicher', 'utility', [60, 70, 200], [
    // Hydraulic tower: control unit on top of a built-in hot water tank, pipes up to the ceiling
    rbox(0, 0, 0, 60, 68, 188, DEVICE, 2),
    box(0, 34.3, 140, 56, 0.6, 44, '#dcd9d3'),
    box(0, 34.8, 166, 16, 0.4, 8, C.screen),
    box(-12, 34.8, 160, 2, 0.4, 2, '#3d9a4f', { glow: true }),
    box(0, 34.3, 6, 56, 0.6, 2, C.grey),
    ...[-18, -6, 6, 18].map((x, i) => cyl(x, -22, 188, 5.5, 5.5, 12, i < 2 ? C.darkGrey : C.metal)),
  ], { againstWall: true, keywords: ['Heizung', 'Hydraulikmodul', 'Innenteil', 'Inneneinheit', 'WP', 'Hydraulikturm'] }),
  item('heat-pump-indoor-wall', 'Wärmepumpe, Innengerät (Wand)', 'utility', [45, 35, 80], [
    rbox(0, -0.5, 8, 45, 34, 72, DEVICE, 2),
    box(0, 16.7, 54, 16, 0.4, 8, C.screen),
    box(-11, 16.7, 48, 2, 0.4, 2, '#3d9a4f', { glow: true }),
    // Connections at the bottom
    ...[-15, -5, 5, 15].map((x, i) => cyl(x, -4, 0, 4, 4, 8, i % 2 ? C.metal : C.darkGrey)),
  ], { againstWall: true, elevation: 110, keywords: ['Heizung', 'Hydraulikmodul', 'Inneneinheit', 'WP'] }),
  item('hot-water-tank', 'Warmwasserspeicher', 'utility', [65, 68, 185], [
    lathe(0, 0, 0, 65, 65, 175, DEVICE, [[0, 0], [0.5, 0], [0.5, 0.95], [0.42, 1], [0, 1]]),
    box(0, 32.8, 140, 14, 1.2, 8, '#dcd9d3'),
    box(0, 33.5, 142, 9, 0.2, 4, C.screen),
    ...[-12, 0, 12].map((x, i) => cyl(x, -4, 175, 4.5, 4.5, 10, i === 1 ? C.metal : C.darkGrey)),
  ], { keywords: ['Boiler', 'Pufferspeicher', 'Speicher', 'Warmwasser', 'Heizung'] }),
  item('ventilation-unit', 'Lüftungsanlage, Zentralgerät', 'utility', [60, 55, 160], [
    // Heat recovery unit on the wall, four insulated ducts up to the ceiling with colored rings for the air streams
    rbox(0, -1.5, 0, 60, 52, 75, DEVICE, 2),
    box(0, 24.8, 4, 52, 0.6, 67, '#f4f3f0'),
    box(0, 25.3, 62, 12, 0.4, 5, C.screen),
    ...[[-11, -12], [11, -12], [-11, 9], [11, 9]].flatMap(([x, y], i) => [
      cyl(x!, y!, 75, 19, 19, 4, C.white),
      cyl(x!, y!, 79, 16, 16, 81, C.darkGrey),
      cyl(x!, y!, 90 + (i % 2) * 6, 16.8, 16.8, 3, ['#4b8bd4', '#e2b33c', '#d65a4a', '#5aa35e'][i]!),
    ]),
  ], { againstWall: true, elevation: 90, keywords: ['Lüftung', 'KWL', 'Wohnraumlüftung', 'Wärmerückgewinnung', 'Lüftungsgerät'] }),
  item('ventilation-valve', 'Lüftungsventil (Decke)', 'utility', [20, 20, 5], [
    cyl(0, 0, 0, 14, 14, 1.2, C.white),
    cyl(0, 0, 1.2, 8, 8, 2.3, C.white),
    cyl(0, 0, 3.5, 20, 20, 1.5, C.white),
  ], { elevation: 245, keywords: ['Lüftung', 'KWL', 'Tellerventil', 'Zuluft', 'Abluft'] }),
  item('ventilation-wall', 'Lüfter, dezentral (Wand)', 'utility', [30, 8, 30], [
    rbox(0, -1, 0, 30, 6, 30, C.white, 3),
    ...[0, 1, 2, 3, 4].map((i) => box(0, 2.1, 8 + i * 3.5, 20, 0.2, 1, C.grey)),
    box(10, 2.1, 25, 1.5, 0.2, 1.5, '#3d9a4f', { glow: true }),
  ], { againstWall: true, elevation: 200, keywords: ['Lüftung', 'Wohnraumlüftung', 'Pendellüfter', 'Lüftungsgerät'] }),
  item('robot-vacuum', 'Saugroboter mit Station', 'utility', [38, 50, 42], [
    rbox(0, -18, 0, 34, 14, 40, C.darkGrey, 3),
    rbox(0, -12, 0, 30, 10, 2, C.black, 1),
    cyl(0, 8, 0.6, 34, 34, 8.5, C.darkGrey),
    cyl(0, 8, 9.1, 10, 10, 1.6, C.black),
  ], { againstWall: true }),
  item('drying-rack', 'Wäscheständer', 'utility', [180, 58, 100], [
    // X-shaped legs at both ends, lines along the length and two folding wings
    ...[-82, 82].flatMap((x) => [beam(x, -27, 0.8, 27, 92, 2, 2, C.chrome), beam(x, 27, 0.8, -27, 92, 2, 2, C.chrome)]),
    ...[-24, -16, -8, 0, 8, 16, 24].map((y) => box(0, y, 92, 166, 0.6, 0.6, C.white)),
    ...[-1, 1].map((side) => box(0, side * 28, 92, 166, 1.2, 1.2, C.chrome)),
    box(-30, -8, 80, 40, 1, 12, C.towelBlue, { finish: 'fabric' }),
    box(25, 8, 68, 55, 1, 24, C.towel, { finish: 'fabric' }),
  ]),
  item('dryer', 'Wäschetrockner', 'utility', [60, 62, 85], [
    rbox(0, -1, 0, 60, 60, 85, C.white, 1.5),
    box(0, 29.6, 71, 57, 0.8, 11, C.offWhite),
    box(12, 30.2, 74, 12, 0.6, 5, C.screen),
    disc(22, 30.3, 76.5, 5, 1.4, C.chrome),
    prism(0, 29.75, 38.75, 40, 40, 2.5, C.grey, { radius: 20, hollow: { rim: 6, depth: 0, through: true, radius: 14 }, pitch: 90 }),
    disc(0, 29.5, 40, 29, 2, '#5a6068'),
  ], { againstWall: true }),
  item('attic-ladder', 'Dachbodentreppe (ausgeklappt)', 'utility', [70, 150, 250], atticLadder(70, 150, 250), {
    keywords: ['Bodentreppe', 'Speichertreppe', 'Klapptreppe', 'Treppe', 'Dachboden', 'Leiter', 'Bodenluke'],
  }),
];
