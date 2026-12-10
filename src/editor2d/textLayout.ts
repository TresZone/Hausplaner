/** Width of a text at a font size (px); in the app measured on the canvas, in tests estimated. */
export type MeasureText = (text: string, size: number) => number;

export interface TextBlock {
  readonly lines: readonly string[];
  /** Font size (px) the lines fit at. */
  readonly size: number;
  /** Distance between two baselines (px). */
  readonly lineHeight: number;
}

const LINE_HEIGHT = 1.2;

/**
 * Lays out a label inside a box on screen: words wrap onto new lines (long compound words are split at a
 * hyphen or, if needed, anywhere), and the font only gets smaller as a whole – never squeezed sideways.
 * Returns null when even the smallest size does not fit (the label is then left out, like before).
 */
export function fitText(
  text: string,
  maxWidth: number,
  maxHeight: number,
  measure: MeasureText,
  options: { readonly size: number; readonly minSize: number; readonly maxLines?: number },
): TextBlock | null {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || maxWidth <= 0 || maxHeight <= 0) return null;
  const maxLines = options.maxLines ?? 3;
  for (let size = options.size; size >= options.minSize - 1e-9; size -= 1) {
    const lineHeight = size * LINE_HEIGHT;
    const allowed = Math.min(maxLines, Math.floor(maxHeight / lineHeight));
    if (allowed < 1) continue;
    const lines = wrapWords(words, maxWidth, size, measure);
    if (lines && lines.length <= allowed) return { lines, size, lineHeight };
  }
  return null;
}

function wrapWords(words: readonly string[], maxWidth: number, size: number, measure: MeasureText): string[] | null {
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate, size) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    if (measure(word, size) <= maxWidth) {
      line = word;
      continue;
    }
    // One word wider than the box (e.g. "Hauswirtschaftsraum"): split it with a hyphen
    const pieces = splitWord(word, maxWidth, size, measure);
    if (!pieces) return null;
    lines.push(...pieces.slice(0, -1));
    line = pieces[pieces.length - 1]!;
  }
  if (line) lines.push(line);
  return lines;
}

function splitWord(word: string, maxWidth: number, size: number, measure: MeasureText): string[] | null {
  // Natural break points first ("Wäsche-Trockner")
  if (word.includes('-')) {
    const parts = word.split('-').map((part, index, all) => (index < all.length - 1 ? `${part}-` : part));
    if (parts.every((part) => measure(part, size) <= maxWidth)) {
      const lines: string[] = [];
      let line = '';
      for (const part of parts) {
        if (line && measure(line + part, size) > maxWidth) {
          lines.push(line);
          line = part;
        } else line += part;
      }
      lines.push(line);
      return lines;
    }
  }
  const pieces: string[] = [];
  let rest = word;
  while (measure(rest, size) > maxWidth) {
    let cut = rest.length - 1;
    while (cut > 2 && measure(`${rest.slice(0, cut)}-`, size) > maxWidth) cut -= 1;
    if (cut <= 2) return null;
    pieces.push(`${rest.slice(0, cut)}-`);
    rest = rest.slice(cut);
  }
  pieces.push(rest);
  return pieces;
}

/** Draws laid-out lines centered on (x, y) with the current fill style. */
export function drawTextBlock(
  ctx: CanvasRenderingContext2D,
  block: TextBlock,
  x: number,
  y: number,
  weight: string,
): void {
  ctx.font = `${weight} ${block.size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const top = y - ((block.lines.length - 1) * block.lineHeight) / 2;
  block.lines.forEach((line, index) => ctx.fillText(line, x, top + index * block.lineHeight));
}

/** Measures with the canvas (font family and weight as drawn by drawTextBlock). */
export function canvasMeasure(ctx: CanvasRenderingContext2D, weight: string): MeasureText {
  return (text, size) => {
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    return ctx.measureText(text).width;
  };
}

/** Axis-aligned rectangle on screen (px). */
export interface ScreenBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export const boxesOverlap = (a: ScreenBox, b: ScreenBox): boolean =>
  a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;

/** Screen rectangle around a label of this size centered at `center` and turned by `angle` (radians). */
export function rotatedLabelBox(center: { x: number; y: number }, angle: number, width: number, height: number): ScreenBox {
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  const halfWidth = (width * cos + height * sin) / 2;
  const halfHeight = (width * sin + height * cos) / 2;
  return { minX: center.x - halfWidth, minY: center.y - halfHeight, maxX: center.x + halfWidth, maxY: center.y + halfHeight };
}

/**
 * Keeps labels from covering each other: goes through them in order of importance and leaves out every label
 * whose box overlaps one that is already kept. Returns the kept labels in the given order.
 */
export function keepApart<T extends { readonly box: ScreenBox }>(labels: readonly T[]): T[] {
  const kept: T[] = [];
  for (const label of labels) if (!kept.some((other) => boxesOverlap(other.box, label.box))) kept.push(label);
  return kept;
}
