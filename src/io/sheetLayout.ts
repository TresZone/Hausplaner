import type { Bounds } from '../utils/geometry';

/**
 * Page layout of an exported plan (pure calculations, no drawing): paper size, orientation and scale.
 * All sizes in millimeters on paper, plan bounds in centimeters.
 */

export type PaperSize = 'A4' | 'A3';
export type ScaleChoice = 'auto' | number;

/** Paper sizes in landscape (width > height). */
export const PAPER_MM: Record<PaperSize, { readonly width: number; readonly height: number }> = {
  A4: { width: 297, height: 210 },
  A3: { width: 420, height: 297 },
};

/** Common architectural scales (1 : n), largest drawing first. */
export const STANDARD_SCALES: readonly number[] = [20, 25, 50, 100, 200, 250, 500, 1000];
/** Scales offered for selection. */
export const SELECTABLE_SCALES: readonly number[] = [50, 100, 200];

export const SHEET_MARGIN_MM = 10;
/** Height of the title block at the bottom (project, floor, scale, date, scale bar). */
export const TITLE_BLOCK_MM = 20;
/** Room around the plan for dimension lines and labels. */
export const PLAN_PADDING_MM = 14;
/** Size of a CSS pixel when printed (96 per inch). Line widths and labels of the plan are given in CSS pixels. */
export const MM_PER_CSS_PX = 25.4 / 96;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SheetLayout {
  readonly widthMm: number;
  readonly heightMm: number;
  readonly portrait: boolean;
  /** The plan is drawn at 1 : scale. */
  readonly scale: number;
  /** Area for the plan (inside the frame, above the title block). */
  readonly drawing: Rect;
  readonly titleBlock: Rect;
  /** False if the plan does not fit on the paper at the chosen scale (it is cut off then). */
  readonly fits: boolean;
}

/** Plan size on paper (mm) at 1 : scale. */
const planSizeMm = (bounds: Bounds, scale: number) => ({
  width: ((bounds.maxX - bounds.minX) * 10) / scale,
  height: ((bounds.maxY - bounds.minY) * 10) / scale,
});

function layoutFor(widthMm: number, heightMm: number, scale: number, bounds: Bounds): SheetLayout {
  const frame = {
    x: SHEET_MARGIN_MM,
    y: SHEET_MARGIN_MM,
    width: widthMm - 2 * SHEET_MARGIN_MM,
    height: heightMm - 2 * SHEET_MARGIN_MM,
  };
  const drawing = { ...frame, height: frame.height - TITLE_BLOCK_MM };
  const titleBlock = { x: frame.x, y: frame.y + drawing.height, width: frame.width, height: TITLE_BLOCK_MM };
  const plan = planSizeMm(bounds, scale);
  const fits =
    plan.width + 2 * PLAN_PADDING_MM <= drawing.width + 1e-6 && plan.height + 2 * PLAN_PADDING_MM <= drawing.height + 1e-6;
  return { widthMm, heightMm, portrait: heightMm > widthMm, scale, drawing, titleBlock, fits };
}

/** Largest standard scale (biggest drawing) at which the plan fits, or the smallest scale if none does. */
function bestScale(bounds: Bounds, widthMm: number, heightMm: number): SheetLayout {
  for (const scale of STANDARD_SCALES) {
    const layout = layoutFor(widthMm, heightMm, scale, bounds);
    if (layout.fits) return layout;
  }
  return layoutFor(widthMm, heightMm, STANDARD_SCALES[STANDARD_SCALES.length - 1]!, bounds);
}

/**
 * Page layout for printing: chooses portrait or landscape and, with `scale = 'auto'`, the largest standard
 * scale at which the plan fits on the paper.
 */
export function layoutPrintSheet(bounds: Bounds, paper: PaperSize, scale: ScaleChoice): SheetLayout {
  const { width, height } = PAPER_MM[paper];
  const candidates =
    scale === 'auto'
      ? [bestScale(bounds, width, height), bestScale(bounds, height, width)]
      : [layoutFor(width, height, scale, bounds), layoutFor(height, width, scale, bounds)];
  // Prefer a layout that fits, then the bigger drawing, then landscape
  return candidates.reduce((best, candidate) => {
    if (candidate.fits !== best.fits) return candidate.fits ? candidate : best;
    if (candidate.scale !== best.scale) return candidate.scale < best.scale ? candidate : best;
    const room = (layout: SheetLayout) => {
      const plan = planSizeMm(bounds, layout.scale);
      return Math.min(layout.drawing.width - plan.width, layout.drawing.height - plan.height);
    };
    return room(candidate) > room(best) + 1e-6 ? candidate : best;
  });
}

/** Minimum width of an image export, so the title block has room. */
const MIN_IMAGE_WIDTH_MM = 190;

/** Page layout for an image (PNG): the page is as big as the plan at 1 : scale plus margins. */
export function layoutImageSheet(bounds: Bounds, scale: number): SheetLayout {
  const plan = planSizeMm(bounds, scale);
  const width = Math.max(plan.width + 2 * (PLAN_PADDING_MM + SHEET_MARGIN_MM), MIN_IMAGE_WIDTH_MM);
  const height = plan.height + 2 * (PLAN_PADDING_MM + SHEET_MARGIN_MM) + TITLE_BLOCK_MM;
  return layoutFor(width, height, scale, bounds);
}

/** Lengths (m) of the scale bar: about a fifth of the drawing width, split into nice steps. */
export function scaleBarSteps(scale: number, drawingWidthMm: number): { readonly stepM: number; readonly count: number } {
  const maxMeters = (drawingWidthMm / 5) * (scale / 1000);
  const step = [0.5, 1, 2, 5, 10, 20, 50, 100].find((candidate) => maxMeters / candidate <= 5.5) ?? 100;
  const count = Math.max(2, Math.min(5, Math.round(maxMeters / step)));
  return { stepM: step, count };
}
