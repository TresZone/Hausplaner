import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Sharp pictures in motion for few pixels: every picture is drawn small and shifted by a fraction of a pixel, and
 * put together with the ones before in the full size. The house stands still, so the depth tells where each point
 * was in the last picture. What did not exist there (behind an edge, a moving door) is recognised by its distance,
 * and by colours that do not occur around it now, and taken from the new picture alone. The same surface may keep
 * colours that the new picture has missed: thin strokes, like the digits on an oven, fall between its few pixels.
 */

/** Halton sequence: evenly spread positions within a pixel. */
export function halton(index: number, base: number): number {
  let result = 0, share = 1;
  for (let i = index; i > 0; i = Math.floor(i / base)) {
    share /= base;
    result += share * (i % base);
  }
  return result;
}

/** Shift of picture number `index` in its own pixels (-0.5 … 0.5); the larger the enlargement, the more positions. */
export function pixelShift(index: number, enlargement: number): readonly [number, number] {
  const count = Math.min(32, Math.max(8, Math.ceil(8 * enlargement * enlargement)));
  const i = (index % count) + 1;
  return [halton(i, 2) - 0.5, halton(i, 3) - 0.5];
}

/** Draws with the camera shifted by (x, y) pixels of a picture of this size, and puts the camera back. */
export function withShift(camera: THREE.PerspectiveCamera, x: number, y: number, width: number, height: number, draw: () => void): void {
  const { projectionMatrix: projection, projectionMatrixInverse: inverse } = camera;
  const across = projection.elements[8]!, up = projection.elements[9]!;
  projection.elements[8] = across - (2 * x) / width;
  projection.elements[9] = up - (2 * y) / height;
  inverse.copy(projection).invert();
  try {
    draw();
  } finally {
    projection.elements[8] = across;
    projection.elements[9] = up;
    inverse.copy(projection).invert();
  }
}

const together = /* glsl */ `
uniform sampler2D now, before;
uniform highp sampler2D depthMap, depthBefore;
uniform vec2 clipRange;
uniform bool rested;
uniform mat4 toBefore;
uniform vec2 small, large, shift;
uniform float known;
varying vec2 uv0;

// Bright lamps must not outweigh everything around them
vec3 even(vec3 c) { return c / (1. + max(c.r, max(c.g, c.b))); }
vec3 uneven(vec3 c) { return c / max(1e-3, 1. - max(c.r, max(c.g, c.b))); }
vec3 colour(ivec2 p) {
  vec3 c = texelFetch(now, clamp(p, ivec2(0), ivec2(small) - 1), 0).rgb;
  return all(lessThanEqual(abs(c), vec3(65504.))) ? even(max(c, vec3(0.))) : vec3(0.);
}
float distanceOf(float depth) { return clipRange.x * clipRange.y / (clipRange.y - depth * (clipRange.y - clipRange.x)); }
float depthAt(ivec2 p) { return texelFetch(depthMap, clamp(p, ivec2(0), ivec2(small) - 1), 0).r; }
vec3 toYCoCg(vec3 c) { return vec3(dot(c, vec3(.25, .5, .25)), dot(c, vec3(.5, 0., -.5)), dot(c, vec3(-.25, .5, -.25))); }
vec3 toRgb(vec3 c) { return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }

// Colour and distance of one pixel of the last picture
vec4 pastAt(ivec2 p) {
  p = clamp(p, ivec2(0), ivec2(large) - 1);
  vec4 c = texelFetch(before, p, 0);
  return vec4(even(c.rgb), rested ? distanceOf(texelFetch(depthBefore, p, 0).r) : c.a);
}

// Catmull-Rom in five taps: a soft filter would blur a little more with every picture. "was": nearest and farthest
// distance there
vec3 past(vec2 uv, out vec2 was) {
  vec2 at = uv * large, centre = floor(at - .5) + .5, f = at - centre;
  vec2 w0 = f * (-.5 + f * (1. - .5 * f));
  vec2 w1 = 1. + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (.5 + f * (2. - 1.5 * f));
  vec2 w3 = f * f * (-.5 + .5 * f);
  vec2 w12 = w1 + w2;
  vec2 p0 = (centre - 1.) / large, p3 = (centre + 2.) / large, p12 = (centre + w2 / w12) / large;
  vec4 sum = vec4(even(texture2D(before, p12).rgb), 1.) * w12.x * w12.y;
  sum += vec4(even(texture2D(before, vec2(p12.x, p0.y)).rgb), 1.) * w12.x * w0.y;
  sum += vec4(even(texture2D(before, vec2(p0.x, p12.y)).rgb), 1.) * w0.x * w12.y;
  sum += vec4(even(texture2D(before, vec2(p3.x, p12.y)).rgb), 1.) * w3.x * w12.y;
  sum += vec4(even(texture2D(before, vec2(p12.x, p3.y)).rgb), 1.) * w12.x * w3.y;
  // Within the four colours around the point, or what it sharpens would grow from picture to picture
  ivec2 corner = ivec2(centre - .5);
  vec4 a = pastAt(corner), b = pastAt(corner + ivec2(1, 0)), c = pastAt(corner + ivec2(0, 1)), d = pastAt(corner + 1);
  vec4 low = min(min(a, b), min(c, d)), high = max(max(a, b), max(c, d));
  was = vec2(low.a, high.a);
  return clamp(sum.rgb / sum.a, low.rgb, high.rgb);
}

void main() {
  vec2 at = uv0 * small + shift;
  ivec2 base = ivec2(floor(at));
  vec2 scale = large / small;
  // The nine pixels around: the new colour here, and which colours occur at all
  vec3 sum = vec3(0.), mean = vec3(0.), square = vec3(0.), low = vec3(1e9), high = vec3(-1e9);
  float weights = 0., nearest = 0., farthest = 0.;
  vec2 front = vec2(1.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 p = base + ivec2(x, y);
    vec3 c = toYCoCg(colour(p));
    vec2 d = at - (vec2(p) + .5);
    float w = exp(-SHARP * dot(d, d));
    sum += w * c; weights += w;
    vec2 far = d * scale;
    nearest = max(nearest, exp(-1.1 * dot(far, far)));
    mean += c; square += c * c;
    low = min(low, c); high = max(high, c);
    float z = depthAt(p);
    farthest = max(farthest, z);
    front = z < front.x ? vec2(z, front.x) : vec2(front.x, min(front.y, z));
  }
  vec3 fresh = sum / weights;
  mean /= 9.;
  vec3 spread = sqrt(max(square / 9. - mean * mean, vec3(0.)));

  // An edge moves with what is in front: the second nearest of the nine. The very nearest may be a single stray point
  // (a hair-thin gap between two parts), which would send all its neighbours to the wrong place and leave a small cross
  float depth = front.y;
  vec4 there = toBefore * vec4(vec3(uv0, depth) * 2. - 1., 1.);
  vec2 uv = there.xy / there.w * .5 + .5;
  float seen = known * step(0., there.w) * step(0., min(uv.x, uv.y)) * step(max(uv.x, uv.y), 1.);

  vec2 was;
  vec3 old = toYCoCg(past(uv, was));
  vec3 reach = SPREAD * spread + .004;
  vec3 floorOf = max(low - .002, mean - reach), top = min(high + .002, mean + reach);
  // Towards the middle of the colours around, not just cut off: keeps the hue
  vec3 half_ = max(.5 * (top - floorOf), vec3(1e-4)), middle = .5 * (top + floorOf);
  vec3 off = (old - middle) / half_;
  float out_ = max(abs(off.x), max(abs(off.y), abs(off.z)));
  vec3 kept = out_ > 1. ? middle + (old - middle) / out_ : old;
  // The same surface as before, by its distance to the eye. Beside an edge the colours are mixed with those in front
  // and would smear, so these points are marked with distance 0: neither they nor the next picture rely on them
  float own = distanceOf(depth), expected = there.w * own;
  float flat_ = 1. - smoothstep(.012, .03, distanceOf(farthest) / own - 1.);
  float same = 1. - smoothstep(.012, .03, max(was.y - expected, expected - was.x) / expected);
  kept = mix(kept, old, TRUST * flat_ * same);

  float share = mix(LEAST, MOST, nearest);
  gl_FragColor = vec4(uneven(clamp(toRgb(mix(fresh, kept, seen * (1. - share))), 0., .9999)), flat_ > .5 ? own : 0.);
}`;

/** A finished picture in full size and where the camera was. */
interface Picture {
  readonly texture: THREE.Texture;
  readonly view: THREE.Matrix4;
  /** Depth of a picture drawn directly; one put together has the distances in its alpha channel. */
  readonly depth?: THREE.Texture | null;
}

export class TemporalPicture {
  private readonly targets = [0, 1].map(
    () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }),
  );
  private readonly views = [new THREE.Matrix4(), new THREE.Matrix4()];
  private readonly view = new THREE.Matrix4();
  private last: Picture | null = null;
  private turn = 0;
  private count = 0;
  private readonly uniforms = {
    now: { value: null as THREE.Texture | null },
    before: { value: null as THREE.Texture | null },
    depthMap: { value: null as THREE.Texture | null },
    depthBefore: { value: null as THREE.Texture | null },
    clipRange: { value: new THREE.Vector2() },
    rested: { value: false },
    toBefore: { value: new THREE.Matrix4() },
    small: { value: new THREE.Vector2() },
    large: { value: new THREE.Vector2() },
    shift: { value: new THREE.Vector2() },
    known: { value: 0 },
  };
  private readonly quad = new FullScreenQuad(
    new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      // How sharp the new colours are read, how far old ones may be off, and the share of the new picture where no
      // pixel of it lies close (least) or right at the point (most)
      defines: { SHARP: '4.', SPREAD: '2.', LEAST: '.04', MOST: '.2', TRUST: '.9' },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      vertexShader: `varying vec2 uv0; void main(){ uv0=uv; gl_Position=vec4(position.xy,0.,1.); }`,
      fragmentShader: together,
    }),
  );

  setSize(width: number, height: number): void {
    if (this.targets[0]!.width === width && this.targets[0]!.height === height) return;
    for (const target of this.targets) target.setSize(width, height);
    this.forget();
  }

  /** The next picture starts from itself alone. */
  forget(): void {
    this.last = null;
  }

  /** Another finished picture of the same size, seen from `camera` as it stands: the next one continues it. */
  begin(picture: THREE.WebGLRenderTarget, camera: THREE.PerspectiveCamera): void {
    this.last = { texture: picture.texture, depth: picture.depthTexture, view: new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse) };
  }

  /** Draws the scene small into `small` with `draw` and returns the full-size picture. */
  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, small: THREE.WebGLRenderTarget, draw: () => void): THREE.WebGLRenderTarget {
    const { uniforms } = this;
    const into = this.targets[this.turn]!, view = this.views[this.turn]!;
    const [x, y] = pixelShift(this.count++, into.width / small.width);
    withShift(camera, x, y, small.width, small.height, draw);
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    uniforms.now.value = small.texture;
    uniforms.depthMap.value = small.depthTexture;
    uniforms.before.value = this.last?.texture ?? small.texture;
    uniforms.known.value = this.last ? 1 : 0;
    uniforms.rested.value = !!this.last?.depth;
    uniforms.depthBefore.value = this.last?.depth ?? small.depthTexture;
    uniforms.clipRange.value.set(camera.near, camera.far);
    if (this.last) uniforms.toBefore.value.copy(this.view).invert().premultiply(this.last.view);
    uniforms.small.value.set(small.width, small.height);
    uniforms.large.value.set(into.width, into.height);
    uniforms.shift.value.set(x, y);
    renderer.setRenderTarget(into);
    this.quad.render(renderer);
    view.copy(this.view);
    this.last = { texture: into.texture, view };
    this.turn = 1 - this.turn;
    return into;
  }

  /** Gives the memory back until the next motion. */
  release(): void {
    for (const target of this.targets) target.dispose();
    this.forget();
  }

  dispose(): void {
    this.release();
    this.quad.material.dispose();
    this.quad.dispose();
  }
}
