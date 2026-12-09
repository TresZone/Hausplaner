import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSampleProject } from '../model/sampleProject';
import type { Project } from '../model/types';
import { DoorStates } from '../viewer3d/walk/doors';
import { buildWorld, worldGround } from '../viewer3d/walk/physics';
import { WalkMode, type WalkSpot, canResumeAt } from '../viewer3d/walk/WalkMode';

/** Just enough of a DOM for the walk mode (keys, pointer lock and touch are never used here). */
function fakeElement(): HTMLElement {
  const events = { addEventListener: () => undefined, removeEventListener: () => undefined };
  return { ...events, ownerDocument: { ...events, pointerLockElement: null }, requestPointerLock: () => undefined } as unknown as HTMLElement;
}

function walker(): WalkMode {
  const camera = new THREE.PerspectiveCamera(60, 1.5, 0.05, 500);
  return new WalkMode(camera, fakeElement(), () => undefined, new DoorStates());
}

/** Walks forward for the given seconds with the joystick (touch). */
function walkFor(walk: WalkMode, seconds: number): void {
  walk.setStick({ x: 0, y: 1 });
  for (let t = 0; t < seconds; t += 1 / 60) walk.update(1 / 60);
  walk.setStick({ x: 0, y: 0 });
}

describe('walking on where the last walk ended (bug: every walk started at the beginning again)', () => {
  beforeEach(() => {
    const events = { addEventListener: () => undefined, removeEventListener: () => undefined };
    vi.stubGlobal('window', events);
    vi.stubGlobal('document', { ...events, visibilityState: 'visible' });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('remembers the spot and the view when the walk ends and starts there next time', () => {
    const project = createSampleProject();
    const floor = project.floors[0]!;
    const walk = walker();
    walk.start(project, floor, true);
    walkFor(walk, 0.8);
    walk.stop();
    const spot = walk.lastSpot!;
    expect(spot.projectId).toBe(project.id);
    expect(spot.floorId).toBe(floor.id);

    // A fresh start goes back to the beginning, a resumed one continues at the spot
    const fresh = walker();
    fresh.start(project, floor, true);
    fresh.stop();
    expect(fresh.lastSpot!.position).not.toEqual(spot.position);

    const again = walker();
    again.start(project, floor, true, spot);
    again.stop();
    expect(again.lastSpot!.position.x).toBeCloseTo(spot.position.x, 6);
    expect(again.lastSpot!.position.y).toBeCloseTo(spot.position.y, 6);
    expect(again.lastSpot!.yaw).toBeCloseTo(spot.yaw, 6);
  });

  it('starts over on another floor, in another project or when something now stands on the spot', () => {
    const project = createSampleProject();
    const floor = project.floors[0]!;
    const world = buildWorld(project);
    const ground = worldGround(world);
    const walk = walker();
    walk.start(project, floor, true);
    walk.stop();
    const spot: WalkSpot = walk.lastSpot!;
    expect(canResumeAt(spot, project.id, floor.id, world.obstacles, ground)).toBe(true);
    expect(canResumeAt(spot, project.id, project.floors[1]!.id, world.obstacles, ground)).toBe(false);
    expect(canResumeAt(spot, 'other', floor.id, world.obstacles, ground)).toBe(false);
    // A wall drawn right through the spot in the plan meanwhile
    const x = spot.position.x * 100;
    const y = spot.position.y * 100;
    const wall = { ...floor.walls[0]!, id: 'wall_new', start: { x: x - 100, y }, end: { x: x + 100, y } };
    const changed: Project = { ...project, floors: [{ ...floor, walls: [...floor.walls, wall] }, ...project.floors.slice(1)] };
    const blocked = buildWorld(changed);
    expect(canResumeAt(spot, project.id, floor.id, blocked.obstacles, worldGround(blocked))).toBe(false);
  });
});
