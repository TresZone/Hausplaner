import type { FoldHinge, Part } from './types';

const EPSILON = 1e-6;

/** How far a hinge has turned (0 … 1) at fold share `t` of the whole item (see FoldHinge.from / to). */
export function hingeShare(hinge: Pick<FoldHinge, 'from' | 'to' | 'ease'>, t: number): number {
  const from = hinge.from ?? 0;
  const to = hinge.to ?? 1;
  if (to <= from) return t >= to ? 1 : 0;
  const share = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return hinge.ease ? share * share * (3 - 2 * share) : share;
}

/**
 * A moving part of a folding item (see PartFold) at fold share `t` (0 = open, 1 = folded), as a plain part:
 * telescoped about its innermost hinge, then turned about every hinge. The 3D view moves the same parts
 * with pivots (furniture.ts); this gives the folded state for the plan symbol and for walking.
 * Quarter turns swap depth and height instead of tilting the part, so plan and walking see a plain box.
 */
export function foldPart(part: Part, t = 1): Part {
  const fold = part.fold;
  if (!fold) return part;
  const { fold: _fold, pitch: _pitch, ...plain } = part;
  const inner = fold.hinges[0];
  const shrink = inner && fold.shrink !== undefined ? 1 + (fold.shrink - 1) * hingeShare(inner, t) : 1;
  let h = part.h * shrink;
  let y = part.y;
  let z = inner ? inner.z + (part.z + part.h / 2 - inner.z) * shrink : part.z + part.h / 2;
  let pitch = part.pitch ?? 0;
  for (const hinge of fold.hinges) {
    const turn = hinge.angle * hingeShare(hinge, t);
    const angle = (turn * Math.PI) / 180;
    const dy = y - hinge.y;
    const dz = z - hinge.z;
    // Positive angles turn the front (+y) down and the top towards the front
    y = hinge.y + dy * Math.cos(angle) + dz * Math.sin(angle);
    z = hinge.z - dy * Math.sin(angle) + dz * Math.cos(angle);
    pitch -= turn;
  }
  let d = part.d;
  pitch = ((((pitch + 180) % 360) + 360) % 360) - 180;
  const quarter = Math.round(pitch / 90);
  if (Math.abs(pitch - quarter * 90) < EPSILON) {
    if (quarter % 2 !== 0) [d, h] = [h, d];
    pitch = 0;
  }
  return { ...plain, y, z: z - h / 2, d, h, ...(pitch ? { pitch } : {}) };
}

/** All parts of a folding item folded (`t` = 1) or part way, as plain parts. */
export const foldParts = (parts: readonly Part[], t = 1): Part[] => parts.map((part) => foldPart(part, t));
