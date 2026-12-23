import * as THREE from 'three';
import { frameColorInfo } from '../catalog/doors';
import { DEFAULT_MATERIALS } from '../catalog/materials';
import {
  type Attic,
  type AtticFloor,
  atticOf,
  type CeilingPiece,
  ceilingPieces,
  type Dormer,
  DORMER_WALL,
  intersectConvex,
  LINING,
  RAFTER,
  RAFTER_DEPTH,
  raftersAlong,
  RIDGE_BEAM,
  roofSlopes,
  type RoofWindow,
  SILL_BOARD,
} from '../model/attic';
import { convexPieces, sideOverhangs } from '../model/buildingParts';
import { planeAt, type Plane } from '../model/roofWall';
import type { Floor, Roof, Room } from '../model/types';
import { pointInPolygon, polygonCentroid, subtractConvexAll } from '../utils/geometry';
import type { Vec2 } from '../utils/vec2';
import { CM, MeshBuilder, type SpacePoint, toWorld } from './meshBuilder';
import type { SurfaceMaterials } from './surfaceMaterials';

/**
 * The parts of an attic floor that ordinary floors do not have (model/attic.ts): ceilings that follow the slopes,
 * the roof with holes for windows and dormers, the dormers' own roofs, the roof windows and the rafters of the loft.
 */

const lift = (p: Vec2, plane: Plane, by = 0): SpacePoint => ({ x: p.x, y: p.y, z: planeAt(plane, p) + by });

/** The ceiling of a room under the roof, without the holes of roof windows and `holes` (stairwells, in the flat part). */
export function roomCeilingPieces(attic: Attic, room: Room, holes: readonly (readonly Vec2[])[]): CeilingPiece[] {
  // The lining hangs a little below the roof; the bare rafters of the loft show the boards on them
  const drop = attic.loft ? 0.6 : LINING;
  const lined: Attic = { ...attic, cells: attic.cells.map((cell) => ({ ...cell, plane: { ...cell.plane, c: cell.plane.c - drop } })) };
  const windows = attic.windows.map((window) => window.corners);
  return ceilingPieces(lined, room.polygon).flatMap((piece) =>
    subtractConvexAll(piece.polygon, piece.flat ? holes : windows).filter((polygon) => polygon.length >= 3).map((polygon) => ({ ...piece, polygon })),
  );
}

/** Corners closer than this are the same one, cut twice (cm). */
const SAME_CORNER = 0.05;

/**
 * Makes neighbouring pieces share their corners: corners that were cut twice become one, and corners of a neighbour
 * that lie on an edge are added to it. Otherwise the graphics card can leave hairline cracks along the edge.
 */
export function withSharedCorners(polygons: readonly (readonly Vec2[])[]): Vec2[][] {
  const all: Vec2[] = [];
  const shared = (p: Vec2): Vec2 => {
    const known = all.find((q) => Math.abs(q.x - p.x) < SAME_CORNER && Math.abs(q.y - p.y) < SAME_CORNER);
    if (!known) all.push(p);
    return known ?? p;
  };
  return polygons.map((polygon) => polygon.map(shared)).map((polygon) =>
    polygon.flatMap((a, i) => {
      const b = polygon[(i + 1) % polygon.length]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length < 0.01) return [];
      const between = all
        .map((p) => ({ p, t: ((p.x - a.x) * dx + (p.y - a.y) * dy) / length, d: ((p.y - a.y) * dx - (p.x - a.x) * dy) / length }))
        .filter(({ t, d }) => Math.abs(d) < SAME_CORNER && t > 0.01 && t < length - 0.01)
        .sort((p, q) => p.t - q.t);
      return [a, ...between.filter(({ t }, k) => k === 0 || t - between[k - 1]!.t > 0.01).map(({ p }) => p)];
    }),
  );
}

/** Ceiling of a room under the roof: one mesh facing down, like the flat ceilings (see-through from above). */
export function atticCeiling(attic: Attic, room: Room, holes: readonly (readonly Vec2[])[], material: THREE.Material): THREE.Mesh | null {
  const builder = new MeshBuilder();
  const pieces = roomCeilingPieces(attic, room, holes);
  const outlines = withSharedCorners(pieces.map((piece) => piece.polygon));
  // Where two slopes meet, both must end at exactly the same height too
  const heights = new Map<Vec2, number[]>();
  const sharedHeight = (p: Vec2, z: number): number => {
    const known = heights.get(p) ?? [];
    const same = known.find((other) => Math.abs(other - z) < 2 * SAME_CORNER);
    if (same === undefined) heights.set(p, [...known, z]);
    return same ?? z;
  };
  pieces.forEach((piece, i) => {
    const middle = polygonCentroid(piece.polygon);
    const centre = lift(middle, piece.plane);
    const above = { ...middle, z: centre.z + 10 };
    const corners = outlines[i]!.map((p) => ({ x: p.x, y: p.y, z: sharedHeight(p, planeAt(piece.plane, p)) }));
    corners.forEach((p, k) => builder.addPolygon([centre, p, corners[(k + 1) % corners.length]!], above));
  });
  if (builder.isEmpty) return null;
  const mesh = new THREE.Mesh(builder.build(), material);
  mesh.name = `room-ceiling:${room.id}`;
  return mesh;
}

/** Slabs thicker than this get a second underside (cm); it must lie deeper than the bias of the shadow map (2–3 cm). */
const SEALED_FROM = 8;

/** Solid above a piece of ceiling that keeps the sun out (part of the shadow hull). */
export function addCeilingSlab(builder: MeshBuilder, piece: CeilingPiece, from: number, to: number): void {
  const middle = polygonCentroid(piece.polygon);
  const inside = { ...middle, z: planeAt(piece.plane, middle) + (from + to) / 2 };
  const low = piece.polygon.map((p) => lift(p, piece.plane, from));
  const high = piece.polygon.map((p) => lift(p, piece.plane, to));
  builder.addPolygon(low, inside);
  builder.addPolygon(high, inside);
  // A shadow map records the underside, right at the ceiling, and its bias lets the sun reach a little past it:
  // a bright line on the walls just below. A second underside in the middle of the slab keeps it out.
  if (to - from > SEALED_FROM) builder.addPolygon(piece.polygon.map((p) => lift(p, piece.plane, (from + to) / 2)), { ...middle, z: inside.z + 1000 });
  low.forEach((p, i) => {
    const j = (i + 1) % low.length;
    builder.addPolygon([p, low[j]!, high[j]!, high[i]!], inside);
  });
}

// ------------------------------------------------------------ window boards of dormers

/** The board begins this far inside the frame's wall face and ends this far in front of the wall below it (cm). */
const BOARD_BACK = 0.4;
const BOARD_FRONT = 3.6;

/**
 * Window boards of the dormers of a floor. Where the front stands on the outer wall, the board reaches over the
 * whole wall into the room: the wall itself is cut off along the roof and would show a slanted top there.
 */
export function dormerSills(floor: Pick<Floor, 'openings' | 'rooms'>, attic: Attic): THREE.BufferGeometry | null {
  const builder = new MeshBuilder();
  for (const dormer of attic.dormers) {
    const { front: [a, b], out, window, reveal } = dormer;
    if (!window || !floor.openings.some((opening) => opening.id === dormer.id)) continue;
    const width = Math.hypot(b.x - a.x, b.y - a.y);
    const along = { x: (b.x - a.x) / width, y: (b.y - a.y) / width };
    const at = (u: number, depth: number): Vec2 => ({ x: a.x + along.x * u - out.x * depth, y: a.y + along.y * u - out.y * depth });
    // Lies on the wall, unless the window had to go lower for want of height
    const wallFace = at(width / 2, reveal);
    const covers = reveal > DORMER_WALL && window.sill - SILL_BOARD >= planeAt(dormer.slope, wallFace);
    const from = DORMER_WALL - BOARD_BACK;
    const to = (covers ? reveal : DORMER_WALL) + BOARD_FRONT;
    const strip = [at(DORMER_WALL, from), at(width - DORMER_WALL, from), at(width - DORMER_WALL, to), at(DORMER_WALL, to)];
    for (const room of floor.rooms) {
      for (const piece of convexPieces(room.polygon)) {
        const board = intersectConvex(piece, strip);
        if (board.length >= 3) builder.addSlab(board, window.sill - SILL_BOARD, window.sill);
      }
    }
  }
  return builder.isEmpty ? null : builder.build();
}

// ------------------------------------------------------------ the roof

/** Parts on top of the roof: they lie over the rooms, but get no light from them (RoomLight.attach). */
const OUTDOOR = new Set(['roof-covering', 'dormer-roofs', 'roof-window-casings']);

export interface AtticRoofMaterials {
  readonly surfaces: SurfaceMaterials;
  readonly fascia: THREE.Material;
  readonly glass: THREE.Material;
}

/** The roof over an attic floor, relative to the floor's group. The gables are walls and belong to the floor. */
export function buildAtticRoof(floor: AtticFloor, roof: Roof, { surfaces, fascia, glass }: AtticRoofMaterials): THREE.Group | null {
  const attic = atticOf(floor);
  if (!attic) return null;
  const group = new THREE.Group();
  group.name = 'roof';
  const covering = surfaces.get(roof.materialId, DEFAULT_MATERIALS.roof, 'wall');
  const cover = new MeshBuilder();
  addSlopes(cover, floor, roof, attic);
  for (const dormer of attic.dormers) if (dormer.kind !== 'flat') addDormerRoof(cover, dormer, attic.thickness);
  group.add(solid(cover, [covering, fascia], 'roof-covering'));
  const metal = new MeshBuilder();
  for (const dormer of attic.dormers) if (dormer.kind === 'flat') addDormerRoof(metal, dormer, attic.thickness);
  if (!metal.isEmpty) group.add(solid(metal, [surfaces.get('roof-metal', DEFAULT_MATERIALS.roof, 'wall'), fascia], 'dormer-roofs'));
  if (attic.windows.length > 0) addRoofWindows(group, attic, surfaces, glass);
  if (attic.loft) {
    const rafters = raftersOf(floor, attic);
    if (rafters) {
      const mesh = new THREE.Mesh(rafters, surfaces.door({ id: 'rafter', color: '#dcbf95', roughness: 0.8, wood: true }));
      mesh.name = 'rafters';
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return group;
}

/** The slopes with their overhang: covering on top (group 0), underside and edges (group 1). */
function addSlopes(builder: MeshBuilder, floor: AtticFloor, roof: Roof, attic: Attic): void {
  const slopes = roofSlopes(floor, roof);
  const overhangs = sideOverhangs(roof, attic.site);
  const alongX = roof.ridge === 'x';
  const before = alongX ? overhangs.minX : overhangs.minY;
  const after = alongX ? overhangs.maxX : overhangs.maxY;
  const eave = Math.max(roof.overhang, 0);
  slopes.forEach((slope, i) => {
    const plane = attic.slopes[i]!.plane;
    const high = slopes.length > 1 ? slope.run : slope.run + eave;
    const corners = [
      slope.at(slope.start - before, -eave),
      slope.at(slope.end + after, -eave),
      slope.at(slope.end + after, high),
      slope.at(slope.start - before, high),
    ];
    const middle = slope.at((slope.start + slope.end) / 2, high / 2);
    const inside = lift(middle, plane, attic.thickness / 2);
    const own = (points: readonly Vec2[]) => pointInPolygon(polygonCentroid(points), corners);
    const dormers = attic.dormers.map((dormer) => dormer.outline).filter(own);
    const windows = attic.windows.filter((window) => own(window.corners));
    // A window's hole is square to the slope: on top of the roof it lies a little lower down the slope
    addSheet(builder, corners, [...dormers, ...windows.map((window) => window.corners.map((p) => outwards(p, plane, thicknessAcross(attic))))], plane, attic.thickness, inside, 0);
    addSheet(builder, corners, [...dormers, ...windows.map((window) => window.corners)], plane, 0, inside, 1);
    corners.forEach((p, k) => {
      if (k === 2 && slopes.length > 1) return; // the ridge
      const q = corners[(k + 1) % 4]!;
      builder.addPolygon([lift(p, plane), lift(q, plane), lift(q, plane, attic.thickness), lift(p, plane, attic.thickness)], inside, 1);
    });
  });
}

/** Thickness of the roof square to the slope (cm). */
const thicknessAcross = (attic: Attic): number => attic.thickness / Math.hypot(1, attic.slopes[0]!.plane.a, attic.slopes[0]!.plane.b);

/** The plan point `distance` cm out of the slope, square to it. */
function outwards(p: Vec2, plane: Plane, distance: number): Vec2 {
  const length = Math.hypot(1, plane.a, plane.b);
  return { x: p.x - (plane.a / length) * distance, y: p.y - (plane.b / length) * distance };
}

/** A sloped sheet with holes. Triangulated as a whole, so it has no seams; holes at its edge are cut off piece by piece. */
function addSheet(builder: MeshBuilder, corners: readonly Vec2[], holes: readonly (readonly Vec2[])[], plane: Plane, by: number, inside: SpacePoint, group: number): void {
  const clear = holes.every((hole, i) =>
    hole.every((p) => pointInPolygon(p, corners)) &&
    holes.every((other, j) => i === j || !other.some((p) => pointInPolygon(p, hole)) && !pointInPolygon(polygonCentroid(other), hole)));
  if (clear && holes.length > 0) {
    const all = [corners, ...holes].flat();
    const contour = corners.map((p) => new THREE.Vector2(p.x, p.y));
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, holes.map((hole) => hole.map((p) => new THREE.Vector2(p.x, p.y))))) {
      builder.addPolygon([lift(all[i!]!, plane, by), lift(all[j!]!, plane, by), lift(all[k!]!, plane, by)], inside, group);
    }
    return;
  }
  for (const piece of subtractConvexAll(corners, holes)) builder.addPolygon(piece.map((p) => lift(p, plane, by)), inside, group);
}

/** The dormer's own roof: as thick as the main roof, so both coverings meet in one line. */
function addDormerRoof(builder: MeshBuilder, dormer: Dormer, thickness: number): void {
  for (const cell of dormer.cover) {
    const middle = polygonCentroid(cell.polygon);
    const inside = lift(middle, cell.plane, thickness / 2);
    builder.addPolygon(cell.polygon.map((p) => lift(p, cell.plane, thickness)), inside, 0);
    builder.addPolygon(cell.polygon.map((p) => lift(p, cell.plane)), inside, 1);
    cell.polygon.forEach((p, i) => {
      const q = cell.polygon[(i + 1) % cell.polygon.length]!;
      const meetsSlope = [p, q].every((r) => Math.abs(planeAt(cell.plane, r) - planeAt(dormer.slope, r)) < 0.5);
      const ridge = dormer.cover.some((other) => other !== cell && [p, q].every((r) => Math.abs(planeAt(cell.plane, r) - planeAt(other.plane, r)) < 0.5));
      if (meetsSlope || ridge) return;
      builder.addPolygon([lift(p, cell.plane), lift(q, cell.plane), lift(q, cell.plane, thickness), lift(p, cell.plane, thickness)], inside, 1);
    });
  }
}

// ------------------------------------------------------------ roof windows

/** Frame and sash of a roof window (cm). */
const CASING = 5;
const SASH = 6;
const FLASHING = 11;

/** Position on a roof window: `right` and `up` from its middle, `out` from the underside of the roof (cm). */
type WindowPoint = (right: number, up: number, out: number) => THREE.Vector3;

function addRoofWindows(group: THREE.Group, attic: Attic, surfaces: SurfaceMaterials, glass: THREE.Material): void {
  const depth = thicknessAcross(attic);
  const metal = new MeshBuilder();
  const inner = new MeshBuilder();
  const lining = new MeshBuilder();
  for (const window of attic.windows) {
    const at = windowFrame(window);
    const w = window.width / 2;
    const l = window.length / 2;
    // Flashing on the tiles, casing and the outer half of the sash
    addRing(metal, at, w + FLASHING, l + FLASHING, FLASHING, depth + 0.3, depth + 1.2);
    addRing(metal, at, w, l, CASING, depth - 4, depth + 6);
    addRing(metal, at, w - CASING, l - CASING, SASH - 1, depth + 1.2, depth + 4.4);
    // Seen from inside: the sash with a bar to open it at the top, and the shaft through the roof
    addRing(inner, at, w - 0.2, l - 0.2, CASING + SASH, depth - 5, depth + 1.2);
    addBlock(inner, at, 0, l - CASING - SASH - 1.5, window.width * 0.34, 2, depth - 8.5, depth - 7);
    for (const side of [-1, 1]) addBlock(inner, at, side * window.width * 0.31, l - CASING - SASH - 1.5, 1.4, 2, depth - 8, depth - 4);
    const low = -LINING - 0.2;
    const middle = at(0, 0, depth / 2);
    const edge = [[-w, -l], [w, -l], [w, l], [-w, l]] as const;
    edge.forEach(([x, y], i) => {
      const [u, v] = edge[(i + 1) % 4]!;
      // Seen from the middle of the hole: turned around, so they face it
      const corners = [at(x, y, low), at(u, v, low), at(u, v, depth - 4), at(x, y, depth - 4)];
      const beyond = corners.reduce((sum, p) => sum.add(p), new THREE.Vector3()).multiplyScalar(0.5).sub(middle);
      lining.addQuad(corners, beyond);
    });
    const pane = new MeshBuilder();
    addBlock(pane, at, 0, 0, window.width - 2 * (CASING + SASH) + 2, window.length - 2 * (CASING + SASH) + 2, depth + 1.4, depth + 2.4);
    const mesh = solid(pane, glass, `window-glass:${window.id}`);
    mesh.castShadow = false;
    group.add(mesh);
  }
  group.add(solid(metal, surfaces.door({ id: 'roof-window', color: '#4b5056', roughness: 0.5 }), 'roof-window-casings'));
  const frame = frameColorInfo(attic.frame);
  group.add(solid(inner, surfaces.door({ ...frame, id: `frame-${frame.id}` }), 'roof-window-frames'));
  group.add(solid(lining, surfaces.get(undefined, DEFAULT_MATERIALS.wall, 'wall'), 'roof-window-lining'));
}

function windowFrame(window: RoofWindow): WindowPoint {
  const [a, b, c, d] = window.corners.map((p) => toWorld(p, planeAt(window.plane, p)));
  const middle = new THREE.Vector3().add(a!).add(b!).add(c!).add(d!).multiplyScalar(0.25);
  const right = b!.clone().sub(a!).normalize();
  const up = d!.clone().sub(a!).normalize();
  const out = new THREE.Vector3().crossVectors(right, up).normalize();
  if (out.y < 0) out.negate();
  return (x, y, z) => middle.clone().addScaledVector(right, x * CM).addScaledVector(up, y * CM).addScaledVector(out, z * CM);
}

function addBlock(builder: MeshBuilder, at: WindowPoint, x: number, y: number, w: number, h: number, z0: number, z1: number): void {
  const inside = at(x, y, (z0 + z1) / 2);
  const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [x + (u! * w) / 2, y + (v! * h) / 2] as const);
  const low = ring.map(([u, v]) => at(u, v, z0));
  const high = ring.map(([u, v]) => at(u, v, z1));
  builder.addQuad(low, inside);
  builder.addQuad(high, inside);
  for (let i = 0; i < 4; i++) builder.addQuad([low[i]!, low[(i + 1) % 4]!, high[(i + 1) % 4]!, high[i]!], inside);
}

/** Frame of four bars, `bar` cm wide, whose outer edges lie ±w and ±l from the middle. */
function addRing(builder: MeshBuilder, at: WindowPoint, w: number, l: number, bar: number, z0: number, z1: number): void {
  for (const side of [-1, 1]) {
    addBlock(builder, at, side * (w - bar / 2), 0, bar, 2 * l, z0, z1);
    addBlock(builder, at, 0, side * (l - bar / 2), 2 * (w - bar), bar, z0, z1);
  }
}

// ------------------------------------------------------------ rafters

/** Rafters and the ridge beam under the roof of the loft; they end at windows and dormers. */
function raftersOf(floor: AtticFloor, attic: Attic): THREE.BufferGeometry | null {
  const builder = new MeshBuilder();
  const slopes = roofSlopes(floor);
  const holes = [...attic.windows.map((window) => window.corners), ...attic.dormers.map((dormer) => dormer.outline)];
  slopes.forEach((slope, index) => {
    const plane = attic.slopes[index]!.plane;
    const from = slope.start + slope.wall;
    const to = slope.end - slope.wall;
    // They stand on the floor of the loft
    const low = Math.max(slope.wall, -slope.base / slope.tan);
    const high = slope.run - (slopes.length > 1 ? 5 : slope.wall);
    const block = (a0: number, a1: number, u0: number, u1: number, depth: number) => {
      const corners = [slope.at(a0, u0), slope.at(a1, u0), slope.at(a1, u1), slope.at(a0, u1)];
      const top = corners.map((p) => lift(p, plane, -0.7));
      const bottom = corners.map((p) => lift(p, plane, -depth));
      const inside = lift(slope.at((a0 + a1) / 2, (u0 + u1) / 2), plane, -depth / 2);
      builder.addPolygon(bottom, inside);
      for (let i = 0; i < 4; i++) builder.addPolygon([bottom[i]!, bottom[(i + 1) % 4]!, top[(i + 1) % 4]!, top[i]!], inside);
    };
    for (const along of raftersAlong(slope)) {
      const a0 = Math.max(from, along - RAFTER.width / 2);
      const a1 = Math.min(to, along + RAFTER.width / 2);
      // Free stretches between the holes, found in steps
      const step = 4;
      let start: number | null = null;
      for (let up = low; up <= high + step; up += step) {
        const free = up <= high && !holes.some((hole) => [a0 - 2, a1 + 2].some((a) => pointInPolygon(slope.at(a, up), hole)));
        if (free && start === null) start = up;
        if (!free && start !== null) {
          const end = Math.min(up - step, high);
          if (end - start > 8) block(a0, a1, start, end, RAFTER_DEPTH);
          start = null;
        }
      }
    }
    if (slopes.length > 1 && index === 0) {
      // Ridge beam in the middle, on both sides of the ridge
      const under = attic.ridge - RAFTER_DEPTH;
      builder.addPrism([slope.at(from, slope.run - 6), slope.at(to, slope.run - 6), slope.at(to, slope.run + 6), slope.at(from, slope.run + 6)], under - RIDGE_BEAM, under + 4);
    }
  });
  return builder.isEmpty ? null : builder.build();
}

function solid(builder: MeshBuilder, material: THREE.Material | THREE.Material[], name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(builder.build(), material);
  mesh.name = name;
  mesh.userData.outdoor = OUTDOOR.has(name);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
