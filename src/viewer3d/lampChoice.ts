import * as THREE from 'three';
import type { Floor } from '../model/types';
import { type LampPosition, lampPositions, mergeNearbyLamps } from './furniture';
import { CM } from './meshBuilder';
import { isSpotLamp } from './sceneBuilder';

/**
 * Which lamps get a real light source in the realistic view. Every light with shadows is computed for every
 * pixel, so only a limited number is affordable (the quality level sets how many: on "Hoch" a whole floor, as far
 * as the graphics chip allows). A house has many more lamps than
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
export function lampKey({ floorId, elevation, lamp }: FloorLamp, shadowSize: number): string {
  const { x, y, z } = lamp.position;
  return `${shadowSize}:${floorId}:${lamp.objectId}:${elevation.toFixed(2)}:${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}:${lamp.intensity}:${lamp.beam ?? ''}`;
}

/** Identifies a choice: nothing needs to change while this stays the same. */
export function lampChoiceKey(chosen: readonly FloorLamp[], shadowSize: number): string {
  return chosen.map((entry) => lampKey(entry, shadowSize)).join(';');
}
