import { describe, expect, it } from 'vitest';
import { arcLabel, boundaryRuns } from '../model/boundaryRuns';
import type { Vec2 } from '../model/types';

/** Plot with a rounded corner at the top left: radius `r` (cm) made of `pieces` short sides, like the registry. */
function roundedPlot(r: number, pieces: number): Vec2[] {
  const points: Vec2[] = [];
  // Arc from the left side (0, r) to the top side (r, 0) around (r, r)
  for (let i = 0; i <= pieces; i++) {
    const angle = Math.PI + (i / pieces) * (Math.PI / 2);
    points.push({ x: r + r * Math.cos(angle), y: r + r * Math.sin(angle) });
  }
  points.push({ x: 3800, y: 0 }, { x: 3800, y: 3200 }, { x: 0, y: 3200 });
  return points;
}

describe('plot sides in the plan', () => {
  it('joins the short pieces of a curved corner into one arc with its length and radius', () => {
    const plot = roundedPlot(500, 12);
    const runs = boundaryRuns(plot);
    const arcs = runs.filter((run) => run.kind === 'arc');
    expect(arcs).toHaveLength(1);
    const arc = arcs[0]!;
    expect(arc.count).toBe(12);
    // Quarter circle with r = 5 m: about 7,85 m along the curve
    expect(arc.length).toBeCloseTo((Math.PI / 2) * 500, -1);
    expect(arc.radius!).toBeCloseTo(500, -1);
    // The straight sides stay single, and the runs cover the whole boundary once
    expect(runs.filter((run) => run.kind === 'side')).toHaveLength(4);
    expect(runs.reduce((sum, run) => sum + run.count, 0)).toBe(plot.length);
    expect(arcLabel(arc)).toBe('Bogen 7,85 m · r 5 m');
  });

  it('finds the curve also when it wraps around the first corner', () => {
    const plot = roundedPlot(500, 12);
    const shifted = [...plot.slice(6), ...plot.slice(0, 6)];
    const arcs = boundaryRuns(shifted).filter((run) => run.kind === 'arc');
    expect(arcs).toHaveLength(1);
    expect(arcs[0]!.count).toBe(12);
  });

  it('keeps real corners and a stone in the middle of a straight side as single sides', () => {
    const rectangle: Vec2[] = [
      { x: 0, y: 0 },
      { x: 2000, y: 0 },
      { x: 2000, y: 1500 },
      { x: 1000, y: 1500 },
      { x: 0, y: 1500 },
    ];
    const runs = boundaryRuns(rectangle);
    expect(runs.map((run) => run.kind)).toEqual(['side', 'side', 'side', 'side', 'side']);
    // A small notch of short sides with sharp corners is no curve either
    const notch: Vec2[] = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 0 },
      { x: 2000, y: 0 },
      { x: 2000, y: 1500 },
      { x: 0, y: 1500 },
    ];
    expect(boundaryRuns(notch).every((run) => run.kind === 'side')).toBe(true);
  });

  it('does not join an S-bend into one arc', () => {
    const points: Vec2[] = [];
    for (let i = 0; i <= 8; i++) points.push({ x: i * 100, y: 30 * Math.sin((i / 8) * Math.PI * 2) * 3 });
    points.push({ x: 800, y: 2000 }, { x: 0, y: 2000 });
    const arcs = boundaryRuns(points).filter((run) => run.kind === 'arc');
    for (const arc of arcs) expect(arc.count).toBeLessThan(8);
  });
});
