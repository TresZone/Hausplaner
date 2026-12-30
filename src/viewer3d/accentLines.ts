import * as THREE from 'three';
import { type HungObject, objectItem } from '../catalog/objectItem';
import { localToPlan, objectCorners } from '../catalog/placement';
import { floatingBeds, hoverHeight } from '../catalog/accents';
import type { Floor, LedSetting, PlacedObject, Room, Vec2 } from '../model/types';
import { offsetPolygon, signedArea, pointInPolygon, segmentIntersection } from '../utils/geometry';
import { type Attic, atticOf, ceilingAt, hasFlatCeiling, LINING } from '../model/attic';
import { stairCutouts } from '../model/stairs';
import { coveRef, objectStripsRef } from '../model/switches';

export interface LightLine {
  /** What a light switch calls it (see model/switches.ts). */
  ref: string;
  a: THREE.Vector3;
  b: THREE.Vector3;
  axis: THREE.Vector3;
  color: THREE.Color;
  range: number;
  intensity: number;
  width: number;
  // Plane clipping the wash at its backing wall or a shelf.
  barrier: THREE.Vector4;
}
const floorCache = new WeakMap<Floor, LightLine[]>();
const down = new THREE.Vector3(0, -1, 0),
  up = new THREE.Vector3(0, 1, 0);
const pt = (p: Vec2, h: number) => new THREE.Vector3(p.x * 0.01, h * 0.01, p.y * 0.01);
const limit = (axis: THREE.Vector3, at: THREE.Vector3, allowance = 0) =>
  new THREE.Vector4(axis.x, axis.y, axis.z, -axis.dot(at) + allowance);
const open = new THREE.Vector4(0, 0, 0, 1);
const blend = (p: Vec2, q: Vec2, t: number) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });

// Use the requested reveal whenever it fits. A narrow or concave room must
// never produce an inverted slab or an edge outside its walls.
export function ceilingInset(room: Room): Vec2[] {
  if (!room.cove) return [];
  for (let size = room.cove.gap; size >= 2; size *= 0.7) {
    const poly = offsetPolygon(room.polygon, -size);
    if (poly.length < 3 || signedArea(poly) * signedArea(room.polygon) <= 0) continue;
    if (
      poly.every((a, i) => {
        const b = poly[(i + 1) % poly.length]!;
        if (!pointInPolygon(a, room.polygon) || !pointInPolygon(blend(a, b, 0.5), room.polygon)) return false;
        const invalid = (c: Vec2, j: number, vertices: readonly Vec2[]) => {
          const cut = segmentIntersection(a, b, c, vertices[(j + 1) % vertices.length]!);
          return !!cut && cut.t > 1e-5 && cut.t < 0.99999;
        };
        return !poly.some(invalid) && !room.polygon.some(invalid);
      })
    )
      return poly;
  }
  return [];
}

/** Underside of the flat ceiling (cm). */
const ceilingOf = (floor: Floor): number => atticOf(floor)?.ceiling ?? floor.walls.reduce((max, w) => Math.max(max, w.height), 0);

const lowered = new WeakMap<Floor, Floor>();
export function mountedLights(floor: Floor): Floor {
  const attic = atticOf(floor);
  if (!attic && !floor.rooms.some((r) => r.cove)) return floor;
  const cached = lowered.get(floor);
  if (cached) return cached;
  const mounted = attic && !attic.loft ? underSlope(floor, attic) : floor;
  const result = floor.rooms.some((r) => r.cove) ? belowPanels(mounted) : mounted;
  lowered.set(floor, result);
  return result;
}

/** Lamps on a cord: a suspended ceiling shortens it, so the shade stays at the planned height. */
const PENDANT_LAMPS = ['pendant-lamp', 'globe-brass'];
const CEILING_LAMPS = ['ceiling-lamp', 'spot-rail', 'downlight', 'downlight-row', ...PENDANT_LAMPS];
/** Everything that sits at the ceiling and comes down with a suspended one. */
const CEILING_MOUNTED = [...CEILING_LAMPS, 'ventilation-valve'];
/** Longest piece (cm) that can go from a cord before the canopy meets the shade: the lowest suspended ceiling. */
const SPARE_CORD = 35;

/** Lamps mounted at the ceiling hang lower under a slope and go up with rooms that are open to the ridge. */
function underSlope(floor: Floor, attic: Attic): Floor {
  const objects = floor.objects.map((o) => {
    if (!CEILING_LAMPS.includes(o.catalogId)) return o;
    const height = objectItem(o).height * o.scale.z;
    const ceiling = Math.min(...[o.position, ...objectCorners(o)].map((p) => ceilingAt(attic, p))) - LINING;
    const atCeiling = o.elevation + height > attic.ceiling - 12;
    if (o.elevation + height <= ceiling && !(atCeiling && attic.open)) return o;
    return { ...o, elevation: Math.max(0, ceiling - height) };
  });
  return objects.every((o, i) => o === floor.objects[i]) ? floor : { ...floor, objects };
}

/** Lamps and air valves sit at the suspended ceiling, not at the one hidden above it. */
function belowPanels(floor: Floor): Floor {
  const height = ceilingOf(floor);
  const ceilings = floor.rooms
    .filter((r) => r.cove && hasFlatCeiling(atticOf(floor), r))
    .map((room) => ({ polygon: ceilingInset(room), bottom: height - room.cove!.drop }));
  const objects = floor.objects.map((o): HungObject => {
    if (!CEILING_MOUNTED.includes(o.catalogId)) return o;
    const c = ceilings.find((p) => pointInPolygon(o.position, p.polygon));
    if (!c) return o;
    const over = (o.elevation - c.bottom) / o.scale.z + objectItem(o).height;
    if (over <= 0) return o;
    const shorterCord = PENDANT_LAMPS.includes(o.catalogId) ? Math.min(over, SPARE_CORD) : 0;
    const elevation = Math.max(0, o.elevation - (over - shorterCord) * o.scale.z);
    return { ...o, elevation, ...(shorterCord ? { shorterCord } : {}) };
  });
  return { ...floor, objects };
}

export function accentLines(floor: Floor): LightLine[] {
  const cached = floorCache.get(floor);
  if (cached) return cached;
  const lines: LightLine[] = [];
  let ref = '';
  const emit = (
    setting: LedSetting,
    a: THREE.Vector3,
    b: THREE.Vector3,
    axis: THREE.Vector3,
    range: number,
    intensity: number,
    width: number,
    barrier = open,
  ) => {
    if (a.distanceToSquared(b) < 0.00001) return;
    lines.push({
      ref,
      a,
      b,
      axis,
      color: new THREE.Color(setting.color),
      range,
      intensity: intensity * setting.power,
      width,
      barrier,
    });
  };
  const height = ceilingOf(floor);
  const holes = floor.rooms.some((r) => r.cove) ? stairCutouts(floor) : [];
  for (const room of floor.rooms) {
    if (!room.cove || !height || !hasFlatCeiling(atticOf(floor), room)) continue;
    ref = coveRef(room.id);
    const poly = ceilingInset(room),
      h = height - room.cove.drop + 3;
    const direction = Math.sign(signedArea(poly));
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length]!;
      const inward = new THREE.Vector3(p.y - q.y, 0, q.x - p.x).normalize().multiplyScalar(direction);
      const barrier = limit(inward, pt(p, h), room.cove!.gap / 100 + 0.024);
      const cuts = [0, 1];
      for (const hole of holes)
        hole.forEach((a, j) => {
          const hit = segmentIntersection(p, q, a, hole[(j + 1) % hole.length]!);
          if (hit) cuts.push(hit.t);
        });
      cuts.sort((a, b) => a - b);
      for (let j = 1; j < cuts.length; j++) {
        const a = blend(p, q, cuts[j - 1]!),
          b = blend(p, q, cuts[j]!);
        if (holes.some((hole) => pointInPolygon(blend(a, b, 0.5), hole))) continue;
        emit(room.cove!, pt(a, h), pt(b, h), up, 0.84, 3.8, 0.013, barrier);
      }
    });
  }

  for (const obj of floor.objects) {
    const lights = obj.indirect;
    if (!lights) continue;
    ref = objectStripsRef(obj);
    const item = objectItem(obj),
      id = obj.catalogId,
      w = item.width,
      d = item.depth;
    const local = (x: number, y: number, z: number) => pt(localToPlan(obj, { x, y }), obj.elevation + z * obj.scale.z);
    const front = local(0, 1, 0)
      .sub(local(0, 0, 0))
      .normalize();
    const guard = limit(front, local(0, -d / 2, 0), 0.028);
    const across = (
      setting: LedSetting,
      x0: number,
      x1: number,
      y: number,
      h: number,
      range: number,
      intensity: number,
      clip = guard,
    ) => {
      emit(setting, local(x0, y, h), local(x1, y, h), down, range, intensity, 0.011, clip);
    };
    if (lights.strip) {
      const ascent = id === 'led-cove';
      const source = { ...lights.strip, power: lights.strip.power * (obj.brightness ?? 1) };
      const h = ascent ? 3 : 0.1;
      emit(
        source,
        local(-w * 0.49, 0, h),
        local(w * 0.49, 0, h),
        ascent ? up : down,
        ascent ? 0.96 : 1.04,
        ascent ? 3.7 : 5,
        0.021,
        ascent ? guard : open,
      );
    }
    if (lights.task) {
      const task = lights.task;
      if (id === 'kitchen-row') {
        const s = obj.mirrored ? -1 : 1;
        for (const [x0, x1] of [
          [-90, 50],
          [110, 150],
        ] as const)
          across(task, s * x0, s * x1, -6, 144.25, 1.05, 5.5);
      } else if (id === 'wall-cabinet-corner') {
        const s = obj.mirrored ? -1 : 1,
          x = s * (26 - w / 2),
          y = 26 - d / 2;
        across(task, x, (s * w) / 2, y, -0.7, 1.05, 5.5);
        emit(task, local(x, y, -0.7), local(x, d / 2, -0.7), down, 1.05, 5.5, 0.011);
      } else across(task, -w * 0.49, w * 0.49, d * 0.24, id === 'wall-shelf-kitchen' ? 5.3 : -0.7, 1.05, 5.5);
    }
    if (lights.base) {
      const base = lights.base,
        bed = floatingBeds.has(id);
      const plinth = item.parts.find((p) => p.role === 'plinth');
      if (bed) {
        const x = w / 2 - 9,
          y = d / 2 - 9,
          z = hoverHeight - 1;
        for (const s of [-1, 1]) {
          across(base, -x, x, s * y, z, 0.67, 2.4);
          emit(base, local(s * x, -y, z), local(s * x, y, z), down, 0.67, 2.4, 0.011, guard);
        }
      } else if (id.startsWith('kitchen-corner') && plinth) {
        const s = obj.mirrored ? -1 : 1,
          x = s * (51 - w / 2),
          y = plinth.y + plinth.d / 2 + 2;
        across(base, x, (s * w) / 2, y, 9, 0.53, 2.9);
        emit(base, local(x, y, 9), local(x, d / 2, 9), down, 0.53, 2.9, 0.011);
      } else {
        const s = obj.mirrored ? -1 : 1;
        const left = id === 'kitchen-row' ? -88 : -(plinth?.w ?? w) / 2 + 1;
        const right = id === 'kitchen-row' ? 148 : -left;
        const top =
          plinth?.h ??
          (
            {
              sideboard: 16,
              'console-slats': 14,
              'tv-board': 8,
              nightstand: 18,
              dresser: 15,
              washbasin: 20,
              'washbasin-double': 20,
            } as Record<string, number>
          )[id] ??
          9;
        const y = plinth ? plinth.y + plinth.d / 2 + 2 : d / 2 - (id === 'stove' || id === 'kitchen-wine' ? 1 : 4);
        across(base, s * left, s * right, y, top - 0.9, 0.53, 2.8);
        if (id.startsWith('kitchen-island') && plinth)
          across(base, left, right, plinth.y - plinth.d / 2 - 1.6, top - 0.9, 0.55, 2.8);
      }
    }
    if (lights.back) {
      const back = lights.back,
        axis = front.clone().negate(),
        tv = id === 'tv-board';
      const y = tv ? -2 : -d / 2 + 1.6;
      const edge = tv ? 59 : w / 2 - 1,
        low = tv ? 59 : 1.5,
        high = tv ? 123 : item.height - 1.5;
      const halo = (a: THREE.Vector3, b: THREE.Vector3) =>
        emit(back, a, b, axis, tv ? 0.77 : 0.43, tv ? 3.7 : 2.1, 0.009, guard);
      if (id === 'mirror-round' || id === 'wall-desk') {
        const ring = (i: number) =>
          local(34 * Math.sin((i * Math.PI) / 12), y, (id === 'wall-desk' ? 114 : 35) + 34 * Math.cos((i * Math.PI) / 12));
        for (let i = 0; i < 24; i++) halo(ring(i), ring(i + 1));
      } else
        for (const s of [-1, 1]) {
          halo(local(s * edge, y, low), local(s * edge, y, high));
          const z = s === 1 ? high : low;
          halo(local(-edge, y, z), local(edge, y, z));
        }
    }
    if (lights.step) stepLines(obj, lights.step, local, emit);
  }
  floorCache.set(floor, lines);
  return lines;
}

function stepLines(
  o: PlacedObject,
  setting: LedSetting,
  local: (x: number, y: number, z: number) => THREE.Vector3,
  emit: (
    setting: LedSetting,
    a: THREE.Vector3,
    b: THREE.Vector3,
    axis: THREE.Vector3,
    range: number,
    intensity: number,
    width: number,
    clip: THREE.Vector4,
  ) => void,
) {
  const steps = objectItem(o)
    .parts.filter((p) => p.finish === 'wood' && p.sharp && p.shape === 'box')
    .sort((a, b) => a.z + a.h - b.z - b.h);
  for (const [i, p] of steps.entries()) {
    const last = steps[i - 1];
    let x = last ? last.x - p.x : 0,
      y = last ? last.y - p.y : 1;
    const rad = ((p.rotation ?? 0) * Math.PI) / 180,
      c = Math.cos(rad),
      s = Math.sin(rad);
    const u = x * c + y * s,
      v = y * c - x * s;
    const alongX = p.rotation !== undefined || Math.abs(v) / p.d >= Math.abs(u) / p.w;
    const sign = alongX ? (v >= 0 ? 1 : -1) : u >= 0 ? 1 : -1;
    const size = (alongX ? p.w : p.d) * 0.43;
    const edge = (alongX ? p.d : p.w) / 2 + 0.52,
      z = p.z + p.h - Math.min(1.7, p.h * 0.42);
    const point = (k: number, r: number) => {
      x = alongX ? k : sign * r;
      y = alongX ? sign * r : k;
      return local(p.x + c * x - s * y, p.y + s * x + c * y, z);
    };
    const a = point(-size, edge),
      b = point(size, edge);
    const outward = point(0, edge).sub(point(0, 0)).normalize();
    emit(setting, a, b, down, 0.36, 2.15, 0.008, limit(outward, a, 0.012));
  }
}
