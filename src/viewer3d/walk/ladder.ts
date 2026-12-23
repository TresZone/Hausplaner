import { ladderAngle } from '../../catalog/items/atticLadder';
import { localToPlan, objectSize } from '../../catalog/placement';
import type { Floor, PlacedObject } from '../../model/types';
import { pointInPolygon } from '../../utils/geometry';
import type { Vec2 } from '../../utils/vec2';
import type { FoldStates } from './folding';
import { type BodyState, type GroundHeight, type MoveInput, type Obstacle, PLAYER, isFree, stepBody } from './physics';

/**
 * Climbing an attic ladder (catalog/items/atticLadder.ts). It is far too steep for the step physics: whoever walks
 * against its foot is on the ladder and moves up and down along it, until they step off over the back edge of the
 * hatch or at the bottom. While it is folded the hatch is closed and one can walk over it upstairs.
 */
export interface WalkLadder {
  /** Id of the object, as in FoldStates. */
  readonly id: string;
  /** Middle of the edge the ladder hangs at (plan m). */
  readonly hinge: Vec2;
  /** Unit vector from there towards the foot. */
  readonly out: Vec2;
  /** Distance from the hinge to the foot in the plan (m). */
  readonly run: number;
  readonly halfWidth: number;
  /** Height of the floor it stands on and of the floor it leads to (m). */
  readonly base: number;
  readonly upper: number;
  /** The hole in the floor above (plan m). */
  readonly hatch: readonly Vec2[];
}

/** Climbing speed: height per second (m/s). */
const CLIMB_SPEED = 1.05;
const CLIMB_FAST = 1.6;
/** Speed along the ground right in front of the foot (m/s). */
const FOOT_SPEED = 1;
/** The ladder carries while it is open at least this far (fold share). */
const USABLE = 0.03;
/** From this fold share on the lid is closed and carries. */
const CLOSED = 0.97;
/** Heights of the obstacle strips the open ladder consists of (number along the run). */
const STRIPS = 5;

/** Place and size of an attic ladder standing on `floor`; `upper` = height of the floor above (m). */
export function walkLadder(floor: Floor, object: PlacedObject, upper: number): WalkLadder {
  const { width, depth, height } = objectSize(object);
  const point = (x: number, y: number): Vec2 => {
    const plan = localToPlan(object, { x: x / object.scale.x, y: y / object.scale.y });
    return { x: plan.x / 100, y: plan.y / 100 };
  };
  const hinge = point(0, -depth / 2);
  const front = point(0, depth / 2);
  const length = Math.hypot(front.x - hinge.x, front.y - hinge.y) || 1;
  return {
    id: object.id,
    hinge,
    out: { x: (front.x - hinge.x) / length, y: (front.y - hinge.y) / length },
    run: height / Math.tan(ladderAngle(depth, height)) / 100,
    halfWidth: width / 200,
    base: floor.elevation / 100,
    upper,
    hatch: [point(-width / 2, -depth / 2), point(width / 2, -depth / 2), point(width / 2, depth / 2), point(-width / 2, depth / 2)],
  };
}

/** Distance from the hinge along the ladder (`u`) and to the side of its middle (`v`). */
function onAxis(ladder: WalkLadder, p: Vec2): { u: number; v: number } {
  const dx = p.x - ladder.hinge.x;
  const dy = p.y - ladder.hinge.y;
  return { u: dx * ladder.out.x + dy * ladder.out.y, v: -dx * ladder.out.y + dy * ladder.out.x };
}

const pointOn = (ladder: WalkLadder, u: number, v: number): Vec2 => ({
  x: ladder.hinge.x + ladder.out.x * u - ladder.out.y * v,
  y: ladder.hinge.y + ladder.out.y * u + ladder.out.x * v,
});

/** Height of the feet on the ladder: it ends at the floor above, not at the ceiling below it. */
const heightAt = (ladder: WalkLadder, u: number): number =>
  ladder.base + (ladder.upper - ladder.base) * (1 - Math.min(1, Math.max(0, u / ladder.run)));

/** What the open ladder blocks: strips along it, each as high as the ladder is there. One can walk under its top. */
export function ladderObstacles(ladder: Pick<WalkLadder, 'hinge' | 'out' | 'run' | 'halfWidth' | 'base' | 'upper'>): Obstacle[] {
  const full = { ...ladder, id: '', hatch: [] };
  const half = ladder.halfWidth - 0.08;
  return Array.from({ length: STRIPS }, (_, i) => {
    const u0 = (ladder.run * i) / STRIPS;
    const u1 = (ladder.run * (i + 1)) / STRIPS;
    return {
      polygon: [pointOn(full, u0, -half), pointOn(full, u1, -half), pointOn(full, u1, half), pointOn(full, u0, half)],
      bottom: Math.max(ladder.base, heightAt(full, u1) - 0.15),
      top: heightAt(full, u0),
    };
  });
}

/** The ladder whose steps the player is on right now (null: on the floor). */
export function ladderUnder(ladders: readonly WalkLadder[], position: Vec2, feet: number): WalkLadder | null {
  return ladders.find((ladder) => {
    const { u, v } = onAxis(ladder, position);
    return u > 0 && u < ladder.run && Math.abs(v) <= ladder.halfWidth && feet > ladder.base + 0.03 && Math.abs(feet - heightAt(ladder, u)) < 0.35;
  }) ?? null;
}

/**
 * Moves the player along a ladder they are on or step onto; null when no ladder is involved and they walk as usual.
 * `direction` is the way they want to go in the plan (length 0 … 1), `travel` how far (m, in the plan) that takes
 * them on the ladder or in front of its foot.
 */
export function climb(
  ladders: readonly WalkLadder[],
  body: BodyState,
  direction: Vec2,
  travel: (ladder: WalkLadder, onSteps: boolean) => number,
  canStand: (p: Vec2, feet: number) => boolean,
): BodyState | null {
  for (const ladder of ladders) {
    const { u, v } = onAxis(ladder, body.position);
    const outwards = direction.x * ladder.out.x + direction.y * ladder.out.y;
    const sideways = Math.abs(-direction.x * ladder.out.y + direction.y * ladder.out.x);
    const beside = Math.abs(v) <= ladder.halfWidth + 0.05;
    const onSteps = ladderUnder([ladder], body.position, body.feet) !== null;
    const below = beside && Math.abs(body.feet - ladder.base) < 0.15 && u > ladder.run * 0.85;
    // Right in front of the foot (closer than the ladder would let a walking body), or walking up to it
    const atFoot = below && ((u < ladder.run + PLAYER.radius - 1e-3 && sideways <= Math.abs(outwards) + 0.05) || (u < ladder.run + PLAYER.radius + 0.12 && outwards < -0.35));
    // Upstairs at the edge of the open hatch, going down
    const atTop = beside && Math.abs(body.feet - ladder.upper) < 0.15 && u > -0.3 && u <= 0.05 && outwards > 0.35;
    if (!onSteps && !atFoot && !atTop) continue;
    let next = u + outwards * travel(ladder, onSteps);
    // Off over the edge only where there is room to stand
    if (next <= 0 && onSteps && !canStand(pointOn(ladder, -0.05, v), ladder.upper)) next = 0.01;
    const off = next <= 0;
    // The narrow ladder draws the body to its middle
    const position = pointOn(ladder, off && onSteps ? Math.min(next, -0.02) : next, v * 0.85);
    return { position, feet: off ? ladder.upper : heightAt(ladder, next), velocityY: 0, onGround: true };
  }
  return null;
}

/** One physics step of walking, with the ladders that are open at the moment. */
export function walkStep(
  body: BodyState,
  input: MoveInput,
  obstacles: readonly Obstacle[],
  dt: number,
  ground: GroundHeight,
  ladders: readonly WalkLadder[],
): BodyState {
  const travel = (ladder: WalkLadder, onSteps: boolean) =>
    (onSteps ? ((input.run ? CLIMB_FAST : CLIMB_SPEED) * ladder.run) / (ladder.upper - ladder.base) : FOOT_SPEED) * dt;
  return (
    (ladders.length > 0 ? climb(ladders, body, input.direction, travel, (p, feet) => isFree(p, obstacles, feet)) : null) ??
    stepBody(body, input, obstacles, dt, ground)
  );
}

export const openLadders = (ladders: readonly WalkLadder[], states: FoldStates): WalkLadder[] =>
  ladders.filter((ladder) => states.share(ladder.id) <= USABLE);

/** The ground of the house, with the closed hatches as part of the floor above them. */
export function hatchGround(ground: GroundHeight, ladders: readonly WalkLadder[], states: FoldStates): GroundHeight {
  if (ladders.length === 0) return ground;
  return (p, feet) => {
    let height = ground(p, feet);
    for (const ladder of ladders) {
      if (ladder.upper <= height || ladder.upper > feet + PLAYER.stepHeight || states.share(ladder.id) < CLOSED) continue;
      if (pointInPolygon(p, ladder.hatch)) height = ladder.upper;
    }
    return height;
  };
}

/** Whether the player stands on a closed hatch: then it stays closed. */
export const standsOnHatch = (ladder: WalkLadder, position: Vec2, feet: number): boolean => {
  const { u, v } = onAxis(ladder, position);
  return feet > ladder.upper - 0.3 && feet < ladder.upper + 1.5 && u > 0 && Math.abs(v) <= ladder.halfWidth && pointInPolygon(position, ladder.hatch);
};
