import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** Only very bright spots glow: lit lamp shades, not the daylight sky through windows. */
const BLOOM_THRESHOLD = 4;

/**
 * Post-processing of the realistic view:
 * ambient occlusion (darker corners and contact shadows), a soft glow around bright lamps (bloom),
 * then tone mapping and color space conversion (OutputPass).
 */
export class PostProcessing {
  private readonly composer: EffectComposer;
  private readonly ambientOcclusion: GTAOPass;
  private readonly bloom: UnrealBloomPass;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    // Multisampled target: smooth edges (the canvas' own antialiasing does not apply to effect passes)
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.ambientOcclusion = new GTAOPass(scene, camera, 1, 1);
    this.ambientOcclusion.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.5, thickness: 1.2, scale: 1.1, samples: 16 });
    this.ambientOcclusion.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    this.ambientOcclusion.blendIntensity = 0.85;
    this.composer.addPass(this.ambientOcclusion);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.35, 0.4, BLOOM_THRESHOLD);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  configure(options: { ambientOcclusion: boolean; bloom: boolean }): void {
    this.ambientOcclusion.enabled = options.ambientOcclusion;
    this.bloom.enabled = options.bloom;
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
  }

  render(): void {
    this.composer.render();
  }

  dispose(): void {
    this.ambientOcclusion.dispose();
    this.bloom.dispose();
    this.composer.dispose();
  }
}
