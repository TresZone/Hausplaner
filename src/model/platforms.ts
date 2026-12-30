import { objectItem } from '../catalog/objectItem';
import { localToPlan, objectSize } from '../catalog/placement';
import { pointInPolygon } from '../utils/geometry';
import { isStair, partCorners, stairCutouts, type StairwellRailing, stairwellRailings } from './stairs';
import type { Floor, PlacedObject, StairRailingStyle, Vec2 } from './types';
import { computeWallOutlines } from './wallOutlines';

/**
 * Balconies, roof terraces and open voids (format 23). All three are rectangles on their floor: a slab is
 * something to stand on outside the walls, a void is a hole in the floor and in the ceiling below it (gallery).
 * Their railings are worked out here from the walls around them, like those around a stairwell.
 */

/** Railing of an object: balconies and voids have a steel one unless another one (or none) is chosen. */
export const railingStyle = (object: PlacedObject): StairRailingStyle =>
  object.railing ?? (objectItem(object).platform ? 'steel' : 'none');

/** The object takes a railing: stairs, balconies and voids. */
export const hasRailing = (object: PlacedObject): boolean => isStair(object) || objectItem(object).platform !== undefined;

const platformKind = (object: PlacedObject) => objectItem(object).platform?.kind;
/** A balcony, roof terrace or open void. */
export const isPlatform = (object: PlacedObject): boolean => platformKind(object) !== undefined;
export const isVoid = (object: PlacedObject): boolean => platformKind(object) === 'void';
export const isSlab = (object: PlacedObject): boolean => platformKind(object) === 'slab';

/** Corners of a balcony or void in plan coordinates: back left, back right, front right, front left. */
export function platformCorners(object: PlacedObject): Vec2[] {
  const item = objectItem(object);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => localToPlan(object, { x: (x! * item.width) / 2, y: (y! * item.depth) / 2 }));
}

const voidHoles = (floor: Floor | undefined): Vec2[][] => (floor?.objects ?? []).filter(isVoid).map(platformCorners);

/** Holes in the floor of `floor`: stairs that come up from `below` and its own voids (convex, plan cm). */
export const floorHoles = (below: Floor | undefined, floor: Floor | undefined): Vec2[][] => [...stairCutouts(below), ...voidHoles(floor)];
/** Holes in the ceiling of `floor`: its stairs and the voids of the floor above. */
export const ceilingHoles = (floor: Floor | undefined, above: Floor | undefined): Vec2[][] => floorHoles(floor, above);

/** What the holes and railings of the neighbouring floors depend on (for caching). */
export function holeKey(floor: Floor | undefined, which: 'stairs' | 'voids'): string {
  if (!floor) return '';
  return JSON.stringify(
    floor.objects
      .filter(which === 'stairs' ? isStair : isVoid)
      .map((object) => [object.catalogId, object.position, object.rotation, object.scale, object.elevation, object.railing, object.stair]),
  );
}

/** Railings stand this far inside the edge of a balcony (cm). */
const RAILING_INSET = 5;
/** A wall within this distance of an edge replaces the railing (cm). */
const EDGE_PROBE = 8;
const SHORTEST = 15;

/**
 * All railings on `floor`: around stairwells, around voids and on the free sides of balconies and terraces.
 * Left open: edges along walls, against another balcony or void, and where a stair arrives.
 */
export function floorRailings(below: Floor | undefined, floor: Floor | undefined): StairwellRailing[] {
  if (!floor) return [];
  const platforms = floor.objects.filter(isPlatform);
  const stairwell = stairwellRailings(below, floor);
  if (platforms.length === 0) return stairwell;
  const outlines = [...computeWallOutlines(floor.walls).values()];
  const voids = platforms.filter(isVoid);
  const voidPolygons = voids.map(platformCorners);
  const stairHoles = stairCutouts(below);
  const arrivals = stairArrivals(below);
  // A stairwell that opens into a void needs no railing between the two
  const result = stairwell.flatMap((railing) => {
    const [a, b] = railing.segment;
    const n = normalOf(a, b);
    return freeStretches(a, b, (p) => [1, -1].every((side) => !inside({ x: p.x + n.x * 3 * side, y: p.y + n.y * 3 * side }, voidPolygons)))
      .map((segment) => ({ ...railing, segment }));
  });
  for (const object of platforms) {
    const style = railingStyle(object);
    if (style === 'none') continue;
    const hole = isVoid(object);
    const base = hole ? 0 : object.elevation + objectSize(object).height;
    const others = platforms.filter((other) => other !== object && isVoid(other) === hole).map(platformCorners);
    const corners = platformCorners(object);
    const center = { x: (corners[0]!.x + corners[2]!.x) / 2, y: (corners[0]!.y + corners[2]!.y) / 2 };
    const sides = corners.map((a, i) => {
      const b = corners[(i + 1) % 4]!;
      const across = normalOf(a, b);
      const n = (a.x - center.x) * across.x + (a.y - center.y) * across.y < 0 ? { x: -across.x, y: -across.y } : across;
      const free = (p: Vec2) => {
        const outside = { x: p.x + n.x * EDGE_PROBE, y: p.y + n.y * EDGE_PROBE };
        const near = { x: p.x + n.x * 2, y: p.y + n.y * 2 };
        if (inside(outside, outlines) || inside(near, outlines) || inside(outside, others)) return false;
        return !hole || (!inside(outside, stairHoles) && !inside(p, arrivals));
      };
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { a, b, n, direction: { x: (b.x - a.x) / length, y: (b.y - a.y) / length }, runs: freeStretches(a, b, free) };
    });
    // On a balcony the railing stands on the slab, around a void on the floor beside the hole
    const by = hole ? RAILING_INSET : -RAILING_INSET;
    const same = (p: Vec2, q: Vec2) => Math.hypot(p.x - q.x, p.y - q.y) < 0.5;
    sides.forEach(({ a, b, n, direction, runs }, i) => {
      // Around a corner both railings meet; at a wall the railing goes up to it
      const before = sides[(i + 3) % 4]!.runs.some((run) => same(run[1], a));
      const after = sides[(i + 1) % 4]!.runs.some((run) => same(run[0], b));
      for (const [from, to] of runs) {
        const start = before && same(from, a) ? -by : 0;
        const end = after && same(to, b) ? by : 0;
        const move = (p: Vec2, along: number) => ({ x: p.x + n.x * by + direction.x * along, y: p.y + n.y * by + direction.y * along });
        result.push({ segment: [move(from, start), move(to, end)], style, ...(base ? { base } : {}) });
      }
    });
  }
  return result;
}

const inside = (p: Vec2, polygons: readonly (readonly Vec2[])[]) => polygons.some((polygon) => pointInPolygon(p, polygon));

function normalOf(a: Vec2, b: Vec2): Vec2 {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
}

/** Stretches of a → b where `free` holds, sampled every 2 cm. */
function freeStretches(a: Vec2, b: Vec2, free: (p: Vec2) => boolean): Array<[Vec2, Vec2]> {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(1, Math.round(length / 2));
  const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const result: Array<[Vec2, Vec2]> = [];
  let open: number | null = null;
  for (let i = 0; i <= steps; i++) {
    const ok = i < steps && free(at((i + 0.5) / steps));
    if (ok && open === null) open = i;
    if (!ok && open !== null) {
      if (((i - open) / steps) * length >= SHORTEST) result.push([at(open / steps), at(i / steps)]);
      open = null;
    }
  }
  return result;
}

/** Where one steps off the stairs of `below`: the area around their top step. */
function stairArrivals(below: Floor | undefined): Vec2[][] {
  return (below?.objects ?? []).flatMap((object) => {
    const item = objectItem(object);
    const steps = item.stair && !item.stair.hatch ? item.parts.filter((part) => part.shape === 'box') : [];
    if (steps.length === 0) return [];
    const top = steps.reduce((best, part) => (part.z + part.h > best.z + best.h ? part : best));
    return [partCorners({ ...top, w: top.w + 10, d: top.d + 70 }).map((corner) => localToPlan(object, corner))];
  });
}

/** Thickness of the posts under a balcony (cm) and their largest distance. */
export const BALCONY_POST = 14;
const POST_DISTANCE = 380;

/** Centers of the posts under balconies that stand on their own feet, with the underside of the slab (cm above the floor). */
export function balconyPosts(floor: Floor): Array<{ readonly center: Vec2; readonly rotation: number; readonly top: number }> {
  return floor.objects.flatMap((object) => {
    const item = objectItem(object);
    if (!item.platform?.posts) return [];
    const { width, depth } = objectSize(object, item);
    const gaps = Math.max(1, Math.ceil((width - 40) / POST_DISTANCE));
    return Array.from({ length: gaps + 1 }, (_, i) => {
      const local = { x: ((i / gaps - 0.5) * (width - 30)) / object.scale.x, y: (depth / 2 - 15) / object.scale.y };
      return { center: localToPlan(object, local), rotation: object.rotation, top: object.elevation + 1 };
    });
  });
}

/** Floor area of a room lost to voids (cm²): a hole is no floor to live on. Voids are sampled every 10 cm. */
export function voidArea(floor: Floor, polygon: readonly Vec2[]): number {
  let area = 0;
  for (const object of floor.objects) {
    if (!isVoid(object)) continue;
    const [a, b, , d] = platformCorners(object) as [Vec2, Vec2, Vec2, Vec2];
    const columns = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 10));
    const rows = Math.max(1, Math.round(Math.hypot(d.x - a.x, d.y - a.y) / 10));
    let hits = 0;
    for (let i = 0; i < columns; i++) {
      for (let j = 0; j < rows; j++) {
        const u = (i + 0.5) / columns;
        const v = (j + 0.5) / rows;
        if (pointInPolygon({ x: a.x + (b.x - a.x) * u + (d.x - a.x) * v, y: a.y + (b.y - a.y) * u + (d.y - a.y) * v }, polygon)) hits++;
      }
    }
    area += (hits / (columns * rows)) * Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(d.x - a.x, d.y - a.y);
  }
  return area;
}
