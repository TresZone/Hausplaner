import { Vector4 } from 'three';
import { ceilingHoles } from '../model/platforms';
import { isAtticLadder } from '../model/building';
import type { Floor } from '../model/types';
import { boundsOf, pointInPolygon, polygonCentroid, projectOnSegment, segmentIntersection } from '../utils/geometry';
import type { Vec2 } from '../utils/vec2';

// Allow a little bounce on the walls beside a stair. Distances are plan cm.
const SPREAD = 95;

function sameSpace(floor: Floor, from: Vec2, to: Vec2) {
  const room = floor.rooms.find(r => pointInPolygon(from, r.polygon));
  if (!room || !pointInPolygon(to, room.polygon)) return false;
  // A re-entrant corner in an L-shaped hall must also stop the light.
  return !room.polygon.some((a, i, polygon) => segmentIntersection(from, to, a, polygon[(i + 1) % polygon.length]!));
}

/**
 * Map the real cutouts into the two potentially different storey grids.
 * R = open above, G = open below. Each link belongs to this assembled
 * house, never to the cached light field of a single floor.
 */
export function stairLight(floors: readonly Floor[], areas: readonly Vector4[], size: number) {
  const layers = floors.map(() => ({
    mask: new Uint8Array(size * size * 4),
    bounds: new Vector4(Infinity, Infinity, -Infinity, -Infinity),
    above: -1,
  }));
  function paint(index: number, channel: number, hole: Vec2[], lower: Floor, upper: Floor) {
    const { bounds, mask } = layers[index]!;
    const area = areas[index]!;
    const box = boundsOf(hole);
    if (!box || !area.z || !area.w) return false;
    const center = polygonCentroid(hole);
    const dx = 100 / (size * area.z), dz = 100 / (size * area.w);
    const x0 = area.x * 100, z0 = area.y * 100;
    const u0 = Math.max(0, Math.floor((box.minX - SPREAD - x0) / dx));
    const u1 = Math.min(size, Math.ceil((box.maxX + SPREAD - x0) / dx));
    const v0 = Math.max(0, Math.floor((box.minY - SPREAD - z0) / dz));
    const v1 = Math.min(size, Math.ceil((box.maxY + SPREAD - z0) / dz));
    let linked = false;
    for (let v = v0; v < v1; v++) {
      for (let u = u0; u < u1; u++) {
        const p = { x: x0 + (u + .5) * dx, y: z0 + (v + .5) * dz };
        let distance = 0;
        if (pointInPolygon(p, hole)) {
          if (!lower.rooms.some(r => pointInPolygon(p, r.polygon)) ||
              !upper.rooms.some(r => pointInPolygon(p, r.polygon))) continue;
        } else {
          distance = SPREAD;
          let nearest: Vec2 | undefined;
          for (let j = 0; j < hole.length; j++) {
            const edge = projectOnSegment(p, hole[j]!, hole[(j + 1) % hole.length]!);
            if (edge.distance < distance) { distance = edge.distance; nearest = edge.point; }
          }
          if (!nearest) continue;
          // Sample just inside the convex opening, not on a shared edge.
          const q = { x: nearest.x * .98 + center.x * .02, y: nearest.y * .98 + center.y * .02 };
          if (!sameSpace(lower, p, q) || !sameSpace(upper, p, q)) continue;
        }
        // Keep the reveal continuous even with the normal offset of the lighting lookup.
        const t = Math.max(0, (distance - 14) / (SPREAD - 14));
        const i = (v * size + u) * 4 + channel;
        mask[i] = Math.max(mask[i]!, Math.round(255 * (1 - t * t * (3 - 2 * t))));
        bounds.x = Math.min(bounds.x, (u - 1) / size);
        bounds.y = Math.min(bounds.y, (v - 1) / size);
        bounds.z = Math.max(bounds.z, (u + 2) / size);
        bounds.w = Math.max(bounds.w, (v + 2) / size);
        linked = true;
      }
    }
    return linked;
  }
  const order = floors.map((_, i) => i).sort((a, b) => floors[a]!.elevation - floors[b]!.elevation);
  for (let k = 1; k < order.length; k++) {
    const i = order[k - 1]!, j = order[k]!;
    const lower = floors[i]!, upper = floors[j]!;
    if (Math.abs(lower.elevation + lower.height - upper.elevation) > .5) continue;
    // The hatch of an attic ladder is small and mostly closed: no light through it
    for (const hole of ceilingHoles({ ...lower, objects: lower.objects.filter((object) => !isAtticLadder(object)) }, upper)) {
      if (!paint(i, 0, hole, lower, upper)) continue;
      layers[i]!.above = j;
      paint(j, 1, hole, lower, upper);
    }
  }
  for (const { bounds } of layers) if (!Number.isFinite(bounds.x)) bounds.set(1, 1, 0, 0);
  return layers;
}
