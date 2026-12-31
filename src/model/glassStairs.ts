import type { Part, StairRailPoint } from '../catalog/types';
import type { Vec2 } from '../utils/vec2';

/**
 * Glass panels of a stair hang beside its steps, so the steps have to end in front of the glass instead of sticking
 * out through it. The panels stay on the railing line inside the footprint of the stair (the opening in the floor above
 * is as wide as that), the steps become a little narrower. Only for display: walking uses the full steps.
 */

/** From the railing line (middle of the glass) to the end of the steps (cm). */
export const GLASS_CLEARANCE = 2;
/** A railing line this far inside the edge of a step still runs along that edge (cm). */
const BESIDE = 12;

const isStep = (part: Part): boolean => part.shape === 'box' && part.finish === 'wood';

/** Turns a direction or an offset by the rotation of a part (`back`: the other way round). */
function turned({ rotation = 0 }: Part, p: Vec2, back = false): Vec2 {
  const a = ((back ? -rotation : rotation) * Math.PI) / 180;
  return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) };
}

const inside = (part: Part, p: Vec2): boolean => {
  const q = turned(part, { x: p.x - part.x, y: p.y - part.y }, true);
  return Math.abs(q.x) < part.w / 2 && Math.abs(q.y) < part.d / 2;
};

/** Where the edge of a step ends up: seen from the middle of the step in the direction `n`, or nothing to cut. */
function cutAt(part: Part, n: Vec2, lines: readonly (readonly StairRailPoint[])[], steps: readonly Part[]): number | undefined {
  const out = n.x ? part.w / 2 : part.d / 2, half = n.x ? part.d / 2 : part.w / 2;
  const place = (along: number, across: number): Vec2 => ({ x: n.x * across - n.y * along, y: n.y * across + n.x * along });
  // The walk goes on over this edge, to the step before or after (two flights side by side do not count)
  const at = steps.indexOf(part);
  const next = [steps[at - 1], steps[at + 1]].filter((step) => step !== undefined);
  for (const share of [-0.8, -0.4, 0, 0.4, 0.8]) {
    const p = turned(part, place(share * half, out + 2));
    if (next.some((other) => inside(other, { x: p.x + part.x, y: p.y + part.y }))) return;
  }
  let covered = 0, limit = Infinity;
  for (const line of lines) for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!].map((p) => {
      const q = turned(part, { x: p.x - part.x, y: p.y - part.y }, true);
      return { along: q.y * n.x - q.x * n.y, across: q.x * n.x + q.y * n.y };
    }) as [{ along: number; across: number }, { along: number; across: number }];
    const run = b.along - a.along;
    if (Math.abs(run) < 0.01 || Math.abs(b.across - a.across) > Math.abs(run) / 2) continue;
    const at = (along: number) => a.across + ((b.across - a.across) * (along - a.along)) / run;
    const from = Math.max(-half, Math.min(a.along, b.along)), to = Math.min(half, Math.max(a.along, b.along));
    if (to <= from) continue;
    const near = Math.min(at(from), at(to));
    if (near < out - BESIDE || near > out) continue;
    covered += to - from;
    limit = Math.min(limit, near);
  }
  return covered > half ? limit - GLASS_CLEARANCE : undefined;
}

/** The parts of a stair with glass along `lines` (catalog cm): steps, stringers and storage door end before the glass. */
export function besideGlass(parts: readonly Part[], lines: readonly (readonly StairRailPoint[])[]): readonly Part[] {
  if (!lines.length) return parts;
  const steps = parts.filter(isStep).sort((a, b) => a.z + a.h - b.z - b.h);
  /** Edges that moved: for the pieces fixed to them. */
  const moved: { readonly step: Part; readonly n: Vec2; readonly by: number }[] = [];
  const narrower = new Map(steps.map((step) => {
    let { x, y, w, d } = step;
    for (const n of [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]) {
      const cut = cutAt(step, n, lines, steps);
      if (cut === undefined) continue;
      const by = (n.x ? step.w : step.d) / 2 - cut;
      const shift = turned(step, { x: (-n.x * by) / 2, y: (-n.y * by) / 2 });
      x += shift.x;
      y += shift.y;
      if (n.x) w -= by;
      else d -= by;
      moved.push({ step, n: turned(step, n), by });
    }
    return [step, { ...step, x, y, w, d }] as const;
  }));
  return parts.map((part) => {
    const step = narrower.get(part);
    if (step) return step;
    if (part.shape === 'cylinder') return part;
    // Steel plates under the edge of a step and the storage door in the side of the stair move along with it
    let { x, y } = part;
    for (const axis of ['x', 'y'] as const) {
      const across = axis === 'x' ? 'y' : 'x';
      const edge = moved.find(({ step: s, n }) =>
        Math.abs(n[axis]) > 0.99 && (part[axis] - s[axis]) * n[axis] > (axis === 'x' ? s.w : s.d) / 2 - 3
        && Math.abs(part[across] - s[across]) < (across === 'x' ? s.w : s.d) / 2);
      if (!edge) continue;
      if (axis === 'x') x -= edge.n.x * edge.by;
      else y -= edge.n.y * edge.by;
    }
    return x === part.x && y === part.y ? part : { ...part, x, y };
  });
}
