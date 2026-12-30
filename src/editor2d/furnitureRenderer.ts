import { canvasMeasure, drawTextBlock, fitText } from './textLayout';
import { objectItem } from '../catalog/objectItem';
import { objectCorners, objectSize } from '../catalog/placement';
import { partOutline } from '../catalog/shapes';
import { isPlaceholderId } from '../catalog/items/placeholder';
import { CUSTOM_STAIR_ID } from '../catalog/stairs';
import { mixColor, planParts } from '../catalog/symbol';
import type { CatalogItem } from '../catalog/types';
import type { PlacedObject } from '../model/types';
import { degToRad } from '../utils/math';
import type { Vec2 } from '../utils/vec2';
import { drawDevice } from './deviceSymbols';
import type { PlanPalette } from './renderer';
import { type ViewState, viewRotation, worldToScreen } from './viewport';

/** Furniture colors are softened towards the background so the plan stays calm. */
const OBJECT_FADE = 0.25;

export type ObjectLook = 'normal' | 'hover' | 'selected' | 'preview';

/** Handles of a selected piece of furniture (plan coordinates). */
export interface ObjectHandles {
  readonly corners: readonly Vec2[];
  /** null: it cannot be turned (roof windows and dormers follow the roof). */
  readonly rotate: Vec2 | null;
  /** Front-center of the object, start of the line to the rotate handle. */
  readonly anchor: Vec2;
}

/** Draws the top-view symbol of a piece of furniture, built from the same parts as its 3D model. */
export function drawObject(
  ctx: CanvasRenderingContext2D,
  view: ViewState,
  object: PlacedObject,
  palette: PlanPalette,
  look: ObjectLook,
  /** What decorates it (see model/decor.ts). */
  decor?: CatalogItem,
  /** Switches: see deviceStacks. */
  stack = 0,
): void {
  const item = objectItem(object);
  if (item.device) return drawDevice(ctx, view, object, palette, look, stack);
  const center = worldToScreen(view, object.position);
  const sx = view.scale * object.scale.x;
  const sy = view.scale * object.scale.y;

  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.rotate(degToRad(object.rotation) + viewRotation(view));
  ctx.lineWidth = 1;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = palette.objectStroke;
  // Roof windows and dormers lie overhead: what stands below them stays visible
  const alpha = item.roofElement ? 0.45 : look === 'preview' ? 0.65 : 1;
  for (const part of planParts(item)) {
    const outline = partOutline(part);
    const fill = mixColor(part.color, palette.background, OBJECT_FADE);
    const translucent = part.opacity !== undefined && part.opacity < 1;
    tracePolygon(ctx, outline.outer, sx, sy);
    ctx.fillStyle = fill;
    ctx.globalAlpha = alpha * (translucent ? 0.35 : 1);
    ctx.fill();
    ctx.globalAlpha = item.roofElement ? 1 : alpha;
    ctx.stroke();
    ctx.globalAlpha = alpha;
    if (outline.hollow) {
      // Opening of a bathtub or basin: a little darker, with its own outline
      tracePolygon(ctx, outline.hollow, sx, sy);
      ctx.fillStyle = mixColor(fill, '#5f7280', 0.12);
      ctx.fill();
      ctx.stroke();
    }
  }
  if (decor) drawDecor(ctx, decor, view.scale, palette, alpha);
  ctx.restore();
  if (object.label && isPlaceholderId(object.catalogId)) drawObjectLabel(ctx, view, object, palette);

  if (look !== 'normal') {
    // Outline of the footprint: accent color for selection, preview and hover
    const corners = objectCorners(object).map((p) => worldToScreen(view, p));
    ctx.beginPath();
    corners.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.strokeStyle = palette.wallSelected;
    ctx.lineWidth = look === 'hover' ? 1.5 : 2;
    if (look === 'preview') ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** Smallest detail of the decoration that is worth drawing (px): no cutlery while the whole house is in view. */
const DECOR_DETAIL_PX = 3;

/** Plates, books, vases: at real size on the furniture, whose axes are already set. */
function drawDecor(ctx: CanvasRenderingContext2D, decor: CatalogItem, scale: number, palette: PlanPalette, alpha: number): void {
  ctx.globalAlpha = alpha;
  for (const part of planParts(decor)) {
    if (Math.max(part.w, part.d) * scale < DECOR_DETAIL_PX) continue;
    tracePolygon(ctx, partOutline(part).outer, scale, scale);
    ctx.fillStyle = mixColor(part.color, palette.background, OBJECT_FADE);
    ctx.fill();
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
  ctx.lineWidth = 1;
}

/**
 * Label of a placeholder (e.g. "Wärmepumpe"), upright in the middle of the object. Long labels wrap onto
 * several lines and get smaller as a whole when needed, instead of being squeezed sideways.
 */
function drawObjectLabel(ctx: CanvasRenderingContext2D, view: ViewState, object: PlacedObject, palette: PlanPalette): void {
  const { width, depth } = objectSize(object);
  const center = worldToScreen(view, object.position);
  // Upright box on screen: width and depth swap when the object (or the view) is turned by about 90°
  const turn = (((object.rotation + (view.rotation ?? 0)) % 180) + 180) % 180;
  const sideways = turn > 45 && turn < 135;
  const boxWidth = (sideways ? depth : width) * view.scale - 6;
  const boxHeight = (sideways ? width : depth) * view.scale - 4;
  const size = Math.max(9, Math.min(13, Math.min(width, depth) * view.scale * 0.35));
  const block = fitText(object.label ?? '', boxWidth, boxHeight, canvasMeasure(ctx, '600'), { size, minSize: 8 });
  if (!block) return;
  ctx.save();
  ctx.fillStyle = palette.roomText;
  drawTextBlock(ctx, block, center.x, center.y, '600');
  ctx.restore();
}

function tracePolygon(ctx: CanvasRenderingContext2D, points: readonly Vec2[], sx: number, sy: number): void {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * sx, p.y * sy) : ctx.lineTo(p.x * sx, p.y * sy)));
  ctx.closePath();
}

/** Distance (px) of the rotate handle in front of the object. */
const ROTATE_HANDLE_OFFSET_PX = 28;

export function objectHandles(object: PlacedObject, view: ViewState): ObjectHandles {
  // A stair made to measure is sized by its dimensions in the panel, so it has no corner handles
  // and a switch has the size it has
  const corners = object.catalogId === CUSTOM_STAIR_ID || objectItem(object).device ? [] : objectCorners(object);
  const { depth } = objectSize(object);
  const angle = degToRad(object.rotation);
  const front = { x: -Math.sin(angle), y: Math.cos(angle) };
  const anchor = {
    x: object.position.x + front.x * (depth / 2),
    y: object.position.y + front.y * (depth / 2),
  };
  // In front of the symbol of a switch, which is larger than the switch
  const offset = (ROTATE_HANDLE_OFFSET_PX + (objectItem(object).device ? 16 : 0)) / view.scale;
  if (objectItem(object).roofElement) return { corners, anchor, rotate: null };
  return { corners, anchor, rotate: { x: anchor.x + front.x * offset, y: anchor.y + front.y * offset } };
}

export type ObjectHandleId = { readonly type: 'rotate' } | { readonly type: 'corner'; readonly index: number };

export function drawObjectHandles(
  ctx: CanvasRenderingContext2D,
  view: ViewState,
  handles: ObjectHandles,
  hover: ObjectHandleId | null,
  palette: PlanPalette,
): void {
  if (handles.rotate) drawRotateHandle(ctx, worldToScreen(view, handles.anchor), worldToScreen(view, handles.rotate), hover?.type === 'rotate', palette);

  handles.corners.forEach((corner, index) => {
    const p = worldToScreen(view, corner);
    const isHover = hover?.type === 'corner' && hover.index === index;
    const size = isHover ? 11 : 9;
    ctx.beginPath();
    ctx.rect(p.x - size / 2, p.y - size / 2, size, size);
    ctx.fillStyle = isHover ? palette.wallSelected : palette.handle;
    ctx.fill();
    ctx.strokeStyle = palette.wallSelected;
    ctx.lineWidth = 2;
    ctx.stroke();
  });
}

/** Filled circle with a small circular arrow, on a line from the front of the object. */
function drawRotateHandle(ctx: CanvasRenderingContext2D, anchor: Vec2, rotate: Vec2, rotateHover: boolean, palette: PlanPalette): void {
  ctx.beginPath();
  ctx.moveTo(anchor.x, anchor.y);
  ctx.lineTo(rotate.x, rotate.y);
  ctx.strokeStyle = palette.wallSelected;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(rotate.x, rotate.y, rotateHover ? 10 : 9, 0, Math.PI * 2);
  ctx.fillStyle = palette.wallSelected;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(rotate.x, rotate.y, 4.5, -Math.PI * 0.9, Math.PI * 0.55);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  const tip = { x: rotate.x + 4.5 * Math.cos(Math.PI * 0.55), y: rotate.y + 4.5 * Math.sin(Math.PI * 0.55) };
  ctx.beginPath();
  ctx.moveTo(tip.x - 3, tip.y - 1);
  ctx.lineTo(tip.x, tip.y);
  ctx.lineTo(tip.x + 0.5, tip.y - 3.2);
  ctx.stroke();
}
