import * as THREE from 'three';
import type { Floor } from '../model/types';
import { DEFAULT_MATERIALS, findSurfaceMaterial } from '../catalog/materials';
import { boundsOf, pointInPolygon, projectOnSegment } from '../utils/geometry';
import { lampPositions } from './furniture';
import { objectCorners } from '../catalog/placement';
import { objectItem } from '../catalog/objectItem';

// A horizontal irradiance field per storey. Channels stay independent so the sun,
// lamps and exposure can change without recomputing the architectural part.
const LIMIT = 12;
const cache = new WeakMap<Floor, Map<number, Field>>();
interface Field {
  area: THREE.Vector4;
  pixels: Uint8Array;
  direction: Uint8Array;
}
const byte = (n: number) => Math.round(255 * THREE.MathUtils.clamp(n, 0, 1));
export function bakeLight(floor: Floor, size: number): Field {
  const prior = cache.get(floor)?.get(size);
  if (prior) return prior;
  const pixels = new Uint8Array(size * size * 4);
  const bounds = boundsOf(floor.rooms.flatMap((r) => r.polygon));
  const direction = new Uint8Array(pixels.length);
  const result = { area: new THREE.Vector4(), pixels, direction };
  if (!bounds) return result;
  const x = bounds.minX - 40,
    z = bounds.minY - 40;
  const w = bounds.maxX - x + 40,
    h = bounds.maxY - z + 40;
  result.area.set(x / 100, z / 100, 100 / w, 100 / h);
  const lamps = lampPositions(floor.objects).filter((l) => l.intensity > 0);
  const walls = floor.walls;
  const occluders = floor.objects.flatMap((obj) => {
    if (obj.elevation > 22 || obj.folded !== undefined) return [];
    const item = objectItem(obj);
    if (item.height * obj.scale.z < 7 || item.foldable || item.collision === 'parts') return [];
    const polygon = objectCorners(obj);
    return [{ polygon, box: boundsOf(polygon)! }];
  });
  const labels = new Int32Array(size * size);
  for (const [index, room] of floor.rooms.entries()) {
    const box = boundsOf(room.polygon);
    if (!box) continue;
    const floorColor = new THREE.Color(findSurfaceMaterial(room.floorMaterialId, DEFAULT_MATERIALS.floor).color);
    const tint = THREE.MathUtils.clamp((floorColor.r - floorColor.b) * 1.5, -0.5, 0.9);
    const sources: { x: number; y: number; flux: number; lamp: boolean; down?: boolean }[] = [];
    for (const wall of walls) {
      const dx = wall.end.x - wall.start.x,
        dy = wall.end.y - wall.start.y;
      const len = Math.hypot(dx, dy) || 1;
      for (const opening of floor.openings) {
        if (opening.wallId !== wall.id) continue;
        if (opening.kind !== 'window' && !['glass', 'terrace', 'lift-slide'].includes(opening.doorStyle ?? '')) continue;
        // A long wall can border multiple rooms. Resolve the sides at each aperture.
        const side = (sign: number) => {
          const offset = sign * (wall.thickness / 2 + 3);
          const p = {
            x: wall.start.x + (dx * opening.offset - dy * offset) / len,
            y: wall.start.y + (dy * opening.offset + dx * offset) / len,
          };
          return floor.rooms.find((r) => pointInPolygon(p, r.polygon));
        };
        const left = side(1),
          right = side(-1);
        if (room !== left && room !== right) continue;
        const area = (opening.width * opening.height) / 10000;
        const count = Math.max(1, Math.min(10, Math.ceil(opening.width / 60)));
        for (let j = 0; j < count; j++) {
          const u = (opening.offset + opening.width * ((j + 0.5) / count - 0.5)) / len;
          sources.push({
            x: wall.start.x + dx * u,
            y: wall.start.y + dy * u,
            flux: (area / count) * (left && right ? 0.09 : 1),
            lamp: false,
          });
        }
      }
    }
    for (const lamp of lamps) {
      const p = { x: lamp.position.x * 100, y: lamp.position.z * 100 };
      if (pointInPolygon(p, room.polygon))
        sources.push({ ...p, flux: lamp.intensity / 70, lamp: true, down: lamp.beam !== undefined && lamp.beam < 75 });
    }
    // Rasterise only within each room. Nearby openings receive more weight than
    // remote ones. The solar shadow pass still resolves direct light separately.
    const startX = Math.max(0, Math.floor(((box.minX - x) / w) * size));
    const endX = Math.min(size, Math.ceil(((box.maxX - x) / w) * size));
    const startZ = Math.max(0, Math.floor(((box.minY - z) / h) * size));
    const endZ = Math.min(size, Math.ceil(((box.maxY - z) / h) * size));
    const furniture = occluders.filter(
      (o) => o.box.minX <= box.maxX && o.box.maxX >= box.minX && o.box.minY <= box.maxY && o.box.maxY >= box.minY,
    );
    for (let v = startZ; v < endZ; v++)
      for (let u = startX; u < endX; u++) {
        const p = { x: x + ((u + 0.5) * w) / size, y: z + ((v + 0.5) * h) / size };
        if (!pointInPolygon(p, room.polygon)) continue;
        let sky = 0,
          pool = 0,
          glow = 0,
          dx = 0,
          dz = 0;
        for (const s of sources) {
          const d2 = ((p.x - s.x) ** 2 + (p.y - s.y) ** 2) / 10000;
          if (s.lamp) {
            glow += s.flux / (1 + d2 * 1.05);
            if (s.down) pool += s.flux * Math.exp(-2.2 * d2);
          } else {
            const flux = s.flux / (1.45 + d2 * 0.68);
            sky += flux;
            const weight = flux / (100 * Math.sqrt(0.16 + d2));
            dx += (s.x - p.x) * weight;
            dz += (s.y - p.y) * weight;
          }
        }
        // Occlusion at wall junctions is baked into the indirect channels.
        // Broad enough to be sampled by the coarse mobile grid.
        let wallDistance = 50;
        for (let j = 0; j < room.polygon.length; j++) {
          const a = room.polygon[j]!,
            b = room.polygon[(j + 1) % room.polygon.length]!;
          wallDistance = Math.min(wallDistance, projectOnSegment(p, a, b).distance);
        }
        const attenuation = 1 - 0.34 * (1 - wallDistance / 50) ** 2;
        const occupied = furniture.some(
          (o) => p.x >= o.box.minX && p.x <= o.box.maxX && p.y >= o.box.minY && p.y <= o.box.maxY && pointInPolygon(p, o.polygon),
        );
        const i = v * size + u;
        labels[i] = index + 1;
        const k = 0.5 / Math.max(0.001, sky);
        direction.set(
          [byte(0.5 + dx * k), byte(0.5 + dz * k), byte(wallDistance / 50), byte(0.5 + 0.5 * (1 - Math.exp(-pool)))],
          i * 4,
        );
        pixels.set(
          [
            byte(attenuation * (1 - Math.exp(-sky))),
            byte(attenuation * (1 - Math.exp(-glow))),
            byte(0.45 + tint * 0.48),
            occupied ? 255 : 128,
          ],
          i * 4,
        );
      }
  }
  // Diffuse in several directions inside the same room only, also softening
  // floor contact. Never carry energy through a closed partition.
  const prev = pixels.slice();
  for (const radius of [1, 2, 4, 1]) {
    prev.set(pixels);
    for (let i = 0; i < labels.length; i++) {
      if (!labels[i]) continue;
      let a = 0,
        b = 0,
        c = 0,
        n = 0;
      for (const j of [i - radius, i + radius, i - size * radius, i + size * radius]) {
        if (labels[i] !== labels[j] || Math.abs((i % size) - (j % size)) > radius) continue;
        a += prev[j * 4]!;
        b += prev[j * 4 + 1]!;
        c += prev[j * 4 + 3]!;
        n++;
      }
      if (!n) continue;
      pixels[i * 4] = Math.round((prev[i * 4]! + a / n) / 2);
      pixels[i * 4 + 1] = Math.round((prev[i * 4 + 1]! + b / n) / 2);
      if (radius < 3) pixels[i * 4 + 3] = Math.round((prev[i * 4 + 3]! + c / n) / 2);
    }
  }
  const sizes = cache.get(floor) ?? new Map<number, Field>();
  sizes.set(size, result);
  cache.set(floor, sizes);
  return result;
}

const preamble = `
uniform sampler2D hpField;
uniform vec4 hpArea[${LIMIT}];
uniform vec2 hpRange[${LIMIT}];
uniform vec3 hpSettings;
`;
const shade = `
vec3 hpWorld = cameraPosition - vViewPosition * mat3(viewMatrix);
vec3 hpNormal = normal * mat3(viewMatrix);
for(int layer=0; layer<${LIMIT}; layer++) {
  if(float(layer)>=hpSettings.z) break;
  vec2 limits = hpRange[layer];
  if(hpWorld.y < limits.x - .001 || hpWorld.y > limits.y+.001) continue;
  vec4 region = hpArea[layer];
  vec2 coord = (hpWorld.xz + hpNormal.xz*.055 - region.xy)*region.zw;
  if(any(lessThanEqual(coord,vec2(0.))) || any(greaterThanEqual(coord,vec2(1.)))) break;
  vec2 uvField = vec2(coord.x*.5,(coord.y+float(layer))/hpSettings.z);
  vec4 probe = texture2D(hpField,uvField);
  vec4 dir = texture2D(hpField,uvField+vec2(.5,0.));
  float inside = smoothstep(.08,.47,probe.a);
  vec2 toWindow = (dir.rg*2.-1.)*inside;
  float facing = dot(hpNormal.xz,toWindow);
  float daylight = hpSettings.x;
  float wallEdge = 1.-smoothstep(.0,.82,dir.b);

  float nearFloor = 1.-smoothstep(.01,.32,hpWorld.y-limits.x);
  float nearCeiling = 1.-smoothstep(.01,.36,limits.y-hpWorld.y);
  float edge = (1.-abs(hpNormal.y)) * max(nearFloor,nearCeiling);
  float contact = (1.-max(0.,probe.a-.502)*nearFloor*1.41)*(1.-.46*edge);
  contact *= 1.-.38*wallEdge*abs(hpNormal.y);
  float warmth = (probe.b-.45)*(1.-hpNormal.y*.5);
  vec3 bounce = vec3(1.+warmth*.5,1.,1.-warmth*.45);
  // Window-facing surfaces receive cool sky fill, the ceiling sees warmer floor bounce.
  float skyFactor = max(.08,.67+.58*facing+.22*hpNormal.y);
  vec3 skyLight = mix(vec3(.021,.058,.14),vec3(.69,.85,1.08),daylight);
  vec3 indirect = reflectedLight.indirectDiffuse * (.16 + .53*probe.r*skyFactor);
  vec3 fill = skyLight*skyFactor*probe.r*(.38+.69*probe.r);
  float bulb = probe.g*hpSettings.y;
  // The number of shadow-casting lights is capped. Preserve a diffuse pool
  // below each downlight on worktops and tables even beyond that cap.
  float worktop = smoothstep(.26,.76,hpWorld.y-limits.x)*(1.-smoothstep(1.05,1.42,hpWorld.y-limits.x));
  fill += vec3(1.,.72,.44)*max(0.,dir.a*2.-1.)*hpSettings.y*max(0.,hpNormal.y)*(.21+worktop*.94);
  fill += vec3(1.,.745,.54)*bulb*(.073+.115*probe.g);
  fill += vec3(1.,.84,.69)*max(0.,-hpNormal.y)*(.24*daylight*probe.r+.065*bulb);
  indirect += diffuseColor.rgb * bounce * fill;
  reflectedLight.directDiffuse *= mix(1.,.48+.52*contact,inside);
  reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, indirect*contact, inside);
  reflectedLight.indirectSpecular *= mix(1.,.55 + .87*probe.r + .5*bulb,inside);
  // Broad window reflection in varnish and satin metal, softened by roughness.
  vec3 ray = reflect(-normalize(vViewPosition) * mat3(viewMatrix),hpNormal);
  float highlight = pow(clamp(dot(ray.xz,toWindow),0.,1.),mix(24.,3.,roughnessFactor));
  float gloss = (1.-roughnessFactor)*(1.-roughnessFactor);
  // At grazing angles a smooth dielectric picks up more of the window and
  // the warm ceiling. Keep this contribution out of shadowed, matte areas.
  float viewCos = clamp(dot(normal,normalize(vViewPosition)),0.,1.);
  float grazing = pow(1.-viewCos,5.) * (1.-metalnessFactor);
  float reflection = (.105+.54*metalnessFactor+.52*grazing) * gloss;
  vec3 overhead = vec3(.38,.275,.162)*bulb*max(0.,ray.y+.35);
  reflectedLight.indirectSpecular += inside*contact*reflection *
    (skyLight*highlight*probe.r*2.25 + overhead);
  break;
}`;

type Mat = THREE.MeshStandardMaterial;
export class RoomLight {
  private floors: Floor[] = [];
  private size = 0;
  private texture: THREE.DataTexture | null = null;
  private uniforms = {
    hpField: { value: null as THREE.DataTexture | null },
    hpRange: { value: Array.from({ length: LIMIT }, () => new THREE.Vector2()) },
    hpArea: { value: Array.from({ length: LIMIT }, () => new THREE.Vector4()) },
    hpSettings: { value: new THREE.Vector3() },
  };
  private hooks = new Map<
    Mat,
    { original: Mat['onBeforeCompile']; patched: Mat['onBeforeCompile']; key: Mat['customProgramCacheKey'] }
  >();

  prepare(floors: readonly Floor[], size: number): void {
    const ordered = floors.filter((f) => f.rooms.length).slice(0, LIMIT);
    if (size === this.size && ordered.length === this.floors.length && ordered.every((f, i) => this.floors[i] === f)) return;
    this.texture?.dispose();
    this.floors = ordered;
    this.size = size;
    this.uniforms.hpSettings.value.z = ordered.length;
    this.texture = null;
    if (!ordered.length) return;
    const data = new Uint8Array(size * size * ordered.length * 8);
    ordered.forEach((f, i) => {
      const field = bakeLight(f, size);
      // Pack both fields side by side to keep the mobile sampler budget unchanged.
      for (let row = 0; row < size; row++) {
        const offset = (i * size + row) * size * 8;
        const start = row * size * 4;
        data.set(field.pixels.subarray(start, start + size * 4), offset);
        data.set(field.direction.subarray(start, start + size * 4), offset + size * 4);
      }
      this.uniforms.hpArea.value[i]!.copy(field.area);
      this.uniforms.hpRange.value[i]!.set(
        f.elevation / 100,
        (f.elevation + (f.walls.reduce((h, w) => Math.max(h, w.height), 0) || f.height)) / 100,
      );
    });
    this.texture = new THREE.DataTexture(data, size * 2, size * ordered.length);
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
    this.uniforms.hpField.value = this.texture;
  }

  update(daylight: number, lamps: boolean): void {
    this.uniforms.hpSettings.value.set(daylight, lamps ? 1 : 0, this.floors.length);
  }

  // Compose with the anti-tiling shader, which can arrive asynchronously.
  attach(root: THREE.Object3D): void {
    if (!this.texture) {
      this.detach();
      return;
    }
    const seen = new Set<Mat>();
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!(m instanceof THREE.MeshStandardMaterial) || m.transparent || seen.has(m)) continue;
        seen.add(m);
        if (this.hooks.get(m)?.patched === m.onBeforeCompile) continue;
        const original = m.onBeforeCompile;
        const key = m.customProgramCacheKey;
        const base = key.call(m);
        const patched: Mat['onBeforeCompile'] = (shader, renderer) => {
          original.call(m, shader, renderer);
          Object.assign(shader.uniforms, this.uniforms);
          shader.fragmentShader =
            preamble + shader.fragmentShader.replace('#include <aomap_fragment>', shade + '\n#include <aomap_fragment>');
        };
        m.onBeforeCompile = patched;
        m.customProgramCacheKey = () => base + '|roomLight';
        m.needsUpdate = true;
        this.hooks.set(m, { original, patched, key });
      }
    });
    for (const m of this.hooks.keys()) if (!seen.has(m)) this.restore(m);
  }
  private restore(m: Mat): void {
    const hook = this.hooks.get(m)!;
    if (m.onBeforeCompile === hook.patched) {
      m.onBeforeCompile = hook.original;
      m.customProgramCacheKey = hook.key;
      m.needsUpdate = true;
    }
    this.hooks.delete(m);
  }
  detach(): void {
    for (const m of this.hooks.keys()) this.restore(m);
  }
  dispose(): void {
    this.detach();
    this.texture?.dispose();
  }
}
