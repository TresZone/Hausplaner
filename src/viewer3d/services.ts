import { C, beam, box, cyl, disc, lathe, rbox } from '../catalog/parts';
import type { Part } from '../catalog/types';
import { indicator } from './appliances';
import { pipe, sheet } from './profiles';
import type { ModelPart } from './seating';
import { hangingCloth } from './textiles';

/** Building services and laundry in the realistic visit: housings with real joints, controls, pipes and vents (cm). */

const SHELL = '#eceae6';
const PANEL = '#dcd9d3';
const JOINT = '#4b4e52';
const DARK = '#2a2c30';
const LED = '#3fae58';
const COPPER = '#b06a43';
const YELLOW = '#e0b526';

const body = { zone: 'appliance', finish: 'lacquer' } as const;
const fixed = { zone: 'fixed', finish: 'plastic' } as const;
const screen = { zone: 'fixed', finish: 'screen' } as const;
const metal = { zone: 'fixed', finish: 'steel' } as const;
type Look = Partial<Pick<Part, 'zone' | 'finish' | 'opacity' | 'glow' | 'sharp'>>;

/** Turned shape facing the front: `y` is its back, the profile runs from the back (0) to the front (1). */
export const facing = (x: number, y: number, zCenter: number, diameter: number, depth: number, color: string,
  profile: readonly (readonly [number, number])[], look: Look = fixed): Part =>
  lathe(x, y + depth / 2, zCenter - depth / 2, diameter, diameter, depth, color, profile, { pitch: -90, ...look });

/** Flat ring facing the front, from `inner` to `outer` diameter. */
export const hoop = (x: number, y: number, zCenter: number, outer: number, inner: number, depth: number, color: string, look: Look = fixed): Part =>
  facing(x, y, zCenter, outer, depth, color, [[(inner / outer) * 0.5, 0], [0.5, 0], [0.5, 1], [(inner / outer) * 0.5, 1], [(inner / outer) * 0.5, 0]], look);

const KNOB: readonly (readonly [number, number])[] = [[0, 0], [0.5, 0], [0.5, 0.3], [0.44, 0.36], [0.42, 0.92], [0.38, 1], [0, 1]];
const flat = (x: number, y: number, z: number, w: number, h: number, color: string, look: Look = fixed): Part =>
  box(x, y, z, w, 0.16, h, color, { ...look, sharp: true });
const led = (x: number, y: number, z: number, w = 1, h = 1): Part => flat(x, y, z, w, h, LED, { zone: 'fixed', glow: true });

const DIGITS: Record<string, string> = {
  0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcfgd',
};

/** Seven-segment number on a dark panel, centred at x and z; `y` is the front of the panel. */
function readout(x: number, y: number, z: number, h: number, text: string): Part[] {
  const w = h * 0.46, t = h * 0.075, step = h * 0.72;
  return [...text].flatMap((digit, i) => {
    const at = x + (i - (text.length - 1) / 2) * step;
    return [...DIGITS[digit]!].map((segment) => {
      const row = 'agd'.indexOf(segment);
      return row >= 0
        ? flat(at, y, z + h * (0.5 - row / 2) - t / 2, w, t, indicator, screen)
        : flat(at + ('bc'.includes(segment) ? w / 2 : -w / 2), y, z + ('fb'.includes(segment) ? t * 0.7 : -h / 2 + t * 0.7), t, h / 2 - t * 1.4, indicator, screen);
    });
  });
}

/** Dark glass panel with a number and a few rows of text. */
function touchPanel(x: number, y: number, z: number, w: number, h: number, value: string): Part[] {
  return [
    rbox(x, y, z, w, 0.8, h, '#0c1014', 0.35, screen),
    ...readout(x - w * 0.2, y + 0.42, z + h / 2, Math.min(h * 0.42, w * 0.24), value),
    ...[0.62, 0.4, 0.2].map((t, i) => flat(x + w * 0.24, y + 0.44, z + h * t, w * (0.3 - 0.06 * i), 0.22, indicator, screen)),
  ];
}

/** Pipe going up or down, with insulation and a brass nut. */
function connection(x: number, y: number, z: number, h: number, up: boolean, copper: boolean, d = 5): Part[] {
  const foot = up ? z : z + h - 2.4;
  return [
    cyl(x, y, z, d * (copper ? 0.5 : 1), d * (copper ? 0.5 : 1), h, copper ? COPPER : DARK, copper ? { zone: 'trim', finish: 'metal' } : fixed),
    cyl(x, y, foot, d * 1.2, d * 1.2, 2.4, C.brass, { zone: 'trim' }),
  ];
}

function inverter(): Part[] {
  const fins = Array.from({ length: 13 }, (_, i) => box(0, -5.6, 9.2 + i * 4.4, 52, 8.6, 1.3, C.grey, { ...metal, sharp: true }));
  return [
    ...fins,
    box(0, -5.6, 8, 47, 8.2, 58, DARK, { ...fixed, sharp: true }),
    rbox(0, 3.4, 6, 50, 10.2, 62, SHELL, 2.4, body),
    // Lower cover with its joint, warning label, switch and the cable glands
    box(0, 8.45, 20.6, 50.1, 0.3, 0.5, JOINT, { ...fixed, sharp: true }),
    ...touchPanel(0, 8.7, 47, 21, 10.5, '42'),
    led(-14.5, 8.62, 53.4), led(-14.5, 8.62, 50.4),
    flat(-15.5, 8.6, 11, 9, 5.6, YELLOW), flat(-15.5, 8.7, 12.2, 6.6, 0.6, DARK), flat(-15.5, 8.7, 13.9, 6.6, 0.6, DARK),
    facing(15.5, 8.4, 13, 6.6, 1.6, DARK, KNOB), rbox(15.5, 10, 10.5, 1.5, 0.9, 5, '#b8372d', 0.4, fixed),
    ...[-16, -9.5, -3, 3.5, 10, 16.5].flatMap((x) => [
      cyl(x, 2.6, 3.9, 3.7, 3.7, 2.3, C.grey, fixed), cyl(x, 2.6, 0, 1.7, 1.7, 4, DARK, fixed),
    ]),
  ];
}

function battery(): Part[] {
  const parts: Part[] = [
    rbox(0, 0, 2, 58, 22, 5, DARK, 1, fixed),
    ...[-24, 24].map((x) => cyl(x, 6, 0, 4, 4, 2.2, C.grey, metal)),
    box(0, -0.4, 6, 57.6, 22.4, 117, JOINT, { ...fixed, sharp: true }),
  ];
  for (let i = 0; i < 3; i++) {
    const z = 7.2 + i * 32.6;
    parts.push(
      rbox(0, 0, z, 60, 24, 31.8, SHELL, 1.6, body),
      // Shallow grip recesses at both sides
      ...[-1, 1].map((s) => rbox(s * 29.7, 0, z + 21, 0.9, 10, 3.4, JOINT, 0.4, fixed)),
      flat(22, 12.02, z + 2.6, 9, 0.35, C.grey),
    );
  }
  parts.push(
    rbox(0, 0, 105, 60, 24, 20, PANEL, 1.8, body),
    rbox(0, 11.8, 111.5, 40, 0.7, 6.4, '#101418', 0.3, screen),
    ...Array.from({ length: 6 }, (_, i) => led(-13.5 + i * 5.4, 12.2, 114.2, 4.2, 1)),
    flat(-23.6, 12.02, 118.4, 6, 0.8, C.grey),
    ...[-20, -14, -8].map((x) => cyl(x, -8, 124.6, 1.9, 1.9, 0.4, DARK, fixed)),
  );
  return parts;
}

/** Row of circuit breakers on a rail; the switches point up. */
function breakers(x: number, y: number, z: number, w: number, dark = false): Part[] {
  const count = Math.max(3, Math.floor(w / 1.9));
  const step = w / count;
  return [
    box(x, y, z, w, 1.1, 7.6, '#e9e8e4', { ...fixed, sharp: true }),
    ...Array.from({ length: count }, (_, i) => {
      const at = x + (i - (count - 1) / 2) * step;
      return box(at, y + 0.62, z + 2.8, step * 0.62, 0.9, 1.7, i % 5 === 0 && !dark ? '#3b6ea8' : DARK, { ...fixed, sharp: true });
    }),
    ...Array.from({ length: count - 1 }, (_, i) => box(x + (i - (count - 2) / 2) * step, y + 0.52, z, 0.12, 0.16, 7.6, JOINT, { ...fixed, sharp: true })),
  ];
}

const lever = (x: number, y: number, z: number): Part[] => [
  facing(x, y, z, 3.6, 0.9, C.metal, KNOB, { zone: 'trim' }),
  rbox(x, y + 1, z - 4.6, 1.3, 0.8, 6, C.metal, 0.35, { zone: 'trim' }),
];

function meterCabinet(): Part[] {
  const parts: Part[] = [
    rbox(0, -1.2, 0, 80, 19.6, 110, C.white, 0.9, { zone: 'body' }),
    box(0, 8.5, 1.6, 77.6, 0.8, 106.8, JOINT, { ...fixed, sharp: true }),
  ];
  for (const s of [-1, 1]) {
    // Door leaf around an inspection window
    const x = s * 19.55, w = 38.3;
    parts.push(
      rbox(x, 9.4, 2, w, 1.3, 60, C.white, 0.35, { zone: 'body' }),
      rbox(x, 9.4, 90, w, 1.3, 18, C.white, 0.35, { zone: 'body' }),
      ...[-1, 1].map((e) => rbox(x + e * 16.4, 9.4, 61, 5.5, 1.3, 30, C.white, 0.35, { zone: 'body' })),
      box(x, 7.6, 61, 29, 1, 30, '#cfd0cd', { zone: 'appliance', finish: 'paint', sharp: true }),
      box(x, 9.5, 61.6, 27.4, 0.3, 28.8, C.glass, { zone: 'fixed', opacity: 0.3 }),
      ...lever(s * 3.4, 10, 48),
      ...[14, 54, 96].map((z) => cyl(s * 39.2, 9.4, z, 1.5, 1.5, 5, C.metal, metal)),
    );
  }
  for (const x of [-26.5, -13]) parts.push(
    // Two digital meters behind the left window
    rbox(x, 8.5, 65, 11.4, 1.5, 21, '#f3f2ee', 0.5, fixed),
    box(x, 9.32, 77.4, 8.4, 0.2, 4.4, '#98a68f', { ...screen, sharp: true }),
    ...[0, 1, 2, 3, 4].map((i) => flat(x - 2.8 + i * 1.4, 9.44, 78.6, 0.7, 2, DARK)),
    flat(x, 9.3, 70.6, 7.6, 3.4, '#c9cac6'), disc(x + 3.6, 9.3, 68, 1.1, 0.3, '#b8372d', fixed),
  );
  parts.push(...breakers(19.6, 8.5, 77.6, 25), ...breakers(19.6, 8.5, 65, 25));
  parts.push(
    flat(-19.6, 10.12, 97, 6.4, 6.4, YELLOW), flat(-19.6, 10.22, 98.6, 0.9, 3.4, DARK),
    ...Array.from({ length: 7 }, (_, i) => flat(19.6, 10.12, 10 + i * 1.7, 22, 0.55, JOINT)),
    ...Array.from({ length: 7 }, (_, i) => flat(-19.6, 10.12, 10 + i * 1.7, 22, 0.55, JOINT)),
  );
  return parts;
}

function distributionBox(): Part[] {
  return [
    rbox(0, -0.7, 0, 40, 10.6, 50, C.white, 0.9, { zone: 'body' }),
    box(0, 4.3, 1.7, 37.2, 0.7, 46.6, JOINT, { ...fixed, sharp: true }),
    rbox(0, 5.1, 2, 36.6, 0.9, 8, C.white, 0.3, { zone: 'body' }),
    rbox(0, 5.1, 40, 36.6, 0.9, 8, C.white, 0.3, { zone: 'body' }),
    ...[-1, 1].map((s) => rbox(s * 16.6, 5.1, 9.4, 3.4, 0.9, 31.2, C.white, 0.3, { zone: 'body' })),
    box(0, 4.45, 10, 30, 0.6, 30, '#d3d4d1', { zone: 'appliance', finish: 'paint', sharp: true }),
    ...breakers(0, 4.45, 27.5, 27.4), ...breakers(0, 4.45, 14, 27.4, true),
    box(0, 5.58, 10, 29.8, 0.1, 30, C.glass, { zone: 'fixed', opacity: 0.26 }),
    facing(16.6, 5.5, 25, 2.5, 0.5, C.chrome, KNOB, { zone: 'trim' }),
    ...[8, 38].map((z) => cyl(-19, 5.1, z, 1.1, 1.1, 4, C.metal, metal)),
  ];
}

/** Round opening in the front of a housing and the outline of that front, in cm across and up. */
interface Opening { readonly x: number; readonly z: number; readonly r: number }
type Outline = readonly [left: number, right: number, bottom: number, top: number];

/** Distance from the opening to the rounded outline, moved inwards by `inset`, in the direction `a`. */
function toOutline(hole: Opening, [left, right, bottom, top]: Outline, corner: number, inset: number, a: number): number {
  const dx = Math.cos(a), dz = Math.sin(a), r = corner - inset;
  const reach = (d: number, low: number, high: number) => (Math.abs(d) < 1e-9 ? Infinity : ((d > 0 ? high : low) / d));
  const flat = Math.min(reach(dx, left + inset - hole.x, right - inset - hole.x), reach(dz, bottom + inset - hole.z, top - inset - hole.z));
  // Near a corner the ray meets the quarter circle instead of the straight edges
  const cx = (dx > 0 ? right - corner : left + corner) - hole.x, cz = (dz > 0 ? top - corner : bottom + corner) - hole.z;
  if (Math.abs(dx * flat) <= Math.abs(cx) || Math.abs(dz * flat) <= Math.abs(cz)) return flat;
  const along = dx * cx + dz * cz;
  return along + Math.sqrt(Math.max(0, along * along - cx * cx - cz * cz + r * r));
}

/** Sheet metal front from depth `back` to `front` with a real opening, so that the propeller sits inside the housing. */
function frontWithOpening(hole: Opening, outline: Outline, back: number, front: number, fine: boolean) {
  const corner = 1.6, n = fine ? 48 : 28;
  const [left, right, bottom, top] = outline;
  const angles = Array.from({ length: n }, (_, i) => (i / n) * Math.PI * 2);
  for (const x of [left, right]) for (const z of [bottom, top])
    for (const [ox, oz] of [[corner, 0], [corner * 0.3, corner * 0.3], [0, corner]] as const) {
      const a = Math.atan2(z + (z === top ? -oz : oz) - hole.z, x + (x === right ? -ox : ox) - hole.x);
      angles.push(a < 0 ? a + Math.PI * 2 : a);
    }
  angles.sort((a, b) => a - b).push(Math.PI * 2);
  const rows = [[1.3, 0], [0.45, 0.3], [0, 1.2], [0, front - back]] as const;
  return sheet(angles.length - 1, rows.length, (u, v) => {
    const a = angles[Math.round(u * (angles.length - 1))]!, row = Math.round(v * rows.length);
    const [inset, depth] = rows[row - 1] ?? [0, 0];
    const r = row ? toOutline(hole, outline, corner, inset, a) : hole.r;
    return [hole.x + Math.cos(a) * r, front - depth, hole.z + Math.sin(a) * r];
  }, [hole.x, back - 40, hole.z]);
}

/**
 * Propeller blade as one curved surface: narrow at the hub, wide outside, swept like a sickle and twisted, with the
 * leading edge towards the front. `y` is the depth of its middle, `r` the radius of the propeller.
 */
function blade(x: number, y: number, z: number, r: number, turn: number, fine: boolean) {
  return sheet(fine ? 14 : 6, fine ? 14 : 7, (u, v) => {
    const out = 0.17 + 0.8 * v;
    // Rounded tip: the chord gets shorter over the last part of the blade
    const tip = v > 0.7 ? Math.sqrt(1 - ((v - 0.7) / 0.3) ** 2 * 0.85) : 1;
    const chord = (1.02 - 0.16 * v) * tip, across = u - 0.5;
    const a = turn - 0.62 * v ** 1.5 + across * chord;
    const depth = y + across * (4.4 - 1.4 * v) + 0.8 * (1 - (2 * across) ** 2);
    return [x + Math.cos(a) * out * r, depth, z + Math.sin(a) * out * r];
  }, [x, y - 100, z]);
}

/** Fan in the opening of a housing: dark duct from depth `back` to `front`, propeller and wire guard. */
function fan(hole: Opening, back: number, front: number, fine: boolean): ModelPart[] {
  const { x, z, r } = hole, d = r * 2;
  const rings = fine ? 9 : 5, blades = 5, spokes = 4;
  // Wires with three edges: the back of the guard is never seen
  const wire = (diameter: number) => {
    const inner = 0.5 - 0.7 / diameter;
    return facing(x, front + 0.35, z, diameter, 0.5, DARK, [[0.5, 0], [(0.5 + inner) / 2, 1], [inner, 0]]);
  };
  return [
    disc(x, back + 0.15, z, d + 1, 0.3, '#101214', fixed),
    // Inlet ring: covers the edge of the opening and lines it down to the back
    facing(x, back, z, d + 3, front - back + 0.9, DARK, [[0.5, 0.86], [0.5, 0.95], [0.493, 1], [0.474, 1], [0.462, 0.94], [0.458, 0.84], [0.458, 0]]),
    ...Array.from({ length: blades }, (_, i): ModelPart => ({
      ...box(x, back + 3, z - r, d, 4, d, '#767c84', fixed), mesh: () => blade(x, back + 2.9, z, r * 0.92, (i / blades) * Math.PI * 2, fine),
    })),
    facing(x, back, z, d * 0.2, 5, '#5d636a', [[0.5, 0], [0.5, 0.8], [0.44, 0.94], [0.3, 1], [0, 1]]),
    ...Array.from({ length: rings }, (_, i) => wire(d * (0.2 + (0.72 * i) / (rings - 1)))),
    ...Array.from({ length: spokes }, (_, i): ModelPart => {
      const a = (i / spokes) * Math.PI + 0.39, dx = Math.cos(a) * r * 0.96, dz = Math.sin(a) * r * 0.96;
      return { ...box(x, front + 0.4, z, d, 0.5, 0.8, DARK, fixed), mesh: () => pipe([[x - dx, front + 0.4, z - dz], [x, front + 0.4, z], [x + dx, front + 0.4, z + dz]], 0.32, false) };
    }),
    facing(x, front + 0.3, z, d * 0.17, 1, DARK, [[0.5, 0], [0.48, 0.6], [0.36, 1], [0, 1]]),
  ];
}

function heatPump(fine: boolean): ModelPart[] {
  const shell = { zone: 'trim', finish: 'lacquer' } as const;
  // The fan sits in a recess between the closed housing and its front
  const front = 20.4, recess = 13.6;
  const hole: Opening = { x: -16, z: 49.5, r: 34 };
  return [
    ...[-42, 42].flatMap((x) => [rbox(x, 0, 0, 9, 45, 5, DARK, 1, fixed), box(x, 0, 5, 5, 41, 3.2, C.grey, { ...metal, sharp: true })]),
    rbox(0, (recess - 20.3) / 2, 8, 108, recess + 20.3, 83.6, '#d9d9d6', 1.6, shell),
    { ...box(0, 17, 8, 108, front - recess, 83.6, '#d9d9d6', shell), mesh: () => frontWithOpening(hole, [-54, 54, 8, 91.6], recess - 1.6, front, fine) },
    // Overhanging lid with a shadow joint below it
    box(0, 0, 91.4, 106, 39, 1, JOINT, { ...fixed, sharp: true }),
    rbox(0, 0, 92, 110, 43, 3, '#d9d9d6', 1, shell),
    ...fan(hole, recess, front, fine),
    // Joint to the service side, its cover, name plate and valves
    box(29, front - 0.05, 8.6, 0.5, 0.4, 82, JOINT, { ...fixed, sharp: true }),
    rbox(42, front + 0.1, 44, 19, 0.9, 38, '#cfcfcb', 0.35, shell),
    ...Array.from({ length: 6 }, (_, i) => box(42, front + 0.2, 14 + i * 3.6, 19, 0.7, 1.5, JOINT, { ...fixed, sharp: true })),
    flat(42, front + 0.62, 74, 10, 2, C.metal, metal),
    ...Array.from({ length: fine ? 14 : 8 }, (_, i) => box(54.1, -3, 18 + i * (fine ? 4.8 : 8.4), 0.6, 26, 1.7, JOINT, { ...fixed, sharp: true })),
    ...[20, 30].map((z) => cyl(47, -21, z, 2.4, 2.4, 6, C.brass, { zone: 'fixed', pitch: 90 })),
  ];
}

/** Front of an indoor unit: side joints, a dark control strip and the feet. */
function indoorTower(): Part[] {
  return [
    ...[-24, 24].flatMap((x) => [-26, 28].map((y) => cyl(x, y, 0, 4.5, 4.5, 3, DARK, fixed))),
    box(0, -0.4, 2, 56, 64, 5, DARK, { ...fixed, sharp: true }),
    rbox(0, -1.2, 6, 60, 65.6, 182, PANEL, 1.4, body),
    // Two front panels with rounded edges and a gap between them
    rbox(0, 31.8, 7, 59.4, 4.2, 116, SHELL, 1.6, body),
    rbox(0, 31.8, 124.2, 59.4, 4.2, 63.4, SHELL, 1.6, body),
    ...touchPanel(0, 33.8, 152, 30, 17, '35'),
    led(0, 34.02, 147, 7, 0.6),
    flat(0, 34, 114, 12, 1.4, C.grey, metal),
    ...[-18, -6, 6, 18].flatMap((x, i) => connection(x, -22, 187.5, 12.5, true, i > 1, 5.5)),
  ];
}

function indoorWall(): Part[] {
  return [
    rbox(0, -2.4, 8, 45, 30, 72, PANEL, 1.4, body),
    rbox(0, 14.4, 8.8, 44.4, 5, 70.6, SHELL, 2, body),
    box(0, 12, 8.2, 44.6, 0.6, 71.4, JOINT, { ...fixed, sharp: true }),
    ...touchPanel(0, 16.7, 50, 22, 13, '35'),
    led(0, 17, 45.6, 5, 0.6),
    flat(0, 16.96, 16, 10, 1.2, C.grey, metal),
    ...[-15, -5, 5, 15].flatMap((x, i) => [
      ...connection(x, -4, 0, 8.4, false, i % 2 === 1, 4),
      // Shut-off valves with coloured levers
      rbox(x, -0.6, 3.4, 1.4, 5, 0.8, i < 2 ? '#b8372d' : '#3b6ea8', 0.3, fixed),
    ]),
  ];
}

function waterTank(): Part[] {
  const bolt = (i: number, r: number, z: number, y: number) => {
    const a = (i / 8) * Math.PI * 2;
    return disc(Math.cos(a) * r, y, z + Math.sin(a) * r, 1.6, 1, C.metal, metal);
  };
  return [
    ...[0, 1, 2].map((i) => cyl(Math.sin(i * 2.094) * 24, Math.cos(i * 2.094) * 24, 0, 5, 5, 4, DARK, fixed)),
    lathe(0, 0, 3, 63, 63, 164, SHELL, [[0, 0], [0.47, 0], [0.5, 0.012], [0.5, 0.988], [0.47, 1], [0, 1]], body),
    // Lid and foot ring in a darker tone, joined by dark gaps
    lathe(0, 0, 165.8, 65, 65, 9, JOINT, [[0, 0], [0.5, 0], [0.5, 0.45], [0.47, 0.78], [0.36, 0.96], [0, 1]], fixed),
    lathe(0, 0, 2.6, 65, 65, 7, JOINT, [[0, 0], [0.5, 0], [0.5, 0.9], [0.485, 1], [0, 1]], fixed),
    // Inspection flange with bolts, thermometer and controller
    facing(0, 29.6, 40, 25, 3.6, PANEL, [[0, 0], [0.5, 0], [0.5, 0.8], [0.47, 1], [0, 1]], body),
    ...Array.from({ length: 8 }, (_, i) => bolt(i, 10.4, 40, 33.4)),
    facing(0, 30.4, 126, 11, 2.6, C.metal, [[0, 0], [0.5, 0], [0.5, 0.8], [0.47, 1], [0.42, 1], [0.42, 0.7], [0, 0.7]], metal),
    disc(0, 32.4, 126, 9.2, 0.2, '#f6f5f1', fixed),
    ...Array.from({ length: 9 }, (_, i) => {
      const a = ((i - 4) / 4) * 2.2;
      return box(Math.sin(a) * 3.6, 32.55, 126 + Math.cos(a) * 3.6 - 0.25, 0.4, 0.1, 0.5, DARK, { ...fixed, sharp: true });
    }),
    box(0.7, 32.6, 125.6, 0.4, 0.1, 3.4, '#b8372d', { ...fixed, sharp: true }),
    rbox(0, 31.6, 138, 17, 3, 11, PANEL, 1, body),
    ...touchPanel(0, 33.2, 139.6, 14, 7.8, '52'),
    flat(0, 31.75, 88, 11, 7, C.metal, metal),
    ...[-14, 0, 14].flatMap((x, i) => connection(x, -4, 173.6, 11.4, true, i === 1, 4.8)),
  ];
}

const SHEET = '#b4b8bb';
const STREAMS = ['#4b8bd4', '#e2b33c', '#d65a4a', '#5aa35e'];

/** Straight sheet metal duct with narrow beads at even distances, a sleeve at the unit and a ring in the color of its air stream. */
function duct(x: number, y: number, z: number, h: number, d: number, color: string, fine: boolean): Part[] {
  const beads = fine ? 11 : 7, step = h / (beads + 0.5), wall = 0.5 - 0.35 / d, low = wall - 0.06 / d;
  const bead = (at: number): Part => lathe(x, y, at - 0.7, d, d, 1.4, SHEET, [[low, 0], [0.5, 0.5], [low, 1]], metal);
  return [
    // Beads of their own keep the wall between them straight in the light; turned like the wall, so their corners meet
    lathe(x, y, z, d, d, h, SHEET, [[wall, 0], [wall, 1]], metal),
    cyl(x, y, z + h - 0.3, d * low * 2, d * low * 2, 0.3, SHEET, metal),
    ...Array.from({ length: beads }, (_, i) => bead(z + (i + 1) * step)),
    cyl(x, y, z - 3.6, d * 1.15, d * 1.15, 4, C.white, { zone: 'body' }),
    // Rubber sleeve with a rounded upper edge
    lathe(x, y, z + 0.4, d * 1.07, d * 1.07, 4, DARK, [[0.5, 0], [0.5, 0.82], [0.485, 1], [0.46, 1]], fixed),
    lathe(x, y, z + step * 2.5 - 1.9, d * 1.03, d * 1.03, 3.8, color, [[0.47, 0], [0.5, 0], [0.5, 1], [0.47, 1]], fixed),
  ];
}

function ventilationUnit(fine: boolean): Part[] {
  return [
    rbox(0, -2.6, 0, 60, 49.8, 75, PANEL, 1.4, body),
    box(0, 22.4, 1, 58.6, 0.8, 73, JOINT, { ...fixed, sharp: true }),
    rbox(0, 24, 1.4, 58.8, 3, 51.4, SHELL, 1.2, body),
    rbox(0, 24, 53.6, 58.8, 3, 20, SHELL, 1.2, body),
    // Filter covers with grips, display, quick latches at the sides
    ...[-18, 18].flatMap((x) => [
      rbox(x, 25.4, 57.6, 15, 0.9, 12, PANEL, 0.35, body), rbox(x, 26.1, 62.6, 6, 0.8, 1.4, DARK, 0.3, fixed),
    ]),
    ...touchPanel(0, 25.5, 58.4, 13, 8.4, '21'),
    ...[-1, 1].flatMap((s) => [16, 42].map((z) => rbox(s * 29.6, 20.6, z, 1, 3, 7, C.metal, 0.4, metal))),
    flat(0, 25.6, 10, 9, 1.1, C.grey, metal),
    ...([[-11.5, -14], [11.5, -14], [-11.5, 9.5], [11.5, 9.5]] as const).flatMap(([x, y], i) => duct(x, y, 78.6, 81.4, 16.8, STREAMS[i]!, fine)),
  ];
}

const valve = (): Part[] => [
  // Seen from below: a curved plate with a dark air gap inside a flat ring at the ceiling
  lathe(0, 0, 0, 13.4, 13.4, 1.7, C.white, [[0, 0.06], [0.3, 0], [0.45, 0.12], [0.5, 0.42], [0.47, 0.85], [0.38, 1], [0, 1]]),
  cyl(0, 0, 0.02, 1.5, 1.5, 0.3, C.metal, metal),
  cyl(0, 0, 1.6, 4, 4, 3, C.metal, metal),
  cyl(0, 0, 4.2, 15, 15, 0.7, '#17191b', fixed),
  lathe(0, 0, 2.6, 20, 20, 2.4, C.white, [[0.385, 0.95], [0.36, 0.3], [0.38, 0.05], [0.41, 0], [0.46, 0.35], [0.495, 0.72], [0.5, 1], [0.385, 1]]),
];

const wallFan = (): Part[] => [
  rbox(0, -2.6, 1.6, 26.8, 2.8, 26.8, JOINT, 1, fixed),
  rbox(0, -0.4, 0.6, 28.8, 1.6, 28.8, C.offWhite, 0.7),
  // Curved cover floating in front of the frame: the air passes behind its edge
  rbox(0, 2.3, 0, 30, 3.2, 30, C.white, 1.5),
  rbox(0, 3.75, 3.4, 23, 0.4, 23, C.offWhite, 0.18),
  led(11.6, 4.02, 1.6, 1.6, 0.5),
  flat(-10, 4.02, 1.6, 4, 0.5, C.grey),
];

function robotVacuum(): Part[] {
  const y = 8;
  const disk: [number, number][] = [[0, 0], [0.46, 0], [0.49, 0.08], [0.5, 0.2], [0.5, 0.72], [0.485, 0.9], [0.46, 1], [0, 1]];
  return [
    // Station: tower with two tanks, a dark niche for the robot and a ramp
    rbox(0, -18, 0, 34, 14, 40, '#33363b', 2.6, { zone: 'appliance', finish: 'plastic' }),
    rbox(0, -10.9, 1.4, 27, 0.5, 12, '#0e0f11', 0.2, fixed),
    ...[-8.2, 8.2].flatMap((x) => [rbox(x, -10.9, 17, 14.6, 1.2, 21, '#16191d', 0.5, screen), rbox(x, -10.3, 35.6, 7, 0.8, 1, C.metal, 0.35, metal)]),
    box(0, -10.9, 15.4, 28.6, 0.3, 0.4, JOINT, { ...fixed, sharp: true }),
    led(0, -10.86, 14, 3, 0.35),
    beam(0, 12, 0.25, -12, 1.4, 31, 0.7, '#26282b', fixed),
    // Robot: bumper, glossy lid, laser tower, brush and wheels
    lathe(0, y, 1.1, 34, 34, 7.6, '#33363b', disk, { zone: 'appliance', finish: 'plastic' }),
    lathe(0, y, 3, 34.3, 34.3, 0.35, '#0e0f11', [[0.47, 0], [0.5, 0], [0.5, 1], [0.47, 1]], fixed),
    cyl(0, y, 8.6, 30, 30, 0.35, '#1b1d20', screen),
    lathe(0, y - 4, 8.8, 9.6, 9.6, 2.6, '#33363b', [[0, 0], [0.46, 0], [0.46, 0.25], [0.44, 0.28], [0.44, 0.62], [0.5, 0.66], [0.49, 0.94], [0.44, 1], [0, 1]], { zone: 'appliance', finish: 'plastic' }),
    ...[-2.2, 2.2].map((x) => cyl(x, y + 9.5, 8.9, 2.2, 2.2, 0.2, C.metal, metal)),
    led(0, y + 17.1, 5, 2.4, 0.4),
    ...[-1, 1].map((s) => disc(s * 12, y, 3, 6, 2.6, '#17181a', { rotation: 90, ...fixed })),
  ];
}

function rack(parts: readonly Part[], fine: boolean): ModelPart[] {
  const cloth = (p: Part, towel: boolean): ModelPart => ({ ...p, zone: 'textile', mesh: () => hangingCloth(p, fine, towel) });
  const hang = (x: number, y: number, w: number, h: number, color: string): ModelPart[] => {
    const top = rbox(x, y, 91.2, w * 0.97, 3, 2.4, color, 1, { finish: 'fabric', zone: 'textile' });
    return [top, cloth(box(x, y + 1.3, 92.6 - h, w, 1.6, h, color, { finish: 'fabric' }), true), cloth(box(x, y - 1.3, 92.6 - h * 0.8, w, 1.6, h * 0.8, color, { finish: 'fabric' }), true)];
  };
  return [
    ...parts.filter((p) => p.finish !== 'fabric').map((p): Part => p.color === C.chrome && p.pitch
      ? cyl(p.x, p.y, p.z, 2, 2, p.h, p.color, { pitch: p.pitch }) : p.color === C.white ? { ...p, sharp: true } : p),
    // Hinge between the crossed legs and rubber feet
    ...[-82, 82].flatMap((x) => [disc(x, 0, 46.4, 4, 4.6, DARK, { rotation: 90, ...fixed }), ...[-27, 27].map((y) => rbox(x, y, 0, 3.4, 4, 2.6, DARK, 0.9, fixed))]),
    ...hang(-48, -8, 44, 46, C.towelBlue),
    ...hang(8, 8, 52, 58, C.towel),
    ...hang(57, -16, 24, 30, C.towel),
    ...hang(55, 16, 34, 34, C.towelBlue),
  ];
}

/** Washing machine and dryer share the housing; the dryer has a filter flap and no detergent drawer. */
function laundry(dryer: boolean, front: number): Part[] {
  const white = { zone: 'appliance', finish: 'lacquer' } as const;
  const face = front - 0.6;
  const parts: Part[] = [
    ...[-24, 24].flatMap((x) => [-22, 22].map((y) => cyl(x, y, 0, 4.4, 4.4, 1.8, DARK, fixed))),
    rbox(0, (face - 30) / 2, 1.4, 60, face + 30, 80.2, C.white, 1.1, white),
    box(0, (face - 30) / 2, 81.4, 58.6, face + 28.4, 0.8, JOINT, { ...fixed, sharp: true }),
    rbox(0, (face - 30) / 2, 82, 60, face + 30, 3, C.white, 0.9, white),
    // Joints: plinth and control panel
    box(0, face + 0.02, 11, 59, 0.12, 0.4, JOINT, { ...fixed, sharp: true }),
    box(0, face + 0.02, 69.4, 59, 0.12, 0.4, JOINT, { ...fixed, sharp: true }),
    ...readout(13.5, face + 0.46, 75.7, 3, dryer ? '95' : '40'),
    rbox(13.5, face + 0.2, 72.8, 15, 0.5, 5.8, '#0c1014', 0.2, screen),
    ...[0, 1, 2, 3].map((i) => disc(8.6 + i * 3.3, face + 0.2, 71.2, 1.1, 0.3, C.grey, fixed)),
    // Programme dial with its marks
    facing(-1.5, face, 75.6, 7, 2.6, C.metal, KNOB, metal),
    box(-1.5, face + 2.62, 76.6, 0.35, 0.1, 1.9, DARK, { ...fixed, sharp: true }),
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return disc(-1.5 + Math.sin(a) * 4.5, face + 0.05, 75.6 + Math.cos(a) * 4.5, 0.5, 0.12, C.grey, fixed);
    }),
    disc(25.4, face + 0.2, 75.6, 2.6, 0.5, C.metal, metal),
    // Door: white ring, chrome bezel, dark curved glass with the steel drum behind it
    facing(0, face, 40, 47, 2.6, C.white, [[0.36, 0], [0.5, 0], [0.5, 0.35], [0.485, 0.8], [0.45, 1], [0.41, 1], [0.36, 0.5], [0.36, 0]], white),
    facing(0, face + 1, 40, 38.6, 1.7, C.chrome, [[0.44, 0], [0.5, 0], [0.5, 0.7], [0.475, 1], [0.44, 0.75], [0.44, 0]], { zone: 'trim' }),
    disc(0, face + 0.2, 40, 34, 0.5, '#15181b', screen),
    hoop(0, face + 0.45, 40, 31, 27, 0.3, C.grey, metal),
    ...Array.from({ length: 3 }, (_, i) => {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      return disc(Math.cos(a) * 7.4, face + 0.5, 40 + Math.sin(a) * 7.4, 3, 0.2, C.grey, metal);
    }),
    facing(0, face + 0.4, 40, 34.4, 3.4, C.darkGlass, [[0.5, 0], [0.47, 0.35], [0.38, 0.72], [0.22, 0.94], [0, 1]], { zone: 'fixed', opacity: 0.42 }),
    rbox(21.4, face + 2.3, 36, 2, 1.2, 8, C.metal, 0.5, metal),
    ...[34, 43].map((z) => rbox(-23.6, face + 0.8, z, 1.6, 1.8, 4, C.metal, 0.5, metal)),
  ];
  if (dryer) parts.push(
    ...Array.from({ length: 9 }, (_, i) => box(17, face + 0.05, 3 + i * 0.86, 18, 0.14, 0.36, JOINT, { ...fixed, sharp: true })),
    rbox(-19, face + 0.2, 73, 16, 0.6, 5.6, C.offWhite, 0.25, { zone: 'fixed' }),
  );
  else parts.push(
    rbox(-19.2, face + 0.3, 70.8, 18.4, 0.8, 9.4, C.white, 0.35, white),
    rbox(-19.2, face + 0.75, 71.6, 9, 0.3, 1.7, JOINT, 0.14, fixed),
    rbox(20, face + 0.15, 3, 11, 0.4, 6.6, C.white, 0.18, white),
    box(20, face + 0.36, 8.2, 3, 0.1, 0.6, JOINT, { ...fixed, sharp: true }),
  );
  return parts;
}

function wallbox(fine: boolean): ModelPart[] {
  const loops = fine ? 40 : 26, turns = 3;
  // The charging cable hangs in loops around the box
  const coil = Array.from({ length: loops * turns + 1 }, (_, i): [number, number, number] => {
    const a = (i / loops) * Math.PI * 2 + Math.PI, turn = i / loops;
    return [Math.sin(a) * (11 + 0.5 * Math.sin(turn * 5)), -4.2 + turn * 2.4, 19.8 + Math.cos(a) * (17.4 + 0.7 * Math.sin(turn * 3))];
  });
  const end = coil[coil.length - 1]!;
  const path: [number, number, number][] = [...coil, [end[0] + 2, end[1] + 2.4, 3.4], [3.4, 4.2, 6.4], [3.6, 5, 10]];
  return [
    rbox(0, -1.6, 7.6, 17, 10.6, 28, C.offWhite, 2.6, { zone: 'body', finish: 'lacquer' }),
    rbox(0, 3.6, 9, 15.4, 1.4, 25.4, '#14171b', 0.65, screen),
    // Status ring, readout and card reader
    hoop(0, 4.2, 26, 7.6, 6.7, 0.3, '#4a9a5c', { zone: 'fixed', glow: true }),
    disc(0, 4.35, 26, 2.4, 0.2, indicator, screen),
    ...[0, 1, 2].map((i) => flat(0, 4.36, 17.4 + i * 1.2, 5 - i, 0.2, indicator, screen)),
    { ...cyl(0, 0, 0, 2, 2, 1, '#1d1e20', fixed), mesh: () => pipe(path, 0.72, false) },
    // Plug in its holster
    cyl(3.6, 4.6, 9.6, 5.2, 5.2, 4, '#1d1e20', fixed),
    rbox(3.6, 5.4, 5, 3.4, 3, 6.4, '#2d3035', 0.9, fixed),
  ];
}

export function service(id: string, parts: readonly Part[], fine: boolean): ModelPart[] | undefined {
  switch (id) {
    case 'inverter': return inverter();
    case 'home-battery': return battery();
    case 'meter-cabinet': return meterCabinet();
    case 'distribution-box': return distributionBox();
    case 'heat-pump': return heatPump(fine);
    case 'heat-pump-indoor': return indoorTower();
    case 'heat-pump-indoor-wall': return indoorWall();
    case 'hot-water-tank': return waterTank();
    case 'ventilation-unit': return ventilationUnit(fine);
    case 'ventilation-valve': return valve();
    case 'ventilation-wall': return wallFan();
    case 'robot-vacuum': return robotVacuum();
    case 'drying-rack': return rack(parts, fine);
    case 'washing-machine': return laundry(false, 28);
    case 'dryer': return laundry(true, 29);
    case 'wallbox': return wallbox(fine);
  }
  return;
}
