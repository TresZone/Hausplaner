import * as THREE from 'three';

/** Time (s) that flames, embers and water read in their shaders. */
export interface SceneClock {
  value: number;
}
export const sceneClock = (): SceneClock => ({ value: 0 });

/** Marks a mesh that goes on moving while the view rests, with the distance (m) up to which that can be seen. */
export const LIVE = 'liveWithin';

/** Pictures per second of flames and water while the view rests: smooth enough for both. */
const REST_INTERVAL_MS = 1000 / 30;
/** A device that needs this long (ms) for a picture gets fewer of them; still longer: the view was away. */
const SLOW_GAP_MS = 55;
const PAUSE_MS = 1000;
const LONGEST_INTERVAL_MS = 260;
/** The clock starts again after this time (s): large numbers lose the fine steps on phones. */
const CLOCK_ROUND = 1800;

/**
 * Flames and water: the only things in the house that move by themselves. They follow a clock that is passed
 * to their materials with every picture. While the view rests, nothing would be drawn at all; only when such a
 * part is close and in sight, further pictures are due, and never more than the device can take.
 */
export class LiveScenery {
  private parts: { readonly mesh: THREE.Mesh; readonly boxes: readonly THREE.Box3[]; readonly within: number }[] = [];
  private clocks = new Set<SceneClock>();
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private last = -Infinity;
  private asked = 0;
  private interval = REST_INTERVAL_MS;

  /** Finds the moving parts after the house was built. */
  collect(root: THREE.Object3D): void {
    this.parts = [];
    this.clocks = new Set();
    root.updateWorldMatrix(true, true);
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        const clock = (material as THREE.Material).userData.clock as SceneClock | undefined;
        if (clock) this.clocks.add(clock);
      }
      const within = object.userData[LIVE] as number | undefined;
      if (!within) return;
      const geometry = object.geometry as THREE.BufferGeometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const count = object instanceof THREE.InstancedMesh ? object.count : 1;
      const boxes = Array.from({ length: count }, (_, i) => {
        if (object instanceof THREE.InstancedMesh) object.getMatrixAt(i, this.matrix);
        else this.matrix.identity();
        return geometry.boundingBox!.clone().applyMatrix4(this.matrix.premultiply(object.matrixWorld));
      });
      this.parts.push({ mesh: object, boxes, within });
    });
  }

  /** Passes the time on to all flames and water; call before each picture. */
  advance(now: number): void {
    const time = (now / 1000) % CLOCK_ROUND;
    for (const clock of this.clocks) clock.value = time;
  }

  /**
   * The moving parts that are in sight and near enough; `hidden`: a wall stands in front of the box. `reach` stretches
   * the distance up to which movement counts.
   */
  inSight(camera: THREE.PerspectiveCamera, hidden: (box: THREE.Box3) => boolean = () => false, reach = 1): THREE.Mesh[] {
    if (!this.parts.length) return [];
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return this.parts
      .filter(({ boxes, within }) => boxes.some((box) =>
        box.distanceToPoint(camera.position) < within * reach && this.frustum.intersectsBox(box) && !hidden(box)))
      .map(({ mesh }) => mesh);
  }

  /**
   * Whether the resting view needs its next picture now; call once per frame. The frame after a picture shows
   * what that picture cost: a slow device gets fewer of them.
   */
  due(now: number): boolean {
    if (this.asked === this.last) {
      const cost = now - this.asked;
      if (cost > SLOW_GAP_MS && cost < PAUSE_MS) this.interval = Math.min(LONGEST_INTERVAL_MS, this.interval * 1.4);
      else this.interval = Math.max(REST_INTERVAL_MS, this.interval * 0.97);
    }
    this.asked = now;
    if (now - this.last < this.interval - 4) return false;
    this.last = now;
    return true;
  }
}
