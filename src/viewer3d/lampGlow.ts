import * as THREE from 'three';
import { lampRef } from '../model/switches';
import type { Floor } from '../model/types';
import type { LightLine } from './accentLines';
import { type FurnitureLibrary, OBJECT_IDS, SHARED_GEOMETRY } from './furniture';
import { ledGlow } from './ledMeshes';

/**
 * Shades, bulbs and light strips of single lamps on or off. Lamps of the same kind share one instanced mesh and one
 * material, which glows as the general setting says. A lamp that differs is shrunk to nothing there and shown by a
 * second mesh with a material of its own brightness instead: no shader, no geometry and no floor is built again.
 */

interface Entry {
  readonly mesh: THREE.InstancedMesh;
  /** What a light switch calls each instance (null: no lamp). */
  readonly refs: readonly (string | null)[];
  readonly matrices: Float32Array;
  readonly lines?: readonly LightLine[];
  /** Second meshes by brightness. */
  readonly twins: Map<number, THREE.InstancedMesh>;
  key: string;
}

const matrix = new THREE.Matrix4();

export class LampGlow {
  private entries: Entry[] = [];

  constructor(private readonly furniture: FurnitureLibrary) {}

  collect(content: THREE.Object3D, floors: readonly Floor[]): void {
    this.release();
    const lamps = new Set(floors.flatMap((floor) => floor.objects.filter((object) => lampRef(object)).map((object) => object.id)));
    content.traverse((mesh) => {
      if (!(mesh instanceof THREE.InstancedMesh)) return;
      const lines = mesh.userData.ledBatch as readonly LightLine[] | undefined;
      const ids = mesh.userData[OBJECT_IDS] as readonly string[] | undefined;
      const refs = lines ? lines.map((line) => line.ref)
        : ids && (mesh.material as THREE.Material).userData.glow ? ids.map((id) => (lamps.has(id) ? id : null)) : [];
      if (!refs.some((ref) => ref !== null)) return;
      this.entries.push({ mesh, refs, matrices: (mesh.instanceMatrix.array as Float32Array).slice(), twins: new Map(), key: '', ...(lines ? { lines } : {}) });
    });
  }

  /** `usual`: brightness of all lamps by the general setting. Returns true if new meshes were added to the scene. */
  apply(level: (ref: string) => number, usual: number): boolean {
    let added = false;
    for (const entry of this.entries) {
      const levels = entry.refs.map((ref) => (ref === null ? usual : level(ref)));
      const key = `${usual}|${levels.join()}`;
      if (key === entry.key) continue;
      entry.key = key;
      this.show(entry, entry.mesh, levels, usual);
      const wanted = new Set(levels.filter((value) => value !== usual));
      for (const value of wanted) {
        let twin = entry.twins.get(value);
        if (!twin) {
          twin = this.twin(entry, value);
          entry.twins.set(value, twin);
          entry.mesh.parent?.add(twin);
          added = true;
        }
        this.show(entry, twin, levels, value);
      }
      for (const [value, twin] of entry.twins) twin.visible = wanted.has(value);
    }
    return added;
  }

  /** Everything as it was built, e.g. before the floors are collected or drawn anew. */
  release(): void {
    for (const { mesh, matrices, twins } of this.entries) {
      (mesh.instanceMatrix.array as Float32Array).set(matrices);
      mesh.instanceMatrix.needsUpdate = true;
      for (const twin of twins.values()) {
        twin.removeFromParent();
        twin.dispose();
        const material = twin.material as THREE.Material;
        if (material.userData.ownedLed) material.dispose();
      }
    }
    this.entries = [];
  }

  /** Shows the lamps of a mesh that are as bright as `value`, all others vanish. */
  private show({ refs, matrices, lines }: Entry, mesh: THREE.InstancedMesh, levels: readonly number[], value: number): void {
    refs.forEach((_ref, i) => {
      matrix.fromArray(matrices, i * 16);
      if (levels[i] !== value) matrix.scale(NOTHING);
      mesh.setMatrixAt(i, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    // The photo renderer places real lights along these
    if (lines) mesh.userData.ledLines = value > 0 ? lines.filter((_line, i) => levels[i] === value).map((line) => ({ ...line, intensity: line.intensity * value })) : undefined;
  }

  private twin({ mesh, lines }: Entry, value: number): THREE.InstancedMesh {
    let material: THREE.Material;
    if (lines) {
      const led = (mesh.material as THREE.MeshStandardMaterial).clone();
      led.emissiveIntensity = ledGlow(lines, value);
      material = led;
    } else material = this.furniture.glowVariant(mesh.material as THREE.MeshStandardMaterial, value);
    const twin = new THREE.InstancedMesh(mesh.geometry, material, mesh.count);
    twin.name = `${mesh.name}:switched`;
    twin.position.copy(mesh.position);
    twin.quaternion.copy(mesh.quaternion);
    twin.scale.copy(mesh.scale);
    twin.castShadow = false;
    twin.receiveShadow = mesh.receiveShadow;
    twin.renderOrder = mesh.renderOrder;
    if (mesh.boundingSphere) twin.boundingSphere = mesh.boundingSphere.clone();
    twin.userData[SHARED_GEOMETRY] = true;
    if (mesh.userData[OBJECT_IDS]) twin.userData[OBJECT_IDS] = mesh.userData[OBJECT_IDS] as unknown;
    return twin;
  }
}
const NOTHING = new THREE.Vector3(0, 0, 0);
