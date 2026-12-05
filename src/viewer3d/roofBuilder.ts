import * as THREE from 'three';
import { DEFAULT_MATERIALS } from '../catalog/materials';
import { detectOutlines } from '../model/rooms';
import { wallSideRooms } from '../model/surfaces';
import type { Floor, Roof } from '../model/types';
import { computeJointCaps, computeWallOutlines } from '../model/wallOutlines';
import { boundsOf, offsetPolygon, polygonArea, subtractConvexAll, type Bounds } from '../utils/geometry';
import { rotate, type Vec2 } from '../utils/vec2';
import { CM, MeshBuilder, toWorld } from './meshBuilder';
import type { SurfaceMaterials } from './surfaceMaterials';

/** Thickness of the roof (rafters + covering), measured vertically (cm). */
const ROOF_THICKNESS = 22;
/** Thickness of a flat roof slab and height of its parapet (cm). */
const FLAT_THICKNESS = 30;
const PARAPET_HEIGHT = 35;
const PARAPET_WIDTH = 20;
/** How far the covering of an automatic flat roof lies above the wall tops (cm). */
const COVER_LIFT = 0.3;
/** Flat roofs with at least this much overhang (cm) have no parapet. */
const PARAPET_MAX_OVERHANG = 5;

/** Turn of the roof in the plan (radians, clockwise); 0 = ridge along x or y as stored. */
const roofTurn = (roof: Roof | undefined): number => ((roof?.angle ?? 0) * Math.PI) / 180;

/**
 * Rectangle around the outer faces of a floor's walls (plan cm), or null without walls.
 * For a turned roof (Roof.angle) the rectangle is measured in the roof's own, turned directions.
 */
export function roofBounds(floor: Floor, roof?: Roof): Bounds | null {
  const turn = roofTurn(roof);
  const points = [...computeWallOutlines(floor.walls).values()].flat();
  return boundsOf(turn === 0 ? points : points.map((p) => rotate(p, -turn)));
}

/** Height of the wall tops the roof sits on, relative to the floor (cm). */
export function roofBase(floor: Floor): number {
  return floor.walls.reduce((max, wall) => Math.max(max, wall.height), 0);
}

/** Height from the wall tops to the ridge (cm); 0 for flat roofs. */
export function roofRise(roof: Roof, bounds: Bounds): number {
  if (roof.kind === 'flat') return 0;
  const span = roof.ridge === 'x' ? bounds.maxY - bounds.minY : bounds.maxX - bounds.minX;
  const run = roof.kind === 'gable' ? span / 2 : span;
  return run * Math.tan((Math.min(Math.max(roof.pitch, 0), 60) * Math.PI) / 180);
}

/**
 * Everything on top of a floor, relative to the floor's group:
 * - with a floor above: flat roofs over the rooms that the floor above does not cover (e.g. a garage or
 *   granny flat next to a two-storey house), so they are not open to the sky;
 * - on the top floor: its roof (Floor.roof), if it has one.
 */
export function buildFloorRoof(
  floor: Floor,
  above: Floor | undefined,
  surfaces: SurfaceMaterials,
  fascia: THREE.Material,
): THREE.Group | null {
  if (above) return buildUncoveredRoofs(floor, above, surfaces);
  return floor.roof ? buildRoof(floor, floor.roof, surfaces, fascia) : null;
}

/** A simple (possibly concave) polygon as convex pieces (triangles). */
function convexPieces(polygon: readonly Vec2[]): Vec2[][] {
  if (polygon.length < 3) return [];
  const contour = polygon.map((p) => new THREE.Vector2(p.x, p.y));
  return THREE.ShapeUtils.triangulateShape(contour, []).map(([i, j, k]) => [polygon[i!]!, polygon[j!]!, polygon[k!]!]);
}

/**
 * The parts of `polygon` (plan cm) that lie outside the outline of the floor above, as convex pieces.
 * A room may stick out only partly (a hallway reaching beyond the upper floor): only that part counts.
 */
function outsideOf(polygon: readonly Vec2[], above: readonly (readonly Vec2[])[]): Vec2[][] {
  // Slivers along shared edges are rounding noise
  return convexPieces(polygon)
    .flatMap((piece) => subtractConvexAll(piece, above))
    .filter((piece) => polygonArea(piece) >= 1);
}

/** Convex pieces of the outlines of `above` (outer wall faces), used to cut away what it covers. */
const coveredPieces = (above: Floor): Vec2[][] => detectOutlines(above.walls).flatMap(convexPieces);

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
function buildUncoveredRoofs(floor: Floor, above: Floor, surfaces: SurfaceMaterials): THREE.Group | null {
  const covered = coveredPieces(above);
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
function addFlatRoofOnOutline(floor: Floor, roof: Roof, cover: MeshBuilder, parapets: MeshBuilder): boolean {
  const outlines = detectOutlines(floor.walls);
  if (outlines.length === 0) return false;
  const base = roofBase(floor);
  const overhang = Math.max(roof.overhang, 0);
  for (const outline of outlines) {
    cover.addSlab(overhang > 0 ? offsetPolygon(outline, overhang) : outline, base, base + FLAT_THICKNESS, 0, 1, 1);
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
export function buildRoof(floor: Floor, roof: Roof, surfaces: SurfaceMaterials, fascia: THREE.Material): THREE.Group | null {
  if (roof.kind === 'flat') {
    const cover = new MeshBuilder();
    const parapets = new MeshBuilder();
    if (addFlatRoofOnOutline(floor, roof, cover, parapets)) {
      const group = new THREE.Group();
      group.name = 'roof';
      const covering = surfaces.get(roof.materialId, DEFAULT_MATERIALS.flatRoof, 'wall');
      if (!cover.isEmpty) group.add(solid(cover.build(), [covering, fascia], 'roof-covering'));
      if (!parapets.isEmpty) group.add(solid(parapets.build(), facadeMaterial(floor, surfaces), 'roof-gables'));
      return group;
    }
  }
  const bounds = roofBounds(floor, roof);
  if (!bounds) return null;
  const base = roofBase(floor);
  const alongX = roof.ridge === 'x';
  const l0 = alongX ? bounds.minX : bounds.minY;
  const l1 = alongX ? bounds.maxX : bounds.maxY;
  const a0 = alongX ? bounds.minY : bounds.minX;
  const a1 = alongX ? bounds.maxY : bounds.maxX;
  const point = (along: number, across: number, height: number) =>
    alongX
      ? new THREE.Vector3(along * CM, height * CM, across * CM)
      : new THREE.Vector3(across * CM, height * CM, along * CM);
  const o = Math.max(roof.overhang, 0);
  const slope = Math.tan((Math.min(Math.max(roof.pitch, 0), 60) * Math.PI) / 180);
  const thickness = ROOF_THICKNESS / Math.cos(Math.atan(slope));

  const cover = new MeshBuilder(); // group 0: covering (top), group 1: fascia and underside
  const gables = new MeshBuilder();
  const wallThickness = Math.max(...floor.walls.map((wall) => wall.thickness), 10);

  /** Solid between a sloped underside and the same surface `thickness` higher, from c0 to c1 across. */
  const slab = (c0: number, c1: number, under: (c: number) => number) => {
    const corners = (c: number, lift: number) => [point(l0 - o, c, under(c) + lift), point(l1 + o, c, under(c) + lift)];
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

  if (roof.kind === 'gable') {
    const mid = (a0 + a1) / 2;
    slab(a0 - o, mid, (c) => base + (c - a0) * slope);
    slab(mid, a1 + o, (c) => base + (a1 - c) * slope);
    const rise = (mid - a0) * slope;
    const triangle: Array<[number, number]> = [[a0, base], [a1, base], [mid, base + rise]];
    gable(triangle, 'start');
    gable(triangle, 'end');
  } else if (roof.kind === 'shed') {
    // High side at the start of the span (smaller coordinate), or at the end when flipped
    const highAtStart = !roof.flipped;
    const under = (c: number) => base + (highAtStart ? a1 - c : c - a0) * slope;
    slab(a0 - o, a1 + o, under);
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
    // Flat roof: a slab on the walls, with a parapet around the edge when there is no overhang
    slab(a0 - o, a1 + o, () => base);
    if (o < 5) {
      const top = base + FLAT_THICKNESS;
      const ring: Array<[number, number, number, number]> = [
        [l0, a0, l1, a0 + PARAPET_WIDTH],
        [l0, a1 - PARAPET_WIDTH, l1, a1],
        [l0, a0, l0 + PARAPET_WIDTH, a1],
        [l1 - PARAPET_WIDTH, a0, l1, a1],
      ];
      for (const [x0, c0, x1, c1] of ring) {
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
function facadeMaterial(floor: Floor, surfaces: SurfaceMaterials): THREE.Material {
  const counts = new Map<string | undefined, number>();
  for (const wall of floor.walls) {
    const rooms = wallSideRooms(wall, floor.rooms);
    if (!rooms.left) counts.set(wall.materialLeftId, (counts.get(wall.materialLeftId) ?? 0) + 1);
    if (!rooms.right) counts.set(wall.materialRightId, (counts.get(wall.materialRightId) ?? 0) + 1);
  }
  let best: string | undefined;
  let bestCount = -1;
  for (const [id, count] of counts) {
    if (count > bestCount) {
      best = id;
      bestCount = count;
    }
  }
  return surfaces.get(best, DEFAULT_MATERIALS.facade, 'wall');
}

function solid(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
