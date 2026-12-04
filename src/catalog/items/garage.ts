import { C, box, disc, item, rbox } from '../parts';
import type { CatalogItem, Part } from '../types';

/**
 * Garage and carport: carports, cars and things for the garage. The garage itself is drawn with walls and
 * gets a garage door (door design "Garagentor", see catalog/doors.ts). Cars face their front to +y.
 */

/** Tinted car windows: opaque and glossy (real glass would show the empty inside). */
const WINDOW = '#1f252c';
const TYRE = '#26282b';
const RIM = '#b4b9be';
const HEADLIGHT = '#eef1f4';
const TAILLIGHT = '#a8241c';

/** Side profile of a car (cm). The cabin is a trapezoid: windshield, roof and rear window. */
interface CarShape {
  readonly width: number;
  readonly length: number;
  /** Height of the roof. */
  readonly height: number;
  /** Ground clearance: lower edge of the body. */
  readonly clearance: number;
  /** Height of the lower window edge (beltline) and the bonnet. */
  readonly belt: number;
  readonly wheel: number;
  /** Distance of each axle from the middle (half the wheelbase). */
  readonly axle: number;
  /** Lower and upper end of the windshield (y, front = +y). */
  readonly windshieldBase: number;
  readonly roofFront: number;
  /** Upper and lower end of the rear window. */
  readonly roofRear: number;
  readonly rearBase: number;
  readonly paint: string;
}

const paint = { finish: 'lacquer' } as const;
/** How far the body's sides stay inside the car's width (cm): the wheels stand out by this much. */
const BODY_INSET = 3;
/** The wheel arch is this much (cm) larger than the tyre. */
const ARCH = 8;

/**
 * Box that fills the triangle between a sloping window line and the cabin: its outer face lies on the line
 * from (y0, z0) at the bottom to (y1, z1) at the top; it reaches `depth` cm into the car. Seen from the side
 * the car's outline then follows the window line.
 */
function slopedWindow(width: number, y0: number, z0: number, y1: number, z1: number, depth: number): Part {
  const length = Math.hypot(y1 - y0, z1 - z0);
  // Lean from upright, positive = top towards the back (−y), like part.pitch
  const lean = Math.atan2(y0 - y1, z1 - z0);
  // Inner normal: towards the cabin's middle and downwards
  const inward = Math.sign(lean) || 1;
  const centerY = (y0 + y1) / 2 - inward * Math.cos(lean) * (depth / 2);
  const centerZ = (z0 + z1) / 2 - Math.abs(Math.sin(lean)) * (depth / 2);
  return box(0, centerY, centerZ - length / 2, width, depth, length, WINDOW, { pitch: (lean * 180) / Math.PI, finish: 'lacquer' });
}

/** A car built from simple parts: body, cabin with sloping windows, roof, wheels, lights and mirrors. */
function car(shape: CarShape): Part[] {
  const { width: w, length: l, height: h, clearance, belt, wheel, axle, paint: color } = shape;
  const half = l / 2;
  const cabinWidth = w - 22;
  const roofTop = h - 4;
  const parts: Part[] = [
    // Body up to the beltline, with bumpers. 1 cm shorter at both ends than bumpers and lights, and 3 cm
    // in at the sides, so the wheels stand out of it: no two faces share a plane (that flickers)
    rbox(0, 0, clearance, w - BODY_INSET * 2, l - 2, belt - clearance, color, 16, paint),
    rbox(0, half - 6, clearance - 2, w - 8, 12, 24, C.darkGrey, 5),
    rbox(0, -half + 6, clearance - 2, w - 8, 12, 24, C.darkGrey, 5),
    // Cabin: the middle part, then windshield and rear window as sloping blocks
    rbox(0, (shape.roofFront + shape.roofRear) / 2, belt - 2, cabinWidth, shape.roofFront - shape.roofRear, roofTop - belt + 2, WINDOW, 4, paint),
    slopedWindow(cabinWidth, shape.windshieldBase, belt - 2, shape.roofFront, roofTop, 40),
    slopedWindow(cabinWidth, shape.rearBase, belt - 2, shape.roofRear, roofTop, 30),
    // Roof
    rbox(0, (shape.roofFront + shape.roofRear) / 2, roofTop, w - 18, shape.roofFront - shape.roofRear + 8, 4, color, 2, paint),
    // Grille, headlights, tail lights
    rbox(0, half - 1.5, clearance + 22, w * 0.42, 1.5, 14, C.darkGrey, 0.7),
    ...[-1, 1].flatMap((side) => [
      rbox(side * (w / 2 - 24), half - 1, belt - 20, 32, 2, 11, HEADLIGHT, 1, { glow: true }),
      rbox(side * (w / 2 - 18), -half + 1, belt - 22, 26, 2, 10, TAILLIGHT, 1, paint),
      // Mirrors in front of the side windows
      rbox(side * (w / 2 - 8), shape.windshieldBase - 18, belt, 16, 10, 9, color, 2, paint),
    ]),
  ];
  // Wheels (not drawn in the plan, the body covers them). From the body outwards, 1 cm apart each, so their
  // faces never share a plane: a dark wheel arch around the tyre, the tyre, the rim
  for (const x of [-1, 1]) {
    for (const y of [-axle, axle]) {
      parts.push(disc(x * (w / 2 - 4), y, wheel / 2 + ARCH / 2, wheel + ARCH, 4, C.darkGrey, { rotation: 90, hideInPlan: true, finish: 'plastic' }));
      parts.push(disc(x * (w / 2 - 12), y, wheel / 2, wheel, 22, TYRE, { rotation: 90, hideInPlan: true, finish: 'plastic' }));
      parts.push(disc(x * (w / 2 - 10.5), y, wheel / 2, wheel * 0.62, 21, RIM, { rotation: 90, hideInPlan: true, finish: 'steel' }));
    }
  }
  return parts;
}

/** Carport: posts, beams and a flat roof that slopes a little to the back for the rain. */
function carport(width: number, depth: number, height: number, postColor: string, roofColor: string): Part[] {
  const post = 12;
  const rows = depth > 520 ? [-1, 0, 1] : [-1, 1];
  const xs = [-(width / 2 - post / 2 - 10), width / 2 - post / 2 - 10];
  const ys = rows.map((row) => row * (depth / 2 - post / 2 - 30));
  const beamTop = height - 6;
  const rafters = Math.max(3, Math.round(depth / 90));
  return [
    ...xs.flatMap((x) => ys.map((y) => box(x, y, 0, post, post, beamTop - 20, postColor))),
    // Beams along the depth on the posts, rafters across them
    ...xs.map((x) => box(x, 0, beamTop - 20, post, depth - 20, 20, postColor)),
    ...Array.from({ length: rafters }, (_, i) =>
      box(0, -depth / 2 + 20 + (i * (depth - 40)) / (rafters - 1), beamTop - 6, width - 4, 6, 6, postColor),
    ),
    // Roof between the fascia boards (and 1 cm in at the sides, so no two faces share a plane)
    box(0, 0, beamTop, width - 2, depth - 6, 4, roofColor, { sharp: true }),
    // Fascia boards at the front and back of the roof
    box(0, depth / 2 - 1.5, beamTop - 8, width, 3, 14, postColor),
    box(0, -depth / 2 + 1.5, beamTop - 8, width, 3, 14, postColor),
  ];
}

export const GARAGE_ITEMS: CatalogItem[] = [
  item('car-small', 'Kleinwagen', 'garage', [170, 385, 150], car({
    width: 170, length: 385, height: 150, clearance: 16, belt: 93, wheel: 60, axle: 122,
    windshieldBase: 72, roofFront: 8, roofRear: -150, rearBase: -178, paint: '#b33a2f',
  })),
  item('car-estate', 'Kombi', 'garage', [185, 480, 150], car({
    width: 185, length: 480, height: 150, clearance: 15, belt: 95, wheel: 66, axle: 140,
    windshieldBase: 92, roofFront: 24, roofRear: -205, rearBase: -228, paint: '#3d5872',
  })),
  item('car-suv', 'SUV', 'garage', [192, 470, 170], car({
    width: 192, length: 470, height: 170, clearance: 22, belt: 106, wheel: 76, axle: 140,
    windshieldBase: 84, roofFront: 22, roofRear: -196, rearBase: -214, paint: '#d8d9d6',
  })),
  item('carport-single', 'Carport', 'garage', [320, 520, 240], carport(320, 520, 240, C.oak, C.darkGrey), { collision: 'parts' }),
  item('carport-double', 'Doppelcarport', 'garage', [600, 520, 240], carport(600, 520, 240, C.blackMetal, C.darkGrey), { collision: 'parts' }),
  item('wallbox', 'Wallbox', 'garage', [26, 14, 40], [
    rbox(1, 0, 0, 24, 12, 40, C.offWhite, 3),
    rbox(1, 6.5, 22, 14, 1, 10, C.screen, 1),
    rbox(1, 6.5, 8, 8, 1, 3, '#4a9a5c', 1, { glow: true }),
    // Charging cable rolled up on the side
    rbox(-11.5, 0, 6, 3, 10, 30, C.black, 1.5),
  ], { elevation: 100, againstWall: true }),
  item('garage-shelf', 'Schwerlastregal', 'garage', [180, 50, 200], [
    ...[-88, 88].flatMap((x) => [-23, 23].map((y) => box(x, y, 0, 4, 4, 200, C.blackMetal))),
    ...[10, 60, 110, 160].map((z) => box(0, 0, z, 176, 46, 3, C.lightWood)),
    // A few boxes on the shelves
    rbox(-50, 0, 13, 50, 38, 30, '#4d6e8f', 1.5),
    rbox(20, 0, 13, 40, 36, 26, C.darkGrey, 1.5),
    rbox(-30, 0, 63, 60, 38, 34, '#c9a56a', 1),
    rbox(55, 0, 113, 45, 36, 28, '#7c8f6d', 1.5),
  ], { againstWall: true }),
];
