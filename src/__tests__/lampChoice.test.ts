import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createSampleProject } from '../model/sampleProject';
import { floorsBottomUp } from '../model/stairs';
import type { LampPosition } from '../viewer3d/furniture';
import { chooseLamps, floorAtHeight, floorLamps, lampChoiceKey, OTHER_FLOOR_PENALTY, type FloorLamp } from '../viewer3d/lampChoice';
import { QUALITY_PROFILES } from '../viewer3d/renderSettings';

const lamp = (id: string, x: number, z: number, floorId = 'eg'): FloorLamp => ({
  floorId,
  elevation: floorId === 'eg' ? 0 : 2.75,
  lamp: { objectId: id, position: new THREE.Vector3(x, 2.4, z), intensity: 1 } satisfies LampPosition,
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
    const [ground, upper] = floorsBottomUp(createSampleProject());
    expect(floorAtHeight([ground!, upper!], 1.65)?.id).toBe(ground!.id);
    expect(floorAtHeight([ground!, upper!], 2.75 + 1.65)?.id).toBe(upper!.id);
    expect(floorAtHeight([ground!, upper!], -1)?.id).toBe(ground!.id);
  });

  it('lights the rooms upstairs when you walk there (the ground floor has more lamps than the budget)', () => {
    const project = createSampleProject();
    const floors = floorsBottomUp(project);
    const [ground, upper] = floors;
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
});
