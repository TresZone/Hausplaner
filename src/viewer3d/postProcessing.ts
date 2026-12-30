import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { HeldPicture, PARTS_LAYER } from './heldPicture';
import { SolidFirstRenderPass, type SolidSurfaces } from './solidFirst';
import { FULL_SHARPNESS, type Sharpness } from './visitPreparation';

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

/**
 * Surface directions from the depth of the finished picture. On each axis the neighbour that continues the
 * surface best is used, so edges stay clean.
 */
const normalsFromDepth = /* glsl */ `
uniform highp sampler2D depthMap;
uniform mat4 unproject;
varying vec2 uv0;
vec3 eyePosition(vec2 uv, float depth) {
  vec4 p = unproject * vec4(vec3(uv, depth) * 2. - 1., 1.);
  return p.xyz / p.w;
}
float depthAt(ivec2 p) { return texelFetch(depthMap, p, 0).r; }
vec3 slope(ivec2 p, vec2 uv, vec2 size, ivec2 dir, float here, vec3 centre) {
  float before = depthAt(p - dir), after = depthAt(p + dir);
  float errorBefore = abs(2. * before - depthAt(p - 2 * dir) - here);
  float errorAfter = abs(2. * after - depthAt(p + 2 * dir) - here);
  vec2 d = vec2(dir) / size;
  return errorBefore < errorAfter ? centre - eyePosition(uv - d, before) : eyePosition(uv + d, after) - centre;
}
void main() {
  vec2 size = vec2(textureSize(depthMap, 0));
  ivec2 p = ivec2(uv0 * size);
  vec2 uv = (vec2(p) + .5) / size;
  float here = depthAt(p);
  if (here >= 1.) { gl_FragColor = vec4(.5, .5, 1., 1.); return; }
  vec3 centre = eyePosition(uv, here);
  vec3 n = cross(slope(p, uv, size, ivec2(1, 0), here, centre), slope(p, uv, size, ivec2(0, 1), here, centre));
  gl_FragColor = vec4(normalize(n) * .5 + .5, 1.);
}`;

/** Reach of the ambient occlusion around a point (m). */
const OCCLUSION_RADIUS = 0.45;
/** Reach on the screen (pixels) from which on it counts fully, and below which it is only noise. */
const OCCLUSION_CLEAR = 8;
const OCCLUSION_NOISE = 3;
/**
 * A surface shades a point fully up to this distance and not at all beyond the second one, both relative to the
 * reach. The depth of the picture only shows the front of things: without the limit the bars of a railing or an open
 * door darkened everything up to a meter behind them, as if they were solid blocks.
 */
const OCCLUDER_NEAR = 0.5;
const OCCLUDER_FAR = 1.25;
/** Below this reach (pixels) single dark dots are removed; grass blades close by keep their shade. */
const OCCLUSION_DOTS = 30;

/**
 * Darkens the finished picture by the ambient occlusion. The occlusion may be computed in a much lower
 * resolution: of its four pixels around a point only those on the same surface count, so the edges of
 * furniture and thin creases stay as clean as in full resolution.
 */
const occludePicture = /* glsl */ `
uniform sampler2D picture;
uniform sampler2D occlusion;
uniform sampler2D normalMap;
uniform highp sampler2D depthMap;
uniform mat4 unproject;
uniform float strength;
varying vec2 uv0;
vec3 eyePosition(vec2 uv, float depth) {
  vec4 p = unproject * vec4(vec3(uv, depth) * 2. - 1., 1.);
  return p.xyz / p.w;
}
float light(ivec2 p) { return texelFetch(occlusion, clamp(p, ivec2(0), textureSize(occlusion, 0) - 1), 0).r; }
// A single bright pixel between two darker ones is an outline the occlusion could not judge, not light. Some
// meters away, a dark dot between brighter pixels is no corner either: on uneven ground seen at a flat angle, the
// direction of the surface cannot be read from the depth everywhere, which left black dots in the lawn.
float steadyLight(ivec2 p, float away) {
  float across = max(light(p - ivec2(1, 0)), light(p + ivec2(1, 0)));
  float upright = max(light(p - ivec2(0, 1)), light(p + ivec2(0, 1)));
  float here = min(light(p), min(across, upright));
  float beside = min(light(p - ivec2(2, 0)), light(p + ivec2(2, 0)));
  float above = min(light(p - ivec2(0, 2)), light(p + ivec2(0, 2)));
  return mix(here, max(here, max(beside, above)), away);
}
void main() {
  vec4 color = textureLod(picture, uv0, 0.);
  float here = textureLod(depthMap, uv0, 0.).r;
  if (here < 1.) {
    vec3 centre = eyePosition(uv0, here);
    float tolerance = .003 - .003 * centre.z;
    ivec2 size = textureSize(occlusion, 0);
    vec2 at = uv0 * vec2(size) - .5;
    ivec2 corner = ivec2(floor(at));
    vec2 part = at - floor(at);
    float reach = ${OCCLUSION_RADIUS} * float(textureSize(depthMap, 0).y) / (2. * unproject[1][1] * -centre.z);
    float away = 1. - smoothstep(${OCCLUSION_DOTS.toFixed(1)}, ${(2 * OCCLUSION_DOTS).toFixed(1)}, reach);
    float sum = 0., total = 0.;
    for (int i = 0; i < 4; i++) {
      ivec2 step = ivec2(i & 1, i >> 1);
      ivec2 p = clamp(corner + step, ivec2(0), size - 1);
      vec2 uv = (vec2(p) + .5) / vec2(size);
      vec3 n = texelFetch(normalMap, p, 0).xyz * 2. - 1.;
      float gap = dot(n, eyePosition(uv, textureLod(depthMap, uv, 0.).r) - centre) / tolerance;
      vec2 share = mix(1. - part, part, vec2(step));
      float weight = share.x * share.y / (1. + gap * gap) + 1e-6;
      sum += weight * steadyLight(p, away);
      total += weight;
    }
    // Far away the corners are finer than the pixels
    float clear = smoothstep(${OCCLUSION_NOISE.toFixed(1)}, ${OCCLUSION_CLEAR.toFixed(1)}, reach);
    color.rgb *= mix(1., sum / total, strength * clear);
  }
  gl_FragColor = color;
}`;

const fullScreenVertex = 'varying vec2 uv0; void main() { uv0 = uv; gl_Position = vec4(position.xy, 0., 1.); }';

/** Adds the limit above to the shader of three.js. */
export function limitOccluders(fragmentShader: string): string {
  return fragmentShader.replaceAll(
    'mix(1., 2. / float(j + 2), distanceFallOff)',
    `(1. - smoothstep(${OCCLUDER_NEAR.toFixed(2)} * radiusToUse, ${OCCLUDER_FAR.toFixed(2)} * radiusToUse, length(viewDelta))) * mix(1., 2. / float(j + 2), distanceFallOff)`,
  );
}

/**
 * Ambient occlusion from the depth of the picture itself. three.js would draw the whole house a second time
 * just to get depth and surface directions. It can also work at a lower resolution than the image (it is
 * blurred anyway).
 */
class DepthAmbientOcclusionPass extends GTAOPass {
  resolutionScale = 1;
  private readonly normals: THREE.WebGLRenderTarget;
  private readonly normalQuad: FullScreenQuad;
  private readonly blendQuad: FullScreenQuad;
  private readonly unproject = { value: new THREE.Matrix4() };
  private readonly blend: Record<'picture' | 'occlusion' | 'strength', THREE.IUniform>;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, depth: THREE.DepthTexture) {
    const normals = new THREE.WebGLRenderTarget(1, 1, {
      depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    });
    super(scene, camera, 1, 1, { depthTexture: depth, normalTexture: normals.texture });
    this.normals = normals;
    this.output = GTAOPass.OUTPUT.Off;
    this.gtaoMaterial.fragmentShader = limitOccluders(this.gtaoMaterial.fragmentShader);
    const depthMap = { value: depth };
    this.blend = { picture: { value: null }, occlusion: { value: this.pdRenderTarget.texture }, strength: { value: 1 } };
    this.normalQuad = this.createQuad(normalsFromDepth, { depthMap });
    this.blendQuad = this.createQuad(occludePicture, { ...this.blend, depthMap, normalMap: { value: normals.texture } });
  }

  private createQuad(fragmentShader: string, uniforms: Record<string, THREE.IUniform>): FullScreenQuad {
    return new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { ...uniforms, unproject: this.unproject },
      vertexShader: fullScreenVertex, fragmentShader,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    }));
  }

  override setSize(width: number, height: number): void {
    // Called from the base constructor before the fields above are set
    const scale = this.resolutionScale ?? 1;
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    super.setSize(w, h);
    this.normals?.setSize(w, h);
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    this.unproject.value.copy(this.camera.projectionMatrixInverse);
    renderer.setRenderTarget(this.normals);
    this.normalQuad.render(renderer);
    super.render(renderer, writeBuffer, readBuffer, 0, false);
    this.blend.picture.value = readBuffer.texture;
    this.blend.strength.value = this.blendIntensity;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.blendQuad.render(renderer);
  }

  override dispose(): void {
    super.dispose();
    this.normals.dispose();
    for (const quad of [this.normalQuad, this.blendQuad]) {
      (quad.material as THREE.Material).dispose();
      quad.dispose();
    }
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
  private readonly picture: SolidFirstRenderPass;
  /** The only multisampled buffer: the scene is drawn here, the effects work on its smoothed result. */
  private readonly sceneTarget: THREE.WebGLRenderTarget;
  private readonly ambientOcclusion: DepthAmbientOcclusionPass;
  private readonly bloom: UnrealBloomPass;
  private readonly output: OutputPass;
  private aoSamples = 0;
  private size = { width: 1, height: 1, pixelRatio: 1 };
  private occlusionScale = 1;
  private sharpness: Sharpness = FULL_SHARPNESS;
  private readonly held = new HeldPicture();

  constructor(renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera) {
    // Multisampled target: smooth edges (the canvas' own antialiasing does not apply to effect passes)
    const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.composer.renderTarget2.dispose();
    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: depth });
    this.composer.renderTarget2 = this.sceneTarget;
    this.picture = new SolidFirstRenderPass(scene, camera);
    this.composer.addPass(this.picture);
    this.ambientOcclusion = new DepthAmbientOcclusionPass(scene, camera, depth);
    this.ambientOcclusion.updateGtaoMaterial({ radius: OCCLUSION_RADIUS, distanceExponent: 1.5, thickness: 1.2, scale: 1.1, samples: 16 });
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
    const resize = this.occlusionScale !== options.ambientOcclusionScale;
    this.occlusionScale = options.ambientOcclusionScale;
    if (this.sceneTarget.samples !== options.antialiasSamples) {
      this.sceneTarget.samples = options.antialiasSamples;
      this.sceneTarget.dispose(); // allocated again with the new sample count on the next frame
    }
    if (resize) this.setSize(this.size.width, this.size.height, this.size.pixelRatio);
  }

  /** Strength of the daylight look (0 = none, at night; 1 = full daylight). */
  setGrading(strength: number): void {
    this.output.uniforms['gradingStrength']!.value = Math.min(1, Math.max(0, strength));
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.size = { width, height, pixelRatio };
    const { picture, occlusion } = this.sharpness;
    this.ambientOcclusion.resolutionScale = Math.min(1, this.occlusionScale * occlusion);
    this.composer.setPixelRatio(pixelRatio * picture);
    this.composer.setSize(width, height);
  }

  /** Fewer pixels while the view moves (see DesktopResolution); the last step enlarges them to the canvas. */
  setSharpness(sharpness: Sharpness): void {
    if (sharpness.picture === this.sharpness.picture && sharpness.occlusion === this.sharpness.occlusion) return;
    this.sharpness = sharpness;
    this.setSize(this.size.width, this.size.height, this.size.pixelRatio);
  }

  /** Surfaces whose depth is drawn first, so hidden ones are not shaded (null = draw everything as it comes). */
  set solids(solids: SolidSurfaces | null) {
    this.picture.solids = solids;
  }

  render(): void {
    // Every frame starts with the same buffers, whatever number of effects swapped them last time
    this.composer.writeBuffer = this.composer.renderTarget1;
    this.composer.readBuffer = this.sceneTarget;
    this.composer.render();
  }

  /**
   * Draws the scene without `parts` up to the glow and keeps it for `renderParts`. Reflections still show the parts:
   * a fire must not vanish from the window beside it as soon as the camera stops.
   */
  hold(parts: readonly THREE.Object3D[]): void {
    const { bloom, output, composer } = this;
    const glows = bloom.enabled;
    const setLayers = (on: boolean) => {
      for (const part of parts) part.traverse((object) => {
        object.layers.enable(PARTS_LAYER);
        if (on) object.layers.enable(0);
        else object.layers.disable(0);
      });
    };
    bloom.enabled = output.enabled = composer.renderToScreen = false;
    setLayers(false);
    try {
      this.render();
    } finally {
      setLayers(true);
      bloom.enabled = glows;
      output.enabled = composer.renderToScreen = true;
    }
  }

  /** The held picture with `parts` in front, on the screen (see HeldPicture). */
  renderParts(parts: readonly THREE.Object3D[]): void {
    const { composer, sceneTarget, bloom, output } = this;
    const { renderer } = composer;
    const { width, height } = sceneTarget;
    const previous = renderer.getRenderTarget();
    try {
      // The last effect left its result in the read buffer; nothing else draws there until the next picture
      const front = this.held.draw(renderer, this.scene, this.camera, { color: composer.readBuffer.texture, depth: sceneTarget.depthTexture, width, height }, parts);
      if (bloom.enabled) {
        bloom.renderToScreen = false;
        bloom.render(renderer, front, front, 0, false);
      }
      output.renderToScreen = true;
      output.render(renderer, front, front, 0, false);
    } finally {
      renderer.setRenderTarget(previous);
    }
  }

  /** The held picture is no longer needed: its memory comes back. */
  release(): void {
    this.held.release();
  }

  dispose(): void {
    this.held.dispose();
    this.ambientOcclusion.dispose();
    this.bloom.dispose();
    this.composer.dispose();
  }
}
