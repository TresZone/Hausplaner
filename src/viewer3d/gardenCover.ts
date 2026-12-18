import * as THREE from 'three';
import type { Project } from '../model/types';
import type { AerialCorners } from './aerialGround';
import { foliageMaterial, gardenRandom } from './gardenFoliage';
import { gardenSurface } from './gardenSurface';
import type { QualityLevel } from './renderSettings';

const SPAN = 2; // metres per patch
const profiles = {
  low:    { grass: 16, density: 1520, chips: 26, reach: 3.85, stoneReach: 3.3 },
  medium: { grass: 17, density: 1910, chips: 29, reach: 4.4, stoneReach: 3.8 },
  high:   { grass: 18, density: 2520, chips: 33, reach: 5.25, stoneReach: 4.3 },
  ultra:  { grass: 19, density: 3250, chips: 37, reach: 6.3, stoneReach: 4.9 },
};
type Level = QualityLevel | 'ultra';
type Surface = ReturnType<typeof gardenSurface>;
type Patch = ReturnType<Surface>;

/** A tuft is just tapered, opaque blades. No facing cards or straight seams
 * when looking into the turf from above. Every patch shares this geometry. */
function blades(count: number, pitch: number) {
  const pos: number[] = [], color: number[] = [], normals: number[] = [];
  const random = gardenRandom(5043);
  const bladeCount = Math.round(pitch * pitch * count);
  for (let i = 0; i < bladeCount; i++) {
    const a = i * 2.4, r = Math.sqrt(random()) * pitch * .72;
    const px = Math.cos(a) * r, pz = Math.sin(a) * r;
    const width = (.0041 + random() * .0057) * (count < 1800 ? 1.25 : 1);
    const h = .043 + random() * .051;
    const lean = random() * .63 + .28;
    const tilt = a + 1.8 * (random() - .5), dx = Math.cos(tilt), dz = Math.sin(tilt);
    const x = .5 * width * dz, z = -.5 * width * dx;
    pos.push(px - x, -.01, pz - z, px + x, -.01, pz + z, px + h * dx * lean + .018, h, pz + h * dz * lean);
    normals.push(dx * .26, .96, dz * .26, dx * .26, .96, dz * .26, dx * .79, .61, dz * .79);
    const l = .72 + .28 * random();
    const straw = random() < .036;
    for (const f of [.09, .18, 1.58]) {
      color.push((straw ? 102 : 33) * l * f, (straw ? 79 : 75) * l * f, (straw ? 35 : 15) * l * f);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Uint8BufferAttribute(color, 3, true));
  geo.computeBoundingSphere();
  return geo;
}

function lawn(geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial, patch: Patch, random: () => number,
    x: number, z: number, count: number) {
  const pitch = SPAN / count;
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
function fade(material: THREE.MeshStandardMaterial, reach: number, drop: number) {
  material.userData.coverRange = [reach, drop];
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|ground-cover';
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.coverRange = { value: new THREE.Vector2(reach, drop) };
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
  private level: Level = 'low';
  private shadow?: THREE.ShaderMaterial;
  private footprint?: THREE.PlaneGeometry;
  private stone?: THREE.BufferGeometry;
  private tuft?: THREE.BufferGeometry;
  private turf?: THREE.MeshStandardMaterial;
  private chips?: THREE.MeshStandardMaterial;
  private center = new THREE.Vector3(Infinity, Infinity, Infinity);

  constructor() {
    this.root.name = 'garden-cover';
  }

  setAerial(corners: AerialCorners | null) {
    this.aerial = corners;
    this.clear();
    this.surface = undefined;
  }

  configure(project: Project, site: THREE.Group, terrain: THREE.BufferGeometry | undefined, level: Level) {
    if (level === this.level && project === this.source?.project && site === this.source.site && terrain === this.source.terrain) return;
    if (level !== this.level) this.dispose();
    else this.clear();
    this.source = { project, site, terrain };
    this.level = level;
    this.surface = undefined;
  }

  update(eye: THREE.Vector3) {
    if (!this.source || this.center.distanceToSquared(eye) < .24 ** 2) return;
    this.center.copy(eye);
    const profile = profiles[this.level];
    const { project, site, terrain } = this.source;
    const keep = new Set<string>();
    const reach = profile.reach + .5;
    if (terrain && !terrain.boundingBox) terrain.computeBoundingBox();
    const top = terrain?.boundingBox?.max.y ?? 0;
    const bottom = terrain?.boundingBox?.min.y ?? 0;
    if (eye.y < top + reach && eye.y > bottom - reach) {
      this.surface ??= gardenSurface(project, site, terrain, this.aerial);
      for (let i = Math.floor((eye.x - reach) / SPAN); i <= Math.floor((eye.x + reach) / SPAN); i++) {
        for (let j = Math.floor((eye.z - reach) / SPAN); j <= Math.floor((eye.z + reach) / SPAN); j++) {
          const x = i * SPAN, z = j * SPAN;
          const dx = Math.max(x - eye.x, 0, eye.x - x - SPAN), dz = Math.max(z - eye.z, 0, eye.z - z - SPAN);
          const distance = Math.sqrt(dx * dx + dz * dz + (terrain ? 0 : eye.y * eye.y));
          if (distance > reach) continue;
          for (const grass of [true, false]) {
            if (!grass && distance > profile.stoneReach + .5) continue;
            const key = i + ':' + j + ':' + grass;
            keep.add(key);
            if (this.patches.has(key)) continue;
            const patch = this.surface(x, z, SPAN);
            const random = gardenRandom(Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ (grass ? 5813 : 671));
            let mesh: THREE.InstancedMesh | null;
            if (grass) {
              this.tuft ??= blades(profile.density, SPAN / profile.grass);
              this.turf ??= fade(foliageMaterial('turf'), profile.reach, .14);
              mesh = lawn(this.tuft, this.turf, patch, random, x, z, profile.grass);
            } else {
              this.stone ??= chip(this.level === 'low' ? 6 : 7);
              this.chips ??= fade(stoneMaterial(), profile.stoneReach, 1.07);
              mesh = gravel(this.stone, this.chips, patch, random, x, z, profile.chips);
              if (mesh) {
                this.shadow ??= contactMaterial(profile.stoneReach);
                this.footprint ??= new THREE.PlaneGeometry(2, 2);
                const shade = new THREE.InstancedMesh(this.footprint, this.shadow, 0);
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
    }
    for (const [key, mesh] of this.patches) if (!keep.has(key)) {
      mesh?.removeFromParent();
      mesh?.dispose();
      this.patches.delete(key);
    }
  }

  private clear() {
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
    this.tuft?.dispose();
    this.tuft = undefined;
    this.turf?.dispose();
    this.chips?.dispose();
    this.turf = this.chips = undefined;
  }
}
