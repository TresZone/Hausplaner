import * as THREE from 'three';
import { SPECIAL_MATERIALS } from '../catalog/materials';
import { NEIGHBOUR_HEIGHT, type Parcel, type Site, type SiteArea, type SiteAreaKind, type Vec2 } from '../model/types';
import { CM } from './meshBuilder';
import { polygonShape } from './sceneBuilder';
import type { SurfaceMaterials } from './surfaceMaterials';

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
/** Flat top of a neighbouring house block. */
const NEIGHBOUR_ROOF = 'neighbour-roof';

/** Top of a sidewalk above the street (cm): the curb. */
export const SIDEWALK_HEIGHT = 12;

/** Top of a terrace above the ground (cm); the other areas lie flat on the ground. */
export const TERRACE_HEIGHT = 6;
/** Height of flat areas (cm): between the ground plane (-3) and the room floors (0). */
const FLAT_LEVEL = -2;

/**
 * Garden areas as flat surfaces on the ground; terraces are low wooden decks, sidewalks stand a curb high
 * above the street and neighbouring houses are plain blocks. Later areas lie a tiny bit higher than earlier
 * ones, so overlapping areas do not flicker; streets lie below everything else.
 */
export function buildSite(
  site: Site,
  surfaces: SurfaceMaterials,
  water: THREE.Material,
  selected: ReadonlySet<string>,
  highlight: THREE.Material,
  plot?: PlotMaterials,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'site';
  site.areas.forEach((area, index) => {
    const material = area.kind === 'water' ? water : surfaces.get(SITE_MATERIAL[area.kind], SPECIAL_MATERIALS.grass.id, area.kind === 'neighbour' ? 'wall' : 'floor');
    const roof = area.kind === 'neighbour' ? surfaces.get(NEIGHBOUR_ROOF, SPECIAL_MATERIALS.grass.id, 'floor') : null;
    const mesh = areaMesh(area, index, roof ? [roof, material] : material);
    if (mesh) group.add(mesh);
    if (mesh && selected.has(area.id)) group.add(outline(area, highlight));
  });
  if (plot && site.parcels && site.parcels.length > 0) group.add(buildPlotBoundaries(site.parcels, plot));
  return group;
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
 * neighbours as thin lines. All bands of one kind are merged into one mesh (few draw calls).
 */
export function buildPlotBoundaries(parcels: readonly Parcel[], materials: PlotMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = 'plot';
  const own = parcels.filter((parcel) => parcel.main && parcel.polygon.length >= 3);
  const neighbours = parcels.filter((parcel) => !parcel.main && parcel.polygon.length >= 3);
  const ownBands = bandGeometry(own.map((parcel) => parcel.polygon), PLOT_BAND, FLAT_LEVEL + 0.6);
  if (ownBands) group.add(named(new THREE.Mesh(ownBands, materials.boundary), 'plot-boundary'));
  const neighbourBands = bandGeometry(neighbours.map((parcel) => parcel.polygon), NEIGHBOUR_BAND, FLAT_LEVEL + 0.4);
  if (neighbourBands) group.add(named(new THREE.Mesh(neighbourBands, materials.neighbour), 'plot-neighbours'));
  const corners = own.flatMap((parcel) => parcel.polygon);
  if (corners.length > 0) {
    const stone = new THREE.BoxGeometry(STONE_SIZE * CM, (STONE_HEIGHT - FLAT_LEVEL) * CM, STONE_SIZE * CM);
    const stones = new THREE.InstancedMesh(stone, materials.stone, corners.length);
    const matrix = new THREE.Matrix4();
    corners.forEach((corner, index) => {
      matrix.makeTranslation(corner.x * CM, ((STONE_HEIGHT + FLAT_LEVEL) / 2) * CM, corner.y * CM);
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
  const offset = index * 0.05; // cm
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
    geometry.translate(0, (FLAT_LEVEL - 0.4 + offset * 0.1) * CM, 0);
  } else {
    geometry = new THREE.ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, (FLAT_LEVEL + (area.kind === 'water' ? -0.5 : 0) + offset) * CM, 0);
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `site:${area.id}`;
  mesh.receiveShadow = true;
  mesh.castShadow = area.kind === 'neighbour';
  return mesh;
}

/** Texture coordinates in meters from above (x/z), so the decking boards keep their size. */
function planarUVs(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = position.getX(i);
    uv[i * 2 + 1] = -position.getZ(i) + position.getY(i);
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function outline(area: SiteArea, material: THREE.Material): THREE.Line {
  const height = areaTop(area) + 1;
  const points = [...area.polygon, area.polygon[0]!].map((p) => new THREE.Vector3(p.x * CM, height * CM, p.y * CM));
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material);
  line.name = `site-outline:${area.id}`;
  return line;
}
