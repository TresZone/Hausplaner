import * as THREE from 'three';
import { C, beam, box, disc, lathe, rbox } from '../catalog/parts';
import type { Part } from '../catalog/types';
import { sheet } from './profiles';
import type { ModelPart } from './seating';

/**
 * Cars of the realistic visit. The body is one curved shell with open wheel arches, the glasshouse a second one
 * on top; lamps, door joints, sills and pillars follow the same formulas a few millimetres further out, so
 * everything fits together at every quality level. All sizes in cm, the car faces +y.
 */
type Point = readonly [number, number, number];

interface CarModel {
  /** Half width of the body without mirrors, half length, height of the roof. */
  readonly half: number;
  readonly length: number;
  readonly height: number;
  /** Lower edge of the body, bonnet height at the nose, lower window edge at the front and the back. */
  readonly sill: number;
  readonly nose: number;
  readonly belt: number;
  readonly beltRear: number;
  readonly wheel: number;
  readonly frontAxle: number;
  readonly rearAxle: number;
  /** Windshield: lower and upper end. Rear window: upper and lower end (y). */
  readonly cowl: number;
  readonly roofFront: number;
  readonly roofRear: number;
  readonly tail: number;
  /** Middle and rear pillar on the beltline (y). */
  readonly pillar: number;
  readonly rearPillar: number;
  readonly paint: string;
  /** Unpainted sills and arches (SUV), rails on the roof. */
  readonly cladding: boolean;
  readonly rails: boolean;
}

const CARS: Readonly<Record<string, CarModel>> = {
  'car-small': {
    half: 79, length: 191, height: 149, sill: 20, nose: 72, belt: 94, beltRear: 100, wheel: 62, frontAxle: 119, rearAxle: -127,
    cowl: 92, roofFront: 22, roofRear: -132, tail: -166, pillar: -22, rearPillar: -106, paint: '#b33a2f', cladding: false, rails: false,
  },
  'car-estate': {
    half: 86, length: 239, height: 146, sill: 18, nose: 71, belt: 93, beltRear: 98, wheel: 66, frontAxle: 143, rearAxle: -140,
    cowl: 104, roofFront: 30, roofRear: -178, tail: -212, pillar: -20, rearPillar: -106, paint: '#3d5872', cladding: false, rails: true,
  },
  'car-suv': {
    half: 90, length: 234, height: 164, sill: 27, nose: 86, belt: 107, beltRear: 112, wheel: 76, frontAxle: 140, rearAxle: -142,
    cowl: 102, roofFront: 34, roofRear: -172, tail: -208, pillar: -18, rearPillar: -104, paint: '#d8d9d6', cladding: true, rails: true,
  },
};

const GLASS = '#1a2026';
const TRIM = '#24262a';
const TYRE = '#1d1e20';
const RIM = '#b4b9be';
const LAMP = '#eef1f4';
const TAIL = '#a11d18';

const paint = { zone: 'body', finish: 'lacquer' } as const;
const glass = { zone: 'fixed', finish: 'screen' } as const;
const trim = { zone: 'fixed', finish: 'plastic' } as const;
const shine = { zone: 'fixed', finish: 'ceramic' } as const;
const alloy = { zone: 'trim', finish: 'steel' } as const;

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const power = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
/** Straight lines through [position, value] pairs in rising order. */
function curve(points: readonly (readonly [number, number])[], v: number): number {
  let i = 1;
  while (i < points.length - 1 && v > points[i]![0]) i++;
  const [a, x] = points[i - 1]!, [b, y] = points[i]!;
  return mix(x, y, smooth(a, b, v));
}

/** Length of the rounded corners of the body seen from above, at the nose and at the tail. */
const CORNER = 62;
const TAIL_CORNER = 42;
const ARCH_GAP = 5;

class Shape {
  constructor(readonly car: CarModel, readonly fine: boolean) {}

  /** Upper edge of the body: bonnet up to the windshield, then the window line. */
  edge(y: number): number {
    const { nose, belt, beltRear, length, cowl, tail } = this.car;
    if (y > cowl) return mix(belt, nose, ((y - cowl) / (length - cowl)) ** 1.7);
    return mix(beltRear, belt, smooth(tail, cowl, y));
  }

  /** Point on the painted side: `s` runs around the car from the middle of the nose (0) over the corner (1) and the side to the rear corner (2) and the middle of the back (3). */
  body(s: number, z: number, out = 0): Point {
    const { half, length, sill, nose, belt } = this.car;
    const t = clamp((z - sill) / (belt - sill));
    // Tucked in at the sills, widest at the wheels, a crease below the windows
    const w = half * curve([[0, 0.945], [0.32, 0.995], [0.6, 1], [0.74, 0.985], [0.8, 0.988], [1, 0.925]], t) + out;
    const front = length - curve([[0, 11], [0.2, 1.5], [0.42, 0], [0.62, 3], [1, 26]], clamp((z - sill) / (nose - sill + 6))) + out;
    const rear = length - curve([[0, 12], [0.22, 1], [0.4, 0], [0.6, 3.5], [0.86, 6], [1, 13]], t) + out;
    if (s <= 1) {
      const a = (1 - s) * Math.PI * 0.5;
      return [w * power(Math.cos(a), 0.62), front - CORNER + CORNER * power(Math.sin(a), 0.62), z];
    }
    if (s >= 2) {
      const a = (s - 2) * Math.PI * 0.5;
      return [w * power(Math.cos(a), 0.5), -(rear - TAIL_CORNER + TAIL_CORNER * power(Math.sin(a), 0.5)), z];
    }
    return [w, mix(front - CORNER, -(rear - TAIL_CORNER), s - 1), z];
  }

  /** Position `s` for a place along the car. */
  at(y: number, z = 60): number {
    let low = 0, high = 3;
    for (let i = 0; i < 22; i++) {
      const s = (low + high) / 2;
      if (this.body(s, z)[1] > y) low = s;
      else high = s;
    }
    return (low + high) / 2;
  }

  /** Lower edge of the body at y: the sill, or the arch over a wheel. */
  arch(y: number, extra = 0): number {
    const { sill, wheel, frontAxle, rearAxle } = this.car;
    let low = sill;
    for (const axle of [frontAxle, rearAxle]) {
      const r = wheel / 2 + ARCH_GAP + extra, d = Math.abs(y - axle);
      if (d < r) low = Math.max(low, wheel / 2 + Math.sqrt(r * r - d * d));
    }
    return low;
  }

  /** Point on the glasshouse; `s` as on the body, `v` from the beltline (0) to the roof (1). */
  cabin(s: number, v: number, out = 0): Point {
    const { half, height, cowl, roofFront, roofRear, tail } = this.car;
    const bulge = Math.sin(v * Math.PI) * 1.6;
    const w = mix(half * 0.915, half * 0.7, v ** 1.15) + bulge + out;
    const front = mix(cowl, roofFront, v ** 0.94) + out, rear = mix(tail, roofRear, v ** 0.8) - out;
    const round = 20, back = 36;
    let x: number, y: number;
    if (s <= 1) {
      const a = (1 - s) * Math.PI * 0.5;
      x = w * power(Math.cos(a), 0.6);
      y = front - round + round * power(Math.sin(a), 0.6);
    } else if (s >= 2) {
      const a = (s - 2) * Math.PI * 0.5;
      x = w * power(Math.cos(a), 0.5);
      y = rear + back - back * power(Math.sin(a), 0.5);
    } else {
      x = w;
      y = mix(front - round, rear + back, s - 1);
    }
    const low = this.edge(y) - 3;
    return [x, y, mix(low, height - 5, v) + out * v];
  }

  /** Position on the side of the glasshouse for a place along the car at height v. */
  cabinAt(y: number, v: number): number {
    const a = this.cabin(1, v)[1], b = this.cabin(2, v)[1];
    return 1 + clamp((a - y) / (a - b));
  }

  /** Both sides of the car from one formula. */
  pair(color: string, extra: object, nu: number, nv: number, f: (u: number, v: number) => Point): ModelPart[] {
    const { half, length, height } = this.car;
    return [1, -1].map((side) => ({
      ...box(side * half * 0.5, 0, 20, half, length * 2, height - 20, color, extra),
      mesh: () => joinHalves(sheet(nu, nv, (u, v) => {
        const [x, y, z] = f(u, v);
        return [x * side, y, z];
      }, [0, 0, 60])),
    }));
  }
}

/** The two halves meet in the middle of the car without a visible crease. */
function joinHalves(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = g.getAttribute('position'), normal = g.getAttribute('normal');
  for (let i = 0; i < position.count; i++) {
    if (Math.abs(position.getX(i)) > 1e-5) continue;
    const y = normal.getY(i), z = normal.getZ(i), length = Math.hypot(y, z) || 1;
    normal.setXYZ(i, 0, y / length, z / length);
  }
  return g;
}

/** Shades the sides of the shell (`rows` rows from the bottom) as if they were one undisturbed curved surface. */
function smoothSides(g: THREE.BufferGeometry, shape: Shape, around: readonly number[], rows: number): THREE.BufferGeometry {
  const position = g.getAttribute('position'), normal = g.getAttribute('normal');
  const n = around.length;
  for (let row = 0; row < rows; row++)
    for (let i = 1; i < n - 1; i++) {
      const index = row * n + i, s = around[i]!, z = position.getY(index) * 100;
      const side = Math.sign(position.getX(index)) || 1;
      const a = shape.body(s - 0.004, z), b = shape.body(s + 0.004, z), c = shape.body(s, z - 1), d = shape.body(s, z + 1);
      const along = [b[0] - a[0], b[1] - a[1]] as const, up = [d[0] - c[0], d[1] - c[1]] as const;
      // Cross product of both directions in plan coordinates (x, depth, height)
      const nx = along[1] * 2, ny = -along[0] * 2, nz = along[0] * up[1] - along[1] * up[0];
      const flip = nx * position.getX(index) * side + ny * position.getZ(index) < 0 ? -1 : 1;
      const length = flip * (Math.hypot(nx, ny, nz) || 1);
      normal.setXYZ(index, (side * nx) / length, nz / length, ny / length);
    }
  return g;
}

/** Places around the car where the shell needs vertices: dense at the corners and along the wheel arches. */
function stations(shape: Shape): number[] {
  const { car, fine } = shape;
  const list: number[] = [];
  const corner = fine ? 11 : 5;
  for (let i = 0; i <= corner; i++) list.push(i / corner, 2 + i / corner);
  const r = car.wheel / 2 + ARCH_GAP;
  const steps = fine ? 14 : 7;
  for (const axle of [car.frontAxle, car.rearAxle])
    // The outermost places lie just beside the arch: there the edge drops straight down to the sill
    for (let i = -1; i <= steps + 1; i++) {
      const a = (clamp(i / steps)) * Math.PI;
      list.push(shape.at(axle + Math.cos(a) * (r - 0.05 + (i < 0 || i > steps ? 0.4 : 0))));
    }
  const along = fine ? 8 : 4;
  for (let i = 1; i < along; i++) list.push(1 + i / along);
  return [...new Set(list.map((s) => Math.round(s * 1e4) / 1e4))].sort((a, b) => a - b);
}

function wheelParts(car: CarModel, x: number, y: number): ModelPart[] {
  const side = Math.sign(x), d = car.wheel, z = d / 2;
  const turn = { rotation: 90 } as const;
  const width = d * 0.33;
  const face = x + side * (width / 2 - 2.2);
  const parts: ModelPart[] = [
    // Tyre with rounded shoulders; hollow towards the rim
    lathe(x, y, z - width / 2, d, d, width, TYRE,
      [[0.3, 0], [0.45, 0], [0.485, 0.06], [0.5, 0.2], [0.5, 0.8], [0.485, 0.94], [0.45, 1], [0.35, 1], [0.35, 0.8]], { pitch: 90, ...turn, ...trim }),
    lathe(x, y, z - width / 2, d * 0.71, d * 0.71, width - 0.8, RIM,
      [[0.47, 0], [0.5, 0], [0.5, 1], [0.462, 1], [0.44, 0.7], [0.44, 0.3], [0.47, 0]], { pitch: 90, ...turn, ...alloy }),
    disc(x + side * (width / 2 - 8), y, z, d * 0.68, 1, TRIM, { ...turn, ...trim }),
    disc(face - side * 0.6, y, z, d * 0.17, 3, RIM, { ...turn, ...alloy }),
    disc(face + side * 0.6, y, z, d * 0.09, 1.4, TRIM, { ...turn, ...trim }),
  ];
  for (let i = 0; i < 5; i++)
    for (const s of [-1, 1]) {
      const a = (i / 5) * Math.PI * 2 + 0.3, b = a + s * 0.2, r = d * 0.335;
      parts.push(beam(face - side * 1.2, y + Math.cos(a) * d * 0.05, z + Math.sin(a) * d * 0.05,
        y + Math.cos(b) * r, z + Math.sin(b) * r, 2.2, d * 0.042, RIM, { ...alloy, sharp: true }));
    }
  return parts;
}

export function vehicle(id: string, fine: boolean): ModelPart[] | undefined {
  const car = CARS[id];
  if (!car) return;
  const shape = new Shape(car, fine);
  const { half, length, height, sill, wheel, frontAxle, rearAxle, belt, nose, cowl, roofFront, roofRear, pillar, rearPillar } = car;
  const around = stations(shape);
  const n = around.length - 1;
  const rows = fine ? [0, 0.03, 0.16, 0.32, 0.48, 0.62, 0.72, 0.79, 0.86, 0.94, 1] : [0, 0.1, 0.5, 0.76, 0.86, 1];
  const deck = [0.965, 0.9, 0.7, 0.4, 0];
  const all = rows.length + deck.length - 1;
  const place = (u: number) => around[Math.round(u * n)]!;
  const k = fine ? 1 : 0.5;
  const count = (v: number) => Math.max(2, Math.round(v * k));
  const parts: ModelPart[] = [];

  // Painted shell: sides from the sill or the arch up to the edge, then over the bonnet to the middle
  const shell = shape.pair(car.paint, paint, n, all, (u, v) => {
    const s = place(u), row = Math.round(v * all);
    const [, y0] = shape.body(s, 60);
    const top = shape.edge(y0);
    if (row < rows.length) {
      const low = shape.arch(y0);
      const point = shape.body(s, mix(low, top, rows[row]!));
      return point;
    }
    const f = deck[row - rows.length]!;
    const [x, y] = shape.body(s, top);
    const crown = (1 - f * f) * (y > cowl - 20 ? 5.5 : 2.5) * smooth(0, 60, length - Math.abs(y));
    return [x * f, y, top + crown + 0.8 * (1 - f)];
  });
  // The rows bend around the arches; the shading must not, so it comes from the smooth surface itself
  parts.push(...shell.map((half) => ({ ...half, mesh: () => smoothSides(half.mesh!(), shape, around, rows.length - 2) })));

  // Underbody and dark wheel housings behind the arches
  parts.push(box(0, 0, sill + 1, half * 1.5, length * 2 - 50, 8, TRIM, { ...trim, sharp: true }));
  for (const end of [-1, 1]) parts.push(box(0, end * (length - 34), sill + 2, half * 1.45, 30, 34, TRIM, { ...trim, sharp: true }));
  for (const y of [frontAxle, rearAxle])
    parts.push({
      ...disc(0, y, wheel / 2 + 2, wheel + ARCH_GAP * 2 + 8, half * 1.8, TRIM, { rotation: 90, ...trim }),
      // Upper half only, so nothing reaches down to the road
      mesh: () => {
        const r = (wheel / 2 + ARCH_GAP + 4) * 0.01;
        return new THREE.CylinderGeometry(r, r, half * 0.018, fine ? 24 : 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(0, (wheel / 2 + 2) * 0.01, y * 0.01);
      },
    });

  // Inner lining of the arches: closes the view between wheel and shell
  for (const axle of [frontAxle, rearAxle]) for (const side of [-1, 1]) {
    const r = wheel / 2 + ARCH_GAP;
    parts.push({
      ...box(side * half * 0.9, axle, 10, 20, 2 * r, r, TRIM, trim),
      mesh: () => sheet(fine ? 25 : 17, 1, (u, v) => {
        // Straight down to the sill on both sides of the arch
        const a = clamp((u - 0.12) / 0.76) * Math.PI, below = clamp(Math.max(0.12 - u, u - 0.88) / 0.12);
        const y = axle + Math.cos(a) * r, z = mix(wheel / 2 + Math.sin(a) * r, sill, below);
        const [x, along] = shape.body(shape.at(y), z);
        return [side * (x - 0.3 - v * 24), along, z];
      }, [side * half * 0.85, axle, 1000]),
    });
  }

  // Glasshouse: one dark glossy shell, a painted roof and pillars on it
  parts.push(...shape.pair(GLASS, glass, count(26), count(8), (u, v) => shape.cabin(u * 3, v * 0.97)));
  const roof = count(26), cap = [0.9, 0.955, 1];
  parts.push(...shape.pair(car.paint, paint, roof, 6, (u, v) => {
    const row = Math.round(v * 6), s = u * 3;
    if (row < 3) return shape.cabin(s, cap[row]!, 0.9);
    const f = [0.94, 0.8, 0.5, 0][row - 3]!;
    const [x, y, z] = shape.cabin(s, 1, 0.9);
    const middle = (roofFront + roofRear) / 2;
    const long = 1 - ((y - middle) / ((roofFront - roofRear) / 2 + 4)) ** 4;
    return [x * f, y, Math.min(height - 0.2, z + (4.2 * (1 - f * f)) * clamp(long + 0.25))];
  }));
  const strip = (color: string, extra: object, a: (v: number) => number, b: (v: number) => number, out: number) =>
    shape.pair(color, extra, count(4), count(8), (u, v) => {
      const h = v * 0.93;
      return shape.cabin(mix(a(h), b(h), u), h, out);
    });
  parts.push(
    // Windshield frame, rear pillar, black middle pillars
    ...strip(car.paint, paint, () => 0.72, () => 1.0, 0.7),
    ...strip(car.paint, paint, (v) => Math.max(shape.cabinAt(rearPillar - 42 - v * 6, v), car.rails ? 1.86 : 1.7), () => 2.42, 0.7),
    ...strip(TRIM, trim, (v) => shape.cabinAt(pillar + 4 - v * 3, v), (v) => shape.cabinAt(pillar - 5 - v * 3, v), 0.35),
    ...strip(TRIM, trim, (v) => shape.cabinAt(rearPillar + 3 - v * 4, v), (v) => shape.cabinAt(rearPillar - 4 - v * 4, v), 0.35),
    // Bright line along the lower window edge
    ...shape.pair(TRIM, trim, count(16), 1, (u, v) => {
      const s = mix(1, 1.98, u);
      const [x, y, z] = shape.cabin(s, 0.045, 0.8);
      return [x, y, z + 1.6 * v];
    }),
  );

  // Joints of the doors, bonnet and tailgate; door handles
  const joint = (y: number, from: number, to: number, bend = 0) =>
    shape.pair(TRIM, trim, 1, count(9), (u, v) => {
      const z = mix(from, to, v);
      const at = y + (u - 0.5) * 0.7 + bend * Math.sin(v * Math.PI * 0.5);
      return shape.body(shape.at(at, z), z, 0.12);
    });
  const doorLow = sill + 9, frontJoint = frontAxle - wheel / 2 - 13, rearJoint = rearAxle + wheel / 2 + ARCH_GAP;
  parts.push(
    ...joint(frontJoint, doorLow, belt - 4),
    ...joint(pillar - 1, doorLow, belt - 2),
    ...joint(rearJoint + 6, doorLow + 22, belt - 1, -12),
    ...shape.pair(TRIM, trim, count(14), 1, (u, v) => {
      const z = doorLow + v * 0.7, y = mix(frontJoint, rearJoint + 6, u);
      return shape.body(shape.at(y, z), z + Math.max(0, shape.arch(y, 3) - z), 0.12);
    }),
  );
  for (const y of [pillar + 13, rearPillar + 20])
    for (const side of [-1, 1])
      parts.push(rbox(side * (half * 0.985 + 0.8), y, belt - 15, 2, 17, 2.8, car.paint, 0.8, paint));

  // Lamps, grille, bumper openings and number plates follow the nose and the tail
  const patch = (color: string, extra: object, a: number, b: number, low: number, high: number, out: number, rise = 0) =>
    shape.pair(color, extra, count(10), count(3), (u, v) => {
      const s = mix(a, b, u);
      return shape.body(s, mix(low, high, v) + rise * u, out);
    });
  parts.push(
    ...patch(GLASS, glass, 0.32, 0.92, nose - 21, nose - 10, 0.5, 5),
    ...patch(LAMP, shine, 0.36, 0.86, nose - 12.6, nose - 11.2, 0.75, 5),
    ...patch(LAMP, shine, 0.42, 0.54, nose - 19.4, nose - 14, 0.75, 1),
    ...patch(LAMP, shine, 0.6, 0.72, nose - 18.6, nose - 13, 0.75, 1),
    ...patch(TRIM, trim, 0, 0.3, nose - 20, nose - 11, 0.45),
    ...patch(RIM, alloy, 0, 0.3, nose - 11, nose - 10.2, 0.7),
    ...patch(TRIM, trim, 0, 0.42, sill + 7, sill + 20, 0.5),
    ...patch(TRIM, trim, 0.52, 0.76, sill + 9, sill + 19, 0.5),
    ...patch(TAIL, glass, 2.18, 2.72, belt - 20, belt - 9, 0.6, -1),
    ...patch(LAMP, shine, 2.42, 2.56, belt - 18.4, belt - 16.4, 0.85),
    ...patch(TRIM, trim, 2.3, 3, sill + 2, sill + 15, 0.6),
    // Tailgate joints
    ...patch(TRIM, trim, 2.34, 3, belt - 42, belt - 41.3, 0.15),
  );
  for (const end of [1, -1]) {
    const z = end > 0 ? sill + 21.5 : belt - 36;
    const face = end * (Math.abs(shape.body(end > 0 ? 0 : 3, z + 5)[1]) + 0.7);
    parts.push(
      box(0, face, z, 52, 1, 11.4, C.black, { ...trim }),
      box(1.8, face + end * 0.5, z + 0.6, 47.4, 0.4, 10.2, C.ceramic, { ...shine, sharp: true }),
      box(-23.4, face + end * 0.5, z + 0.6, 4, 0.4, 10.2, '#2b4f9e', { ...trim, sharp: true }),
    );
  }

  // Sills and arches without paint on the SUV; a thin dark sill on the others
  const lip = car.cladding ? 7 : 1.4;
  parts.push(...shape.pair(TRIM, trim, n, 2, (u, v) => {
    const s = place(u), y = shape.body(s, 60)[1];
    const low = shape.arch(y);
    const near = [frontAxle, rearAxle].some((axle) => Math.abs(y - axle) < wheel / 2 + ARCH_GAP + 0.2);
    const wide = car.cladding && !near ? 13 : lip;
    return shape.body(s, low - 0.6 + v * wide, v === 1 ? 0.15 : car.cladding ? 1.5 : 0.5);
  }));

  for (const side of [-1, 1]) {
    for (const y of [frontAxle, rearAxle]) parts.push(...wheelParts(car, side * (half - wheel * 0.165 - 0.6), y));
    // Mirrors on the front doors
    const mirror = side * (half + 2);
    parts.push(
      rbox(mirror, cowl - 39, belt + 4, 13, 9, 11, car.paint, 3.2, paint),
      rbox(mirror, cowl - 43.7, belt + 5, 11, 0.8, 9, GLASS, 0.3, glass),
      rbox(side * (half - 5), cowl - 38, belt + 1.5, 10, 5, 4, TRIM, 0.9, trim),
    );
    if (car.rails)
      parts.push(
        rbox(side * half * 0.66, (roofFront + roofRear) / 2 - 4, height - 2.2, 2.4, roofFront - roofRear - 34, 2.2, TRIM, 0.9, trim),
        ...[-1, 1].map((end) => rbox(side * half * 0.66, (roofFront + roofRear) / 2 - 4 + end * ((roofFront - roofRear) / 2 - 22), height - 6, 2.4, 8, 4.4, TRIM, 0.9, trim)),
      );
  }
  // Rear wiper and the aerial on the roof
  parts.push(
    rbox(0, roofRear + 12, height - 2.4, 4, 12, 4.4, car.paint, 1, paint),
    ...([[-26, -8], [24, 0]] as const).map(([x, r]): Part => box(x, cowl + 1.5, shape.edge(cowl) + 3.4, 52, 1.2, 1, TRIM, { ...trim, rotation: r, sharp: true })),
  );
  return parts;
}
