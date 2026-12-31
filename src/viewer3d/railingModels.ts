import * as THREE from 'three';
import { HANDRAIL_HEIGHT, type StairPlanPoint, type StairStep, stepTopAt } from '../model/stairs';
import { pointInPolygon } from '../utils/geometry';
import { CM } from './meshBuilder';
import { pipe } from './profiles';
import { glassBottom, glassStretches, type RailingParts, type RailingRun, sloped } from './railings';

/**
 * Railings of the realistic visit: rounded handrails that run around corners in one piece, chamfered newel posts
 * with a cap, round stainless steel posts on base plates, glass in single panels with point holders and brackets
 * that reach the wall. They follow the same lines as the plain ones in railings.ts (plan cm, z = height).
 */

const BAR_SPACING = 11;
const POST_SPACING = 100;
/** Radius of tubes made of stainless steel (handrail and posts). */
const TUBE = 2.1;

/** Point of a cross-section: across the walk, up, and the direction it faces. */
interface Edge { readonly across: number; readonly up: number; readonly na: number; readonly nu: number }
/** Place on a railing line with the walking direction there (unit vector in the plan). */
interface Station { readonly p: StairPlanPoint; readonly ux: number; readonly uy: number }

const round = (radius: number, up: number, sides: number): Edge[] =>
  Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2;
    return { across: Math.cos(a) * radius, up: up + Math.sin(a) * radius, na: Math.cos(a), nu: Math.sin(a) };
  });

/** Rectangle between `bottom` and `top` with rounded edges; the upper ones may be rounder, as they lie in the hand. */
function rounded(width: number, bottom: number, top: number, upper: number, lower: number, steps: number): Edge[] {
  const result: Edge[] = [];
  for (const [right, high, r, from] of [[1, 1, upper, 0], [-1, 1, upper, 1], [-1, -1, lower, 2], [1, -1, lower, 3]] as const) {
    const across = right * (width / 2 - r), up = high > 0 ? top - r : bottom + r;
    for (let i = 0; i <= steps; i++) {
      const a = ((from + i / steps) * Math.PI) / 2;
      result.push({ across: across + Math.cos(a) * r, up: up + Math.sin(a) * r, na: Math.cos(a), nu: Math.sin(a) });
    }
  }
  return result;
}

/** Collects triangles and turns each of them to the side its normals point to. */
class Faces {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];

  /** `corners`: position (cm: plan x, plan y, height), normal in the same axes and texture place (cm). */
  add(...corners: ReadonlyArray<readonly [readonly number[], readonly number[], readonly number[]]>): void {
    const [a, b, c] = corners.map(([p]) => p) as [number[], number[], number[]];
    const e = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!], f = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const face = [e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!];
    if (Math.hypot(...face) < 1e-9) return;
    const facing = corners.reduce((sum, [, n]) => sum + n[0]! * face[0]! + n[1]! * face[1]! + n[2]! * face[2]!, 0);
    // Plan y becomes world z, which mirrors the turning direction
    for (const [p, n, t] of facing > 0 ? [...corners].reverse() : corners) {
      const length = Math.hypot(...n) || 1;
      this.pos.push(p[0]! * CM, p[2]! * CM, p[1]! * CM);
      this.nor.push(n[0]! / length, n[2]! / length, n[1]! / length);
      this.uv.push(t[0]! * CM, t[1]! * CM);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

type Corner = readonly [readonly number[], readonly number[], readonly number[]];
const quad = (faces: Faces, a: Corner, b: Corner, c: Corner, d: Corner) => {
  faces.add(a, b, c);
  faces.add(a, c, d);
};

/** Below this angle between two pieces (its cosine) the rail bends smoothly, e.g. along a spiral stair. */
const SMOOTH = 0.9;

/**
 * A rail with the cross-section `profile` along a line, mitred at every corner. Its section stays upright, so the
 * heights are the same as those of the plain rail. The ends reach `extend` cm further and are chamfered.
 */
export function rail(line: readonly StairPlanPoint[], profile: readonly Edge[], extend = 0): THREE.BufferGeometry {
  const points = line.filter((p, i) => i === 0 || Math.hypot(p.x - line[i - 1]!.x, p.y - line[i - 1]!.y) > 0.01);
  const faces = new Faces();
  const pieces = points.slice(1).map((b, i) => {
    const a = points[i]!, length = Math.hypot(b.x - a.x, b.y - a.y);
    return { a, b, length, ux: (b.x - a.x) / length, uy: (b.y - a.y) / length, slope: (b.z - a.z) / length };
  });
  if (!pieces.length) return faces.geometry();
  type Piece = (typeof pieces)[number];
  /** Side direction, slope and position of the section between two pieces. */
  const joint = (p: StairPlanPoint, before: Piece | undefined, after: Piece | undefined, own: Piece) => {
    const u = before && after ? { x: before.ux + after.ux, y: before.uy + after.uy } : { x: own.ux, y: own.uy };
    const l = Math.hypot(u.x, u.y);
    const ux = l > 0.2 ? u.x / l : own.ux, uy = l > 0.2 ? u.y / l : own.uy;
    const wider = 1 / Math.max(0.5, ux * own.ux + uy * own.uy);
    const dot = before && after ? (before.ux * after.ux + before.uy * after.uy + before.slope * after.slope) / (Math.hypot(1, before.slope) * Math.hypot(1, after.slope)) : 1;
    const smooth = !!before && !!after && dot > SMOOTH;
    return { p, mx: -uy * wider, my: ux * wider, look: smooth ? { ux, uy, slope: (before.slope + after.slope) / 2 } : own };
  };
  type Section = ReturnType<typeof joint>;
  const place = ({ p, mx, my }: Section, e: { across: number; up: number }) => [p.x + mx * e.across, p.y + my * e.across, p.z + e.up];
  const facing = ({ look: { ux, uy, slope } }: Section, e: Edge, along = 0) => {
    const forward = -e.nu * slope + along;
    return [-uy * e.na + ux * forward, ux * e.na + uy * forward, e.nu + along * slope];
  };
  const middle = { across: 0, up: profile.reduce((sum, e) => sum + e.up, 0) / profile.length };
  const bevel = Math.min(0.6, ...profile.map((e) => Math.hypot(e.across, e.up - middle.up) * 0.4));
  const inner = profile.map((e): Edge => {
    const size = Math.hypot(e.across, e.up - middle.up);
    const share = (size - bevel) / size;
    return { ...e, across: e.across * share, up: middle.up + (e.up - middle.up) * share };
  });
  const around = profile.map(() => 0);
  for (let j = 1; j < profile.length; j++) around[j] = around[j - 1]! + Math.hypot(profile[j]!.across - profile[j - 1]!.across, profile[j]!.up - profile[j - 1]!.up);
  const girth = around[around.length - 1]! + Math.hypot(profile[0]!.across - profile[profile.length - 1]!.across, profile[0]!.up - profile[profile.length - 1]!.up);
  const walk = (from: Section, to: Section, start: number, end: number, first = profile, second = profile, tilt = 0) => {
    for (let j = 0; j < profile.length; j++) {
      const k = (j + 1) % profile.length, u0 = around[j]!, u1 = k ? around[k]! : girth;
      quad(faces,
        [place(from, first[j]!), facing(from, profile[j]!, tilt), [u0, start]], [place(from, first[k]!), facing(from, profile[k]!, tilt), [u1, start]],
        [place(to, second[k]!), facing(to, profile[k]!, tilt), [u1, end]], [place(to, second[j]!), facing(to, profile[j]!, tilt), [u0, end]]);
    }
  };
  const move = ({ p, ...rest }: Section, own: Piece, by: number): Section => ({ ...rest, p: { x: p.x + own.ux * by, y: p.y + own.uy * by, z: p.z + own.slope * by } });
  let along = 0;
  for (const [i, piece] of pieces.entries()) {
    const before = pieces[i - 1], after = pieces[i + 1];
    let from = joint(piece.a, before, before && piece, piece), to = joint(piece.b, after && piece, after, piece);
    if (!before) from = move(from, piece, -extend);
    if (!after) to = move(to, piece, extend);
    const end = along + Math.hypot(to.p.x - from.p.x, to.p.y - from.p.y, to.p.z - from.p.z);
    walk(from, to, along, end);
    for (const [section, side, open] of [[from, -1, !before], [to, 1, !after]] as const) {
      if (!open) continue;
      const tip = move(section, piece, side * bevel);
      walk(section, tip, 0, bevel, profile, inner, side);
      const out = [side * piece.ux, side * piece.uy, side * piece.slope];
      for (let j = 0; j < profile.length; j++) {
        const [e, f] = [inner[j]!, inner[(j + 1) % profile.length]!];
        faces.add([place(tip, middle), out, [0, middle.up]], [place(tip, e), out, [e.across, e.up]], [place(tip, f), out, [f.across, f.up]]);
      }
    }
    along = end;
  }
  return faces.geometry();
}

/** Upright piece turned into the walking direction, built from sections [height above the line, half width]. */
function upright({ p, ux, uy }: Station, sections: ReadonlyArray<readonly [number, number]>, outline: (half: number) => Edge[]): THREE.BufferGeometry {
  const faces = new Faces();
  const rings = sections.map(([z, half]) => ({ z, half, ring: outline(half) }));
  const place = (e: Edge, z: number) => [p.x - uy * e.across + ux * e.up, p.y + ux * e.across + uy * e.up, p.z + z];
  const facing = (e: Edge, rise: number) => [-uy * e.na + ux * e.nu, ux * e.na + uy * e.nu, rise];
  for (const [i, upper] of rings.entries()) {
    const lower = rings[i - 1];
    const count = upper.ring.length;
    if (!lower) continue;
    const dz = upper.z - lower.z;
    // Steps in or out are flat rings
    const rise = Math.abs(dz) < 1e-6 ? 1e6 * Math.sign(lower.half - upper.half) : (lower.half - upper.half) / dz;
    let turn = 0;
    for (let j = 0; j < count; j++) {
      const a = lower.ring[j]!, b = lower.ring[(j + 1) % count]!, c = upper.ring[(j + 1) % count]!, d = upper.ring[j]!;
      const next = turn + Math.hypot(b.across - a.across, b.up - a.up);
      quad(faces, [place(a, lower.z), facing(a, rise), [turn, lower.z]], [place(b, lower.z), facing(b, rise), [next, lower.z]],
        [place(c, upper.z), facing(c, rise), [next, upper.z]], [place(d, upper.z), facing(d, rise), [turn, upper.z]]);
      turn = next;
    }
  }
  const { ring, z } = rings[rings.length - 1]!;
  for (let j = 1; j + 1 < ring.length; j++) {
    faces.add(...[ring[0]!, ring[j]!, ring[j + 1]!].map((e): Corner => [place(e, z), [0, 0, 1], [e.across, e.up]]));
  }
  return faces.geometry();
}

/** Square with chamfered or rounded edges. */
const square = (edge: number, steps: number) => (half: number) => rounded(2 * half, -half, half, edge, edge, steps);
/** Square with sharp edges: thin bars, where a rounding would be smaller than a pixel. */
const plain = (half: number): Edge[] =>
  ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const).flatMap(([na, nu]) => [
    { across: half * (na + nu), up: half * (nu - na), na, nu },
    { across: half * (na - nu), up: half * (nu + na), na, nu },
  ]);
const circle = (sides: number) => (half: number) => round(half, 0, sides);

/** The line without its first and last `by` cm, so posts stand on the stair instead of half beside it. */
export function shortened(points: readonly StairPlanPoint[], by: number): StairPlanPoint[] {
  const result = [...points];
  const cut = (at: 0 | -1) => {
    const [a, b] = at === 0 ? [result[0]!, result[1]!] : [result[result.length - 1]!, result[result.length - 2]!];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const t = Math.min(by / length, 0.4);
    result[at === 0 ? 0 : result.length - 1] = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
  };
  cut(0);
  cut(-1);
  return result;
}

/** Places along the line at most `spacing` cm apart with every corner; `inner` leaves out both ends. */
function stations(points: readonly StairPlanPoint[], spacing: number, inner = false): Station[] {
  const result: Station[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!, b = points[i + 1]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.01) continue;
    const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
    const count = Math.max(1, Math.ceil(length / spacing));
    for (let k = i ? 0 : inner ? 1 : 0; k <= count; k++) {
      // A corner belongs to the piece after it
      if (k === count && (inner || i + 2 < points.length)) continue;
      const t = k / count;
      result.push({ p: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }, ux, uy });
    }
  }
  return result;
}

/** Corners sharper than this (cosine of the turn) get a post of their own; the pieces of a round opening do not. */
const SHARP = 0.8;

/** Posts at both ends and at every sharp corner, evenly spread in between, also around a curve. */
function postPlaces(points: readonly StairPlanPoint[], spacing: number): Station[] {
  const corners = stations(points, Infinity);
  const result: Station[] = [];
  let piece: Station[] = [];
  const spread = () => {
    const at: number[] = [0];
    for (let i = 1; i < piece.length; i++) at.push(at[i - 1]! + Math.hypot(piece[i]!.p.x - piece[i - 1]!.p.x, piece[i]!.p.y - piece[i - 1]!.p.y));
    const length = at[at.length - 1]!, count = Math.max(1, Math.ceil(length / spacing));
    for (let k = result.length ? 1 : 0; k <= count; k++) {
      const goal = (length * k) / count;
      const i = Math.max(0, at.findIndex((d) => d >= goal - 1e-6) - 1);
      const a = piece[i]!, b = piece[i + 1]!, t = (goal - at[i]!) / (at[i + 1]! - at[i]!);
      result.push({ ...a, p: { x: a.p.x + (b.p.x - a.p.x) * t, y: a.p.y + (b.p.y - a.p.y) * t, z: a.p.z + (b.p.z - a.p.z) * t } });
    }
  };
  for (const [i, corner] of corners.entries()) {
    piece.push(corner);
    const before = corners[i - 1], last = i === corners.length - 1;
    if (!before || (!last && before.ux * corner.ux + before.uy * corner.uy > SHARP)) continue;
    spread();
    piece = [corner];
  }
  return result;
}

/** Railings around an opening or a balcony come as single edges: joins those that meet into one line. */
export function joinRuns(runs: readonly RailingRun[]): RailingRun[] {
  const result: RailingRun[] = [];
  const meet = (p: StairPlanPoint, q: StairPlanPoint) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 0.5;
  for (const run of runs) {
    let points = [...run.points];
    if (!run.steps && run.kind === 'railing') {
      for (let i = result.length - 1; i >= 0; i--) {
        const other = result[i]!;
        if (other.steps || other.kind !== 'railing' || other.style !== run.style || other.height !== run.height || other.wood !== run.wood) continue;
        const theirs = other.points;
        const first = points[0]!, last = points[points.length - 1]!, start = theirs[0]!, end = theirs[theirs.length - 1]!;
        if (meet(end, first)) points = [...theirs, ...points.slice(1)];
        else if (meet(start, last)) points = [...points, ...theirs.slice(1)];
        else if (meet(end, last)) points = [...theirs, ...points.reverse().slice(1)];
        else if (meet(start, first)) points = [...points.reverse(), ...theirs.slice(1)];
        else continue;
        result.splice(i, 1);
        i = result.length;
      }
    }
    result.push({ ...run, points });
  }
  return result;
}

/** Disc through a glass panel that holds it, across the walk. It reaches `to` cm to the side where the steps end. */
function holder({ p, ux, uy }: Station, up: number, sides: number, to = 0): THREE.BufferGeometry {
  const outside = 1.8, inner = Math.max(outside, Math.abs(to));
  const g = new THREE.CylinderGeometry(2.4 * CM, 2.4 * CM, (outside + inner) * CM, sides).toNonIndexed();
  g.rotateX(Math.PI / 2).translate(0, 0, ((Math.sign(to) * (inner - outside)) / 2) * CM).rotateY(-Math.atan2(uy, ux));
  return g.translate(p.x * CM, (p.z + up) * CM, p.y * CM);
}

/** Where a holder near `at` meets the end of a tread: close to its front edge, where the glass reaches down far enough. */
function treadBeside(treads: readonly StairStep[], between: (cm: number) => Station, at: number, length: number) {
  for (let off = 0; off < 30; off++) for (const cm of [at + off, at - off]) {
    if (cm < 4 || cm > length - 4) continue;
    const station = between(cm), { p, ux, uy } = station;
    for (const side of [1, -1]) {
      const beside = { x: p.x - uy * side * 8, y: p.y + ux * side * 8 };
      const top = Math.max(...treads.filter((step) => pointInPolygon(beside, step.polygon)).map((step) => step.top));
      const up = top - p.z;
      if (up <= 0.1 && up > -9) return { station, up: up - 2.5, side };
    }
  }
}

/** Adds one railing (see buildRailings). `fine`: rounder pieces, for PCs. */
export function detailedRun(run: RailingRun, parts: RailingParts, fine: boolean): void {
  const height = run.height ?? HANDRAIL_HEIGHT;
  if (run.points.length < 2) return;
  const sides = fine ? 16 : 8, steps = fine ? 4 : 2;
  const { style, steps: treads } = run;
  const foot = (p: StairPlanPoint) => (treads ? stepTopAt(treads, p, p.z) - p.z : 0);
  const metal = style === 'steel' ? parts.dark : parts.steel;
  const tube = round(TUBE, height - TUBE, sides);

  if (run.kind === 'wall') {
    const profile = style === 'bars' ? rounded(5, height - 4.5, height, 1.9, 1.2, steps) : style === 'steel' ? rounded(4, height - 2, height, 0.7, 0.7, steps) : tube;
    (style === 'bars' ? parts.wood : metal).push(rail(run.points, profile, 1.5));
    for (const { p, ux, uy } of stations(shortened(run.points, 18), POST_SPACING)) {
      // The wall is on the side without steps
      const beside = (by: number) => ({ x: p.x - uy * by, y: p.y + ux * by });
      const out = treads?.some((step) => pointInPolygon(beside(12), step.polygon)) ? -1 : 1;
      const at = (by: number, up: number) => [beside(out * by).x, beside(out * by).y, p.z + height + up] as const;
      metal.push(pipe([at(0, -2), at(0, -5.5), at(1.6, -7.6), at(5, -8), at(13, -8)], 0.7, fine).toNonIndexed());
    }
    return;
  }

  const wooden = style === 'bars';
  // On a stair the first and last post stand on their step
  const line = treads ? shortened(run.points, wooden ? 5 : 4.5) : run.points;
  const posts = postPlaces(line, wooden ? Infinity : POST_SPACING);
  const reach = treads ? 3.5 : TUBE;
  /** Base plate of a metal post; around an opening the post stands right at the edge, where it has none. */
  const plate = (f: number, sections: ReadonlyArray<readonly [number, number]>) => (treads ? sections.map(([z, half]) => [f + z, half] as const) : []);
  switch (style) {
    case 'bars': {
      parts.wood.push(rail(line, rounded(6, height - 5, height, 2.3, 1.2, steps)));
      const body = square(0.7, fine ? 2 : 1);
      for (const station of posts) {
        const top = height + 8;
        parts.wood.push(upright(station, [
          [foot(station.p), 4.5], [top - 3.4, 4.5], [top - 3.4, 3.9], [top - 2.6, 3.9], [top - 2.6, 5.3], [top - 1.1, 5.3], [top, 3.6],
        ], body));
      }
      for (const station of stations(line, BAR_SPACING, true)) parts.white.push(upright(station, [[foot(station.p), 1.1], [height - 3.5, 1.1]], plain));
      break;
    }
    case 'steel': {
      parts.dark.push(rail(line, rounded(5, height - 1.5, height, 0.5, 0.5, 1), reach), rail(line, rounded(1.2, height - 5, height - 1.4, 0.1, 0.1, 1)));
      for (const station of posts) {
        const f = foot(station.p);
        parts.dark.push(upright(station, [...plate(f, [[0, 4], [0.8, 4]]), [f + (treads ? 0.8 : 0), 1.8], [height - 1.4, 1.8]], square(0.35, 1)));
      }
      const free = ({ p }: Station) => posts.every((post) => Math.hypot(post.p.x - p.x, post.p.y - p.y) > 4);
      for (const station of stations(line, BAR_SPACING, true).filter(free)) parts.dark.push(upright(station, [[treads ? foot(station.p) : 7, 0.6], [height - 4, 0.6]], plain));
      if (!treads) parts.dark.push(rail(line, rounded(1.2, 7, 10, 0.1, 0.1, 1)));
      break;
    }
    case 'rods': {
      parts.steel.push(rail(line, tube, reach));
      for (const station of posts) {
        const f = foot(station.p);
        parts.steel.push(upright(station, [...plate(f, [[0, 4], [0.5, 4], [0.8, 3.7]]), [f + (treads ? 0.8 : 0), TUBE], [height - 8.6, TUBE], [height - 8, 1.6], [height - 8, 0.7], [height - 3, 0.7]], circle(sides)));
      }
      const rod = fine ? 8 : 6;
      for (const level of [0.2, 0.4, 0.6, 0.8]) parts.steel.push(rail(line, round(0.6, height * level, rod), 2.8));
      break;
    }
    case 'glass': {
      parts.steel.push(rail(line, tube, reach));
      // Glass is flat: a panel ends at every corner, also of a round opening
      for (const stretch of glassStretches(line, treads)) {
        const edges = stations([stretch.a, stretch.b], POST_SPACING);
        for (let i = 0; i + 1 < edges.length; i++) {
        const a = edges[i]!.p, b = edges[i + 1]!.p;
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length < 1) continue;
        const between = (cm: number): Station => {
          const t = cm / length;
          return { p: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }, ux: (b.x - a.x) / length, uy: (b.y - a.y) / length };
        };
        const gap = Math.min(1.1, length * 0.1);
        const from = between(gap).p, to = between(length - gap).p;
        parts.glass.push(sloped(from, to, stretch.stands ? 1 : [glassBottom(run, from), glassBottom(run, to)], height - 3, 1.2));
        for (const at of length > 45 ? [12, length - 12] : [length / 2]) {
          const station = between(at);
          const fixed = treads && !stretch.stands ? treadBeside(treads, between, at, length) : undefined;
          if (fixed) parts.steel.push(holder(fixed.station, fixed.up, sides, fixed.side * 3));
          else parts.steel.push(holder(station, (stretch.stands ? 1 : glassBottom(run, station.p)) + 6, sides));
        }
       }
      }
      break;
    }
  }
}
