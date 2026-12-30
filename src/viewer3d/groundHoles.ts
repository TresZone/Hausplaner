import * as THREE from 'three';
import type { LightWell } from '../model/cellar';
import type { Vec2 } from '../model/types';
import { boundsOf, subtractConvexAll } from '../utils/geometry';
import { CM, MeshBuilder } from './meshBuilder';
import { GROUND_EXTENT } from './terrainScene';

/**
 * Cellars (format 23): the ground and everything lying on it (lawn, aerial photo) is one closed surface. Above a
 * cellar and in light wells it is cut open here, and the shafts themselves are built.
 */

/** The flat ground lying level in the scene (y = 0), with texture coordinates in meters like the ground plane. */
export function flatGroundGeometry(): THREE.BufferGeometry {
  const half = GROUND_EXTENT / 2;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-half, 0, -half, half, 0, -half, half, 0, half, -half, 0, half], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, GROUND_EXTENT, GROUND_EXTENT, GROUND_EXTENT, GROUND_EXTENT, 0, 0, 0], 2));
  geometry.setIndex([0, 2, 1, 0, 3, 2]);
  return geometry;
}

/**
 * The geometry without what lies above the holes (convex, plan cm); its coordinates are those of the scene. Returns
 * the same geometry if no hole touches it.
 */
export function cutHoles(geometry: THREE.BufferGeometry, holes: readonly (readonly Vec2[])[]): THREE.BufferGeometry {
  if (holes.length === 0) return geometry;
  // In meters, like the geometry; × 100 for the geometry helpers, which drop slivers measured in cm
  const boxes = holes.map((hole) => boundsOf(hole)!);
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const count = index ? index.count : position.count;
  const names = Object.keys(geometry.attributes);
  const added = new Map<string, number[]>(names.map((name) => [name, []]));
  let vertices = position.count;
  const kept: number[] = [];
  let touched = false;
  for (let t = 0; t < count; t += 3) {
    const corner = [0, 1, 2].map((k) => (index ? index.getX(t + k) : t + k));
    const triangle = corner.map((i) => ({ x: position.getX(i) / CM, y: position.getZ(i) / CM }));
    const box = boundsOf(triangle)!;
    const near = holes.filter((_, i) => boxes[i]!.minX < box.maxX && boxes[i]!.maxX > box.minX && boxes[i]!.minY < box.maxY && boxes[i]!.maxY > box.minY);
    const [a, b, c] = triangle as [Vec2, Vec2, Vec2];
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    // Upright faces (the edge of a deck) have no area seen from above
    if (near.length === 0 || Math.abs(area) < 1) {
      kept.push(...corner);
      continue;
    }
    touched = true;
    for (const piece of subtractConvexAll(triangle, near)) {
      const first = vertices;
      for (const p of piece) {
        const u = ((b.x - p.x) * (c.y - p.y) - (b.y - p.y) * (c.x - p.x)) / area;
        const v = ((c.x - p.x) * (a.y - p.y) - (c.y - p.y) * (a.x - p.x)) / area;
        const share = [u, v, 1 - u - v];
        for (const name of names) {
          const attribute = geometry.getAttribute(name);
          const values = added.get(name)!;
          for (let k = 0; k < attribute.itemSize; k++) values.push(corner.reduce((sum, i, n) => sum + share[n]! * attribute.getComponent(i, k), 0));
        }
        vertices++;
      }
      const turn = Math.sign(piece.reduce((sum, p, i) => sum + p.x * piece[(i + 1) % piece.length]!.y - p.y * piece[(i + 1) % piece.length]!.x, 0)) === Math.sign(area);
      for (let i = 1; i + 1 < piece.length; i++) kept.push(first, ...(turn ? [first + i, first + i + 1] : [first + i + 1, first + i]));
    }
  }
  if (!touched) return geometry;
  const result = new THREE.BufferGeometry();
  for (const name of names) {
    const attribute = geometry.getAttribute(name);
    const extra = added.get(name)!;
    const array = new Float32Array(attribute.count * attribute.itemSize + extra.length);
    for (let i = 0; i < attribute.count; i++) for (let k = 0; k < attribute.itemSize; k++) array[i * attribute.itemSize + k] = attribute.getComponent(i, k);
    array.set(extra, attribute.count * attribute.itemSize);
    result.setAttribute(name, new THREE.BufferAttribute(array, attribute.itemSize));
  }
  result.setIndex(vertices > 65535 ? new THREE.Uint32BufferAttribute(kept, 1) : new THREE.Uint16BufferAttribute(kept, 1));
  return result;
}

const SHAFT_WALL = 5;
/** Distance between two bars of the grating (cm). */
const GRATING_STEP = 6;

/** Light wells in front of the cellar windows: three walls, a floor and a grating that one can walk over. */
export function buildLightWells(wells: readonly LightWell[], shaft: THREE.Material, steel: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  group.name = 'light-wells';
  const walls = new MeshBuilder();
  const bars = new MeshBuilder();
  for (const { polygon, bottom, top } of wells) {
    const [a, b, , d] = polygon as [Vec2, Vec2, Vec2, Vec2];
    const width = Math.hypot(b.x - a.x, b.y - a.y);
    const depth = Math.hypot(d.x - a.x, d.y - a.y);
    const u = { x: (b.x - a.x) / width, y: (b.y - a.y) / width };
    const v = { x: (d.x - a.x) / depth, y: (d.y - a.y) / depth };
    const slab = (builder: MeshBuilder, u0: number, u1: number, v0: number, v1: number, z0: number, z1: number) =>
      builder.addPrism([[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([p, q]) => ({ x: a.x + u.x * p! + v.x * q!, y: a.y + u.y * p! + v.y * q! })), z0, z1);
    slab(walls, 0, SHAFT_WALL, 0, depth, bottom, top - 1);
    slab(walls, width - SHAFT_WALL, width, 0, depth, bottom, top - 1);
    slab(walls, SHAFT_WALL, width - SHAFT_WALL, depth - SHAFT_WALL, depth, bottom, top - 1);
    slab(walls, 0, width, 0, depth, bottom - 4, bottom);
    const level = top - 1;
    slab(bars, 0, width, 0, 2, level - 3, level);
    slab(bars, 0, width, depth - 2, depth, level - 3, level);
    const count = Math.max(2, Math.round(width / GRATING_STEP));
    for (let i = 0; i <= count; i++) {
      const at = (width * i) / count;
      slab(bars, Math.max(0, at - 0.5), Math.min(width, at + 0.5), 2, depth - 2, level - 2.5, level);
    }
  }
  if (walls.isEmpty) return group;
  for (const [builder, material, name] of [[walls, shaft, 'light-well-shafts'], [bars, steel, 'light-well-gratings']] as const) {
    const mesh = new THREE.Mesh(builder.build(), material);
    mesh.name = name;
    // The slim bars would only draw a flickering pattern into the window
    mesh.castShadow = name === 'light-well-shafts';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
