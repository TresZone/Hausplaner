import * as THREE from 'three';
import type { Floor } from '../model/types';
import { accentLines, type LightLine } from './accentLines';

// Thin diffuser bars share one draw per finish, no shadow maps per tread.
export function ledMeshes(floor: Floor, on: boolean) {
  const groups = new Map<string, LightLine[]>();
  for (const line of accentLines(floor)) {
    const key = line.color.getHexString() + ':' + line.intensity;
    const batch = groups.get(key) ?? [];
    batch.push(line);
    groups.set(key, batch);
  }
  const meshes: THREE.InstancedMesh[] = [];
  for (const batch of groups.values()) {
    const first = batch[0]!;
    const material = new THREE.MeshStandardMaterial({
      color: 0xb1b5b6,
      roughness: 0.48,
      emissive: first.color,
    });
    material.userData.ownedLed = true;
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, batch.length);
    mesh.name = 'linear-diffusers';
    mesh.userData.ledBatch = batch;
    switchLed(mesh, on);
    const matrix = new THREE.Matrix4();
    batch.forEach((s, i) => {
      const x = s.b.clone().sub(s.a).normalize();
      const z = x.clone().cross(s.axis).normalize(),
        y = z.clone().cross(x);
      matrix.makeBasis(x, y, z).scale(new THREE.Vector3(s.a.distanceTo(s.b), s.width * 0.63, s.width));
      matrix.setPosition(s.a.clone().lerp(s.b, 0.5));
      mesh.setMatrixAt(i, matrix);
    });
    meshes.push(mesh);
  }
  return meshes;
}

/** How bright the bars of a batch glow (`level` 0 = off, 1 = as planned). */
export const ledGlow = (batch: readonly LightLine[], level: number): number => batch[0]!.intensity * 1.35 * level;

function switchLed(mesh: THREE.Mesh, on: boolean): void {
  const batch = mesh.userData.ledBatch as LightLine[];
  (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = ledGlow(batch, on ? 1 : 0);
  mesh.userData.ledLines = on ? batch : undefined;
}

/** Turns the light strips of a finished house on or off, without building it again. */
export function switchLeds(root: THREE.Object3D, on: boolean): void {
  root.traverse((object) => {
    if (object instanceof THREE.Mesh && object.userData.ledBatch) switchLed(object, on);
  });
}

// The photo renderer sees physical area lights instead of the raster shader.
export function photoLines(scene: THREE.Scene, source: THREE.Mesh) {
  const batch = source.userData.ledLines as LightLine[] | undefined;
  if (!batch) return;
  for (const line of batch) {
    if (line.intensity <= 0) continue;
    const x = line.b.clone().sub(line.a).normalize();
    const z = line.axis.clone().negate(),
      y = z.clone().cross(x).normalize();
    const lamp = new THREE.RectAreaLight(
      line.color,
      line.intensity * 4.5,
      line.a.distanceTo(line.b),
      Math.max(0.038, line.width),
    );
    lamp.name = 'led-area';
    lamp.position
      .copy(line.a)
      .lerp(line.b, 0.5)
      .addScaledVector(line.axis, line.width * 0.4 + 0.003)
      .applyMatrix4(source.matrixWorld);
    lamp.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    scene.add(lamp);
  }
}
