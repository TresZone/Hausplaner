import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createSampleProject } from '../model/sampleProject';
import { floorsBottomUp } from '../model/stairs';
import type { LampPosition } from '../viewer3d/furniture';
import {
  MATERIAL_TEXTURE_UNITS,
  chooseLamps,
  floorAtHeight,
  floorLamps,
  lampBudget,
  lampChoiceKey,
  OTHER_FLOOR_PENALTY,
  type FloorLamp,
} from '../viewer3d/lampChoice';
import { isSpotLamp } from '../viewer3d/sceneBuilder';
import { LOW_MEMORY_MAX_LAMPS, PHOTO_PROFILE, PHOTO_PROFILE_LOW_MEMORY, QUALITY_PROFILES } from '../viewer3d/renderSettings';

const lamp = (id: string, x: number, z: number, floorId = 'eg', beam?: number): FloorLamp => ({
  floorId,
  elevation: floorId === 'eg' ? 0 : 2.75,
  lamp: { objectId: id, position: new THREE.Vector3(x, 2.4, z), intensity: 1, ...(beam !== undefined ? { beam } : {}) } satisfies LampPosition,
});

describe('which lamps get a light', () => {
  it('lights all lamps when the budget allows it', () => {
    const lamps = [lamp('a', 0, 0), lamp('b', 9, 9)];
    expect(chooseLamps(lamps, new THREE.Vector3(), 'eg', 4)).toEqual(lamps);
    expect(chooseLamps(lamps, new THREE.Vector3(), 'eg', 0)).toEqual([]);
  });

  it('picks the lamps nearest to the viewer, on the own floor first', () => {
    const lamps = [lamp('far', 10, 0), lamp('near', 1, 0), lamp('mid', 4, 0), lamp('upstairs', 0.5, 0, 'og')];
    const ids = (focusFloor: string) => chooseLamps(lamps, new THREE.Vector3(0, 1.6, 0), focusFloor, 2).map((entry) => entry.lamp.objectId);
    expect(ids('eg')).toEqual(['near', 'mid']);
    expect(ids('og')).toEqual(['near', 'upstairs']);
    expect(OTHER_FLOOR_PENALTY).toBeGreaterThan(4);
  });

  it('finds the floor the viewer is on', () => {
    const [ground, upper] = floorsBottomUp(createSampleProject()).slice(-2);
    expect(floorAtHeight([ground!, upper!], 1.65)?.id).toBe(ground!.id);
    expect(floorAtHeight([ground!, upper!], 2.75 + 1.65)?.id).toBe(upper!.id);
    expect(floorAtHeight([ground!, upper!], -1)?.id).toBe(ground!.id);
  });

  it('lights the rooms upstairs when you walk there (the ground floor has more lamps than the budget)', () => {
    const project = createSampleProject();
    const floors = floorsBottomUp(project);
    const [, ground, upper] = floors;
    const lamps = floorLamps(floors);
    const budget = QUALITY_PROFILES.medium.maxLamps;
    expect(lamps.filter((entry) => entry.floorId === ground!.id).length).toBeGreaterThan(budget);
    // Standing in the parents' bedroom upstairs (plan 1150 / 200 cm), eyes 1.65 m above that floor
    const eye = new THREE.Vector3(11.5, 2.75 + 1.65, 2.0);
    const chosen = chooseLamps(lamps, eye, floorAtHeight(floors, eye.y)?.id, budget);
    expect(chosen).toHaveLength(budget);
    expect(chosen.every((entry) => entry.floorId === upper!.id)).toBe(true);
    const bedroomLamp = upper!.objects.find((object) => object.catalogId === 'ceiling-lamp' && object.position.x === 1150)!;
    expect(chosen.map((entry) => entry.lamp.objectId)).toContain(bedroomLamp.id);
    // In the kitchen downstairs the choice is a different one
    const kitchen = chooseLamps(lamps, new THREE.Vector3(9.5, 1.65, 2.5), ground!.id, budget);
    expect(kitchen.every((entry) => entry.floorId === ground!.id)).toBe(true);
    expect(lampChoiceKey(kitchen, 512)).not.toBe(lampChoiceKey(chosen, 512));
  });

  it('keeps the number of spots within what the graphics chip can pass on', () => {
    const lamps = [lamp('spot-near', 1, 0, 'eg', 30), lamp('spot-mid', 2, 0, 'eg', 30), lamp('ceiling', 5, 0), lamp('far', 9, 0)];
    expect(isSpotLamp(lamps[0]!.lamp)).toBe(true);
    const ids = chooseLamps(lamps, new THREE.Vector3(), 'eg', 3, 1).map((entry) => entry.lamp.objectId);
    expect(ids).toEqual(['spot-near', 'ceiling', 'far']);
  });
});

describe('how many lamps give light (wish: a whole floor on "Hoch")', () => {
  // Every lamp shadow takes one texture slot in the shader of every lit surface. Chrome, Edge and Firefox on
  // Windows allow 16 slots, some systems 32. Too many lamps and the shaders fail: the house turns black.
  const windows = { maxTextures: 16, maxVaryings: 31 };

  it('lights a whole floor of the sample house on "Hoch" where the chip allows it', () => {
    const floors = floorsBottomUp(createSampleProject()).slice(-2);
    const perFloor = floors.map((floor) => floorLamps([floor]).length);
    expect(QUALITY_PROFILES.high.maxLamps).toBeGreaterThanOrEqual(Math.max(...perFloor));
    expect(lampBudget(QUALITY_PROFILES.high.maxLamps, { maxTextures: 32, maxVaryings: 31, sunShadow: false }).lamps).toBeGreaterThanOrEqual(
      Math.max(...perFloor),
    );
  });

  it('never uses more texture slots than the chip has', () => {
    for (const sunShadow of [false, true]) {
      const budget = lampBudget(QUALITY_PROFILES.high.maxLamps, { ...windows, sunShadow });
      expect(budget.lamps + MATERIAL_TEXTURE_UNITS + (sunShadow ? 1 : 0)).toBe(16);
    }
    // At night the sun's slot goes to a lamp: 11 lamps on Windows (10 by day)
    expect(lampBudget(20, { ...windows, sunShadow: false }).lamps).toBe(11);
    expect(lampBudget(20, { ...windows, sunShadow: true }).lamps).toBe(10);
    expect(lampBudget(20, { maxTextures: 4, maxVaryings: 8, sunShadow: true })).toEqual({ lamps: 0, spots: 0 });
  });

  it('keeps the lower levels, phones and the phone photo as they were', () => {
    expect(lampBudget(QUALITY_PROFILES.low.maxLamps, { ...windows, sunShadow: true }).lamps).toBe(3);
    expect(lampBudget(QUALITY_PROFILES.medium.maxLamps, { ...windows, sunShadow: true }).lamps).toBe(4);
    expect(LOW_MEMORY_MAX_LAMPS).toBe(6);
    expect(PHOTO_PROFILE_LOW_MEMORY.maxLamps).toBe(LOW_MEMORY_MAX_LAMPS);
    expect(PHOTO_PROFILE.maxLamps).toBe(QUALITY_PROFILES.high.maxLamps);
  });
});
