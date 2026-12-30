import { detailParts } from './detailParts';
import { designPart } from './design';
import { prismCorners, roundedOutline } from './shapes';
import { degToRad } from '../utils/math';
import type { Vec2 } from '../utils/vec2';
import type { CatalogItem, Part } from './types';

/**
 * Parts as they appear in the top view: lower parts first, so higher parts (table tops, pillows)
 * are drawn on top of what they cover. Used by the plan and by the catalog thumbnails.
 */
export function planParts(item: CatalogItem): Part[] {
  const details = item.design ? detailParts(item, item.parts) : null;
  const parts = details ? [...details.raw, ...details.extra].map((p) => designPart(item, p)) : item.parts;
  return parts.filter((part) => !part.hideInPlan).sort((a, b) => a.z + a.h - (b.z + b.h));
}

/** Mixes two hex colors (t = 0 → a, t = 1 → b). */
export function mixColor(a: string, b: string, t: number): string {
  const parse = (hex: string) => {
    const value = hex.replace('#', '');
    const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value.slice(0, 6);
    const n = Number.parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
  };
  const ca = parse(a);
  const cb = parse(b);
  const channel = (i: 0 | 1 | 2) => Math.round(ca[i] + (cb[i] - ca[i]) * t);
  return `#${[channel(0), channel(1), channel(2)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Outline of a part seen from the front, as points with x to the right and y down (−z), for the pictures in the
 * catalog: from above a mirror is only a line and a lamp only a disc.
 */
export function frontOutline(part: Part): Vec2[] {
  const { x, z, w, d, h } = part;
  if (part.shape === 'sphere') return circle(24).map((p) => ({ x: x + (p.x * w) / 2, y: -(z + h / 2) + (p.y * h) / 2 }));
  if (part.shape === 'lathe' && part.profile && !part.pitch) {
    const side = part.profile.map(([radius, height]) => ({ x: radius * w, y: -(z + height * h) }));
    return [...side.map((p) => ({ x: x + p.x, y: p.y })), ...side.reverse().map((p) => ({ x: x - p.x, y: p.y }))];
  }
  // Everything else is convex enough: its corner points, tilted and turned like the part, and the line around them
  const foot =
    part.shape === 'cylinder' || part.shape === 'cone' || part.shape === 'lathe'
      ? circle(24).map((p) => ({ x: (p.x * w) / 2, y: (p.y * d) / 2 }))
      : part.shape === 'prism'
        ? roundedOutline(prismCorners(part), w, d)
        : [{ x: -w / 2, y: -d / 2 }, { x: w / 2, y: -d / 2 }, { x: w / 2, y: d / 2 }, { x: -w / 2, y: d / 2 }];
  const top = part.shape === 'cone' ? [{ x: 0, y: 0 }] : foot;
  const pitch = degToRad(part.pitch ?? 0);
  const turn = degToRad(part.rotation ?? 0);
  const project = (p: Vec2, up: number): Vec2 => {
    const y = p.y * Math.cos(pitch) - up * Math.sin(pitch);
    return { x: x + p.x * Math.cos(turn) - y * Math.sin(turn), y: -(z + h / 2 + up * Math.cos(pitch) + p.y * Math.sin(pitch)) };
  };
  return convexHull([...foot.map((p) => project(p, -h / 2)), ...top.map((p) => project(p, h / 2))]);
}

const circle = (steps: number): Vec2[] => Array.from({ length: steps }, (_, i) => ({ x: Math.cos((i / steps) * Math.PI * 2), y: Math.sin((i / steps) * Math.PI * 2) }));

function convexHull(points: readonly Vec2[]): Vec2[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: readonly Vec2[]) => {
    const line: Vec2[] = [];
    for (const p of list) {
      while (line.length >= 2) {
        const a = line[line.length - 2]!;
        const b = line[line.length - 1]!;
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0) break;
        line.pop();
      }
      line.push(p);
    }
    return line.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** How far a part reaches to the front (y), to draw the parts in front last. */
export function frontReach(part: Part): number {
  const pitch = degToRad(part.pitch ?? 0);
  return part.y + (Math.abs(Math.cos(pitch)) * part.d + Math.abs(Math.sin(pitch)) * part.h) / 2;
}

/** Tall enough for a view from the front, but easier to recognise from above: beds, tubs, sinks, corner units … */
const FROM_ABOVE: ReadonlySet<string> = new Set([
  'sofa-3', 'sofa-2', 'corner-sofa', 'sofa-lounge', 'garden-lounge', 'table-pair', 'double-bed', 'single-bed', 'boxspring-bed', 'bench-bed',
  'shelf-corner', 'shelf-corner-oak', 'wardrobe-open-corner', 'kitchen-corner', 'kitchen-corner-carousel', 'wall-cabinet-corner',
  'kitchen-sink', 'cooktop-induction', 'cooktop-downdraft', 'toilet', 'toilet-wall', 'handbasin', 'bathtub', 'bathtub-corner', 'bathtub-freestanding',
  'downlight', 'downlight-row', 'laptop', 'wheelbarrow', 'placeholder', 'placeholder-round',
]);

/** Whether the catalog shows an item from the front. Low, deep things (rugs, cars, balconies) are clearer from above. */
export function seenFromFront(item: CatalogItem): boolean {
  if (item.device && item.mount !== 'ceiling') return true;
  return !item.stair && !item.platform && !item.roofElement && !FROM_ABOVE.has(item.id) && item.height > item.depth * 0.6;
}

/** Color of the line around a part: darker than the part, but lighter around dark parts, which would vanish on a dark background. */
export function lineColor(color: string): string {
  const light = Number.parseInt(mixColor(color, '#000000', 0).slice(3, 5), 16);
  return light < 0x60 ? mixColor(color, '#ffffff', 0.35) : mixColor(color, '#000000', 0.4);
}
