import { describe, expect, it } from 'vitest';
import { createSampleProject } from '../model/sampleProject';
import { floorSwitchLamps, floorSwitchShades } from '../model/switches';
import { LiveField, fieldPanels, floorNow } from '../viewer3d/liveField';
import { type Field, bakeInSteps, bakeLight } from '../viewer3d/roomLight';
import { LampStates, ShadeStates } from '../viewer3d/switchStates';

const project = createSampleProject();
const ground = project.floors.find((floor) => floor.elevation === 0)!;
const SIZE = 48;

function liveGround(shadowIds: readonly string[] = []) {
  const baked = bakeLight(ground, SIZE, shadowIds);
  const shown = { field: baked, writes: 0 };
  // On slow devices baking a room takes many pictures
  const slowly: typeof bakeInSteps = function* (...args) {
    for (let i = 0; i < 1000; i++) yield;
    return yield* bakeInSteps(...args);
  };
  const field = new LiveField(slowly, (_storey, next) => {
    shown.field = next;
    shown.writes += 1;
  });
  field.prepare([ground], [baked], shadowIds);
  const lamps = new LampStates();
  const shades = new ShadeStates();
  for (const opening of ground.openings) if (opening.shade) shades.sync(opening.id, opening.shade.closed);
  return { baked, field, lamps, shades, shown };
}

/** Largest difference of any panel. */
function difference(a: Field, b: Field): number {
  const [first, second] = [fieldPanels(a), fieldPanels(b)];
  return first.reduce((most, panel, k) => panel.reduce((m, value, i) => Math.max(m, Math.abs(value - second[k]![i]!)), most), 0);
}

describe('light of a room after a switch was pressed', () => {
  it('is the same as after baking the whole storey', () => {
    const { baked, field, lamps, shades, shown } = liveGround();
    lamps.follow(true);
    const ceiling = floorSwitchLamps(ground).filter((entry) => entry.group === 'main');
    lamps.set([ceiling[0]!.ref], 0);
    lamps.set([ceiling[1]!.ref], 0.3);
    field.follow({ lamps, shades, lampsOn: true });
    field.finish();
    expect(difference(shown.field, bakeLight(floorNow(ground, (ref) => lamps.level(ref)), SIZE))).toBe(0);
    expect(difference(shown.field, baked)).toBeGreaterThan(10);
    // Back to the general setting: at once, exactly as before
    lamps.clear();
    expect(field.follow({ lamps, shades, lampsOn: true })).toBe(true);
    expect(field.pending).toBe(false);
    expect(difference(shown.field, baked)).toBe(0);
  });

  it('goes dark, but for a fire, without baking', () => {
    const { field, lamps, shades, shown } = liveGround();
    lamps.follow(true);
    lamps.set(floorSwitchLamps(ground).map((lamp) => lamp.ref), 0);
    field.follow({ lamps, shades, lampsOn: true });
    // Only the fire in the stove of the living room still needs some work
    field.finish();
    expect(difference(shown.field, bakeLight(floorNow(ground, () => 0), SIZE))).toBe(0);
    const hall = ground.rooms.find((room) => room.name === 'Diele')!;
    lamps.clear();
    field.follow({ lamps, shades, lampsOn: true });
    lamps.set(floorSwitchLamps(ground).filter((lamp) => lamp.roomId === hall.id).map((lamp) => lamp.ref), 0);
    expect(field.follow({ lamps, shades, lampsOn: true })).toBe(true);
    expect(field.pending).toBe(false);
  });

  it('comes from the field alone by day, also for lamps with a shadow of their own at night', () => {
    const lamp = floorSwitchLamps(ground).find((entry) => entry.group === 'main')!;
    const { field, lamps, shades, shown } = liveGround([lamp.ref]);
    lamps.set([lamp.ref], 1);
    field.follow({ lamps, shades, lampsOn: false });
    field.finish();
    expect(difference(shown.field, bakeLight(floorNow(ground, (ref) => lamps.level(ref), undefined, false), SIZE))).toBe(0);
  });

  it('is prepared while one looks at the switch', () => {
    const { field, lamps, shades, shown } = liveGround();
    lamps.follow(true);
    const lamp = floorSwitchLamps(ground).find((entry) => entry.group === 'main')!;
    const pressed = new LampStates();
    pressed.follow(true);
    pressed.set([lamp.ref], 0);
    field.expect({ lamps: pressed, shades, lampsOn: true });
    field.finish();
    expect(shown.writes).toBe(0);
    lamps.set([lamp.ref], 0);
    expect(field.follow({ lamps, shades, lampsOn: true })).toBe(true);
    expect(field.pending).toBe(false);
  });

  it('shows up although the switch was pressed while its light was still being prepared', () => {
    const { baked, field, lamps, shades, shown } = liveGround();
    lamps.follow(true);
    const lamp = floorSwitchLamps(ground).find((entry) => entry.name === 'Pendelleuchte 1')!;
    field.expect({ lamps: lamps.preview([lamp.ref], 0), shades, lampsOn: true });
    field.work(0.001);
    expect(field.pending).toBe(true);
    lamps.set([lamp.ref], 0);
    field.follow({ lamps, shades, lampsOn: true });
    field.finish();
    expect(difference(shown.field, baked)).toBeGreaterThan(10);
    expect(difference(shown.field, bakeLight(floorNow(ground, (ref) => lamps.level(ref)), SIZE))).toBe(0);
  });

  it('gets dark behind a lowered shutter while the lamps stay as they are', () => {
    const { field, lamps, shades, shown } = liveGround();
    const all = floorSwitchShades(ground).map((shade) => shade.id);
    expect(all.length).toBeGreaterThan(0);
    shades.drive(all, 100);
    while (shades.step(0.1)) { /* until they are down */ }
    field.follow({ lamps, shades, lampsOn: false });
    field.finish();
    expect(difference(shown.field, bakeLight(floorNow(ground, () => 1, shades), SIZE))).toBe(0);
  });
});
