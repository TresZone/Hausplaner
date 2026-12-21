import * as THREE from 'three';

/** A rigid moving part of a shared mesh. Capture its rest pose once so
 * repeated animations never drift or require another draw call. */
export interface VertexRange {
  geometry: THREE.BufferGeometry;
  start: number;
  count: number;
  position?: Float32Array;
  normal?: Float32Array;
}

const vector = new THREE.Vector3();
export function pose(range: VertexRange, matrix: THREE.Matrix4) {
  const { geometry, start, count } = range;
  for (const key of ['position', 'normal'] as const) {
    const attr = geometry.getAttribute(key) as THREE.BufferAttribute;
    const rest = range[key] ??= (attr.array as Float32Array).slice(start * 3, (start + count) * 3);
    for (let i = 0; i < count; i++) {
      vector.fromArray(rest, i * 3);
      if (key === 'position') vector.applyMatrix4(matrix);
      else vector.transformDirection(matrix);
      attr.setXYZ(start + i, vector.x, vector.y, vector.z);
    }
    attr.addUpdateRange(start * 3, count * 3);
    attr.needsUpdate = true;
  }
  geometry.boundingSphere = geometry.boundingBox = null;
}
