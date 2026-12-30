import * as THREE from 'three';
import { C, ball, beam, box, cyl, disc, lathe, rbox } from '../catalog/parts';
import { WHEELBARROW, wheelbarrowHandleZ } from '../catalog/items/outdoor';
import type { Part } from '../catalog/types';
import { loft, pipe, sheet } from './profiles';
import type { ModelPart } from './seating';
import { facing, hoop } from './services';

/** Garden tools and machines, garage shelf, parasol, grill and pool in the realistic visit (cm). */

const RUBBER = '#1e1f21';
const GALVANIZED = '#a9aeb1';
const GREEN = '#3d7d46';
// Colors of these small parts stay as they are in every design
const plastic = { finish: 'plastic', zone: 'fixed' } as const;
const steel = { finish: 'steel', zone: 'fixed' } as const;
const sharp = { sharp: true } as const;
const { cos, sin, abs, PI } = Math;
const LOW = [0, 1] as const;
type Point = readonly [x: number, y: number, z: number];

const rod = (path: readonly Point[], radius: number, color: string, fine: boolean, finish: Part['finish'] = 'plastic'): ModelPart =>
  ({ ...cyl(0, 0, 0, 2, 2, 2, color, { finish, ...(color === RUBBER || color === GALVANIZED ? { zone: 'fixed' } : {}) }), mesh: () => pipe(path, radius, fine) });

/** Body with a rounded rectangular outline; every ring is [width, depth, height]. */
const body = (x: number, y: number, z: number, rings: readonly (readonly [number, number, number, number?])[], color: string, finish: Part['finish'], round: number, fine: boolean, zone?: Part['zone']): ModelPart => ({
  ...box(x, y, z, 10, 10, 10, color, { finish, ...(color === RUBBER || zone ? { zone: zone ?? 'fixed' } : {}) }),
  mesh: () => loft([[0, 0, rings[0]![2]], ...rings.map(([w, d, h]) => [w / 2, d / 2, h] as const), [0, 0, rings[rings.length - 1]![2]]], fine ? 48 : 28, round,
    (px, py, pz, k) => [px, py, pz + (rings[Math.min(rings.length, Math.max(1, k)) - 1]![3] ?? 0)]).translate(x * 0.01, z * 0.01, y * 0.01),
});

const TYRE: readonly (readonly [number, number])[] = [[0.33, 0.12], [0.4, 0.02], [0.46, 0.04], [0.488, 0.14], [0.5, 0.32], [0.5, 0.68], [0.488, 0.86], [0.46, 0.96], [0.4, 0.98], [0.33, 0.88], [0.33, 0.12]];
/** Wheel turning along the depth axis: rubber tyre with lugs, rim and hub cap. */
export function rollingWheel(x: number, y: number, z: number, d: number, w: number, rim: string, fine: boolean, lugs = 0): Part[] {
  const turned = { pitch: 90, rotation: 90 } as const;
  return [
    lathe(x, y, z - w / 2, d, d, w, RUBBER, TYRE, { ...plastic, ...turned }),
    lathe(x, y, z - w * 0.36, d * 0.68, d * 0.68, w * 0.72, rim, [[0, 0.16], [0.36, 0.16], [0.42, 0], [0.5, 0], [0.5, 1], [0.42, 1], [0.36, 0.84], [0, 0.84]], { ...plastic, ...turned }),
    disc(x, y, z, d * 0.2, w * 0.96, GALVANIZED, { rotation: 90, ...steel }),
    ...(fine ? Array.from({ length: lugs }, (_, i) => {
      const a = (i / lugs) * PI * 2;
      return box(x, y + cos(a) * d * 0.495, z + sin(a) * d * 0.495 - 0.5, w * 0.8, 1, d * 0.05, RUBBER, { ...plastic, ...sharp, pitch: (a * 180) / PI });
    }) : []),
  ];
}

function garageShelf(fine: boolean): ModelPart[] {
  const parts: ModelPart[] = [];
  const levels = [10, 60, 110, 160], blue = '#33557d';
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      // Angled uprights with a row of slots, plastic feet
      parts.push(
        box(sx * 89.8, sy * 22.4, 0.6, 0.4, 5, 199, blue, { finish: 'steel', zone: 'trim', ...sharp }), box(sx * 87.4, sy * 24.7, 0.6, 5, 0.4, 199, blue, { finish: 'steel', zone: 'trim', ...sharp }),
        rbox(sx * 88, sy * 23, 0, 4.6, 4.6, 2.4, RUBBER, 0.5, plastic),
      );
      if (sy > 0) for (let i = 0; i < (fine ? 38 : 19); i++) parts.push(box(sx * 87.4, 24.95, 5 + i * (fine ? 5.1 : 10.2), 0.9, 0.1, 2.4, RUBBER, { ...plastic, ...sharp }));
    }
    for (const z of [30, 128]) parts.push(beam(sx * 89.4, -22, z, 22, z + 26, 0.4, 2.4, blue, { finish: 'steel', zone: 'trim', ...sharp }));
  }
  for (const z of levels) parts.push(
    // Beams carry a chipboard shelf
    ...[-1, 1].map((s) => rbox(0, s * 23.2, z - 2.4, 175, 1.6, 5.2, '#d9772b', 0.3, { finish: 'lacquer' })),
    box(0, 0, z + 1.2, 174.6, 45, 1.8, C.lightWood, sharp),
  );
  const crate = (x: number, z: number, w: number, d: number, h: number, color: string): ModelPart[] => [
    // Storage box: tapered tub, ribs, lid with a rim and clips
    body(x, 0, z, [[w * 0.9, d * 0.88, 0], [w * 0.92, d * 0.9, 0.6], [w * 0.98, d * 0.97, h - 4], [w * 0.98, d * 0.97, h - 3]], color, 'plastic', 0.14, fine, 'fixed'),
    body(x, 0, z + h - 3.6, [[w * 0.99, d, 0], [w, d, 0.3], [w, d, 2.2], [w * 0.97, d * 0.96, 3], [w * 0.88, d * 0.85, 3], [w * 0.87, d * 0.84, 2.4]], color, 'plastic', 0.14, fine, 'fixed'),
    ...[-1, 1].map((s) => rbox(x + s * w * 0.499, 0, z + h - 8, 1.4, d * 0.3, 6, RUBBER, 0.5, plastic)),
    box(x, d * 0.485, z + h * 0.32, w * 0.3, 0.3, h * 0.26, C.offWhite, { ...plastic, ...sharp }),
  ];
  const carton = (x: number, y: number, z: number, w: number, d: number, h: number, turn: number): ModelPart[] => [
    rbox(x, y, z, w, d, h, '#b58a58', 0.4, { finish: 'paint', zone: 'fixed', rotation: turn }),
    box(x, y, z + 0.1, 5, d + 0.16, h, '#cdb084', { ...plastic, ...sharp, rotation: turn }),
  ];
  parts.push(
    ...crate(-50, 13, 50, 38, 30, '#4d6e8f'), ...crate(18, 13, 44, 36, 26, C.darkGrey), ...crate(55, 113, 45, 36, 28, '#7c8f6d'),
    ...carton(-42, 0, 63, 48, 38, 32, 2), ...carton(-44, 0, 95.2, 32, 28, 12, -7), ...carton(-52, -2, 163, 44, 34, 26, -3),
    // Toolbox with a folding handle
    body(28, 2, 63, [[42, 22, 0], [43, 23, 0.6], [43, 23, 13], [44.5, 24, 13.2], [44.5, 24, 15], [42, 22, 19], [38, 18, 20.4]], '#b3302a', 'plastic', 0.16, fine, 'fixed'),
    rod([[14, 2, 83], [15, 2, 87], [28, 2, 88], [41, 2, 87], [42, 2, 83]], 0.9, RUBBER, fine), ...[17, 39].map((x) => rbox(x, 14, 74, 4, 1, 5, GALVANIZED, 0.4, steel)),
  );
  // Paint tins with wire handles
  for (const [x, y, z, r, tone] of [[70, 6, 63, 8.5, '#d8d3c4'], [72, -12, 63, 8.5, '#86a7ad'], [-20, 4, 113, 8.5, '#c9a24e'], [-38, 2, 113, 7, '#d8d3c4']] as const) parts.push(
    cyl(x, y, z, r * 2, r * 2, r * 2, GALVANIZED, steel), cyl(x, y, z + 2.4, r * 2.03, r * 2.03, r * 1.3, tone, { finish: 'paint', zone: 'fixed' }),
    lathe(x, y, z + r * 2 - 0.1, r * 2.06, r * 2.06, 0.8, GALVANIZED, [[0, 0], [0.42, 0], [0.43, 0.9], [0.5, 0.9], [0.5, 0], [0.48, -0.6]], steel),
  );
  // Two winter tyres on the top shelf
  for (const i of LOW) parts.push(lathe(44 + i * 2, 0, 163 + i * 16.6, 44, 44, 16.4, RUBBER, TYRE.map(([r, h]) => [r, h] as const), plastic),
    lathe(44 + i * 2, 0, 165 + i * 16.6, 30, 30, 12, GALVANIZED, [[0, 0.7], [0.18, 0.74], [0.4, 0.55], [0.44, 1], [0.5, 1], [0.5, 0], [0.44, 0], [0.4, 0.45], [0, 0.6]], steel));
  return parts;
}

function bins(fine: boolean): ModelPart[] {
  return ([[-34, C.darkGrey, '#3a3e43'], [34, '#3f6e9a', '#3f6e9a']] as const).flatMap(([x, color, lid]): ModelPart[] => [
    // Tapered tub with a collar, stiffening ribs and a foot in front
    body(x, 1, 3, [[44, 48, 3, -4], [46, 51, 4, -4], [49, 55, 12, -3], [55, 64, 82, 0], [56, 65, 84, 0], [59, 68, 84.4, 0], [59.4, 68.4, 85.4, 0], [59.4, 68.4, 91, 0], [58, 67, 92, 0]], color, 'plastic', 0.17, fine, 'appliance'),
    ...[-14, 0, 14].map((dx) => beam(x + dx, 25.6, 18, 32.6, 78, 1.6, 1.4, color, { finish: 'plastic', zone: 'appliance', radius: 0.5 })),
    rbox(x, 21, 0, 40, 7, 10, color, 2, { finish: 'plastic', zone: 'appliance' }),
    // Domed lid with a front lip and grips
    {
      ...box(x, 0, 95, 60, 70, 8, lid, { finish: 'plastic', zone: 'appliance' }),
      mesh: () => loft([[0, 0, 0], [30, 35, 0], [30.6, 35.6, 0.5], [30.6, 35.6, 3.2], [29.8, 34.8, 4.4], [27, 32, 6.2], [20, 24, 8.3], [10, 12, 9.6], [0, 0, 10]], fine ? 48 : 28, 0.19)
        .translate(x * 0.01, 0.95, 0.01),
    },
    ...[-15, 15].map((dx) => rbox(x + dx, 36.2, 95.4, 13, 3, 2.4, lid, 1, { finish: 'plastic', zone: 'appliance' })),
    // Embossed plate, hinge bar, axle and wheels at the back
    rbox(x, 32.1, 62, 17, 1.2, 11, lid, 0.5, { finish: 'plastic', zone: 'appliance', pitch: -6.5 }), rbox(x, 32.9, 65.6, 9, 0.6, 3.4, C.offWhite, 0.25, { ...plastic, pitch: -6.5 }),
    rod([[x - 27, -31, 92], [x - 25, -35.6, 94], [x, -36, 94], [x + 25, -35.6, 94], [x + 27, -31, 92]], 1.5, RUBBER, fine),
    disc(x, -27, 10, 2.4, 52, GALVANIZED, { rotation: 90, ...steel }),
    ...[-1, 1].flatMap((s) => rollingWheel(x + s * 26, -27, 10, 20, 5, '#4a4e53', fine)),
  ]);
}

function lawnMower(fine: boolean): ModelPart[] {
  const grip: Point[] = [[-21, 12, 30], [-21, -20, 54], [-21, -56, 85], [-20, -69, 97], [-13, -72.4, 99], [13, -72.4, 99], [20, -69, 97], [21, -56, 85], [21, -20, 54], [21, 12, 30]];
  const slots = Array.from({ length: fine ? 9 : 5 }, (_, i) => box(0, 27.5 + i * (fine ? 3 : 6), 40.6, 22, 1.2, 0.5, RUBBER, { ...plastic, ...sharp }));
  return [
    // Pressed steel deck: skirt, step, raised volute
    body(0, 40, 6, [[46, 58, 0], [50, 62, 0.4], [50, 62, 2.2], [48, 60, 4], [47, 59, 11], [44, 56, 14.6], [38, 47, 17], [32, 38, 18]], GREEN, 'lacquer', 0.36, fine),
    // Engine with cooling fins, shroud, tank cap, exhaust and starter grip
    ...Array.from({ length: fine ? 6 : 3 }, (_, i) => rbox(0, 42, 23.6 + i * (fine ? 1.5 : 3), 26, 26, 0.7, GALVANIZED, 0.3, steel)),
    cyl(0, 42, 22, 20, 20, 12, RUBBER, plastic),
    body(0, 40, 32, [[26, 28, 0], [28, 30, 0.6], [28, 30, 5], [25, 27, 8], [17, 19, 9.4]], RUBBER, 'plastic', 0.4, fine), ...slots,
    cyl(-9, 52, 36, 5.4, 5.4, 3.6, C.darkGrey, plastic), rbox(16, 44, 26, 6, 13, 6, GALVANIZED, 1.4, steel),
    rbox(0, 55.4, 31, 12, 1.4, 4, '#c43b30', 0.4, plastic),
    // Grass box with frame and flap
    body(0, -7, 14, [[30, 28, 0], [36, 33, 2], [38, 36, 14], [37, 35, 25], [33, 31, 30]], '#33373a', 'fabric', 0.24, fine),
    rod([[-19, 8, 18], [-19.4, 9.4, 38], [-15, 9, 44], [15, 9, 44], [19.4, 9.4, 38], [19, 8, 18]], 0.7, RUBBER, false),
    rod([[-8, -4, 44], [-6, -5, 48], [6, -5, 48], [8, -4, 44]], 0.8, RUBBER, false),
    ...[-1, 1].flatMap((s) => [
      ...rollingWheel(s * 25, 62, 9, 18, 4.4, C.offWhite, fine, 18), ...rollingWheel(s * 25, 18, 11, 22, 4.4, C.offWhite, fine, 22),
      disc(s * 21, -20, 54, 4.6, 3.4, RUBBER, { rotation: 90, ...plastic }), rbox(s * 21.4, 13, 24, 3, 7, 10, GALVANIZED, 0.8, steel),
    ]),
    rod(grip, 1.25, C.blackMetal, fine),
    // Foam grip, dead man's bar, cable
    rod([[-12, -72.4, 99], [0, -72.4, 99], [12, -72.4, 99]], 1.75, RUBBER, fine),
    rod([[-19.6, -60, 91], [-16, -66, 98], [0, -67, 98.6], [16, -66, 98], [19.6, -60, 91]], 0.45, '#c43b30', false),
    rod([[19, -64, 93], [23, -36, 64], [22, -4, 40], [12, 30, 36]], 0.35, RUBBER, false),
  ];
}

function robotMower(fine: boolean): ModelPart[] {
  // Low shell with a pointed front, over a dark bumper
  const shell = (rings: readonly (readonly [number, number, number])[], color: string, finish: Part['finish']): ModelPart => ({
    ...box(0, 8, 10, 56, 66, 16, color, { finish }),
    mesh: () => loft(rings, fine ? 56 : 32, 0.62, (x, y, z) => [x * (1 - 0.16 * Math.max(0, z / 33) ** 2), y - (z > 0 ? (0.09 * y * z) / 33 : 0), z]).translate(0, 0, 0.08),
  });
  return [
    // Station: ground plate with guides, back wall, roof and cable
    body(0, -12, 0, [[60, 74, 0], [62, 76, 0.6], [62, 76, 1.4], [60, 74, 2.2]], C.darkGrey, 'plastic', 0.18, fine, 'fixed'),
    ...[-1, 1].map((s) => rbox(s * 9, -6, 2, 2, 52, 1.2, '#3a3e43', 0.5, plastic)),
    body(0, -44, 2, [[36, 11, 0], [33, 9, 3], [30, 8, 20], [33, 11, 27], [31, 10, 29]], C.darkGrey, 'plastic', 0.34, fine, 'fixed'),
    rbox(0, -39, 11, 12, 1.4, 5, '#c2a24b', 0.4, steel), disc(0, -38.6, 25, 2.2, 0.6, '#57b96b', { glow: true }),
    // Mower
    shell([[0, 0, 4], [24, 29, 4], [26.4, 31.4, 5], [27, 32, 8], [27, 32, 10.5], [26, 31, 11.4]], RUBBER, 'plastic'),
    shell([[0, 0, 10.6], [27.4, 32.4, 10.6], [28, 33, 11.6], [27.8, 32.8, 14], [26.4, 31.2, 17.6], [23.4, 28, 21], [18, 21.6, 23.4], [9, 11, 24.4], [0, 0, 24.6]], GREEN, 'lacquer'),
    // Keypad under a lid, stop button, lamps in front
    body(0, 13, 23.2, [[23, 24, 0], [24, 25, 0.6], [22.6, 23.6, 2], [17, 18, 2.7]], RUBBER, 'plastic', 0.42, fine),
    rbox(0, 17, 25.6, 10, 5, 0.5, '#0c1014', 0.2, { finish: 'screen' }), ...[-3, 0, 3].map((x) => cyl(x, 10, 25.6, 1.8, 1.8, 0.5, C.grey, plastic)),
    lathe(0, -7, 23.4, 9, 9, 3.4, '#c43b30', [[0, 0], [0.5, 0], [0.5, 0.6], [0.44, 0.9], [0.3, 1], [0, 1]], plastic),
    ...[-1, 1].flatMap((s) => [...rollingWheel(s * 25, -8, 11, 21, 5.6, C.darkGrey, fine, 16), rbox(s * 9, 39, 12.6, 6, 1.4, 1.5, C.offWhite, 0.6, { ...plastic, rotation: s * -10 })]),
    disc(0, 30, 4.4, 5, 3, RUBBER, { rotation: 90, ...plastic }),
  ];
}

function wheelbarrow(fine: boolean): ModelPart[] {
  const { wheelY, axleZ, gripY, gripZ, legY, tubZ } = WHEELBARROW;
  // Hopper: steep behind, sloping far out over the wheel
  const tub = (inset: number, from: number, up: boolean): (readonly [number, number, number])[] => {
    const levels = [from, 0.12, 0.35, 0.7, 1].filter((t, i) => i === 0 || t > from);
    const rings = levels.map((t) => [17 + 13.4 * t ** 0.8 - inset, 24 + 19 * t - inset, 28 * t] as const);
    return up ? rings : rings.reverse();
  };
  const hopper: ModelPart = {
    ...box(0, 0, tubZ, 62, 88, 28, '#3f6e9a', { finish: 'lacquer' }),
    mesh: () => loft([[0, 0, 0], ...tub(0, 0, true), [31, 44, 28], [31.4, 44.4, 28.8], [31, 44, 29.4], [30, 43, 29.2], ...tub(0.7, 0.05, false), [0, 0, 1.4]], fine ? 56 : 32, 0.42,
      (x, y, z) => [x, y, z + 6 * (y / 28 - 0.4)]).translate(0, tubZ * 0.01, 0),
  };
  const heap: ModelPart = {
    ...box(0, 0, 60, 56, 80, 8, C.soil, { finish: 'terracotta' }),
    mesh: () => loft([[25, 36, -3], [25.6, 36.6, 0.6], [21, 30, 3.4], [13, 19, 5.6], [6, 9, 6.6], [0, 0, 6.8]], fine ? 48 : 24, 0.42,
      (x, y, z, k, a) => [x, y + (k ? 0.8 * sin(x * 0.45 + a * 3) * cos(z * 0.38 + k) : 0), z + 2.4]).translate(0, 0.6, 0),
  };
  return [
    hopper, heap,
    ...rollingWheel(0, wheelY, axleZ, 38, 9, '#d3a630', fine, 24),
    disc(0, wheelY, axleZ, 2, 47, GALVANIZED, { rotation: 90, ...steel }),
    ...[-1, 1].flatMap((s): ModelPart[] => [
      // One bent tube from the axle to the grip, legs bent from the same tube
      rod([[s * 22, wheelY, axleZ], [s * 22, wheelY - 40, wheelbarrowHandleZ(wheelY - 40)], [s * 22, -20, wheelbarrowHandleZ(-20)], [s * 23, gripY + 8, gripZ - 3], [s * 23, gripY, gripZ]], 1.6, C.blackMetal, fine),
      rod([[s * 23, -57, wheelbarrowHandleZ(-57) + 0.3], [s * 23, -64, wheelbarrowHandleZ(-64) + 0.2], [s * 23, gripY - 1, gripZ]], 2.2, RUBBER, fine),
      rod([[s * 22, -8, wheelbarrowHandleZ(-8)], [s * 22, legY + 8, 18], [s * 22, legY, 3], [s * 22, legY - 6, 1.4], [s * 22, legY - 12, 4], [s * 22, legY - 9, wheelbarrowHandleZ(legY - 9)]], 1.4, C.blackMetal, fine),
      disc(s * 24.4, wheelY, axleZ, 4.4, 1.6, GALVANIZED, { rotation: 90, ...steel }),
      beam(s * 22, 30, wheelbarrowHandleZ(30), 40, 58, 2.4, 0.8, C.blackMetal, { ...plastic, ...sharp }),
    ]),
    box(0, legY, 14, 44, 2.4, 2.4, C.blackMetal, { ...plastic, radius: 0.6 }), box(0, 10, wheelbarrowHandleZ(10) - 0.6, 44, 5, 1.6, C.blackMetal, plastic),
  ];
}

function gardenTools(fine: boolean): ModelPart[] {
  const parts: ModelPart[] = [rbox(0, -9.6, 120, 110, 2.6, 9, C.oak, 0.6), ...[-46, 46].map((x) => disc(x, -8.1, 124.5, 1.6, 0.5, GALVANIZED, { finish: 'steel', zone: 'trim' }))];
  const shaft = (x: number, z: number, top: number, bow = 0) => parts.push(
    rod([[x, -2.4, z], [x, -2.4 + bow, (z + top) / 2], [x, -2.4, top]], 1.5, C.wood, fine, 'wood'), ball(x, -2.4, top - 1.6, 3, 3, 3.2, C.wood),
    // Sprung clip of the rail
    ...[-1, 1].map((s) => rbox(x + s * 2.1, -4.6, 122, 0.9, 7.6, 5, C.blackMetal, 0.35, plastic)), rbox(x, -7.9, 121.4, 6.4, 1.2, 6.2, C.blackMetal, 0.4, plastic),
  );
  // Rake: steel bar with bent tines
  shaft(-36, 20, 155);
  parts.push(rbox(-36, -2.4, 13.6, 36, 1, 2.6, '#4b6d53', 0.4, { finish: 'lacquer' }), cyl(-36, -2.4, 15, 4, 4, 11, '#4b6d53', { finish: 'lacquer' }));
  for (let i = 0; i < 14; i++) parts.push(fine ? rod([[-53 + i * 2.62, -2.4, 14.6], [-53 + i * 2.62, 2.4, 14], [-53 + i * 2.62, 5, 9.4]], 0.32, '#4b6d53', false, 'lacquer')
    : box(-53 + i * 2.62, 1.4, 11, 0.6, 7, 0.8, '#4b6d53', { finish: 'lacquer', ...sharp }));
  // Spade: curved blade with a pointed edge, D-shaped grip
  shaft(-13, 39, 150);
  const bladeMesh = (side: number) => sheet(fine ? 12 : 8, fine ? 12 : 8, (u, v) => {
      const s = 2 * u - 1, tip = v < 0.35 ? 1 - (1 - v / 0.35) ** 2 * 0.16 : 1;
      return [-13 + s * 9.4 * tip, -2.6 - 0.3 * side - 1.5 * (1 - s * s) + 0.9 * sin(v * PI), 7 + 33 * v + (1 - v) * 4 * s * s];
    }, [-13, side ? 40 : -40, 24]);
  const blade: ModelPart = { ...box(-13, -2.4, 8, 19, 3, 32, GALVANIZED, { finish: 'steel', zone: 'trim' }), mesh: () => bladeMesh(0) };
  parts.push(blade, { ...blade, mesh: () => bladeMesh(1) },
    cyl(-13, -2.4, 34, 4.2, 4.2, 14, GALVANIZED, { finish: 'steel', zone: 'trim' }), rod([[-13, -2.4, 149], [-18, -2.4, 153], [-18, -2.4, 159], [-13, -2.4, 160.4], [-8, -2.4, 159], [-8, -2.4, 153], [-13, -2.4, 149]], 1.3, C.wood, fine, 'wood'));
  // Broom: wooden head and bristles splayed in bundles
  shaft(12, 33, 152);
  parts.push(rbox(12, -2, 26, 40, 6.4, 5, C.wood, 1.4), cyl(12, -2.4, 30, 4.2, 4.2, 6, C.wood));
  const tufts = fine ? 19 : 11;
  for (let i = 0; i < tufts; i++) for (const y of [-1.4, 1.4]) {
    const t = i / (tufts - 1) - 0.5;
    parts.push(cylinderTuft(12 + t * 37, -2 + y, 27, 12 + t * 43, -2 + y * 2.1, 6 + (i % 3) * 0.6, 40 / tufts / 1.7));
  }
  // Hoe: forged blade on a goose neck
  shaft(38, 32, 154);
  parts.push(rod([[38, -2.4, 36], [38, -2.2, 26], [38, 2.4, 19.6], [38, 6, 19]], 0.95, GALVANIZED, fine, 'steel'), cyl(38, -2.4, 31, 4, 4, 9, GALVANIZED, { finish: 'steel', zone: 'trim' }),
    { ...rbox(38, 6.4, 6, 15, 0.7, 13.6, GALVANIZED, 0.3, steel), pitch: 9 });
  return parts;
}

function cylinderTuft(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number): ModelPart {
  return {
    ...cyl(x0, y0, z1, 2, 2, 2, '#8a6d45', { finish: 'paint', zone: 'textile' }),
    mesh: () => {
      const g = new THREE.CylinderGeometry(r * 0.006, r * 0.0125, 1, 6, 1, true);
      const from = new THREE.Vector3(x0, z0, y0).multiplyScalar(0.01), to = new THREE.Vector3(x1, z1, y1).multiplyScalar(0.01);
      const along = from.clone().sub(to), length = along.length();
      g.scale(1, length, 1).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize()));
      return g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
    },
  };
}

function parasol(fine: boolean): ModelPart[] {
  const ribs = 8, radius = 125;
  // Cloth hangs a little between the ribs, its edge drops as a short valance
  const at = (u: number, v: number, drop: number): Point => {
    const a = u * PI * 2, k = abs(((u * ribs) % 1) - 0.5) * 2, sag = 1 - k * k;
    const straight = cos(PI / ribs) / cos(((((u * ribs) % 1) - 0.5) * 2 * PI) / ribs);
    const r = radius * v * (1 - (1 - straight) * v) ;
    return [cos(a) * r, sin(a) * r, 238.5 - 41 * v ** 1.12 - sag * 4.2 * sin(v * PI * 0.62) - drop];
  };
  const cloth = (drop: number, inside: Point): ModelPart => ({
    ...box(0, 0, 200, 250, 250, 40, C.canvas), mesh: () => sheet(ribs * (fine ? 10 : 5), fine ? 10 : 5, (u, v) => at(u, 0.02 + v * 0.98, drop), inside),
  });
  const valance = (gap: number, inside: Point): ModelPart => ({
    ...box(0, 0, 190, 250, 250, 12, C.canvas),
    mesh: () => sheet(ribs * (fine ? 10 : 5), 2, (u, v) => {
      const [x, y, z] = at(u, 1, 0), wave = 1 + 0.35 * abs(sin(u * PI * ribs * 3));
      return [x * gap, y * gap, z - v * 9.5 * wave];
    }, inside),
  });
  const parts: ModelPart[] = [
    cloth(0, [0, 0, -400]), cloth(0.7, [0, 0, 900]), valance(1, [0, 0, 190]), valance(0.994, [400, 0, 190]),
    // Upper vent cap
    { ...box(0, 0, 238, 50, 50, 6, C.canvas), mesh: () => sheet(ribs * (fine ? 6 : 3), 3, (u, v) => { const [x, y, z] = at(u, 0.03 + v * 0.22, 0); return [x, y, z + 3 - v * 0.8]; }, [0, 0, 0]) },
    // Base: cast plate with a grip, pole in two parts with a crank
    lathe(0, 0, 0, 50, 50, 8, C.concrete, [[0, 0], [0.49, 0], [0.5, 0.1], [0.5, 0.5], [0.48, 0.68], [0.2, 0.96], [0.1, 1], [0, 1]]),
    cyl(0, 0, 7, 7.4, 7.4, 26, C.blackMetal, steel), rbox(5.4, 0, 24, 6, 1.6, 4, C.blackMetal, 0.7, plastic),
    cyl(0, 0, 8, 4.8, 4.8, 230, C.white, { finish: 'lacquer' }), cyl(0, 0, 118, 5.6, 5.6, 3, C.metal),
    rbox(0, 4, 106, 6, 6, 9, C.blackMetal, 1.6, plastic), rod([[0, 6, 110], [0, 11, 110], [0, 11.4, 103], [0, 15, 102.4]], 0.6, C.metal, fine, 'steel'),
    cyl(0, 0, 196, 9, 9, 5, C.blackMetal, plastic), cyl(0, 0, 232, 8, 8, 4, C.blackMetal, plastic), ball(0, 0, 239.6, 5, 5, 5.4, C.blackMetal),
  ];
  for (let i = 0; i < ribs; i++) {
    const u = i / ribs, p = (v: number): Point => { const [x, y, z] = at(u, v, 0); return [x, y, z - 1.6]; };
    parts.push(rod([p(0.03), p(0.35), p(0.7), p(0.985)], 0.7, C.white, false, 'lacquer'));
    const [x, y, z] = p(0.52);
    parts.push(rod([[cos(u * PI * 2) * 4, sin(u * PI * 2) * 4, 199], [x * 0.5, y * 0.5, 199 + (z - 199) * 0.5], [x, y, z]], 0.55, C.white, false, 'lacquer'));
  }
  return parts;
}

function grill(fine: boolean): ModelPart[] {
  const arc = (n: number, f: (t: number) => readonly [number, number]) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
  const parts: ModelPart[] = [
    lathe(0, 0, 57, 54, 54, 25, C.black, [...arc(11, (t) => [0.5 * sin((t * PI) / 2), 1 - cos((t * PI) / 2) * 1] as const), [0.485, 1], [0.44, 0.86], [0, 0.86]], { finish: 'lacquer' }),
    // Lid: rolled rim, dome, vent disc, thermometer and wooden handle
    lathe(0, 0, 81.6, 56, 56, 1.8, C.black, [[0.44, 0], [0.5, 0.1], [0.5, 0.9], [0.44, 1]], { finish: 'lacquer' }),
    lathe(0, 0, 83, 54.6, 54.6, 13.4, C.black, [[0.46, 0], ...arc(11, (t) => [0.5 * cos((t * PI) / 2) ** 0.92, 0.04 + 0.96 * sin((t * PI) / 2)] as const)], { finish: 'lacquer' }),
    ...[-6, 6].map((x) => box(x, 7, 95, 1, 1.6, 4.2, C.metal, sharp)), rbox(0, 7, 97.6, 17, 2.6, 2.6, C.darkWood, 1.1),
    lathe(-11, -9, 93.6, 8, 8, 0.8, C.metal, [[0, 0], [0.5, 0], [0.5, 0.7], [0.4, 1], [0, 1]], { pitch: -18, rotation: 50 }),
    { ...facing(0, 20.6, 89.6, 5.4, 1.4, C.metal, [[0, 0], [0.5, 0], [0.5, 0.7], [0.44, 1], [0, 1]], steel), pitch: -52 },
    // Ash pan and the ring that holds it
    lathe(0, 0, 40, 26, 26, 5, C.metal, [[0, 0], [0.3, 0], [0.46, 0.5], [0.5, 1], [0.47, 1], [0.42, 0.55], [0, 0.2]]), cyl(0, 0, 44, 1.2, 1.2, 14, C.metal),
    // Grips at both sides
    rod([[27.6, -5, 76], [31, -2.6, 72], [31, 2.6, 72], [27.6, 5, 76]], 0.9, C.darkWood, fine, 'wood'), rod([[-27.6, -5, 76], [-31, -2.6, 72], [-31, 2.6, 72], [-27.6, 5, 76]], 0.9, C.darkWood, fine, 'wood'),
  ];
  const legs = [0, 120, 240].map((angle) => {
    const a = (angle * PI) / 180;
    return [-sin(a), cos(a)] as const;
  });
  for (const [dx, dy] of legs) {
    parts.push(rod([[dx * 13, dy * 13, 61], [dx * 17, dy * 17, 32], [dx * 21.4, dy * 21.4, dy > 0 ? 1.4 : 7]], 1.25, GALVANIZED, fine, 'steel'));
    if (dy > 0) parts.push(ball(dx * 21.6, dy * 21.6, 0, 3.4, 3.4, 3, RUBBER, plastic));
    else parts.push(...rollingWheel(dx * 24.4, dy * 21.4, 7.5, 15, 3.4, C.darkGrey, fine));
  }
  // Wire shelf between the legs
  parts.push(disc(0, legs[1]![1] * 21.4, 7.5, 1.2, 40, GALVANIZED, { rotation: 90, ...steel }));
  for (let i = -4; i <= 4; i++) parts.push(rod([[i * 3.2, -9, 19], [i * 2.4, 2, 19], [i * 1.3, 13 - abs(i) * 0.8, 19]], 0.28, GALVANIZED, false, 'steel'));
  return parts;
}

function pool(fine: boolean, parts: readonly Part[]): ModelPart[] {
  const water = parts.filter((p) => p.color === C.water), wall = '#8f9ba3', r = 180;
  const waves = fine ? 96 : 60;
  const side = (radius: number, from: number, to: number, ripple: number, color: string, inside: boolean, finish: 'steel' | 'plastic'): ModelPart => ({
    ...cyl(0, 0, from, 2 * r, 2 * r, to - from, color, { finish, zone: finish === 'steel' ? 'appliance' : 'fixed' }),
    mesh: () => sheet(waves, 1, (u, v) => {
      const a = u * PI * 2, k = radius + (ripple && Math.round(u * waves) % 2 ? ripple : 0);
      return [cos(a) * k, sin(a) * k, from + v * (to - from)];
    }, inside ? [0, 0, 50] : [2000, 0, 50]),
  });
  const out: ModelPart[] = [
    ...water,
    side(r - 0.6, 0, 103, 0.9, wall, true, 'steel'),
    // Blue liner, a tile border below the rim
    side(177.6, 6, 103, 0, '#4d7fa8', false, 'plastic'), side(177.3, 91, 97, 0, '#2f5d86', false, 'plastic'), side(177.2, 93.6, 94.4, 0, '#d7e4ea', false, 'plastic'),
    cyl(0, 0, 0, 2 * r - 4, 2 * r - 4, 6.5, '#4d7fa8', plastic),
    lathe(0, 0, 101.4, 366, 366, 4, C.offWhite, [[0.481, 0], [0.5, 0], [0.5, 0.7], [0.496, 1], [0.484, 1], [0.481, 0.8], [0.481, 0]], plastic),
    lathe(0, 0, 0, 364, 364, 3, C.offWhite, [[0.486, 0], [0.5, 0], [0.5, 1], [0.486, 1]], plastic),
  ];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2 + PI / 12, turn = (a * 180) / PI - 90;
    out.push(rbox(cos(a) * 181.6, sin(a) * 181.6, 0, 10, 2.4, 102, C.offWhite, 0.8, { ...plastic, rotation: turn }),
      rbox(cos(a) * 180, sin(a) * 180, 102.4, 15, 5.6, 4, C.offWhite, 1.2, { ...plastic, rotation: turn }));
  }
  // Skimmer inside, return jet and hoses at the wall
  out.push(rbox(0, 173, 84, 24, 7, 18, C.offWhite, 1.4, plastic), box(0, 169.4, 87, 17, 0.4, 7, RUBBER, { ...plastic, ...sharp }), facing(38, 180.4, 60, 9, 2, C.offWhite, [[0, 0], [0.5, 0], [0.45, 1], [0, 1]], plastic),
    hoop(38, 180.6, 60, 6, 3.4, 2.2, C.grey, plastic));
  return out;
}

export function gardenGear(id: string, parts: readonly Part[], fine: boolean): ModelPart[] | undefined {
  switch (id) {
    case 'garage-shelf': return garageShelf(fine);
    case 'bins': return bins(fine);
    case 'lawn-mower': return lawnMower(fine);
    case 'robot-mower': return robotMower(fine);
    case 'wheelbarrow': return wheelbarrow(fine);
    case 'garden-tools': return gardenTools(fine);
    case 'parasol': return parasol(fine);
    case 'grill': return grill(fine);
    case 'pool-round': return pool(fine, parts);
  }
  return;
}
