import * as THREE from 'three';
import { SPECIAL_MATERIALS } from '../catalog/materials';
import { convexPieces } from '../model/buildingParts';
import { type NeighbourRoof, openEdges } from '../model/neighbourRoof';
import { NEIGHBOUR_HEIGHT, type Parcel, type Site, type SiteArea, type SiteAreaKind, type Vec2 } from '../model/types';
import { CM, MeshBuilder, toWorld } from './meshBuilder';
import { LIVE } from './liveScenery';
import { buildPond } from './pond';
import { polygonShape } from './sceneBuilder';
import { WATER_WITHIN } from './water';
import type { SurfaceMaterials } from './surfaceMaterials';
import { GROUND_EXTENT, GROUND_OFFSET, type DrawnGround, alongGround, drapeGeometry, groundRange } from './terrainScene';

/** Surface material of each kind of garden area (see catalog/materials.ts). */
export const SITE_MATERIAL: Record<Exclude<SiteAreaKind, 'water'>, string> = {
  lawn: SPECIAL_MATERIALS.grass.id,
  terrace: 'garden-decking',
  paving: 'garden-paving',
  gravel: 'garden-gravel',
  bed: 'garden-soil',
  road: 'garden-asphalt',
  sidewalk: 'garden-sidewalk',
  neighbour: 'neighbour-wall',
};
/** Flat top of a neighbouring house, and its pitched roof if the real one is known (format 21). */
const NEIGHBOUR_ROOF = 'neighbour-roof';
const NEIGHBOUR_TILES = 'roof-tiles';

/** Top of a sidewalk above the street (cm): the curb. */
export const SIDEWALK_HEIGHT = 12;

/** Top of a terrace above the ground (cm); the other areas lie flat on the ground. */
export const TERRACE_HEIGHT = 6;
/** Height of flat areas (cm): between the ground plane (-3) and the room floors (0). */
const FLAT_LEVEL = -2;

/**
 * Garden areas as flat surfaces on the ground; terraces are low wooden decks, sidewalks stand a curb high
 * above the street and neighbouring houses have their real roof or are plain blocks. Later areas lie a tiny bit higher than earlier
 * ones, so overlapping areas do not flicker; streets lie below everything else.
 */
export function buildSite(
  site: Site,
  surfaces: SurfaceMaterials,
  pond: PondMaterials,
  selected: ReadonlySet<string>,
  highlight: THREE.Material,
  plot?: PlotMaterials,
  ground: DrawnGround | null = null,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'site';
  site.areas.forEach((area, index) => {
    if (area.kind === 'water') {
      if (area.polygon.length < 3) return;
      group.add(...pondMeshes(area, index, pond, ground));
      if (selected.has(area.id)) group.add(outline(area, highlight, ground));
      return;
    }
    if (area.kind === 'neighbour' && area.roof) {
      group.add(roofedHouse(area, area.roof, surfaces, ground));
      if (selected.has(area.id)) group.add(outline(area, highlight, ground));
      return;
    }
    const material = surfaces.get(SITE_MATERIAL[area.kind], SPECIAL_MATERIALS.grass.id, area.kind === 'neighbour' ? 'wall' : 'floor');
    const roof = area.kind === 'neighbour' ? surfaces.get(NEIGHBOUR_ROOF, SPECIAL_MATERIALS.grass.id, 'floor') : null;
    const mesh = ground ? areaOnSlope(area, index, roof ? [roof, material] : material, ground) : areaMesh(area, index, roof ? [roof, material] : material);
    if (mesh && area.kind === 'lawn' && surfaces.visiting) {
      // Continue the same grass pattern across the edge of a drawn lawn.
      const uv = mesh.geometry.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + GROUND_EXTENT / 2, uv.getY(i) + GROUND_EXTENT / 2);
    }
    if (mesh) group.add(mesh);
    if (mesh && selected.has(area.id)) group.add(outline(area, highlight, ground));
  });
  if (plot && site.parcels && site.parcels.length > 0) {
    // Above the highest flat area, or the lines would disappear under it
    const covered = Math.max(0, ...site.areas.map((area, index) => (BANDS_ABOVE.includes(area.kind) ? areaOffset(area, index) : 0)));
    group.add(buildPlotBoundaries(site.parcels, plot, ground, covered));
  }
  return group;
}

/** Areas that lie flat on the ground, with the plot boundaries on top of them. */
const BANDS_ABOVE: readonly SiteAreaKind[] = ['lawn', 'paving', 'gravel', 'bed', 'road'];

/** Later areas lie a hair above earlier ones (cm); streets hardly rise, so they stay below everything else. */
const areaOffset = (area: SiteArea, index: number): number => index * (area.kind === 'road' ? 0.005 : 0.05);

export interface PondMaterials {
  readonly water: THREE.Material;
  readonly shore: THREE.Material;
}

/** Water and shore of a pond or pool. The water carries the area's name, so clicking it selects the area. */
function pondMeshes(area: SiteArea, index: number, materials: PondMaterials, ground: DrawnGround | null): THREE.Mesh[] {
  const offset = index * 0.05;
  const lift = ground ? GROUND_OFFSET + SLOPE_LIFT - 0.5 : FLAT_LEVEL + 0.4;
  const { water, shore } = buildPond(area.polygon, ground ? (p) => ground.heightAt(p) : () => 0, lift + offset);
  const surface = new THREE.Mesh(water, materials.water);
  surface.name = `site:${area.id}`;
  surface.receiveShadow = true;
  surface.userData[LIVE] = WATER_WITHIN;
  const bank = new THREE.Mesh(shore, materials.shore);
  bank.name = `site-shore:${area.id}`;
  bank.receiveShadow = bank.castShadow = true;
  return [surface, bank];
}

export interface PlotMaterials {
  readonly boundary: THREE.Material;
  readonly stone: THREE.Material;
  readonly neighbour: THREE.Material;
}

/** Width of the boundary band of the own plot and of the neighbours' lines (cm). */
const PLOT_BAND = 10;
const NEIGHBOUR_BAND = 4;
/** Boundary stones: square, a little above the lawn (cm). */
const STONE_SIZE = 14;
const STONE_HEIGHT = 6;

/**
 * Plot boundaries on the ground (format 6): the own plot as a bright band with boundary stones at the corners,
 * neighbours as thin lines, `covered` cm higher than on bare ground. All bands of one kind are merged into one mesh
 * (few draw calls).
 */
export function buildPlotBoundaries(parcels: readonly Parcel[], materials: PlotMaterials, ground: DrawnGround | null = null, covered = 0): THREE.Group {
  const group = new THREE.Group();
  group.name = 'plot';
  const own = parcels.filter((parcel) => parcel.main && parcel.polygon.length >= 3);
  const neighbours = parcels.filter((parcel) => !parcel.main && parcel.polygon.length >= 3);
  const onGround = (geometry: THREE.BufferGeometry | null, level: number) => {
    if (!geometry || !ground) return geometry;
    const draped = drapeGeometry(geometry, ground.grid, GROUND_OFFSET + SLOPE_LIFT + (level - FLAT_LEVEL));
    geometry.dispose();
    return draped;
  };
  const ownBands = onGround(bandGeometry(own.map((parcel) => parcel.polygon), PLOT_BAND, FLAT_LEVEL + 0.6 + covered), FLAT_LEVEL + 0.6 + covered);
  if (ownBands) group.add(named(new THREE.Mesh(ownBands, materials.boundary), 'plot-boundary'));
  const neighbourBands = onGround(bandGeometry(neighbours.map((parcel) => parcel.polygon), NEIGHBOUR_BAND, FLAT_LEVEL + 0.4 + covered), FLAT_LEVEL + 0.4 + covered);
  if (neighbourBands) group.add(named(new THREE.Mesh(neighbourBands, materials.neighbour), 'plot-neighbours'));
  const corners = own.flatMap((parcel) => parcel.polygon);
  if (corners.length > 0) {
    const stone = new THREE.BoxGeometry(STONE_SIZE * CM, (STONE_HEIGHT - FLAT_LEVEL) * CM, STONE_SIZE * CM);
    const stones = new THREE.InstancedMesh(stone, materials.stone, corners.length);
    const matrix = new THREE.Matrix4();
    corners.forEach((corner, index) => {
      const base = ground ? ground.heightAt(corner) : 0;
      matrix.makeTranslation(corner.x * CM, (base + (STONE_HEIGHT + FLAT_LEVEL) / 2) * CM, corner.y * CM);
      stones.setMatrixAt(index, matrix);
    });
    stones.castShadow = true;
    stones.receiveShadow = true;
    group.add(named(stones, 'plot-stones'));
  }
  return group;
}

function named<T extends THREE.Object3D>(object: T, name: string): T {
  object.name = name;
  object.receiveShadow = true;
  return object;
}

/** Flat bands of the given width (cm) along closed polygons, at height `level` (cm), as one geometry. */
function bandGeometry(polygons: ReadonlyArray<readonly Vec2[]>, width: number, level: number): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const half = width / 2;
  for (const polygon of polygons) {
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i]!;
      const b = polygon[(i + 1) % polygon.length]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length < 1) continue;
      // Each side is extended by half the width at both ends, so the corners close without gaps
      const ux = dx / length;
      const uy = dy / length;
      const nx = -uy * half;
      const ny = ux * half;
      const start = { x: a.x - ux * half, y: a.y - uy * half };
      const end = { x: b.x + ux * half, y: b.y + uy * half };
      const quad = [
        [start.x + nx, start.y + ny],
        [end.x + nx, end.y + ny],
        [end.x - nx, end.y - ny],
        [start.x - nx, start.y - ny],
      ] as const;
      // Two triangles facing up (+y in 3D; plan y becomes 3D z)
      for (const index of [0, 1, 2, 0, 2, 3]) {
        const [x, z] = quad[index]!;
        positions.push(x * CM, level * CM, z * CM);
      }
    }
  }
  if (positions.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Roof faces flatter than this (upward share of the normal, about 11°) get the plain cover instead of tiles. */
const FLAT_ROOF = 0.98;

/**
 * A neighbouring house with its real roof (format 21): the roof faces and a wall under each of their outer edges.
 * On a slope it stands on the lowest ground under it.
 */
function roofedHouse(area: SiteArea, roof: NeighbourRoof, surfaces: SurfaceMaterials, ground: DrawnGround | null): THREE.Mesh {
  const [TILES, COVER, WALL] = [0, 1, 2];
  const base = houseBase(area, ground);
  const bottom = ground ? base - 10 : base;
  const builder = new MeshBuilder();
  for (const face of roof) {
    for (const [a, b, c] of convexPieces(face)) {
      const corners = [a!, b!, c!].map((p) => ({ ...p, z: base + p.z }));
      const [p, q, r] = corners.map((corner) => toWorld(corner, corner.z)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const normal = q.clone().sub(p).cross(r.clone().sub(p)).normalize();
      builder.addPolygon(corners, { x: a!.x, y: a!.y, z: bottom - 100 }, Math.abs(normal.y) > FLAT_ROOF ? COVER : TILES);
    }
  }
  for (const [a, b] of openEdges(roof)) {
    const inside = toWorld({ x: (a.x + b.x) / 2 - (b.y - a.y), y: (a.y + b.y) / 2 + (b.x - a.x) }, bottom);
    builder.addQuad([toWorld(a, bottom), toWorld(b, bottom), toWorld(b, base + b.z), toWorld(a, base + a.z)], inside, WALL);
  }
  const geometry = builder.build();
  const all = [
    surfaces.get(NEIGHBOUR_TILES, SPECIAL_MATERIALS.roofTiles.id, 'wall'),
    surfaces.get(NEIGHBOUR_ROOF, SPECIAL_MATERIALS.grass.id, 'floor'),
    surfaces.get(SITE_MATERIAL.neighbour, SPECIAL_MATERIALS.grass.id, 'wall'),
  ];
  // Only the materials in use, so that the list says what the house shows
  const used = geometry.groups.map((part) => part.materialIndex!);
  geometry.groups.forEach((part, index) => (part.materialIndex = index));
  const mesh = new THREE.Mesh(geometry, used.map((index) => all[index]!));
  mesh.name = `site:${area.id}`;
  mesh.receiveShadow = mesh.castShadow = true;
  return mesh;
}

/** Height (cm) of the ground a neighbouring house with a real roof stands on. */
const houseBase = (area: SiteArea, ground: DrawnGround | null): number =>
  ground ? groundRange(area.polygon, ground.heightAt).min + GROUND_OFFSET : 0;

/** Height of the top of an area above the ground (cm): decks, curbs and house blocks stand up. */
export function areaTop(area: SiteArea): number {
  if (area.kind === 'terrace') return TERRACE_HEIGHT;
  if (area.kind === 'sidewalk') return SIDEWALK_HEIGHT;
  if (area.kind === 'neighbour') return area.height ?? NEIGHBOUR_HEIGHT;
  return FLAT_LEVEL;
}

function areaMesh(area: SiteArea, index: number, material: THREE.Material | THREE.Material[]): THREE.Mesh | null {
  if (area.polygon.length < 3) return null;
  const shape = polygonShape(area.polygon);
  const offset = areaOffset(area, index);
  let geometry: THREE.BufferGeometry;
  if (area.kind === 'terrace' || area.kind === 'sidewalk' || area.kind === 'neighbour') {
    geometry = new THREE.ExtrudeGeometry(shape, { depth: (areaTop(area) - FLAT_LEVEL) * CM, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, (FLAT_LEVEL + offset) * CM, 0);
    // Decks and sidewalk slabs keep their size from above; house walls keep the default (along the walls)
    if (area.kind !== 'neighbour') planarUVs(geometry);
  } else if (area.kind === 'road') {
    geometry = new THREE.ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    // Streets lie just below the other flat areas (paths and drives reach onto them)
    geometry.translate(0, (FLAT_LEVEL - 0.4 + offset) * CM, 0);
  } else {
    geometry = new THREE.ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, (FLAT_LEVEL + offset) * CM, 0);
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `site:${area.id}`;
  mesh.receiveShadow = true;
  mesh.castShadow = area.kind === 'neighbour';
  return mesh;
}

/** On a slope, flat areas lie this much above the ground mesh (cm), so the two never flicker. */
const SLOPE_LIFT = 4;

/**
 * A garden area on the sloping ground (format 12): lawns, paths, beds and streets follow the slope;
 * a terrace stays level (a deck on posts) at the highest ground under it; a sidewalk follows the slope a curb
 * high with a curb along its edges; a neighbouring house stands on the lowest ground under it and is as high as
 * given above the ground in its middle.
 */
function areaOnSlope(area: SiteArea, index: number, material: THREE.Material | THREE.Material[], ground: DrawnGround): THREE.Mesh | null {
  if (area.polygon.length < 3) return null;
  const shape = polygonShape(area.polygon);
  const offset = areaOffset(area, index);
  let geometry: THREE.BufferGeometry;
  if (area.kind === 'terrace' || area.kind === 'neighbour') {
    const range = groundRange(area.polygon, ground.heightAt);
    const bottom = range.min + GROUND_OFFSET - 10;
    const top = area.kind === 'terrace' ? range.max + TERRACE_HEIGHT : range.middle + areaTop(area);
    geometry = new THREE.ExtrudeGeometry(shape, { depth: (top - bottom) * CM, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, (bottom + offset) * CM, 0);
    if (area.kind === 'terrace') planarUVs(geometry);
  } else {
    const flat = new THREE.ShapeGeometry(shape);
    flat.rotateX(-Math.PI / 2);
    const lift = area.kind === 'road' ? SLOPE_LIFT - 1 : SLOPE_LIFT;
    const curb = area.kind === 'sidewalk' ? SIDEWALK_HEIGHT - FLAT_LEVEL : 0;
    geometry = drapeGeometry(flat, ground.grid, GROUND_OFFSET + lift + curb + offset);
    flat.dispose();
    if (area.kind === 'sidewalk') geometry = withCurb(geometry, area.polygon, ground, GROUND_OFFSET + lift + offset, curb);
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `site:${area.id}`;
  mesh.receiveShadow = true;
  mesh.castShadow = area.kind === 'neighbour';
  return mesh;
}

/** The curb reaches this far down (cm) from the top of the street: into the ground, so no gap stays open below it. */
const CURB_DEPTH = SLOPE_LIFT + 2;

/** Adds the curb (vertical sides along the outline, from the ground up by `height` cm) to a sidewalk. */
function withCurb(top: THREE.BufferGeometry, polygon: readonly Vec2[], ground: DrawnGround, level: number, height: number): THREE.BufferGeometry {
  const flat = top.toNonIndexed();
  const positions = Array.from(flat.getAttribute('position').array as Float32Array);
  const uvs = Array.from((flat.getAttribute('uv')?.array as Float32Array | undefined) ?? []);
  const smooth = flat.getAttribute('normal').array;
  flat.dispose();
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length]!;
    let along = 0;
    const points = alongGround(a, b, ground.grid);
    for (let k = 1; k < points.length; k++) {
      const [p, q] = [points[k - 1]!, points[k]!];
      const start = along;
      along += Math.hypot(q.x - p.x, q.y - p.y);
      const hp = ground.heightAt(p) + level;
      const hq = ground.heightAt(q) + level;
      const quad = [
        [p.x, hp - CURB_DEPTH, p.y],
        [q.x, hq - CURB_DEPTH, q.y],
        [q.x, hq + height, q.y],
        [p.x, hp + height, p.y],
      ] as const;
      for (const order of [[0, 1, 2, 0, 2, 3], [0, 2, 1, 0, 3, 2]]) {
        for (const index of order) {
          const [x, y, z] = quad[index]!;
          positions.push(x * CM, y * CM, z * CM);
          uvs.push((index === 1 || index === 2 ? along : start) * CM, y * CM);
        }
      }
    }
  });
  top.dispose();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  // The slab keeps the smooth light of the ground under it; only the curb has hard edges
  geometry.getAttribute('normal').array.set(smooth);
  return geometry;
}

/** Texture coordinates in meters from above (x/z), so the decking boards keep their size. */
function planarUVs(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    // On a vertical edge a top projection collapses the UV triangle. Project
    // along the edge instead, so the normal map always has a tangent frame.
    if (Math.abs(normal.getY(i)) < 0.5) {
      uv[i * 2] = z * normal.getX(i) - x * normal.getZ(i);
      uv[i * 2 + 1] = position.getY(i);
    } else {
      uv[i * 2] = x;
      uv[i * 2 + 1] = -z;
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function outline(area: SiteArea, material: THREE.Material, ground: DrawnGround | null): THREE.Line {
  if (area.kind === 'neighbour' && area.roof) {
    const base = houseBase(area, ground) + 2;
    const edges = area.roof.flatMap((face) => face.flatMap((p, i) => [p, face[(i + 1) % face.length]!]));
    const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(edges.map((p) => toWorld(p, base + p.z))), material);
    lines.name = `site-outline:${area.id}`;
    return lines;
  }
  const height = areaTop(area) + 1;
  const ring = [...area.polygon, area.polygon[0]!];
  let points: THREE.Vector3[];
  if (ground) {
    // Along the slope: a point at every edge of the ground's triangles
    const { max } = groundRange(area.polygon, ground.heightAt);
    const flat = area.kind === 'terrace' || area.kind === 'neighbour';
    points = ring.slice(1).flatMap((b, i) =>
      alongGround(ring[i]!, b, ground.grid).map((p) => new THREE.Vector3(p.x * CM, ((flat ? max : ground.heightAt(p)) + height + SLOPE_LIFT) * CM, p.y * CM)),
    );
  } else points = ring.map((p) => new THREE.Vector3(p.x * CM, height * CM, p.y * CM));
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material);
  line.name = `site-outline:${area.id}`;
  return line;
}
