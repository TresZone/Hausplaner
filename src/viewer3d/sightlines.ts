import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

/** A wall, floor or ceiling with its triangles sorted by place, so a sight line only meets the few around it. */
interface Barrier {
  readonly mesh: THREE.Mesh;
  /** Built with the first sight line. */
  tree?: MeshBVH;
  readonly toLocal: THREE.Matrix4;
}

/** Tells whether walls, floors or ceilings stand between two points (furniture and door leaves do not count). */
export class Sightlines {
  private barriers: Barrier[] = [];
  private readonly ray = new THREE.Ray();
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();

  /** Finds the walls, floors and ceilings after the scene was built. */
  collect(root: THREE.Object3D): void {
    this.barriers = [];
    root.traverse((object) => {
      if (
        object instanceof THREE.Mesh &&
        (object.name === 'walls' || object.name.startsWith('room-ceiling:') || object.name.startsWith('room-floor:'))
      )
        this.barriers.push({ mesh: object, toLocal: new THREE.Matrix4() });
    });
    this.refresh();
  }

  /** Call before a series of checks in case the house was moved. */
  refresh(): void {
    for (const { mesh, toLocal } of this.barriers) {
      mesh.updateWorldMatrix(true, false);
      toLocal.copy(mesh.matrixWorld).invert();
    }
  }

  isFree(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const { ray } = this;
    // The surface that is looked at must not count itself
    const share = 1 - 0.04 / from.distanceTo(to);
    if (!(share > 0)) return true;
    return !this.barriers.some((barrier) => {
      ray.origin.copy(this.from.copy(from).applyMatrix4(barrier.toLocal));
      ray.direction.subVectors(this.to.copy(to).applyMatrix4(barrier.toLocal), ray.origin);
      const far = ray.direction.length() * share;
      ray.direction.normalize();
      // Indirect: the order of the triangles belongs to the renderer
      const tree = (barrier.tree ??= new MeshBVH(barrier.mesh.geometry, { indirect: true }));
      return tree.raycastFirst(ray, barrier.mesh.material, 0, far) !== null;
    });
  }
}
