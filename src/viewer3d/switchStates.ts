import { canHaveShade, shadeOf } from '../catalog/shades';
import type { Floor, Opening } from '../model/types';

/**
 * Which lamps are on and how far the shutters are down while one looks at the house. Like open doors this belongs to
 * the view: it is not saved and not undone, and switching never changes the plan.
 */

/** Steps of a dimmer: every press takes the next one. */
export const DIMMER_STEPS: readonly number[] = [1, 0.6, 0.3, 0];

/**
 * All lamps follow the general setting (view menu, or dusk) until a switch says otherwise for some of them. When the
 * general setting changes, it counts for all lamps again.
 */
export class LampStates {
  private readonly levels = new Map<string, number>();
  private usual = false;
  /** Grows with every change. */
  version = 0;

  /** The general setting: all lamps on or off. Returns true if it changed. */
  follow(on: boolean): boolean {
    if (on === this.usual) return false;
    this.usual = on;
    this.clear();
    return true;
  }

  clear(): void {
    if (this.levels.size) this.version += 1;
    this.levels.clear();
  }

  /** How bright a lamp shines compared with its setting in the plan (0 = off, 1 = as planned). */
  level(ref: string): number {
    return this.levels.get(ref) ?? (this.usual ? 1 : 0);
  }

  /** Some lamps differ from the general setting. */
  get changed(): boolean {
    return this.levels.size > 0;
  }

  /** At least one lamp was switched on although lamps are usually off now. */
  get anyExtra(): boolean {
    return !this.usual && this.levels.size > 0;
  }

  set(refs: readonly string[], level: number): void {
    const usual = this.usual ? 1 : 0;
    for (const ref of refs) {
      if (level === usual) this.levels.delete(ref);
      else this.levels.set(ref, level);
    }
    this.version += 1;
  }

  /** How the lamps would be after `set`. */
  preview(refs: readonly string[], level: number): LampStates {
    const next = new LampStates();
    next.usual = this.usual;
    for (const [ref, value] of this.levels) next.levels.set(ref, value);
    next.set(refs, level);
    return next;
  }

  anyOn(refs: readonly string[]): boolean {
    return refs.some((ref) => this.level(ref) > 0);
  }

  /** A press on a switch: is one of its lamps on, all go off; otherwise all go on. */
  toggle(refs: readonly string[]): void {
    this.set(refs, this.anyOn(refs) ? 0 : 1);
  }

  /** A press on a dimmer: the next lower step, after the last one full brightness again. */
  dim(refs: readonly string[]): void {
    this.set(refs, this.nextStep(refs));
  }

  nextStep(refs: readonly string[]): number {
    const level = refs.reduce((most, ref) => Math.max(most, this.level(ref)), 0);
    return DIMMER_STEPS.find((step) => step < level - 0.01) ?? DIMMER_STEPS[0]!;
  }

  /** Everything that differs, for keys of caches. */
  entries(): ReadonlyMap<string, number> {
    return this.levels;
  }
}

/** Seconds a shutter needs from fully open to fully closed. Real ones take 20: nobody wants to wait that long here. */
const SHUTTER_SECONDS = 6;

/**
 * How far each shutter or blind is lowered (0 = up, 100 = down). It starts as stored in the plan and goes where the
 * plan says when that changes; a switch moves it from there without changing the plan.
 */
export class ShadeStates {
  private readonly shades = new Map<string, { closed: number; target: number; stored: number }>();

  closed(id: string): number {
    return this.shades.get(id)?.closed ?? 0;
  }

  /** The same, but undefined for a shutter nobody told us about. */
  position(id: string): number | undefined {
    return this.shades.get(id)?.closed;
  }

  /** The position in the plan: a new shutter starts there, and one whose stored position was changed is there at once. */
  sync(id: string, stored: number): void {
    const shade = this.shades.get(id);
    if (!shade) this.shades.set(id, { closed: stored, target: stored, stored });
    else if (shade.stored !== stored) shade.stored = shade.target = shade.closed = stored;
  }

  drive(ids: readonly string[], closed: number): void {
    for (const id of ids) {
      const shade = this.shades.get(id);
      if (shade) shade.target = closed;
    }
  }

  /** Stops where they are now. */
  stop(ids: readonly string[]): void {
    for (const id of ids) {
      const shade = this.shades.get(id);
      if (shade) shade.target = shade.closed;
    }
  }

  isMoving(ids: readonly string[]): boolean {
    return ids.some((id) => {
      const shade = this.shades.get(id);
      return !!shade && shade.closed !== shade.target;
    });
  }

  /** True when all of them are as far down (100) or up (0) as they can be. */
  isAt(ids: readonly string[], closed: number): boolean {
    return ids.every((id) => this.closed(id) === closed);
  }

  get moving(): boolean {
    for (const shade of this.shades.values()) if (shade.closed !== shade.target) return true;
    return false;
  }

  /** Moves the shutters towards their target; returns true if any of them moved. */
  step(dt: number): boolean {
    let moved = false;
    const way = (dt * 100) / SHUTTER_SECONDS;
    for (const shade of this.shades.values()) {
      const delta = shade.target - shade.closed;
      if (delta === 0) continue;
      shade.closed = Math.abs(delta) <= way ? shade.target : shade.closed + Math.sign(delta) * way;
      moved = true;
    }
    return moved;
  }

  /** An opening with its shutter where it is now. */
  apply(opening: Opening): Opening {
    const shade = shadeOf(opening);
    if (!shade || !canHaveShade(opening) || !this.shades.has(opening.id)) return opening;
    const closed = this.closed(opening.id);
    return closed === shade.closed ? opening : { ...opening, shade: { ...shade, closed } };
  }

  /** Whether a shutter of this floor stands somewhere else than in the plan. */
  differs(floor: Floor): boolean {
    return floor.openings.some((opening) => this.apply(opening) !== opening);
  }
}
