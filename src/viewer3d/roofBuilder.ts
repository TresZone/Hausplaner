import * as THREE from 'three';
import { DEFAULT_MATERIALS } from '../catalog/materials';
import {
  annexParts,
  annexRoofSite,
  convexPieces,
  coveredPieces,
  floorRoofSite,
  outsideOf,
  partAt,
  sideOverhangs,
  siteCorners,
  type RoofSide,
  type RoofSite,
} from '../model/buildingParts';
import { atticOf } from '../model/attic';
import { wallSideRooms } from '../model/surfaces';
import { facadeMaterialId, isLoft } from '../model/building';
import type { Floor, Roof } from '../model/types';
import { computeJointCaps, computeWallOutlines } from '../model/wallOutlines';
import { FLAT_THICKNESS, PARAPET_HEIGHT, PARAPET_WIDTH, ridgeDirection, ROOF_THICKNESS, roofBase, roofBounds, roofRise, roofTurn } from '../model/roofShape';
import { offsetPolygon, polygonArea } from '../utils/geometry';
import type { Vec2 } from '../utils/vec2';
import { CM, MeshBuilder, toWorld } from './meshBuilder';
import type { SurfaceMaterials } from './surfaceMaterials';
import { buildAtticRoof } from './atticScene';
import { buildSolarModules, type SolarMaterials } from './solarBuilder';

/** How far the covering of an automatic flat roof lies above the wall tops (cm). */
const COVER_LIFT = 0.3;
/** Flat roofs with at least this much overhang (cm) have no parapet. */
const PARAPET_MAX_OVERHANG = 5;

export { roofBase, roofBounds, roofRise };

/**
 * Everything on top of a floor, relative to the floor's group:
 * - with a floor above: roofs over the parts that the floor above does not cover (e.g. a garage or granny
 *   flat next to a two-storey house): their own roof (Floor.annexRoofs, format 15) or a plain flat roof, so
 *   they are not open to the sky;
 * - on the top floor: its roof (Floor.roof), if it has one.
 */
export function buildFloorRoof(
  floor: Floor,
  above: Floor | undefined,
  surfaces: SurfaceMaterials,
  fascia: THREE.Material,
  solar?: SolarMaterials,
  /** Turn of the plan against north (degrees): racks on flat roofs face south. */
  north = 0,
  /** Panes of roof windows. */
  glass?: THREE.Material,
): THREE.Group | null {
  if (above) {
    // The space under the roof of an attic floor covers all of it
    if (isLoft(above)) return null;
    const group = new THREE.Group();
    group.name = 'roofs';
    // Parts with their own roof; the plain flat roof leaves out what they cover
    const claimed: Vec2[][] = [];
    const parts = floor.annexRoofs?.length ? annexParts(floor, above) : [];
    for (const annex of floor.annexRoofs ?? []) {
      const part = partAt(parts, annex.at);
      const site = part ? annexRoofSite(floor, above, part, annex) : null;
      if (!site) continue;
      claimed.push(...convexPieces(siteCorners(site, annex)));
      const built = roofWithSolar(floor, annex, site, surfaces, fascia, solar, north);
      if (built) group.add(built);
    }
    const plain = buildUncoveredRoofs(floor, above, surfaces, claimed);
    if (plain) group.add(plain);
    return group.children.length > 0 ? group : null;
  }
  if (!floor.roof) return null;
  const site = floorRoofSite(floor, floor.roof);
  if (site && atticOf(floor)) {
    // The roof comes down into the rooms (model/attic.ts): with holes for windows and dormers
    const group = new THREE.Group();
    group.name = 'roof-and-solar';
    const built = buildAtticRoof(floor, floor.roof, { surfaces, fascia, glass: glass ?? fascia });
    if (built) group.add(built);
    const modules = solar && floor.roof.solar ? buildSolarModules(floor, floor.roof, solar, north, site) : null;
    if (modules) group.add(modules);
    return group;
  }
  return site ? roofWithSolar(floor, floor.roof, site, surfaces, fascia, solar, north) : null;
}

/** A roof with the solar modules on it. */
function roofWithSolar(
  floor: Floor,
  roof: Roof,
  site: RoofSite,
  surfaces: SurfaceMaterials,
  fascia: THREE.Material,
  solar: SolarMaterials | undefined,
  north: number,
): THREE.Group | null {
  const built = buildRoof(floor, roof, surfaces, fascia, site);
  const modules = solar && roof.solar ? buildSolarModules(floor, roof, solar, north, site) : null;
  if (!modules) return built;
  const group = new THREE.Group();
  group.name = 'roof-and-solar';
  if (built) group.add(built);
  group.add(modules);
  return group;
}

/**
 * The areas of the rooms of `floor` that the floor above does not cover (plan cm), as convex pieces:
 * whole rooms next to the upper floor and the parts of rooms that reach out from under it.
 */
export function uncoveredAreas(floor: Floor, above: Floor): Vec2[][] {
  const covered = coveredPieces(above);
  return floor.rooms.flatMap((room) => outsideOf(room.polygon, covered));
}

/**
 * Flat roofs over the parts of a floor that have no floor above. The walls of such a floor already reach
 * up to the next floor (through the ceiling slab), so the roof is the top of that slab with a parapet on
 * the outer walls. Rooms and walls are cut along the outline of the floor above, so a room that sticks out
 * only partly still gets a roof over that part. The covering comes from the floor's own flat roof, if any.
 */
function buildUncoveredRoofs(
  floor: Floor,
  above: Floor,
  surfaces: SurfaceMaterials,
  /** Areas under parts with their own roof (convex pieces, plan cm). */
  claimed: readonly (readonly Vec2[])[] = [],
): THREE.Group | null {
  const covered = [...coveredPieces(above), ...claimed];
  const ceiling = roofBase(floor);
  const top = Math.max(floor.height, ceiling);
  // The covering lies a hair above the wall tops and also covers the inner walls, so the roof is one surface
  const coverHeight = top + COVER_LIFT;
  const cover = new MeshBuilder();
  for (const room of floor.rooms) {
    for (const piece of outsideOf(room.polygon, covered)) addFlatTop(cover, piece, coverHeight);
  }
  // Inner walls are covered like the rooms; outer walls of a room get a parapet where nothing is above them
  const parapets = new MeshBuilder();
  const outlines = computeWallOutlines(floor.walls);
  const caps = computeJointCaps(floor.walls);
  // Joints where three or more walls meet leave a small gap between their outlines, closed by one cap
  // triangle per wall. A joint on an outer wall belongs to the parapet as a whole (also the triangle of the
  // inner wall that ends there), otherwise the parapet would have a notch at every inner wall.
  const joints = new Map<string, { triangles: Vec2[][]; parapet: boolean }>();
  const jointKey = (p: Vec2) => `${Math.round(p.x * 10)},${Math.round(p.y * 10)}`;
  const parapet = (piece: readonly Vec2[]) => parapets.addSlab(piece, top, top + PARAPET_HEIGHT, 0, 0, null);
  for (const wall of floor.walls) {
    if (wall.height < ceiling - 0.5) continue;
    const outline = outlines.get(wall.id);
    if (!outline) continue;
    const sides = wallSideRooms(wall, floor.rooms);
    if (!sides.left && !sides.right) continue;
    const inner = sides.left !== null && sides.right !== null;
    for (const cap of caps.get(wall.id) ?? []) {
      const key = jointKey(cap[2]);
      const joint = joints.get(key) ?? { triangles: [], parapet: false };
      joint.triangles.push([...cap]);
      if (!inner) joint.parapet = true;
      joints.set(key, joint);
    }
    const pieces = outsideOf(outline, covered);
    if (inner) {
      for (const piece of pieces) addFlatTop(cover, piece, coverHeight);
      continue;
    }
    // Parapet: the whole wall outline where nothing is above it (one closed block that meets its neighbours
    // in the same mitred joints as the walls below), otherwise the pieces outside the upper floor
    const area = pieces.reduce((sum, piece) => sum + polygonArea(piece), 0);
    const whole = Math.abs(area - polygonArea(outline)) < 1;
    for (const piece of whole ? [outline] : pieces) parapet(piece);
  }
  for (const joint of joints.values()) {
    for (const triangle of joint.triangles) {
      for (const piece of outsideOf(triangle, covered)) {
        if (joint.parapet) parapet(piece);
        else addFlatTop(cover, piece, coverHeight);
      }
    }
  }
  if (cover.isEmpty && parapets.isEmpty) return null;
  const group = new THREE.Group();
  group.name = 'roof';
  const material = floor.roof?.kind === 'flat' ? floor.roof.materialId : undefined;
  if (!cover.isEmpty) group.add(solid(cover.build(), surfaces.get(material, DEFAULT_MATERIALS.flatRoof, 'wall'), 'roof-covering'));
  if (!parapets.isEmpty) group.add(solid(parapets.build(), facadeMaterial(floor, surfaces), 'roof-gables'));
  return group;
}

/** Up-facing surface over a (possibly concave) polygon at `height` (cm). */
function addFlatTop(builder: MeshBuilder, polygon: readonly Vec2[], height: number): void {
  const contour = polygon.map((p) => new THREE.Vector2(p.x, p.y));
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, [])) {
    const corners = [polygon[i!]!, polygon[j!]!, polygon[k!]!].map((p) => toWorld(p, height));
    const below = corners.reduce((sum, p) => sum.add(p), new THREE.Vector3()).multiplyScalar(1 / 3);
    below.y -= 1;
    builder.addQuad([corners[0]!, corners[1]!, corners[2]!, corners[2]!], below);
  }
}

/**
 * Flat roof that follows the real outline of the house (outer wall faces), so an L-shaped house or a
 * garage sticking out gets no roof over the garden next to it. Returns false when the walls form no closed
 * outline; the caller then uses the rectangle around the walls.
 */
function addFlatRoofOnOutline(site: RoofSite, roof: Roof, cover: MeshBuilder, parapets: MeshBuilder): boolean {
  const { outlines, base } = site;
  if (outlines.length === 0) return false;
  const overhang = Math.max(roof.overhang, 0);
  for (const outline of outlines) {
    // A hair above the wall tops: the room ceilings lie exactly at their height and would flicker against it
    cover.addSlab(overhang > 0 ? offsetPolygon(outline, overhang) : outline, base + COVER_LIFT, base + FLAT_THICKNESS, 0, 1, 1);
    if (overhang >= PARAPET_MAX_OVERHANG) continue;
    // Parapet: a ring along the edge, one block per outline edge
    const inner = offsetPolygon(outline, -PARAPET_WIDTH);
    if (inner.length !== outline.length) continue;
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length;
      parapets.addPrism([outline[i]!, outline[j]!, inner[j]!, inner[i]!], base + FLAT_THICKNESS, base + FLAT_THICKNESS + PARAPET_HEIGHT);
    }
  }
  return true;
}

/**
 * Roof of a floor as 3D meshes (relative to the floor's group): the roof surfaces with the covering on top,
 * a light fascia around the edges and the gable walls in the facade material.
 *
 * Internally the roof is built in "slope coordinates": `along` runs parallel to the ridge,
 * `across` is the direction in which the roof rises and falls.
 */
export function buildRoof(
  floor: Floor,
  roof: Roof,
  surfaces: SurfaceMaterials,
  fascia: THREE.Material,
  /** What the roof covers: by default the whole floor; a part of it for Floor.annexRoofs. */
  site: RoofSite | null = floorRoofSite(floor, roof),
): THREE.Group | null {
  if (!site) return null;
  if (roof.kind === 'flat') {
    const cover = new MeshBuilder();
    const parapets = new MeshBuilder();
    if (addFlatRoofOnOutline(site, roof, cover, parapets)) {
      const group = new THREE.Group();
      group.name = 'roof';
      const covering = surfaces.get(roof.materialId, DEFAULT_MATERIALS.flatRoof, 'wall');
      if (!cover.isEmpty) group.add(solid(cover.build(), [covering, fascia], 'roof-covering'));
      if (!parapets.isEmpty) group.add(solid(parapets.build(), facadeMaterial(floor, surfaces), 'roof-gables'));
      return group;
    }
  }
  const { bounds, base } = site;
  const alongX = ridgeDirection(roof, bounds) === 'x';
  const l0 = alongX ? bounds.minX : bounds.minY;
  const l1 = alongX ? bounds.maxX : bounds.maxY;
  const a0 = alongX ? bounds.minY : bounds.minX;
  const a1 = alongX ? bounds.maxY : bounds.maxX;
  const point = (along: number, across: number, height: number) =>
    alongX
      ? new THREE.Vector3(along * CM, height * CM, across * CM)
      : new THREE.Vector3(across * CM, height * CM, along * CM);
  // Overhang at the start and end along the ridge and across it; none where a part leans against the house
  const overhangs = sideOverhangs(roof, site);
  const oL0 = alongX ? overhangs.minX : overhangs.minY;
  const oL1 = alongX ? overhangs.maxX : overhangs.maxY;
  const oA0 = alongX ? overhangs.minY : overhangs.minX;
  const oA1 = alongX ? overhangs.maxY : overhangs.maxX;
  const slope = roof.kind === 'flat' ? 0 : Math.tan((Math.min(Math.max(roof.pitch, 0), 60) * Math.PI) / 180);
  const thickness = roof.kind === 'flat' ? FLAT_THICKNESS : ROOF_THICKNESS / Math.cos(Math.atan(slope));

  const cover = new MeshBuilder(); // group 0: covering (top), group 1: fascia and underside
  const gables = new MeshBuilder();
  const wallThickness = Math.max(...floor.walls.map((wall) => wall.thickness), 10);

  /** Solid between a sloped underside and the same surface `thickness` higher, from c0 to c1 across. */
  const slab = (c0: number, c1: number, under: (c: number) => number) => {
    const corners = (c: number, lift: number) => [point(l0 - oL0, c, under(c) + lift), point(l1 + oL1, c, under(c) + lift)];
    const [b0a, b0b] = corners(c0, 0);
    const [b1a, b1b] = corners(c1, 0);
    const [t0a, t0b] = corners(c0, thickness);
    const [t1a, t1b] = corners(c1, thickness);
    const all = [b0a!, b0b!, b1a!, b1b!, t0a!, t0b!, t1a!, t1b!];
    const inside = all.reduce((sum, p) => sum.add(p), new THREE.Vector3()).multiplyScalar(1 / all.length);
    cover.addQuad([t0a!, t0b!, t1b!, t1a!], inside, 0);
    cover.addQuad([b0a!, b0b!, b1b!, b1a!], inside, 1);
    cover.addQuad([b0a!, b0b!, t0b!, t0a!], inside, 1);
    cover.addQuad([b1a!, b1b!, t1b!, t1a!], inside, 1);
    cover.addQuad([b0a!, b1a!, t1a!, t0a!], inside, 1);
    cover.addQuad([b0b!, b1b!, t1b!, t0b!], inside, 1);
  };

  /** Gable wall at one end of the roof: polygon in (across, height), as thick as the outer walls. */
  const gable = (outline: ReadonlyArray<[number, number]>, end: 'start' | 'end') => {
    const [from, to] = end === 'start' ? [l0, l0 + wallThickness] : [l1 - wallThickness, l1];
    const near = outline.map(([c, h]) => point(from, c, h));
    const far = outline.map(([c, h]) => point(to, c, h));
    const all = [...near, ...far];
    const inside = all.reduce((sum, p) => sum.add(p), new THREE.Vector3()).multiplyScalar(1 / all.length);
    const n = outline.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      gables.addQuad([near[i]!, near[j]!, far[j]!, far[i]!], inside);
    }
    // End faces (triangles are passed as quads with a repeated corner)
    const face = (points: THREE.Vector3[]) =>
      gables.addQuad(points.length === 3 ? [points[0]!, points[1]!, points[2]!, points[2]!] : points, inside);
    face(near);
    face(far);
  };

  if (roof.kind === 'hip') {
    // Four faces of the same slope: two trapezoids that meet at the ridge and a triangle at each end
    const run = (a1 - a0) / 2;
    const mid = (a0 + a1) / 2;
    const [e0, e1] = [l0 - oL0, l1 + oL1];
    const [c0, c1] = [a0 - oA0, a1 + oA1];
    const top = base + run * slope;
    const low = (over: number) => base - over * slope;
    const [r0, r1] = [point(l0 + run, mid, top), point(l1 - run, mid, top)];
    const [p00, p10, p11, p01] = [point(e0, c0, low(oA0)), point(e1, c0, low(oA0)), point(e1, c1, low(oA1)), point(e0, c1, low(oA1))];
    const lift = new THREE.Vector3(0, thickness * CM, 0);
    const middle = new THREE.Vector3().add(r0).add(r1).add(p00).add(p11).multiplyScalar(0.25);
    const faces = [[p00, p10, r1, r0], [p01, p11, r1, r0], [p00, p01, r0, r0], [p10, p11, r1, r1]];
    for (const face of faces) {
      cover.addQuad(face.map((p) => p.clone().add(lift)), middle, 0);
      // The underside looks down into the roof space
      cover.addQuad(face, middle.clone().setY(middle.y + 100), 1);
    }
    const eave = [p00, p10, p11, p01];
    eave.forEach((p, i) => {
      const q = eave[(i + 1) % 4]!;
      cover.addQuad([p, q, q.clone().add(lift), p.clone().add(lift)], middle, 1);
    });
  } else if (roof.kind === 'gable') {
    const mid = (a0 + a1) / 2;
    slab(a0 - oA0, mid, (c) => base + (c - a0) * slope);
    slab(mid, a1 + oA1, (c) => base + (a1 - c) * slope);
    const rise = (mid - a0) * slope;
    const triangle: Array<[number, number]> = [[a0, base], [a1, base], [mid, base + rise]];
    gable(triangle, 'start');
    gable(triangle, 'end');
  } else if (roof.kind === 'shed') {
    // High side at the start of the span (smaller coordinate), or at the end when flipped
    const highAtStart = !roof.flipped;
    const under = (c: number) => base + (highAtStart ? a1 - c : c - a0) * slope;
    slab(a0 - oA0, a1 + oA1, under);
    const rise = (a1 - a0) * slope;
    const triangle: Array<[number, number]> = highAtStart
      ? [[a0, base], [a1, base], [a0, base + rise]]
      : [[a0, base], [a1, base], [a1, base + rise]];
    gable(triangle, 'start');
    gable(triangle, 'end');
    // Wall along the high side up to the roof
    const wallFrom = highAtStart ? a0 : a1 - wallThickness;
    const wallTo = highAtStart ? a0 + wallThickness : a1;
    const side: Array<[number, number]> = [[wallFrom, base], [wallTo, base], [wallTo, base + rise], [wallFrom, base + rise]];
    const near = side.map(([c, h]) => point(l0, c, h));
    const far = side.map(([c, h]) => point(l1, c, h));
    const all = [...near, ...far];
    const inside = all.reduce((sum, p) => sum.add(p), new THREE.Vector3()).multiplyScalar(1 / all.length);
    for (let i = 0; i < 4; i++) gables.addQuad([near[i]!, near[(i + 1) % 4]!, far[(i + 1) % 4]!, far[i]!], inside);
    gables.addQuad(near, inside);
    gables.addQuad(far, inside);
  } else {
    // Flat roof: a slab on the walls, with a parapet around the edge when there is no overhang (not on
    // sides that lean against the house)
    slab(a0 - oA0, a1 + oA1, () => base);
    if (Math.max(roof.overhang, 0) < PARAPET_MAX_OVERHANG) {
      const top = base + FLAT_THICKNESS;
      const free = (side: 'l0' | 'l1' | 'a0' | 'a1') => {
        const planSide = { l0: alongX ? 'minX' : 'minY', l1: alongX ? 'maxX' : 'maxY', a0: alongX ? 'minY' : 'minX', a1: alongX ? 'maxY' : 'maxX' }[side];
        return !site.attached.includes(planSide as RoofSide);
      };
      const ring: Array<[number, number, number, number, boolean]> = [
        [l0, a0, l1, a0 + PARAPET_WIDTH, free('a0')],
        [l0, a1 - PARAPET_WIDTH, l1, a1, free('a1')],
        [l0, a0, l0 + PARAPET_WIDTH, a1, free('l0')],
        [l1 - PARAPET_WIDTH, a0, l1, a1, free('l1')],
      ];
      for (const [x0, c0, x1, c1, show] of ring) {
        if (!show) continue;
        const footprint = [point(x0, c0, 0), point(x1, c0, 0), point(x1, c1, 0), point(x0, c1, 0)];
        const low = footprint.map((p) => p.clone().setY(top * CM));
        const high = footprint.map((p) => p.clone().setY((top + PARAPET_HEIGHT) * CM));
        const all = [...low, ...high];
        const inside = all.reduce((sum, p) => sum.add(p), new THREE.Vector3()).multiplyScalar(1 / all.length);
        for (let i = 0; i < 4; i++) gables.addQuad([low[i]!, low[(i + 1) % 4]!, high[(i + 1) % 4]!, high[i]!], inside);
        gables.addQuad(high, inside);
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'roof';
  // Built in the roof's own directions, then turned into place (plan clockwise = world counter-clockwise about y)
  group.rotation.y = -roofTurn(roof);
  const covering = surfaces.get(roof.materialId, roof.kind === 'flat' ? DEFAULT_MATERIALS.flatRoof : DEFAULT_MATERIALS.roof, 'wall');
  if (!cover.isEmpty) group.add(solid(cover.build(), [covering, fascia], 'roof-covering'));
  if (!gables.isEmpty) group.add(solid(gables.build(), facadeMaterial(floor, surfaces), 'roof-gables'));
  return group;
}

/** The most common facade material of the floor, so gables match the walls below. */
const facadeMaterial = (floor: Floor, surfaces: SurfaceMaterials): THREE.Material => surfaces.get(facadeMaterialId(floor), DEFAULT_MATERIALS.facade, 'wall');

function solid(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
