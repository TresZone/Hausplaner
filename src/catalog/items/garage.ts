import { C, beam, box, disc, item, prism, rbox } from '../parts';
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

/** Spoked bicycle wheel standing upright along y, centered at (y, z), diameter of the tyre in cm. */
function bicycleWheel(y: number, z: number, diameter: number): Part[] {
  const r = diameter / 2;
  const rimR = r - 4.4;
  const parts: Part[] = [
    prism(0, y, z - 2.5, diameter, diameter, 5, TYRE, { radius: r, hollow: { rim: 4.5, depth: 0, through: true, radius: r - 4.5 }, pitch: 90, rotation: 90, finish: 'plastic' }),
    prism(0, y, z - 1.5, rimR * 2, rimR * 2, 3, RIM, { radius: rimR, hollow: { rim: 2.5, depth: 0, through: true, radius: rimR - 2.5 }, pitch: 90, rotation: 90, finish: 'steel' }),
    disc(0, y, z, 5, 10, C.darkGrey, { rotation: 90 }),
  ];
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2;
    const reach = rimR - 2;
    parts.push(beam(i % 2 ? 1.5 : -1.5, y, z, y + Math.cos(angle) * reach, z + Math.sin(angle) * reach, 0.35, 0.35, C.chrome, { hideInPlan: true }));
  }
  return parts;
}

/**
 * Bicycle (28 inch wheels) seen from the side along y, front wheel at +y; `electric` adds the battery on
 * the down tube and the motor at the pedals.
 */
function bicycle(frame: string, electric: boolean): Part[] {
  const wheel = 70;
  const axle = 55;
  const hubZ = wheel / 2;
  const bottomBracket: [number, number] = [-8, 30];
  const seatCluster: [number, number] = [-22, 78];
  const headTop: [number, number] = [40, 86];
  const headBottom: [number, number] = [44, 68];
  const tube = (from: [number, number], to: [number, number], size: number, x = 0, color = frame): Part =>
    beam(x, from[0], from[1], to[0], to[1], size, size, color, { finish: 'lacquer' });
  const parts: Part[] = [
    ...bicycleWheel(-axle, hubZ, wheel),
    ...bicycleWheel(axle, hubZ, wheel),
    tube(bottomBracket, [-24, 84], 3.5),
    tube(seatCluster, headTop, 3.5),
    tube(bottomBracket, headBottom, 4),
    tube(headBottom, [40.5, 88], 4.5),
    ...[-1, 1].flatMap((side) => [
      tube(headBottom, [axle, hubZ], 2.2, side * 4.5),
      tube(bottomBracket, [-axle, hubZ], 2, side * 4),
      tube(seatCluster, [-axle, hubZ], 1.8, side * 4),
    ]),
    // Seat post and saddle, stem and handlebar with grips
    beam(0, -24, 84, -27, 93, 2.7, 2.7, C.metal),
    rbox(0, -28, 92, 15, 27, 6, C.black, 2, { finish: 'leather' }),
    beam(0, 40.5, 88, 38, 95, 3, 3, C.blackMetal),
    box(0, 36, 95, 58, 3, 3, C.blackMetal),
    ...[-1, 1].map((side) => rbox(side * 26, 36, 94.6, 8, 3.8, 3.8, C.black, 1.5)),
    // Drive: chain ring, cranks with pedals, chain to the rear sprocket
    disc(5.5, bottomBracket[0], bottomBracket[1], 20, 0.8, C.metal, { rotation: 90 }),
    disc(5.5, -axle, hubZ, 9, 0.8, C.metal, { rotation: 90 }),
    beam(5.5, bottomBracket[0], bottomBracket[1] + 10, -axle, hubZ + 4.5, 0.6, 0.6, C.darkGrey),
    beam(5.5, bottomBracket[0], bottomBracket[1] - 10, -axle, hubZ - 4.5, 0.6, 0.6, C.darkGrey),
    beam(7, bottomBracket[0], bottomBracket[1], 4, 18, 2, 3, C.metal),
    beam(-7, bottomBracket[0], bottomBracket[1], -20, 42, 2, 3, C.metal),
    box(11, 4, 17, 8, 5, 2, C.black),
    box(-11, -20, 41, 8, 5, 2, C.black),
    // Kickstand on the left
    beam(-6, -14, 30, -22, 1, 2, 2, C.metal),
  ];
  if (electric) {
    parts.push(
      beam(0, bottomBracket[0] + 6, bottomBracket[1] + 8, headBottom[0] - 8, headBottom[1] - 3, 7, 6, C.darkGrey, { finish: 'plastic' }),
      rbox(0, -8, 22, 10, 18, 14, C.darkGrey, 2, { finish: 'plastic' }),
    );
  }
  return parts;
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
  item('bicycle', 'Fahrrad', 'garage', [60, 180, 100], bicycle('#2f6f8f', false), { keywords: ['Rad', 'Bike', 'Fahrräder'] }),
  item('e-bike', 'E-Bike', 'garage', [60, 180, 100], bicycle('#8c3b32', true), { keywords: ['Fahrrad', 'Pedelec', 'Rad', 'Elektrofahrrad'] }),
];
