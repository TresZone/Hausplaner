import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { C } from '../catalog/parts';
import type { Part } from '../catalog/types';
import { CM } from './meshBuilder';
import { type SceneClock, sceneClock } from './liveScenery';

/**
 * Fire in stoves and fire bowls. The catalog only says where a flame stands and how big it is (cones in the
 * colour of fire) and what burns below it (logs and embers). Here each cone becomes a tongue of flame that is
 * drawn by the graphics chip: one upright sheet that always turns to the eye. It needs no pictures or videos,
 * and moving it only means passing on the time.
 */

/** Flames lick higher than the cone in the catalog and need room to sway to the sides. */
const TONGUE = { height: 2.5, width: 2.7 };
/** Sparks rise above open fires: size of their sheet relative to the cone. */
const SPARKS = { height: 5, width: 3.6 };

export const isFlame = (part: Part): boolean => part.color === C.fire && part.shape === 'cone';

/** Value noise without any texture; `sin`-free, so it looks the same on every graphics chip. */
export const noiseCode = /* glsl */ `
float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash21(i), hash21(i + vec2(1., 0.)), f.x), mix(hash21(i + vec2(0., 1.)), hash21(i + vec2(1., 1.)), f.x), f.y);
}
`;

const flameVertex = /* glsl */ `
attribute vec3 foot;
attribute vec4 tongue; // width, height, seed, sparks
varying vec2 at;
varying float seed;
varying float sparks;
varying float slim;
void main() {
  at = uv;
  seed = tongue.z;
  sparks = tongue.w;
  slim = tongue.y / tongue.x;
  mat4 place = modelMatrix;
  #ifdef USE_INSTANCING
    place = modelMatrix * instanceMatrix;
    // Two fires next to each other must not flicker alike
    seed += fract(dot(instanceMatrix[3].xz, vec2(.37, .73))) * 5.;
  #endif
  vec4 middle = place * vec4(foot, 1.);
  float across = length(place[0].xyz), upright = length(place[1].xyz);
  vec2 view = cameraPosition.xz - middle.xz;
  vec3 side = normalize(vec3(view.y, 0., -view.x) + vec3(1e-5, 0., 0.));
  // Seen from above, the sheet leans back so that it never shrinks to a line
  vec3 toEye = normalize(cameraPosition - middle.xyz);
  vec3 up = normalize(vec3(0., 1., 0.) - toEye * max(0., toEye.y) * .75);
  vec3 world = middle.xyz + side * uv.x * tongue.x * across + up * uv.y * tongue.y * upright;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
}
`;

const flameFragment = /* glsl */ `
uniform float time;
uniform float glow;
varying vec2 at;
varying float seed;
varying float sparks;
varying float slim;
${noiseCode}
void main() {
  vec3 light = vec3(0.);
  float cover = 0.;
  if (sparks > .5) {
    // A few sparks drift up and die
    vec2 grid = vec2(at.x * 6. + .55 * sin(at.y * 5. + time * .9 + seed), at.y * 9. - time * 1.15);
    vec2 cell = floor(grid);
    float pick = hash21(cell + seed);
    vec2 spot = vec2(hash21(cell + 3.1), hash21(cell + 7.7)) * .6 + .2;
    vec2 away = (fract(grid) - spot) * vec2(1., slim * 6. / 9.);
    float ember = step(.86, pick) * smoothstep(.05, .0, length(away));
    ember *= smoothstep(1., .35, at.y) * smoothstep(.03, .2, at.y) * smoothstep(.5, .3, abs(at.x));
    light = vec3(1., .33, .05) * ember * 5.;
  } else {
    float t = time * 1.15 + seed * 11.;
    // Eddies climb faster than the flame itself and pull it to the sides
    float slow = noise2(vec2(at.x * 1.7 + seed * 7., at.y * 1.5 * slim - t * 1.25));
    float quick = noise2(vec2(at.x * 4.6 - seed * 3., at.y * 3.2 * slim - t * 2.6));
    float fine = noise2(vec2(at.x * 10. + seed, at.y * 6. * slim - t * 4.1));
    float reach = .66 + .3 * noise2(vec2(t * 1.4, seed * 5.));
    float y = at.y / reach;
    float x = at.x + ((slow - .5) * .62 + (quick - .5) * .26) * smoothstep(.02, .75, at.y);
    // Slender, widest a little above the wood, ending in a tip
    float half_ = .235 * pow(clamp(y + .06, 0., 1.), .3) * pow(clamp(1. - y, 0., 1.), .72);
    float inside = (half_ - abs(x)) / .17 + (quick - .5) * .55 + (fine - .5) * .42;
    float body = smoothstep(0., .62, inside) * smoothstep(1.02, .8, y);
    body *= smoothstep(0., .1, at.y) * smoothstep(.5, .4, abs(at.x));
    float heat = clamp(body * (1.22 - .78 * y) * (.72 + .5 * slow), 0., 1.);
    light = mix(vec3(.75, .07, .004), vec3(1., .2, .012), smoothstep(.08, .45, heat));
    light = mix(light, vec3(1., .42, .06), smoothstep(.42, .78, heat));
    light = mix(light, vec3(1., .66, .24), smoothstep(.78, 1., heat));
    light *= body * (.55 + 1.75 * heat * heat);
    // The gas right above the embers is thin and bluish
    light += vec3(.03, .06, .2) * body * smoothstep(.2, .04, at.y);
    cover = body * (.25 + .45 * heat);
  }
  gl_FragColor = vec4(light * glow, cover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Material of all flames. `glow` follows the exposure of day and night (see FurnitureLibrary.setGlow). */
export function flameMaterial(): THREE.ShaderMaterial {
  const clock = sceneClock();
  const material = new THREE.ShaderMaterial({
    uniforms: { time: clock, glow: { value: 1 } },
    vertexShader: flameVertex,
    fragmentShader: flameFragment,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    // Flames give light and hide only a little of what is behind them
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  material.name = 'flames';
  material.userData.clock = clock;
  return material;
}

/** Day and night differ in exposure: a flame is always bright, but must not turn into a white blot. */
export const flameGlow = (lampGlow: number): number => THREE.MathUtils.clamp(0.95 + lampGlow * 0.14, 0.95, 1.7);

/** One sheet per tongue (4 corners each) and one with sparks above an open fire. */
export function flameGeometry(flames: readonly Part[], open: boolean): THREE.BufferGeometry {
  const sheets = flames.map((part, i) => ({ part, width: part.w * TONGUE.width, height: part.h * TONGUE.height, seed: i * 1.37 + part.x * 0.11, sparks: 0 }));
  const tallest = flames.reduce((a, b) => (b.h > a.h ? b : a));
  if (open) sheets.push({ part: tallest, width: tallest.w * SPARKS.width, height: tallest.h * SPARKS.height, seed: 2.3, sparks: 1 });
  const position: number[] = [], foot: number[] = [], tongue: number[] = [], uv: number[] = [], index: number[] = [];
  sheets.forEach(({ part, width, height, seed, sparks }, i) => {
    for (const [u, v] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]] as const) {
      // Where the sheet roughly is: culling and picking go by the plain geometry
      position.push((part.x + u * width) * CM, (part.z + v * height) * CM, (part.y + u * width * 0.3) * CM);
      foot.push(part.x * CM, part.z * CM, part.y * CM);
      tongue.push(width * CM, height * CM, seed, sparks);
      uv.push(u, v);
    }
    index.push(4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('foot', new THREE.Float32BufferAttribute(foot, 3));
  geometry.setAttribute('tongue', new THREE.Float32BufferAttribute(tongue, 4));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  // The sheets turn to the eye: they need the same room on all sides
  const room = new THREE.Box3();
  for (const { part, width, height } of sheets) {
    const reach = (width / 2) * CM;
    room.expandByPoint(new THREE.Vector3(part.x * CM - reach, part.z * CM, part.y * CM - reach));
    room.expandByPoint(new THREE.Vector3(part.x * CM + reach, (part.z + height) * CM, part.y * CM + reach));
  }
  geometry.boundingBox = room;
  geometry.boundingSphere = room.getBoundingSphere(new THREE.Sphere());
  return geometry;
}

/**
 * The same flames as a solid shape, frozen in one moment: exported models and the calculated photo know
 * neither time nor our own shading.
 */
export function solidFlames(flames: readonly Part[]): THREE.BufferGeometry {
  const profile = [[0.18, 0], [0.4, 0.1], [0.5, 0.26], [0.44, 0.45], [0.27, 0.68], [0.1, 0.88], [0.001, 1]] as const;
  const pieces = flames.map((part, i) => {
    const geometry = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 14);
    const position = geometry.getAttribute('position');
    for (let k = 0; k < position.count; k++) {
      const y = position.getY(k), turn = i * 2.1 + y * 3.4;
      position.setXYZ(k,
        (part.x + (position.getX(k) + 0.2 * y * Math.sin(turn)) * part.w) * CM,
        (part.z + y * part.h * 1.25) * CM,
        (part.y + (position.getZ(k) + 0.2 * y * Math.cos(turn)) * part.d) * CM);
    }
    geometry.computeVertexNormals();
    return geometry;
  });
  const merged = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return merged;
}

// ------------------------------------------------------------ what burns

/** Charred logs and the bed of embers: `part` is a log (cylinder) or the bed (sphere). */
export function emberGeometry(part: Part, solid: (part: Part) => THREE.BufferGeometry): THREE.BufferGeometry {
  let geometry: THREE.BufferGeometry;
  if (part.shape === 'sphere') geometry = coals(part);
  else {
    geometry = solid(part);
    geometry.deleteAttribute('uv');
  }
  const heat = part.shape === 'sphere' ? 1 : 0.62;
  geometry.setAttribute('heat', new THREE.Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count).fill(heat), 1));
  return geometry;
}

/** A shallow heap of broken charcoal within the ellipse of the part. */
function coals(part: Part): THREE.BufferGeometry {
  const lumps: THREE.BufferGeometry[] = [];
  const count = 46;
  const turn = new THREE.Euler(), matrix = new THREE.Matrix4(), size = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    // Sunflower pattern: even, but without rows
    const r = Math.sqrt((i + 0.5) / count), a = i * 2.39996;
    const wild = (k: number) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };
    const lump = new THREE.IcosahedronGeometry(1, 0);
    size.set(1, 0.72, 0.85).multiplyScalar((0.075 + 0.05 * wild(1)) * part.w * 0.62);
    turn.set(wild(2) * 6, wild(3) * 6, wild(4) * 6);
    lump.applyMatrix4(matrix.makeScale(size.x, size.y, size.z));
    lump.applyMatrix4(matrix.makeRotationFromEuler(turn));
    lump.translate(part.x + r * Math.cos(a) * part.w * 0.45, part.z + part.h * (0.35 + 0.5 * (1 - r * r)), part.y + r * Math.sin(a) * part.d * 0.45);
    lump.scale(CM, CM, CM);
    lump.deleteAttribute('uv');
    lumps.push(lump);
  }
  const merged = mergeGeometries(lumps);
  for (const lump of lumps) lump.dispose();
  return merged;
}

/** Charcoal with grey ash on top and glowing cracks that slowly breathe. Lit like any other surface. */
export function emberMaterial(): THREE.MeshStandardMaterial {
  const clock: SceneClock = sceneClock();
  const material = new THREE.MeshStandardMaterial({ color: '#2a2320', roughness: 0.95, flatShading: true });
  material.name = 'embers';
  material.userData.clock = clock;
  const glow = { value: 1 };
  material.userData.fireGlow = glow;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = clock;
    shader.uniforms.fireGlow = glow;
    shader.vertexShader = 'attribute float heat;\nvarying vec3 charAt;\nvarying float charHeat;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\ncharAt = position;\ncharHeat = heat;',
    );
    shader.fragmentShader = `uniform float time;\nuniform float fireGlow;\nvarying vec3 charAt;\nvarying float charHeat;\n${noiseCode}` + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float charFine = noise2(charAt.xz * 95. + charAt.y * 60.);
        float charWide = noise2(charAt.zx * 34. - charAt.y * 41.);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33, .31, .29), smoothstep(.5, .85, charWide) * .55 * charFine);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float breath = .8 + .2 * sin(time * 1.7 + charWide * 9.);
        float crack = 1. - smoothstep(.0, .3, abs(charFine - .5) + abs(charWide - .45) * .55);
        float ember = clamp(crack * 1.1 + smoothstep(.45, .1, charWide) * .5, 0., 1.) * charHeat * breath;
        totalEmissiveRadiance += mix(vec3(.5, .03, .002), vec3(1., .3, .035), ember) * ember * ember * 2.2 * fireGlow;`);
  };
  material.customProgramCacheKey = () => 'embers';
  return material;
}
