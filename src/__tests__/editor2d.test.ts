import { describe, expect, it } from 'vitest';
import { snapPoint } from '../editor2d/snapping';
import { computeJointCaps, computeWallOutlines } from '../model/wallOutlines';
import { pointInPolygon } from '../utils/geometry';
import { fitBounds, screenToWorld, worldToScreen, zoomAt } from '../editor2d/viewport';
import { createWall } from '../model/factory';

const base = { enabled: true, gridSize: 10, angleStep: 15, tolerance: 5, walls: [] };

describe('snapping', () => {
  it('snaps to the grid', () => {
    expect(snapPoint({ x: 14, y: 26 }, base)).toEqual({ point: { x: 10, y: 30 }, kind: 'grid' });
  });

  it('prefers wall end points', () => {
    const wall = createWall({ x: 3, y: 3 }, { x: 200, y: 3 });
    expect(snapPoint({ x: 5, y: 5 }, { ...base, walls: [wall] })).toMatchObject({ kind: 'endpoint', point: { x: 3, y: 3 } });
  });

  it('snaps angle and length relative to the previous point', () => {
    const result = snapPoint({ x: 203, y: 9 }, { ...base, anchor: { x: 0, y: 0 } });
    expect(result.kind).toBe('angle');
    expect(result.point).toEqual({ x: 200, y: 0 });
    const diagonal = snapPoint({ x: 100, y: 95 }, { ...base, angleStep: 45, anchor: { x: 0, y: 0 } });
    expect(Math.hypot(diagonal.point.x, diagonal.point.y)).toBeCloseTo(140, 0);
    expect(diagonal.point.x).toBeCloseTo(diagonal.point.y, 3);
  });

  it('can be switched off', () => {
    expect(snapPoint({ x: 14.2, y: 26.7 }, { ...base, enabled: false }).point).toEqual({ x: 14.2, y: 26.7 });
  });
});

describe('wall outlines', () => {
  it('miters an L corner', () => {
    const a = createWall({ x: 0, y: 0 }, { x: 100, y: 0 }, { thickness: 20 });
    const b = createWall({ x: 100, y: 0 }, { x: 100, y: 100 }, { thickness: 20 });
    const outlines = computeWallOutlines([a, b]);
    const outlineA = outlines.get(a.id)!;
    // end corners of wall A meet the outer (110/-10) and inner (90/10) corner
    const ends = [outlineA[1], outlineA[2]].map((p) => [Math.round(p.x), Math.round(p.y)]);
    expect(ends).toEqual(expect.arrayContaining([[110, -10], [90, 10]]));
  });

  it('leaves no gap where three walls meet at one point', () => {
    // Corner of an L plus a diagonal wall drawn later to the same point (the "empty triangle" case)
    const a = createWall({ x: 0, y: 0 }, { x: 0, y: 300 }, { thickness: 24 });
    const b = createWall({ x: 0, y: 0 }, { x: -150, y: -200 }, { thickness: 24 });
    const c = createWall({ x: 300, y: -150 }, { x: 0, y: 0 }, { thickness: 24 });
    const walls = [a, b, c];
    const outlines = computeWallOutlines(walls);
    const caps = computeJointCaps(walls);
    const shapes = [...outlines.values(), ...[...caps.values()].flat()];
    expect([...caps.values()].flat()).toHaveLength(3);
    for (let i = 0; i < 72; i++) {
      for (const radius of [0.5, 3, 6, 10]) {
        const angle = (i / 72) * 2 * Math.PI;
        const p = { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
        expect(shapes.some((shape) => pointInPolygon(p, shape))).toBe(true);
      }
    }
  });

  it('adds no caps at simple corners', () => {
    const a = createWall({ x: 0, y: 0 }, { x: 100, y: 0 });
    const b = createWall({ x: 100, y: 0 }, { x: 100, y: 100 });
    expect(computeJointCaps([a, b]).size).toBe(0);
  });
});

describe('viewport', () => {
  it('converts screen <-> world and keeps the zoom anchor fixed', () => {
    const view = { scale: 0.5, offsetX: 100, offsetY: 50 };
    const p = { x: 300, y: 200 };
    expect(worldToScreen(view, screenToWorld(view, p))).toEqual(p);
    const zoomed = zoomAt(view, p, 2);
    expect(screenToWorld(zoomed, p)).toEqual(screenToWorld(view, p));
  });

  it('fits bounds into the canvas', () => {
    const view = fitBounds({ minX: 0, minY: 0, maxX: 1000, maxY: 800 }, 1200, 900);
    const center = worldToScreen(view, { x: 500, y: 400 });
    expect(center).toEqual({ x: 600, y: 450 });
  });
});
