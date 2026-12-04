import type { Vec2 } from '../utils/vec2';
import type { Corner, Part } from './types';

/**
 * Geometry of the part shapes that is shared by the 3D model (furniture.ts), the plan symbol and the
 * catalog thumbnails: outlines of rounded prisms, their hollows, and the footprint of every part.
 * All sizes in cm, in the part's own coordinates (centered) unless stated otherwise.
 */

/** Arc points per quarter turn of a rounded corner. */
export const ARC_SEGMENTS = 6;

/** Footprint corners of a prism: its own corners, or the w × d rectangle with `radius` on every corner. */
export function prismCorners(part: Part): readonly Corner[] {
  if (part.corners && part.corners.length >= 3) return part.corners;
  const r = part.radius ?? 0;
  return [
    { x: -0.5, y: -0.5, r },
    { x: 0.5, y: -0.5, r },
    { x: 0.5, y: 0.5, r },
    { x: -0.5, y: 0.5, r },
  ];
}

/**
 * Outline of a convex polygon with rounded corners, moved inwards by `inset` (cm).
 * Every corner always yields the same number of points, whatever the inset, so outlines at different
 * insets can be joined into a surface. Corners without radius repeat one point (a sharp edge).
 */
export function roundedOutline(
  corners: readonly Corner[],
  w: number,
  d: number,
  inset = 0,
  segments = ARC_SEGMENTS,
  minRadius = 0,
): Vec2[] {
  const points = corners.map((c) => ({ x: c.x * w, y: c.y * d, r: c.r }));
  const n = points.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % n]!;
    area += a.x * b.y - b.x * a.y;
  }
  const sign = area >= 0 ? 1 : -1;
  // Inward normal of edge i (from point i to point i + 1)
  const normals = points.map((a, i) => {
    const b = points[(i + 1) % n]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (sign * -(b.y - a.y)) / length, y: (sign * (b.x - a.x)) / length };
  });
  // Distance of each arc's center from the edges. Deep insets with a large smallest radius (the bottom of
  // a basin) would push the centers of neighbouring corners past each other and fold the outline over
  // itself; so along every edge the corners together may use at most the edge's length.
  const offsets = points.map((p) => Math.max(p.r, inset + minRadius));
  const tangents = points.map((_, i) => {
    const n1 = normals[(i - 1 + n) % n]!;
    const n2 = normals[i]!;
    const cross = Math.abs(n1.x * n2.y - n1.y * n2.x);
    return cross / Math.max(1e-9, 1 + n1.x * n2.x + n1.y * n2.y);
  });
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const length = Math.hypot(points[next]!.x - points[i]!.x, points[next]!.y - points[i]!.y);
      const used = offsets[i]! * tangents[i]! + offsets[next]! * tangents[next]!;
      if (used <= length + 1e-9) continue;
      const factor = length / used;
      offsets[i] = Math.max(inset, offsets[i]! * factor);
      offsets[next] = Math.max(inset, offsets[next]! * factor);
    }
  }
  const result: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const previous = (i - 1 + n) % n;
    const p = points[i]!;
    const n1 = normals[previous]!;
    const n2 = normals[i]!;
    const offset = offsets[i]!;
    const center = intersectOffsetLines(p, n1, n2, offset);
    const radius = offset - inset;
    const a0 = Math.atan2(-n1.y, -n1.x);
    let delta = Math.atan2(-n2.y, -n2.x) - a0;
    while (delta <= -Math.PI) delta += Math.PI * 2;
    while (delta > Math.PI) delta -= Math.PI * 2;
    const steps = Math.max(1, Math.ceil((Math.abs(delta) / (Math.PI / 2)) * segments));
    for (let j = 0; j <= steps; j++) {
      const angle = a0 + (delta * j) / steps;
      result.push({ x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius });
    }
  }
  return result;
}

/** Point at distance `offset` inside both edges that meet in `p` (edges given by their inward normals). */
function intersectOffsetLines(p: Vec2, n1: Vec2, n2: Vec2, offset: number): Vec2 {
  // n1 · q = n1 · p + offset and n2 · q = n2 · p + offset
  const c1 = n1.x * p.x + n1.y * p.y + offset;
  const c2 = n2.x * p.x + n2.y * p.y + offset;
  const det = n1.x * n2.y - n1.y * n2.x;
  if (Math.abs(det) < 1e-9) return { x: p.x + n1.x * offset, y: p.y + n1.y * offset };
  return { x: (c1 * n2.y - c2 * n1.y) / det, y: (n1.x * c2 - n2.x * c1) / det };
}

/** Ring of the hollow of a prism: inset and height (cm, from the part's bottom) for each step down. */
export interface HollowRing {
  readonly inset: number;
  readonly z: number;
}

/** Bevel of the rim of a hollow prism (cm). */
export function rimBevel(rim: number): number {
  return Math.min(1.5, rim / 3);
}

/** The rings of a hollow from the rim down to the bottom (walls lean in, rounded towards the bottom). */
export function hollowRings(part: Part): HollowRing[] {
  const hollow = part.hollow;
  if (!hollow) return [];
  if (hollow.through) {
    const bevel = rimBevel(hollow.rim);
    return [
      { inset: hollow.rim, z: part.h - bevel },
      { inset: hollow.rim, z: bevel },
      { inset: Math.max(bevel, hollow.rim - bevel), z: 0 },
    ];
  }
  const depth = Math.min(hollow.depth, part.h - 1);
  const bottomRadius = Math.min(hollow.bottomRadius ?? Math.min(12, depth / 3), depth * 0.9);
  const taper = hollow.taper ?? depth / 6;
  const top = part.h;
  const rings: HollowRing[] = [{ inset: hollow.rim, z: top - rimBevel(hollow.rim) }];
  const wallBottom = { inset: hollow.rim + taper, z: top - depth + bottomRadius };
  rings.push(wallBottom);
  const steps = 5;
  for (let k = 1; k <= steps; k++) {
    const angle = ((k / steps) * Math.PI) / 2;
    rings.push({
      inset: wallBottom.inset + bottomRadius * (1 - Math.cos(angle)),
      z: top - depth + bottomRadius * (1 - Math.sin(angle)),
    });
  }
  return rings;
}

/** Largest radius of a turned (lathe) part's profile, as part of w and d (0 … 0.5). */
export function latheRadius(part: Part): number {
  return Math.max(0.01, ...(part.profile ?? [[0.5, 0]]).map(([r]) => r));
}

/** Top-view outline of a part in item coordinates (cm), plus the opening of its hollow if it has one. */
export interface PartOutline {
  readonly outer: Vec2[];
  readonly hollow?: Vec2[];
  /** The hollow goes all the way through (a ring): what lies below shows through it. */
  readonly hole?: boolean;
}

export function partOutline(part: Part): PartOutline {
  let outer: Vec2[];
  let hollow: Vec2[] | undefined;
  const tilted = part.pitch && part.shape !== 'box';
  switch (tilted ? 'tilted' : part.shape) {
    case 'tilted': {
      // Seen from above a tilted round part is about the rectangle around it
      const pitch = ((part.pitch ?? 0) * Math.PI) / 180;
      const halfD = (Math.abs(Math.cos(pitch)) * part.d + Math.abs(Math.sin(pitch)) * part.h) / 2;
      outer = [
        { x: -part.w / 2, y: -halfD },
        { x: part.w / 2, y: -halfD },
        { x: part.w / 2, y: halfD },
        { x: -part.w / 2, y: halfD },
      ];
      break;
    }
    case 'box': {
      const pitch = ((part.pitch ?? 0) * Math.PI) / 180;
      // A tilted box reaches further to the front and back in the top view
      const halfD = (Math.abs(Math.cos(pitch)) * part.d + Math.abs(Math.sin(pitch)) * part.h) / 2;
      const r = Math.min(part.radius ?? 0, part.w / 2, halfD);
      outer = roundedOutline(
        [
          { x: -0.5, y: -0.5, r },
          { x: 0.5, y: -0.5, r },
          { x: 0.5, y: 0.5, r },
          { x: -0.5, y: 0.5, r },
        ],
        part.w,
        halfD * 2,
        0,
        r > 0 ? 3 : 1,
      );
      break;
    }
    case 'prism':
      outer = roundedOutline(prismCorners(part), part.w, part.d);
      if (part.hollow) {
        hollow = roundedOutline(prismCorners(part), part.w, part.d, part.hollow.rim, ARC_SEGMENTS, part.hollow.radius ?? 0);
      }
      break;
    case 'cushion': {
      // Like a tilted box, a tilted cushion reaches further to the front and back in the top view
      const pitch = ((part.pitch ?? 0) * Math.PI) / 180;
      const halfD = (Math.abs(Math.cos(pitch)) * part.d + Math.abs(Math.sin(pitch)) * part.h) / 2;
      outer = superellipse(part.w / 2, halfD, CUSHION_ROUNDNESS.footprint);
      break;
    }
    case 'lathe': {
      const r = latheRadius(part);
      outer = ellipse(part.w * r, part.d * r);
      break;
    }
    default:
      outer = ellipse(part.w / 2, part.d / 2);
  }
  const angle = ((part.rotation ?? 0) * Math.PI) / 180;
  const place = (p: Vec2): Vec2 => ({
    x: part.x + p.x * Math.cos(angle) - p.y * Math.sin(angle),
    y: part.y + p.x * Math.sin(angle) + p.y * Math.cos(angle),
  });
  return {
    outer: outer.map(place),
    ...(hollow ? { hollow: hollow.map(place) } : {}),
    ...(part.hollow?.through && !tilted ? { hole: true } : {}),
  };
}

/**
 * Shape of a cushion as exponents of a "superellipsoid": `footprint` < 1 makes the outline from above almost
 * square (rounded corners), `profile` gives the soft shape seen from the side (1 = thin lens; 0.7 = full, with
 * rounded edges that keep some thickness, so lamp shadows do not flicker at the seam).
 */
export const CUSHION_ROUNDNESS = { footprint: 0.3, profile: 0.7 } as const;

/** Signed power: keeps the sign of `value` (the building block of superellipses). */
export const signedPow = (value: number, exponent: number): number =>
  Math.sign(value) * Math.abs(value) ** exponent;

function superellipse(rx: number, ry: number, exponent: number, segments = 48): Vec2[] {
  return Array.from({ length: segments }, (_, i) => {
    const a = (i / segments) * Math.PI * 2;
    return { x: signedPow(Math.cos(a), exponent) * Math.max(rx, 0.25), y: signedPow(Math.sin(a), exponent) * Math.max(ry, 0.25) };
  });
}

function ellipse(rx: number, ry: number, segments = 32): Vec2[] {
  return Array.from({ length: segments }, (_, i) => {
    const a = (i / segments) * Math.PI * 2;
    return { x: Math.cos(a) * Math.max(rx, 0.25), y: Math.sin(a) * Math.max(ry, 0.25) };
  });
}

/** Space a part takes up in item coordinates (cm): [min x, min y, min z] and [max x, max y, max z]. */
export function partBounds(part: Part): { min: [number, number, number]; max: [number, number, number] } {
  const outline = partOutline(part).outer;
  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  const pitch = ((part.pitch ?? 0) * Math.PI) / 180;
  const halfH = (Math.abs(Math.cos(pitch)) * part.h + Math.abs(Math.sin(pitch)) * part.d) / 2;
  const centerZ = part.z + part.h / 2;
  return {
    min: [Math.min(...xs), Math.min(...ys), centerZ - halfH],
    max: [Math.max(...xs), Math.max(...ys), centerZ + halfH],
  };
}
