import { objectItem } from '../catalog/objectItem';
import { localToPlan } from '../catalog/placement';
import type { Floor } from '../model/types';
import type { Vector4 } from 'three';

// Short-range ambient occlusion, evaluated once per floor. Two centimetre
// chair legs need a finer grid than the diffuse light probes. One byte per
// sample suffices and the map stays valid as the camera and sun move.
const cache = new WeakMap<Floor, { size: number; data: Uint8Array }>();
export function storeFloorContact(floor: Floor, size: number, data: Uint8Array) {
  cache.set(floor, { size, data });
}
export function floorContact(floor: Floor, area: Vector4, size: number): Uint8Array {
  const prior = cache.get(floor);
  if (prior?.size === size) return prior.data;
  const data = new Uint8Array(size * size);
  if (!area.z || !area.w) return data;
  const stepX = 100 / (area.z * size),
    stepY = 100 / (area.w * size);
  const spread = Math.max(3, Math.hypot(stepX, stepY) * 0.63);
  for (const obj of floor.objects) {
    if (obj.elevation > 42) continue;
    const item = objectItem(obj);
    if (item.foldable || item.height * obj.scale.z < 4) continue;
    const heading = (obj.rotation * Math.PI) / 180,
      cos = Math.cos(heading),
      sin = Math.sin(heading);
    for (const part of item.parts) {
      if ((part.opacity ?? 1) < 0.7 || part.glow || part.passable) continue;
      const tilt = ((part.pitch ?? 0) * Math.PI) / 180;
      // A sloping leg touches at its lower end, not its projected centre.
      const rise = Math.abs(Math.cos(tilt));
      const height = obj.elevation + (part.z + 0.5 * part.h * (1 - rise) - 0.5 * part.d * Math.abs(Math.sin(tilt))) * obj.scale.z;
      if (height > 42 || height + part.h * obj.scale.z < 0) continue;
      const angle = ((part.rotation ?? 0) * Math.PI) / 180;
      const c = Math.cos(angle),
        s = Math.sin(angle);
      const shift = rise > 0.5 ? 0.5 * part.h * Math.sin(tilt) : 0;
      const p = localToPlan(obj, { x: part.x - shift * s, y: part.y + shift * c });
      const cx = p.x - 100 * area.x,
        cy = p.y - 100 * area.y;
      const w = part.w / 2,
        d = (rise > 0.5 ? part.d : part.h) / 2;
      if (w <= 0 || d <= 0) continue;
      const minScale = Math.min(obj.scale.x, obj.scale.y);
      if (minScale <= 0) continue;
      const h = Math.max(0, height);
      const radius = spread + h * 0.42;
      const extent = Math.hypot(w, d) * Math.max(obj.scale.x, obj.scale.y) + radius * 3 + 26;
      const x0 = Math.max(0, Math.floor((cx - extent) / stepX)),
        x1 = Math.min(size, Math.ceil((cx + extent) / stepX));
      const y0 = Math.max(0, Math.floor((cy - extent) / stepY)),
        y1 = Math.min(size, Math.ceil((cy + extent) / stepY));
      const curved = ['cylinder', 'lathe', 'sphere', 'cone'].includes(part.shape) && rise > 0.5;
      const round = Math.min(w, d, part.radius ?? 0);
      const mass = Math.min(1, (Math.sqrt(w * d) * minScale) / 18);
      const strength = Math.exp(-h / (6 + 19 * mass));
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const dx = (x + 0.5) * stepX - cx,
            dy = (y + 0.5) * stepY - cy;
          const u = (cos * dx + sin * dy) / obj.scale.x,
            v = (-sin * dx + cos * dy) / obj.scale.y;
          const a = Math.abs(c * u + s * v),
            b = Math.abs(-s * u + c * v);
          const dist =
            minScale *
            (curved
              ? Math.max(0, Math.sqrt((a / w) ** 2 + (b / d) ** 2) - 1) * Math.min(w, d)
              : Math.max(0, Math.sqrt(Math.max(0, a - w + round) ** 2 + Math.max(0, b - d + round) ** 2) - round));
          // A tight contact core and broad penumbra. Max instead of sum so
          // repeated planks in a cabinet never turn the floor solid black.
          const shade = strength * (0.69 * Math.exp(-0.65 * (dist / radius) ** 2) + 0.31 * mass * Math.exp(-dist / 14));
          const i = y * size + x;
          data[i] = Math.max(data[i]!, Math.round(255 * shade));
        }
    }
  }
  storeFloorContact(floor, size, data);
  return data;
}
