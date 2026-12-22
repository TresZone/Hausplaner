import * as THREE from 'three';

/** Tells whether walls, floors or ceilings stand between two points (furniture and door leaves do not count). */
export class Sightlines {
  private barriers: THREE.Mesh[] = [];
  private readonly ray = new THREE.Raycaster();
  private readonly hits: THREE.Intersection[] = [];

  /** Finds the walls, floors and ceilings after the scene was built. */
  collect(root: THREE.Object3D): void {
    this.barriers = [];
    root.traverse((object) => {
      if (
        object instanceof THREE.Mesh &&
        (object.name === 'walls' || object.name.startsWith('room-ceiling:') || object.name.startsWith('room-floor:'))
      )
        this.barriers.push(object);
    });
  }

  /** Call before a series of checks in case the house was moved. */
  refresh(): void {
    for (const barrier of this.barriers) barrier.updateWorldMatrix(true, false);
  }

  isFree(from: THREE.Vector3, to: THREE.Vector3): boolean {
    if (!this.barriers.length) return true;
    const { ray } = this;
    ray.ray.origin.copy(from);
    ray.ray.direction.subVectors(to, from);
    ray.far = ray.ray.direction.length() - 0.04;
    ray.ray.direction.normalize();
    this.hits.length = 0;
    ray.intersectObjects(this.barriers, false, this.hits);
    return this.hits.length === 0;
  }
}
