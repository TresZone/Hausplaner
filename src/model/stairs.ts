import { stairWood } from '../catalog/design';
import { objectItem } from '../catalog/objectItem';
import { localToPlan } from '../catalog/placement';
import type { CatalogItem, Part, StairRailPoint } from '../catalog/types';
import type { Floor, PlacedObject, Project, StairRailingStyle } from './types';
import type { Vec2 } from '../utils/vec2';
import { pointInPolygon, projectOnSegment } from '../utils/geometry';
import { besideGlass } from './glassStairs';
import { computeWallOutlines } from './wallOutlines';

/** Clear height (cm) needed above a step: where there is that much, the floor above stays closed. */
export const STAIR_HEADROOM = 200;

/** True for stairs from the catalog (category "Treppen"). */
export const isStair = (object: PlacedObject): boolean => objectItem(object).stair !== undefined;

/**
 * Holes that the stairs of `floor` cut into its ceiling and into the floor above (plan cm).
 * Each hole is convex; an L-shaped stairwell consists of two holes. Like in a real house the hole is only
 * as long as the headroom needs: above the lowest steps the floor above stays closed.
 */
export function stairCutouts(floor: Floor | undefined): Vec2[][] {
  if (!floor) return [];
  const holes: Vec2[][] = [];
  for (const object of floor.objects) {
    const item = objectItem(object);
    if (!item.stair) continue;
    for (const hole of stairHolesLocal(object, item, floor)) holes.push(hole.map((point) => localToPlan(object, point)));
  }
  return holes;
}

/** Underside of the ceiling of `floor` (cm above its floor): the highest wall, or the floor height. */
export function ceilingUnderside(floor: Floor): number {
  const walls = floor.walls.reduce((max, wall) => Math.max(max, wall.height), 0);
  return walls > 0 ? walls : floor.height;
}

/**
 * The stairwell of one stair in local item coordinates (unscaled cm): each catalog piece, shortened to the
 * steps that need it – a step needs the hole when less than STAIR_HEADROOM is left between it and the
 * ceiling. Spiral stairs (turned steps) keep their whole hole.
 */
export function stairHolesLocal(object: PlacedObject, item: CatalogItem, floor: Floor): Vec2[][] {
  if (!item.stair) return [];
  const steps = item.parts.filter((part) => part.shape === 'box');
  const pieces = item.stair.cutouts.map((piece) => piece.map((p) => ({ x: p.x, y: p.y })));
  // An attic ladder folds up into its hatch: the hole is as large as the lid
  if (item.stair.hatch) return pieces;
  if (steps.some((part) => part.rotation)) return pieces;
  const underside = ceilingUnderside(floor);
  const needsHole = (part: Part) => object.elevation + (part.z + part.h) * object.scale.z + STAIR_HEADROOM > underside;
  const result: Vec2[][] = [];
  for (const piece of pieces) {
    const inPiece = steps.filter((part) => pointInConvex({ x: part.x, y: part.y }, piece));
    const needed = inPiece.filter(needsHole);
    if (needed.length === 0) continue;
    if (needed.length === inPiece.length) {
      result.push(piece);
      continue;
    }
    const neededBox = stepBounds(needed);
    const allBox = stepBounds(inPiece);
    // Clip only along the run of the steps: across it the piece keeps its full size (e.g. the eye of a U stair)
    const sameX = Math.abs(neededBox.minX - allBox.minX) < 0.5 && Math.abs(neededBox.maxX - allBox.maxX) < 0.5;
    const sameY = Math.abs(neededBox.minY - allBox.minY) < 0.5 && Math.abs(neededBox.maxY - allBox.maxY) < 0.5;
    const box = {
      minX: sameX ? -Infinity : neededBox.minX,
      maxX: sameX ? Infinity : neededBox.maxX,
      minY: sameY ? -Infinity : neededBox.minY,
      maxY: sameY ? Infinity : neededBox.maxY,
    };
    const clipped = clipToBox(piece, box);
    if (clipped.length >= 3) result.push(clipped);
  }
  return result;
}

/** Axis-aligned bounds of step blocks (local cm). */
function stepBounds(steps: readonly Part[]): { minX: number; maxX: number; minY: number; maxY: number } {
  return {
    minX: Math.min(...steps.map((part) => part.x - part.w / 2)),
    maxX: Math.max(...steps.map((part) => part.x + part.w / 2)),
    minY: Math.min(...steps.map((part) => part.y - part.d / 2)),
    maxY: Math.max(...steps.map((part) => part.y + part.d / 2)),
  };
}

/** Convex polygon cut to an axis-aligned box (Sutherland–Hodgman). */
function clipToBox(polygon: readonly Vec2[], box: { minX: number; maxX: number; minY: number; maxY: number }): Vec2[] {
  const planes: Array<[(p: Vec2) => number]> = [
    [(p) => p.x - box.minX],
    [(p) => box.maxX - p.x],
    [(p) => p.y - box.minY],
    [(p) => box.maxY - p.y],
  ];
  let points = [...polygon];
  for (const [distance] of planes) {
    const next: Vec2[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!;
      const b = points[(i + 1) % points.length]!;
      const da = distance(a);
      const db = distance(b);
      if (da >= 0) next.push(a);
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        next.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    points = next;
    if (points.length === 0) break;
  }
  return points;
}

/** Height factor of a stair on `floor`: up to the floor above, an attic ladder up to the ceiling. */
export const stairHeightScale = (floor: Floor, item: CatalogItem): number => (item.stair?.hatch ? ceilingUnderside(floor) : floor.height) / item.height;

/** Floors sorted from bottom to top. */
export function floorsBottomUp(project: Project): Floor[] {
  return [...project.floors].sort((a, b) => a.elevation - b.elevation);
}

export function floorBelow(project: Project, floor: Floor): Floor | undefined {
  const floors = floorsBottomUp(project);
  const index = floors.findIndex((candidate) => candidate.id === floor.id);
  return index > 0 ? floors[index - 1] : undefined;
}

export function floorAbove(project: Project, floor: Floor): Floor | undefined {
  const floors = floorsBottomUp(project);
  const index = floors.findIndex((candidate) => candidate.id === floor.id);
  return index >= 0 ? floors[index + 1] : undefined;
}

/** Height of the railing around a stairwell (cm). */
export const RAILING_HEIGHT = 95;

/** A wall this close to the edge of a stairwell takes the place of a railing (cm). */
const WALL_PROBE = 6;
/** Shorter gaps than this are left without a railing (cm): nobody fits through. */
const MIN_RAILING = 8;
/** The next flight closes the edge of a stairwell itself where its steps are at most this high (cm); a railing would block it. */
const LOW_STEPS = 120;

/** Height of the handrail on stair sides above the step edges (cm). */
export const HANDRAIL_HEIGHT = 90;

/**
 * Railings around the stairwells in `upper` (the floor the stairs of `below` lead to), as line segments
 * in plan cm. Left open: the side where the stair arrives (next to its top step), edges inside an
 * L-shaped stairwell, edges along walls of the upper floor and where its next flight starts right above.
 */
export function stairRailings(below: Floor | undefined, upper: Floor | undefined): Array<[Vec2, Vec2]> {
  return stairwellRailings(below, upper).map((railing) => railing.segment);
}

/** A railing piece around a stairwell in the floor above, in the style chosen for its stair. */
export interface StairwellRailing {
  readonly segment: [Vec2, Vec2];
  readonly style: StairRailingStyle;
  /** What it stands on above the floor (cm), e.g. a roof terrace. Missing: the floor itself. */
  readonly base?: number;
  /** Color of the wooden treads, when a design chooses one (format 24): a wooden handrail matches them. */
  readonly wood?: string;
}

/** Like stairRailings, with the railing style of the stair each piece belongs to. */
export function stairwellRailings(below: Floor | undefined, upper: Floor | undefined): StairwellRailing[] {
  if (!below || !upper) return [];
  const outlines = [...computeWallOutlines(upper.walls).values()];
  const nextFlight = lowSteps(upper);
  const segments: StairwellRailing[] = [];
  for (const object of below.objects) {
    const item = objectItem(object);
    if (!item.stair) continue;
    const style = object.railing ?? 'none';
    const wood = stairWood(item);
    const steps = item.parts.filter((part) => part.shape === 'box');
    const top = steps.reduce((best, part) => (part.z + part.h > best.z + best.h ? part : best), steps[0]!);
    const topCorners = partCorners(top);
    const holes = stairHolesLocal(object, item, below);
    holes.forEach((hole, index) => {
      const others = holes.filter((_, j) => j !== index);
      for (let i = 0; i < hole.length; i++) {
        const a = hole[i]!;
        const b = hole[(i + 1) % hole.length]!;
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length < 1) continue;
        // Normal pointing out of the hole (holes may run either way round)
        const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        let normal = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
        if (pointInConvex({ x: center.x + normal.x, y: center.y + normal.y }, hole)) normal = { x: -normal.x, y: -normal.y };
        // Where the stair arrives; one steps off an attic ladder over the edge its lid is hinged at (the back)
        if (item.stair!.hatch ? center.y < -item.depth / 2 + 1 : distanceToPolygon(center, topCorners) <= 35) continue;
        const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        // An edge may touch another piece of the same stairwell only partly (the front of a U landing borders
        // both flights): split it where the other pieces' corners fall and judge every stretch on its own
        const cuts = [0, 1];
        for (const other of others) {
          for (const corner of other) {
            const t = ((corner.x - a.x) * (b.x - a.x) + (corner.y - a.y) * (b.y - a.y)) / (length * length);
            if (t > 1e-3 && t < 1 - 1e-3) cuts.push(t);
          }
        }
        // A wall of the upper floor may run along a part of the edge only
        const beside = (t: number) => {
          const p = at(t);
          return localToPlan(object, { x: p.x + normal.x * WALL_PROBE, y: p.y + normal.y * WALL_PROBE });
        };
        cuts.push(...outlines.flatMap((outline) => crossings(beside(0), beside(1), outline)));
        cuts.push(...nextFlight.flatMap((step) => crossings(localToPlan(object, a), localToPlan(object, b), step)));
        cuts.sort((x, y) => x - y);
        let open: number | null = null;
        const close = (end: number) => {
          if (open !== null && (end - open) * length >= MIN_RAILING) segments.push({ segment: [localToPlan(object, at(open)), localToPlan(object, at(end))], style, ...(wood ? { wood } : {}) });
          open = null;
        };
        for (let k = 0; k + 1 < cuts.length; k++) {
          const t0 = cuts[k]!;
          const t1 = cuts[k + 1]!;
          if ((t1 - t0) * length < 0.5) continue;
          const mid = at((t0 + t1) / 2);
          const inside = { x: mid.x - normal.x * 2, y: mid.y - normal.y * 2 };
          const outside = { x: mid.x + normal.x * 2, y: mid.y + normal.y * 2 };
          const planOutside = beside((t0 + t1) / 2);
          const free =
            // Not an edge between two pieces of the same stairwell
            !others.some((other) => pointInConvex(outside, other) || pointInConvex(inside, other)) &&
            // Not across the first steps of the flight above
            !(nextFlight.some((step) => pointInPolygon(localToPlan(object, inside), step)) && nextFlight.some((step) => pointInPolygon(localToPlan(object, outside), step))) &&
            // Not along a wall of the upper floor
            !outlines.some((outline) => pointInPolygon(planOutside, outline));
          if (free && open === null) open = t0;
          if (!free) close(t0);
        }
        close(1);
      }
    });
  }
  return segments;
}

/** Footprints of the first steps of the stairs on `floor` (plan cm). */
const lowSteps = (floor: Floor): Vec2[][] =>
  floor.objects.flatMap((object) => {
    const item = objectItem(object);
    if (!item.stair || item.stair.hatch) return [];
    return item.parts
      .filter((part) => part.shape === 'box' && object.elevation + (part.z + part.h) * object.scale.z <= LOW_STEPS)
      .map((part) => partCorners(part).map((corner) => localToPlan(object, corner)));
  });

/** Where the line from a to b crosses the edges of a polygon (0 = a, 1 = b). */
function crossings(a: Vec2, b: Vec2, polygon: readonly Vec2[]): number[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return polygon.flatMap((p, i) => {
    const q = polygon[(i + 1) % polygon.length]!;
    const sideP = dx * (p.y - a.y) - dy * (p.x - a.x);
    const sideQ = dx * (q.y - a.y) - dy * (q.x - a.x);
    if (sideP < 0 === sideQ < 0) return [];
    const share = sideP / (sideP - sideQ);
    const t = ((p.x + (q.x - p.x) * share - a.x) * dx + (p.y + (q.y - p.y) * share - a.y) * dy) / (dx * dx + dy * dy);
    return t > 1e-3 && t < 1 - 1e-3 ? [t] : [];
  });
}

export function partCorners(part: { x: number; y: number; w: number; d: number; rotation?: number }): Vec2[] {
  const angle = ((part.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([cx, cy]) => {
    const lx = (cx! * part.w) / 2;
    const ly = (cy! * part.d) / 2;
    return { x: part.x + lx * cos - ly * sin, y: part.y + lx * sin + ly * cos };
  });
}

function pointInConvex(p: Vec2, polygon: readonly Vec2[]): boolean {
  let sign = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const c = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (Math.abs(c) < 1e-9) continue;
    if (sign === 0) sign = Math.sign(c);
    else if (Math.sign(c) !== sign) return false;
  }
  return true;
}

function distanceToPolygon(p: Vec2, polygon: readonly Vec2[]): number {
  if (pointInPolygon(p, polygon)) return 0;
  let min = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    min = Math.min(min, projectOnSegment(p, polygon[i]!, polygon[(i + 1) % polygon.length]!).distance);
  }
  return min;
}

/** A railing or wall handrail along one side of a stair: plan cm, z = cm above the floor the stair stands on. */
export interface StairSideRailing {
  readonly stairId: string;
  readonly style: Exclude<StairRailingStyle, 'none'>;
  /** "railing" on a free side; "wall" = only a handrail, where the side runs along a wall. */
  readonly kind: 'railing' | 'wall';
  readonly points: readonly StairPlanPoint[];
  /** See StairwellRailing.wood. */
  readonly wood?: string;
  /** The steps of the stair as they are shown (plan footprint, top in cm above the floor): what the bars stand on. */
  readonly steps: readonly StairStep[];
}

/** One step seen from above: its footprint in the plan (cm) and the height of its top above the floor. */
export interface StairStep {
  readonly polygon: readonly Vec2[];
  readonly top: number;
}

/** How far beside the steps a bar still stands at the height of the nearest step (cm). */
const STEP_REACH = 30;

/**
 * Height of the step surface under a point of the plan: the top of the highest step whose footprint holds
 * it (steps overlap a little at the nosing). Just beside the steps (the ends of a spiral railing) the
 * nearest step counts; further away `fallback`.
 */
export function stepTopAt(steps: readonly StairStep[], point: Vec2, fallback: number): number {
  let top = -Infinity;
  let nearest = { distance: STEP_REACH, top: fallback };
  for (const step of steps) {
    const distance = distanceToPolygon(point, step.polygon);
    if (distance < 1e-6) top = Math.max(top, step.top);
    else if (distance < nearest.distance) nearest = { distance, top: step.top };
  }
  return top === -Infinity ? nearest.top : top;
}

export interface StairPlanPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Railings along the sides of the stairs of `floor` that have a railing style. Each catalog side is split
 * where it meets a wall: free stretches get the chosen railing, stretches along a wall a wall handrail.
 */
export function stairSideRailings(floor: Floor): StairSideRailing[] {
  const outlines = [...computeWallOutlines(floor.walls).values()];
  const result: StairSideRailing[] = [];
  for (const object of floor.objects) {
    const style = object.railing ?? 'none';
    const item = objectItem(object);
    if (style === 'none' || !item.stair) continue;
    const wood = stairWood(item);
    const sides = sideRuns(object, item, outlines);
    const steps: StairStep[] = shownParts(item.parts, style, sides).filter((part) => part.shape === 'box').map((part) => ({
      polygon: partCorners(part).map((corner) => localToPlan(object, corner)),
      top: object.elevation + (part.z + part.h) * object.scale.z,
    }));
    const toPlan = (p: StairRailPoint): StairPlanPoint => {
      const plan = localToPlan(object, p);
      return { x: plan.x, y: plan.y, z: object.elevation + p.z * object.scale.z };
    };
    for (const { kind, points } of sides) result.push({ stairId: object.id, style, kind, points: points.map(toPlan), steps, ...(wood ? { wood } : {}) });
  }
  return result;
}

/** A stretch of a stair side in the axes of the stair (catalog cm). */
interface SideRun {
  readonly kind: 'railing' | 'wall';
  readonly points: readonly StairRailPoint[];
}

/** The sides of a stair, split where they meet a wall. */
function sideRuns(object: PlacedObject, item: CatalogItem, outlines: readonly (readonly Vec2[])[]): SideRun[] {
  const steps = item.parts.filter((part) => part.shape === 'box');
  const result: SideRun[] = [];
  for (const side of item.stair?.railingSides ?? []) {
    let run: { kind: 'railing' | 'wall'; points: StairRailPoint[] } | undefined;
    for (let i = 0; i + 1 < side.length; i++) {
      const a = side[i]!;
      const b = side[i + 1]!;
      if (Math.hypot(b.x - a.x, b.y - a.y) < 0.5) continue;
      const kind = alongWall(object, steps, a, b, outlines) ? 'wall' : 'railing';
      if (kind !== run?.kind) result.push((run = { kind, points: [a] }));
      run.points.push(b);
    }
  }
  return result;
}

const shownParts = (parts: readonly Part[], style: StairRailingStyle, sides: readonly SideRun[]): readonly Part[] =>
  style === 'glass' ? besideGlass(parts, sides.filter(({ kind }) => kind === 'railing').map(({ points }) => points)) : parts;

/**
 * The stair as it is shown on `floor`: with glass on a free side its steps end in front of the panels. Only for the 3D
 * model; the plan symbol and walking keep the item itself.
 */
export function shownStair(item: CatalogItem, object: PlacedObject, floor: Floor | undefined): CatalogItem {
  if (!floor || object.railing !== 'glass' || !item.stair) return item;
  const sides = sideRuns(object, item, [...computeWallOutlines(floor.walls).values()]);
  const parts = shownParts(item.parts, 'glass', sides);
  if (parts === item.parts) return item;
  // Stairs with glass on the same sides share one model
  const key = sides.filter(({ kind }) => kind === 'railing').map(({ points }) => [points[0]!, points[points.length - 1]!].map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join('-')).join(';');
  return { ...item, id: `${item.id}|glass=${key}`, parts };
}

/** True when the outside of the stair side a–b (away from the steps) lies in a wall. */
function alongWall(object: PlacedObject, steps: readonly Part[], a: StairRailPoint, b: StairRailPoint, outlines: readonly (readonly Vec2[])[]): boolean {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  let normal = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
  // The outside is the side without steps
  if (steps.some((part) => insidePart({ x: mid.x + normal.x * 8, y: mid.y + normal.y * 8 }, part))) normal = { x: -normal.x, y: -normal.y };
  const probe = localToPlan(object, { x: mid.x + normal.x * 14, y: mid.y + normal.y * 14 });
  return outlines.some((outline) => pointInPolygon(probe, outline));
}

function insidePart(p: Vec2, part: Part): boolean {
  const angle = (-(part.rotation ?? 0) * Math.PI) / 180;
  const dx = p.x - part.x;
  const dy = p.y - part.y;
  const lx = dx * Math.cos(angle) - dy * Math.sin(angle);
  const ly = dx * Math.sin(angle) + dy * Math.cos(angle);
  return Math.abs(lx) <= part.w / 2 && Math.abs(ly) <= part.d / 2;
}
