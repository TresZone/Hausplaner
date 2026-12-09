import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { LampPosition } from '../viewer3d/furniture';
import { type FloorLamp, chooseLampSlots, lampSlots, lampSlotsKey } from '../viewer3d/lampChoice';
import { isSpotLamp } from '../viewer3d/sceneBuilder';
import { MAX_XR_STEP, XRFrameClock, nearestDisplayInterval } from '../viewer3d/xr/frameClock';
import { VR_MAX_LAMPS_PC, VR_PAUSE_HINT_MS, VR_STUCK_END_MS, vrStall } from '../viewer3d/xr/vrSupport';
import { VR_INFO_IDLE, sameVRInfo } from '../viewer3d/xr/vrLoading';

const lamp = (id: string, x: number, beam?: number): FloorLamp => ({
  floorId: 'eg',
  elevation: 0,
  lamp: { objectId: id, position: new THREE.Vector3(x, 2.4, 0), intensity: 1, beam } as LampPosition,
});

describe('VR frame clock (smooth walking)', () => {
  it('moves by whole display intervals even when the browser calls at uneven times', () => {
    const clock = new XRFrameClock();
    const interval = 1000 / 90;
    // Frame times as the browser reports them: on average 90 per second, but up to ±2 ms off
    const jitter = [0, 1.8, -1.5, 2, -2, 0.5, -0.7, 1.2, -1.9, 0.3];
    const steps: number[] = [];
    for (let frame = 0; frame < 60; frame += 1) steps.push(clock.step(1000 + frame * interval + jitter[frame % jitter.length]!));
    expect(steps[0]).toBe(0);
    expect(clock.displayInterval).toBeCloseTo(interval, 6);
    // After a few frames to learn the rhythm, every step is exactly one interval
    for (const step of steps.slice(5)) expect(step).toBeCloseTo(interval / 1000, 9);
  });

  it('counts a dropped frame as two intervals and limits long pauses', () => {
    const clock = new XRFrameClock();
    const interval = 1000 / 72;
    let time = 0;
    for (let frame = 0; frame < 20; frame += 1) clock.step((time += interval));
    expect(clock.step((time += 2 * interval + 1))).toBeCloseTo((2 * interval) / 1000, 9);
    expect(clock.step((time += interval))).toBeCloseTo(interval / 1000, 9);
    // The headset slept for a minute: no jump
    expect(clock.step((time += 60000))).toBe(MAX_XR_STEP);
    clock.reset();
    expect(clock.step(5)).toBe(0);
  });

  it('recognises the usual headset rates only', () => {
    expect(nearestDisplayInterval(1000 / 120 + 0.3)).toBeCloseTo(1000 / 120, 9);
    expect(nearestDisplayInterval(1000 / 90)).toBeCloseTo(1000 / 90, 9);
    expect(nearestDisplayInterval(30)).toBeNull();
  });
});

describe('VR lamps follow without new shader programs', () => {
  const lamps = [
    lamp('p1', 0),
    lamp('p2', 2),
    lamp('s1', 3, 30),
    lamp('p3', 10),
    lamp('p4', 12),
    lamp('s2', 13, 30),
    lamp('s3', 14, 30),
    lamp('p5', 20),
  ];
  const kinds = (chosen: FloorLamp[]) => ({
    points: chosen.filter((entry) => !isSpotLamp(entry.lamp)).length,
    spots: chosen.filter((entry) => isSpotLamp(entry.lamp)).length,
  });

  it('splits the lights between ceiling lamps and spots like the house does', () => {
    expect(lampSlots(lamps, { lamps: 4, spots: 4 })).toEqual({ points: 2, spots: 2 });
    expect(lampSlots(lamps, { lamps: 4, spots: 1 })).toEqual({ points: 3, spots: 1 });
    expect(lampSlots(lamps, { lamps: 4, spots: 0 })).toEqual({ points: 4, spots: 0 });
    // Enough budget for every lamp: all of them
    expect(lampSlots(lamps, { lamps: 20, spots: 20 })).toEqual({ points: 5, spots: 3 });
    // Only spots in the house: all slots go to spots (as many as allowed)
    expect(lampSlots([lamp('a', 0, 30), lamp('b', 1, 30)], { lamps: 4, spots: 1 })).toEqual({ points: 0, spots: 1 });
    expect(lampSlots([], { lamps: 4, spots: 4 })).toEqual({ points: 0, spots: 0 });
  });

  it('keeps the same number of each kind while the player walks through the house', () => {
    const slots = lampSlots(lamps, { lamps: 4, spots: 4 });
    const atStart = chooseLampSlots(lamps, new THREE.Vector3(0, 1.6, 0), 'eg', slots);
    const inKitchen = chooseLampSlots(lamps, new THREE.Vector3(13, 1.6, 0), 'eg', slots);
    expect(atStart.map((entry) => entry.lamp.objectId)).toEqual(['p1', 'p2', 's1', 's2']);
    expect(inKitchen.map((entry) => entry.lamp.objectId)).toEqual(['p3', 'p4', 's2', 's3']);
    expect(kinds(atStart)).toEqual(kinds(inKitchen));
    expect(lampSlotsKey(slots, 512)).toBe('2:2:512');
  });

  it('allows more lamps in VR on a PC than before', () => {
    expect(VR_MAX_LAMPS_PC).toBeGreaterThanOrEqual(8);
  });
});

describe('headset asleep or black', () => {
  it('first shows a hint, then ends the session on a PC, never in the headset itself', () => {
    expect(vrStall(500, false)).toEqual({ paused: false, end: false });
    expect(vrStall(VR_PAUSE_HINT_MS, false)).toEqual({ paused: true, end: false });
    expect(vrStall(VR_STUCK_END_MS, false)).toEqual({ paused: true, end: true });
    expect(vrStall(VR_STUCK_END_MS * 10, true)).toEqual({ paused: true, end: false });
  });

  it('tells the PC card when the headset pauses', () => {
    expect(sameVRInfo({ ...VR_INFO_IDLE, paused: true }, VR_INFO_IDLE)).toBe(false);
  });
});
