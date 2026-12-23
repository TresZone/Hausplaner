import * as THREE from 'three';
import type { Project } from '../model/types';
import type { AerialCorners } from './aerialGround';
import { foliageMaterial, gardenRandom } from './gardenFoliage';
import { gardenSurface } from './gardenSurface';
import type { QualityLevel } from './renderSettings';

const SPAN = 2; // metres per patch
const UPDATE_STEP = .24;
type Level = QualityLevel | 'ultra';
// Keep the near-field density and stone range independent of the grass horizon.
// `near` is the limit for the full tuft. On high and ultra, a subset lives longer.
const profiles = {
  low:    { grass: 16, density: 1520, chips: 26, near: 3.85, reach: 3.85, stoneReach: 3.3 },
  medium: { grass: 17, density: 1910, chips: 29, near: 5.25, reach: 5.25, stoneReach: 3.8 },
  high:   { grass: 18, density: 2520, chips: 33, near: 5.25, reach: 10,   stoneReach: 4.3 },
  ultra:  { grass: 12, density: 3250, chips: 37, near: 9.5,  reach: 36,   stoneReach: 4.9 },
};
const compactHigh = { ...profiles.medium, near: 4.4, reach: profiles.high.reach };
type Profile = typeof profiles.low;
type Surface = ReturnType<typeof gardenSurface>;
type Patch = ReturnType<Surface>;

/** A tuft is just tapered, opaque blades. No facing cards or straight seams
 * when looking into the turf from above. Every patch shares this geometry. */
function blades(profile: Profile) {
  const { density, grass, near, reach } = profile;
  const pitch = SPAN / grass;
  const pos: number[] = [], color: number[] = [], normals: number[] = [], detail: number[] = [];
  const count = Math.round(pitch * pitch * density);
  const layered = near < reach;
  const farCount = Math.round(count * .18), midCount = Math.round(count * .42);
  const mid = reach * .69;
  // Long views use fewer, larger tufts with the same blades per square metre.
  // Entries give the prefix length and the last distance at which it contributes.
  const bands = profile === profiles.ultra
    ? [[3, reach], [6, 28], [12, 21.5], [24, 16.5], [45, 12.5], [count, near]] as const
    : layered ? [[farCount, reach], [midCount, mid], [count, near]] as const : [[count, reach]] as const;
  const random = gardenRandom(5043);
  for (let i = 0; i < count; i++) {
    const a = i * 2.4, r = Math.sqrt(random()) * pitch * .72;
    const px = Math.cos(a) * r, pz = Math.sin(a) * r;
    const band = bands.findIndex(([n]) => i < n);
    const [last, limit] = bands[band]!;
    const first = bands[band - 1]?.[0] ?? 0;
    // Stagger the individual tips between adjacent bands. At long range
    // spread their bases so they still cover pixels between the thin tips.
    const extra = profile === profiles.ultra ? Math.max(0, limit - 13) / 23 : 0;
    const width = (1 + extra) * (.0041 + random() * .0057) * (density < 1800 ? 1.25 : 1);
    const h = .043 + random() * .051;
    const lean = random() * .63 + .28;
    const tilt = a + 1.8 * (random() - .5), dx = Math.cos(tilt), dz = Math.sin(tilt);
    const x = .5 * width * dz, z = -.5 * width * dx;
    pos.push(px - x, -.01, pz - z, px + x, -.01, pz + z, px + h * dx * lean + .018, h, pz + h * dz * lean);
    if (layered) {
      // All three vertices share the same end distance. The lateral offset
      // widens subpixel blades in the distance without moving their roots.
      const end = profile === profiles.ultra
        ? THREE.MathUtils.lerp(limit, bands[band + 1]?.[1] ?? near * .81, (i - first) / (last - first))
        : limit;
      detail.push(-x, -z, end, x, z, end, 0, 0, end);
    }
    normals.push(dx * .26, .96, dz * .26, dx * .26, .96, dz * .26, dx * .79, .61, dz * .79);
    const l = .72 + .28 * random();
    // A single straw-coloured tip would dominate a five-blade tuft at distance.
    const straw = random() < .036;
    const warm = straw ? (layered && i < farCount ? .29 : 1) : 0;
    for (const f of [.09, .18, 1.58]) {
      color.push((33 + 69 * warm) * l * f, (75 + 4 * warm) * l * f, (15 + 20 * warm) * l * f);
    }
  }
  // The shorter buffers are exact prefixes. Swap only after the missing
  // blades have completely faded for every tuft in the patch.
  const variant = (n: number) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos.slice(0, n * 9), 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals.slice(0, n * 9), 3));
    geo.setAttribute('color', new THREE.Uint8BufferAttribute(color.slice(0, n * 9), 3, true));
    if (layered) geo.setAttribute('blade', new THREE.Float32BufferAttribute(detail.slice(0, n * 9), 3));
    geo.computeBoundingSphere();
    if (layered) geo.boundingSphere!.radius += .025;
    return geo;
  };
  const levels = bands.map(([n, limit]) => ({ geometry: variant(n), limit })).reverse();
  return {
    full: levels[0]!.geometry,
    at(distance: number) {
      // The centre needn't be updated for every step or for each eye in VR.
      const closest = distance - UPDATE_STEP - .1;
      return (levels.find(level => closest <= level.limit) ?? levels[levels.length - 1]!).geometry;
    },
    dispose() {
      for (const level of levels) level.geometry.dispose();
    },
  };
}

function lawn(geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial, patch: Patch, random: () => number,
    x: number, z: number, span: number, count: number) {
  const pitch = span / count;
  let lowest = Infinity, highest = -Infinity;
  const transform = new THREE.Matrix4(), tint = new THREE.Color();
  let mesh: THREE.InstancedMesh | null = null;
  let index = 0;
  for (let i = 0; i < count; i++) for (let j = 0; j < count; j++) {
    const px = x + (i + .19 + random() * .62) * pitch, pz = z + (j + .19 + random() * .62) * pitch;
    const root = patch(px, pz, 5, true);
    if (!root || !Number.isFinite(root.y)) continue;
    if (!mesh) {
      mesh = new THREE.InstancedMesh(geo, mat, count * count);
      mesh.name = 'garden-turf';
      mesh.receiveShadow = true;
    }
    lowest = Math.min(lowest, root.y);
    highest = Math.max(highest, root.y);
    const patchiness = .5 * (Math.cos(px * 5 + Math.sin(pz * 7)) + Math.sin(pz * 4 + px * 6));
    const a = 6.28 * random();
    const h = (.71 + random() * .47) * (1 + .19 * patchiness);
    const l = (.74 + random() * .32) * (.93 + .23 * patchiness);
    transform.makeRotationY(a);
    transform.elements[5] = h;
    transform.setPosition(px, root.y, pz);
    mesh.setMatrixAt(index, transform);
    mesh.setColorAt(index++, tint.setRGB(l, l * (.96 + .08 * random()), l));
  }
  if (mesh) {
    mesh.count = index;
    mesh.computeBoundingSphere();
    // Roots are in world space. Include the longest lean, the widened
    // distant tips and the vertical fade, independent of the current LOD.
    mesh.boundingBox = new THREE.Box3(
      new THREE.Vector3(x - .26, lowest - .22, z - .26),
      new THREE.Vector3(x + span + .26, highest + .16, z + span + .26),
    );
  }
  return mesh;
}

/** One shared chip. It is embedded in the base map. The nearly black lower
 * ring represents the crevice between this stone and its neighbours. */
function chip(sides: number) {
  const pos = [.055, 1, -.071], uv = [.5, .5], normals = [-.07, 1, .055], color = [255, 255, 255], index: number[] = [];
  const random = gardenRandom(456);
  for (let m = 0; m < sides; m++) {
    const angle = (m + random() * .24) * Math.PI * 2 / sides;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const r = .83 + random() * .17, shape = .42 + random() * .37;
    const shoulder = .42 + random() * .41;
    pos.push(dx * shape, shoulder, dz * shape, dx * r, -.155, dz * r);
    uv.push(.5 + dx * .27, .5 + dz * .27, .5 + dx * .5, .5 + dz * .5);
    normals.push(dx, .45 + .34 * random(), dz, dx, .038, dz);
    const light = 159 + 96 * random();
    color.push(light, light, light, 6, 6, 6);
    const a = 1 + m * 2, b = 1 + ((m + 1) % sides) * 2;
    index.push(0, b, a, a, b, b + 1, a, b + 1, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Uint8BufferAttribute(color, 3, true));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeBoundingSphere();
  return geo;
}

/** Each instance has its own pitch, shear, length and colour. Thin bark
 * chips on planting beds use the same material and the same draw call. */
function gravel(geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial, patch: Patch, random: () => number,
    x: number, z: number, count: number) {
  const pitch = SPAN / count;
  const transform = new THREE.Matrix4(), tint = new THREE.Color();
  let mesh: THREE.InstancedMesh | null = null;
  let index = 0;
  for (let i = 0; i < count; i++) for (let j = 0; j < count; j++) {
    const px = x + (i + random()) * pitch, pz = z + (j + random()) * pitch;
    const radius = .008 + random() ** .83 * .024;
    const root = patch(px, pz, radius * 100, false);
    if (!root || !Number.isFinite(root.y)) continue;
    if (!mesh) {
      mesh = new THREE.InstancedMesh(geo, mat, count * count);
      mesh.name = 'garden-stones';
      mesh.receiveShadow = true;
    }
    const { y, bed } = root;
    const minor = radius * (bed ? .21 + random() * .29 : .51 + random() * .47);
    const height = radius * (bed ? .29 : .31 + random() * .34);
    const heading = random() * 6.28, c = Math.cos(heading), s = Math.sin(heading);
    const shift = (random() - .5) * .52 * radius;
    const light = bed ? .052 + random() * .14 : .18 + .48 * random() ** 1.4;
    const warmth = random() * .22;
    transform.set(
      c * radius, c * shift, -s * minor, px,
      0, height, 0, y,
      s * radius, s * shift, c * minor, pz,
      0, 0, 0, 1,
    );
    mesh.setMatrixAt(index, transform);
    mesh.setColorAt(index++, tint.setRGB(light * (.93 + warmth), light * (bed ? .52 : .96), light * (bed ? .26 : 1 - warmth)));
  }
  if (mesh) {
    mesh.count = index;
    mesh.computeBoundingSphere();
  }
  return mesh;
}

// Small mineral flecks and broken veins share one texture. Each stone sees
// another part of it and takes its base colour from its own vertices.
function stoneMaterial() {
  const size = 128, data = new Uint8ClampedArray(size * size * 4);
  const random = gardenRandom(6791);
  const field = new Float32Array(size * size);
  for (const step of [1, 2, 4, 8, 16, 32]) {
    const n = size / step;
    const values = Float32Array.from({ length: n * n }, () => random() - .5);
    const at = (u: number, v: number) => values[(v % n) * n + u % n]!;
    for (let i = 0; i < field.length; i++) {
      const px = (i % size) / step, py = Math.floor(i / size) / step;
      const x = Math.floor(px), y = Math.floor(py);
      const mix = THREE.MathUtils.lerp;
      field[i] = field[i]! + mix(mix(at(x, y), at(x + 1, y), px - x),
        mix(at(x, y + 1), at(x + 1, y + 1), px - x), py - y) * (step === 1 ? 120 : 52);
    }
  }
  for (let i = 0; i < field.length; i++) {
    const shade = 193 + field[i]!;
    data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = shade;
    data[4 * i + 3] = 255;
  }
  const map = new THREE.DataTexture(new Uint8Array(data.buffer), size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({
    name: 'garden-stones', roughness: .93, envMapIntensity: .34, vertexColors: true, map,
  });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `
      #include <uv_vertex>
      vMapUv = vMapUv * .46 + instanceMatrix[3].xz * 5.3;
    `);
  };
  material.addEventListener('dispose', () => map.dispose());
  return material;
}

/** Sink the geometry into the matching ground texture before recycling the
 * patch. No alpha blending, screen-space dithering or animation loop. */
function fade(material: THREE.MeshStandardMaterial, reach: number, drop: number, layered = false) {
  material.userData.coverRange = [reach, drop];
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + (layered ? '|layered-grass' : '|ground-cover');
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.coverRange = { value: new THREE.Vector2(reach, drop) };
    if (layered) {
      // Keep the density change gradual and coherent in both eyes. Match
      // the baking of these offsets in the path-traced photo.
      shader.vertexShader = 'uniform vec2 coverRange; attribute vec3 blade;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float d = distance(cameraPosition, instanceMatrix[3].xyz);
        float fade = smoothstep(blade.z * .68, blade.z, d);
        transformed.xz += blade.xy * (1.4 * smoothstep(2.5, 8.5, d));
        transformed.y -= coverRange.y * fade;
      `);
      return;
    }
    shader.vertexShader = 'uniform vec2 coverRange;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec3 root = instanceMatrix[3].xyz;
      transformed.y -= coverRange.y * smoothstep(coverRange.x * .62, coverRange.x, distance(cameraPosition, root));
    `);
  };
  return material;
}

// Millimetre-scale contact at the base is finer than the house's shadow
// map. Reuse the stone transforms for one soft footprint per chip.
function contactMaterial(reach: number) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    uniforms: { reach: { value: reach } },
    vertexShader: `
      uniform float reach;
      varying vec2 offset;
      varying float weight;
      void main() {
        vec3 root = instanceMatrix[3].xyz;
        offset = position.xy * 1.65;
        vec4 p = instanceMatrix * vec4(offset.x, 0., -offset.y, 1.);
        p.y += .0006;
        weight = 1. - smoothstep(reach * .60, reach * .91, distance(root, cameraPosition));
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: `
      varying vec2 offset;
      varying float weight;
      void main() {
        float shade = 1. - smoothstep(.16, 2.45, dot(offset, offset));
        gl_FragColor = vec4(0., 0., 0., .69 * shade * weight);
      }`,
  });
}

/** The amount of detail depends on viewing distance and quality, never on
 * parcel size. Keep neighbouring patches when crossing a grid line. */
export class GardenCover {
  readonly root = new THREE.Group();
  private patches = new Map<string, THREE.InstancedMesh | null>();
  private surface?: Surface;
  private source?: { project: Project; site: THREE.Group; terrain?: THREE.BufferGeometry };
  private aerial?: AerialCorners | null;
  private profile = profiles.low;
  private shadow?: THREE.ShaderMaterial;
  private footprint?: THREE.PlaneGeometry;
  private stone?: THREE.BufferGeometry;
  private tufts?: ReturnType<typeof blades>;
  private turf?: THREE.MeshStandardMaterial;
  private chips?: THREE.MeshStandardMaterial;
  private center = new THREE.Vector3(Infinity, Infinity, Infinity);
  /** One invisible tuft and stone for the first picture (see showAll). */
  private samples?: THREE.Group;

  constructor() {
    this.root.name = 'garden-cover';
  }

  setAerial(corners: AerialCorners | null) {
    this.aerial = corners;
    this.clear();
    this.surface = undefined;
  }

  configure(project: Project, site: THREE.Group, terrain: THREE.BufferGeometry | undefined, level: Level, compact = false) {
    const profile = compact && level === 'high' ? compactHigh : profiles[level];
    if (profile === this.profile && project === this.source?.project && site === this.source.site && terrain === this.source.terrain) return;
    if (profile !== this.profile) this.dispose();
    else this.clear();
    this.source = { project, site, terrain };
    this.profile = profile;
    this.surface = undefined;
  }

  /**
   * Grass and gravel only appear close to the eye, so a visit would stop for their shaders at the first look
   * outside. While the loading screen is up, one tuft and one stone without any size are drawn as well.
   */
  showAll(on: boolean) {
    if (!on) {
      this.samples?.removeFromParent();
      for (const mesh of this.samples?.children ?? []) (mesh as THREE.InstancedMesh).dispose();
      this.samples = undefined;
      return;
    }
    if (!this.source || this.samples) return;
    const { turf, tufts } = this.grass();
    const { stone, chips, footprint, shadow } = this.gravel();
    this.samples = new THREE.Group();
    this.samples.name = 'garden-samples';
    for (const [geometry, material] of [[tufts.full, turf], [stone, chips], [footprint, shadow]] as const) {
      const mesh = new THREE.InstancedMesh(geometry, material, 1);
      mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
      if (material !== shadow) {
        mesh.setColorAt(0, new THREE.Color());
        mesh.receiveShadow = true;
      }
      mesh.frustumCulled = false;
      this.samples.add(mesh);
    }
    this.root.add(this.samples);
  }

  private grass() {
    const { near, reach } = this.profile;
    const layered = near < reach;
    this.tufts ??= blades(this.profile);
    this.turf ??= fade(foliageMaterial('turf'), reach, layered ? .115 : .14, layered);
    return { tufts: this.tufts, turf: this.turf };
  }

  private gravel() {
    const { stoneReach } = this.profile;
    this.stone ??= chip(this.profile === profiles.low ? 6 : 7);
    this.chips ??= fade(stoneMaterial(), stoneReach, 1.07);
    this.shadow ??= contactMaterial(stoneReach);
    this.footprint ??= new THREE.PlaneGeometry(2, 2);
    return { stone: this.stone, chips: this.chips, shadow: this.shadow, footprint: this.footprint };
  }

  update(eye: THREE.Vector3) {
    if (!this.source || this.center.distanceToSquared(eye) < UPDATE_STEP ** 2) return;
    this.center.copy(eye);
    const profile = this.profile;
    const { project, site, terrain } = this.source;
    const keep = new Set<string>();
    if (terrain && !terrain.boundingBox) terrain.computeBoundingBox();
    const top = terrain?.boundingBox?.max.y ?? 0;
    const bottom = terrain?.boundingBox?.min.y ?? 0;
    for (const grass of [true, false]) {
      const reach = (grass ? profile.reach : profile.stoneReach) + .5;
      if (eye.y >= top + reach || eye.y <= bottom - reach) continue;
      this.surface ??= gardenSurface(project, site, terrain, this.aerial);
      // Batch the longer horizon in 4 m squares. Gravel keeps its original
      // grid, placement and range when the lawn quality changes.
      const span = grass && profile === profiles.ultra ? 2 * SPAN : SPAN;
      for (let i = Math.floor((eye.x - reach) / span); i <= Math.floor((eye.x + reach) / span); i++) {
        for (let j = Math.floor((eye.z - reach) / span); j <= Math.floor((eye.z + reach) / span); j++) {
          const x = i * span, z = j * span;
          const dx = Math.max(x - eye.x, 0, eye.x - x - span), dz = Math.max(z - eye.z, 0, eye.z - z - span);
          const distance = Math.sqrt(dx * dx + dz * dz + (terrain ? 0 : eye.y * eye.y));
          if (distance > reach) continue;
          const key = i + ':' + j + ':' + grass;
          keep.add(key);
          const existing = this.patches.get(key);
          if (existing !== undefined) {
            if (grass && existing && this.tufts) existing.geometry = this.tufts.at(distance);
            continue;
          }
          const patch = this.surface(x, z, span);
          const random = gardenRandom(Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ (grass ? 5813 : 671));
          let mesh: THREE.InstancedMesh | null;
          if (grass) {
            const { tufts, turf } = this.grass();
            mesh = lawn(tufts.full, turf, patch, random, x, z, span, profile.grass * span / SPAN);
            if (mesh) mesh.geometry = tufts.at(distance);
          } else {
            const { stone, chips, shadow, footprint } = this.gravel();
            mesh = gravel(stone, chips, patch, random, x, z, profile.chips);
            if (mesh) {
              const shade = new THREE.InstancedMesh(footprint, shadow, 0);
              shade.instanceMatrix = mesh.instanceMatrix;
              shade.count = mesh.count;
              shade.boundingSphere = mesh.boundingSphere!.clone();
              shade.boundingSphere.radius += .04;
              mesh.add(shade);
              mesh.addEventListener('dispose', () => shade.dispose());
            }
          }
          if (mesh) this.root.add(mesh);
          this.patches.set(key, mesh);
        }
      }
    }
    for (const [key, mesh] of this.patches) if (!keep.has(key)) {
      mesh?.removeFromParent();
      mesh?.dispose();
      this.patches.delete(key);
    }
  }

  private clear() {
    this.showAll(false);
    for (const mesh of this.patches.values()) mesh?.dispose();
    this.root.clear();
    this.patches.clear();
    this.center.set(Infinity, Infinity, Infinity);
  }

  dispose() {
    this.clear();
    this.source = this.surface = undefined;
    this.shadow?.dispose();
    this.footprint?.dispose();
    this.shadow = this.footprint = undefined;
    this.stone?.dispose();
    this.stone = undefined;
    this.tufts?.dispose();
    this.tufts = undefined;
    this.turf?.dispose();
    this.chips?.dispose();
    this.turf = this.chips = undefined;
  }
}
