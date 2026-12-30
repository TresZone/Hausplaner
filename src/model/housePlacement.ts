import { findCatalogItem } from '../catalog/catalog';
import { normalizeRotation } from '../catalog/placement';
import { pointInPolygon, polygonCentroid, projectOnSegment } from '../utils/geometry';
import { cleanNumber } from '../utils/math';
import { add, rotate, sub } from '../utils/vec2';
import { isStair } from './stairs';
import { mainParcel, movePlot } from './parcels';
import { planCenter, ProjectEditCommand, rotatePlan, turnRoof } from './projectCommands';
import type { Floor, PlacedObject, Project, Vec2 } from './types';

/**
 * The house on the real plot: the plot stays where the land registry put it, the house is moved and turned
 * onto it (by buttons, with the mouse or automatically). "The house" is every floor's walls with their doors
 * and windows, rooms, roofs, stairs and the furniture inside; garden areas and things standing in the
 * garden (trees, hedges, the car in the driveway) stay where they are on the plot.
 */

/** Objects this close to a wall (cm, beyond half its thickness) belong to the house: wall lamps, a bench on the facade. */
const WALL_REACH = 25;

/** Does a placed object belong to the house (inside a room, on a wall or a stair) rather than to the garden? */
export function isHouseObject(floor: Floor, object: PlacedObject): boolean {
  if (isStair(object)) return true;
  if (floor.rooms.some((room) => pointInPolygon(object.position, room.polygon))) return true;
  // A canopy, an awning or the entrance steps reach further out, but their back is at the wall
  const item = findCatalogItem(object.catalogId);
  const reach = item.category === 'exterior' && item.againstWall ? Math.max(WALL_REACH, (item.depth * object.scale.y) / 2 + 5) : WALL_REACH;
  return floor.walls.some((wall) => projectOnSegment(object.position, wall.start, wall.end).distance <= wall.thickness / 2 + reach);
}

/** Every wall corner of the house (all floors). */
export function housePoints(project: Project): Vec2[] {
  return project.floors.flatMap((floor) => floor.walls.flatMap((wall) => [wall.start, wall.end]));
}

/**
 * Moves the house by `offset` (cm) and turns it by `degrees` (clockwise) around `center` (default: the
 * middle of the house). The plot and the garden stay.
 */
export function placeHouse(
  project: Project,
  offset: Vec2,
  degrees: number,
  center: Vec2 = planCenter(project),
  label = degrees !== 0 ? 'Haus drehen' : 'Haus verschieben',
): ProjectEditCommand {
  const radians = (degrees * Math.PI) / 180;
  const move = (p: Vec2): Vec2 => {
    const turned = add(add(rotate(sub(p, center), radians), center), offset);
    return { x: cleanNumber(turned.x), y: cleanNumber(turned.y) };
  };
  const floors = project.floors.map((floor) => ({
    ...floor,
    walls: floor.walls.map((wall) => ({ ...wall, start: move(wall.start), end: move(wall.end) })),
    rooms: floor.rooms.map((room) => ({ ...room, polygon: room.polygon.map(move) })),
    objects: floor.objects.map((object) =>
      isHouseObject(floor, object)
        ? { ...object, position: move(object.position), rotation: normalizeRotation(object.rotation + degrees) }
        : object,
    ),
    ...(floor.roof ? { roof: turnRoof(floor.roof, degrees) } : {}),
    ...(floor.annexRoofs ? { annexRoofs: floor.annexRoofs.map((roof) => ({ ...turnRoof(roof, degrees), at: move(roof.at) })) } : {}),
  }));
  return new ProjectEditCommand(label, { floors: project.floors, site: project.site }, { floors, site: project.site });
}

/** Direction of a set of segments as an angle 0 … < 90° (clockwise), weighted by length: the main axis. */
export function mainAxis(segments: readonly (readonly [Vec2, Vec2])[]): number | null {
  const weights = new Map<number, number>();
  for (const [a, b] of segments) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1) continue;
    const angle = (((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI) % 90 + 90) % 90;
    // Half degree buckets; walls at 89.9° and 0.1° are the same axis
    const bucket = Math.round(angle * 2) / 2 % 90;
    weights.set(bucket, (weights.get(bucket) ?? 0) + length);
  }
  let best: number | null = null;
  let bestWeight = 0;
  for (const [bucket, weight] of weights) {
    // Neighbouring buckets count too, so a slightly crooked boundary still has one direction
    const total = weight + 0.5 * ((weights.get((bucket + 0.5) % 90) ?? 0) + (weights.get((bucket + 89.5) % 90) ?? 0));
    if (total > bestWeight) {
      best = bucket;
      bestWeight = total;
    }
  }
  return best;
}

/** Edges of a polygon as segments. */
export const polygonEdges = (polygon: readonly Vec2[]): [Vec2, Vec2][] =>
  polygon.map((p, i) => [p, polygon[(i + 1) % polygon.length]!] as [Vec2, Vec2]);

/** Smallest turn (degrees, −45 … 45) that makes axis `from` parallel to axis `to` (both 0 … < 90). */
export function axisTurn(from: number, to: number): number {
  let turn = (to - from) % 90;
  if (turn > 45) turn -= 90;
  if (turn <= -45) turn += 90;
  return Math.round(turn * 10) / 10;
}

/** How the house sits on the plot: completely inside, and the smallest distance of a wall corner to the boundary (cm). */
export interface HouseFit {
  readonly inside: boolean;
  readonly clearance: number;
}

export function houseFit(project: Project): HouseFit | null {
  const parcel = mainParcel(project.site);
  const points = housePoints(project);
  if (!parcel || points.length === 0) return null;
  const edges = polygonEdges(parcel.polygon);
  let clearance = Infinity;
  let inside = true;
  for (const p of points) {
    if (!pointInPolygon(p, parcel.polygon)) inside = false;
    for (const [a, b] of edges) clearance = Math.min(clearance, projectOnSegment(p, a, b).distance);
  }
  return { inside, clearance };
}

/**
 * Places the house on the plot automatically: turned so its walls run parallel to the main direction of the
 * boundary (the smallest turn that does it) and moved to the middle of the plot.
 */
export function autoPlaceHouse(project: Project): ProjectEditCommand | null {
  const parcel = mainParcel(project.site);
  const walls = project.floors.flatMap((floor) => floor.walls.map((wall) => [wall.start, wall.end] as [Vec2, Vec2]));
  if (!parcel || walls.length === 0) return null;
  const houseAxis = mainAxis(walls) ?? 0;
  const plotAxis = mainAxis(polygonEdges(parcel.polygon)) ?? houseAxis;
  const degrees = axisTurn(houseAxis, plotAxis);
  const center = planCenter(project);
  const target = polygonCentroid(parcel.polygon);
  return placeHouse(project, sub(target, center), degrees, center, 'Haus automatisch ausrichten');
}

/**
 * Turns the plot and the house together (degrees, clockwise) around the middle of the plot: the house keeps its
 * place on the plot, only the plan's direction against north changes (e.g. to draw with the house straight).
 */
export function turnPlanAndPlot(project: Project, degrees: number): ProjectEditCommand | null {
  const parcel = mainParcel(project.site);
  if (!parcel) return null;
  const center = polygonCentroid(parcel.polygon);
  const turnedPlot = movePlot(project, { x: 0, y: 0 }, degrees).apply(project);
  const turned = rotatePlan(turnedPlot, degrees, center).apply(turnedPlot);
  return new ProjectEditCommand(
    'Plan gegen Norden drehen',
    { floors: project.floors, site: project.site },
    { floors: turned.floors, site: turned.site },
  );
}
