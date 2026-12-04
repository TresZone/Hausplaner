/**
 * The "Hausplaner" lettering of the welcome screen, drawn like an architect's sketch:
 * dashed guide lines appear, the letters are sketched with dashed lines, then the ink traces over them.
 *
 * The letters are our own single-stroke shapes (lines and elliptical arcs), so no font file and no
 * external server is needed. Everything here is plain math (testable); WelcomeDialog renders it as SVG.
 *
 * Coordinates are SVG units, y downwards. Line heights of the lettering:
 */
const CAP = 8; // top of "H" and "l"
const X_HEIGHT = 20; // top of the small letters
const MID = 34; // middle of the small letters
const BASE = 48; // baseline
const DESCENDER = 62; // bottom of "p"
/** Horizontal and vertical radius of the round letters (a, u, p, n, e). */
const RX = 11;
const RY = 14;
/** Space between two letters. */
const LETTER_GAP = 8;

type Point = { readonly x: number; readonly y: number };

/** One piece of a stroke: a straight line, or part of an ellipse (angles in degrees, 0 = right, 90 = down). */
type Primitive =
  | { readonly kind: 'line'; readonly from: Point; readonly to: Point }
  | {
      readonly kind: 'arc';
      readonly cx: number;
      readonly cy: number;
      readonly rx: number;
      readonly ry: number;
      readonly start: number;
      readonly end: number;
    };

/** A stroke is drawn without lifting the pen; its primitives join end to start. */
type Stroke = readonly Primitive[];

interface Glyph {
  /** Width of the letter itself (the gap to the next letter is added on top). */
  readonly width: number;
  /** Strokes in the order a hand would draw them. */
  readonly strokes: readonly Stroke[];
}

const line = (x1: number, y1: number, x2: number, y2: number): Primitive => ({
  kind: 'line',
  from: { x: x1, y: y1 },
  to: { x: x2, y: y2 },
});
const arc = (cx: number, cy: number, rx: number, ry: number, start: number, end: number): Primitive => ({
  kind: 'arc',
  cx,
  cy,
  rx,
  ry,
  start,
  end,
});

/** A round bowl in the x-height (a, p), as a full ellipse starting at `start` degrees. */
const bowl = (cx: number, start: number, direction: 1 | -1): Primitive => arc(cx, MID, RX, RY, start, start + 360 * direction);

/** The letters needed for "Hausplaner" (lower case plus the capital H). */
export const GLYPHS: Readonly<Record<string, Glyph>> = {
  H: {
    width: 24,
    strokes: [[line(0, CAP, 0, BASE)], [line(24, CAP, 24, BASE)], [line(0, 28, 24, 28)]],
  },
  a: {
    width: 2 * RX,
    strokes: [[bowl(RX, -10, -1)], [line(2 * RX, X_HEIGHT, 2 * RX, BASE)]],
  },
  u: {
    width: 2 * RX,
    strokes: [[line(0, X_HEIGHT, 0, MID), arc(RX, MID, RX, RY, 180, 0)], [line(2 * RX, X_HEIGHT, 2 * RX, BASE)]],
  },
  s: {
    // Two small ellipses on top of each other, joined in the middle
    width: 18,
    strokes: [[arc(9, 27, 9, 7, -25, -270), arc(9, 41, 9, 7, -90, 155)]],
  },
  p: {
    width: 2 * RX,
    strokes: [[line(0, X_HEIGHT, 0, DESCENDER)], [bowl(RX, 180, 1)]],
  },
  l: {
    width: 0,
    strokes: [[line(0, CAP, 0, BASE)]],
  },
  n: {
    width: 2 * RX,
    strokes: [[line(0, X_HEIGHT, 0, BASE)], [arc(RX, MID, RX, RY, 180, 360), line(2 * RX, MID, 2 * RX, BASE)]],
  },
  e: {
    width: 2 * RX,
    strokes: [[line(0, MID, 2 * RX, MID), arc(RX, MID, RX, RY, 0, -320)]],
  },
  r: {
    width: 15,
    strokes: [[line(0, X_HEIGHT, 0, BASE)], [arc(10, MID, 10, RY, 180, 295)]],
  },
};

/** Width of a space or of a character without a glyph. */
const SPACE = 14;

// ------------------------------------------------------------------ geometry

const toRad = (deg: number) => (deg * Math.PI) / 180;

function arcPoint(p: Extract<Primitive, { kind: 'arc' }>, deg: number): Point {
  return { x: p.cx + p.rx * Math.cos(toRad(deg)), y: p.cy + p.ry * Math.sin(toRad(deg)) };
}

/** Dense points along a primitive (first point included), for lengths and the dashed sketch. */
function samplePrimitive(p: Primitive): Point[] {
  if (p.kind === 'line') return [p.from, p.to];
  const steps = Math.max(8, Math.ceil(Math.abs(p.end - p.start) / 3));
  return Array.from({ length: steps + 1 }, (_, i) => arcPoint(p, p.start + ((p.end - p.start) * i) / steps));
}

const round = (value: number) => Math.round(value * 100) / 100;
const fmt = (pt: Point) => `${round(pt.x)} ${round(pt.y)}`;

function shift(pt: Point, dx: number): Point {
  return { x: pt.x + dx, y: pt.y };
}

/** SVG path data for a stroke, shifted right by `dx`. Arcs become SVG "A" commands (split below 180°). */
function strokePath(stroke: Stroke, dx: number): string {
  const parts: string[] = [];
  stroke.forEach((p, index) => {
    const start = p.kind === 'line' ? p.from : arcPoint(p, p.start);
    if (index === 0) parts.push(`M${fmt(shift(start, dx))}`);
    if (p.kind === 'line') {
      parts.push(`L${fmt(shift(p.to, dx))}`);
      return;
    }
    const pieces = Math.ceil(Math.abs(p.end - p.start) / 170);
    const sweep = p.end > p.start ? 1 : 0;
    for (let i = 1; i <= pieces; i++) {
      const end = arcPoint(p, p.start + ((p.end - p.start) * i) / pieces);
      parts.push(`A${round(p.rx)} ${round(p.ry)} 0 0 ${sweep} ${fmt(shift(end, dx))}`);
    }
  });
  return parts.join('');
}

/** Points along a stroke with the distance from its start. */
interface Polyline {
  readonly points: readonly Point[];
  readonly distances: readonly number[];
  readonly length: number;
}

function polyline(points: readonly Point[]): Polyline {
  const distances = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    distances.push(distances[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  return { points, distances, length: distances[distances.length - 1] ?? 0 };
}

function strokePolyline(stroke: Stroke, dx: number): Polyline {
  const points: Point[] = [];
  for (const p of stroke) {
    const sampled = samplePrimitive(p).map((pt) => shift(pt, dx));
    points.push(...(points.length > 0 ? sampled.slice(1) : sampled));
  }
  return polyline(points);
}

/** The point at distance `s` along a polyline. */
function pointAt(line: Polyline, s: number): Point {
  const { points, distances } = line;
  if (s <= 0) return points[0]!;
  for (let i = 1; i < points.length; i++) {
    if (distances[i]! >= s) {
      const a = points[i - 1]!;
      const b = points[i]!;
      const span = distances[i]! - distances[i - 1]!;
      const t = span > 0 ? (s - distances[i - 1]!) / span : 0;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
  }
  return points[points.length - 1]!;
}

/** The piece of a polyline between the distances `from` and `to`, as SVG path data. */
function slice(line: Polyline, from: number, to: number): string {
  const inner = line.points.filter((_, i) => line.distances[i]! > from && line.distances[i]! < to);
  return [pointAt(line, from), ...inner, pointAt(line, to)].map((pt, i) => `${i === 0 ? 'M' : 'L'}${fmt(pt)}`).join('');
}

/** Cuts a polyline into dashes of `dash` length with `gap` between them. */
function dashes(line: Polyline, dash: number, gap: number): { d: string; at: number }[] {
  const result: { d: string; at: number }[] = [];
  for (let s = 0; s < line.length - 0.5; s += dash + gap) {
    result.push({ d: slice(line, s, Math.min(s + dash, line.length)), at: s });
  }
  return result;
}

// ------------------------------------------------------------------ timing (seconds)

/** When the parts of the animation start and how long they take. Matches the keyframes in styles.css. */
export const WORDMARK_TIMING = {
  guidesStart: 0.15,
  guidesDuration: 0.55,
  guidesStagger: 0.1,
  sketchStart: 0.3,
  sketchDuration: 0.9,
  inkStart: 0.85,
  inkDuration: 1.05,
  /** Pause between two ink strokes (the pen is lifted). */
  inkPause: 0.012,
  /** Afterwards sketch and guides fade back to a faint trace. */
  settleStart: 1.95,
  settleDuration: 0.5,
} as const;

/** Whole duration of the lettering animation, in ms. */
export const WORDMARK_MS = Math.round((WORDMARK_TIMING.settleStart + WORDMARK_TIMING.settleDuration) * 1000);

const SKETCH_DASH = 4;
const SKETCH_GAP = 3.2;
const GUIDE_DASH = 6;
const GUIDE_GAP = 5;
/** How far the guide lines reach past the lettering (as on a drawing board). */
const GUIDE_OVERSHOOT = 14;
const PADDING = 18;

// ------------------------------------------------------------------ layout

/** A short dashed piece that appears at `delay` (sketch and guide lines). */
export interface SketchDash {
  readonly d: string;
  readonly delay: number;
}

/** A solid stroke that is traced from start to end. */
export interface InkStroke {
  readonly d: string;
  readonly length: number;
  readonly delay: number;
  readonly duration: number;
}

export interface WordmarkLayout {
  readonly viewBox: string;
  readonly width: number;
  readonly height: number;
  readonly guides: readonly SketchDash[];
  readonly sketch: readonly SketchDash[];
  readonly ink: readonly InkStroke[];
}

const seconds = (value: number) => Math.round(value * 1000) / 1000;

/** Lays out the lettering of `text` and works out when each dash and stroke appears. */
export function wordmarkLayout(text = 'Hausplaner'): WordmarkLayout {
  // Letters side by side
  const placed: { stroke: Stroke; dx: number }[] = [];
  let x = 0;
  for (const char of text) {
    const glyph = GLYPHS[char];
    if (!glyph) {
      x += SPACE;
      continue;
    }
    for (const stroke of glyph.strokes) placed.push({ stroke, dx: x });
    x += glyph.width + LETTER_GAP;
  }
  const textWidth = Math.max(0, x - LETTER_GAP);

  const lines = placed.map(({ stroke, dx }) => ({ path: strokePath(stroke, dx), line: strokePolyline(stroke, dx) }));
  const total = lines.reduce((sum, l) => sum + l.line.length, 0) || 1;
  const t = WORDMARK_TIMING;

  // Dashed sketch: one pen, letter by letter, at an even speed
  const sketch: SketchDash[] = [];
  let walked = 0;
  for (const { line } of lines) {
    for (const dash of dashes(line, SKETCH_DASH, SKETCH_GAP)) {
      sketch.push({ d: dash.d, delay: seconds(t.sketchStart + (t.sketchDuration * (walked + dash.at)) / total) });
    }
    walked += line.length;
  }

  // Ink: each stroke takes time by its length, with a tiny pause between strokes
  const inkTime = t.inkDuration - t.inkPause * Math.max(0, lines.length - 1);
  let inkAt = t.inkStart;
  const ink = lines.map(({ path, line }) => {
    const duration = (inkTime * line.length) / total;
    const stroke = { d: path, length: round(line.length), delay: seconds(inkAt), duration: seconds(duration) };
    inkAt += duration + t.inkPause;
    return stroke;
  });

  // Guide lines: cap height, x-height and baseline across the lettering, plus a tick at both ends
  const left = -GUIDE_OVERSHOOT;
  const right = textWidth + GUIDE_OVERSHOOT;
  const guideLines = [CAP, X_HEIGHT, BASE].map((y) => polyline([{ x: left, y }, { x: right, y }]));
  const ticks = [-6, textWidth + 6].map((tx) => polyline([{ x: tx, y: CAP - 6 }, { x: tx, y: DESCENDER - 2 }]));
  const guides: SketchDash[] = [];
  [...guideLines, ...ticks].forEach((guide, index) => {
    const start = t.guidesStart + t.guidesStagger * Math.min(index, guideLines.length);
    for (const dash of dashes(guide, GUIDE_DASH, GUIDE_GAP)) {
      guides.push({ d: dash.d, delay: seconds(start + (t.guidesDuration * dash.at) / guide.length) });
    }
  });

  const minX = left - PADDING / 2;
  const width = right - left + PADDING;
  const height = DESCENDER + 6;
  return {
    viewBox: `${round(minX)} 0 ${round(width)} ${height}`,
    width: round(width),
    height,
    guides,
    sketch,
    ink,
  };
}
