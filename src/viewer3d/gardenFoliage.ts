import * as THREE from 'three';

/** Repeatable down to a single shoot, also after replanning or switching to VR. */
export function gardenRandom(seed: number) {
  let state = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
}

const SIZE = 512;
export const CELLS = 4;
const CELL = SIZE / CELLS;
type Pixels = Uint8ClampedArray;
const pixel = (x: number, y: number) => ((y & (SIZE - 1)) * SIZE + (x & (SIZE - 1))) * 4;

/** Paint a single curled leaf into a repeating tile or a cutout. The midrib,
 * vein pairs and highlight change direction with the leaf. The shadow is only
 * deposited on existing leaves, so it never thickens the silhouette. */
function leaf(data: Pixels, x: number, y: number, a: number, len: number, width: number, hue: number, light: number) {
  const dx = Math.cos(a), dy = Math.sin(a);
  const x1 = x + len * dx, y1 = y + len * dy;
  const right = Math.ceil(Math.max(x, x1) + width), top = Math.ceil(Math.max(y, y1) + width);
  const left = Math.floor(Math.min(x, x1) - width), bottom = Math.floor(Math.min(y, y1) - width);
  const bend = .24 * Math.sin(17 * a);
  const fold = .21 * Math.sin(a * 9.1);
  const r = 46 + 49 * hue, g = 94 + 42 * hue, b = 49 - 5 * hue;
  for (let j = bottom; j <= top; j++) for (let i = left; i <= right; i++) {
    const t = ((i - x) * dx + (j - y) * dy) / len;
    if (t <= 0 || t >= 1) continue;
    const cross = 4 * t * (1 - t);
    const v = ((j - y) * dx - (i - x) * dy) / width + bend * cross;
    const edge = Math.abs(v);
    if (edge * edge > cross * (.46 + .74 * t)) continue;
    const rib = Math.max(0, 1 - edge * width * 1.4);
    const vein = Math.max(0, 1 - 9 * Math.abs(((t - edge * .12 + 1) * 6) % 1 - .5));
    const f = light * (.7 + t * .36 + (v > 0 ? fold : -fold) + .09 * vein + .38 * rib
      + .08 * Math.cos(v * 4) + .045 * Math.sin((i * 13 + j) * 4.7));
    const shadow = pixel(i + 2, j - 3);
    if (data[shadow + 3]) for (let c = 0; c < 3; c++) data[shadow + c] = data[shadow + c]! * .57;
    const k = pixel(i, j);
    data[k] = r * f; data[k + 1] = g * f; data[k + 2] = b * f; data[k + 3] = 255;
  }
}

function twigs(data: Pixels, random: () => number) {
  for (let n = 0; n < CELLS * CELLS; n++) {
    const x = (n % CELLS + .5) * CELL, y = Math.floor(n / CELLS) * CELL;
    const hue = random() * .75;
    for (const side of [-1, 1, 0]) {
      const dx = side * (17 + 9 * random()) + 6 * random() - 3;
      const dy = (side ? 50 : 75) + 9 * random();
      const sway = random() * 12 - 6;
      const along = (t: number) => x + dx * t + sway * (4 * t * (1 - t));
      for (let j = 3; j < dy; j++) {
        const k = pixel(Math.floor(along(j / dy)), y + j + 4);
        data.set([95, 78, 40, 255], k);
      }
      for (let j = 0; j < 11; j++) {
        const t = .18 + .074 * j;
        const a = Math.atan2(dy, dx) + (j % 2 ? 1 : -1) * (1.23 - t * .62 + random() * .44);
        const len = 17 + 11 * random();
        leaf(data, along(t), y + dy * t + 4, a, len, len * (.19 + .087 * random()), hue + .3 * t, .73 + .36 * random() + .2 * t);
      }
      leaf(data, x + dx, y + dy + 3, Math.atan2(dy, dx), 23 + random() * 7, 6, hue + .38, 1.17);
    }
  }
}

export function foliageMap(kind: 'crown' | 'spray') {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  const random = gardenRandom(3348);
  if (kind === 'crown') {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 19; data[i + 1] = 29; data[i + 2] = 14; data[i + 3] = 255;
    }
    for (let i = 0; i < 2250; i++) {
      const len = 17 + 22 * random();
      leaf(data, random() * SIZE, random() * SIZE, random() * Math.PI * 2, len, len * .24, random() * .8, .47 + random() * .58);
    }
  } else twigs(data, random);
  const map = new THREE.DataTexture(new Uint8Array(data.buffer), SIZE, SIZE, THREE.RGBAFormat);
  map.name = 'garden-' + kind;
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  if (kind === 'crown') map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;
  return map;
}

/** Shading follows the volume of the plant rather than the front/back of a
 * single cutout. The cutouts are opaque after the alpha test, also in stereo. */
export function foliageMaterial(kind: 'crown' | 'spray' | 'turf') {
  const solid = kind === 'crown';
  const m = new THREE.MeshStandardMaterial({
    map: kind === 'turf' ? null : foliageMap(kind), vertexColors: true, roughness: .88, envMapIntensity: .28,
    alphaTest: kind === 'spray' ? .41 : 0, side: solid ? THREE.FrontSide : THREE.DoubleSide,
  });
  m.name = 'garden-' + kind;
  m.onBeforeCompile = shader => {
    if (!solid) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal *= faceDirection;');
    // Backlit leaves transmit a little sun. Use the existing directional
    // light so the effect follows the hour and ends at sunset.
    if (kind !== 'turf') shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        float through = max(0., -dot(normal, directionalLights[0].direction));
        reflectedLight.indirectDiffuse += diffuseColor.rgb * directionalLights[0].color * (.061 + .14 * through);
      #endif
    `);
  };
  m.customProgramCacheKey = () => 'garden-' + kind;
  m.addEventListener('dispose', () => m.map?.dispose());
  return m;
}
