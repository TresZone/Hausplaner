import { describe, expect, it } from 'vitest';
import { createEmptyProject, createOpening, createSampleFloor, createWall } from '../model/factory';
import type { Floor } from '../model/types';
import { PLAYER, buildObstacles, isFree, moveWithCollisions, stepBody } from '../viewer3d/walk/physics';
import { findCatalogItem } from '../catalog/catalog';
import { walkFov } from '../viewer3d/walk/WalkMode';
import { createPlacedObject } from '../catalog/placement';

const baseFloor = (): Floor => createEmptyProject().floors[0]!;

/** One 4 m wall along x at plan y = 0 (world z = 0), 24 cm thick, optionally with an opening. */
function floorWithWall(opening?: 'door' | 'window'): Floor {
  const wall = createWall({ x: -200, y: 0 }, { x: 200, y: 0 }, { thickness: 24, height: 250 });
  const openings = opening ? [createOpening(opening, wall.id, 200, opening === 'door' ? { width: 100, height: 210, sillHeight: 0 } : { width: 100, height: 120, sillHeight: 90 })] : [];
  return { ...baseFloor(), walls: [wall], openings };
}

const walkThrough = (floor: Floor) =>
  moveWithCollisions({ x: 0, y: -1 }, { x: 0, y: 2 }, 0, buildObstacles(floor));

describe('walking physics', () => {
  it('stops at a wall', () => {
    const end = walkThrough(floorWithWall());
    expect(end.y).toBeLessThan(-0.12 - PLAYER.radius + 0.01);
  });

  it('walks through a door opening', () => {
    expect(walkThrough(floorWithWall('door')).y).toBeCloseTo(1, 5);
  });

  it('is stopped by the sill of a window', () => {
    expect(walkThrough(floorWithWall('window')).y).toBeLessThan(0);
  });

  it('slides along a wall when walking diagonally into it', () => {
    const end = moveWithCollisions({ x: 0, y: -1 }, { x: 1, y: 2 }, 0, buildObstacles(floorWithWall()));
    expect(end.x).toBeCloseTo(1, 1);
    expect(end.y).toBeLessThan(0);
  });

  it('only the trunk of a tree blocks, not its crown', () => {
    const tree = createPlacedObject(findCatalogItem('tree'), { x: 0, y: 0 });
    const obstacles = buildObstacles({ ...baseFloor(), objects: [tree] });
    expect(obstacles).toHaveLength(1);
    // 60 cm from the trunk's center is free, the trunk itself is not
    expect(isFree({ x: 0.6, y: 0 }, obstacles)).toBe(true);
    expect(isFree({ x: 0.3, y: 0 }, obstacles)).toBe(false);
    // and the crown does not block a jump either
    expect(isFree({ x: 1, y: 0 }, obstacles, 0.6)).toBe(true);
  });

  it('lets you walk into a shower through its glass door, but not through its side pane', () => {
    const shower = createPlacedObject(findCatalogItem('shower'), { x: 0, y: 0 });
    const obstacles = buildObstacles({ ...baseFloor(), objects: [shower] });
    // Standing in the middle of the shower is possible (the tray is low enough to step onto)
    expect(isFree({ x: 0, y: 0 }, obstacles)).toBe(true);
    // From the bathroom in front (+y) straight in through the door
    let position = { x: 0, y: 1.2 };
    for (let i = 0; i < 100; i++) position = moveWithCollisions(position, { x: 0, y: -0.02 }, 0, obstacles);
    expect(position.y).toBeLessThan(0.05);
    // From the side (+x) the fixed pane stops you
    position = { x: 1.2, y: 0 };
    for (let i = 0; i < 100; i++) position = moveWithCollisions(position, { x: -0.02, y: 0 }, 0, obstacles);
    expect(position.x).toBeGreaterThan(0.44 + PLAYER.radius - 0.01);
  });

  it('lets you walk into a walk-in shower from its open side', () => {
    const shower = createPlacedObject(findCatalogItem('shower-walkin'), { x: 0, y: 0 });
    const obstacles = buildObstacles({ ...baseFloor(), objects: [shower] });
    let position = { x: 0.45, y: 1.2 };
    for (let i = 0; i < 100; i++) position = moveWithCollisions(position, { x: 0, y: -0.02 }, 0, obstacles);
    expect(position.y).toBeLessThan(0.05);
    expect(isFree({ x: 0.3, y: 0 }, obstacles)).toBe(true);
  });

  it('walks faster in VR: about as fast as running on the screen, sprinting clearly faster', () => {
    expect(PLAYER.vrWalkSpeed).toBeGreaterThanOrEqual(PLAYER.runSpeed * 0.85);
    expect(PLAYER.vrWalkSpeed).toBeLessThanOrEqual(PLAYER.runSpeed);
    expect(PLAYER.vrRunSpeed).toBeGreaterThanOrEqual(PLAYER.vrWalkSpeed * 1.5);
    const speeds = { walk: PLAYER.vrWalkSpeed, run: PLAYER.vrRunSpeed };
    const start = { position: { x: 0, y: 0 }, feet: 0, velocityY: 0, onGround: true };
    const walked = stepBody(start, { direction: { x: 1, y: 0 }, run: false, jump: false, speeds }, [], 0.5);
    const sprinted = stepBody(start, { direction: { x: 1, y: 0 }, run: true, jump: false, speeds }, [], 0.5);
    expect(walked.position.x).toBeCloseTo(PLAYER.vrWalkSpeed * 0.5, 5);
    expect(sprinted.position.x).toBeCloseTo(PLAYER.vrRunSpeed * 0.5, 5);
    // Without speeds: the screen walking speed as before
    expect(stepBody(start, { direction: { x: 1, y: 0 }, run: false, jump: false }, [], 0.5).position.x).toBeCloseTo(PLAYER.walkSpeed * 0.5, 5);
  });

  it('jumps while running and keeps moving forward in the air', () => {
    let body = { position: { x: 0, y: 0 }, feet: 0, velocityY: 0, onGround: true };
    let highest = 0;
    for (let i = 0; i < 30; i++) {
      body = stepBody(body, { direction: { x: 0, y: -1 }, run: true, jump: i === 0 }, [], 0.016);
      highest = Math.max(highest, body.feet);
    }
    expect(highest).toBeGreaterThan(0.4);
    expect(body.position.y).toBeCloseTo(-PLAYER.runSpeed * 0.016 * 30, 5);
  });

  it('jumps and lands again (gravity)', () => {
    let body = { position: { x: 0, y: 0 }, feet: 0, velocityY: 0, onGround: true };
    body = stepBody(body, { direction: { x: 0, y: 0 }, run: false, jump: true }, [], 0.016);
    expect(body.feet).toBeGreaterThan(0);
    let maxFeet = 0;
    for (let i = 0; i < 200; i++) {
      body = stepBody(body, { direction: { x: 0, y: 0 }, run: false, jump: false }, [], 0.016);
      maxFeet = Math.max(maxFeet, body.feet);
    }
    expect(maxFeet).toBeGreaterThan(0.4);
    expect(body.feet).toBe(0);
    expect(body.onGround).toBe(true);
  });

  it('finds free space in the rooms of the example house', () => {
    const floor = createSampleFloor(baseFloor());
    expect(isFree({ x: 4.2, y: 3.0 }, buildObstacles(floor))).toBe(true);
    expect(isFree({ x: 6, y: 2 }, buildObstacles(floor))).toBe(false); // inside the middle wall
  });

  it('keeps a natural field of view on every screen shape', () => {
    const horizontal = (aspect: number) => (2 * Math.atan(Math.tan((walkFov(aspect) * Math.PI) / 360) * aspect) * 180) / Math.PI;
    // Desktop 16:9: about 75° wide
    expect(horizontal(16 / 9)).toBeCloseTo(75, 0);
    // Phone upright: no longer a 38° slit
    expect(horizontal(0.5)).toBeGreaterThan(45);
    // Phone sideways: no longer a 120° fisheye
    expect(horizontal(2.4)).toBeLessThan(95);
  });
});

describe('walking controls (laptop)', () => {
  it('turns with the arrow keys and Q / E, so no touchpad is needed', async () => {
    const { walkInput } = await import('../viewer3d/walk/WalkMode');
    expect(walkInput(new Set(['ArrowRight'])).turn).toBe(1);
    expect(walkInput(new Set(['KeyQ'])).turn).toBe(-1);
    expect(walkInput(new Set(['ArrowLeft'])).right).toBe(0);
    expect(walkInput(new Set(['KeyA'])).right).toBe(-1);
    expect(walkInput(new Set(['ArrowUp'])).forward).toBe(1);
    expect(walkInput(new Set(), { x: 0.5, y: -1 })).toEqual({ forward: -1, right: 0.5, turn: 0 });
  });

  it('keeps the real walking speed when the computer manages only a few frames per second', async () => {
    const { physicsSteps } = await import('../viewer3d/walk/WalkMode');
    const sum = (steps: number[]) => steps.reduce((a, b) => a + b, 0);
    // 8 frames per second: before, every frame moved only 0.05 s worth (less than half the speed)
    expect(sum(physicsSteps(0.125))).toBeCloseTo(0.125, 9);
    expect(Math.max(...physicsSteps(0.125))).toBeLessThanOrEqual(1 / 30 + 1e-9);
    expect(physicsSteps(1 / 60)).toHaveLength(1);
    // After a pause (tab in the background) no huge jump
    expect(sum(physicsSteps(5))).toBeCloseTo(0.25, 9);
    expect(physicsSteps(0)).toEqual([]);
  });

  it('walks the same distance at 10 and at 60 frames per second', async () => {
    const { physicsSteps } = await import('../viewer3d/walk/WalkMode');
    const walk = (fps: number) => {
      let body = { position: { x: 0, y: 0 }, feet: 0, velocityY: 0, onGround: true };
      for (let frame = 0; frame < fps; frame++) {
        for (const step of physicsSteps(1 / fps)) body = stepBody(body, { direction: { x: 1, y: 0 }, run: false, jump: false }, [], step);
      }
      return body.position.x;
    };
    expect(walk(10)).toBeCloseTo(walk(60), 2);
  });
});
