import * as THREE from 'three';
import type { Sightlines } from './sightlines';

/** A door leaf, garage door, casement or folding table. */
export interface Mover {
  /** How far it has moved (any number that changes with it). */
  value(): number;
  /** Where it is now (m, in the scene); fills and returns `target`. */
  bounds(target: THREE.Box3): THREE.Box3;
}

/** A lamp with a shadow map. */
export interface LampShadow {
  readonly light: THREE.PointLight | THREE.SpotLight;
  readonly position: THREE.Vector3;
  /** How far it shines (m). */
  readonly reach: number;
  /** A shade that only opens to one side: nothing outside this cone gets its light. */
  readonly cone?: { readonly axis: THREE.Vector3; readonly angle: number } | undefined;
}

interface Entry {
  /** Something moved in its light since its shadow was last drawn. */
  stale: boolean;
  /** Its light falls on the moving part (not known yet: false). */
  seen: boolean;
  /** Next point of the moving part to look for. */
  next: number;
  /** Picture in which its shadow was last drawn. */
  drawn: number;
  distance: number;
}

/** Middle of the moving part and its corners, a little inwards. */
const POINTS = [[0, 0, 0], ...[-0.4, 0.4].flatMap((x) => [-0.4, 0.4].flatMap((y) => [-0.4, 0.4].map((z) => [x, y, z])))] as [number, number, number][];
/** Sight lines per lamp and picture. */
const CHECKS = 3;

/**
 * Lets lamp shadows follow doors, garage doors, casements and folding tables while they move. A lamp's
 * shadow map costs six pictures of the house, too much for all lamps at once. But only the one or two lamps
 * that shine on the moving part show a difference: they are drawn while it moves, in turns if there are
 * more than the budget allows. Every other lamp nearby follows once it has stopped.
 */
export class LiveLampShadows {
  private movers: { readonly mover: Mover; value: number }[] = [];
  private sight: Sightlines | null = null;
  private readonly entries = new Map<LampShadow['light'], Entry>();
  private picture = 0;
  private readonly box = new THREE.Box3();
  private readonly center = new THREE.Vector3();
  private readonly size = new THREE.Vector3();
  private readonly point = new THREE.Vector3();

  collect(movers: readonly Mover[], sight: Sightlines): void {
    this.movers = movers.map((mover) => ({ mover, value: mover.value() }));
    this.sight = sight;
    this.entries.clear();
  }

  /** Some lamps still show the state before the last movement. */
  get pending(): boolean {
    for (const entry of this.entries.values()) if (entry.stale) return true;
    return false;
  }

  /** Call once per picture; returns the lamps (at most `budget`) whose shadows must be drawn now. */
  step(moved: boolean, lamps: readonly LampShadow[], budget: number): LampShadow['light'][] {
    this.picture += 1;
    if (moved) {
      for (const entry of this.movers) {
        const value = entry.mover.value();
        if (value === entry.value) continue;
        entry.value = value;
        this.mark(entry.mover.bounds(this.box), lamps);
      }
    } else if (!this.entries.size) return [];
    const due = lamps
      .flatMap(({ light }) => {
        const entry = this.entries.get(light);
        return entry?.stale && (entry.seen || !moved) ? [{ light, entry }] : [];
      })
      .sort((a, b) => a.entry.drawn - b.entry.drawn || a.entry.distance - b.entry.distance)
      .slice(0, budget);
    for (const { entry } of due) {
      entry.stale = false;
      entry.drawn = this.picture;
    }
    // Lamps that were switched off meanwhile need no shadow anymore
    if (!moved && (!this.pending || (budget > 0 && !due.length))) this.entries.clear();
    return due.map(({ light }) => light);
  }

  /** Whether the sphere around the moving part lies outside the cone. */
  private outside(position: THREE.Vector3, { axis, angle }: NonNullable<LampShadow['cone']>): boolean {
    const radius = this.size.length() / 2;
    const away = this.point.subVectors(this.center, position);
    const distance = away.length();
    if (distance <= radius) return false;
    return away.angleTo(axis) - Math.asin(radius / distance) > angle;
  }

  private mark(box: THREE.Box3, lamps: readonly LampShadow[]): void {
    box.getCenter(this.center);
    box.getSize(this.size);
    for (const { light, position, reach, cone } of lamps) {
      const distance = box.distanceToPoint(position);
      if (distance > reach || (cone && this.outside(position, cone))) continue;
      const entry = this.entries.get(light) ?? { stale: true, seen: false, next: 0, drawn: 0, distance };
      this.entries.set(light, entry);
      entry.stale = true;
      entry.distance = distance;
      for (let i = 0; i < CHECKS && !entry.seen; i++) {
        const [x, y, z] = POINTS[entry.next]!;
        entry.next = (entry.next + 1) % POINTS.length;
        this.point.set(x, y, z).multiply(this.size).add(this.center);
        entry.seen = this.sight?.isFree(position, this.point) ?? true;
      }
    }
  }
}

/** Lamps per picture: `most` while pictures come quickly, fewer when the last one took long (`seconds`). */
export function liveLampBudget(most: number, seconds: number, picture: number): number {
  if (seconds < 1 / 48) return most;
  if (seconds < 1 / 25) return Math.min(most, 1);
  return picture % 3 === 0 ? Math.min(most, 1) : 0;
}
