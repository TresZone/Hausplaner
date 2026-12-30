import { mountedLights } from './accentLines';
import * as THREE from 'three';
import { pointInPolygon } from '../utils/geometry';
import type { Floor } from '../model/types';
import { type LampPosition, lampPositions, mergeNearbyLamps } from './furniture';
import { CM } from './meshBuilder';
import { isSpotLamp } from './sceneBuilder';

// The split editor follows the camera. In presentation the light field covers
// every fixture and only supplemental shadow maps have a finite budget.

/** A lamp (pendants close together already merged into one light) and the floor it is on. */
export interface FloorLamp {
  readonly floorId: string;
  /** Height of the floor above the ground (m); the lamp's position is relative to it. */
  readonly elevation: number;
  readonly lamp: LampPosition;
  readonly outside?: boolean;
}

export function floorLamps(floors: readonly Floor[], merge = true): FloorLamp[] {
  return floors.flatMap((floor) => {
    const sources = lampPositions(mountedLights(floor).objects).filter((lamp) => lamp.intensity > 0);
    return (merge ? mergeNearbyLamps(sources) : sources).map((lamp) => ({
      floorId: floor.id, elevation: floor.elevation * CM, lamp,
      ...(!merge && !floor.rooms.some(r => pointInPolygon({ x: lamp.position.x / CM, y: lamp.position.z / CM }, r.polygon))
        ? { outside: true } : {}),
    }));
  });
}

/** Prefer concentrated task lights. No changing light or shadow when crossing
 * a room, teleporting or going upstairs. Stable ties follow plan order. */
export function fixedShadows(lamps: readonly FloorLamp[], budget: LampBudget): FloorLamp[] {
  const score = ({ lamp, outside }: FloorLamp) => (outside ? 500 : 0) + lamp.intensity * (isSpotLamp(lamp) ? 120 / Math.max(1, lamp.beam!) : 1);
  // Keep all distributed samples instead of collapsing a strip to a spot.
  const sorted = lamps.filter((entry) => !entry.lamp.linear || entry.outside).sort((a, b) => score(b) - score(a));
  const chosen = new Set<FloorLamp>();
  const take = (limit: LampBudget, candidates: readonly FloorLamp[]) => {
    for (const entry of candidates) {
      const spots = [...chosen].filter((other) => isSpotLamp(other.lamp)).length;
      if (chosen.size >= limit.lamps) break;
      if (!chosen.has(entry) && !(isSpotLamp(entry.lamp) && spots >= limit.spots)) chosen.add(entry);
    }
  };
  // Lamps outside go first, but a lit entrance and garden leave half of the slots to the rooms while those need them
  take({ lamps: Math.ceil(budget.lamps / 2), spots: Math.ceil(budget.spots / 2) }, sorted.filter((entry) => entry.outside));
  take(budget, sorted.filter((entry) => !entry.outside));
  take(budget, sorted);
  return [...chosen];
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
 * What the graphics chip allows. Every lamp shadow is one texture slot in the shader of every lit surface,
 * and a browser gives a shader only a fixed number of slots (16 in Chrome, Edge and Firefox on Windows and
 * on Macs, sometimes 32). With more lamps than that the shaders no longer compile and the house turns black.
 */
export interface LampLimits {
  /** Texture slots per shader (WebGL MAX_TEXTURE_IMAGE_UNITS). */
  readonly maxTextures: number;
  /** Values passed from the vertex to the pixel shader (WebGL MAX_VARYING_VECTORS); every spot shadow needs one. */
  readonly maxVaryings: number;
  /** The sun casts a shadow (daytime): its shadow map takes one slot too. */
  readonly sunShadow: boolean;
}

/**
 * Texture slots a lit surface uses besides the lamp shadows: colour, bumps and roughness of the generated
 * textures, the environment reflection and three.js's lookup table for reflections (measured in the browser:
 * the busiest shader of the realistic view has exactly these five plus the shadow maps).
 */
export const MATERIAL_TEXTURE_UNITS = 5;
/** Vertex-to-pixel values a lit surface uses besides the spot shadows (normals, positions, texture coordinates). */
export const MATERIAL_VARYINGS = 14;

export interface LampBudget {
  /** Lamps that get a light with shadows. */
  readonly lamps: number;
  /** Of these, at most this many may be spots (narrow shades). */
  readonly spots: number;
}

/** How many lamps may give light: what the quality level asks for, but never more than the chip allows. */
export function lampBudget(maxLamps: number, limits: LampLimits): LampBudget {
  const slots = limits.maxTextures - MATERIAL_TEXTURE_UNITS - (limits.sunShadow ? 1 : 0);
  const lamps = Math.max(0, Math.min(maxLamps, slots));
  const spots = Math.max(0, Math.min(lamps, limits.maxVaryings - MATERIAL_VARYINGS));
  return { lamps, spots };
}

/**
 * The `budget` lamps nearest to `focus` (world m), lamps on the focus floor first, with at most `maxSpots`
 * spots among them. Stable: lamps at the same distance keep their order in the plan.
 */
export function chooseLamps(
  lamps: readonly FloorLamp[],
  focus: THREE.Vector3,
  focusFloorId: string | undefined,
  budget: number,
  maxSpots = budget,
): FloorLamp[] {
  if (budget <= 0) return [];
  const spotCount = lamps.filter((entry) => isSpotLamp(entry.lamp)).length;
  if (lamps.length <= budget && spotCount <= maxSpots) return [...lamps];
  const score = (entry: FloorLamp) => {
    const horizontal = Math.hypot(entry.lamp.position.x - focus.x, entry.lamp.position.z - focus.z);
    return horizontal + (focusFloorId !== undefined && entry.floorId !== focusFloorId ? OTHER_FLOOR_PENALTY : 0);
  };
  const chosen: Array<{ entry: FloorLamp; index: number }> = [];
  let spots = 0;
  const ranked = lamps.map((entry, index) => ({ entry, index, score: score(entry) })).sort((a, b) => a.score - b.score || a.index - b.index);
  for (const candidate of ranked) {
    if (chosen.length >= budget) break;
    if (isSpotLamp(candidate.entry.lamp)) {
      if (spots >= maxSpots) continue;
      spots += 1;
    }
    chosen.push(candidate);
  }
  return chosen.sort((a, b) => a.index - b.index).map(({ entry }) => entry);
}

/** Identifies the light of one chosen lamp: it is only built again when this changes. */
export function lampKey({ floorId, elevation, lamp, outside }: FloorLamp, shadowSize: number): string {
  const { x, y, z } = lamp.position;
  return `${shadowSize}:${floorId}:${lamp.objectId}:${elevation.toFixed(2)}:${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}:${lamp.intensity}:${lamp.beam ?? ''}${lamp.upward ? 'up' : ''}${outside ? 'ext' : ''}`;
}

/** Identifies a choice: nothing needs to change while this stays the same. */
export function lampChoiceKey(chosen: readonly FloorLamp[], shadowSize: number): string {
  return chosen.map((entry) => lampKey(entry, shadowSize)).join(';');
}

/**
 * How many of the chosen lamps are point lights and how many spots. three.js builds its shader programs for
 * a fixed number of each kind: when the mix changes, every lit surface is compiled again, which shows as a
 * stutter (in VR as a loading screen). So the mix is fixed for the whole house – split like the house's own
 * lamps – and following the viewer only moves lights, never changes how many of each there are.
 */
export interface LampSlots {
  readonly points: number;
  readonly spots: number;
}

export function lampSlots(lamps: readonly FloorLamp[], budget: LampBudget): LampSlots {
  const spotTotal = lamps.filter((entry) => isSpotLamp(entry.lamp)).length;
  const pointTotal = lamps.length - spotTotal;
  const total = Math.min(budget.lamps, lamps.length);
  if (total === 0) return { points: 0, spots: 0 };
  const spotLimit = Math.min(budget.spots, spotTotal, total);
  let spots = Math.min(spotLimit, Math.round((total * spotTotal) / lamps.length));
  // A house with spots gets at least one, so a kitchen with only spots is never dark
  if (spots === 0 && spotLimit > 0) spots = 1;
  const points = Math.min(pointTotal, total - spots);
  // Too few point lamps to fill their share: the rest go to spots (as far as allowed)
  spots = Math.min(spotLimit, total - points);
  return { points, spots };
}

/**
 * The `slots.points` point lamps and `slots.spots` spot lamps nearest to `focus` (world m), lamps on the
 * focus floor first. Returned in plan order. Always the same number of each kind (as far as the house has them).
 */
export function chooseLampSlots(
  lamps: readonly FloorLamp[],
  focus: THREE.Vector3,
  focusFloorId: string | undefined,
  slots: LampSlots,
): FloorLamp[] {
  const score = (entry: FloorLamp) => {
    const horizontal = Math.hypot(entry.lamp.position.x - focus.x, entry.lamp.position.z - focus.z);
    return horizontal + (focusFloorId !== undefined && entry.floorId !== focusFloorId ? OTHER_FLOOR_PENALTY : 0);
  };
  const ranked = lamps.map((entry, index) => ({ entry, index, score: score(entry) })).sort((a, b) => a.score - b.score || a.index - b.index);
  const chosen: Array<{ entry: FloorLamp; index: number }> = [];
  let points = 0;
  let spots = 0;
  for (const candidate of ranked) {
    if (isSpotLamp(candidate.entry.lamp)) {
      if (spots >= slots.spots) continue;
      spots += 1;
    } else {
      if (points >= slots.points) continue;
      points += 1;
    }
    chosen.push(candidate);
  }
  return chosen.sort((a, b) => a.index - b.index).map(({ entry }) => entry);
}

/** Identifies the kinds of lights (and their shadow size) the shader programs were built for. */
export function lampSlotsKey(slots: LampSlots, shadowSize: number): string {
  return `${slots.points}:${slots.spots}:${shadowSize}`;
}
