import { AccentField,ledCode,applyLed } from './accentField';
import { mountedLights } from './accentLines';
import * as THREE from 'three';
import type { Floor } from '../model/types';
import { daylightPart } from '../catalog/shades';
import { DEFAULT_MATERIALS, findSurfaceMaterial } from '../catalog/materials';
import { boundsOf, pointInPolygon, polygonCentroid, projectOnSegment, segmentIntersection } from '../utils/geometry';
import { atticOf, roomTop, roomWindows, windowCentre, windowHeight } from '../model/attic';
import { outerSide } from '../model/roofWall';
import { SpecularWindows, windowHighlight, windowUniforms } from './specularWindows';
import { bakeVolume, type RadiantSource, volumeInSteps } from './probeVolume';
import { LiveField, type LiveHouse, fieldPanels } from './liveField';
import { padRoomLight } from './probeBorders';
import { stairLight } from './stairLight';
import { roomStrips, stripLightAt } from './stripLight';
import { floorContact } from './floorContact';
import { softSpotShadows } from './softShadows';
import { lampPositions } from './furniture';
import { objectCorners } from '../catalog/placement';
import { objectItem } from '../catalog/objectItem';

// A horizontal irradiance field per storey. Channels stay independent so the sun,
// lamps and exposure can change without recomputing the architectural part.
const LIMIT = 12;
export const lightFloors = (floors: readonly Floor[]) => floors.filter((f) => f.rooms.length).slice(0, LIMIT);
// Six intervals between floor and ceiling. RGB stores incident direction,
// alpha stores HDR irradiance. Use the same sampler as window light and AO.
const LEVELS = 7;
export const contactResolution = (size: number, floors: number) =>
  Math.min(size * 6, Math.floor(2048 / Math.ceil(Math.sqrt(floors))));
const PANELS = 5 + LEVELS * 2;
const heightOf = (f: Floor) => roomTop(f) / 100;
interface Emitter {
  axis: number;
  height: number;
  power: number;
  outer: number;
  inner: number;
}

function illuminate(out: Float32Array, s: Emitter, x: number, z: number, step: number) {
  const horizontal = x * x + z * z;
  for (let l = 0; l < LEVELS; l++) {
    const dy = s.height - l * step;
    const square = horizontal + dy * dy;
    const inverse = 1 / Math.sqrt(square + 0.004);
    const cone = s.outer < -1 ? 1 : THREE.MathUtils.smoothstep(s.axis * dy * inverse, s.outer, s.inner);
    if (!cone) continue;
    const energy = (s.power * cone) / (0.32 + square);
    const k = l * 4;
    out[k] = out[k]! + x * inverse * energy;
    out[k + 1] = out[k + 1]! + dy * inverse * energy;
    out[k + 2] = out[k + 2]! + z * inverse * energy;
    out[k + 3] = out[k + 3]! + energy;
  }
}

const cache = new WeakMap<Floor, Map<number, { key: string; field: Field }>>();
export interface Field {
  area: THREE.Vector4;
  pixels: Uint8Array;
  direction: Uint8Array;
  direct: Uint8Array[];
  diffuse: Uint8Array[];
  surface: Uint8Array;
  /** Light of the LED strips in their own colours, and how much of it comes from above. */
  strips: Uint8Array;
  /** Room of each texel (index + 1, 0 = none). */
  labels: Int32Array;
}
const byte = (n: number) => Math.round(255 * THREE.MathUtils.clamp(n, 0, 1));
function lightKey(floor: Floor, shadowIds: readonly string[]) {
  const shadowed = new Set(shadowIds);
  return JSON.stringify(floor.objects.filter((o) => shadowed.has(o.id)).map((o) => o.id));
}

export function cachedLight(floor: Floor, size: number, shadowIds: readonly string[]) {
  const prior = cache.get(floor)?.get(size);
  return prior && prior.key === lightKey(floor, shadowIds) ? prior.field : undefined;
}

export function storeLight(floor: Floor, size: number, shadowIds: readonly string[], field: Field) {
  const sizes = cache.get(floor) ?? new Map<number, { key: string; field: Field }>();
  sizes.set(size, { key: lightKey(floor, shadowIds), field });
  cache.set(floor, sizes);
}

/** Whether two states of a floor differ in nothing but their decoration, which the baked light leaves out. */
export function sameButDecor(a: Floor, b: Floor): boolean {
  if (a === b) return true;
  const same = (x: object, y: object) => {
    const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
    keys.delete('decor');
    return [...keys].every((key) => (x as Record<string, unknown>)[key] === (y as Record<string, unknown>)[key]);
  };
  const sameList = (x: readonly object[], y: readonly object[]) =>
    x === y || (x.length === y.length && x.every((entry, i) => entry === y[i] || same(entry, y[i]!)));
  return same({ ...a, rooms: null, objects: null }, { ...b, rooms: null, objects: null })
    && sameList(a.rooms, b.rooms) && sameList(a.objects, b.objects);
}

export function bakeLight(floor: Floor, size: number, shadowIds: readonly string[] = []): Field {
  const prior = cachedLight(floor, size, shadowIds);
  if (prior) return prior;
  const work = bakeInSteps(floor, size, shadowIds);
  let step = work.next();
  while (!step.done) step = work.next();
  storeLight(floor, size, shadowIds, step.value);
  return step.value;
}

export interface RoomPart {
  /** Index of the room. */
  readonly room: number;
  readonly part: 'lamps' | 'sky';
}

/**
 * The light field of a storey in small steps, or with `only` just the lamps or just the daylight of one room: a light
 * switch or a moving shutter changes nothing else. All other texels and channels are without meaning then.
 */
export function* bakeInSteps(floor: Floor, size: number, shadowIds: readonly string[], only?: RoomPart): Generator<void, Field> {
  const shadowed = new Set(shadowIds);
  const pixels = new Uint8Array(size * size * 4);
  const bounds = boundsOf(floor.rooms.flatMap((r) => r.polygon));
  const direction = new Uint8Array(pixels.length);
  const direct = Array.from({ length: LEVELS }, () => new Uint8Array(pixels.length));
  const result: Field = { area: new THREE.Vector4(), pixels, direction, direct, diffuse: [], surface: new Uint8Array(pixels.length), strips: new Uint8Array(pixels.length), labels: new Int32Array(size * size) };
  const lighting = new Float32Array(LEVELS * 4);
  const step = heightOf(floor) / (LEVELS - 1);
  if (!bounds) return result;
  const x = bounds.minX - 40,
    z = bounds.minY - 40;
  const w = bounds.maxX - x + 40,
    h = bounds.maxY - z + 40;
  result.area.set(x / 100, z / 100, 100 / w, 100 / h);
  const lamps = lampPositions(mountedLights(floor).objects, true).filter((l) => l.intensity > 0);
  const walls = floor.walls;
  const occluders = floor.objects.flatMap((obj) => {
    if (obj.elevation > 22 || obj.folded !== undefined) return [];
    const item = objectItem(obj);
    if (item.height * obj.scale.z < 7 || item.foldable || item.collision === 'parts') return [];
    const polygon = objectCorners(obj);
    return [{ polygon, box: boundsOf(polygon)! }];
  });
  const attic = atticOf(floor);
  const slopeWindows = attic ? roomWindows(attic) : [];
  const labels = result.labels;
  const strips = roomStrips(floor), stripLight = new Float32Array(4);
  const emitters: RadiantSource[][]=[];
  for (const [index, room] of floor.rooms.entries()) {
    const lights: RadiantSource[]=[];
    emitters.push(lights);
    if (only && only.room !== index) continue;
    const box = boundsOf(room.polygon);
    if (!box) continue;
    const floorColor = new THREE.Color(findSurfaceMaterial(room.floorMaterialId, DEFAULT_MATERIALS.floor).color);
    const tint = THREE.MathUtils.clamp((floorColor.r - floorColor.b) * 1.5, -0.5, 0.9);
    const accents=floor.objects.filter(o=>o.elevation>25 && o.elevation<170 && pointInPolygon(o.position,room.polygon)).flatMap(o=>{
      const item=objectItem(o);
      if(item.light||item.againstWall||item.height<4)return [];
      return [{x:o.position.x,y:o.position.y,h:o.elevation*.01,
        radius:Math.min(29,.31*Math.min(item.width*o.scale.x,item.depth*o.scale.y))}];
    });
    const sources: { x: number; y: number; flux: number; emitter?: Emitter }[] = [];
    for (const wall of walls) {
      const dx = wall.end.x - wall.start.x,
        dy = wall.end.y - wall.start.y;
      const len = Math.hypot(dx, dy) || 1;
      for (const opening of floor.openings) {
        if (only?.part === 'lamps' || opening.wallId !== wall.id) continue;
        if (opening.kind !== 'window' && !['glass', 'terrace', 'lift-slide', 'passage'].includes(opening.doorStyle ?? '')) continue;
        // A long wall can border multiple rooms. Resolve the sides at each aperture.
        const outer = outerSide(wall);
        const side = (sign: number) => {
          if (outer === (sign > 0 ? 'left' : 'right')) return undefined;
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
        // Lowered shutters keep the daylight out
        const daylight = daylightPart(opening);
        if (daylight.share < 0.02) continue;
        const area = (opening.width * opening.height * daylight.share) / 10000;
        const count = Math.max(1, Math.min(10, Math.ceil(opening.width / 60)));
        for (let j = 0; j < count; j++) {
          const u = (opening.offset + opening.width * ((j + 0.5) / count - 0.5)) / len;
          sources.push({
            x: wall.start.x + dx * u,
            y: wall.start.y + dy * u,
            flux: (area / count) * (left && right ? 0.09 : 1),
          });
          lights.push({...sources[sources.length-1]!,altitude:daylight.middle*.01});
        }
      }
    }
    // Windows in the slope of the roof: light from above, taken a little below the pane
    if (only?.part !== 'lamps') for (const window of slopeWindows) {
      const c = windowCentre(window);
      const slant = Math.hypot(1, window.plane.a, window.plane.b);
      const p = { x: c.x + (window.plane.a / slant) * 14, y: c.y + (window.plane.b / slant) * 14 };
      if (!pointInPolygon(p, room.polygon)) continue;
      const flux = (window.width * window.length) / 10000;
      sources.push({ ...p, flux });
      lights.push({ ...p, flux, altitude: (windowHeight(window) - 14 / slant) * 0.01 });
    }
    // A little daylight comes up the hatch and in under the tiles of a loft without windows
    if (only?.part !== 'lamps' && attic?.loft && sources.length === 0) {
      const p = polygonCentroid(room.polygon);
      sources.push({ ...p, flux: 0.9 });
      lights.push({ ...p, flux: 0.9, altitude: attic.ridge * 0.006 });
    }
    if (only?.part !== 'sky') for (const lamp of lamps) {
      const p = { x: lamp.position.x * 100, y: lamp.position.z * 100 };
      if (!pointInPolygon(p, room.polygon)) continue;
      const angle = lamp.beam === undefined ? undefined : THREE.MathUtils.degToRad(lamp.beam);
      const flux = lamp.intensity / 70;
      sources.push({
        ...p,
        flux,
        emitter: {
          axis: lamp.upward ? -1 : 1,
          height: lamp.position.y,
          power: shadowed.has(lamp.objectId) ? 0 : flux * (angle ? 1.24 : 0.74),
          outer: angle ? Math.cos(angle) : -2,
          inner: angle ? Math.cos(angle * 0.48) : 1,
        },
      });
      lights.push({...p,flux,altitude:lamp.position.y,lamp:sources[sources.length-1]!.emitter});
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
    for (let v = startZ; v < endZ; v++) {
      if (v % 4 === 0) yield;
      for (let u = startX; u < endX; u++) {
        const p = { x: x + ((u + 0.5) * w) / size, y: z + ((v + 0.5) * h) / size };
        if (!pointInPolygon(p, room.polygon)) continue;
        let sky = 0,
          pool = 0,
          glow = 0,
          cove = 0,
          coveDepth = 0,
          dx = 0,
          dz = 0;
        lighting.fill(0);
        for (const s of sources) {
          const d2 = ((p.x - s.x) ** 2 + (p.y - s.y) ** 2) / 10000;
          if (s.emitter) {
            if(s.emitter.axis<0 && d2<4) {
              const gap=Math.max(.01,step*(LEVELS-1)-s.emitter.height);
              const strip=s.flux*Math.exp(-d2/(.088+gap*gap*2))*.51/(.14+gap);
              cove+=strip;
              coveDepth+=strip*gap;
            }
            // Diffuse bounce can travel around corners, direct light cannot.
            glow += s.flux / (1 + d2 * 0.64);
            if (s.emitter.outer > -1 && s.emitter.axis > 0) pool += s.flux * Math.exp(-1.25 * d2);
            if (!s.emitter.power) continue;
            if (room.polygon.some((a, j) => segmentIntersection(p, s, a, room.polygon[(j + 1) % room.polygon.length]!))) continue;
            illuminate(lighting, s.emitter, (s.x - p.x) / 100, (s.y - p.y) / 100, step);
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
        let weight=0, above=0;
        for(const a of accents){
          const distance=Math.hypot(a.x-p.x,a.y-p.y);
          const occlusion=Math.exp(-.65*(distance/Math.max(9,a.radius))**2);
          if(occlusion>weight){weight=occlusion; above=a.h;}
        }
        // A carries the distance from the ceiling to the luminous strip.
        // Weight adjacent segments by flux; room labels are already separate.
        result.surface.set([byte(1-Math.exp(-cove)),byte(weight),byte(above*weight/(step*(LEVELS-1))),
          cove>1e-5 ? byte(coveDepth/(1.6*cove)) : 0],i*4);
        if (strips[index]!.length) {
          stripLightAt(p, strips[index]!, stripLight);
          for (let c = 0; c < 3; c++) {
            const energy = stripLight[c]! * attenuation;
            result.strips[i * 4 + c] = byte(energy / (1 + energy));
          }
          result.strips[i * 4 + 3] = byte(stripLight[3]!);
        }
        for (let l = 0; l < LEVELS; l++) {
          const k = l * 4;
          const energy = lighting[k + 3]!;
          const factor = 0.5 / Math.max(energy, 0.0001);
          const data = direct[l]!;
          data[i * 4] = byte(0.5 + lighting[k]! * factor);
          data[i * 4 + 1] = byte(0.5 + lighting[k + 1]! * factor);
          data[i * 4 + 2] = byte(0.5 + lighting[k + 2]! * factor);
          data[i * 4 + 3] = byte(energy / (1 + energy));
        }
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
  // Neutral directions outside prevent false highlights along wall edges.
  for (let i = 0; i < labels.length; i++)
    if (!labels[i]) {
      for (const panel of direct) panel.fill(128, i * 4, i * 4 + 3);
    }
  if (only) {
    // The borders between rooms are drawn again once this room is back among the others
    result.diffuse = yield* volumeInSteps(floor,result.area,size,LEVELS,heightOf(floor),labels,emitters);
    return result;
  }
  result.diffuse = bakeVolume(floor,result.area,size,LEVELS,heightOf(floor),labels,emitters);
  padRoomLight(floor, size, result.area, labels, pixels, direction, [...result.diffuse, result.strips]);
  return result;
}

const preamble = `
uniform sampler2D hpField;
uniform sampler2D hpFootprints;
uniform vec2 hpTiles;
uniform vec4 hpArea[${LIMIT}];
uniform vec4 hpRange[${LIMIT}];
uniform vec4 hpStairs[${LIMIT}];
uniform vec3 hpSettings;
// Point of the light field that belongs to a surface. The field is coarser than a partition is thick, and
// its sampler mixes neighbouring texels: read it at least one texel in front of a wall, or the light of the
// room behind shows through as dark and bright stripes.
vec2 hpInFront(vec3 pos, vec3 norm, vec4 region, float grid){
  vec2 cells = abs(norm.xz)/(region.zw*grid);
  float reach = clamp((cells.x+cells.y)/max(length(norm.xz),.001),.105,.5);
  return (pos.xz + norm.xz*reach - region.xy)*region.zw;
}
`;
const shade = `
vec3 hpWorld = cameraPosition - vViewPosition * mat3(viewMatrix);
vec3 hpNormal = normal * mat3(viewMatrix);
float hpGrid = float(textureSize(hpField,0).y)/hpSettings.z;
for(int layer=0; layer<${LIMIT}; layer++) {
  if(float(layer)>=hpSettings.z) break;
  vec4 storey = hpRange[layer];
  vec2 limits = storey.xy;
  // MSAA can interpolate the centre of a partially covered wall pixel
  // a few millimetres beyond the ceiling. Keep it on its own storey.
  if(hpWorld.y < limits.x - .001 || hpWorld.y > storey.z) continue;
  vec4 region = hpArea[layer];
  vec2 coord = hpInFront(hpWorld,hpNormal,region,hpGrid);
  if(any(lessThanEqual(coord,vec2(0.))) || any(greaterThanEqual(coord,vec2(1.)))) continue;
  vec2 panel = vec2(1./${PANELS}.,0.);
  vec2 uvField = vec2(coord.x*panel.x,(coord.y+float(layer))/hpSettings.z);
  vec4 probe = texture2D(hpField,uvField);
  if(probe.a <= .08) continue;
  vec4 dir = texture2D(hpField,uvField+panel);
  vec4 box = hpStairs[layer];
  vec2 shaft = vec2(0.);
  if(all(greaterThan(coord,box.xy)) && all(lessThan(coord,box.zw)))
    shaft = smoothstep(vec2(.02),vec2(.89),texture2D(hpField,uvField+panel*${PANELS-1}.).rg);
  if(hpWorld.y > limits.y+.015 && shaft.x<=0.) continue;
  // The soffit faces away from the aperture. It receives a weak bounce,
  // never the bright landing light that reaches the treads and walls.
  shaft.x *= 1.-.94*smoothstep(.35,.95,-hpNormal.y);
  // Only in the stairwell, carry daylight, window direction and warm
  // lamp light down from the landing. Use the other storey's own UVs.
  float blend = 0.;
  vec2 landingUV = vec2(0.);
  if(shaft.x>0. && storey.w>0.){
    int aboveLayer = int(storey.w)-1;
    vec4 area = hpArea[aboveLayer];
    vec2 upper = hpInFront(hpWorld,hpNormal,area,hpGrid);
    if(all(greaterThan(upper,vec2(0.))) && all(lessThan(upper,vec2(1.)))){
      landingUV = vec2(upper.x*panel.x,(upper.y+float(aboveLayer))/hpSettings.z);
      vec4 landing = texture2D(hpField,landingUV);
      float drop = max(0.,hpRange[aboveLayer].x-hpWorld.y);
      blend = shaft.x*smoothstep(.08,.47,landing.a)/(1.+1.45*drop*drop);
      probe = mix(probe,landing,blend);
      dir = mix(dir,texture2D(hpField,landingUV+panel),blend);
    }
  }
  float inside = smoothstep(.08,.47,probe.a);
  vec2 toWindow = (dir.rg*2.-1.)*inside;
  float facing = dot(hpNormal.xz,toWindow);
  float daylight = hpSettings.x;
  vec4 surfaceInfo=texture2D(hpField,uvField+panel*${PANELS-2}.);
  // The distance to the wall is meant from 10 cm in front of the surface, wherever the field was read
  float ahead = max(0.,length(coord/region.zw+region.xy-hpWorld.xz)-.105*length(hpNormal.xz));
  float wallEdge = 1.-smoothstep(.0,.82,dir.b-ahead*2.);

  float nearFloor = (1.-shaft.y)*(1.-smoothstep(.01,.32,hpWorld.y-limits.x));
  float nearCeiling = (1.-shaft.x)*(1.-smoothstep(.01,.36,limits.y-hpWorld.y));
  float edge = (1.-abs(hpNormal.y)) * max(nearFloor,nearCeiling);
  float contact = (1.-max(0.,probe.a-.502)*nearFloor*.72)*(1.-.39*edge);
  if(nearFloor>0.){
    vec2 tile = vec2(mod(float(layer),hpTiles.x), floor(float(layer)/hpTiles.x));
    vec2 place = (hpWorld.xz + hpNormal.xz*.012 - region.xy)*region.zw;
    float footprint = texture2D(hpFootprints,(tile+clamp(place,.002,.998))/hpTiles).r;
    contact *= 1.-(1.-shaft.y)*footprint*(1.-smoothstep(.0,.145,hpWorld.y-limits.x))*.78;
  }
  contact *= 1.-.38*wallEdge*abs(hpNormal.y);
  float warmth = (probe.b-.45)*(1.-hpNormal.y*.5);
  vec3 bounce = vec3(1.+warmth*.5,1.,1.-warmth*.45);
  float height = clamp((hpWorld.y-limits.x)/max(.1,limits.y-limits.x),0.,1.);
  if(surfaceInfo.g>.02){
    float above=surfaceInfo.b/surfaceInfo.g;
    contact *= 1.-.81*surfaceInfo.g*(1.-smoothstep(.006,.053,abs(height-above)));
  }
  // Probe centres are half a cell in from floor and ceiling. Offset into
  // the visible air when shading the upper side of a tabletop or sill.
  float probeY = clamp(height*${LEVELS}.-.5+.52*hpNormal.y,0.,${LEVELS-1}.);
  float lower = min(floor(probeY),${LEVELS-2}.);
  vec2 indirectUV = uvField + panel*(lower+${LEVELS+2}.);
  vec4 transport = mix(texture2D(hpField,indirectUV),texture2D(hpField,indirectUV+panel),probeY-lower);
  if(blend>0.) transport = mix(transport,texture2D(hpField,landingUV+panel*${LEVELS+2}.),blend);
  vec2 irradiance = transport.rg/max(vec2(.12),1.-transport.rg);
  float openSky = transport.a;
  float shelter = 1.-.53*smoothstep(.04,.77,transport.b);
  float skyFactor = max(.035,.43+.86*facing+.36*hpNormal.y);
  vec3 skyLight = mix(vec3(.021,.058,.14),vec3(.69,.85,1.08),daylight);
  vec3 indirect = reflectedLight.indirectDiffuse * (.11 + .40*probe.r*skyFactor);
  vec3 fill = skyLight*(skyFactor*probe.r*(.14+.94*probe.r)*(.32+.73*openSky));
  fill += mix(vec3(.04,.065,.09),vec3(1.,.945,.84),daylight)*(.46*irradiance.r+.055*probe.r);
  float bulb = probe.g*hpSettings.y;
  float level = height*${LEVELS - 1}.;
  float baseLevel = min(floor(level),${LEVELS - 2}.);
  vec2 directUV = uvField + panel * (baseLevel + 2.);
  vec4 incident = mix(texture2D(hpField,directUV), texture2D(hpField,directUV+panel),level-baseLevel);
  if(blend>0.) incident = mix(incident,texture2D(hpField,landingUV+panel*2.),blend);
  vec3 incoming = incident.xyz * 2. - 1.;
  float energy = hpSettings.y * incident.a / max(.1,1.-incident.a);
  float lambert = max(0.,dot(hpNormal,incoming));
  vec3 lampTint = vec3(1.,.736,.50);
  // Opposing sources cancel some of their direction, but not their light.
  float scatter = .22*(1.-min(length(incoming),1.));
  float occlusion = 1.-1.25*max(0.,probe.a-.502)*nearFloor;
  fill += lampTint * energy * (lambert + scatter)*occlusion;
  // Warm secondary light reflected by the floor and walls. Downlights
  // illuminate the ceiling indirectly above their pools of light.
  float up = max(0.,-hpNormal.y);
  float pool = max(0.,dir.a*2.-1.)*hpSettings.y;
  float wash = (1.-shaft.x)*exp(-3.6 * max(0.,limits.y-hpWorld.y));
  float cornice = wash * (.22+.78*wallEdge) * (.8+.2*up);
  fill += vec3(1.,.76,.56)*(bulb*(.041+.089*probe.g+.58*cornice)+hpSettings.y*.52*irradiance.g);
  fill += vec3(1.,.84,.69)*up*(.24*daylight*probe.r+.16*bulb+.14*pool);
  // Strips in ceiling gaps and on furniture light the room by way of ceiling and walls
  vec4 strips = texture2D(hpField,uvField+panel*${PANELS-3}.);
  if(blend>0.) strips = mix(strips,texture2D(hpField,landingUV+panel*${PANELS-3}.),blend);
  if(hpSettings.y>0.){
    vec3 stripLight = strips.rgb/max(vec3(.08),1.-strips.rgb);
    // The eye gets used to warm light: a room lit by strips alone must not look dyed
    stripLight = mix(vec3(dot(stripLight,vec3(.3,.5,.2))),stripLight,.78);
    float fromAbove = mix(.62,.6+.4*hpNormal.y,strips.a);
    fill += stripLight*hpSettings.y*fromAbove*.37;
  }
  indirect += diffuseColor.rgb * bounce * fill;
  indirect *= shelter;
  float coveGap = max(0.,limits.y-hpWorld.y);
  if(surfaceInfo.r>.002 && hpSettings.y>0.){
    float aboveTrim = surfaceInfo.a*1.6 - coveGap;
    // The lip cuts off light below the opening. Above it the band
    // spreads vertically over the wall and out across the ceiling.
    float band = smoothstep(-.023,.023,aboveTrim) * exp(-7.8*max(0.,aboveTrim));
    float led = surfaceInfo.r*(2.05*up + 4.3*wallEdge*(1.-abs(hpNormal.y))*band
      + .39*exp(-4.*coveGap));
    indirect += vec3(1.,.59,.31)*diffuseColor.rgb*led*hpSettings.y;
  }
  reflectedLight.directDiffuse *= mix(1.,.48+.52*contact,inside);
  reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, indirect*contact, inside);
  reflectedLight.indirectSpecular *= mix(1.,.55 + .87*probe.r + .5*bulb,inside);
  // Broad window reflection in varnish and satin metal, softened by roughness.
  vec3 ray = reflect(-normalize(vViewPosition) * mat3(viewMatrix),hpNormal);
  float rough = clamp(roughnessFactor,0.,1.);
  float highlight = pow(clamp(dot(ray.xz,toWindow),0.,1.),mix(24.,3.,rough));
  float gloss = (1.-rough)*(1.-rough);
  // At grazing angles a smooth dielectric picks up more of the window and
  // the warm ceiling. Keep this contribution out of shadowed, matte areas.
  float viewCos = clamp(dot(normal,normalize(vViewPosition)),0.,1.);
  float grazing = pow(1.-viewCos,5.) * (1.-metalnessFactor);
  float reflection = (.105+.54*metalnessFactor+.52*grazing) * gloss;
  float glint = pow(clamp(dot(ray,incoming),0.,1.),mix(64.,4.,rough));
  vec3 overhead = vec3(.38,.275,.162)*bulb*max(0.,ray.y+.35) + lampTint*energy*glint*2.4;
  reflectedLight.indirectSpecular += inside*contact*reflection *
    (skyLight*highlight*probe.r*3.1*openSky + overhead);
  // HP_WINDOW_HIGHLIGHT
  break;
}`;

type Mat = THREE.MeshStandardMaterial;
/** Lets `finer` choose the mipmap level of every texture of the material. */
export function finerTextures(fragmentShader: string): string {
  return (
    'uniform float finer;\n#undef texture2D\n#define texture2D(map, uv) texture(map, uv, finer)\n' +
    fragmentShader.replace('atDx = dFdx(atUv);', 'atDx = dFdx(atUv) * exp2(finer);').replace('atDy = dFdy(atUv);', 'atDy = dFdy(atUv) * exp2(finer);')
  );
}

export class RoomLight {
  private floors: Floor[] = [];
  private readonly accents = new AccentField();
  private useProbes = true;
  private live: LiveField | null = null;
  /** The light field is on the graphics card: from then on only changed rows follow. */
  private uploaded = false;
  get hasLines() {
    return this.accents.active;
  }
  prepareLines(floors: readonly Floor[], useProbes: boolean) {
    const wasActive = this.hasLines;
    this.accents.prepare(floors);
    if (wasActive !== this.hasLines || this.useProbes !== useProbes) this.detach();
    this.useProbes = useProbes;
  }
  private size = 0;
  private shadowKey = '';
  private texture: THREE.DataTexture | null = null;
  private footprints: THREE.DataTexture | null = null;
  private soft = false;
  private readonly highlights = new SpecularWindows();
  private uniforms = {
    hpFootprints: { value: null as THREE.DataTexture | null },
    hpTiles: { value: new THREE.Vector2(1, 1) },
    hpField: { value: null as THREE.DataTexture | null },
    hpRange: { value: Array.from({ length: LIMIT }, () => new THREE.Vector4()) },
    hpStairs: { value: Array.from({ length: LIMIT }, () => new THREE.Vector4()) },
    hpArea: { value: Array.from({ length: LIMIT }, () => new THREE.Vector4()) },
    hpSettings: { value: new THREE.Vector3() },
  };
  /**
   * Phones in motion draw fewer pixels and put them together to more (temporal.ts). The textures then have to be as
   * fine as in the large picture: this many mipmap levels finer than the small one asks for (0 or less).
   */
  readonly finer = { value: 0 };
  private hooks = new Map<
    Mat,
    { original: Mat['onBeforeCompile']; patched: Mat['onBeforeCompile']; key: Mat['customProgramCacheKey'] }
  >();

  prepare(floors: readonly Floor[], size: number, shadowIds: readonly string[] = [], soft = false): void {
    if (this.soft !== soft) {
      this.detach();
      this.soft = soft;
    }
    const key = JSON.stringify(shadowIds);
    const ordered = lightFloors(floors);
    if (
      key === this.shadowKey &&
      size === this.size &&
      ordered.length === this.floors.length &&
      ordered.every((f, i) => sameButDecor(this.floors[i]!, f))
    ) {
      // Decorating a room keeps its light: baking it again would hold up every switch
      ordered.forEach((f, i) => {
        const baked = cache.get(this.floors[i]!);
        if (baked && !cache.has(f)) cache.set(f, baked);
      });
      this.floors = ordered;
      this.live?.replaceFloors(ordered);
      return;
    }
    this.texture?.dispose();
    this.footprints?.dispose();
    this.footprints = null;
    this.uniforms.hpFootprints.value = null;
    this.uniforms.hpField.value = null;
    this.floors = ordered;
    this.highlights.prepare(ordered);
    this.shadowKey = key;
    this.size = size;
    this.uniforms.hpSettings.value.z = ordered.length;
    this.texture = null;
    this.live = null;
    if (!ordered.length) return;
    const data = new Uint8Array(size * size * ordered.length * PANELS * 4);
    const cols = Math.ceil(Math.sqrt(ordered.length));
    const rows = Math.ceil(ordered.length / cols);
    const res = contactResolution(size, ordered.length);
    const atlas = new Uint8Array(cols * rows * res * res);
    this.uniforms.hpTiles.value.set(cols, rows);
    const fields = ordered.map(floor => bakeLight(floor, size, shadowIds));
    const stairs = stairLight(ordered, fields.map(field => field.area), size);
    ordered.forEach((f, i) => {
      const field = fields[i]!;
      const stair = stairs[i]!;
      const contact = floorContact(f, field.area, res);
      const tile = (Math.floor(i / cols) * cols * res + (i % cols)) * res;
      for (let y = 0; y < res; y++) atlas.set(contact.subarray(y * res, (y + 1) * res), tile + y * cols * res);
      const panels = [...fieldPanels(field), stair.mask];
      for (let row = 0; row < size; row++) {
        const offset = (i * size + row) * size * 4 * PANELS;
        const start = row * size * 4;
        panels.forEach((panel, j) => data.set(panel.subarray(start, start + size * 4), offset + j * size * 4));
      }
      this.uniforms.hpArea.value[i]!.copy(field.area);
      this.uniforms.hpStairs.value[i]!.copy(stair.bounds);
      const bottom = f.elevation / 100, top = bottom + heightOf(f);
      // A storey without a slab gap must not capture the next floor.
      const next = ordered.reduce((end, other) =>
        other.elevation > f.elevation ? Math.min(end, other.elevation / 100) : end, Infinity);
      const reach = stair.above >= 0 ? next - .001 : Math.max(top + .001, Math.min(top + .015, next - .001));
      this.uniforms.hpRange.value[i]!.set(bottom, top, reach, stair.above + 1);
    });
    this.footprints = new THREE.DataTexture(atlas, cols * res, rows * res, THREE.RedFormat);
    this.footprints.minFilter = this.footprints.magFilter = THREE.LinearFilter;
    this.footprints.needsUpdate = true;
    this.uniforms.hpFootprints.value = this.footprints;
    this.texture = new THREE.DataTexture(data, size * PANELS, size * ordered.length);
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
    this.uploaded = false;
    this.texture.onUpdate = () => {
      this.uploaded = true;
    };
    this.uniforms.hpField.value = this.texture;
    this.live = new LiveField(bakeInSteps, (storey, field, first, last) => this.writeRows(storey, field, first, last));
    this.live.prepare(ordered, fields, shadowIds);
  }

  /** Puts some rows of a storey's light into the texture. Only these are sent to the graphics card again. */
  private writeRows(storey: number, field: Field, first: number, last: number): void {
    const { texture, size } = this;
    if (!texture) return;
    const data = texture.image.data as Uint8Array;
    const width = size * PANELS * 4;
    const panels = fieldPanels(field);
    for (let row = first; row <= last; row++) {
      const offset = (storey * size + row) * width;
      const start = row * size * 4;
      panels.forEach((panel, j) => data.set(panel.subarray(start, start + size * 4), offset + j * size * 4));
    }
    // three.js sends each range as one row. Before the first upload everything has to go.
    if (this.uploaded) for (let row = first; row <= last; row++) texture.addUpdateRange((storey * size + row) * width, width);
    texture.needsUpdate = true;
  }

  /** Lets lamps and shutters look as they are now. Returns true if the picture changed at once. */
  follow(house: LiveHouse): boolean {
    this.accents.setLevels(house.lampsOn || house.lamps.anyExtra ? (ref) => house.lamps.level(ref) : () => 1);
    this.highlights.prepare(this.floors.map((floor) => ({ ...floor, openings: floor.openings.map((opening) => house.shades.apply(opening)) })));
    return this.live?.follow(house) ?? false;
  }

  /** Prepares the light a press on a switch in front of the viewer would bring. */
  expect(house: LiveHouse): void {
    this.live?.expect(house);
  }

  /** Rooms whose light is still being worked out after a switch was pressed. */
  get pending(): boolean {
    return this.live?.pending ?? false;
  }

  /** Works on them for at most `budget` milliseconds. Returns true if the picture changed. */
  work(budget: number): boolean {
    return this.live?.work(budget) ?? false;
  }

  /** All of them at once, for a photo. */
  finish(): void {
    this.live?.finish();
  }

  update(daylight: number, lamps: boolean): void {
    // Keep the grid and sampler bindings intact through on/off and day/night.
    this.accents.uniforms.ledOn.value = lamps;
    this.uniforms.hpSettings.value.set(daylight, lamps ? 1 : 0, this.floors.length);
  }

  // Compose with the anti-tiling shader, which can arrive asynchronously. What is outside but lies over a
  // room in the plan (roof edges, walls of dormers) is marked as outdoor and gets no light from the room.
  attach(root: THREE.Object3D): void {
    const baked = this.useProbes && !!this.texture;
    const led = this.hasLines;
    if (!baked && !led) {
      this.detach();
      return;
    }
    const seen = new Set<Mat>();
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.userData.outdoor) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!(m instanceof THREE.MeshStandardMaterial) || m.transparent || m.userData.outdoor || seen.has(m)) continue;
        seen.add(m);
        if (this.hooks.get(m)?.patched === m.onBeforeCompile) continue;
        const original = m.onBeforeCompile;
        const key = m.customProgramCacheKey;
        const base = key.call(m);
        const polished = baked && m.name.endsWith('|floor') && m instanceof THREE.MeshPhysicalMaterial;
        const patched: Mat['onBeforeCompile'] = (shader, renderer) => {
          original.call(m, shader, renderer);
          // A cached program reuses the material's most recent uniform dictionary.
          // Keep the same bindings across probe, split-view and strip variants.
          // Inactive uniforms do not consume WebGL texture slots.
          Object.assign(shader.uniforms, this.uniforms, this.accents.uniforms, this.highlights.uniforms);
          if (!this.soft) {
            shader.uniforms['finer'] = this.finer;
            shader.fragmentShader = finerTextures(shader.fragmentShader);
          }
          if (baked && this.soft) shader.fragmentShader = softSpotShadows(shader.fragmentShader);
          const room = baked ? (polished ? shade.replace('// HP_WINDOW_HIGHLIGHT', windowHighlight) : shade) : '';
          shader.fragmentShader =
            (polished ? windowUniforms : '') +
            (baked ? preamble : '') +
            (led ? ledCode : '') +
            shader.fragmentShader.replace(
              '#include <aomap_fragment>',
              room + (led ? applyLed : '') + '\n#include <aomap_fragment>',
            );
        };
        m.onBeforeCompile = patched;
        m.customProgramCacheKey = () =>
          base +
          (led ? '|strip' : '') +
          (baked ? '' : '|compact') +
          (polished ? '|polished' : '') +
          (this.soft ? '|roomLightSoft' : '|roomLight');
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
      // Drop programs carrying the extra samplers when removing the hook.
      // Shared textures and material values remain available to the planner.
      m.dispose();
      m.needsUpdate = true;
    }
    this.hooks.delete(m);
  }
  detach(): void {
    for (const m of this.hooks.keys()) this.restore(m);
  }
  dispose(): void {
    this.detach();
    this.accents.dispose();
    this.live = null;
    this.texture?.dispose();
    this.footprints?.dispose();
    this.footprints = null;
    this.uniforms.hpFootprints.value = null;
    this.uniforms.hpField.value = null;
  }
}
