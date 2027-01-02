import * as THREE from 'three';
import { isLeg } from '../catalog/design';
import { C, ball, box, cyl, rbox } from '../catalog/parts';
import { CHROME } from '../catalog/items/chairs';
import type { Part } from '../catalog/types';
import { pipe, seatPad, sheet } from './profiles';
import type { ModelPart } from './seating';

/** Modern dining chairs in the realistic visit: bent tubes, upholstery along a curve, woven cane, shells (cm). */

type Point = [x: number, y: number, z: number];
/** Point of a side view: depth and height. */
type Side = readonly [y: number, z: number];
type Look = Pick<Part, 'finish' | 'zone'>;

const sharp = { sharp: true } as const;
const plastic = { finish: 'plastic', zone: 'fixed' } as const;
const fabric = { finish: 'fabric' } as const;
const power = (value: number, exponent: number): number => Math.sign(value) * Math.abs(value) ** exponent;
/** 0 at the end of a surface up to 1 at `reach` and beyond, as round as a quarter circle. */
const rounded = (distance: number, reach: number): number => Math.sqrt(Math.max(0, 1 - Math.max(0, 1 - distance / reach) ** 2));

const shiny = (color: string): Look => (color === CHROME ? { finish: 'chrome' } : {});
const tube = (path: readonly Point[], radius: number, color: string, fine: boolean, look: Look = {}): ModelPart =>
  ({ ...cyl(0, 0, 0, radius * 2, radius * 2, 2, color, { ...shiny(color), ...look }), mesh: () => pipe(path, radius, fine) });

interface Curve {
  /** Half the width at 0 (front) … 1 (top of the back). */
  readonly half: (v: number) => number;
  /** Half the thickness. */
  readonly thick: number;
  /** How far the sides rise towards the sitter. */
  readonly bowl?: (v: number) => number;
  /** Radius of the corners seen from above. */
  readonly corner: number;
  /** Distance between the seams across, and how deep they are (share of the thickness). */
  readonly seams?: readonly [distance: number, depth: number];
  /** Cross section: 1 is an ellipse, smaller is boxier. */
  readonly square?: number;
}

/** Cushion or shell that follows a side view from the front edge of the seat (or the foot of a back) up to its top. */
export function along(part: Part, path: readonly Side[], shape: Curve, fine: boolean): ModelPart {
  return { ...part, mesh: () => {
    const line = new THREE.CatmullRomCurve3(path.map(([y, z]) => new THREE.Vector3(0, y, z)));
    const length = line.getLength(), { half, thick, bowl, corner, seams, square = 0.5 } = shape;
    const rows = Math.max(fine ? 44 : 20, seams ? Math.round((length / seams[0]) * (fine ? 7 : 4)) : 0);
    return sheet(fine ? 36 : 18, rows, (u, row) => {
      // Rows lie closer together at both ends, where the surface turns around
      const v = row + (0.5 - Math.cos(row * Math.PI) / 2 - row) * (seams ? 0.7 : 1);
      const { y, z } = line.getPointAt(v), way = line.getTangentAt(v), at = v * length, end = Math.min(at, length - at);
      const angle = (u * 2 - 0.5) * Math.PI, across = power(Math.cos(angle), square), up = power(Math.sin(angle), Math.max(square, 0.6));
      const width = half(v) - corner * (1 - rounded(end, corner));
      const seam = seams ? 1 - seams[1] * Math.exp(-190 * (((at / seams[0] + 0.5) % 1) - 0.5) ** 2) : 1;
      // Upholstery swells in the middle and thins out to its edge
      const lift = thick * rounded(end, thick) * up * seam * (1 - 0.18 * across ** 4) + (bowl?.(v) ?? 0) * across ** 2;
      return [across * Math.max(0, width), y + way.z * lift, z - way.y * lift];
    }, [0, 0, 45]);
  } };
}

interface Wrap {
  readonly rx: number; readonly ry: number; readonly y: number;
  /** Half the opening angle and the thickness. */
  readonly angle: number; readonly thick: number;
  readonly low: number;
  /** Upper edge, 0 in the middle of the back … 1 at the front ends. */
  readonly top: (share: number) => number;
  readonly lean: number;
  /** Number of padded channels side by side. */
  readonly channels?: number;
}

/** Back that runs around the sitter, closed and round at both ends. */
function wrapped(part: Part, { rx, ry, y, angle, thick, low, top, lean, channels }: Wrap, fine: boolean): ModelPart {
  return { ...part, mesh: () => {
    const turn = channels ? channels * (fine ? 8 : 4) : fine ? 56 : 26;
    const rows = fine ? 30 : 16;
    const g = sheet(turn, rows, (u, v) => {
      const s = channels ? u * 2 - 1 : -Math.cos(u * Math.PI), share = Math.abs(s), a = s * angle;
      const end = (1 - share) * angle * Math.min(rx, ry), cap = rounded(end, thick * 1.6);
      const round = (v * 2 - 0.5) * Math.PI, high = top(share), middle = (low + high) / 2;
      const up = power(Math.sin(round), 0.34) * (high - low) / 2 * (0.72 + 0.28 * cap);
      const inside = -power(Math.cos(round), 0.62);
      const pad = channels && inside < 0 ? 0.55 + 0.45 * Math.abs(Math.sin(((s + 1) / 2) * channels * Math.PI)) ** 0.55 : 1;
      const out = (inside * thick * cap * pad) / 2 + (lean * (middle + up - low)) / (high - low);
      return [Math.sin(a) * (rx + out), y - Math.cos(a) * (ry + out), middle + up];
    }, [0, y, low]);
    // The cloth lies straight around the back: distances along the padding would skew it towards the round ends
    const uv = g.getAttribute('uv'), position = g.getAttribute('position');
    for (let j = 0, i = 0; j <= rows; j++) for (let k = 0; k <= turn; k++, i++) {
      const s = channels ? (k / turn) * 2 - 1 : -Math.cos((k / turn) * Math.PI), over = Math.cos((j / rows) * 2 * Math.PI - Math.PI / 2);
      uv.setXY(i, s * angle * rx * 0.01, position.getY(i) - over * thick * 0.005);
    }
    return g;
  } };
}

/** Round leg that tapers to its foot, at any angle. */
function leg(foot: readonly [number, number], head: readonly [number, number], height: number, thick: number, color: string, fine: boolean, look: Look = {}): ModelPart[] {
  const at = (v: number): Point => [foot[0] + (head[0] - foot[0]) * v, foot[1] + (head[1] - foot[1]) * v, 0.5 + (height - 0.5) * v];
  return [
    { ...cyl(foot[0], foot[1], 0, thick, thick, height, color, look), mesh: () => sheet(fine ? 14 : 8, 1, (u, v) => {
      const [x, y, z] = at(v), r = (thick / 2) * (0.58 + 0.42 * v), a = u * 2 * Math.PI;
      return [x + Math.cos(a) * r, y + Math.sin(a) * r, z];
    }, at(0.5)) },
    cyl(foot[0], foot[1], 0, thick * 0.66, thick * 0.66, 0.6, C.darkGrey, plastic),
  ];
}
/** Closes the open end of a tube. */
const cap = (x: number, y: number, z: number, radius: number, color: string): Part => ball(x, y, z - radius, radius * 2, radius * 2, radius * 2, color, shiny(color));
const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

/** Tube whose rings sit where the points of the path are close together: round bends, few faces along the straight parts. */
function bentTube(path: readonly Point[], radius: number, fine: boolean): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new THREE.Vector3(x * 0.01, z * 0.01, y * 0.01)));
  curve.getPointAt = (t, target) => curve.getPoint(t, target);
  curve.getTangentAt = (t, target) => curve.getTangent(t, target);
  const g = new THREE.TubeGeometry(curve, (path.length - 1) * (fine ? 4 : 2), radius * 0.01, fine ? 12 : 7, false), uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * curve.getLength(), uv.getY(i) * radius * 0.06283);
  return g;
}

/** One bent tube: down the back, along the seat, around the front to the floor and back again, on both sides. */
function cantileverTube(side: readonly Side[], x: number, floor: number, radius: number, color: string, fine: boolean): ModelPart {
  const half = (s: number): Point[] => side.map(([y, z]) => [s * x, y, z]);
  const path: Point[] = [...half(-1), [-x + 1, floor - 2.4, radius], [-x + 4, floor - 3.4, radius], [0, floor - 3.5, radius], [x - 4, floor - 3.4, radius], [x - 1, floor - 2.4, radius], ...half(1).reverse()];
  return { ...tube(path, radius, color, fine), mesh: () => bentTube(path, radius, fine) };
}
const glides = (x: number, ys: readonly number[]): Part[] => [-x, x].flatMap((side) => ys.map((y) => rbox(side, y, 0, 3, 3.6, 1, C.black, 0.35, plastic)));

// ------------------------------------------------------------ the chairs

function padded(fine: boolean, cloth: Part): ModelPart[] {
  const pad = { ...cloth, pitch: 0 };
  return [
    cantileverTube([[-25.6, 82], [-24.4, 74], [-20.6, 54], [-18.9, 46.4], [-15.4, 42.3], [-10, 41.4], [12, 41.4], [18.4, 41], [22.3, 38.4], [23.4, 33], [23.4, 9], [22.6, 4], [19, 1.5], [12, 1.25], [-16, 1.25]], 20.6, -20, 1.25, CHROME, fine),
    ...glides(20.6, [16, -15]), ...[-1, 1].map((s) => cap(s * 20.6, -25.6, 82, 1.25, CHROME)),
    along(pad, [[24.6, 43.6], [21, 45.2], [8, 45.3], [-8, 44.9], [-16.6, 45]], { half: () => 22.3, thick: 2.9, corner: 5, bowl: () => 0.5 }, fine),
    along(pad, [[-16.4, 50.2], [-18.2, 60], [-20.6, 72], [-22.8, 86.6]], { half: (v) => 21.8 - v * 1.2, thick: 2.3, corner: 5.5, bowl: () => 1.3, seams: [18.4, 0.32] }, fine),
  ];
}

function withArms(fine: boolean, leather: Part): ModelPart[] {
  const K = C.blackMetal, x = 26.4;
  return [
    cantileverTube([[-19.5, 64.6], [-10, 64.9], [12, 64.9], [19.4, 64.3], [23.6, 61], [25, 55], [25, 9], [24, 4], [20, 1.6], [13, 1.35], [-16, 1.35]], x, -20.5, 1.35, K, fine),
    ...glides(x, [17, -15]), ...[-1, 1].flatMap((s) => [cap(s * x, -19.5, 64.6, 1.35, K), cap(s * x, 24.9, 42.4, 1.3, K)]),
    // Bars that carry seat and back between the two side frames
    tube([[-x, 24.9, 42.4], [-20, 20.5, 41.9], [0, 19.5, 41.8], [20, 20.5, 41.9], [x, 24.9, 42.4]], 1.1, K, false), tube([[-x, -19.5, 64.6], [-22.6, -23.4, 64.6], [0, -24.6, 64.6], [22.6, -23.4, 64.6], [x, -19.5, 64.6]], 1.1, K, false),
    ...[-18, 18].map((side) => tube([[side, 20, 41.9], [side, 4, 41.4], [side, -11, 41.4], [side, -19.4, 47], [side, -22.4, 56], [side, -24.4, 64.6]], 0.9, K, false)),
    ...[-x, x].map((side) => along(rbox(side, 2, 65, 4, 38, 2, C.walnut, 0.8), [[21, 66.4], [14, 67], [0, 67.1], [-14, 66.9], [-19, 66.6]], { half: () => 2.2, thick: 0.95, corner: 2 }, fine)).map((part, i) => {
      // `along` works around the middle: move the rest to its side
      const mesh = part.mesh!;
      return { ...part, mesh: () => mesh().translate((i ? x : -x) * 0.01, 0, 0) };
    }),
    along({ ...leather, pitch: 0 }, [[24.5, 43], [21, 45], [9, 45.2], [-5, 44.6], [-13.4, 46.4], [-17.6, 52], [-20, 61], [-22.4, 73], [-25, 86.4]],
      { half: (v) => 23 - v * 1.4, thick: 2.6, corner: 5, bowl: (v) => 0.6 + v * 1.4, seams: [6.6, 0.36] }, fine),
  ];
}

/** Viennese cane: pairs of strands both ways and diagonals in between, `w` × `h` around the middle of a plane. */
function caneMesh(w: number, h: number, fine: boolean, place: (u: number, v: number) => Point): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const [o, e, f] = [place(0, 0), place(1, 0), place(0, 1)].map((p) => new THREE.Vector3(p[0], p[2], p[1])) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const normal = f.clone().sub(o).cross(e.clone().sub(o)).normalize();
  const strand = (u0: number, v0: number, u1: number, v1: number, width: number, lift: number) => {
    const length = Math.hypot(u1 - u0, v1 - v0);
    if (length < 0.3) return;
    const du = (-(v1 - v0) / length) * (width / 2), dv = ((u1 - u0) / length) * (width / 2);
    const quad = [[u0 - du, v0 - dv], [u1 - du, v1 - dv], [u1 + du, v1 + dv], [u0 + du, v0 + dv]].map(([u, v]) => place(u!, v!));
    for (const side of [1, -1]) for (const i of side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
      const [x, y, z] = quad[i]!;
      pos.push((x + normal.x * lift * side) * 0.01, (z + normal.y * lift * side) * 0.01, (y + normal.z * lift * side) * 0.01);
      nor.push(normal.x * side, normal.y * side, normal.z * side);
      uv.push(x * 0.01, z * 0.01);
    }
  };
  const pitch = fine ? 1.9 : 3.2, thin = fine ? 0.26 : 0.5, nu = Math.round(w / pitch), nv = Math.round(h / pitch);
  const pair = fine ? [-0.24, 0.24] : [0];
  for (let i = 1; i < nu; i++) for (const d of pair) strand((i / nu - 0.5) * w + d, -h / 2, (i / nu - 0.5) * w + d, h / 2, thin, 0.03);
  for (let i = 1; i < nv; i++) for (const d of pair) strand(-w / 2, (i / nv - 0.5) * h + d, w / 2, (i / nv - 0.5) * h + d, thin, 0.06);
  // Diagonals u ± v = c, cut at the edge of the field
  const a = w / 2, b = h / 2;
  for (const s of [1, -1]) for (let c = -a - b + pitch; c < a + b; c += pitch) {
    const from = Math.max(-a, c - b), to = Math.min(a, c + b);
    if (to > from) strand(from, s * (c - from), to, s * (c - to), thin * 0.9, 0.09);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  // The winding must agree with the normals, whichever way the plane lies
  const p = (i: number) => new THREE.Vector3().fromArray(pos, i * 3);
  if (p(1).sub(p(0)).cross(p(2).sub(p(0))).dot(new THREE.Vector3().fromArray(nor)) < 0) g.setIndex(Array.from({ length: pos.length / 3 }, (_, i) => (i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i)));
  return g;
}

function caned(fine: boolean, wood: Part): ModelPart[] {
  const CANE = '#dcc08f', W = 46, tilt = (12 * Math.PI) / 180, middle = { y: -22.6, z: 71 }, H = 21;
  const frame = { color: wood.color, finish: wood.finish };
  const onBack = (u: number, v: number, out = 0): Point => [u, middle.y - Math.sin(tilt) * v + Math.cos(tilt) * out, middle.z + Math.cos(tilt) * v + Math.sin(tilt) * out];
  const ring = (w: number, h: number, round: number, place: (u: number, v: number) => Point, radius: number): ModelPart => {
    const points: Point[] = [], a = w / 2, b = h / 2;
    for (const [sx, sy] of [[1, -1], [1, 1], [-1, 1], [-1, -1]] as const) for (const t of sx * sy > 0 ? [0, 0.5, 1] : [1, 0.5, 0]) {
      const turn = (t * Math.PI) / 2;
      points.push(place(sx * (a - round + Math.cos(turn) * round), sy * (b - round + Math.sin(turn) * round)));
    }
    return { ...cyl(0, 0, 0, radius * 2, radius * 2, 2, frame.color, frame), mesh: () => {
      const line = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x * 0.01, z * 0.01, y * 0.01)), true, 'centripetal');
      return new THREE.TubeGeometry(line, fine ? 72 : 32, radius * 0.01, fine ? 10 : 6, true);
    } };
  };
  const onSeat = (u: number, v: number): Point => [u, 1.5 + v, 44.6];
  const cane = (w: number, h: number, place: (u: number, v: number) => Point): ModelPart => ({ ...box(0, 0, 44, w, h, 0.3, CANE, { ...plastic, ...sharp }), mesh: () => caneMesh(w, h, fine, place) });
  return [
    cantileverTube([[-26, 78.6], [-24.6, 72], [-20.4, 52], [-19.2, 46], [-15.6, 42.6], [-10, 41.9], [12, 41.9], [17.8, 41.5], [21.7, 38.8], [22.8, 33], [22.8, 9], [22, 4], [18.4, 1.5], [11, 1.2], [-15, 1.2]], 20.8, -19, 1.2, CHROME, fine),
    ...glides(20.8, [15, -14]), ...[-1, 1].map((s) => cap(s * 20.8, -26, 78.6, 1.2, CHROME)),
    // Bent wooden frames with the cane drawn into them
    ring(W - 3.4, 43 - 3.4, 6, onSeat, 1.75), cane(W - 6, 43 - 6, onSeat),
    ring(W - 3.2, H - 3.2, 4, onBack, 1.6), cane(W - 5.6, H - 5.6, onBack),
    ...[-1, 1].flatMap((s) => [66.6, 76].map((z) => cyl(s * 20.8, middle.y - Math.tan(tilt) * (z - middle.z) + 0.9, z - 0.5, 1, 2.2, 1, CHROME, { pitch: 78, finish: 'chrome' }))),
  ];
}

function shelled(fine: boolean, legs: Part | undefined, shell: Part, cloth: Part): ModelPart[] {
  const side: readonly Side[] = [[24.5, 41.4], [22, 43.2], [14, 43.8], [2, 42.6], [-9, 42.2], [-15.6, 45], [-19, 51.5], [-21, 61], [-23, 71], [-25.4, 81.4]];
  return [
    along({ ...shell, pitch: 0 }, side, { half: (v) => 22.6 - 2.6 * Math.exp(-((v - 0.56) ** 2) * 60) - Math.max(0, v - 0.7) * 9, thick: 0.5, corner: 9, square: 0.72,
      bowl: (v) => 2.4 + 5.4 * Math.exp(-((v - 0.5) ** 2) * 16) }, fine),
    along({ ...cloth }, [[20, 44.5], [14, 45.4], [2, 44.6], [-8, 44.3], [-13, 45.8]], { half: () => 18.4, thick: 1.25, corner: 6, bowl: () => 2.2 }, fine),
    ...(legs ? [
      ...corners.flatMap(([sx, sy]) => leg([sx * 21.4, sy * 21.6 + 1], [sx * 11.5, sy * 11 + 1], 40.4, 3.6, legs.color, fine, { finish: legs.finish })),
      // Steel cradle below the shell, braced crosswise
      ...corners.map(([sx, sy]) => tube([[sx * 12.6, sy * 12.2 + 1, 37.5], [sx * 9.6, sy * 9.4 + 1, 40.4], [0, sy * 8.6 + 1, 41.2]], 0.45, C.blackMetal, fine)),
      ...corners.map(([sx, sy]) => cyl(sx * 11.5, sy * 11 + 1, 39.9, 3.9, 3.9, 1.3, C.blackMetal)),
      ...[-1, 1].map((s) => tube([[-16.3, s * 16.2 + 1, 21], [0, 1, 30.5], [16.3, -s * 16.2 + 1, 21]], 0.4, C.blackMetal, fine)), cyl(0, 1, 29.4, 3.2, 3.2, 1.8, C.blackMetal),
    ] : []),
  ];
}

function armchair(fine: boolean, legs: Part | undefined, cloth: Part): ModelPart[] {
  const look = { finish: cloth.finish }, cushion = rbox(0, 2.6, 40, 47, 49, 8.6, cloth.color, 3, look);
  return [
    { ...cushion, mesh: () => seatPad(cushion, false, fine, false) }, rbox(0, 1, 36.4, 42, 42, 4.6, cloth.color, 2, look),
    wrapped(cloth, { rx: 25.4, ry: 24.6, y: -0.6, angle: 1.95, thick: 5.4, low: 37.5, lean: 2, top: (share) => 82 - 18.5 * Math.min(1, Math.max(0, (share - 0.3) / 0.55)) ** 1.6 * (1.6 - 0.6 * Math.min(1, Math.max(0, (share - 0.3) / 0.55))) }, fine),
    ...(legs ? corners.flatMap(([sx, sy]) => leg([sx * 22.4, sy * 22.4], [sx * 15, sy * 15], 37.4, 3, legs.color, fine, { finish: legs.finish })) : []),
  ];
}

function velvet(fine: boolean, legs: Part | undefined, cloth: Part): ModelPart[] {
  const look = { ...fabric, finish: cloth.finish }, cushion = rbox(0, 3, 40.6, 48, 47, 8.4, cloth.color, 3, look);
  return [
    { ...cushion, mesh: () => seatPad(cushion, false, fine, false, 'cloud').scale(1, 1, 1) }, cyl(0, 2, 38.8, 40, 40, 2.4, legs?.color ?? C.brass, { finish: legs?.finish ?? 'chrome' }),
    wrapped(cloth, { rx: 23.2, ry: 23, y: 0.4, angle: 1.42, thick: 5.6, low: 45.5, lean: 1.4, channels: 13, top: (share) => 78 - 7 * share ** 2.4 }, fine),
    ...(legs ? corners.flatMap(([sx, sy]) => leg([sx * 20.4, sy * 20 + 1], [sx * 13.5, sy * 13 + 1], 39.4, 2.6, legs.color, fine, { finish: legs.finish })) : []),
  ];
}

export function diningChair(id: string, parts: readonly Part[], fine: boolean): ModelPart[] | undefined {
  // Other feet chosen in the design arrive as extra parts: then the chair comes without its own
  const legs = parts.find(isLeg), soft = parts.find((p) => p.finish === 'fabric' || p.finish === 'leather')!;
  switch (id) {
    case 'chair-cantilever': return padded(fine, soft);
    case 'chair-cantilever-arms': return withArms(fine, soft);
    case 'chair-cane': return caned(fine, parts.find((p) => p.color === C.oak)!);
    case 'chair-shell': return shelled(fine, legs, parts.find((p) => p.color === C.white)!, soft);
    case 'chair-armchair': return armchair(fine, legs, soft);
    case 'chair-velvet': return velvet(fine, legs, soft);
  }
  return;
}
