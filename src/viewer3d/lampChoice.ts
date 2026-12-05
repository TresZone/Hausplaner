import * as THREE from 'three';
import type { Floor } from '../model/types';
import { type LampPosition, lampPositions, mergeNearbyLamps } from './furniture';
import { CM } from './meshBuilder';

/**
 * Which lamps get a real light source in the realistic view. Every light with shadows is computed for every
 * pixel, so only a few are affordable (the quality level sets how many). A house has many more lamps than
 * that, so the lamps nearest to where you look or stand get the lights – on your own floor first. Walking
 * through the house, the lights move along with you; the other lamps still glow, they just light nothing.
 */

/** A lamp (pendants close together already merged into one light) and the floor it is on. */
export interface FloorLamp {
  readonly floorId: string;
  /** Height of the floor above the ground (m); the lamp's position is relative to it. */
  readonly elevation: number;
  readonly lamp: LampPosition;
}

/** Lit lamps of these floors, merged per floor like the lights they become. */
export function floorLamps(floors: readonly Floor[]): FloorLamp[] {
  return floors.flatMap((floor) =>
    mergeNearbyLamps(lampPositions(floor.objects).filter((lamp) => lamp.intensity > 0)).map((lamp) => ({
      floorId: floor.id,
      elevation: floor.elevation * CM,
      lamp,
    })),
  );
}

/** Extra distance (m) for a lamp on another floor than the viewer: the ceiling in between blocks its light. */
export const OTHER_FLOOR_PENALTY = 8;

/** How far (m) the viewer may move before the choice is made again (moving lights cost a shadow update). */
export const LAMP_CHOICE_STEP = 1.5;

/** The floor at a height (m above ground): the highest one whose floor is at most a little above it. */
export function floorAtHeight(floors: readonly Floor[], height: number): Floor | undefined {
  const sorted = [...floors].sort((a, b) => a.elevation - b.elevation);
  let result = sorted[0];
  for (const floor of sorted) if (floor.elevation * CM <= height + 0.3) result = floor;
  return result;
}

/**
 * The `budget` lamps nearest to `focus` (world m), lamps on the focus floor first. Stable: lamps at the same
 * distance keep their order in the plan.
 */
export function chooseLamps(lamps: readonly FloorLamp[], focus: THREE.Vector3, focusFloorId: string | undefined, budget: number): FloorLamp[] {
  if (budget <= 0) return [];
  if (lamps.length <= budget) return [...lamps];
  const score = (entry: FloorLamp) => {
    const horizontal = Math.hypot(entry.lamp.position.x - focus.x, entry.lamp.position.z - focus.z);
    return horizontal + (focusFloorId !== undefined && entry.floorId !== focusFloorId ? OTHER_FLOOR_PENALTY : 0);
  };
  return lamps
    .map((entry, index) => ({ entry, index, score: score(entry) }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, budget)
    .sort((a, b) => a.index - b.index)
    .map(({ entry }) => entry);
}

/** Identifies a choice: the lights only need to be built again when this changes. */
export function lampChoiceKey(chosen: readonly FloorLamp[], shadowSize: number): string {
  const lamps = chosen.map(({ floorId, elevation, lamp }) => {
    const { x, y, z } = lamp.position;
    return `${floorId}:${lamp.objectId}:${elevation.toFixed(2)}:${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}:${lamp.intensity}:${lamp.beam ?? ''}`;
  });
  return `${shadowSize}|${lamps.join(';')}`;
}
