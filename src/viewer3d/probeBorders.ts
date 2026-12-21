import type { Vector4 } from 'three';
import type { Floor } from '../model/types';
import { pointInPolygon } from '../utils/geometry';

/**
 * Room polygons end at the plaster. A bilinear tap on an edge therefore
 * straddles the last indoor texel and an empty (outdoor) one. Give the
 * filtered field a border AFTER transport, never during the bounce solve.
 * Keep the original labels read-only so padding cannot grow across a wall.
 */
export function padRoomLight(
  floor: Floor, size: number, area: Vector4, labels: Int32Array,
  pixels: Uint8Array, direction: Uint8Array, diffuse: Uint8Array[],
) {
  const dx = 100 / (size * area.z), dz = 100 / (size * area.w);
  const x0 = area.x * 100 + .5 * dx, z0 = area.y * 100 + .5 * dz;
  const panels = [pixels, direction, ...diffuse];
  // Only extend indirect light. Lamp beams, coves, object shadows and
  // highlights stay on their original side of the partition.
  function write(i: number, a: number, b = a, t = 0) {
    for (const panel of panels) {
      for (let k = 0; k < 4; k++) {
        const start = panel[4 * a + k]!;
        panel[4 * i + k] = Math.round(start + t * (panel[4 * b + k]! - start));
      }
    }
    pixels[4 * i + 3] = 128; // indoor coverage, no furniture
    direction[4 * i + 2] = 0; // contact at the edge
  }
  function nearest(u: number, v: number, room = 0) {
    let best = -1, distance = Infinity;
    const x = Math.round(u), z = Math.round(v);
    for (let j = Math.max(0, z - 1); j <= Math.min(size - 1, z + 1); j++) {
      for (let k = Math.max(0, x - 1); k <= Math.min(size - 1, x + 1); k++) {
        const index = j * size + k;
        if (!labels[index] || (room && labels[index] !== room)) continue;
        const d = ((u - k) * dx) ** 2 + ((v - j) * dz) ** 2;
        if (d < distance) { best = index; distance = d; }
      }
    }
    return best;
  }
  for (let i = 0; i < labels.length; i++) {
    if (labels[i]) continue;
    const source = nearest(i % size, Math.floor(i / size));
    if (source !== -1) write(i, source);
  }

  // A threshold can span several texels at higher quality. Interpolate
  // between the two adjoining rooms inside the reveal, even on a diagonal.
  const walls = new Map(floor.walls.map(wall => [wall.id, wall]));
  for (const opening of floor.openings) {
    if (opening.kind !== 'door' && opening.sillHeight > 2) continue;
    const wall = walls.get(opening.wallId);
    if (!wall) continue;
    const vx = wall.end.x - wall.start.x, vz = wall.end.y - wall.start.y;
    const length = Math.hypot(vx, vz);
    if (!length || wall.thickness <= 0) continue;
    const ux = vx / length, uz = vz / length;
    const cx = wall.start.x + ux * opening.offset, cz = wall.start.y + uz * opening.offset;
    const half = wall.thickness / 2, width = opening.width / 2;
    const side = (s: number) => floor.rooms.findIndex(room => pointInPolygon({
      x: cx - uz * (half + 3) * s, y: cz + ux * (half + 3) * s,
    }, room.polygon)) + 1;
    const left = side(1), right = side(-1);
    if (!left || !right) continue;
    const rx = Math.abs(ux) * width + Math.abs(uz) * half;
    const rz = Math.abs(uz) * width + Math.abs(ux) * half;
    const margin = Math.abs(ux) * dx + Math.abs(uz) * dz;
    for (let v = Math.max(0, Math.floor((cz - rz - z0) / dz)); v <= Math.min(size - 1, Math.ceil((cz + rz - z0) / dz)); v++) {
      for (let u = Math.max(0, Math.floor((cx - rx - x0) / dx)); u <= Math.min(size - 1, Math.ceil((cx + rx - x0) / dx)); u++) {
        const i = v * size + u;
        if (labels[i]) continue;
        const x = x0 + u * dx - cx, z = z0 + v * dz - cz;
        const along = x * ux + z * uz, across = z * ux - x * uz;
        if (Math.abs(along) > width + margin || Math.abs(across) > half) continue;
        const offset = Math.max(-width, Math.min(width, along));
        const p = cx + offset * ux - x0, q = cz + offset * uz - z0;
        const a = nearest((p + uz * half) / dx, (q - ux * half) / dz, right);
        const b = nearest((p - uz * half) / dx, (q + ux * half) / dz, left);
        if (a !== -1 && b !== -1) write(i, a, b, .5 + across / wall.thickness);
      }
    }
  }
}
