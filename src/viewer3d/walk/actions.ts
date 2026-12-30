import type { PaneSide } from '../../catalog/windows';
import { AIM_ANGLE, heading } from './aim';
import type { Obstacle } from './physics';
import { type KeyAction, type Ray3, type WalkKey, keyActions, keyAt, keyInSight } from './switches';
import type { LampStates, ShadeStates } from '../switchStates';

/**
 * What somebody walking through the house can do where they stand. Often that is more than one thing: a door, the light
 * switch beside it and the shutter switch below. All of it is offered; what the view rests on comes first.
 */

/** One thing to do, as the overlay shows it. */
export interface WalkAction {
  readonly id: string;
  readonly icon: 'door' | 'window' | 'fold' | 'sofa' | 'lamp' | 'shutter';
  readonly label: string;
  /** For the buttons on touch screens. */
  readonly short: string;
}

export interface Candidate extends WalkAction {
  /** How far the view is away from it (radians); the smallest comes first. */
  readonly angle: number;
  readonly run: () => void;
}

/** More than this nobody can take in at a glance. */
export const MOST_ACTIONS = 4;
/** How far away (m) a key is reached when it is looked at, and when one only stands in front of it. */
const KEY_REACH = { aimed: 2.2, near: 1.6 };

/**
 * Order of what is offered besides the first one: always the same, so that a number keeps its meaning. Only the other
 * half of the key that comes first ("runter" next to "hoch") follows it at once.
 */
const ORDER: readonly WalkAction['icon'][] = ['lamp', 'shutter', 'window', 'door', 'fold', 'sofa'];

/** Ids of keys are "<device>#<key>:<what it does>". */
const keyOf = ({ id }: WalkAction): string => id.split(':')[0]!;

export function sortActions(candidates: readonly Candidate[]): Candidate[] {
  if (candidates.length < 2) return [...candidates];
  const first = candidates.reduce((best, entry) => (entry.angle < best.angle - 1e-6 ? entry : best));
  const sameKey = (entry: Candidate) => first.icon === 'shutter' && keyOf(entry) === keyOf(first);
  const rest = candidates.filter((entry) => entry !== first)
    .sort((a, b) => Number(sameKey(b)) - Number(sameKey(a)) || ORDER.indexOf(a.icon) - ORDER.indexOf(b.icon) || (a.id < b.id ? -1 : 1));
  return [first, ...rest].slice(0, MOST_ACTIONS);
}

export interface KeyTargets {
  readonly candidates: Candidate[];
  /** Light keys among them: the light after a press can be worked out ahead. */
  readonly keys: WalkKey[];
}

/** The keys of switches in front of somebody: the one the view rests on and those close by. */
export function targetKeys(keys: readonly WalkKey[], view: Ray3 & { readonly yaw: number }, obstacles: readonly Obstacle[], lamps: LampStates, shades: ShadeStates): KeyTargets {
  const { origin, yaw } = view;
  const near = keys.filter((key) => Math.hypot(key.center.x - origin.x, key.center.y - origin.z) < KEY_REACH.aimed && Math.abs(key.height - origin.y) < 1.6);
  if (!near.length) return { candidates: [], keys: [] };
  const hit = keyAt(near, view, KEY_REACH.aimed, obstacles);
  const forward = heading(yaw);
  const found: { key: WalkKey; angle: number; upper: boolean }[] = hit ? [{ key: hit.key, angle: -1, upper: hit.upper }] : [];
  const others = near.flatMap((key) => {
    if (key === hit?.key) return [];
    const to = { x: key.center.x - origin.x, y: key.center.y - origin.z };
    const distance = Math.hypot(to.x, to.y);
    if (distance > KEY_REACH.near) return [];
    const angle = Math.acos(Math.min(1, Math.max(-1, (forward.x * to.x + forward.y * to.y) / Math.max(distance, 1e-6))));
    if (angle > AIM_ANGLE || !keyInSight(key, origin, obstacles)) return [];
    // Switches hang lower than the eyes: looking straight ahead counts, too
    const pitch = Math.abs(Math.atan2(key.height - origin.y, distance) - Math.asin(Math.min(1, Math.max(-1, view.direction.y))));
    return [{ key, angle: Math.hypot(angle, pitch * 0.4), upper: true }];
  }).sort((a, b) => a.angle - b.angle);
  found.push(...others);
  const candidates = found.flatMap(({ key, angle, upper }) => keyActions(key, lamps, shades, upper).map((action: KeyAction, i): Candidate => ({ ...action, angle: angle + i * 1e-3 })));
  return { candidates, keys: found.map(({ key }) => key).filter((key) => key.kind !== 'shade') };
}

/** "Fenster links öffnen", "Tür schließen"; `door`: what a door is called. */
export function openingLabel(open: boolean, side: PaneSide | null, door = 'Tür'): Pick<WalkAction, 'icon' | 'label' | 'short'> {
  const verb = open ? 'schließen' : 'öffnen';
  const leaf = side === 'left' ? 'Fenster links' : side === 'right' ? 'Fenster rechts' : side ? 'Fenster' : door;
  const label = `${leaf} ${verb}`;
  return { icon: side ? 'window' : 'door', label, short: label };
}
