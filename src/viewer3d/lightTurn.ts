import * as THREE from 'three';

/** What changes in the light: the day ends or begins, or only the lamps are switched. */
export type LightTurn = 'day' | 'night' | 'lampsOn' | 'lampsOff';

/** Progress of the visit's loading screen; with `turn` the house stays and only its light changes. */
export interface VisitProgress {
  readonly percent: number;
  readonly label: string;
  readonly turn?: LightTurn;
}

/** The day begins while the sun climbs and ends while it sinks; without a move of the sun it was the lamps. */
export function lightTurn(sunBefore: number, sunNow: number, lampsOn: boolean): LightTurn {
  if (sunNow === sunBefore) return lampsOn ? 'lampsOn' : 'lampsOff';
  return sunNow > sunBefore ? 'day' : 'night';
}

/**
 * Groups of a few objects that together cover every shader of the scene once. The objects stay where they are:
 * the groups only list them, for `WebGLRenderer.compile`.
 */
export function programBatches(scene: THREE.Object3D, size = 10): THREE.Group[] {
  const seen = new Set<string>();
  const batches: THREE.Group[] = [];
  let batch: THREE.Object3D[] = [];
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.material) return;
    const instanced = object instanceof THREE.InstancedMesh;
    const kind = `${object.type}${instanced}${instanced && !!object.instanceColor}${!!mesh.geometry?.attributes.tangent}`;
    const keys = [mesh.material].flat().map((material) => `${material.id}|${kind}`).filter((key) => !seen.has(key));
    if (!keys.length) return;
    for (const key of keys) seen.add(key);
    if (!batch.length) {
      const group = new THREE.Group();
      group.children = batch;
      batches.push(group);
    }
    batch.push(object);
    if (batch.length === size) batch = [];
  });
  return batches;
}
