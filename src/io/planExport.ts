import { objectItem } from '../catalog/objectItem';
import { isRoofElement } from '../model/attic';
import { atticPlan, floorLivingArea } from '../model/atticPlan';
import { terrainContours } from '../model/terrain';
import { groundFloor } from '../editor2d/actions';
import { PLAN_PALETTES, type PlanImage, renderPlan, type PlanPalette } from '../editor2d/renderer';
import type { ViewState } from '../editor2d/viewport';
import { floorBelow, floorsBottomUp } from '../model/stairs';
import { floorHoles, floorRailings } from '../model/platforms';
import type { Floor, Project } from '../model/types';
import { formatSquareMeters } from '../utils/format';
import { type Bounds, boundsOf } from '../utils/geometry';
import type { Vec2 } from '../utils/vec2';
import { type ExportFile, safeFileName } from './download';
import { createPdf, deflate, type PdfImage, type PdfPage, rgbBytes } from './pdf';
import {
  layoutImageSheet,
  layoutPrintSheet,
  MM_PER_CSS_PX,
  type PaperSize,
  type Rect,
  type ScaleChoice,
  scaleBarSteps,
  type SheetLayout,
} from './sheetLayout';

/** What the exported plan shows. */
export interface PlanContent {
  readonly furniture: boolean;
  readonly dimensions: boolean;
  /** Garden areas (on the ground floor). */
  readonly garden: boolean;
  /** Aerial photo under the ground floor (online projects, when it is loaded and chosen). */
  readonly aerial?: PlanImage | null;
}

/** Print colors: the light plan on white paper. */
const PRINT_PALETTE: PlanPalette = { ...PLAN_PALETTES.light, background: '#ffffff', labelBackground: 'rgba(255, 255, 255, 0.92)' };

/** Resolution of printed pages. 200 dpi keeps lines sharp and A3 pages small enough for phones. */
const PRINT_DPI = 200;
/** Image export: drawn at 1:50, at most this many pixels on the long side. */
const IMAGE_SCALE = 50;
const IMAGE_DPI = 200;
const IMAGE_MAX_PX = 4096;

const dateFormat = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** Area of the floors on paper: walls, furniture and (optionally) the garden, in plan cm. */
export function exportBounds(project: Project, floors: readonly Floor[], content: PlanContent): Bounds | null {
  const points: Vec2[] = [];
  const ground = groundFloor(project);
  for (const floor of floors) {
    for (const wall of floor.walls) {
      const half = wall.thickness / 2;
      for (const p of [wall.start, wall.end]) points.push({ x: p.x - half, y: p.y - half }, { x: p.x + half, y: p.y + half });
    }
    if (content.furniture) {
      for (const object of floor.objects) {
        const item = objectItem(object);
        const radius = Math.hypot(item.width * object.scale.x, item.depth * object.scale.y) / 2;
        points.push(
          { x: object.position.x - radius, y: object.position.y - radius },
          { x: object.position.x + radius, y: object.position.y + radius },
        );
      }
    }
    if (content.garden && floor.id === ground?.id) {
      points.push(...project.site.areas.flatMap((area) => area.polygon));
      // The own plot is printed whole; neighbours are cut off at the edge of the sheet
      points.push(...(project.site.parcels ?? []).filter((parcel) => parcel.main).flatMap((parcel) => parcel.polygon));
    }
  }
  return boundsOf(points);
}

const mmToPx = (mm: number) => mm / MM_PER_CSS_PX;

interface SheetText {
  readonly title: string;
  readonly subtitle: string;
  readonly details: string;
  readonly note: string;
}

/** Draws one sheet (plan, frame, title block and scale bar) into a new canvas. */
function renderSheet(
  project: Project,
  floor: Floor,
  bounds: Bounds,
  layout: SheetLayout,
  content: PlanContent,
  dpi: number,
  text: SheetText,
): HTMLCanvasElement {
  const pixelRatio = dpi / 96;
  const width = mmToPx(layout.widthMm);
  const height = mmToPx(layout.heightMm);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not available');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Plan: centered in the drawing area at the chosen scale (CSS px per cm)
  const drawing = layout.drawing;
  const scale = 10 / layout.scale / MM_PER_CSS_PX;
  const center = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
  const view: ViewState = {
    scale,
    offsetX: mmToPx(drawing.x + drawing.width / 2) - center.x * scale,
    offsetY: mmToPx(drawing.y + drawing.height / 2) - center.y * scale,
  };
  const below = floorBelow(project, floor);
  const withGarden = content.garden && groundFloor(project)?.id === floor.id;
  ctx.save();
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.beginPath();
  ctx.rect(mmToPx(drawing.x), mmToPx(drawing.y), mmToPx(drawing.width), mmToPx(drawing.height));
  ctx.clip();
  renderPlan(ctx, {
    grid: false,
    lowerWalls: [],
    stairwells: floorHoles(below, floor),
    railings: floorRailings(below, floor).map((railing) => railing.segment),
    siteAreas: withGarden ? project.site.areas : [],
    parcels: withGarden ? (project.site.parcels ?? []) : [],
    terrainPoints: withGarden ? (project.site.terrain?.points ?? []) : [],
    contours: withGarden && project.site.terrain ? terrainContours(project.site.terrain) : [],
    aerial: groundFloor(project)?.id === floor.id ? (content.aerial ?? null) : null,
    siteDraft: null,
    width,
    height,
    pixelRatio,
    palette: PRINT_PALETTE,
    view,
    walls: floor.walls,
    openings: floor.openings,
    rooms: floor.rooms,
    attic: atticPlan(floor),
    // Roof windows and dormers belong to the building
    objects: content.furniture ? floor.objects : floor.objects.filter(isRoofElement),
    selectedIds: new Set(),
    hoverId: null,
    showDimensions: content.dimensions,
    innerDimensions: true,
    gridSize: 10,
    draft: null,
    snap: null,
    handles: [],
    hoverHandle: null,
    openingPreview: null,
    chainPoint: null,
    objectPreview: null,
    objectHandles: null,
    hoverObjectHandle: null,
  });
  ctx.restore();

  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  drawFrame(ctx, layout, text);
  return canvas;
}

function rectPx(rect: Rect) {
  return { x: mmToPx(rect.x), y: mmToPx(rect.y), width: mmToPx(rect.width), height: mmToPx(rect.height) };
}

/** Frame around the sheet and the title block (scale bar left, notes in the middle, project data right). */
function drawFrame(ctx: CanvasRenderingContext2D, layout: SheetLayout, text: SheetText): void {
  const ink = '#1f1f1d';
  const muted = '#6b675e';
  const frame = rectPx({
    x: layout.drawing.x,
    y: layout.drawing.y,
    width: layout.drawing.width,
    height: layout.drawing.height + layout.titleBlock.height,
  });
  const block = rectPx(layout.titleBlock);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(frame.x, frame.y, frame.width, frame.height);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(block.x, block.y);
  ctx.lineTo(block.x + block.width, block.y);
  ctx.stroke();

  // Project data on the right
  const infoWidth = Math.min(mmToPx(110), block.width * 0.55);
  const infoX = block.x + block.width - infoWidth;
  ctx.beginPath();
  ctx.moveTo(infoX, block.y);
  ctx.lineTo(infoX, block.y + block.height);
  ctx.stroke();
  const pad = mmToPx(3);
  const textWidth = infoWidth - 2 * pad;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = ink;
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText(text.title, infoX + pad, block.y + block.height * 0.36, textWidth);
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillText(text.subtitle, infoX + pad, block.y + block.height * 0.62, textWidth);
  ctx.fillStyle = muted;
  ctx.fillText(text.details, infoX + pad, block.y + block.height * 0.86, textWidth);

  // Scale bar on the left
  const { stepM, count } = scaleBarSteps(layout.scale, layout.drawing.width);
  const stepPx = mmToPx((stepM * 1000) / layout.scale);
  const barX = block.x + pad;
  const barY = block.y + block.height * 0.32;
  const barHeight = mmToPx(1.6);
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = i % 2 === 0 ? ink : '#ffffff';
    ctx.fillRect(barX + i * stepPx, barY, stepPx, barHeight);
  }
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.6;
  ctx.strokeRect(barX, barY, stepPx * count, barHeight);
  ctx.fillStyle = ink;
  ctx.font = '9px system-ui, sans-serif';
  ctx.textAlign = 'center';
  const label = (value: number) => new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(value);
  for (let i = 0; i <= count; i++) {
    ctx.fillText(i === count ? `${label(i * stepM)} m` : label(i * stepM), barX + i * stepPx, barY + barHeight + 11);
  }
  // Note under the scale bar
  if (text.note) {
    ctx.textAlign = 'left';
    ctx.fillStyle = muted;
    ctx.font = '9px system-ui, sans-serif';
    ctx.fillText(text.note, barX, block.y + block.height * 0.88, infoX - barX - pad);
  }
}

function sheetText(project: Project, floor: Floor, details: string, note: string): SheetText {
  const area = floorLivingArea(floor);
  return {
    title: project.name || 'Hausplan',
    subtitle: area > 0 ? `${floor.name} · Wohnfläche ${formatSquareMeters(area)}` : floor.name,
    details,
    note,
  };
}

const today = () => dateFormat.format(new Date());

/** Plan of one floor as PNG image (1:50, with title block and scale bar). */
export async function exportPlanPng(project: Project, floor: Floor, content: PlanContent): Promise<ExportFile> {
  const bounds = exportBounds(project, [floor], content);
  if (!bounds) throw new Error('Das Geschoss ist noch leer.');
  const layout = layoutImageSheet(bounds, IMAGE_SCALE);
  const longSideMm = Math.max(layout.widthMm, layout.heightMm);
  const dpi = Math.min(IMAGE_DPI, (IMAGE_MAX_PX / longSideMm) * 25.4);
  const canvas = renderSheet(project, floor, bounds, layout, content, dpi, sheetText(project, floor, `Stand ${today()}`, ''));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  canvas.width = 0;
  if (!blob) throw new Error('Das Bild konnte nicht erzeugt werden.');
  return { blob, name: `${safeFileName(project.name)} - ${safeFileName(floor.name, 'Grundriss')}.png` };
}

export interface PdfOptions {
  readonly paper: PaperSize;
  readonly scale: ScaleChoice;
  /** All floors (one page each) or only the given one. */
  readonly floors: readonly Floor[];
  readonly content: PlanContent;
}

/** Layout of the PDF: the same scale and orientation for all pages, so the floors lie exactly on top of each other. */
export function pdfLayout(project: Project, options: PdfOptions): { layout: SheetLayout; bounds: Bounds } | null {
  const bounds = exportBounds(project, options.floors, options.content);
  if (!bounds) return null;
  return { layout: layoutPrintSheet(bounds, options.paper, options.scale), bounds };
}

/** Floors of the project from the bottom up (order of the PDF pages). */
export const pdfFloors = (project: Project, onlyFloor?: Floor): Floor[] =>
  onlyFloor ? [onlyFloor] : floorsBottomUp(project).filter((floor) => floor.walls.length > 0 || floor.objects.length > 0);

/** Plan as a print-ready PDF: one page per floor, true to scale when printed at 100 %. */
export async function exportPlanPdf(project: Project, options: PdfOptions): Promise<ExportFile> {
  const result = pdfLayout(project, options);
  if (!result) throw new Error('Es gibt noch nichts zu drucken.');
  const { layout, bounds } = result;
  const pages: PdfPage[] = [];
  const paper = `${options.paper} ${layout.portrait ? 'hoch' : 'quer'}`;
  for (const floor of options.floors) {
    const text = sheetText(
      project,
      floor,
      `Maßstab 1:${layout.scale} · ${paper} · ${today()}`,
      'Maßstab gilt beim Druck in Originalgröße (100 %, nicht „an Seite anpassen“).',
    );
    const canvas = renderSheet(project, floor, bounds, layout, options.content, PRINT_DPI, text);
    pages.push({ widthMm: layout.widthMm, heightMm: layout.heightMm, image: await pageImage(canvas) });
    canvas.width = 0; // free the memory right away (phones)
    await new Promise((resolve) => setTimeout(resolve, 0)); // keep the page responsive between pages
  }
  const bytes = createPdf(pages, { title: `${project.name} – Grundriss` });
  return { blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }), name: `${safeFileName(project.name)} - Grundriss.pdf` };
}

/** Lossless page image (sharp lines and text); JPEG if the browser cannot compress. */
async function pageImage(canvas: HTMLCanvasElement): Promise<PdfImage> {
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const compressed = await deflate(rgbBytes(pixels));
    if (compressed) return { width: canvas.width, height: canvas.height, encoding: 'flate', data: compressed };
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  if (!blob) throw new Error('Die Seite konnte nicht erzeugt werden.');
  return { width: canvas.width, height: canvas.height, encoding: 'jpeg', data: new Uint8Array(await blob.arrayBuffer()) };
}
