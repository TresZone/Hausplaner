import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { StairPlanPoint, StairSideRailing, StairStep, StairwellRailing } from '../model/stairs';
import { HANDRAIL_HEIGHT, RAILING_HEIGHT, stepTopAt } from '../model/stairs';
import type { StairRailingStyle } from '../model/types';
import { pointInPolygon } from '../utils/geometry';
import { CM } from './meshBuilder';

/** Materials of the railing styles (from materials.ts). */
export interface RailingMaterials {
  readonly wood: THREE.Material;
  readonly white: THREE.Material;
  readonly steel: THREE.Material;
  /** Powder-coated steel in anthracite. */
  readonly dark: THREE.Material;
  readonly glass: THREE.Material;
}

/** Pieces of the railings, collected per material. */
export type RailingParts = Record<keyof RailingMaterials, THREE.BufferGeometry[]>;

type Style = Exclude<StairRailingStyle, 'none'>;

/** Largest gap between two bars of the wooden railing (cm, building codes ask for at most 12). */
const BAR_SPACING = 11;
/** How far glass panels reach below the line of the step edges (cm): more than one riser. */
export const GLASS_STAIR_DROP = 22;
/** How far glass panels around a stairwell reach below the floor (cm), over the edge of the slab. */
export const GLASS_EDGE_DROP = 18;

/** Largest distance between two posts of the steel railing (cm). */
const POST_SPACING = 100;

/**
 * Railings along the sides of stairs and around stairwells, in one of the styles:
 * - bars: oak handrail and newel posts, white square bars (classic),
 * - steel: anthracite steel, upright flat bars between two rails,
 * - rods: stainless steel posts, handrail and four horizontal rods following the slope,
 * - glass: clear glass panels with a stainless steel handrail.
 * Along a wall a side only gets a handrail. The visit passes `add` to build them in more detail (railingModels.ts). Lines run in plan cm; z is the height above the floor.
 */
export function buildRailings(runs: readonly RailingRun[], materials: RailingMaterials, add: typeof addRun = addRun): THREE.Group {
  const group = new THREE.Group();
  group.name = 'stair-railings';
  const parts: RailingParts = { wood: [], white: [], steel: [], dark: [], glass: [] };
  for (const run of runs) add(run, parts);
  for (const key of Object.keys(parts) as Array<keyof RailingMaterials>) {
    const geometries = parts[key];
    if (geometries.length === 0) continue;
    const merged = mergeGeometries(geometries);
    for (const geometry of geometries) geometry.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, materials[key]);
    mesh.name = `stair-railing-${key}`;
    mesh.castShadow = key !== 'glass';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** One continuous railing: a line of points (plan cm, z = height of the step edges / floor in cm). */
export interface RailingRun {
  readonly style: Style;
  readonly kind: 'railing' | 'wall';
  readonly points: readonly StairPlanPoint[];
  /** Stairwell railings stand on the floor and are a little higher than on the stair. */
  readonly height?: number;
  /**
   * Steps under a stair railing: bars and posts stand on the step below them. The line runs along the
   * step edges, so between two edges it lies above the tread (the rear bar of a step would float).
   */
  readonly steps?: readonly StairStep[];
  /** Color of the wood where it follows the treads (the usual oak otherwise). */
  readonly wood?: string;
}

/** Stair sides and stairwell edges (not the plain "none" ones) as railing runs. */
export function railingRuns(sides: readonly StairSideRailing[], stairwell: readonly StairwellRailing[]): RailingRun[] {
  const runs: RailingRun[] = sides.map((side) => ({ style: side.style, kind: side.kind, points: side.points, steps: side.steps, ...(side.wood ? { wood: side.wood } : {}) }));
  for (const { segment, style, base = 0, wood } of stairwell) {
    if (style === 'none') continue;
    const [a, b] = segment;
    runs.push({ style, kind: 'railing', points: [{ ...a, z: base }, { ...b, z: base }], height: RAILING_HEIGHT, ...(wood ? { wood } : {}) });
  }
  return runs;
}

/**
 * Lower edge of a glass panel at a point of the line. The panels are fixed to the side of the stair (or of the
 * stairwell's edge) and reach below the line of the step edges, so they cover the steps' side instead of floating
 * above the treads. On a stair they stop at the floor; around a stairwell they cover the edge of the floor slab.
 */
export const glassBottom = (run: RailingRun, p: StairPlanPoint): number => (run.steps ? Math.max(-GLASS_STAIR_DROP, 1 - p.z) : -GLASS_EDGE_DROP);

/** One flat stretch of glass; `stands`: on a landing instead of beside the steps. */
export interface GlassStretch { readonly a: StairPlanPoint; readonly b: StairPlanPoint; readonly stands: boolean }

/**
 * The stretches of the line that get glass. At an inner corner of the stair the line crosses the corner of the
 * landing: the panels end before it, so no step goes through the glass.
 */
export function glassStretches(points: readonly StairPlanPoint[], steps: readonly StairStep[] = []): GlassStretch[] {
  return points.slice(1).flatMap((b, i): GlassStretch[] => {
    const a = points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1) return [];
    const at = (cm: number): StairPlanPoint => {
      const t = cm / length;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
    };
    const crossed = (cm: number) => steps.some((step) => pointInPolygon(at(cm), step.polygon));
    let from = 0, to = length;
    while (from < to && crossed(from)) from += 0.5;
    while (to > from && crossed(to)) to -= 0.5;
    if (from >= to) return Math.abs(b.z - a.z) < 0.1 ? [{ a, b, stands: true }] : [{ a, b, stands: false }];
    if (from > 0) from += 1;
    if (to < length) to -= 1;
    return to - from < 1 ? [] : [{ a: at(from), b: at(to), stands: false }];
  });
}

function addRun(run: RailingRun, parts: RailingParts): void {
  const height = run.height ?? HANDRAIL_HEIGHT;
  const points = run.points;
  if (points.length < 2) return;
  // The handrail matches the railing: wood with the wooden bars, stainless steel otherwise (also along a
  // wall, so both sides of the stair look alike)
  const handrailMaterial = run.style === 'bars' ? 'wood' : run.style === 'steel' ? 'dark' : 'steel';
  // Handrail on top (the wall handrail is slimmer)
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (run.kind === 'wall') parts[handrailMaterial].push(sloped(a, b, height - 4.5, height, run.style === 'bars' ? 5 : 4));
    else if (run.style === 'bars') parts.wood.push(sloped(a, b, height - 5, height, 6));
    else if (run.style === 'steel') parts.dark.push(sloped(a, b, height - 1.5, height, 5), sloped(a, b, height - 5, height - 1.5, 1.2));
    else parts.steel.push(sloped(a, b, height - 4.5, height, 4.5));
  }
  if (run.kind === 'wall') {
    // Brackets that hold the handrail (towards the wall is not known here: short stubs below it)
    for (const p of spaced(points, POST_SPACING)) parts[run.style === 'steel' ? 'dark' : 'steel'].push(post(p, height - 9, height - 4, 1.5));
    return;
  }
  // Bottom of a bar or post standing at p, relative to the line: the step under it, or the line itself
  const foot = (p: StairPlanPoint) => (run.steps ? stepTopAt(run.steps, p, p.z) - p.z : 0);
  switch (run.style) {
    case 'bars': {
      for (const p of [points[0]!, points[points.length - 1]!]) parts.wood.push(post(p, foot(p), height + 8, 9));
      for (const p of spaced(points, BAR_SPACING, true)) parts.white.push(post(p, foot(p), height - 5, 2.2));
      break;
    }
    case 'steel': {
      for (const p of spaced(points, POST_SPACING)) parts.dark.push(post(p, foot(p), height - 1.5, 3.6));
      for (const p of spaced(points, BAR_SPACING, true)) parts.dark.push(post(p, run.steps ? foot(p) : 7, height - 5, 1.2));
      if (!run.steps) for (let i = 0; i + 1 < points.length; i++) parts.dark.push(sloped(points[i]!, points[i + 1]!, 7, 10, 1.2));
      break;
    }
    case 'rods': {
      for (const p of spaced(points, POST_SPACING)) parts.steel.push(post(p, foot(p), height - 4.5, 4));
      for (let i = 0; i + 1 < points.length; i++) {
        for (const level of [0.2, 0.4, 0.6, 0.8]) {
          parts.steel.push(sloped(points[i]!, points[i + 1]!, height * level - 0.6, height * level + 0.6, 1.2));
        }
      }
      break;
    }
    case 'glass': {
      const bottom = (p: StairPlanPoint) => glassBottom(run, p);
      for (const { a, b, stands } of glassStretches(points, run.steps)) parts.glass.push(sloped(a, b, stands ? 1 : [bottom(a), bottom(b)], height - 6, 1.2));
      // Steel clamps holding the panels at their lower edge
      for (const p of spaced(points, POST_SPACING)) parts.steel.push(post(p, bottom(p) + 3, bottom(p) + 11, 3));
      break;
    }
  }
}

/**
 * Points along the line at most `spacing` cm apart (measured in the plan), always including the corners.
 * `inner` leaves out the ends (where newel posts stand).
 */
function spaced(points: readonly StairPlanPoint[], spacing: number, inner = false): StairPlanPoint[] {
  const result: StairPlanPoint[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const count = Math.max(1, Math.ceil(length / spacing));
    for (let k = 0; k < count; k++) {
      if (inner && i === 0 && k === 0) continue;
      const t = k / count;
      result.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  if (!inner) result.push(points[points.length - 1]!);
  return result;
}

/** Upright square post of `size` cm from `bottom` to `top` cm above the point. */
function post(p: StairPlanPoint, bottom: number, top: number, size: number): THREE.BufferGeometry {
  // Sloped rails and posts use metres for the grain, along the length of the piece.
  const geometry = new THREE.BoxGeometry(size * CM, (top - bottom) * CM, size * CM).toNonIndexed();
  const uv = geometry.getAttribute('uv');
  for (let i=0;i<uv.count;i++) uv.setXY(i, uv.getX(i)*size*CM, uv.getY(i)*(top-bottom)*CM);
  geometry.translate(p.x * CM, (p.z + (bottom + top) / 2) * CM, p.y * CM);
  return geometry;
}

/**
 * Bar along a (sloped) line from a to b: its cross-section stays upright, from `bottom` to `top` cm above
 * the line, `thickness` cm across. The ends reach half the thickness further, so corners close. `bottom` may
 * differ at the two ends ([at a, at b]), e.g. for a glass panel that stops at the floor.
 */
export function sloped(
  a: StairPlanPoint,
  b: StairPlanPoint,
  bottom: number | readonly [number, number],
  top: number,
  thickness: number,
): THREE.BufferGeometry {
  const [bottomA, bottomB] = typeof bottom === 'number' ? [bottom, bottom] : bottom;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const extend = thickness / 2;
  const slope = (b.z - a.z) / length;
  const start = { x: a.x - ux * extend, y: a.y - uy * extend, z: a.z - slope * extend };
  const end = { x: b.x + ux * extend, y: b.y + uy * extend, z: b.z + slope * extend };
  const nx = -uy * (thickness / 2);
  const ny = ux * (thickness / 2);
  // 8 corners: start/end × left/right × bottom/top
  const corner = (p: { x: number; y: number; z: number }, side: number, level: number) =>
    [(p.x + nx * side) * CM, (p.z + level) * CM, (p.y + ny * side) * CM] as const;
  const c = [
    corner(start, -1, bottomA), corner(start, 1, bottomA), corner(start, 1, top), corner(start, -1, top),
    corner(end, -1, bottomB), corner(end, 1, bottomB), corner(end, 1, top), corner(end, -1, top),
  ];
  // Quads (each as two triangles), counter-clockwise seen from outside, so their front faces point
  // outwards. Plan y becomes world z, which mirrors the plan: the order is the reverse of the plan view.
  const faces = [
    [0, 1, 2, 3], // start
    [4, 7, 6, 5], // end
    [0, 4, 5, 1], // bottom
    [3, 2, 6, 7], // top
    [0, 3, 7, 4], // left
    [1, 5, 6, 2], // right
  ];
  const positions: number[] = [], uv: number[] = [];
  const span = (length + thickness) * Math.hypot(1, slope) * CM;
  for (const [face, [p, q, r, s]] of faces.entries()) {
    for (const index of [p, q, r, p, r, s]) {
      positions.push(...c[index!]!);
      const end = index! >= 4;
      const corner = index! % 4;
      const across = (corner === 1 || corner === 2) ? thickness * CM : 0;
      const rise = corner > 1 ? (top - (end ? bottomB : bottomA))*CM : 0;
      if (face < 2) uv.push(across, rise);
      else uv.push(face < 4 ? across : rise, end ? span : 0);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}
