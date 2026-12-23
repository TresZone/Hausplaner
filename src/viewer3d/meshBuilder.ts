import * as THREE from 'three';
import type { Vec2 } from '../utils/vec2';

/** Plan centimeters -> 3D meters. Plan x -> world x, plan y -> world z, height -> world y. */
export const CM = 0.01;
export const toWorld = (p: Vec2, height: number): THREE.Vector3 => new THREE.Vector3(p.x * CM, height * CM, p.y * CM);

/** Point in the plan with its height above the floor (cm). */
export interface SpacePoint extends Vec2 {
  readonly z: number;
}

/**
 * Collects flat-shaded quads into one BufferGeometry (one draw call per material group),
 * which is much faster than one mesh per wall.
 */
export class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly indices: number[][] = [];

  /**
   * Adds a quad. `inside` is a point inside the solid; the face is oriented so that it points away from it.
   */
  addQuad(corners: readonly THREE.Vector3[], inside: THREE.Vector3, group = 0): void {
    const [a, b, c, d] = corners;
    if (!a || !b || !c || !d) return;
    const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (normal.lengthSq() < 1e-12) {
      normal.subVectors(c, a).cross(new THREE.Vector3().subVectors(d, a));
      if (normal.lengthSq() < 1e-12) return;
    }
    normal.normalize();
    const center = new THREE.Vector3().add(a).add(b).add(c).add(d).multiplyScalar(0.25);
    const outward = normal.dot(new THREE.Vector3().subVectors(center, inside)) >= 0;
    const ordered = outward ? [a, b, c, d] : [a, d, c, b];
    if (!outward) normal.negate();

    const base = this.positions.length / 3;
    // Texture coordinates in meters, so textures keep their real size on every wall:
    // vertical faces use the horizontal direction along the face and the height, flat faces use x/z.
    // Sloped faces (roofs) use the direction along the slope, so roof tiles are not stretched.
    const vertical = Math.abs(normal.y) < 0.05;
    const sloped = !vertical && Math.abs(normal.y) < 0.98;
    const tangent = vertical || sloped ? new THREE.Vector3(-normal.z, 0, normal.x).normalize() : null;
    const slope = sloped && tangent ? new THREE.Vector3().crossVectors(normal, tangent).normalize() : null;
    if (slope && slope.y < 0) slope.negate();
    for (const p of ordered) {
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(normal.x, normal.y, normal.z);
      if (slope && tangent) this.uvs.push(p.x * tangent.x + p.z * tangent.z, p.dot(slope));
      else if (tangent) this.uvs.push(p.x * tangent.x + p.z * tangent.z, p.y);
      else this.uvs.push(p.x, -p.z);
    }
    const list = (this.indices[group] ??= []);
    list.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Flat convex polygon with corners in plan cm and height (cm); faces away from `inside` like addQuad. */
  addPolygon(corners: readonly SpacePoint[], inside: SpacePoint, group = 0): void {
    const middle = toWorld(inside, inside.z);
    const world = corners.map((p) => toWorld(p, p.z));
    if (world.length === 4) {
      this.addQuad(world, middle, group);
      return;
    }
    for (let i = 1; i + 1 < world.length; i++) this.addQuad([world[0]!, world[i]!, world[i + 1]!, world[i + 1]!], middle, group);
  }

  /**
   * Solid from a footprint polygon between two heights (cm).
   * `sideGroup` is one material group for all sides or one per footprint edge (edge i runs from corner i to i+1).
   */
  addPrism(
    footprint: readonly Vec2[],
    bottom: number,
    top: number,
    sideGroup: number | readonly number[] = 0,
    topGroup = 0,
    bottomGroup = topGroup,
  ): void {
    const low = footprint.map((p) => toWorld(p, bottom));
    const high = footprint.map((p) => toWorld(p, top));
    const inside = new THREE.Vector3();
    for (const p of [...low, ...high]) inside.add(p);
    inside.multiplyScalar(1 / (low.length + high.length));
    const n = footprint.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const group = typeof sideGroup === 'number' ? sideGroup : (sideGroup[i] ?? 0);
      this.addQuad([low[i]!, low[j]!, high[j]!, high[i]!], inside, group);
    }
    this.addQuad(high, inside, topGroup);
    this.addQuad(low, inside, bottomGroup);
  }

  /**
   * Solid from any simple polygon (also concave, e.g. an L-shaped house) between two heights (cm).
   * The top and bottom are triangulated; `bottomGroup` null leaves the bottom open (it lies on the walls).
   */
  addSlab(polygon: readonly Vec2[], bottom: number, top: number, topGroup = 0, sideGroup = 0, bottomGroup: number | null = topGroup): void {
    if (polygon.length < 3 || top <= bottom) return;
    let area = 0;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i]!;
      const b = polygon[(i + 1) % polygon.length]!;
      area += a.x * b.y - b.x * a.y;
    }
    // Inward direction of an edge: left of it for positive area (as room polygons), right otherwise
    const inwardSign = area > 0 ? 1 : -1;
    const n = polygon.length;
    for (let i = 0; i < n; i++) {
      const a = polygon[i]!;
      const b = polygon[(i + 1) % n]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 1e-6) continue;
      const inward = { x: (-(b.y - a.y) / length) * inwardSign, y: ((b.x - a.x) / length) * inwardSign };
      const inside = toWorld({ x: (a.x + b.x) / 2 + inward.x, y: (a.y + b.y) / 2 + inward.y }, (bottom + top) / 2);
      this.addQuad([toWorld(a, bottom), toWorld(b, bottom), toWorld(b, top), toWorld(a, top)], inside, sideGroup);
    }
    const contour = polygon.map((p) => new THREE.Vector2(p.x, p.y));
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const triangle = [polygon[i!]!, polygon[j!]!, polygon[k!]!];
      const center = { x: (triangle[0]!.x + triangle[1]!.x + triangle[2]!.x) / 3, y: (triangle[0]!.y + triangle[1]!.y + triangle[2]!.y) / 3 };
      const middle = toWorld(center, (bottom + top) / 2);
      const high = triangle.map((p) => toWorld(p, top));
      this.addQuad([high[0]!, high[1]!, high[2]!, high[2]!], middle, topGroup);
      if (bottomGroup !== null) {
        const low = triangle.map((p) => toWorld(p, bottom));
        this.addQuad([low[0]!, low[1]!, low[2]!, low[2]!], middle, bottomGroup);
      }
    }
  }

  get isEmpty(): boolean {
    return this.positions.length === 0;
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    const all: number[] = [];
    this.indices.forEach((list, group) => {
      if (!list || list.length === 0) return;
      geometry.addGroup(all.length, list.length, group);
      for (const index of list) all.push(index);
    });
    geometry.setIndex(all);
    geometry.computeBoundingSphere();
    return geometry;
  }
}
