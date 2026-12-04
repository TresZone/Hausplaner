import { describe, expect, it } from 'vitest';
import { DoorShadowWatch } from '../viewer3d/doorShadows';
import { DoorStates } from '../viewer3d/walk/doors';

describe('doors cast shadows', () => {
  it('draws the lamp shadows again once a door has stopped moving', () => {
    const watch = new DoorShadowWatch();
    expect(watch.update(false)).toBeNull(); // nothing moves: nothing to draw
    expect(watch.update(true)).toEqual({ sun: true, lamps: false }); // swinging: the sun follows
    expect(watch.update(true)).toEqual({ sun: true, lamps: false });
    expect(watch.update(false)).toEqual({ sun: true, lamps: true }); // stopped: the lamps too
    expect(watch.update(false)).toBeNull(); // only once
  });

  it('closing a door in the 3D view ends with a lamp shadow update', () => {
    const states = new DoorStates();
    const watch = new DoorShadowWatch();
    states.set('door', true);
    // Let it open completely, then close it again
    for (let i = 0; i < 200 && watch.update(states.step(0.05)) !== null; i++);
    states.set('door', false);
    const refreshes = [];
    for (let i = 0; i < 200; i++) {
      const refresh = watch.update(states.step(0.05));
      if (refresh) refreshes.push(refresh);
      else if (refreshes.length > 0) break;
    }
    expect(refreshes.length).toBeGreaterThan(1);
    expect(refreshes.at(-1)).toEqual({ sun: true, lamps: true });
    expect(refreshes.slice(0, -1).every((refresh) => !refresh.lamps)).toBe(true);
    expect(states.isOpen('door')).toBe(false);
  });
});
