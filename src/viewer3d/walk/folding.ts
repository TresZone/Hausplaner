import type { Vec2 } from '../../utils/vec2';
import { type Aim, aimAtLine, aimScore, isMeant } from './aim';
import { DOOR_REACH } from './doors';
import type { Obstacle, WalkFoldable } from './physics';

/** Seconds a folding table needs to fold up or down completely, and an attic ladder with its lid and three sections. */
const FOLD_SECONDS = 1.2;
export const LADDER_SECONDS = 3.6;

/**
 * How far each folding table is folded (0 = open, 1 = folded). Tables start as stored in the plan
 * (PlacedObject.folded) and follow it when it changes (the button in the properties panel); walking and in
 * VR they can be folded for a try without changing the plan, like doors.
 */
export class FoldStates {
  private readonly tables = new Map<string, { share: number; target: number; stored: boolean; seconds?: number }>();

  /** Current fold share (0 = open, 1 = folded). */
  share(id: string): number {
    return this.tables.get(id)?.share ?? 0;
  }

  /**
   * The table's state in the plan: a new table starts there at once, a table whose stored state changed
   * folds there. Tables the player folded keep their state while the plan does not change.
   */
  sync(id: string, folded: boolean, seconds = FOLD_SECONDS): void {
    const table = this.tables.get(id);
    const target = folded ? 1 : 0;
    if (!table) this.tables.set(id, { share: target, target, stored: folded, seconds });
    else if (table.stored !== folded) {
      table.stored = folded;
      table.target = target;
    }
  }

  /** True if the table is folded or folding. */
  isFolded(id: string): boolean {
    return (this.tables.get(id)?.target ?? 0) > 0;
  }

  toggle(id: string): void {
    const table = this.tables.get(id) ?? { share: 0, target: 0, stored: false };
    table.target = table.target > 0 ? 0 : 1;
    this.tables.set(id, table);
  }

  /** True while a table is still moving. */
  get moving(): boolean {
    for (const table of this.tables.values()) if (table.share !== table.target) return true;
    return false;
  }

  /** True while something is moving that takes much longer than a table or a door (an attic ladder). */
  get slowlyMoving(): boolean {
    for (const table of this.tables.values()) if (table.share !== table.target && (table.seconds ?? 0) > 2) return true;
    return false;
  }

  /** Moves the tables towards their target; returns true if any of them moved. */
  step(dt: number): boolean {
    let moved = false;
    for (const table of this.tables.values()) {
      if (table.share === table.target) continue;
      const speed = dt / (table.seconds ?? FOLD_SECONDS);
      const delta = table.target - table.share;
      table.share = Math.abs(delta) <= speed ? table.target : table.share + Math.sign(delta) * speed;
      moved = true;
    }
    return moved;
  }
}

/**
 * The obstacles of the folding tables as they are now: a table blocks the way like an open one until it is
 * folded completely, and again as soon as it starts to open.
 */
export function foldableObstacles(foldables: readonly WalkFoldable[], states: FoldStates): Obstacle[] {
  return foldables.flatMap((table) => (states.share(table.id) >= (table.clearFrom ?? 1) ? table.folded : table.open));
}

/**
 * The folding table the player means: within reach, on the player's floor and in front of the eyes (see aim.ts),
 * measured to the front edge of the table as it is now. `yaw` is the viewing direction (0 = towards −y in the plan).
 */
export function targetFoldable(
  foldables: readonly WalkFoldable[],
  states: FoldStates,
  position: Vec2,
  feet: number,
  yaw: number,
): WalkFoldable | null {
  return aimedFoldable(foldables, states, position, feet, yaw)?.table ?? null;
}

/** The same with how exactly it is looked at. */
export function aimedFoldable(
  foldables: readonly WalkFoldable[],
  states: FoldStates,
  position: Vec2,
  feet: number,
  yaw: number,
): { readonly table: WalkFoldable; readonly aim: Aim } | null {
  let best: { table: WalkFoldable; aim: Aim } | null = null;
  for (const table of foldables) {
    const upstairs = table.upper !== undefined && Math.abs(table.upper.base - feet) <= 0.6;
    if (!upstairs && Math.abs(table.base - feet) > 1) continue;
    const [a, b] = upstairs ? table.upper!.edge : states.isFolded(table.id) ? table.foldedEdge : table.openEdge;
    const aim = aimAtLine(position, yaw, a, b);
    if (isMeant(aim, DOOR_REACH) && (!best || aimScore(aim) < aimScore(best.aim))) best = { table, aim };
  }
  return best;
}
