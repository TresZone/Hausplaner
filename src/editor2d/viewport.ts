import type { Bounds } from '../utils/geometry';
import { clamp } from '../utils/math';
import type { Vec2 } from '../utils/vec2';

/**
 * Camera of the 2D plan: `scale` = screen pixels per centimeter,
 * `offsetX/offsetY` = screen position (CSS px) of the world origin.
 */
export interface ViewState {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

export const MIN_SCALE = 0.02; // 1 m = 2 px
export const MAX_SCALE = 20; // 1 cm = 20 px

export const DEFAULT_VIEW: ViewState = { scale: 0.5, offsetX: 120, offsetY: 120 };

export const worldToScreen = (view: ViewState, p: Vec2): Vec2 => ({
  x: p.x * view.scale + view.offsetX,
  y: p.y * view.scale + view.offsetY,
});

export const screenToWorld = (view: ViewState, p: Vec2): Vec2 => ({
  x: (p.x - view.offsetX) / view.scale,
  y: (p.y - view.offsetY) / view.scale,
});

/** Zooms by `factor` while keeping the world point under `anchor` (screen px) fixed. */
export function zoomAt(view: ViewState, anchor: Vec2, factor: number): ViewState {
  const scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
  const world = screenToWorld(view, anchor);
  return { scale, offsetX: anchor.x - world.x * scale, offsetY: anchor.y - world.y * scale };
}

export const panBy = (view: ViewState, dx: number, dy: number): ViewState => ({
  ...view,
  offsetX: view.offsetX + dx,
  offsetY: view.offsetY + dy,
});

/** View that shows `bounds` completely inside a canvas of the given size. */
export function fitBounds(bounds: Bounds, width: number, height: number, padding = 60): ViewState {
  const w = Math.max(bounds.maxX - bounds.minX, 100);
  const h = Math.max(bounds.maxY - bounds.minY, 100);
  const scale = clamp(
    Math.min((width - 2 * padding) / w, (height - 2 * padding) / h),
    MIN_SCALE,
    MAX_SCALE,
  );
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return { scale, offsetX: width / 2 - cx * scale, offsetY: height / 2 - cy * scale };
}
