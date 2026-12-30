import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * A resting view with something small that moves in it (flames, water, an attic ladder): the house is drawn once and
 * held, and every further picture only puts the moving parts in front of it. That costs next to nothing, however
 * large the house is.
 */

/** Layer of whatever moves in front of the held picture, and of the lights that shine on it. */
export const PARTS_LAYER = 3;

/** Puts the held picture and its depth back, so parts drawn afterwards disappear behind walls as usual. */
const restore = () => new THREE.ShaderMaterial({
  uniforms: { hdr: { value: null as THREE.Texture | null }, depthMap: { value: null as THREE.Texture | null } },
  depthFunc: THREE.AlwaysDepth,
  blending: THREE.NoBlending,
  vertexShader: `varying vec2 uv0; void main(){ uv0=uv; gl_Position=vec4(position.xy,0.,1.); }`,
  fragmentShader: `
    uniform sampler2D hdr;
    uniform highp sampler2D depthMap;
    varying vec2 uv0;
    void main(){
      gl_FragColor=texture2D(hdr,uv0);
      gl_FragDepth=texture2D(depthMap,uv0).r;
    }`,
});

export class HeldPicture {
  private quad?: FullScreenQuad;
  private front?: THREE.WebGLRenderTarget;

  /** The held picture (`color` with its `depth`) with `parts` in front, before glow and tone mapping. */
  draw(
    renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
    held: { readonly color: THREE.Texture; readonly depth: THREE.Texture | null; readonly width: number; readonly height: number },
    parts: readonly THREE.Object3D[],
  ): THREE.WebGLRenderTarget {
    const { autoClear } = renderer, { background } = scene, { mask } = camera.layers;
    const front = (this.front ??= new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
      samples: 0,
    }));
    front.setSize(held.width, held.height);
    this.quad ??= new FullScreenQuad(restore());
    const { uniforms } = this.quad.material as THREE.ShaderMaterial;
    uniforms['hdr']!.value = held.color;
    uniforms['depthMap']!.value = held.depth;
    // The same lights, or every material would need another shader
    scene.traverse((object) => {
      if (object instanceof THREE.Light) object.layers.enable(PARTS_LAYER);
    });
    for (const part of parts) part.traverse((object) => object.layers.enable(PARTS_LAYER));
    try {
      renderer.setRenderTarget(front);
      this.quad.render(renderer);
      renderer.autoClear = false;
      scene.background = null;
      camera.layers.set(PARTS_LAYER);
      renderer.render(scene, camera);
    } finally {
      renderer.autoClear = autoClear;
      scene.background = background;
      camera.layers.mask = mask;
    }
    return front;
  }

  /** The held picture is no longer needed: its memory comes back. */
  release(): void {
    this.front?.dispose();
    this.front = undefined;
  }

  dispose(): void {
    this.release();
    (this.quad?.material as THREE.Material | undefined)?.dispose();
    this.quad?.dispose();
  }
}
