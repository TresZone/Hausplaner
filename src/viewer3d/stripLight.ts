import type { Floor, Vec2 } from '../model/types';
import { boundsOf, pointInPolygon } from '../utils/geometry';
import { accentLines } from './accentLines';

/**
 * Light strips (suspended ceilings with a light gap, strips on furniture, under cabinets and on stair steps)
 * as real light sources of a room. Near a strip its own wash of light is drawn very finely (accentField.ts), but
 * that ends after less than a metre. What reaches ceiling and walls from there and is thrown back lights the
 * whole room: that part is worked out here once per edit, so it costs nothing while walking.
 */

/** Light per metre from the brightness and reach of a strip; a ceiling strip then gives about 40 cd per metre. */
const YIELD = 0.21;
/** A strip is followed in pieces of this length (cm). */
const PIECE = 45;
/** Softness of the falloff (m²): the light comes from the lit ceiling and walls, not from the strip itself. */
const SPREAD = 1.7;

export interface StripSource extends Vec2 {
  /** Light in its colour (1 = a 60 W bulb). */
  readonly rgb: readonly [number, number, number];
  /** Shines at the ceiling: from there the light comes down on everything. */
  readonly upward: boolean;
}

/** The strips of each room, in the order of `floor.rooms`. */
export function roomStrips(floor: Floor): StripSource[][] {
  const result: StripSource[][] = floor.rooms.map(() => []);
  const boxes = floor.rooms.map((room) => boundsOf(room.polygon));
  for (const line of accentLines(floor)) {
    if (line.intensity <= 0) continue;
    const length = line.a.distanceTo(line.b) * 100;
    const count = Math.max(1, Math.ceil(length / PIECE));
    const light = YIELD * line.intensity * line.range ** 2 * (length / 100 / count);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      // Strips behind furniture lie almost inside the wall: look from a little in front of it
      const p = {
        x: (line.a.x + (line.b.x - line.a.x) * t + line.barrier.x * 0.08) * 100,
        y: (line.a.z + (line.b.z - line.a.z) * t + line.barrier.z * 0.08) * 100,
      };
      const room = floor.rooms.findIndex(({ polygon }, k) => {
        const box = boxes[k];
        return !!box && p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY && pointInPolygon(p, polygon);
      });
      if (room < 0) continue;
      result[room]!.push({ ...p, rgb: [line.color.r * light, line.color.g * light, line.color.b * light], upward: line.axis.y > 0.5 });
    }
  }
  return result;
}

/** Diffuse light of all strips of the room at a plan point (cm): red, green, blue and the share from above. */
export function stripLightAt(p: Vec2, strips: readonly StripSource[], out: Float32Array): void {
  out.fill(0);
  let all = 0, above = 0;
  for (const strip of strips) {
    const falloff = 1 / (SPREAD + ((p.x - strip.x) ** 2 + (p.y - strip.y) ** 2) / 10_000);
    out[0]! += strip.rgb[0] * falloff;
    out[1]! += strip.rgb[1] * falloff;
    out[2]! += strip.rgb[2] * falloff;
    const sum = (strip.rgb[0] + strip.rgb[1] + strip.rgb[2]) * falloff;
    all += sum;
    if (strip.upward) above += sum;
  }
  out[3] = all > 0 ? above / all : 0;
}
