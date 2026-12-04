/**
 * Sketch lines in the background of the welcome screen, like a sheet on a drawing board:
 * construction lines across the whole screen, a small house elevation (top left) and a
 * floor plan with a dimension line (top right). Pure data and math, rendered by SketchBackdrop.
 */

type Point = readonly [number, number];

/** One pen stroke: a polyline, or a quarter circle (door swing). */
type Shape =
  | { readonly kind: 'polyline'; readonly points: readonly Point[] }
  | { readonly kind: 'arc'; readonly center: Point; readonly radius: number; readonly from: number; readonly to: number };

interface SketchSource {
  readonly width: number;
  readonly height: number;
  /** Solid strokes, in drawing order. */
  readonly strokes: readonly Shape[];
  /** Dashed helper lines; they fade in after the strokes started. */
  readonly helpers: readonly Shape[];
}

const poly = (...points: Point[]): Shape => ({ kind: 'polyline', points });
const rect = (x1: number, y1: number, x2: number, y2: number): Shape =>
  poly([x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]);

/** Front view of a house: ground, walls, roof with overhang, chimney, door, two windows. */
const HOUSE: SketchSource = {
  width: 140,
  height: 120,
  strokes: [
    poly([0, 104], [140, 104]),
    poly([22, 104], [22, 56], [118, 56], [118, 104]),
    poly([10, 64], [70, 16], [130, 64]),
    poly([94, 38], [94, 22], [105, 22], [105, 46]),
    poly([60, 104], [60, 78], [80, 78], [80, 104]),
    rect(32, 66, 50, 84),
    rect(90, 66, 108, 84),
    poly([41, 66], [41, 84]),
    poly([99, 66], [99, 84]),
  ],
  helpers: [poly([70, 4], [70, 116]), poly([2, 16], [138, 16]), poly([2, 56], [138, 56])],
};

/** Floor plan of two rooms with an open door and a dimension line underneath. */
const PLAN: SketchSource = {
  width: 170,
  height: 152,
  strokes: [
    rect(20, 20, 150, 128),
    poly([90, 20], [90, 76]),
    poly([90, 102], [90, 128]),
    poly([90, 76], [116, 76]),
    { kind: 'arc', center: [90, 76], radius: 26, from: 0, to: 90 },
    poly([38, 24], [72, 24]),
    poly([108, 24], [134, 24]),
    poly([20, 142], [150, 142]),
    poly([16, 146], [24, 138]),
    poly([146, 146], [154, 138]),
  ],
  helpers: [poly([6, 20], [164, 20]), poly([20, 6], [20, 148]), poly([150, 6], [150, 148]), poly([6, 128], [164, 128])],
};

// ------------------------------------------------------------------ geometry

const round = (value: number) => Math.round(value * 100) / 100;
const toRad = (deg: number) => (deg * Math.PI) / 180;

function arcPoint(center: Point, radius: number, deg: number): Point {
  return [center[0] + radius * Math.cos(toRad(deg)), center[1] + radius * Math.sin(toRad(deg))];
}

/** SVG path data of a shape. */
export function shapePath(shape: Shape): string {
  if (shape.kind === 'polyline') {
    return shape.points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${round(x)} ${round(y)}`).join('');
  }
  const [sx, sy] = arcPoint(shape.center, shape.radius, shape.from);
  const [ex, ey] = arcPoint(shape.center, shape.radius, shape.to);
  const sweep = shape.to > shape.from ? 1 : 0;
  const large = Math.abs(shape.to - shape.from) > 180 ? 1 : 0;
  return `M${round(sx)} ${round(sy)}A${shape.radius} ${shape.radius} 0 ${large} ${sweep} ${round(ex)} ${round(ey)}`;
}

/** Length of a shape (for drawing it in with the dash trick). */
export function shapeLength(shape: Shape): number {
  if (shape.kind === 'arc') return (Math.abs(shape.to - shape.from) * Math.PI * shape.radius) / 180;
  let length = 0;
  for (let i = 1; i < shape.points.length; i++) {
    const [ax, ay] = shape.points[i - 1]!;
    const [bx, by] = shape.points[i]!;
    length += Math.hypot(bx - ax, by - ay);
  }
  return length;
}

// ------------------------------------------------------------------ layout and timing (seconds)

export interface SketchStroke {
  readonly d: string;
  readonly length: number;
  readonly delay: number;
  readonly duration: number;
}

export interface SketchHelper {
  readonly d: string;
  readonly delay: number;
}

export interface Sketch {
  readonly viewBox: string;
  readonly strokes: readonly SketchStroke[];
  readonly helpers: readonly SketchHelper[];
}

/** Pen speed of the background sketches, in units per second (slow and calm). */
const PEN_SPEED = 520;
const PEN_PAUSE = 0.04;

const seconds = (value: number) => Math.round(value * 1000) / 1000;

function layoutSketch(source: SketchSource, start: number): Sketch {
  let at = start;
  const strokes = source.strokes.map((shape) => {
    const length = shapeLength(shape);
    const duration = length / PEN_SPEED;
    const stroke = { d: shapePath(shape), length: round(length), delay: seconds(at), duration: seconds(duration) };
    at += duration + PEN_PAUSE;
    return stroke;
  });
  const helpers = source.helpers.map((shape, index) => ({
    d: shapePath(shape),
    delay: seconds(start + 0.3 + 0.12 * index),
  }));
  return { viewBox: `0 0 ${source.width} ${source.height}`, strokes, helpers };
}

/** House elevation in the top left corner. */
export const HOUSE_SKETCH: Sketch = layoutSketch(HOUSE, 0.35);
/** Floor plan in the top right corner. */
export const PLAN_SKETCH: Sketch = layoutSketch(PLAN, 0.5);

/** A construction line across the whole screen: position in percent, solid or dashed, when it is drawn. */
export interface GuideLine {
  readonly direction: 'horizontal' | 'vertical';
  readonly position: number;
  readonly dashed: boolean;
  readonly delay: number;
}

/** A frame of construction lines that run past each other at the corners, plus one dashed line behind the logo. */
export const GUIDE_LINES: readonly GuideLine[] = [
  { direction: 'horizontal', position: 4, dashed: false, delay: 0.05 },
  { direction: 'vertical', position: 5, dashed: false, delay: 0.12 },
  { direction: 'horizontal', position: 96, dashed: false, delay: 0.19 },
  { direction: 'vertical', position: 95, dashed: false, delay: 0.26 },
  { direction: 'horizontal', position: 13, dashed: true, delay: 0.33 },
];

/** When the last background line is finished, in ms. */
export const BACKDROP_MS = Math.round(
  Math.max(
    ...[HOUSE_SKETCH, PLAN_SKETCH].flatMap((sketch) => sketch.strokes.map((s) => s.delay + s.duration)),
    ...GUIDE_LINES.map((line) => line.delay + 0.9),
  ) * 1000,
);
