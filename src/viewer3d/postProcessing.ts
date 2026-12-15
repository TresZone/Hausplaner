import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** Only very bright spots glow: lit lamp shades, not the daylight sky through windows. */
const BLOOM_THRESHOLD = 4;

// A single NaN in the HDR input otherwise contaminates all five blur levels.
// Keep legitimate highlights in range for the half-float bloom buffers.
const finiteColor = `
vec4 finiteColor(vec4 c) {
  if (!all(lessThanEqual(abs(c),vec4(65504.)))) return vec4(0.,0.,0.,1.);
  return clamp(c, vec4(0.), vec4(32.,32.,32.,1.));
}
`;

export function protectBloom(pass: UnrealBloomPass): void {
  const filter = pass.materialHighPassFilter;
  filter.fragmentShader = finiteColor + filter.fragmentShader.replace(
    'vec4 texel = texture2D( tDiffuse, vUv );',
    'vec4 texel = finiteColor(texture2D( tDiffuse, vUv ));',
  );
}

/** How much the daylight grading raises saturation and contrast at full strength. */
const GRADING_SATURATION = 0.35;
const GRADING_CONTRAST = 0.2;

/**
 * Adds a daylight "look" to the final pass (tone mapping and color space): a little more color and
 * contrast. The neutral tone mapping keeps lamp light at night soft and warm, but makes daylight look
 * grey; the strength follows the daylight, so nights stay as they are. Costs nothing extra: it runs in
 * the pass that already touches every pixel once.
 */
export function createGradedOutputPass(): OutputPass {
  const pass = new OutputPass();
  pass.uniforms['gradingStrength'] = { value: 0 };
  pass.material.fragmentShader = pass.material.fragmentShader
    .replace('void main() {', finiteColor + 'void main() {')
    .replace('gl_FragColor = texture2D( tDiffuse, vUv );', 'gl_FragColor = finiteColor(texture2D( tDiffuse, vUv ));')
    .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\nuniform float gradingStrength;')
    .replace(
      '// color space',
      `// daylight look: saturation, then contrast around middle grey (in gamma space, as the eye sees it)
			if ( gradingStrength > 0.0 ) {
				vec3 graded = max( gl_FragColor.rgb, vec3( 0.0 ) );
				float luma = dot( graded, vec3( 0.2126, 0.7152, 0.0722 ) );
				graded = max( mix( vec3( luma ), graded, 1.0 + ${GRADING_SATURATION.toFixed(2)} * gradingStrength ), vec3( 0.0 ) );
				vec3 gamma = pow( graded, vec3( 1.0 / 2.2 ) );
				gamma = clamp( ( gamma - 0.5 ) * ( 1.0 + ${GRADING_CONTRAST.toFixed(2)} * gradingStrength ) + 0.5, 0.0, 1.0 );
				gl_FragColor.rgb = pow( gamma, vec3( 2.2 ) );
			}

			// color space`,
    );
  return pass;
}

/** Ambient occlusion that can work at a lower resolution than the image (it is blurred anyway). */
class ScaledAmbientOcclusionPass extends GTAOPass {
  resolutionScale = 1;

  override setSize(width: number, height: number): void {
    // Called from the base constructor before the field above is set
    const scale = this.resolutionScale ?? 1;
    super.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  }
}

export interface PostProcessingOptions {
  readonly ambientOcclusion: boolean;
  /** Resolution of the ambient occlusion relative to the image. */
  readonly ambientOcclusionScale: number;
  readonly ambientOcclusionSamples: number;
  readonly bloom: boolean;
  /** Edge smoothing (multisampling) of the image, 0 = off. */
  readonly antialiasSamples: number;
}

/**
 * Post-processing of the realistic view:
 * ambient occlusion (darker corners and contact shadows), a soft glow around bright lamps (bloom),
 * then tone mapping and color space conversion (OutputPass).
 */
export class PostProcessing {
  private readonly composer: EffectComposer;
  private readonly ambientOcclusion: ScaledAmbientOcclusionPass;
  private readonly bloom: UnrealBloomPass;
  private readonly output: OutputPass;
  private aoSamples = 0;
  private size = { width: 1, height: 1, pixelRatio: 1 };

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    // Multisampled target: smooth edges (the canvas' own antialiasing does not apply to effect passes)
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.ambientOcclusion = new ScaledAmbientOcclusionPass(scene, camera, 1, 1);
    this.ambientOcclusion.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.5, thickness: 1.2, scale: 1.1, samples: 16 });
    this.ambientOcclusion.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    this.ambientOcclusion.blendIntensity = 0.85;
    this.composer.addPass(this.ambientOcclusion);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.35, 0.4, BLOOM_THRESHOLD);
    protectBloom(this.bloom);
    this.composer.addPass(this.bloom);
    this.output = createGradedOutputPass();
    this.composer.addPass(this.output);
  }

  configure(options: PostProcessingOptions): void {
    const ao = this.ambientOcclusion;
    ao.enabled = options.ambientOcclusion;
    this.bloom.enabled = options.bloom;
    if (options.ambientOcclusionSamples !== this.aoSamples) {
      // Changing the sample count recompiles the shaders, so only do it when the quality changes
      this.aoSamples = options.ambientOcclusionSamples;
      ao.updateGtaoMaterial({ samples: options.ambientOcclusionSamples });
      ao.updatePdMaterial({ samples: options.ambientOcclusionSamples });
    }
    let resize = false;
    if (ao.resolutionScale !== options.ambientOcclusionScale) {
      ao.resolutionScale = options.ambientOcclusionScale;
      resize = true;
    }
    const targets = [this.composer.renderTarget1, this.composer.renderTarget2];
    if (targets.some((target) => target.samples !== options.antialiasSamples)) {
      for (const target of targets) {
        target.samples = options.antialiasSamples;
        target.dispose(); // allocated again with the new sample count on the next frame
      }
    }
    if (resize) this.setSize(this.size.width, this.size.height, this.size.pixelRatio);
  }

  /** Strength of the daylight look (0 = none, at night; 1 = full daylight). */
  setGrading(strength: number): void {
    this.output.uniforms['gradingStrength']!.value = Math.min(1, Math.max(0, strength));
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.size = { width, height, pixelRatio };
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
