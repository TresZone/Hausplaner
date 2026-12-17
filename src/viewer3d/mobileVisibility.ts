import * as THREE from 'three';
import type { Floor } from '../model/types';
import { computeWallOutlines } from '../model/wallOutlines';
import { wallPieces } from './wallPieces';
import { toWorld } from './meshBuilder';

// For a convex solid patch, the eye and each edge form a half-space. A
// furnishing is hidden only if the entire world-space box lies strictly
// inside every half-space and on the far side of the patch. A centre ray
// would incorrectly hide things partially visible through doors or windows.
export class Occluder {
  private center = new THREE.Vector3();
  private face = new THREE.Plane();
  private sides: THREE.Plane[];
  private forward = true;
  constructor(
    private points: THREE.Vector3[],
    private oneSided = false,
  ) {
    for (const p of points) this.center.add(p);
    this.center.multiplyScalar(1 / points.length);
    this.sides = points.map(() => new THREE.Plane());
    this.face.setFromCoplanarPoints(points[0]!, points[1]!, points[2]!);
  }
  prepare(eye: THREE.Vector3, near: number) {
    const d = this.face.distanceToPoint(eye);
    // Leave the near plane and inside-wall cases to normal clipping.
    if (!Number.isFinite(d) || Math.abs(d) < near + 0.025 || (this.oneSided && d < 0)) return false;
    this.forward = d > 0;
    for (let i = 0; i < this.points.length; i++) {
      const plane = this.sides[i]!.setFromCoplanarPoints(eye, this.points[i]!, this.points[(i + 1) % this.points.length]!);
      const side = plane.distanceToPoint(this.center);
      if (!Number.isFinite(side) || Math.abs(side) < 0.001) return false;
      if (side < 0) plane.negate();
    }
    return true;
  }
  covers(box: THREE.Box3) {
    if (!inside(this.face, box, !this.forward)) return false;
    for (const side of this.sides) if (!inside(side, box, true)) return false;
    return true;
  }
}
function inside(plane: THREE.Plane, b: THREE.Box3, positive: boolean) {
  const n = plane.normal;
  const x = n.x > 0 === positive ? b.min.x : b.max.x;
  const y = n.y > 0 === positive ? b.min.y : b.max.y;
  const z = n.z > 0 === positive ? b.min.z : b.max.z;
  const d = x * n.x + y * n.y + z * n.z + plane.constant;
  return positive ? d > 0.012 : d < -0.012;
}

export function wallBlockers(floor: Floor) {
  const result: Occluder[] = [];
  const outlines = computeWallOutlines(floor.walls);
  for (const wall of floor.walls) {
    const outline = outlines.get(wall.id);
    if (!outline) continue;
    for (const part of wallPieces(wall, outline, floor.openings)) {
      const [a, b, c, d] = part.footprint;
      const start = { x: (a.x + d.x) * 0.5, y: (a.y + d.y) * 0.5 },
        end = { x: (b.x + c.x) * 0.5, y: (b.y + c.y) * 0.5 };
      const low = floor.elevation + part.bottom,
        high = floor.elevation + part.top;
      if ((end.x - start.x) * (wall.end.x - wall.start.x) + (end.y - start.y) * (wall.end.y - wall.start.y) <= 0) continue;
      result.push(new Occluder([toWorld(start, low), toWorld(end, low), toWorld(end, high), toWorld(start, high)]));
    }
  }
  return result;
}

// Use the actual split surfaces around a stairwell, never the outer bounds
// of the room. Skip concave, degenerate or perforated surfaces.
function slab(mesh: THREE.Mesh, up: boolean) {
  if (!(mesh.geometry instanceof THREE.ShapeGeometry)) return;
  const shape = mesh.geometry.parameters.shapes;
  if (Array.isArray(shape) || shape.holes.length) return;
  const vertices = mesh.geometry.getAttribute('position');
  if (vertices.count < 3 || vertices.count > 32) return;
  const points = Array.from({ length: vertices.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld),
  );
  const cross = new THREE.Vector3(),
    e = new THREE.Vector3(),
    delta = new THREE.Vector3();
  let sign = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    e.subVectors(points[(i + 1) % points.length]!, a);
    for (const b of points) {
      const turn = cross.crossVectors(e, delta.subVectors(b, a)).y;
      if (Math.abs(turn) < 1e-8) continue;
      if (sign && turn * sign < 0) return;
      sign = Math.sign(turn);
    }
  }
  if (!sign) return;
  if (sign > 0 !== up) points.reverse();
  return new Occluder(points, true);
}

export class MobileVisibility {
  private patches: Occluder[] = [];
  private active: Occluder[] = [];
  private targets: { mesh: THREE.InstancedMesh; box: THREE.Box3 }[] = [];
  private hidden: THREE.InstancedMesh[] = [];
  private frustum = new THREE.Frustum();
  private matrix = new THREE.Matrix4();

  collect(content: THREE.Object3D, floors: readonly Floor[]) {
    this.clear();
    this.patches = floors.flatMap(wallBlockers);
    content.updateWorldMatrix(true, true);
    content.traverseVisible((mesh) => {
      if (!(mesh instanceof THREE.Mesh)) return;
      if (mesh instanceof THREE.InstancedMesh && mesh.name.startsWith('furniture:') && mesh.parent?.name === 'furniture') {
        if (!mesh.boundingBox) mesh.computeBoundingBox();
        if (mesh.boundingBox && !mesh.boundingBox.isEmpty()) {
          const box = mesh.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
          this.targets.push({ mesh, box });
        }
      } else if (mesh.name.startsWith('room-floor:') || mesh.name.startsWith('room-ceiling:')) {
        const patch = slab(mesh, mesh.name.startsWith('room-floor:'));
        if (patch) this.patches.push(patch);
      }
    });
  }

  clear() {
    this.restore();
    this.patches.length = this.active.length = this.targets.length = 0;
  }
  private restore() {
    for (const mesh of this.hidden) mesh.visible = true;
    this.hidden.length = 0;
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, draw: () => void) {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.active.length = 0;
    for (const patch of this.patches) if (patch.prepare(camera.position, camera.near)) this.active.push(patch);
    for (const { mesh, box } of this.targets) {
      if (!mesh.visible) continue;
      if (this.frustum.intersectsBox(box)) {
        let hidden = false;
        for (const patch of this.active)
          if (patch.covers(box)) {
            hidden = true;
            break;
          }
        if (!hidden) continue;
      }
      this.hidden.push(mesh);
      mesh.visible = false;
    }
    // Reflections use a different eye. Their nested render starts after the
    // main draw list has been built, so they can use the full furniture set.
    const original = scene.onBeforeRender;
    scene.onBeforeRender = (...args) => {
      if (args[2] !== camera) this.restore();
      original.apply(scene, args);
    };
    try {
      draw();
    } finally {
      scene.onBeforeRender = original;
      this.restore();
    }
  }
}
