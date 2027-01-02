import * as THREE from 'three';
import { C, cyl, rbox } from '../catalog/parts';
import type { Part } from '../catalog/types';
import { along } from './diningChairs';
import { sheet } from './profiles';
import type { ModelPart } from './seating';

/** Solid wood tables with a live edge on welded steel frames, and the benches that go with them (cm). */

type Point = readonly [x: number, y: number, z: number];

/** Rows of the texture sheet `slab`, drawn by tools/make_slab.py: the slab from above, its live edge, its sawn end. */
export const SLAB = { top: [0, 0.78], edge: [0.81, 0.89], end: [0.92, 1] } as const;

interface Cut {
  /** Another seed is another tree: shape of both edges. */
  readonly seed: number;
  /** The sheet turned around, so that two tables do not show the same knots at the same place. */
  readonly turned?: boolean;
  /** Part of the sheet across the grain that a narrow board shows. */
  readonly across?: readonly [number, number];
  /** Two boards of the same trunk opened like a book: both halves show the same grain, mirrored at the joint. */
  readonly matched?: boolean;
}

/** Board sawn lengthwise from a trunk: flat top and bottom, two grown edges, two sawn ends. */
function liveEdge(part: Part, { seed, turned, matched, across = [0.005, 0.995] }: Cut, fine: boolean): ModelPart[] {
  const { w, d, h, z } = part, top = z + h, columns = fine ? 72 : 26, steps = fine ? 7 : 3, bevel = 0.3;
  const wave = (u: number, side: number, turns: number, shift: number) => Math.sin(u * turns + seed * shift + side * 1.7);
  // Distance of the grown edge from the middle; never beyond the size of the table
  const reach = (u: number, side: number) => d * (0.462 + 0.024 * wave(u, side, 5.1, 2.3) + 0.0085 * wave(u, side, 13.7, 3.1) + 0.003 * wave(u, side, 37, 1.9));
  /** Point of a grown edge, 0 at the top … 1 below: bulges out first, then the trunk turns in. */
  const edge = (u: number, side: number, k: number): number => {
    const knobs = 0.34 * wave(u, side, 61, 1.3) + 0.3 * Math.sin(u * 29 + k * 5 + seed) + 0.22 * Math.sin(u * 97 - k * 9);
    return side * (reach(u, side) + (0.9 * Math.sin(Math.min(1, k * 1.5) * Math.PI) + knobs * Math.sin(k * Math.PI) ** 0.6) * Math.min(1, h / 5) - 0.34 * h * k ** 1.8);
  };
  // Narrow columns at both ends and narrow rows along the edges for a softly broken edge
  const column = (i: number) => (i === 0 ? 0 : i === columns ? 1 : bevel / w + ((i - 1) / (columns - 2)) * (1 - (2 * bevel) / w));
  const rows = [0, 0.25 / d, 0.7 / d, 0.5, 1 - 0.7 / d, 1 - 0.25 / d, 1], sink = [bevel, 0.07, 0, 0, 0, 0.07, bevel];
  const onSheet = (g: THREE.BufferGeometry, [from, to]: readonly [number, number], at: (i: number, j: number) => readonly [number, number], n: number): THREE.BufferGeometry => {
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      const [u, v] = at(i % (n + 1), Math.floor(i / (n + 1))), run = turned ? 1 - u : u;
      uv.setXY(i, 0.003 + 0.994 * run, 1 - (from + (to - from) * v));
    }
    return g;
  };
  const face = (mesh: () => THREE.BufferGeometry): ModelPart => ({ ...part, mesh });
  const inside: Point = [0, 0, z + h / 2], share = (v: number) => across[0] + (across[1] - across[0]) * (matched ? 1 - Math.abs(2 * v - 1) : turned ? 1 - v : v);
  const deep = (k: number) => 0.06 + 0.88 * k;
  const level = (k: number) => top - bevel - k * (h - bevel);
  return [
    face(() => onSheet(sheet(columns, rows.length - 1, (a, b) => {
      const i = Math.round(a * columns), j = Math.round(b * (rows.length - 1)), u = column(i), v = rows[j]!;
      const [left, right] = [edge(u, -1, 0), edge(u, 1, 0)];
      return [(u - 0.5) * w, left + (right - left) * v, top - Math.max(sink[j]!, i === 0 || i === columns ? bevel : 0)];
    }, inside), SLAB.top, (i, j) => [column(i), share(rows[j]!)], columns)),
    ...[-1, 1].map((side) => face(() => onSheet(sheet(columns, steps, (u, k) => [(u - 0.5) * w, edge(u, side, k), level(k)], inside),
      SLAB.edge, (i, j) => [i / columns, deep(j / steps)], columns))),
    ...[-1, 1].map((side) => face(() => {
      const n = fine ? 16 : 6, u = side < 0 ? 0 : 1;
      return onSheet(sheet(n, steps, (v, k) => { const left = edge(u, -1, k); return [side * (w / 2), left + (edge(u, 1, k) - left) * v, level(k)]; }, inside),
        SLAB.end, (i, j) => [share(i / n), deep(j / steps)], n);
    })),
    face(() => onSheet(sheet(columns >> 1, 2, (u, v) => { const left = edge(u, -1, 1); return [(u - 0.5) * w, left + (edge(u, 1, 1) - left) * v, z]; }, inside),
      SLAB.top, (i, j) => [i / (columns >> 1), share(j / 2)], columns >> 1)),
  ];
}

interface Bar {
  /** Direction of the broad side, across the path. */
  readonly flat: Point;
  readonly w: number;
  readonly t: number;
  /** Ends cut level, as they stand on the floor and carry the top; otherwise square. */
  readonly level?: boolean;
}

/** Rectangular steel tube along a path: mitred at sharp corners, bent around soft ones, with slightly broken edges. */
export function steelBar(path: readonly Point[], { flat, w, t, level }: Bar): THREE.BufferGeometry {
  const at = path.map(([x, y, z]) => new THREE.Vector3(x, z, y)), broad = new THREE.Vector3(flat[0], flat[2], flat[1]).normalize();
  const ways = at.slice(1).map((p, i) => p.clone().sub(at[i]!).normalize());
  const normals = ways.map((way) => way.clone().cross(broad).normalize());
  const up = new THREE.Vector3(0, 1, 0);
  /** Edge of the tube at a point of the path: sideways in its plane, long enough for the miter. */
  const across = at.map((_, i) => {
    const before = normals[i - 1], after = normals[i];
    if (before && after) { const mid = before.clone().add(after).normalize(); return mid.multiplyScalar(1 / mid.dot(after)); }
    const normal = (before ?? after)!;
    if (!level) return normal.clone();
    const cut = normal.clone().addScaledVector(up, -normal.y), share = cut.dot(normal);
    const way = (ways[i - 1] ?? ways[i])!;
    // Slide along the tube until the cut is level
    return share > 1e-3 && Math.abs(way.y) > 0.1 ? normal.clone().addScaledVector(way, -normal.y / way.y) : normal.clone();
  });
  const c = Math.min(w, t) * 0.09, a = w / 2, b = t / 2;
  const ring = [[a, b - c], [a - c, b], [c - a, b], [-a, b - c], [-a, c - b], [c - a, -b], [a - c, -b], [a, c - b]] as const;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const point = (i: number, [u, v]: readonly [number, number]) => at[i]!.clone().addScaledVector(broad, u).addScaledVector(across[i]!, v);
  const tri = (ps: readonly THREE.Vector3[], ns: readonly THREE.Vector3[], us: readonly (readonly [number, number])[]) => {
    const turn = ps[1]!.clone().sub(ps[0]!).cross(ps[2]!.clone().sub(ps[0]!)).dot(ns[0]!) < 0;
    for (const k of turn ? [0, 2, 1] : [0, 1, 2]) {
      pos.push(...ps[k]!.clone().multiplyScalar(0.01).toArray()); nor.push(...ns[k]!.toArray()); uv.push(us[k]![0] * 0.01, us[k]![1] * 0.01);
    }
  };
  let run = 0;
  ways.forEach((way, i) => {
    const length = at[i + 1]!.distanceTo(at[i]!);
    // Bends of many short pieces are shaded round, mitred corners stay sharp
    const soft = (j: number) => { const [p, q] = [normals[j - 1], normals[j]]; return p && q && p.dot(q) > 0.8 ? p.clone().add(q).normalize() : normals[i]!; };
    const [n0, n1] = [soft(i), soft(i + 1)];
    let girth = 0;
    ring.forEach((from, k) => {
      const to = ring[(k + 1) % 8]!, side = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const out = [(from[0] + to[0]) / 2 / a, (from[1] + to[1]) / 2 / b] as const, chamfer = k % 2 === 0;
      const normal = (n: THREE.Vector3) => (chamfer ? broad.clone().multiplyScalar(Math.sign(out[0])).addScaledVector(n, Math.sign(out[1])).normalize()
        : Math.abs(out[1]) > 0.99 ? n.clone().multiplyScalar(Math.sign(out[1])) : broad.clone().multiplyScalar(Math.sign(out[0])));
      const [p0, p1, p2, p3] = [point(i, from), point(i, to), point(i + 1, to), point(i + 1, from)], [s, e] = [normal(n0), normal(n1)];
      const u0 = girth, u1 = girth + side;
      tri([p0, p1, p2], [s, s, e], [[u0, run], [u1, run], [u1, run + length]]);
      tri([p0, p2, p3], [s, e, e], [[u0, run], [u1, run + length], [u0, run + length]]);
      girth = u1;
    });
    for (const [end, sign] of [[0, -1], [at.length - 1, 1]] as const) if (i === (end ? end - 1 : 0)) {
      const n = level ? up.clone().multiplyScalar(Math.sign(way.y * sign) || 1) : way.clone().multiplyScalar(sign);
      for (let k = 1; k < 7; k++) tri([point(end, ring[0]), point(end, ring[k]!), point(end, ring[k + 1]!)], [n, n, n], [ring[0], ring[k]!, ring[k + 1]!]);
    }
    run += length;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

const ALONG: Point = [1, 0, 0];
const plastic = { finish: 'plastic', zone: 'fixed' } as const;

/** Mounting plates screwed to the underside of the top. */
const plate = (steel: Part, x: number, y: number, z: number, w: number, d: number): ModelPart[] => [
  { ...steel, ...rbox(x, y, z - 0.8, w, d, 0.8, steel.color, 0.2), finish: steel.finish, zone: steel.zone, pitch: 0, rotation: 0 },
  ...[-1, 1].map((s) => cyl(x + (w > d ? s * (w / 2 - 3) : 0), y + (w > d ? 0 : s * (d / 2 - 3)), z - 1.3, 1.6, 1.6, 0.6, C.metal, plastic)),
];
const pads = (x: number, y: number, w: number, d: number): Part => rbox(x, y, 0, w, d, 0.5, C.black, 0.2, plastic);

/** U of flat steel: down, along the floor and up again. */
function runner(steel: Part, x: number, half: number, height: number, w: number, t: number): ModelPart[] {
  const y = half - t / 2, low = t / 2 + 0.5;
  return [
    { ...steel, mesh: () => steelBar([[x, -y, height - 0.4], [x, -y, low], [x, y, low], [x, y, height - 0.4]], { flat: ALONG, w, t }) },
    ...plate(steel, x, 0, height, w, 2 * half), ...[-1, 1].map((s) => pads(x, s * (half - 5), w - 1, 4)),
  ];
}

function crossed(steel: Part, x: number, half: number, height: number): ModelPart[] {
  return [
    // The second bar a touch narrower: the faces of both would flicker where they cross
    ...[1, -1].map((s) => ({ ...steel, mesh: () => steelBar([[x, -s * half, 0.5], [x, s * half, height - 0.6]], { flat: ALONG, w: s > 0 ? 8 : 7.9, t: 6, level: true }) })),
    ...plate(steel, x, 0, height, 8, 2 * half + 8), ...[-1, 1].map((s) => pads(x, s * half, 7, 7)),
  ];
}

/** Four square tubes that lean through one point in the middle. */
function star(steel: Part, height: number): ModelPart[] {
  const foot = [56, 37] as const, lean = 0.62;
  return [
    ...[[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sy], i) => {
      const from: Point = [sx! * foot[0], sy! * foot[1], 0.5], to: Point = [-from[0] * lean, -from[1] * lean, height - 0.6], long = Math.hypot(from[0], from[1]);
      return { ...steel, mesh: () => steelBar([from, to], { flat: [from[1] / long, -from[0] / long, 0], w: 7 - i * 0.05, t: 7 - i * 0.05, level: true }) };
    }),
    ...plate(steel, 0, -23, height, 84, 9), ...plate(steel, 0, 23, height, 84, 9),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => pads(sx * foot[0], sy * foot[1], 6, 6))),
  ];
}

/** Heavy bent frame: wide at the floor, narrow below the top, leaning outwards. */
function heavy(steel: Part, side: number, height: number, fine: boolean): ModelPart[] {
  const [xTop, xFoot] = [side * 86, side * 104], [yTop, yFoot] = [25, 42], round = 9, bends = fine ? 7 : 3, low = 3;
  const slope = new THREE.Vector2(yTop - yFoot, height - low).normalize();
  const bend = Array.from({ length: bends + 1 }, (_, i): Point => {
    // Quadratic curve from the floor bar into the leg
    const t = i / bends, a = [yFoot - round, low] as const, c = [yFoot + slope.x * round, low + slope.y * round] as const;
    const mix = (k: 0 | 1, corner: number) => (1 - t) ** 2 * a[k] + 2 * t * (1 - t) * corner + t ** 2 * c[k];
    const z = mix(1, low);
    return [xFoot + ((xTop - xFoot) * (z - low)) / (height - low), mix(0, yFoot), z];
  });
  const half: Point[] = [...bend, [xTop, yTop, height - 0.6]];
  const mirrored = half.map(([x, y, z]): Point => [x, -y, z]).reverse();
  return [
    { ...steel, mesh: () => steelBar([...mirrored, ...half], { flat: ALONG, w: 12, t: 5, level: true }) },
    ...plate(steel, xTop, 0, height, 13, 66), ...[-1, 1].map((s) => pads(xFoot, s * 30, 9, 6)),
  ];
}

/** Long upholstered back, stitched into upright channels, closed and round on all sides. */
function channelled(cloth: Part, w: number, low: number, high: number, channels: number, fine: boolean): ModelPart {
  return { ...cloth, pitch: 0, mesh: () => {
    const columns = channels * (fine ? 8 : 4), rows = fine ? 26 : 14, half = (high - low) / 2;
    const g = sheet(columns, rows, (u, v) => {
      const end = Math.min(u, 1 - u) * w, cap = Math.sqrt(Math.max(0, 1 - Math.max(0, 1 - end / 3) ** 2));
      const angle = (v * 2 - 0.5) * Math.PI, [c, s] = [Math.cos(angle), Math.sin(angle)];
      const up = Math.sign(s) * Math.abs(s) ** 0.3 * half * (0.94 + 0.06 * cap), out = Math.sign(c) * Math.abs(c) ** 0.6;
      const pad = out > 0 ? 0.62 + 0.38 * Math.abs(Math.sin(u * channels * Math.PI)) ** 0.5 : 0.7;
      return [(u - 0.5) * w, -20.6 - ((half + up) / (2 * half)) * 5.4 + out * 4.3 * cap * pad, low + half + up];
    }, [0, -23, (low + high) / 2]);
    const uv = g.getAttribute('uv'), position = g.getAttribute('position');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i), position.getY(i) + position.getZ(i));
    return g;
  } };
}

function paddedBench(steel: Part, cloth: Part, fine: boolean): ModelPart[] {
  const look = { finish: cloth.finish, zone: cloth.zone }, seat = { ...cloth, pitch: 0 };
  return [
    ...[-66, 66].flatMap((x) => runner(steel, x, 25, 36, 5, 2.5)),
    rbox(0, 0, 36, 164, 48, 5, cloth.color, 1.8, look),
    along(seat, [[30.4, 43.4], [26, 44.4], [8, 44.6], [-10, 44.2], [-25, 44]], { half: () => 83.6, thick: 5, corner: 6, square: 0.3 }, fine),
    channelled(cloth, 167, 45, 87, 21, fine),
  ];
}

export function diningTable(id: string, parts: readonly Part[], fine: boolean): ModelPart[] | undefined {
  if (!id.startsWith('table-slab') && id !== 'bench-slab' && id !== 'bench-padded') return;
  const steel = { ...parts.find((p) => p.zone === 'trim')!, pitch: 0, rotation: 0 }, board = parts.find((p) => p.slab)!;
  switch (id) {
    case 'table-slab-x': return [...[-68, 68].flatMap((x) => crossed(steel, x, 31, 70)), ...liveEdge(board, { seed: 1 }, fine)];
    case 'table-slab-star': return [...star(steel, 70), ...liveEdge(board, { seed: 2.7, turned: true }, fine)];
    case 'table-slab-skid': return [...[-62, 62].flatMap((x) => runner(steel, x, 36, 71, 9, 4)), ...liveEdge(board, { seed: 4.2 }, fine)];
    case 'table-slab-large': return [...[-1, 1].flatMap((s) => heavy(steel, s, 67, fine)), ...liveEdge(board, { seed: 5.9, matched: true, across: [0.01, 0.57] }, fine)];
    case 'bench-slab': return [...[-58, 58].flatMap((x) => runner(steel, x, 15, 42, 7, 3)), ...liveEdge(board, { seed: 3.3, across: [0.42, 0.8] }, fine)];
    case 'bench-padded': return paddedBench(steel, parts.find((p) => p.finish === 'fabric' || p.finish === 'leather')!, fine);
  }
  return;
}
