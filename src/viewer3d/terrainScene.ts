import * as THREE from 'three';
import { isHouseObject } from '../model/housePlacement';
import { floorsBottomUp } from '../model/stairs';
import { hasTerrain, terrainSurface, type TerrainSurface } from '../model/terrain';
import type { Floor, PlacedObject, Project, Vec2 } from '../model/types';
import { computeWallOutlines } from '../model/wallOutlines';
import { objectSize } from '../catalog/placement';
import { type Bounds, boundsOf, pointInPolygon, projectOnSegment } from '../utils/geometry';
import { CM } from './meshBuilder';

/**
 * The terrain in the 3D view (format 12): the ground follows the height points, the garden lies on it, and the
 * house stands on its floors as before. Inside the house the ground is pushed below the floors, so a slope
 * never comes up through a room; where the ground falls away, the walls continue down as a plinth.
 *
 * Plan coordinates in cm; the 3D scene in meters (plan x → x, plan y → z).
 */

/** The ground lies this far below its height (cm), like the flat ground plane, so floors at ±0 do not flicker. */
export const GROUND_OFFSET = -3;
/** Inside the house the ground stays at least this far below the lowest floor (cm). */
const UNDER_FLOOR = 3;

export interface SceneGround {
  readonly surface: TerrainSurface;
  /** Height of the ground (cm above ±0) at a plan point, pushed down inside the house. */
  heightAt(point: Vec2): number;
  /** Height of the terrain without the house (cm). */
  terrainAt(point: Vec2): number;
  /** Floors standing on the ground (elevation ≤ 0), with their footprint: rooms and wall outlines. */
  readonly footprints: readonly Footprint[];
}

export interface Footprint {
  readonly floor: Floor;
  readonly polygons: readonly (readonly Vec2[])[];
  /** Rectangle around the polygons (cm). */
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

const grounds = new WeakMap<Project, SceneGround | null>();

/** The ground of the 3D view, or null for flat ground (no terrain or all points at ±0). */
export function sceneGround(project: Project): SceneGround | null {
  if (grounds.has(project)) return grounds.get(project)!;
  const ground = buildGround(project);
  grounds.set(project, ground);
  return ground;
}

function buildGround(project: Project): SceneGround | null {
  const terrain = project.site.terrain;
  if (!hasTerrain(terrain)) return null;
  const surface = terrainSurface(terrain);
  if (!surface.sloped && Math.abs(surface.minHeight) < 0.5) return null;
  const footprints = floorsBottomUp(project)
    .filter((floor) => floor.elevation <= 0)
    .map((floor) => footprintOf(floor))
    .filter((footprint): footprint is Footprint => footprint !== null);
  const ponds = levelPonds(project, surface);
  const terrainAt = (point: Vec2) => pondGround(point, surface.heightAt(point), ponds);
  const heightAt = (point: Vec2) => {
    let height = terrainAt(point);
    for (const footprint of footprints) {
      if (point.x < footprint.minX || point.x > footprint.maxX || point.y < footprint.minY || point.y > footprint.maxY) continue;
      const limit = footprint.floor.elevation - UNDER_FLOOR;
      if (height > limit && footprint.polygons.some((polygon) => pointInPolygon(point, polygon))) height = limit;
    }
    return height;
  };
  return { surface, heightAt, terrainAt, footprints };
}

/** Water lies level: in a slope the ground is levelled this far around a pond or pool (cm) … */
const POND_LEVEL = 90;
/** … and runs out into the slope up to here (cm). */
const POND_BLEND = 280;
/** Greatest difference along the shore (cm) that is levelled; wider water in a steep slope follows it. */
const POND_MOST = 120;

interface LevelPond {
  readonly polygon: readonly Vec2[];
  readonly bounds: Bounds;
  readonly level: number;
}

function levelPonds(project: Project, surface: TerrainSurface): LevelPond[] {
  return project.site.areas.flatMap(({ kind, polygon }) => {
    if (kind !== 'water' || polygon.length < 3) return [];
    const { min, max } = groundRange(polygon, (point) => surface.heightAt(point));
    return max - min > POND_MOST ? [] : [{ polygon, bounds: boundsOf(polygon)!, level: (min + max) / 2 }];
  });
}

/** Digs the garden level around the ponds: half of the difference is cut off above, the other half filled up below. */
function pondGround(point: Vec2, natural: number, ponds: readonly LevelPond[]): number {
  let height = natural;
  for (const { polygon, bounds, level } of ponds) {
    if (point.x < bounds.minX - POND_BLEND || point.x > bounds.maxX + POND_BLEND || point.y < bounds.minY - POND_BLEND || point.y > bounds.maxY + POND_BLEND) continue;
    let away = 0;
    if (!pointInPolygon(point, polygon)) {
      away = Math.min(...polygon.map((a, i) => projectOnSegment(point, a, polygon[(i + 1) % polygon.length]!).distance));
    }
    const t = Math.min(1, Math.max(0, (away - POND_LEVEL) / (POND_BLEND - POND_LEVEL)));
    height = level + (height - level) * t * t * (3 - 2 * t);
  }
  return height;
}

function footprintOf(floor: Floor): Footprint | null {
  const polygons: Vec2[][] = [...floor.rooms.map((room) => [...room.polygon])];
  for (const outline of computeWallOutlines(floor.walls).values()) polygons.push([...outline]);
  const points = polygons.flat();
  if (points.length === 0) return null;
  return {
    floor,
    polygons,
    minX: Math.min(...points.map((p) => p.x)),
    minY: Math.min(...points.map((p) => p.y)),
    maxX: Math.max(...points.map((p) => p.x)),
    maxY: Math.max(...points.map((p) => p.y)),
  };
}

// ------------------------------------------------------------ garden objects on the slope

/** Changes with the outlines of all ponds: the ground around them depends on it. */
export const pondKey = (project: Project): string =>
  project.site.areas.filter(({ kind }) => kind === 'water').map(({ polygon }) => polygon.map(({ x, y }) => `${x},${y}`).join(' ')).join('|');

const lifted = new WeakMap<Project, Project>();
/** Lifted lowest floors, per floor and terrain: other changes of the project keep the same floor object. */
const liftedFloors = new WeakMap<Floor, { readonly terrain: object; readonly ponds: string; readonly floor: Floor }>();

/**
 * The project as the 3D view shows it: furniture of the garden (trees, hedges, garden furniture, cars) on the
 * lowest floor stands on the slope. Its bottom goes to the lowest point of the ground under it, so nothing
 * floats. Objects in or at the house keep their place. Without terrain: the project itself.
 */
export function projectOnGround(project: Project): Project {
  const cached = lifted.get(project);
  if (cached) return cached;
  const ground = sceneGround(project);
  const lowest = floorsBottomUp(project)[0];
  let result = project;
  if (ground && lowest && project.site.terrain) {
    const terrain = project.site.terrain;
    const ponds = pondKey(project);
    let entry = liftedFloors.get(lowest);
    if (!entry || entry.terrain !== terrain || entry.ponds !== ponds) {
      entry = { terrain, ponds, floor: liftFloor(lowest, ground) };
      liftedFloors.set(lowest, entry);
    }
    if (entry.floor !== lowest) result = { ...project, floors: project.floors.map((floor) => (floor === lowest ? entry.floor : floor)) };
  }
  lifted.set(project, result);
  return result;
}

function liftFloor(floor: Floor, ground: SceneGround): Floor {
  let changed = false;
  const objects = floor.objects.map((object) => {
    if (isHouseObject(floor, object)) return object;
    const lift = objectGroundHeight(object, ground) - floor.elevation;
    if (Math.abs(lift) < 0.5) return object;
    changed = true;
    return { ...object, elevation: object.elevation + lift };
  });
  return changed ? { ...floor, objects } : floor;
}

/** Lowest ground under an object's footprint (corners and middle), cm. */
function objectGroundHeight(object: PlacedObject, ground: SceneGround): number {
  const { width, depth } = objectSize(object);
  const angle = (object.rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const spots = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
    const x = (u! * width) / 2;
    const y = (v! * depth) / 2;
    return { x: object.position.x + x * cos - y * sin, y: object.position.y + x * sin + y * cos };
  });
  return Math.min(...spots.map((spot) => ground.terrainAt(spot)));
}

// ------------------------------------------------------------ ground mesh

/** Size of the whole ground (m), like the flat ground plane. */
export const GROUND_EXTENT = 400;

/**
 * Grid lines along one axis (cm): fine near the house, a little coarser over the terrain points and the plot,
 * and ever wider out to the edge of the ground.
 */
export function gridLines(from: number, to: number, fineFrom: number, fineTo: number, near: number, fine: number, edge: number): number[] {
  const lines = new Set<number>();
  for (let x = Math.floor(from / near) * near; x <= to; x += near) lines.add(Math.round(x));
  lines.add(Math.round(from));
  lines.add(Math.round(to));
  for (let x = fineFrom; x <= fineTo; x += fine) lines.add(Math.round(x));
  lines.add(Math.round(fineTo));
  // Outwards: growing steps
  let step = near;
  for (let x = from; x > -edge; ) {
    step *= 1.35;
    x -= step;
    lines.add(Math.round(Math.max(x, -edge)));
  }
  step = near;
  for (let x = to; x < edge; ) {
    step *= 1.35;
    x += step;
    lines.add(Math.round(Math.min(x, edge)));
  }
  return [...lines].sort((a, b) => a - b);
}

/** Region of the ground with detail (cm): terrain points, house and plot, with a margin. */
export interface GroundRegion {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Parts of the ground per side (see groundTiles). */
const TILES = 8;

/**
 * The ground in parts that share its corners. Finely divided terrain is one of the largest things in the scene,
 * and even indoors all of it would be drawn: of the parts, only the ones in view are.
 */
export function groundTiles(geometry: THREE.BufferGeometry): THREE.BufferGeometry[] {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  if (!index) return [geometry];
  const count = index.count / 3;
  const along = (triangle: number, axis: 0 | 2) =>
    [0, 1, 2].reduce((sum, corner) => sum + position.getComponent(index.getX(3 * triangle + corner), axis), 0);
  // Equal shares in both directions, so the finer area around the house gets smaller parts
  const limits = ([0, 2] as const).map((axis) => {
    const sorted = Float32Array.from({ length: count }, (_, triangle) => along(triangle, axis)).sort();
    return Array.from({ length: TILES - 1 }, (_, k) => sorted[Math.floor(((k + 1) * count) / TILES)]!);
  });
  const parts = new Map<number, number[]>();
  for (let triangle = 0; triangle < count; triangle++) {
    const [column, row] = ([0, 2] as const).map((axis, k) => limits[k]!.filter((limit) => along(triangle, axis) >= limit).length);
    const key = row! * TILES + column!;
    const corners = parts.get(key) ?? [];
    for (let corner = 0; corner < 3; corner++) corners.push(index.getX(3 * triangle + corner));
    parts.set(key, corners);
  }
  const Index = index.array instanceof Uint16Array ? THREE.Uint16BufferAttribute : THREE.Uint32BufferAttribute;
  return [...parts.values()].map((corners) => {
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute);
    part.setIndex(new Index(corners, 1));
    // Only of its own corners: the attributes hold the whole ground
    const box = (part.boundingBox = new THREE.Box3());
    const point = new THREE.Vector3();
    for (const corner of corners) box.expandByPoint(point.fromBufferAttribute(position, corner));
    part.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    return part;
  });
}

/**
 * The ground as one mesh of triangles following the terrain (meters). Texture coordinates in meters like the
 * flat ground plane, so lawns and the ground share the grass texture.
 */
export function groundGeometry(ground: SceneGround, region: GroundRegion): THREE.BufferGeometry {
  const footprint = ground.footprints.reduce(
    (box, f) => ({ minX: Math.min(box.minX, f.minX), minY: Math.min(box.minY, f.minY), maxX: Math.max(box.maxX, f.maxX), maxY: Math.max(box.maxY, f.maxY) }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  );
  const hasHouse = Number.isFinite(footprint.minX);
  const margin = 200;
  const width = region.maxX - region.minX;
  const depth = region.maxY - region.minY;
  // About 250 lines over the region at most; 20 cm around the house, so a slope meets the walls inside them
  const near = Math.max(50, Math.max(width, depth) / 250);
  const fine = 20;
  const edge = (GROUND_EXTENT / 2) * 100;
  const xs = gridLines(region.minX, region.maxX, hasHouse ? footprint.minX - margin : 0, hasHouse ? footprint.maxX + margin : -1, near, fine, edge);
  const ys = gridLines(region.minY, region.maxY, hasHouse ? footprint.minY - margin : 0, hasHouse ? footprint.maxY + margin : -1, near, fine, edge);
  const columns = xs.length;
  const rows = ys.length;
  const positions = new Float32Array(columns * rows * 3);
  const uvs = new Float32Array(columns * rows * 2);
  let k = 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const x = xs[i]!;
      const y = ys[j]!;
      const height = ground.heightAt({ x, y }) + GROUND_OFFSET;
      positions[k * 3] = x * CM;
      positions[k * 3 + 1] = height * CM;
      positions[k * 3 + 2] = y * CM;
      uvs[k * 2] = x * CM + GROUND_EXTENT / 2;
      uvs[k * 2 + 1] = -y * CM + GROUND_EXTENT / 2;
      k++;
    }
  }
  const index: number[] = [];
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < columns - 1; i++) {
      const a = j * columns + i;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      // Facing up: plan y is 3D z, so a → c → b turns counter-clockwise seen from above
      index.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(positions.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

// ------------------------------------------------------------ laying flat things onto the ground

/**
 * Lays a flat geometry (meters, any height) onto the ground: its triangles are split into pieces of at most
 * `step` cm and every corner goes to the ground's height plus `lift` (cm). Texture coordinates are
 * interpolated. Returns a new, non-indexed geometry.
 */
export function drapeGeometry(geometry: THREE.BufferGeometry, heightAt: (point: Vec2) => number, lift: number, step = 100): THREE.BufferGeometry {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = source.getAttribute('position');
  const uv = source.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const positions: number[] = [];
  const uvs: number[] = [];
  const corner = (i: number) => ({ x: position.getX(i), z: position.getZ(i), u: uv ? uv.getX(i) : 0, v: uv ? uv.getY(i) : 0 });
  const push = (p: { x: number; z: number; u: number; v: number }) => {
    positions.push(p.x, (heightAt({ x: p.x / CM, y: p.z / CM }) + lift) * CM, p.z);
    uvs.push(p.u, p.v);
  };
  const mix = (a: ReturnType<typeof corner>, b: ReturnType<typeof corner>, c: ReturnType<typeof corner>, s: number, t: number) => {
    const r = 1 - s - t;
    return { x: a.x * r + b.x * s + c.x * t, z: a.z * r + b.z * s + c.z * t, u: a.u * r + b.u * s + c.u * t, v: a.v * r + b.v * s + c.v * t };
  };
  for (let i = 0; i + 2 < position.count; i += 3) {
    const a = corner(i);
    const b = corner(i + 1);
    const c = corner(i + 2);
    const longest = Math.max(Math.hypot(a.x - b.x, a.z - b.z), Math.hypot(b.x - c.x, b.z - c.z), Math.hypot(c.x - a.x, c.z - a.z)) / CM;
    const n = Math.max(1, Math.min(64, Math.ceil(longest / step)));
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n - row; col++) {
        const s0 = col / n;
        const t0 = row / n;
        const d = 1 / n;
        push(mix(a, b, c, s0, t0));
        push(mix(a, b, c, s0 + d, t0));
        push(mix(a, b, c, s0, t0 + d));
        if (col < n - row - 1) {
          push(mix(a, b, c, s0 + d, t0));
          push(mix(a, b, c, s0 + d, t0 + d));
          push(mix(a, b, c, s0, t0 + d));
        }
      }
    }
  }
  if (source !== geometry) source.dispose();
  const draped = new THREE.BufferGeometry();
  draped.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (uv) draped.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  draped.computeVertexNormals();
  return draped;
}

/** Lowest and highest ground along a polygon's outline and at its middle (cm). */
export function groundRange(polygon: readonly Vec2[], heightAt: (point: Vec2) => number): { min: number; max: number; middle: number } {
  const samples: number[] = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 100));
    for (let k = 0; k < n; k++) samples.push(heightAt({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }));
  });
  const middle = heightAt({
    x: polygon.reduce((sum, p) => sum + p.x, 0) / polygon.length,
    y: polygon.reduce((sum, p) => sum + p.y, 0) / polygon.length,
  });
  samples.push(middle);
  return { min: Math.min(...samples), max: Math.max(...samples), middle };
}

/**
 * Plinth ("Sockel") under the walls of a floor that stands on the ground: where the ground falls below the
 * floor, the walls continue down to the ground (and a bit into it). Null where the ground reaches the floor
 * everywhere.
 */
export function plinthGeometry(footprint: Footprint, ground: SceneGround): THREE.BufferGeometry | null {
  const top = footprint.floor.elevation;
  const outlines = [...computeWallOutlines(footprint.floor.walls).values()];
  const positions: number[] = [];
  for (const outline of outlines) {
    const { min } = groundRange(outline, ground.terrainAt);
    if (min >= top - 1) continue;
    const bottom = min - 30;
    for (let i = 0; i < 4; i++) {
      const a = outline[i]!;
      const b = outline[(i + 1) % 4]!;
      // Vertical side, both windings (the outline's direction is not known)
      const quad = [
        [a.x, bottom, a.y],
        [b.x, bottom, b.y],
        [b.x, top, b.y],
        [a.x, top, a.y],
      ] as const;
      for (const order of [[0, 1, 2, 0, 2, 3], [0, 2, 1, 0, 3, 2]]) {
        for (const index of order) {
          const [x, y, z] = quad[index]!;
          positions.push(x * CM, y * CM, z * CM);
        }
      }
    }
  }
  if (positions.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  // Texture coordinates along the wall and up, in meters
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = position.getX(i) + position.getZ(i);
    uv[i * 2 + 1] = position.getY(i);
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}
