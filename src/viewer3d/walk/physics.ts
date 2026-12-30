import * as THREE from 'three';
import { shadeOf } from '../../catalog/shades';
import { NEIGHBOUR_HEIGHT, type Floor, type PlacedObject, type Project, type SiteArea } from '../../model/types';
import type { CatalogItem, Part } from '../../catalog/types';
import { objectItem } from '../../catalog/objectItem';
import { type FootprintRect, solidFootprint } from '../../catalog/collisionShape';
import { localToPlan, objectCorners, objectSize } from '../../catalog/placement';
import { atticOf, ceilingPieces, keepWhere, LINING, RAFTER_DEPTH, roofAt } from '../../model/attic';
import { isAtticLadder, isLoft } from '../../model/building';
import { roofWall } from '../../model/roofWall';
import { floorAbove, floorBelow, HANDRAIL_HEIGHT, RAILING_HEIGHT, stairSideRailings } from '../../model/stairs';
import { coveredPieces } from '../../model/buildingParts';
import { clipConvex, groundFloor, isCellar } from '../../model/cellar';
import { BALCONY_POST, balconyPosts, floorHoles, floorRailings } from '../../model/platforms';
import { computeJointCaps, computeWallOutlines } from '../../model/wallOutlines';
import { pointInPolygon, polygonArea, projectOnSegment } from '../../utils/geometry';
import { type Vec2, add, normalize, scale, sub } from '../../utils/vec2';
import { wallPieces } from '../wallPieces';
import { ladderObstacles, walkLadder, type WalkLadder } from './ladder';
import { type SceneGround, groundRange, sceneGround } from '../terrainScene';
import { gateLayouts } from '../../catalog/gates';
import { DOOR_OPEN_ANGLE, type DoorLayout, doorLayout, doorLeafFootprint, garageDoorClearance } from '../../catalog/doors';

/**
 * Simple walking physics in meters. The world is seen from above (plan x/y = world x/z);
 * every obstacle is a convex footprint with a height range. The player is an upright cylinder.
 */

export const PLAYER = {
  /** Eye height above the feet (m): an adult of about 1.75 m. */
  eyeHeight: 1.65,
  /** Total body height (m); openings lower than this cannot be walked through. */
  height: 1.8,
  /** Radius of the body seen from above (m). */
  radius: 0.25,
  /** Obstacles up to this height are stepped over (stair steps, thresholds, rugs). */
  stepHeight: 0.3,
  /** Real walking pace is about 1.4 m/s (5 km/h); faster makes rooms feel tiny. */
  walkSpeed: 1.5,
  runSpeed: 3.2,
  /**
   * In VR the stick feels much slower than walking with the keyboard (the room around you is life-size),
   * so walking there is about as fast as running on the screen, and sprinting (press the left stick) is
   * clearly faster still.
   */
  vrWalkSpeed: 2.8,
  vrRunSpeed: 5,
  jumpSpeed: 4.2,
  gravity: 14,
} as const;

export interface Obstacle {
  /** Convex footprint in meters (plan coordinates). */
  readonly polygon: readonly Vec2[];
  /** Vertical extent in meters above the ground (absolute, upper floors included). */
  readonly bottom: number;
  readonly top: number;
  /** Something to stand on (stair steps): its top counts as ground. */
  readonly walkable?: boolean;
}

/** A floor surface you can stand on (rooms of a floor, wall tops under doorways), with holes (stairwells). */
export interface WalkSurface {
  readonly polygon: readonly Vec2[];
  readonly height: number;
  readonly holes: readonly (readonly Vec2[])[];
}

/** A door leaf the player can open and close (plan layout in cm, floor height in m). */
export interface WalkDoor {
  readonly layout: DoorLayout;
  /** Height of the door's floor above the ground (m). */
  readonly base: number;
}

/** A folding table the player can fold up and down: its obstacles and the edge to point at in both states (m). */
export interface WalkFoldable {
  readonly id: string;
  /** Height of the table's floor above the ground (m). */
  readonly base: number;
  readonly open: readonly Obstacle[];
  readonly folded: readonly Obstacle[];
  readonly openEdge: readonly [Vec2, Vec2];
  readonly foldedEdge: readonly [Vec2, Vec2];
  /** Attic ladders: the edge to point at from the floor above, and the height of that floor (m). */
  readonly upper?: { readonly base: number; readonly edge: readonly [Vec2, Vec2] };
  /** From this fold share on it is out of the way (default: only when folded completely). */
  readonly clearFrom?: number;
  readonly kind?: 'table' | 'ladder';
}

/** Everything the walk needs: what blocks the way and what carries the player. */
export interface WalkWorld {
  readonly obstacles: readonly Obstacle[];
  readonly surfaces: readonly WalkSurface[];
  /** Door leaves: they block the way depending on how far they are open (see doorObstacle). */
  readonly doors: readonly WalkDoor[];
  /** Folding tables: they block the way open or folded (see walk/folding.ts). */
  readonly foldables?: readonly WalkFoldable[];
  /** Attic ladders that lead somewhere (see walk/ladder.ts). */
  readonly ladders?: readonly WalkLadder[];
  /** Shutters and blinds in front of doors: they block the way as far as they are lowered. */
  readonly shades?: readonly WalkShade[];
  /** Under a sloped roof: its height (m above the ground) over a point for someone with their feet at `feet`. */
  readonly roof?: RoofHeight;
  /** Height of the sloped ground (m) at a point (m); missing: flat ground at 0 (format 12). */
  readonly ground?: (p: Vec2) => number;
  /** Where the ground is dug away for a cellar; without: no cellar. */
  readonly dug?: readonly DugOut[];
}

/** Height of the roof over a point (m, absolute); Infinity where nothing is overhead. */
export type RoofHeight = (p: Vec2, feet: number) => number;

const toMeters = (polygon: readonly Vec2[]): Vec2[] => polygon.map((p) => ({ x: p.x / 100, y: p.y / 100 }));

/** Collision shapes and walkable surfaces of all floors of the house (meters, absolute heights). */
export function buildWorld(project: Project): WalkWorld {
  const obstacles: Obstacle[] = [];
  const surfaces: WalkSurface[] = [];
  const doors: WalkDoor[] = [];
  const foldables: WalkFoldable[] = [];
  const ladders: WalkLadder[] = [];
  const shades: WalkShade[] = [];
  for (const floor of project.floors) {
    // The lamp under the ridge of a loft hangs in the way of everybody who climbs up there: one bends past it
    obstacles.push(...buildObstacles(isLoft(floor) ? { ...floor, objects: [] } : floor), ...slopeObstacles(floor));
    doors.push(...buildDoors(floor), ...buildGates(floor));
    foldables.push(...buildFoldables(floor));
    shades.push(...buildShades(floor));
    const above = floorAbove(project, floor);
    for (const object of floor.objects.filter(isAtticLadder)) {
      const ladder = walkLadder(floor, object, above ? above.elevation / 100 : (floor.elevation + objectSize(object).height) / 100);
      foldables.push(ladderFoldable(ladder));
      if (above) ladders.push(ladder);
    }
    const height = floor.elevation / 100;
    // Upper floors: their floor has holes where the stairs from below come up, with railings around them
    const below = floorBelow(project, floor);
    const holes = floorHoles(below, floor).map(toMeters);
    for (const { segment: [a, b], base = 0 } of floorRailings(below, floor)) {
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = (-(b.y - a.y) / length) * 3;
      const ny = ((b.x - a.x) / length) * 3;
      obstacles.push({
        polygon: toMeters([{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }]),
        bottom: height + base / 100,
        top: height + (base + RAILING_HEIGHT) / 100,
      });
    }
    obstacles.push(...stairSideObstacles(floor));
    for (const { center, top } of balconyPosts(floor)) {
      const half = BALCONY_POST / 2;
      const polygon = toMeters([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x: center.x + x! * half, y: center.y + y! * half })));
      obstacles.push({ polygon, bottom: Math.min(0, height), top: height + top / 100 });
    }
    for (const room of floor.rooms) surfaces.push({ polygon: toMeters(room.polygon), height, holes });
    // Under doorways (between two rooms) the floor is the wall's footprint
    const outlines = computeWallOutlines(floor.walls);
    for (const wall of floor.walls) {
      const outline = outlines.get(wall.id);
      if (outline && !roofWall(wall)) surfaces.push({ polygon: toMeters(outline), height, holes: [] });
    }
  }
  const ground = sceneGround(project);
  // Over a cellar there is no ground: below the house one stands on its floor, outside only once one is down there
  const cellars = project.floors.filter(isCellar);
  const dug: DugOut[] = [];
  if (cellars.length > 0) {
    const bottom = Math.min(...cellars.map((floor) => floor.elevation)) / 100;
    const house = groundFloor(project);
    if (house && !isCellar(house)) dug.push(...coveredPieces(house).flatMap((piece) => cellars.flatMap(coveredPieces).map((other) => clipConvex(piece, other))).filter((piece) => piece.length >= 3).map((piece) => ({ polygon: toMeters(piece), bottom, open: true })));
    dug.push(...cellars.flatMap(coveredPieces).map((piece) => ({ polygon: toMeters(piece), bottom, open: false })));
  }
  obstacles.push(...siteObstacles(project.site.areas, ground));
  const roof = roofHeight(project);
  const world: WalkWorld = { obstacles, surfaces, doors, foldables, ladders, shades, ...(dug.length > 0 ? { dug } : {}), ...(roof ? { roof } : {}) };
  if (!ground) return world;
  return { ...world, ground: (p) => ground.heightAt({ x: p.x * 100, y: p.y * 100 }) / 100 };
}

/** Convex piece of ground dug away for a cellar (m). `open`: with the house above; else the lawn grows on over it. */
export interface DugOut {
  readonly polygon: readonly Vec2[];
  readonly bottom: number;
  readonly open: boolean;
}

/** Where the roof is lower than this one cannot go, even ducking (cm): in rooms, and crawling around in the loft. */
const LOWEST_SLOPE = 120;
const LOWEST_LOFT = 55;

/** The strips under a sloped roof that are too low to walk into. */
function slopeObstacles(floor: Floor): Obstacle[] {
  const attic = atticOf(floor);
  if (!attic) return [];
  const lowest = attic.loft ? LOWEST_LOFT : LOWEST_SLOPE;
  const base = floor.elevation / 100;
  return floor.rooms.flatMap((room) =>
    ceilingPieces(attic, room.polygon).flatMap((piece) => {
      if (piece.flat) return [];
      const { a, b, c } = piece.plane;
      const low = keepWhere(piece.polygon, { a: -a, b: -b, c: lowest - c });
      return low.length >= 3 && polygonArea(low) > 20 ? [{ polygon: toMeters(low), bottom: base, top: base + lowest / 100 }] : [];
    }));
}

/** Height of the sloped roof over the rooms: whoever walks there ducks (see eyeHeight). */
function roofHeight(project: Project): RoofHeight | null {
  const floors = project.floors.flatMap((floor) => {
    const attic = atticOf(floor);
    return attic ? [{ attic, elevation: floor.elevation, rooms: floor.rooms }] : [];
  });
  if (floors.length === 0) return null;
  return (p, feet) => {
    const plan = { x: p.x * 100, y: p.y * 100 };
    for (const { attic, elevation, rooms } of floors) {
      if (feet * 100 < elevation - 30 || !rooms.some((room) => pointInPolygon(plan, room.polygon))) continue;
      return (elevation + roofAt(attic, plan) - (attic.loft ? RAFTER_DEPTH : LINING)) / 100;
    }
    return Infinity;
  };
}

/** Space kept between the eyes and a roof overhead (m), and the lowest the eyes get when ducking. */
const HEAD_ROOM = 0.1;
const LOWEST_EYES = 0.5;
const HEAD_WIDTH = 0.22;
const HEAD_AROUND: readonly Vec2[] = [{ x: 0, y: 0 }, { x: HEAD_WIDTH, y: 0 }, { x: -HEAD_WIDTH, y: 0 }, { x: 0, y: HEAD_WIDTH }, { x: 0, y: -HEAD_WIDTH }];

/** Height of the eyes above the feet: under a sloped roof one ducks. */
export function eyeHeight(roof: RoofHeight | undefined, p: Vec2, feet: number, standing: number = PLAYER.eyeHeight): number {
  if (!roof) return standing;
  // Also away from the slope beside the head, or the view would look through it
  const overhead = Math.min(...HEAD_AROUND.map(({ x, y }) => roof({ x: p.x + x, y: p.y + y }, feet)));
  return Math.min(standing, Math.max(LOWEST_EYES, overhead - feet - HEAD_ROOM));
}

/** An attic ladder as something to fold: pointed at in front of its foot, or upstairs at the edge of the hatch. */
function ladderFoldable(ladder: WalkLadder): WalkFoldable {
  const { hinge, out, run, halfWidth, base, upper } = ladder;
  const across = (u: number): [Vec2, Vec2] => [-1, 1].map((side) => ({
    x: hinge.x + out.x * u - out.y * side * halfWidth,
    y: hinge.y + out.y * u + out.x * side * halfWidth,
  })) as [Vec2, Vec2];
  return {
    id: ladder.id,
    base,
    open: ladderObstacles(ladder),
    folded: [],
    openEdge: across(run),
    foldedEdge: across(run),
    upper: { base: upper, edge: across(0) },
    clearFrom: 0.5,
    kind: 'ladder',
  };
}

/** Raised garden areas (m above the ground): decks and sidewalks are stepped onto, house blocks stop the player. */
const SITE_TOPS: Partial<Record<SiteArea['kind'], number>> = { terrace: 0.06, sidewalk: 0.12 };

/**
 * Obstacles of the garden and the surroundings: terraces and sidewalks to stand on, neighbouring houses as
 * solid blocks. Concave outlines (an L-shaped house, a sidewalk around a corner) are split into triangles,
 * because obstacles must be convex.
 */
export function siteObstacles(areas: readonly SiteArea[], ground: SceneGround | null = null): Obstacle[] {
  const obstacles: Obstacle[] = [];
  for (const area of areas) {
    if (area.polygon.length < 3) continue;
    const neighbour = area.kind === 'neighbour';
    let top = neighbour ? (area.height ?? NEIGHBOUR_HEIGHT) / 100 : SITE_TOPS[area.kind];
    if (top === undefined) continue;
    let bottom = 0;
    if (ground) {
      // On a slope (format 12) sidewalks follow the ground: you walk on it. Terraces stay level at the highest
      // ground under them; houses stand on the lowest (see siteBuilder.ts)
      if (area.kind === 'sidewalk') continue;
      const range = groundRange(area.polygon, ground.heightAt);
      bottom = range.min / 100;
      top = neighbour ? (area.roof ? range.min : range.middle) / 100 + top : range.max / 100 + top;
    }
    for (const piece of convexPieces(toMeters(area.polygon))) {
      obstacles.push(neighbour ? { polygon: piece, bottom, top } : { polygon: piece, bottom, top, walkable: true });
    }
  }
  return obstacles;
}

/** The polygon itself if it is convex, otherwise its triangles. */
export function convexPieces(polygon: readonly Vec2[]): Vec2[][] {
  if (isConvex(polygon)) return [[...polygon]];
  const contour = polygon.map((p) => new THREE.Vector2(p.x, p.y));
  return THREE.ShapeUtils.triangulateShape(contour, []).map((triangle) => triangle.map((index) => polygon[index]!));
}

function isConvex(polygon: readonly Vec2[]): boolean {
  let sign = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const c = polygon[(i + 2) % polygon.length]!;
    const turn = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(turn) < 1e-9) continue;
    if (sign === 0) sign = Math.sign(turn);
    else if (Math.sign(turn) !== sign) return false;
  }
  return true;
}

/** Longest piece of a sloped stair railing that becomes one (flat) obstacle (cm). */
const RAILING_PIECE = 30;

/**
 * The railings on the free sides of a floor's stairs as obstacles (meters): the sloped railing is cut
 * into short pieces, each reaching from the step edge below it to the handrail above it. Wall handrails
 * need none, the wall already blocks.
 */
export function stairSideObstacles(floor: Floor): Obstacle[] {
  const obstacles: Obstacle[] = [];
  for (const side of stairSideRailings(floor)) {
    if (side.kind !== 'railing') continue;
    for (let i = 1; i < side.points.length; i += 1) {
      const a = side.points[i - 1];
      const b = side.points[i];
      if (!a || !b) continue;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 1e-6) continue;
      const nx = (-(b.y - a.y) / length) * 3;
      const ny = ((b.x - a.x) / length) * 3;
      const pieces = Math.max(1, Math.ceil(length / RAILING_PIECE));
      for (let k = 0; k < pieces; k += 1) {
        const t0 = k / pieces;
        const t1 = (k + 1) / pieces;
        const p0 = { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 };
        const p1 = { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 };
        const z0 = a.z + (b.z - a.z) * t0;
        const z1 = a.z + (b.z - a.z) * t1;
        obstacles.push({
          polygon: toMeters([
            { x: p0.x + nx, y: p0.y + ny },
            { x: p1.x + nx, y: p1.y + ny },
            { x: p1.x - nx, y: p1.y - ny },
            { x: p0.x - nx, y: p0.y - ny },
          ]),
          bottom: (floor.elevation + Math.min(z0, z1)) / 100,
          top: (floor.elevation + Math.max(z0, z1) + HANDRAIL_HEIGHT) / 100,
        });
      }
    }
  }
  return obstacles;
}

/**
 * The folding tables of a floor (CatalogItem.foldable). They are left out of buildObstacles: walking and
 * in VR they block the way open or folded, whichever they are at the moment.
 */
export function buildFoldables(floor: Floor): WalkFoldable[] {
  const base = floor.elevation / 100;
  const result: WalkFoldable[] = [];
  for (const object of floor.objects) {
    const open = objectItem({ ...object, folded: false });
    // Attic ladders are more than an obstacle (see ladderFoldable)
    if (!open.foldable || isAtticLadder(object)) continue;
    const folded = objectItem({ ...object, folded: true });
    result.push({
      id: object.id,
      base,
      open: partObstacles(object, open, base),
      folded: partObstacles(object, folded, base),
      openEdge: frontEdge(object, open),
      foldedEdge: frontEdge(object, folded),
    });
  }
  return result;
}

/** The front edge of what an item's parts cover, across its whole width (m). */
function frontEdge(object: PlacedObject, item: CatalogItem): [Vec2, Vec2] {
  const front = Math.max(...item.parts.map((part) => part.y + part.d / 2));
  const toMeters = (p: Vec2) => ({ x: p.x / 100, y: p.y / 100 });
  return [toMeters(localToPlan(object, { x: -item.width / 2, y: front })), toMeters(localToPlan(object, { x: item.width / 2, y: front }))];
}

/** Obstacles of the single parts (collision 'parts'): only what stands in the way, not what is overhead. */
function partObstacles(object: PlacedObject, item: CatalogItem, base: number): Obstacle[] {
  const obstacles: Obstacle[] = [];
  for (const part of item.parts.flatMap(uprightPieces)) {
    const bottom = (object.elevation + part.z * object.scale.z) / 100;
    if (bottom >= OVERHEAD || part.passable) continue;
    obstacles.push({
      polygon: partFootprint(object, part),
      bottom: base + bottom,
      top: base + (object.elevation + (part.z + part.h) * object.scale.z) / 100,
      ...(part.tread ? { walkable: true } : {}),
    });
  }
  return obstacles;
}

/** Longest piece of a tilted part that becomes one upright obstacle (cm). */
const TILTED_PIECE = 30;

/**
 * Obstacles stand upright, but some parts lean (Part.pitch): the cloth of an awning, the rods of a canopy. They
 * are cut along their length into short upright pieces, each where that bit of the part really is. Taken as if
 * it stood upright, the cloth overhead would be a wall across the terrace that nobody can see.
 */
function uprightPieces(part: Part): Part[] {
  if (!part.pitch) return [part];
  const { pitch: _pitch, ...upright } = part;
  const angle = (part.pitch * Math.PI) / 180;
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  const turn = ((part.rotation ?? 0) * Math.PI) / 180;
  const count = Math.max(1, Math.ceil(part.h / TILTED_PIECE));
  const length = part.h / count;
  const d = Math.abs(cos) * part.d + Math.abs(sin) * length;
  const h = Math.abs(cos) * length + Math.abs(sin) * part.d;
  return Array.from({ length: count }, (_, i) => {
    // A positive pitch leans the top backwards (−y in the part's own axes)
    const along = (i + 0.5) * length - part.h / 2;
    const y = -sin * along;
    return { ...upright, d, h, x: part.x - y * Math.sin(turn), y: part.y + y * Math.cos(turn), z: part.z + part.h / 2 + cos * along - h / 2 };
  });
}

/** The doors of a floor with their leaf layout. */
export function buildDoors(floor: Floor): WalkDoor[] {
  const walls = new Map(floor.walls.map((wall) => [wall.id, wall]));
  const doors: WalkDoor[] = [];
  for (const opening of floor.openings) {
    const wall = walls.get(opening.wallId);
    const layout = wall ? doorLayout(wall, opening, floor.rooms) : null;
    if (layout) doors.push({ layout, base: floor.elevation / 100 });
  }
  return doors;
}

/** The leaves of the gates in the garden: they open like doors, their posts are ordinary obstacles. */
export function buildGates(floor: Floor): WalkDoor[] {
  return floor.objects.flatMap((object) =>
    gateLayouts(object).map((layout) => ({ layout, base: (floor.elevation + object.elevation) / 100 })));
}

/** The leaf of a door opened by `angle` (radians, 0 = closed) as an obstacle (meters). */
export function doorObstacle(door: WalkDoor, angle: number): Obstacle {
  const { layout, base } = door;
  if (layout.style === 'garage') {
    // A garage door closes the doorway below its lower edge, which rises as it opens
    return {
      polygon: toMeters(doorLeafFootprint(layout, angle)),
      bottom: base + garageDoorClearance(layout, angle / DOOR_OPEN_ANGLE) / 100,
      top: base + Math.max(layout.openingHeight, layout.bottom + 1) / 100,
    };
  }
  return {
    polygon: toMeters(doorLeafFootprint(layout, angle)),
    bottom: base + layout.bottom / 100,
    top: base + (layout.bottom + layout.height) / 100,
  };
}

/** A shutter or blind in front of a door: lowered, it closes the way. */
export interface WalkShade {
  readonly openingId: string;
  readonly polygon: Obstacle['polygon'];
  /** Upper edge above the ground and height of the opening (m). */
  readonly top: number;
  readonly height: number;
  /** Position stored in the plan (0 … 100). */
  readonly stored: number;
}

export function buildShades(floor: Floor): WalkShade[] {
  const base = floor.elevation / 100;
  return floor.openings.flatMap((opening): WalkShade[] => {
    const shade = shadeOf(opening);
    const wall = shade && opening.kind === 'door' ? floor.walls.find((candidate) => candidate.id === opening.wallId) : undefined;
    if (!shade || !wall) return [];
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) || 1;
    const [ux, uy] = [(wall.end.x - wall.start.x) / length, (wall.end.y - wall.start.y) / length];
    const at = (u: number, d: number) => ({ x: (wall.start.x + ux * u - uy * d) / 100, y: (wall.start.y + uy * u + ux * d) / 100 });
    const [from, to] = [opening.offset - opening.width / 2, opening.offset + opening.width / 2];
    return [{
      openingId: opening.id, polygon: [at(from, 4), at(to, 4), at(to, -4), at(from, -4)],
      top: base + (opening.sillHeight + opening.height) / 100, height: opening.height / 100, stored: shade.closed,
    }];
  });
}

/** What the shutters block right now; without states: as stored in the plan. */
export function shadeObstacles(shades: readonly WalkShade[], closed: (shade: WalkShade) => number = (shade) => shade.stored): Obstacle[] {
  return shades.flatMap((shade) => {
    const share = closed(shade) / 100;
    return share > 0 ? [{ polygon: shade.polygon, bottom: shade.top - shade.height * share, top: shade.top }] : [];
  });
}

/**
 * Collision shapes of a floor: all solid wall pieces (door holes stay open, window sills block)
 * and the furniture footprints. Very low objects such as rugs are ignored by the step height.
 */
export function buildObstacles(floor: Floor): Obstacle[] {
  const base = floor.elevation / 100;
  const outlines = computeWallOutlines(floor.walls);
  const caps = computeJointCaps(floor.walls);
  const obstacles: Obstacle[] = [];
  for (const wall of floor.walls) {
    const outline = outlines.get(wall.id);
    if (!outline) continue;
    for (const piece of wallPieces(wall, outline, floor.openings)) {
      obstacles.push({
        polygon: piece.footprint.map((p) => ({ x: p.x / 100, y: p.y / 100 })),
        bottom: base + piece.bottom / 100,
        top: base + piece.top / 100,
      });
    }
    for (const cap of caps.get(wall.id) ?? []) {
      obstacles.push({ polygon: cap.map((p) => ({ x: p.x / 100, y: p.y / 100 })), bottom: base + (roofWall(wall)?.bottom ?? 0) / 100, top: base + wall.height / 100 });
    }
  }
  for (const object of floor.objects) {
    const item = objectItem(object);
    if (item.stair && !item.stair.hatch) {
      // Every step is its own block you can step onto
      for (const part of item.parts) {
        const z = object.scale.z;
        obstacles.push({
          polygon: partFootprint(object, part),
          bottom: base + (object.elevation + part.z * z) / 100,
          top: base + (object.elevation + (part.z + part.h) * z) / 100,
          walkable: part.shape === 'box',
        });
      }
      continue;
    }
    // One brushes past a light switch without getting caught on it
    if (item.platform?.kind === 'void' || item.device) continue;
    // Folding tables block the way as they are at the moment (see buildFoldables)
    if (item.foldable) continue;
    if (item.collision === 'parts') {
      // Only what stands in the way: the trunk, not the crown above your head
      obstacles.push(...partObstacles(object, item, base));
      continue;
    }
    const { height } = objectSize(object, item);
    const solid = solidFootprint(item);
    if (solid) {
      // L-shaped and other non-rectangular furniture: only where it really stands (e.g. not the free corner of a corner sofa)
      for (const rect of solid) {
        obstacles.push({
          polygon: rectCorners(rect).map((corner) => {
            const plan = localToPlan(object, corner);
            return { x: plan.x / 100, y: plan.y / 100 };
          }),
          bottom: base + object.elevation / 100,
          top: base + (object.elevation + height) / 100,
        });
      }
      continue;
    }
    obstacles.push({
      polygon: objectCorners(object).map((p) => ({ x: p.x / 100, y: p.y / 100 })),
      bottom: base + object.elevation / 100,
      top: base + (object.elevation + height) / 100,
    });
  }
  return obstacles;
}

const rectCorners = (rect: FootprintRect): Vec2[] => [
  { x: rect.x - rect.w / 2, y: rect.y - rect.d / 2 },
  { x: rect.x + rect.w / 2, y: rect.y - rect.d / 2 },
  { x: rect.x + rect.w / 2, y: rect.y + rect.d / 2 },
  { x: rect.x - rect.w / 2, y: rect.y + rect.d / 2 },
];

/** Parts starting this high (m) are overhead (tree crown, parasol canopy): you walk and jump below them. */
const OVERHEAD = 1.9;

/** Footprint of one part in meters: a rectangle for boxes, an octagon for round parts. */
export function partFootprint(object: PlacedObject, part: Part): Vec2[] {
  const angle = ((part.rotation ?? 0) * Math.PI) / 180;
  const round = part.shape !== 'box';
  const corners = round
    ? Array.from({ length: 8 }, (_, i) => {
        const a = ((i + 0.5) / 8) * Math.PI * 2;
        return [Math.cos(a), Math.sin(a)] as const;
      })
    : ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const);
  return corners.map(([cx, cy]) => {
    const lx = (cx * part.w) / 2;
    const ly = (cy * part.d) / 2;
    const local = { x: part.x + lx * Math.cos(angle) - ly * Math.sin(angle), y: part.y + lx * Math.sin(angle) + ly * Math.cos(angle) };
    const plan = localToPlan(object, local);
    return { x: plan.x / 100, y: plan.y / 100 };
  });
}

export interface BodyState {
  /** Feet position: x/z on the plan (as Vec2 x/y), y = height of the feet (m). */
  readonly position: Vec2;
  readonly feet: number;
  readonly velocityY: number;
  readonly onGround: boolean;
}

export interface MoveInput {
  /** Desired horizontal movement direction in world space (length 0..1). */
  readonly direction: Vec2;
  readonly run: boolean;
  readonly jump: boolean;
  /** Walking and running speed (m/s); default: PLAYER.walkSpeed / PLAYER.runSpeed. */
  readonly speeds?: { readonly walk: number; readonly run: number };
}

/** Height of the ground below a point for a player whose feet are at `feet` (m). */
export type GroundHeight = (p: Vec2, feet: number) => number;
export const flatGround: GroundHeight = () => 0;

/**
 * Ground of the house: the highest floor, step or wall footprint below the player that can be reached
 * (at most one step height above the feet). Outside the house the terrain is at 0.
 */
export function worldGround(world: WalkWorld): GroundHeight {
  const steps = world.obstacles.filter((o) => o.walkable);
  // The feet cover a small circle: a step counts as soon as the front of the foot is on it
  // (stair treads are about as deep as the player's radius)
  const foot = PLAYER.radius * 0.8;
  return (p, feet) => {
    const reach = feet + PLAYER.stepHeight;
    let ground = world.ground ? world.ground(p) : 0;
    const dug = world.dug?.find((piece) => (piece.open || feet < ground - PLAYER.stepHeight - 0.4) && pointInPolygon(p, piece.polygon));
    if (dug) ground = dug.bottom;
    for (const surface of world.surfaces) {
      if (surface.height <= ground || surface.height > reach) continue;
      if (!touches(p, foot, surface.polygon)) continue;
      if (surface.holes.some((hole) => pointInPolygon(p, hole))) continue;
      ground = surface.height;
    }
    for (const step of steps) {
      if (step.top <= ground || step.top > reach) continue;
      if (touches(p, foot, step.polygon)) ground = step.top;
    }
    return ground;
  };
}

/** Advances the body by `dt` seconds: horizontal movement with wall sliding, then gravity and jumping. */
export function stepBody(
  body: BodyState,
  input: MoveInput,
  obstacles: readonly Obstacle[],
  dt: number,
  ground: GroundHeight = flatGround,
): BodyState {
  const speeds = input.speeds ?? { walk: PLAYER.walkSpeed, run: PLAYER.runSpeed };
  const speed = input.run ? speeds.run : speeds.walk;
  const move = scale(input.direction, speed * dt);
  const position = moveWithCollisions(body.position, move, body.feet, obstacles);

  let velocityY = body.velocityY;
  let onGround = body.onGround;
  if (input.jump && onGround) {
    velocityY = PLAYER.jumpSpeed;
    onGround = false;
  }
  velocityY -= PLAYER.gravity * dt;
  let feet = body.feet + velocityY * dt;
  const groundHeight = ground(position, body.feet);
  if (feet <= groundHeight) {
    feet = groundHeight;
    velocityY = 0;
    onGround = true;
  } else onGround = false;
  return { position, feet, velocityY, onGround };
}

/**
 * Moves a circle and pushes it out of every obstacle it touches, so the player slides along walls.
 * Long moves are split into small steps so the player cannot tunnel through thin walls.
 */
export function moveWithCollisions(start: Vec2, move: Vec2, feet: number, obstacles: readonly Obstacle[]): Vec2 {
  const relevant = obstacles.filter(
    (o) => o.top > feet + PLAYER.stepHeight && o.bottom < feet + PLAYER.height,
  );
  const length = Math.hypot(move.x, move.y);
  const steps = Math.max(1, Math.ceil(length / (PLAYER.radius * 0.4)));
  let position = start;
  for (let i = 0; i < steps; i++) {
    position = add(position, scale(move, 1 / steps));
    position = pushOut(position, PLAYER.radius, relevant);
  }
  return position;
}

/** Resolves overlaps between a circle and convex polygons (a few iterations for corners). */
export function pushOut(center: Vec2, radius: number, obstacles: readonly Obstacle[]): Vec2 {
  let position = center;
  for (let iteration = 0; iteration < 4; iteration++) {
    let moved = false;
    for (const obstacle of obstacles) {
      const resolved = pushOutOfPolygon(position, radius, obstacle.polygon);
      if (resolved) {
        position = resolved;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return position;
}

function pushOutOfPolygon(center: Vec2, radius: number, polygon: readonly Vec2[]): Vec2 | null {
  let closest: Vec2 | null = null;
  let closestDistance = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const projection = projectOnSegment(center, a, b);
    if (projection.distance < closestDistance) {
      closestDistance = projection.distance;
      closest = projection.point;
    }
  }
  if (!closest) return null;
  const inside = pointInPolygon(center, polygon);
  if (!inside && closestDistance >= radius) return null;
  if (closestDistance < 1e-9) return null; // exactly on the edge: ambiguous, the next step resolves it
  const away = normalize(sub(center, closest));
  // Inside the polygon the direction to the closest edge point points inwards -> flip it
  const direction = inside ? scale(away, -1) : away;
  return add(closest, scale(direction, radius + 1e-4));
}

/** True if a circle at `p` is free of all obstacles that block a player standing at `feet`. */
export function isFree(p: Vec2, obstacles: readonly Obstacle[], feet = 0): boolean {
  return obstacles
    .filter((o) => o.top > feet + PLAYER.stepHeight && o.bottom < feet + PLAYER.height)
    .every((o) => !pointInPolygon(p, o.polygon) && minEdgeDistance(p, o.polygon) >= PLAYER.radius - 1e-3);
}

/** True if a circle around `p` overlaps the polygon. */
function touches(p: Vec2, radius: number, polygon: readonly Vec2[]): boolean {
  return pointInPolygon(p, polygon) || minEdgeDistance(p, polygon) < radius;
}

function minEdgeDistance(p: Vec2, polygon: readonly Vec2[]): number {
  let min = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    min = Math.min(min, projectOnSegment(p, polygon[i]!, polygon[(i + 1) % polygon.length]!).distance);
  }
  return min;
}

