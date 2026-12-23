import { foldParts } from '../folding';
import { C, box, fittedItem } from '../parts';
import type { CatalogItem, FitSize, FoldHinge, Part } from '../types';

/**
 * Attic ladder ("Dachbodentreppe"): a hatch in the ceiling whose lid swings down, with a wooden ladder in three
 * sections on it. Unfolding it, first the lid comes down, then the two lower sections swing out to the front one
 * after the other, each starting while the one before is still on its way – and back in the opposite order. The item is as high as the ceiling of its floor; the ladder
 * rises from the front (floor) to the hinge at the back edge of the hatch, where one steps off.
 */

/** Slope of the open ladder (degrees) as long as the hatch is long enough for it; steeper in high rooms. */
const LADDER_ANGLE = 65;
/** Free space between the foot of the ladder and the front edge of the hatch (cm). */
const FOOT_ROOM = 14;
/** Thickness of a ladder section and of the lid (cm). */
const SECTION = 6.4;
const LID = 2.2;
/** Half the gap between two sections (cm). */
const JOINT = 0.1;
const WOOD = C.lightWood;

/** Slope of the ladder (radians) in a hatch `depth` long under a ceiling `height` high (cm). */
export function ladderAngle(depth: number, height: number): number {
  return Math.max((LADDER_ANGLE * Math.PI) / 180, Math.atan2(height, Math.max(depth - FOOT_ROOM, 20)));
}

function ladderParts({ width, depth, height, folded }: FitSize): Part[] {
  const angle = ladderAngle(depth, height);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const back = -depth / 2;
  /** Point `s` cm down the ladder from the hinge and `n` cm out of it towards the climber: [y, z]. */
  const at = (s: number, n: number): [number, number] => [back + s * cos + n * sin, height - s * sin + n * cos];
  const tilt = 90 - (angle * 180) / Math.PI;
  const length = height / sin;
  const section = length / 3;
  const hinge = (s: number, n: number, degrees: number, from: number, to: number): FoldHinge => {
    const [y, z] = at(s, n);
    return { y, z, angle: degrees, from, to, ease: true };
  };
  // Closing: the lowest section folds up first, then the middle one with it, then the lid swings up. The movements
  // overlap, so the ladder never comes to a halt between two of them; a section always stays ahead of the next one
  const lid = hinge(0, 0, (-angle * 180) / Math.PI, 0.4, 1);
  const middle = hinge(section, 1.5 * SECTION, -180, 0.2, 0.72);
  const lowest = hinge(2 * section, SECTION, -180, 0, 0.42);
  const hinges: FoldHinge[][] = [[lid], [middle, lid], [lowest, middle, lid]];

  /** Board lying in the ladder: from s0 to s1 down it and n0 to n1 out of it. */
  const board = (x: number, w: number, s0: number, s1: number, n0: number, n1: number, color: string, fold: readonly FoldHinge[]): Part => {
    const [y, z] = at((s0 + s1) / 2, (n0 + n1) / 2);
    const h = s1 - s0;
    return { ...box(x, y, z - h / 2, w, n1 - n0, h, color, { pitch: tilt }), fold: { hinges: fold } };
  };
  // Frame around the opening; the lid closes inside it
  const frame = 3;
  const clear = width - 2 * frame - 1;
  const parts: Part[] = [
    ...[-1, 1].map((side) => box(side * (width - frame) / 2, 0, height - 1.6, frame, depth, 1.6, C.white)),
    ...[-1, 1].map((side) => box(0, side * (depth - frame) / 2, height - 1.6, width - 2 * frame, frame, 1.6, C.white)),
    board(0, clear, frame + 1.9, depth - frame - 0.5, -LID, 0, C.white, [lid]),
    { ...board(0, 10, depth - 16, depth - 14, -LID - 1.2, -LID, C.metal, [lid]), hideInPlan: true },
  ];
  // Rails and treads of the three sections; the treads are level when the ladder stands open
  const rail = width / 2 - 13;
  const treads = Math.max(6, Math.round(height / 24));
  for (let i = 0; i < 3; i++) {
    const s0 = i * section + (i === 0 ? 3 : JOINT);
    const s1 = (i + 1) * section - (i === 2 ? 3.2 : JOINT);
    for (const side of [-1, 1]) parts.push(board(side * rail, 2.6, s0, s1, 0, SECTION, WOOD, hinges[i]!));
  }
  // Steel hinges outside on the rails: a plate on either section with an ear that carries the bolt. The upper
  // bolt stands further out, so the lowest section has room between the other two
  const steel = (x: number, w: number, s0: number, s1: number, n0: number, n1: number, fold: readonly FoldHinge[], color: string = C.metal): Part =>
    ({ ...board(x, w, s0, s1, n0, n1, color, fold), hideInPlan: true });
  for (const [i, axis] of [[1, 1.5 * SECTION], [2, SECTION]] as const) {
    const s = i * section;
    for (const side of [-1, 1]) {
      for (const [away, layer] of [[-1, 0], [1, 1]] as const) {
        const fold = hinges[away < 0 ? i - 1 : i]!;
        const x = side * (rail + 1.3 + 0.2 + 0.45 * layer);
        const span = (from: number, to: number): [number, number] => (away < 0 ? [s - to, s - from] : [s + from, s + to]);
        parts.push(steel(x, 0.4, ...span(0.3, 11), 1.5, SECTION - 1.5, fold), steel(x, 0.4, ...span(-1.3, 2.6), 1.5, axis + 1.3, fold));
        for (const along of [5, 9.2]) {
          parts.push(steel(side * (rail + 1.3 + 0.55 + 0.45 * layer), 0.35, ...span(along - 0.5, along + 0.5), SECTION / 2 - 0.5, SECTION / 2 + 0.5, fold, C.darkGrey));
        }
      }
      parts.push(steel(side * (rail + 1.3 + 0.75), 1.7, s - 0.8, s + 0.8, axis - 0.8, axis + 0.8, hinges[i - 1]!, C.darkGrey));
    }
  }
  // Brackets that hold the upper section on the lid, and the hinges of the lid at the back edge
  for (const side of [-1, 1]) {
    for (const s of [16, section - 22]) {
      parts.push(steel(side * (rail + 1.3 + 0.2), 0.4, s, s + 5, 0, 4, [lid]), steel(side * (rail + 1.3 + 1.6), 2.6, s, s + 5, 0, 0.4, [lid]));
    }
    parts.push(steel(side * (clear / 2 - 5), 6, frame + 2, frame + 9, 0, 0.35, [lid]), steel(side * (clear / 2 - 5), 6, frame + 0.6, frame + 2, -0.5, 0.9, [lid]));
  }
  // Rubber feet
  for (const side of [-1, 1]) parts.push({ ...board(side * rail, 3, length - 3.2, length - 0.8, 0.6, SECTION - 0.6, C.black, hinges[2]!), hideInPlan: true });
  for (let k = 1; k < treads; k++) {
    const s = length - (k * height) / treads / sin;
    const i = Math.min(2, Math.max(0, Math.floor(s / section)));
    // Not across a joint: the tread belongs to one section
    const middleOf = Math.min(Math.max(s, i * section + 3.2), (i + 1) * section - 3.2);
    const [y, z] = at(middleOf, SECTION / 2);
    parts.push({ ...box(0, y, z - 1, 2 * rail - 2.6, 6.2, 2, WOOD), fold: { hinges: hinges[i]! } });
  }
  return folded ? foldParts(parts) : parts;
}

const W = 70;
const H = 250;

export const ATTIC_LADDER: CatalogItem = fittedItem('attic-ladder', 'Dachbodentreppe', 'stairs', [W, 150, H], ladderParts, {
  foldable: true,
  collision: 'parts',
  stair: {
    cutouts: [[{ x: -W / 2, y: -75 }, { x: W / 2, y: -75 }, { x: W / 2, y: 75 }, { x: -W / 2, y: 75 }]],
    railingSides: [],
    hatch: true,
  },
  keywords: ['Bodentreppe', 'Speichertreppe', 'Klapptreppe', 'Treppe', 'Dachboden', 'Leiter', 'Bodenluke'],
});
