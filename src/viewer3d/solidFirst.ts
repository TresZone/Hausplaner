import * as THREE from 'three';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Depth first, then colour (realistic visit on PCs).
 *
 * A lit pixel is expensive: baked room light, soft shadows and several lamps are evaluated for it. Rooms
 * behind a wall, the floor under a rug or the garden behind the house used to be shaded in full and were then
 * painted over – about two thirds of the work. So the solid surfaces first write only their depth, which
 * costs next to nothing, and the real picture afterwards shades just the pixels that stay visible.
 */

/** Pushes the first depth a hair away from the eye, so rounding can never hide the surface itself. */
const DEPTH_ONLY = { colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 } as const;

/** Meshes with more triangles than this cost more in the first step than they save by covering others. */
export const MAX_SOLID_TRIANGLES = 24_000;

function isSolidMaterial(material: THREE.Material): boolean {
  return (
    material instanceof THREE.MeshStandardMaterial &&
    material.side === THREE.FrontSide &&
    !material.transparent &&
    material.alphaTest === 0 &&
    !material.alphaMap &&
    !material.displacementMap &&
    material.depthWrite &&
    material.colorWrite &&
    // Pushed back or forward on purpose (e.g. the lawn below the floors): its real depth differs
    !material.polygonOffset &&
    // Ground cover moves its vertices in the shader (see gardenCover.ts): its plain geometry is elsewhere
    material.userData.coverRange === undefined
  );
}

/** Whether the mesh hides everything behind it exactly where its plain geometry is. */
export function isSolid(mesh: THREE.Mesh): boolean {
  if (!mesh.layers.isEnabled(0)) return false;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  if (!materials.length || !materials.every(isSolidMaterial)) return false;
  const triangles = (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position')?.count ?? 0) / 3;
  return triangles > 0 && triangles * (mesh instanceof THREE.InstancedMesh ? mesh.count : 1) <= MAX_SOLID_TRIANGLES;
}

/** Stand-ins for the solid meshes of the house. They share geometry, instances and position with the originals. */
export class SolidSurfaces {
  readonly scene = new THREE.Scene();
  // One material per kind: switching a shared one between single and instanced meshes looks up its program again
  private readonly single = new THREE.MeshBasicMaterial(DEPTH_ONLY);
  private readonly instanced = new THREE.MeshBasicMaterial(DEPTH_ONLY);
  private pairs: { readonly source: THREE.Mesh; readonly twin: THREE.Mesh }[] = [];

  constructor() {
    this.scene.matrixWorldAutoUpdate = false;
  }

  get count(): number {
    return this.pairs.length;
  }

  /** Collects the solid meshes after the house was built. */
  collect(...roots: readonly THREE.Object3D[]): void {
    this.clear();
    for (const root of roots) {
      root.traverseVisible((object) => {
        if (!(object instanceof THREE.Mesh) || !isSolid(object)) return;
        const twin = this.twin(object);
        twin.matrixAutoUpdate = twin.matrixWorldAutoUpdate = false;
        twin.matrixWorld = object.matrixWorld;
        twin.renderOrder = object.renderOrder;
        this.scene.add(twin);
        this.pairs.push({ source: object, twin });
      });
    }
  }

  private twin(source: THREE.Mesh): THREE.Mesh {
    if (!(source instanceof THREE.InstancedMesh)) return new THREE.Mesh(source.geometry, this.single);
    const twin = new THREE.InstancedMesh(source.geometry, this.instanced, 0);
    twin.instanceMatrix = source.instanceMatrix;
    twin.count = source.count;
    if (!source.boundingSphere) source.computeBoundingSphere();
    twin.boundingSphere = source.boundingSphere;
    return twin;
  }

  /** Follows what the view hides for this frame (see mobileVisibility.ts, and heldPicture.ts for layer 0). */
  sync(): void {
    for (const { source, twin } of this.pairs) twin.visible = source.visible && source.layers.isEnabled(0);
  }

  clear(): void {
    this.scene.clear();
    this.pairs = [];
  }

  dispose(): void {
    this.clear();
    this.single.dispose();
    this.instanced.dispose();
  }
}

/** Draws the scene; with solid surfaces set, their depth comes first. */
export class SolidFirstRenderPass extends Pass {
  solids: SolidSurfaces | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
  ) {
    super();
    this.needsSwap = false;
  }

  override render(renderer: THREE.WebGLRenderer, _writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const { autoClear } = renderer;
    const { matrixWorldAutoUpdate } = this.scene;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    renderer.clear();
    if (this.solids?.count) {
      // Doors and windows may have moved since the last picture
      this.scene.updateMatrixWorld();
      this.solids.sync();
      renderer.render(this.solids.scene, this.camera);
      // Nothing moves from here on: the picture and every reflection in it need not go through the house again
      this.scene.matrixWorldAutoUpdate = false;
    }
    try {
      renderer.render(this.scene, this.camera);
    } finally {
      this.scene.matrixWorldAutoUpdate = matrixWorldAutoUpdate;
      renderer.autoClear = autoClear;
    }
  }
}
