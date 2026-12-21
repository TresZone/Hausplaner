import { type Camera, type Object3D, Mesh, type MeshStandardMaterial, Quaternion, type Texture, Vector3 } from 'three';

const channels = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'bumpMap', 'emissiveMap', 'alphaMap'] as const;

/** A decoded image can still stall the first walk when it is first bound.
 * Include rooms behind the camera, skip GPU-owned targets, upload shared maps once. */
export function visitTextures(root: Object3D): Set<Texture> {
  const textures = new Set<Texture>();
  const materials = new Set<MeshStandardMaterial>();
  root.traverseVisible((object) => {
    if (!(object instanceof Mesh)) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (materials.has(material)) continue;
      materials.add(material);
      for (const key of channels) {
        const texture = material[key] as Texture | undefined;
        if (texture?.image && !texture.isRenderTargetTexture) textures.add(texture);
      }
    }
  });
  return textures;
}

/** Keep input and collision running at display refresh. After one last frame
 * for inter-reflections a stationary desktop eye can reuse the canvas. */
export class DesktopWalkFrames {
  private eye = new Vector3(Infinity, Infinity, Infinity);
  private look = new Quaternion();
  private settle = false;

  update(camera: Camera, dirty: boolean): boolean {
    if (dirty || camera.position.distanceToSquared(this.eye) > 1e-12 ||
      1 - Math.abs(camera.quaternion.dot(this.look)) > 1e-12) {
      this.eye.copy(camera.position);
      this.look.copy(camera.quaternion);
      this.settle = true;
      return true;
    }
    if (!this.settle) return false;
    this.settle = false;
    return true;
  }
}
