import * as THREE from 'three';
import { box, cyl, rbox } from '../catalog/parts';
import { STEEL_COLOR, STORAGE_DOOR_COLOR } from '../catalog/stairs';
import type { Corner, Part } from '../catalog/types';
import type { ModelPart } from './seating';

/**
 * Stairs in the realistic visit, built from the step blocks of the catalog item: oak treads with a nosing over
 * painted risers and smooth closed sides, floating treads on steel stringers cut from one plate, and the spiral stair
 * with wedge-shaped treads. Walking, the plan symbol and the railings keep using the blocks, so the top and the front
 * edge of every step stay exactly where they are (cm).
 */

const PAINT = '#ece9e3';
const DOOR = '#f4f2ed';
const JOINT = '#3a3937';
const HANDLE = '#9da2a8';

const TREAD = 4;
/** How far the riser stands behind the front edge of its tread, and the closed side behind the end of the treads. */
const NOSING = 2.5;
const SIDE = 0.8;
/** How far the flights of a U stair reach into the landing, measured from its riser. */
const INTO = 3;
/** The blocks reach this far into the step below (see OVERLAP in catalog/stairs.ts): the tread goes on under the next riser. */
const UNDER_RISER = NOSING - 1 + 0.7;
/** Depth of the steel stringers below the inner corners of the steps, their thickness and their distance to the side. */
const STRINGER = 15;
const PLATE = 1.2;
const STRINGER_INSET = 1;

const steel = { finish: 'lacquer' } as const;
type Paint = Pick<Part, 'finish' | 'zone'>;
/** Fixed colors: sides, door and joints share one draw call. */
const paint: Paint = { finish: 'paint', zone: 'fixed' };
/** Sides and door in the surface the design chooses. */
const designed: Paint = { finish: 'paint', zone: 'body' };

type Point = readonly [number, number];
/** Direction in the plan: along the walk (`s` grows upwards on the stair) and across it. */
interface Frame { readonly along: Point; readonly across: Point }
interface Step {
  readonly part: Part;
  readonly frame: Frame;
  /** Front and back edge along the walk, both sides across it, and the height of the tread. */
  readonly s0: number; readonly s1: number; readonly t0: number; readonly t1: number; readonly top: number;
}
/** Steps in one direction and of one width: they share the closed side or the pair of stringers. */
type Flight = readonly Step[];

const bounds = ({ x, y, w, d }: Part) => ({ x0: x - w / 2, x1: x + w / 2, y0: y - d / 2, y1: y + d / 2 });

/** The steps in walking order with the direction they are climbed in: away from the edge they share with the step before. */
function climb(blocks: readonly Part[]): Step[] {
  const sorted = [...blocks].sort((a, b) => a.z + a.h - b.z - b.h);
  const towardsLower = (part: Part, lower: Part): Point => {
    const a = bounds(part), b = bounds(lower);
    const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), y = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    return x < y ? [Math.sign(lower.x - part.x), 0] : [0, Math.sign(lower.y - part.y)];
  };
  return sorted.map((part, i) => {
    // The first step is climbed like the second one
    const front = i ? towardsLower(part, sorted[i - 1]!) : sorted[1] ? towardsLower(sorted[1], part) : ([0, 1] as const);
    const { x0, x1, y0, y1 } = bounds(part);
    const frame: Frame = front[0] ? { along: [-front[0], 0], across: [0, 1] } : { along: [0, -front[1]], across: [1, 0] };
    const [low, high, t0, t1] = front[0] ? [x0, x1, y0, y1] : [y0, y1, x0, x1];
    const up = frame.along[0] + frame.along[1] > 0;
    return { part, frame, s0: up ? low : -high, s1: up ? high : -low, t0, t1, top: part.z + part.h };
  });
}

const sameDirection = (a: Step, b: Step): boolean =>
  Math.sign(a.frame.along[0]) === Math.sign(b.frame.along[0]) && Math.sign(a.frame.along[1]) === Math.sign(b.frame.along[1]);

const sameFlight = (a: Step, b: Step): boolean => sameDirection(a, b) && Math.abs(a.t0 - b.t0) < 0.5 && Math.abs(a.t1 - b.t1) < 0.5;

/** True when the stair turns by a quarter between the two steps (L stair). */
const quarterTurn = (a: Step, b: Step): boolean => Math.abs(a.frame.along[0]) !== Math.abs(b.frame.along[0]);

function flights(steps: readonly Step[]): Flight[] {
  const result: Step[][] = [];
  for (const step of steps) {
    const last = result[result.length - 1];
    if (last && sameFlight(last[0]!, step)) last.push(step);
    else result.push([step]);
  }
  return result;
}

/** Faces that lie inside a neighboring piece. Their edges would show as fine lines in the side both pieces share. */
interface Hidden {
  /** No faces across the walk at these s. */
  readonly ends?: readonly number[];
  /** The side at this t has a smaller outline. */
  readonly side?: { readonly t: number; readonly outline: readonly Point[] };
}

/** Plate or solid with the outline [s, height] between t0 and t1 across the walk; every face is flat. */
function extruded(outline: readonly Point[], t0: number, t1: number, { along, across }: Frame, { ends = [], side }: Hidden = {}): THREE.BufferGeometry {
  const pos: number[] = [], normals: number[] = [], uv: number[] = [];
  const world = (s: number, z: number, t: number) =>
    new THREE.Vector3(along[0] * s + across[0] * t, z, along[1] * s + across[1] * t).multiplyScalar(0.01);
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  const face = (corners: readonly { readonly p: THREE.Vector3; readonly u: number; readonly v: number }[], out: THREE.Vector3) => {
    const [a, b, c] = corners.map(({ p }) => p);
    const turned = ab.subVectors(b!, a!).cross(ac.subVectors(c!, a!)).dot(out) < 0;
    for (const { p, u, v } of turned ? [...corners].reverse() : corners) {
      pos.push(p.x, p.y, p.z);
      normals.push(out.x, out.y, out.z);
      uv.push(u * 0.01, v * 0.01);
    }
  };
  const flat = (corners: readonly Point[]) => corners.map(([s, z]) => new THREE.Vector2(s, z));
  const points = flat(outline);
  for (const t of [t0, t1]) {
    const shown = side?.t === t ? flat(side.outline) : points;
    const triangles = THREE.ShapeUtils.triangulateShape(shown, []);
    const out = new THREE.Vector3(across[0], 0, across[1]).multiplyScalar(t === t0 ? -1 : 1);
    for (const triangle of triangles) face(triangle.map((i) => ({ p: world(shown[i]!.x, shown[i]!.y, t), u: shown[i]!.x, v: shown[i]!.y })), out);
  }
  const turn = THREE.ShapeUtils.isClockWise(points) ? -1 : 1;
  let walked = 0;
  for (const [i, a] of points.entries()) {
    const b = points[(i + 1) % points.length]!;
    const length = a.distanceTo(b);
    if (length < 1e-6 || (a.x === b.x && ends.includes(a.x))) continue;
    const ds = (turn * (b.y - a.y)) / length, dz = (-turn * (b.x - a.x)) / length;
    const out = new THREE.Vector3(along[0] * ds, dz, along[1] * ds);
    const at = (p: THREE.Vector2, t: number, u: number) => ({ p: world(p.x, p.y, t), u, v: t });
    const [p, q, r, s] = [at(a, t0, walked), at(b, t0, walked + length), at(b, t1, walked + length), at(a, t1, walked)];
    face([p!, q!, r!], out);
    face([p!, r!, s!], out);
    walked += length;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geometry;
}

/** Box between s0..s1 along and t0..t1 across the walk. */
function board({ along, across }: Frame, s0: number, s1: number, t0: number, t1: number, z: number, h: number, color: string, radius: number, look: Partial<Part>): Part {
  const s = (s0 + s1) / 2, t = (t0 + t1) / 2;
  const [w, d] = along[0] ? [s1 - s0, t1 - t0] : [t1 - t0, s1 - s0];
  const x = along[0] * s + across[0] * t, y = along[1] * s + across[1] * t;
  return radius ? rbox(x, y, z, w, d, h, color, radius, look) : box(x, y, z, w, d, h, color, { ...look, sharp: true });
}

const solid = (outline: readonly Point[], step: Step, t0: number, t1: number, color: string, look: Partial<Part>, hidden?: Hidden): ModelPart => ({
  ...box(step.part.x, step.part.y, 0, step.part.w, step.part.d, step.top, color, look),
  mesh: () => extruded(outline, t0, t1, step.frame, hidden),
});

/** Oak tread with rounded edges; a landing is laid from several boards. */
function treads(steps: readonly Step[], thickness: number, fine: boolean): Part[] {
  return steps.flatMap((step, i) => {
    const { frame, s0, s1, t0, t1, top, part } = step;
    const next = steps[i + 1];
    const straight = !!next && sameDirection(step, next);
    const end = straight ? s1 + UNDER_RISER : s1;
    const look = { finish: 'wood' } as const;
    const boards = fine && s1 - s0 > 48 ? Math.round((s1 - s0) / 24) : 1;
    const wide = (end - s0) / boards;
    const result = Array.from({ length: boards }, (_, k) =>
      board(frame, s0 + k * wide, s0 + (k + 1) * wide, t0, t1, top - thickness, thickness, part.color, k ? 0.2 : 0.55, look));
    // Where the stair turns, the tread goes on under the riser of the next flight only
    if (next && !straight) result.push(board(next.frame, next.s0, next.s0 + 1 + UNDER_RISER, next.t0, next.t1, top - thickness, thickness - 0.06, part.color, 0, look));
    return result;
  });
}

/** Closed stair: risers and sides of a flight, down to the floor. */
function closedFlight(flight: Flight, before: Step | undefined, after: Step | undefined, look: Paint): ModelPart[] {
  const first = flight[0]!, last = flight[flight.length - 1]!;
  const riser = (step: Step) => step.s0 + NOSING;
  const width = (step: Step) => step.t1 - step.t0;
  const t0 = first.t0 + SIDE, t1 = first.t1 - SIDE;
  // The wide landing of a U stair: both flights reach INTO cm into it at the sides, its riser closes the middle
  const landing = !!before && width(first) > width(before) + 0.5;
  const start = riser(first) + (landing ? INTO : 0);
  const outline: Point[] = [[start, 0]];
  const ends: number[] = landing ? [start] : [];
  if (before && !landing) {
    // Reaches into the landing before it, so no light shines through the joint; in an L stair it stays under its nosing
    const from = first.s0 - (width(before) > width(first) + 0.5 && !quarterTurn(before, first) ? NOSING + INTO - 1 : SIDE + 0.5);
    ends.push(from);
    outline[0] = [from, 0];
    outline.push([from, before.top - TREAD], [start, before.top - TREAD]);
  }
  for (const [i, step] of flight.entries()) {
    const next = flight[i + 1];
    let end = next ? riser(next) : step.s1 - SIDE;
    if (!next && after && width(after) > width(last) + 0.5) ends.push((end = riser(after) + INTO + 1));
    outline.push([i ? riser(step) : start, step.top - TREAD], [end, step.top - TREAD]);
    if (!next) outline.push([end, 0]);
  }
  // Where an L stair turns, the next flight covers the side of the landing
  const turns = after && quarterTurn(last, after) ? after : undefined;
  const side = turns && {
    t: turns.part.x * last.frame.across[0] + turns.part.y * last.frame.across[1] < (last.t0 + last.t1) / 2 ? t0 : t1,
    // Everything before the riser of the landing
    outline: [...outline.slice(0, -3), [riser(last), 0]] satisfies Point[],
  };
  const body = solid(outline, first, t0, t1, PAINT, look, { ends, ...(side ? { side } : {}) });
  if (!landing) return [body];
  // Beside the lower flight the riser is only free above its last tread; the upper flight hides the whole end
  const front = (bottom: number, from: number, to: number) => solid(
    [[riser(first), bottom], [riser(first), first.top - TREAD], [start, first.top - TREAD], [start, bottom]],
    first, from, to, PAINT, look, { ends: [start] });
  const left = before!.t0 - first.t0 < first.t1 - before!.t1;
  return [body, front(0, t0 + 1, t1 - 1), left ? front(before!.top - TREAD, t0, t0 + 1) : front(before!.top - TREAD, t1 - 1, t1)];
}

/** Open stair: two steel plates with a straight lower edge that follow the steps, cross plates under the landings. */
function stringers(flight: Flight, before: Step | undefined, after: Step | undefined, thickness: number): ModelPart[] {
  const first = flight[0]!, last = flight[flight.length - 1]!;
  const front = (step: Step) => step.s0 + NOSING;
  const end = last.s1 - (after ? 0 : SIDE);
  const upper: Point[] = [], lower: Point[] = [];
  const under = (step: Step) => step.top - thickness;
  // Alone in its flight, a landing hangs level; other flights start one riser below their first step
  const alone = flight.length === 1 && !!before;
  lower.push([front(first), alone ? under(first) - STRINGER : (before ? before.top : 0) - thickness - STRINGER]);
  const usual = Math.min(...flight.map((step) => step.s1 - step.s0));
  for (const [i, step] of flight.entries()) {
    const next = flight[i + 1];
    const back = next ? front(next) : end;
    upper.push([front(step), under(step)], [back, under(step)]);
    if (step.s1 - step.s0 > usual * 1.5) lower.push([Math.min(front(step) + usual, back - 1), under(step) - STRINGER]);
    lower.push([back, under(step) - STRINGER]);
  }
  // The plates stand on the floor
  const grounded: Point[] = [];
  for (const [i, point] of lower.entries()) {
    const next = lower[i + 1];
    grounded.push([point[0], Math.max(0, point[1])]);
    if (next && point[1] < 0 && next[1] > 0) grounded.push([point[0] + ((next[0] - point[0]) * -point[1]) / (next[1] - point[1]), 0]);
  }
  const outline = [...upper, ...grounded.reverse()].filter((p, i, all) => i === 0 || Math.hypot(p[0] - all[i - 1]![0], p[1] - all[i - 1]![1]) > 0.01);
  const sides = [first.t0 + STRINGER_INSET, first.t1 - STRINGER_INSET - PLATE];
  const cross = (step: Step, s: number) =>
    board(step.frame, s, s + PLATE, step.t0 + STRINGER_INSET + 0.1, step.t1 - STRINGER_INSET - 0.1, under(step) - STRINGER + 0.1, STRINGER - 0.1, STEEL_COLOR, 0, steel);
  return [
    ...sides.map((t) => solid(outline, first, t, t + PLATE, STEEL_COLOR, steel)),
    ...flight.filter((step) => step.s1 - step.s0 > 48).flatMap((step) => [cross(step, front(step) + 0.1), cross(step, step.s1 - SIDE - PLATE - 0.1)]),
    ...(after ? [] : [cross(last, end - PLATE - 0.1)]),
    // Foot plates screwed to the floor
    ...(before ? [] : sides.map((t) => board(first.frame, front(first) + 0.5, front(first) + 13, t - 2.4, t + PLATE + 2.4, 0, 0.8, STEEL_COLOR, 0.2, steel))),
  ];
}

/** Paneled door of the cupboard under the stair, in the side of the first flight. */
function storageDoor(leaf: Part, handle: Part | undefined, look: Paint): Part[] {
  const out = Math.sign(leaf.x), side = leaf.x - out * 0.4;
  const at = (from: number, to: number, y: number, z: number, d: number, h: number, color: string, look: Partial<Part>, radius = 0): Part => {
    const x = side + out * ((from + to) / 2);
    return radius ? rbox(x, y, z, to - from, d, h, color, radius, look) : box(x, y, z, to - from, d, h, color, { ...look, sharp: true });
  };
  const { y, z, d, h } = leaf;
  const stile = 8.5, front = 0.3;
  const result = [
    at(-0.9, -0.6, y, z - 0.6, d + 1.4, h + 1.3, JOINT, paint),
    at(-0.7, -0.15, y, z, d, h, DOOR, look),
    ...[-1, 1].map((s) => at(-0.6, front, y + (s * (d - stile)) / 2, z, stile, h, DOOR, look, 0.2)),
    ...[0, h * 0.45, h - stile].map((up) => at(-0.6, front, y, z + up, d - 2 * stile + 0.4, stile, DOOR, look, 0.2)),
  ];
  if (handle) {
    const metal = { finish: 'metal' } as const, grip = handle.z + handle.h / 2, towardsHinge = Math.sign(y - handle.y);
    result.push(
      at(front, front + 0.6, handle.y, grip - 2.6, 5.2, 5.2, HANDLE, metal, 0.25),
      at(front + 0.4, front + 4.2, handle.y, grip - 0.7, 1.4, 1.4, HANDLE, metal, 0.3),
      at(front + 3.2, front + 4.6, handle.y + towardsHinge * 4.8, grip - 0.7, 11, 1.4, HANDLE, metal, 0.5),
      ...[0.14, 0.8].map((share) => cyl(side + out * 0.3, y + towardsHinge * (d / 2 + 0.3), z + h * share, 1.2, 1.2, 8, HANDLE, metal)),
    );
  }
  return result;
}

/** Spiral stair: wedges of oak on steel arms that are welded to sleeves around the pole. */
function spiral(blocks: readonly Part[], pole: Part): ModelPart[] {
  const post: Part = { ...pole, color: STEEL_COLOR, finish: 'lacquer' };
  return [
    post,
    cyl(pole.x, pole.y, 0, 30, 30, 1.2, STEEL_COLOR, steel),
    ...Array.from({ length: 6 }, (_, i) => cyl(pole.x + Math.cos((i / 3) * Math.PI) * 11.5, pole.y + Math.sin((i / 3) * Math.PI) * 11.5, 1.1, 2, 2, 1, HANDLE, { finish: 'metal' })),
    ...blocks.flatMap((step): ModelPart[] => {
      const { w, d, z, h, rotation = 0 } = step;
      const a = (rotation * Math.PI) / 180, outer = d / 2 + 0.3;
      const corner = (x: number, y: number, r = 0): Corner => ({ x: x / w, y: y / (2 * outer), r });
      // The outer edge follows the circle; `sagitta` is how far its ends lie inside it
      const sagitta = w - Math.sqrt(Math.max(0, w * w - outer * outer));
      const wedge = [corner(-w / 2 + 5, -6.5), corner(w / 2 - sagitta, -outer, 1.5), corner(w / 2 - sagitta / 4, -outer / 2), corner(w / 2, 0),
        corner(w / 2 - sagitta / 4, outer / 2), corner(w / 2 - sagitta, outer, 1.5), corner(-w / 2 + 5, 6.5)];
      const frame: Frame = { along: [Math.cos(a), Math.sin(a)], across: [-Math.sin(a), Math.cos(a)] };
      const arm: Point[] = [[pole.w / 2 - 1, z], [w * 0.9, z], [w * 0.9, z - 1.4], [pole.w / 2 - 1, z - 6]];
      return [
        { shape: 'prism', x: step.x, y: step.y, z, w, d: 2 * outer, h, color: step.color, finish: 'wood', rotation, corners: wedge },
        cyl(pole.x, pole.y, z - 6.4, pole.w + 2.6, pole.w + 2.6, h + 6.7, STEEL_COLOR, steel),
        { ...box(step.x, step.y, z - 6, w, 1.2, 6, STEEL_COLOR, steel), mesh: () => extruded(arm, -0.7, 0.7, frame) },
      ];
    }),
  ];
}

/**
 * The stair `id` (catalog or made to measure) for the visit. Its parts are already mirrored where the object is.
 * Treads and steel take their design from their finish and color (see zoneOf), the sides only with `paintedSides`.
 */
export function staircase(id: string, parts: readonly Part[], fine: boolean, paintedSides = false): ModelPart[] | undefined {
  if (!id.startsWith('stair-')) return;
  const look = paintedSides ? designed : paint;
  const door = parts.find((part) => part.shape === 'box' && part.color === STORAGE_DOOR_COLOR);
  const blocks = parts.filter((part) => part.shape === 'box' && part.finish === 'wood');
  const pole = parts.find((part) => part.shape === 'cylinder');
  if (pole) return spiral(blocks, pole);
  const steps = climb(blocks);
  const open = parts.some((part) => part.shape === 'prism' && part.color === STEEL_COLOR);
  // An open tread is as thick as its block, a thin lowest step not thicker than itself
  const thickness = open ? Math.min(5, ...steps.map((step) => step.top)) : TREAD;
  const all = flights(steps);
  return [
    ...treads(steps, thickness, fine),
    ...all.flatMap((flight, i): ModelPart[] => {
      const before = i ? all[i - 1]![all[i - 1]!.length - 1] : undefined, after = all[i + 1]?.[0];
      return open ? stringers(flight, before, after, thickness) : closedFlight(flight, before, after, look);
    }),
    ...(door ? storageDoor(door, parts.find((part) => part.shape === 'box' && part.finish === 'metal'), look) : []),
  ];
}
