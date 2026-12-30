import { objectItem } from '../../catalog/objectItem';
import { localToPlan } from '../../catalog/placement';
import type { DeviceKey } from '../../catalog/types';
import { type SwitchLamp, keyLamps, keyShades, lightsOf, switchRoom } from '../../model/switches';
import type { Id, Project } from '../../model/types';
import type { Vec2 } from '../../utils/vec2';
import type { LampStates, ShadeStates } from '../switchStates';
import type { Obstacle } from './physics';

/**
 * Pressing the switches of the house while walking and in VR. A key is small, so it is hit exactly by the view or the
 * ray of a controller; what is meant when somebody merely stands in front of it is decided in actions.ts.
 */

/** One key of a switch on a wall (m, absolute heights). */
export interface WalkKey {
  readonly id: string;
  readonly kind: DeviceKey['kind'];
  /** Middle of the key in the plan and its height. */
  readonly center: Vec2;
  readonly height: number;
  /** Along the wall (from the left to the right of somebody looking at it) and out of the wall. */
  readonly right: Vec2;
  readonly normal: Vec2;
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** What it operates, as light switches call the lamps, and the ids of the openings with the shutters. */
  readonly lamps: readonly string[];
  readonly shades: readonly string[];
  /** "Deckenlicht", "Alle Lichter", "Stehlampe" … */
  readonly name: string;
}

export interface Ray3 {
  readonly origin: { readonly x: number; readonly y: number; readonly z: number };
  readonly direction: { readonly x: number; readonly y: number; readonly z: number };
}

const LIGHT_NAMES = { all: 'Licht', main: 'Deckenlicht', accent: 'Stimmungslicht', house: 'Alle Lichter' } as const;

/** Lamps chosen one by one: named after the place they light, unless that is the room one stands in. */
function ownName(project: Project, lamps: readonly SwitchLamp[], roomId: Id | null): string {
  const places = new Set(lamps.map((lamp) => lamp.roomId));
  const [place] = places;
  if (places.size === 1 && place !== roomId) {
    if (place === null) return 'Außenlicht';
    const room = project.floors.flatMap((floor) => floor.rooms).find((entry) => entry.id === place);
    if (room) return `Licht ${room.name}`;
  }
  if (lamps.length === 1) return lamps[0]!.name.replace(': indirektes Licht', ' (indirekt)');
  // "Pendelleuchte 1" and "Pendelleuchte 2": "Pendelleuchten"
  const kinds = new Set(lamps.map((lamp) => lamp.name.replace(/ \d+$/, '')));
  const [kind] = kinds;
  return kinds.size === 1 && /(leuchte|lampe)$/i.test(kind!) ? `${kind}n` : 'Licht';
}

/** Every key of the house. */
export function buildKeys(project: Project): WalkKey[] {
  return project.floors.flatMap((floor) => floor.objects.flatMap((object) => {
    const keys = objectItem(object).device?.keys ?? [];
    if (!keys.length) return [];
    const angle = (object.rotation * Math.PI) / 180;
    // The front of furniture looks towards +y of its own axes. Seen from there, +x is on the right-hand side
    const right = { x: Math.cos(angle), y: Math.sin(angle) };
    const normal = { x: -Math.sin(angle), y: Math.cos(angle) };
    return keys.map((key, index): WalkKey => {
      const center = localToPlan(object, { x: key.x, y: 0 });
      const lamps = keyLamps(project, floor, object, index);
      const shades = keyShades(project, floor, object, index);
      const lights = lightsOf(object, index, key);
      const raffstores = shades.every((shade) => shade.name.startsWith('Raffstore'));
      const shadeName = shades.length === 1 ? (raffstores ? 'Raffstore' : 'Rollladen') : raffstores ? 'Raffstores' : 'Rollläden';
      const lightName = typeof lights === 'string' ? LIGHT_NAMES[lights] : ownName(project, lamps, switchRoom(floor, object)?.id ?? null);
      return {
        id: `${object.id}#${index}`,
        kind: key.kind,
        center: { x: center.x / 100, y: center.y / 100 },
        height: (floor.elevation + object.elevation + key.z * object.scale.z) / 100,
        right, normal,
        halfWidth: (key.w * object.scale.x) / 200,
        halfHeight: (key.h * object.scale.z) / 200,
        lamps: lamps.map((lamp) => lamp.ref),
        shades: shades.map((shade) => shade.id),
        name: key.kind === 'shade' ? shadeName : lightName,
      };
    });
  }));
}

/** A wall, a cupboard or a door leaf stands between two points of the house. */
function blocked(from: Ray3['origin'], to: Ray3['origin'], obstacles: readonly Obstacle[]): boolean {
  const delta = { x: to.x - from.x, y: to.z - from.z };
  return obstacles.some(({ polygon, bottom, top }) => {
    // Stretch of the way inside the (convex) footprint
    let [enter, leave] = [0, 1];
    let area = 0;
    polygon.forEach((p, i) => { const q = polygon[(i + 1) % polygon.length]!; area += p.x * q.y - q.x * p.y; });
    const turn = area > 0 ? 1 : -1;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i]!, b = polygon[(i + 1) % polygon.length]!;
      const inward = { x: -(b.y - a.y) * turn, y: (b.x - a.x) * turn };
      const start = inward.x * (from.x - a.x) + inward.y * (from.z - a.y);
      const slope = inward.x * delta.x + inward.y * delta.y;
      if (Math.abs(slope) < 1e-12) {
        if (start < 0) return false;
        continue;
      }
      const t = -start / slope;
      if (slope > 0) enter = Math.max(enter, t);
      else leave = Math.min(leave, t);
      if (enter >= leave) return false;
    }
    const heights = [enter, leave].map((t) => from.y + (to.y - from.y) * t);
    return Math.min(...heights) < top && Math.max(...heights) > bottom;
  });
}

/** Whether the key can be seen and reached from `eye`: from the front, with nothing in between. */
export function keyInSight(key: WalkKey, eye: Ray3['origin'], obstacles: readonly Obstacle[]): boolean {
  const out = (eye.x - key.center.x) * key.normal.x + (eye.z - key.center.y) * key.normal.y;
  if (out < 0.02) return false;
  // Seen end: a little in front of the key, which itself sits on the wall
  const end = { x: key.center.x + key.normal.x * 0.04, y: key.height, z: key.center.y + key.normal.y * 0.04 };
  return !blocked(eye, end, obstacles);
}

/** Somebody pointing at a switch rarely hits its very middle (radians, and at least so many meters). */
const AIM_TOLERANCE = { angle: 0.02, least: 0.012 };

/** The key a ray hits within `reach` (m), and whether it hit the upper half. */
export function keyAt(keys: readonly WalkKey[], { origin, direction }: Ray3, reach: number, obstacles: readonly Obstacle[]): { key: WalkKey; distance: number; upper: boolean } | null {
  let best: { key: WalkKey; distance: number; upper: boolean; miss: number } | null = null;
  for (const key of keys) {
    const slope = direction.x * key.normal.x + direction.z * key.normal.y;
    if (slope > -0.05) continue;
    const distance = ((key.center.x - origin.x) * key.normal.x + (key.center.y - origin.z) * key.normal.y) / slope;
    if (distance <= 0 || distance > reach) continue;
    const x = (origin.x + direction.x * distance - key.center.x) * key.right.x + (origin.z + direction.z * distance - key.center.y) * key.right.y;
    const y = origin.y + direction.y * distance - key.height;
    const miss = Math.max(0, Math.abs(x) - key.halfWidth, Math.abs(y) - key.halfHeight);
    if (miss > Math.max(AIM_TOLERANCE.least, distance * AIM_TOLERANCE.angle)) continue;
    // The key under the ray wins over a neighbour that is only just missed
    if (best && (miss > best.miss + 1e-9 || (miss > best.miss - 1e-9 && distance >= best.distance))) continue;
    if (!keyInSight(key, origin, obstacles)) continue;
    best = { key, distance, upper: y >= 0, miss };
  }
  return best;
}

/** Something a key can do now. */
export interface KeyAction {
  readonly id: string;
  readonly icon: 'lamp' | 'shutter';
  /** Whole sentence and the short form for a button. */
  readonly label: string;
  readonly short: string;
  readonly run: () => void;
}

/** What pressing the key does now. A shutter key has two halves: the one that is hit (`upper`) comes first. */
export function keyActions(key: WalkKey, lamps: LampStates, shades: ShadeStates, upper = true): KeyAction[] {
  const { id, name } = key;
  if (key.kind === 'shade') {
    if (!key.shades.length) return [];
    const act = (suffix: string, label: string, run: () => void): KeyAction => ({ id: `${id}:${suffix}`, icon: 'shutter', label, short: label, run });
    if (shades.isMoving(key.shades)) return [act('stop', `${name} anhalten`, () => shades.stop(key.shades))];
    const up = act('lift', `${name} hoch`, () => shades.drive(key.shades, 0));
    const down = act('lower', `${name} runter`, () => shades.drive(key.shades, 100));
    return [
      ...(shades.isAt(key.shades, 0) ? [] : [{ first: upper, action: up }]),
      ...(shades.isAt(key.shades, 100) ? [] : [{ first: !upper, action: down }]),
    ].sort((a, b) => Number(b.first) - Number(a.first)).map(({ action }) => action);
  }
  if (!key.lamps.length) return [];
  const level = lightAfter(key, lamps)!;
  const label = level === 0 ? `${name} aus` : level === 1 ? `${name} an` : `${name} auf ${Math.round(level * 100)} %`;
  return [{ id: `${id}:light`, icon: 'lamp', label, short: label, run: () => lamps.set(key.lamps, level) }];
}

/** How bright the lamps of a light key are after the next press (null: no light key). */
export function lightAfter(key: WalkKey, lamps: LampStates): number | null {
  if (key.kind === 'shade' || !key.lamps.length) return null;
  if (key.kind === 'dimmer') return lamps.nextStep(key.lamps);
  return lamps.anyOn(key.lamps) ? 0 : 1;
}
