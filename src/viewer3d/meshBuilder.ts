import * as THREE from 'three';
import type { Vec2 } from '../utils/vec2';

/** Plan centimeters -> 3D meters. Plan x -> world x, plan y -> world z, height -> world y. */
export const CM = 0.01;
export const toWorld = (p: Vec2, height: number): THREE.Vector3 => new THREE.Vector3(p.x * CM, height * CM, p.y * CM);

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
