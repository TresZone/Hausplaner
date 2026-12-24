import { C, PLANTER_PROFILE, ball, beam, box, cyl, disc, fireLight, fittedItem, item, lathe, leafCrown, prism, rbox, seat, woodFire } from '../parts';
import type { CatalogItem, FitSize, Part } from '../types';

/** Garden and terrace. Trees and parasols only collide with their trunk or pole (see physics). */

const TEAK = '#9c7b5a';

/** Slatted surface of `count` boards along x, with 1 cm gaps (garden table, bench seat). */
function slats(w: number, d: number, z: number, h: number, count: number, color: string, y0 = 0): Part[] {
  const board = (d - (count - 1)) / count;
  return Array.from({ length: count }, (_, i) => rbox(0, y0 - d / 2 + board / 2 + i * (board + 1), z, w, board, h, color, 0.5));
}

/**
 * Hedge that adapts to its length: a trimmed body with a bush on top about every 45 cm, so a long hedge
 * (drawn with the garden tool) gets more bushes instead of stretched ones.
 */
export function hedgeParts({ width: w, depth: d, height: h }: FitSize): Part[] {
  const bodyH = h * 0.92;
  const count = Math.max(1, Math.round(w / 45));
  const step = w / count;
  const bushW = Math.min(step * 1.45, w);
  const bushH = Math.min(h * 0.2, 32);
  const parts: Part[] = [rbox(0, 0, 0, w, d, bodyH, C.leafDark, Math.min(12, d / 4, w / 4))];
  for (let i = 0; i < count; i++) {
    // The bushes overlap; the outer ones stay within the hedge's length
    const x = Math.max(-w / 2 + bushW / 2, Math.min(w / 2 - bushW / 2, -w / 2 + step * (i + 0.5)));
    const wobble = i % 2 ? 1 : -1;
    parts.push(ball(x, wobble * d * 0.06, h - bushH, bushW, d * 0.84, bushH, i % 3 === 1 ? C.leaf : C.leafDark));
  }
  return parts;
}

/** Wheel standing upright, turning along the depth axis (lawn mower, wheelbarrow). */
const wheel = (x: number, y: number, diameter: number, width: number, color: string = C.black): Part =>
  disc(x, y, diameter / 2, diameter, width, color, { rotation: 90 });

const FIRE_BOWL_PROFILE: readonly (readonly [number, number])[] = [
  [0, 0], [0.16, 0], [0.27, 0.1], [0.38, 0.38], [0.45, 0.7], [0.485, 0.95], [0.5, 0.97], [0.5, 1],
  [0.47, 1], [0.46, 0.94], [0.43, 0.7], [0.365, 0.43], [0.26, 0.18], [0.15, 0.1], [0, 0.1],
];

/** Sun lounger: the hinge of the backrest (y, z in cm) and how steep it stands (degrees from lying flat). */
const HINGE = { y: -24, z: 28.4, angle: 30 };
const RISE = { along: Math.cos((HINGE.angle * Math.PI) / 180), up: Math.sin((HINGE.angle * Math.PI) / 180) };
/** Point on the backrest: `up` from the hinge along it, `off` away from its front (cm). */
const backrestAt = (up: number, off = 0) => ({ y: HINGE.y - RISE.along * up + RISE.up * off, z: HINGE.z + RISE.up * up + RISE.along * off });

/** Something flat lying on the raised backrest, by its middle; `length` runs up the backrest. */
function onBackrest(up: number, off: number, width: number, length: number, thickness: number, color: string, radius: number): Part {
  const { y, z } = backrestAt(up, off);
  return rbox(0, y, z - length / 2, width, thickness, length, color, radius, { pitch: 90 - HINGE.angle });
}

/** Aluminium frame with slats under both cushions, a strut behind the raised backrest and wheels at the head end. */
function loungerFrame(): Part[] {
  const top = backrestAt(72);
  const held = backrestAt(46, -2);
  return [
    ...[-1, 1].flatMap((side) => [
      rbox(side * 33, 0, 23, 3.4, 192, 5, C.metal, 0.8),
      rbox(side * 33, 84, 0.8, 3.4, 4.5, 22.6, C.metal, 0.6),
      box(side * 33, 84, 0, 3.8, 4.9, 0.8, C.black),
      rbox(side * 33, -80, 7, 3.4, 4.5, 16.4, C.metal, 0.6),
      disc(side * 33, -80, 7, 14, 2.4, C.black, { rotation: 90 }),
      disc(side * 34.1, -80, 7, 5, 0.8, C.metal, { rotation: 90 }),
      beam(side * 29, HINGE.y, HINGE.z - 1.6, top.y, top.z - 1.6, 2.6, 2.4, C.metal),
      beam(side * 26, -79, 25, held.y, held.z, 2, 2, C.metal),
    ]),
    ...[-94, -79, 94].map((y) => rbox(0, y, 23.6, 63, 3.6, 3.6, C.metal, 0.7)),
    ...slats(62.6, 114, 26.4, 1.8, 12, C.metal, 38),
    ...[6, 20, 34, 48, 62].map((up) => onBackrest(up, 0.2, 60, 7, 1.4, C.metal, 0.3)),
    onBackrest(71.4, -0.6, 60.6, 2.6, 2.6, C.metal, 0.6),
  ];
}

/** Frame of the wheelbarrow (cm): wheel axle at the front, handle grips at the back, legs in between. */
export const WHEELBARROW = { wheelY: 52, axleZ: 19, gripY: -70, gripZ: 62, legY: -38, tubZ: 38 } as const;

/** Height of the middle of the wheelbarrow's handles at `y` (they run straight from the axle to the grips). */
export function wheelbarrowHandleZ(y: number): number {
  const { wheelY, axleZ, gripY, gripZ } = WHEELBARROW;
  return axleZ + ((y - wheelY) * (gripZ - axleZ)) / (gripY - wheelY);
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
  ], { seats: [seat(0, 2, 45)] }),
  item('garden-bench', 'Gartenbank', 'outdoor', [150, 62, 85], [
    ...[-70, 70].flatMap((x) => [
      box(x, -22, 0, 5, 5, 85, C.blackMetal),
      box(x, 24, 0, 5, 5, 62, C.blackMetal),
      box(x, 0, 40, 5, 52, 4, C.blackMetal),
      rbox(x, 4, 60, 5, 44, 3, C.blackMetal, 1),
    ]),
    ...slats(136, 48, 44, 3, 5, TEAK, 2),
    ...[54, 64, 74].map((z) => rbox(0, -18.25, z, 136, 2.5, 7, TEAK, 0.5)),
  ], { seats: [seat(-42, 4, 47), seat(0, 4, 47), seat(42, 4, 47)] }),
  item('lounger', 'Sonnenliege', 'outdoor', [70, 195, 75], [
    ...loungerFrame(),
    // One cushion in two parts that meet at the hinge, and a head pillow lying on the raised one
    rbox(0, 36.5, 28.6, 63, 116, 7, '#d9cfbf', 3),
    onBackrest(35, 4.6, 63, 72, 7, '#d9cfbf', 3),
    onBackrest(54, 11.2, 46, 24, 7.5, C.pillow, 3.5),
  ], { seats: [seat(0, 24, 35.5)] }),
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
  fittedItem('hedge', 'Hecke', 'outdoor', [200, 60, 150], hedgeParts, { againstBoundary: true }),
  fittedItem('hedge-low', 'Hecke, niedrig (Buchs)', 'outdoor', [150, 40, 60], hedgeParts, { againstBoundary: true }),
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
  item('fire-bowl', 'Feuerschale', 'outdoor', [80, 80, 54], [
    ...[0, 120, 240].map((angle) => {
      const rad = (angle * Math.PI) / 180;
      return box(-Math.sin(rad) * 26, Math.cos(rad) * 26, 0, 4, 4, 22, C.blackMetal);
    }),
    // One turned steel bowl: outside up, over the rolled rim and down again on the inside
    lathe(0, 0, 18, 80, 80, 20, C.blackMetal, FIRE_BOWL_PROFILE),
    ...woodFire(0, 0, 21.5, 46, 44, 27),
  ], { light: fireLight(0, 0, 62, 55) }),
  item('pool-round', 'Aufstellpool, rund', 'outdoor', [366, 366, 107], [
    // Wall with a rolled rim, open at the top
    lathe(0, 0, 0, 366, 366, 107, '#4d7fa8', [[0, 0], [0.493, 0], [0.493, 0.95], [0.5, 0.965], [0.5, 0.99], [0.495, 1], [0.488, 0.99], [0.486, 0.95], [0.486, 0.07], [0, 0.07]]),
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
  fittedItem('privacy-screen', 'Sichtschutz, Holz', 'outdoor', [180, 9, 180], ({ width: w, height: h }) => {
    const fields = Math.max(1, Math.round(w / 180));
    const field = w / fields;
    const parts: Part[] = [];
    for (let i = 0; i <= fields; i++) parts.push(box(-w / 2 + 4.5 + (field - 9 / fields) * i, 0, 0, 9, 9, h, C.darkWood));
    const boards = Math.max(2, Math.round(h / 15));
    const step = h / boards;
    for (let i = 0; i < boards; i++) parts.push(box(0, 0, i * step + 1, w - 2, 2.5, step - 2, TEAK));
    return parts;
  }, { againstBoundary: true }),
  item('lawn-mower', 'Rasenmäher', 'outdoor', [55, 150, 100], [
    // Deck at the front, handle rising to the back
    rbox(0, 40, 6, 50, 60, 22, '#3d7d46', 6, { finish: 'plastic' }),
    rbox(0, 40, 28, 30, 30, 14, C.darkGrey, 5),
    rbox(0, -8, 14, 36, 34, 30, C.darkGrey, 6, { finish: 'fabric' }),
    ...[-1, 1].flatMap((side) => [
      wheel(side * 25.4, 62, 18, 4),
      wheel(side * 25.4, 18, 22, 4),
      beam(side * 21, 14, 26, -70, 98, 2.5, 2.5, C.blackMetal),
    ]),
    rbox(0, -70, 96, 46, 3, 3, C.black, 1.4),
  ]),
  item('robot-mower', 'Mähroboter mit Ladestation', 'outdoor', [62, 100, 32], [
    // Charging plate at the back, the mower parked on it
    rbox(0, -12, 0, 62, 76, 2, C.darkGrey, 4),
    rbox(0, -44, 2, 34, 10, 26, C.darkGrey, 3),
    rbox(0, -43, 24, 40, 14, 4, C.darkGrey, 2),
    ...[-1, 1].map((side) => wheel(side * 24, 5, 22, 6)),
    prism(0, 8, 4, 56, 66, 20, '#3d7d46', { radius: 22, finish: 'plastic' }),
    rbox(0, 14, 22, 30, 28, 5, C.darkGrey, 6),
    cyl(0, 2, 26.5, 7, 7, 2, '#c43b30'),
  ]),
  item('wheelbarrow', 'Schubkarre', 'outdoor', [65, 145, 70], [
    wheel(0, WHEELBARROW.wheelY, 38, 9),
    // Axle through the wheel hub out to both handles, so the wheel sits in the frame
    disc(0, WHEELBARROW.wheelY, WHEELBARROW.axleZ, 3, 47, C.blackMetal, { rotation: 90 }),
    ...[-1, 1].flatMap((side) => [
      beam(side * 22, WHEELBARROW.wheelY, WHEELBARROW.axleZ, WHEELBARROW.gripY, WHEELBARROW.gripZ, 3, 3, C.blackMetal),
      // Rubber grips at the back end of the handles
      beam(side * 22, -57, wheelbarrowHandleZ(-57), WHEELBARROW.gripY, WHEELBARROW.gripZ, 4.2, 4.2, C.black, { radius: 1.5 }),
      // Legs reach up into the handles (they used to end a few centimeters below them)
      box(side * 22, WHEELBARROW.legY, 0, 3, 3, wheelbarrowHandleZ(WHEELBARROW.legY) + 0.5, C.blackMetal),
    ]),
    // Cross brace between the legs and a bracket from the handles up to the front of the tub
    box(0, WHEELBARROW.legY, 14, 47, 3, 3, C.blackMetal),
    box(0, 24, wheelbarrowHandleZ(24) - 1.5, 47, 3, WHEELBARROW.tubZ + 1 - (wheelbarrowHandleZ(24) - 1.5), C.blackMetal),
    // Open tub: outer wall up to the rim, then down the inside to a floor below the rim. A closed lid
    // at rim height would lie in the same plane as the soil's top and flicker with it in pie slices.
    lathe(0, 0, WHEELBARROW.tubZ, 62, 90, 28, '#3f6e9a', [[0, 0], [0.34, 0], [0.5, 1], [0.47, 1], [0.445, 0.8], [0, 0.8]], { finish: 'lacquer' }),
    // Heap of soil in the tub, its edge tucked into the tub wall, its top 2 cm below the rim
    lathe(0, 0, 60, 62, 90, 4, C.soil, [[0, 0], [0.45, 0], [0.455, 0.45], [0.38, 0.75], [0.2, 0.95], [0, 1]]),
  ]),
  item('garden-tools', 'Gartengeräte am Wandhalter', 'outdoor', [110, 22, 175], [
    box(0, -9, 120, 110, 4, 8, C.oak),
    ...[-36, -15, 12, 38].map((x) => box(x, -5, 118, 3, 6, 4, C.blackMetal)),
    // Rake, spade, broom and hoe hanging from the rail
    cyl(-36, -3, 20, 3, 3, 135, C.wood),
    box(-36, -3, 12, 34, 4, 8, C.darkGrey),
    cyl(-15, -3, 40, 3, 3, 115, C.wood),
    rbox(-15, -3, 8, 18, 2, 32, C.metal, 2),
    cyl(12, -3, 32, 3, 3, 120, C.wood),
    rbox(12, -3, 6, 40, 7, 26, '#3a3530', 2, { finish: 'fabric' }),
    cyl(38, -3, 26, 3, 3, 128, C.wood),
    box(38, 1, 14, 14, 8, 12, C.metal),
  ], { againstWall: true, collision: 'parts' }),
  item('tool-shed', 'Geräteschuppen, Metall', 'outdoor', [210, 130, 200], [
    box(0, 0, 0, 210, 130, 4, C.concrete),
    // Ribbed walls, two sliding doors at the front, low gable roof
    box(0, 0, 4, 200, 120, 176, '#6f7c72', { finish: 'steel' }),
    ...Array.from({ length: 11 }, (_, i) => box(-90 + i * 18, 60.4, 4, 3, 1.2, 176, '#66726a', { finish: 'steel' })),
    box(-26, 61.5, 6, 50, 1.5, 170, '#77857a', { finish: 'steel' }),
    box(26, 62.5, 6, 50, 1.5, 170, '#77857a', { finish: 'steel' }),
    box(0, 62, 176, 210, 3, 4, '#5d6860'),
    rbox(-5, 63.5, 90, 2, 2.5, 14, C.chrome, 0.8),
    box(0, -32, 180, 210, 65, 3, '#5d6860', { pitch: 10, finish: 'steel' }),
    box(0, 32, 180, 210, 65, 3, '#5d6860', { pitch: -10, finish: 'steel' }),
  ]),
  item('garden-house-modern', 'Gartenhaus, modern (Flachdach)', 'outdoor', [400, 300, 250], [
    box(0, 0, 0, 400, 300, 12, C.concrete),
    // Wooden box with a roof overhang over the terrace at the front
    box(0, -30, 12, 380, 220, 225, '#5b4a3b', { finish: 'wood' }),
    ...Array.from({ length: 19 }, (_, i) => box(-180 + i * 20, 80.6, 12, 4, 1.4, 225, '#4f4033', { finish: 'wood' })),
    box(0, 0, 237, 400, 300, 13, C.darkGrey),
    box(-60, 81.2, 14, 140, 1.2, 205, C.darkGlass),
    box(-60, 81.8, 14, 4, 1, 205, C.blackMetal),
    box(110, 81.2, 120, 90, 1.2, 80, C.darkGlass),
    ...[-195, 195].map((x) => box(x, 145, 12, 10, 10, 225, '#4f4033')),
  ]),
];
