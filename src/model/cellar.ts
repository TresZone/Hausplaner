import { pointInPolygon, signedArea } from '../utils/geometry';
import { coveredPieces, outsideOf } from './buildingParts';
import { wallSideRooms } from './surfaces';
import { groundHeightAt } from './terrain';
import type { Floor, Id, Project, Vec2 } from './types';

/**
 * Cellars (format 23): floors below the ground floor. The ground floor keeps its height at ±0, cellars reach
 * down from there. Above them the ground is open (or lawn would grow through the stairwell), and in front of
 * their windows there is a light well where the ground covers the window.
 */

/** A floor at least this far below ±0 (cm) is a cellar; a split level is not. */
const CELLAR_DEPTH = 100;
export const isCellar = (floor: Pick<Floor, 'elevation'>): boolean => floor.elevation <= -CELLAR_DEPTH;

/** Position of the ground floor in a list of floors sorted from bottom to top (0 if there are only cellars). */
export function groundIndex(sorted: readonly Floor[]): number {
  const index = sorted.findIndex((floor) => !isCellar(floor));
  return index < 0 ? Math.max(0, sorted.length - 1) : index;
}

/** The floor at ground level: the garden is drawn and edited there, and what stands outside belongs to it. */
export function groundFloor(project: Pick<Project, 'floors'>): Floor | undefined {
  const sorted = [...project.floors].sort((a, b) => a.elevation - b.elevation);
  return sorted[groundIndex(sorted)];
}

/** Common area of two convex polygons (either winding); empty if they do not overlap. */
export function clipConvex(subject: readonly Vec2[], clip: readonly Vec2[]): Vec2[] {
  // The inside is where the middle of the polygon lies, whichever way it runs
  const middle = { x: clip.reduce((sum, p) => sum + p.x, 0) / clip.length, y: clip.reduce((sum, p) => sum + p.y, 0) / clip.length };
  let result = [...subject];
  for (let i = 0; i < clip.length && result.length >= 3; i++) {
    const a = clip[i]!;
    const b = clip[(i + 1) % clip.length]!;
    const across = (p: Vec2) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    const turn = Math.sign(across(middle));
    const side = (p: Vec2) => turn * across(p);
    const next: Vec2[] = [];
    result.forEach((p, k) => {
      const q = result[(k + 1) % result.length]!;
      const [sp, sq] = [side(p), side(q)];
      if (sp >= 0) next.push(p);
      if (sp * sq < 0) next.push({ x: p.x + ((q.x - p.x) * sp) / (sp - sq), y: p.y + ((q.y - p.y) * sp) / (sp - sq) });
    });
    result = next;
  }
  return result.length >= 3 && Math.abs(signedArea(result)) > 1 ? result : [];
}

/** Outer edge of the topmost cellar as convex pieces; empty without one. */
function cellarPieces(project: Project): Vec2[][] {
  const cellars = project.floors.filter(isCellar);
  return cellars.flatMap(coveredPieces);
}

/**
 * Where the ground is open (convex pieces, plan cm): the cellar below the house and the light wells. What of the
 * cellar reaches out into the garden stays covered by the lawn. `cellarOnly`: the cellar is looked at without the
 * house above it, so all of it is open.
 */
export function openGround(project: Project, cellarOnly = false): (readonly Vec2[])[] {
  const cellar = cellarPieces(project);
  if (cellar.length === 0) return [];
  const ground = groundFloor(project);
  const house = !cellarOnly && ground && !isCellar(ground) ? coveredPieces(ground) : null;
  const dug = house ? house.flatMap((piece) => cellar.map((other) => clipConvex(piece, other)).filter((common) => common.length >= 3)) : cellar;
  return [...dug, ...lightWells(project).map((well) => well.polygon)];
}

/** Room for a light well (cm): how far it reaches from the wall and past the window, and below its sill. */
const WELL_DEPTH = 50;
const WELL_ASIDE = 12;
const WELL_BELOW = 15;

/** Light well in front of a cellar window: a small shaft with a grating at the level of the ground. */
export interface LightWell {
  readonly openingId: Id;
  /** Corners: at the wall left and right, then outside right and left (plan cm). */
  readonly polygon: readonly Vec2[];
  /** Floor and upper edge of the shaft (cm above ±0). */
  readonly bottom: number;
  readonly top: number;
}

export function lightWells(project: Project): LightWell[] {
  const wells: LightWell[] = [];
  const ground = groundFloor(project);
  const house = ground && !isCellar(ground) ? coveredPieces(ground) : [];
  for (const floor of project.floors) {
    if (!isCellar(floor)) continue;
    for (const opening of floor.openings) {
      const wall = floor.walls.find((candidate) => candidate.id === opening.wallId);
      if (opening.kind !== 'window' || !wall) continue;
      const sides = wallSideRooms(wall, floor.rooms);
      if (!sides.left === !sides.right) continue;
      const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) || 1;
      const u = { x: (wall.end.x - wall.start.x) / length, y: (wall.end.y - wall.start.y) / length };
      const at = (along: number, across: number): Vec2 => ({ x: wall.start.x + u.x * along - u.y * across, y: wall.start.y + u.y * along + u.x * across });
      // Outside is where there is no room
      const inner = at(opening.offset, wall.thickness / 2 + 10);
      const room = sides.left ?? sides.right!;
      const out = pointInPolygon(inner, room.polygon) ? -1 : 1;
      const face = (wall.thickness / 2) * out;
      const [from, to] = [opening.offset - opening.width / 2 - WELL_ASIDE, opening.offset + opening.width / 2 + WELL_ASIDE];
      const polygon = [at(from, face), at(to, face), at(to, face + WELL_DEPTH * out), at(from, face + WELL_DEPTH * out)];
      const middle = at(opening.offset, face + (WELL_DEPTH / 2) * out);
      const top = groundHeightAt(project.site.terrain, middle);
      const sill = floor.elevation + opening.sillHeight;
      // On a slope the window may look out above the ground; under the house there is nothing to dig
      if (top < sill + 5 || house.some((piece) => pointInPolygon(middle, piece))) continue;
      wells.push({ openingId: opening.id, polygon, bottom: sill - WELL_BELOW, top });
    }
  }
  return wells;
}

/** Does the ground cover what reaches out of the cellar floor under the house? Then it needs no roof of its own. */
export function isBuried(project: Project, floor: Floor): boolean {
  if (!isCellar(floor)) return false;
  const above = project.floors.filter((other) => other.elevation > floor.elevation).sort((a, b) => a.elevation - b.elevation)[0];
  if (!above) return false;
  const covered = coveredPieces(above);
  const level = above.elevation - 40;
  return floor.rooms.every((room) => outsideOf(room.polygon, covered).every((piece) => piece.every((p) => groundHeightAt(project.site.terrain, p) >= level)));
}
