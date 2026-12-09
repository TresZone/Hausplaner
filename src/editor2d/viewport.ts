import type { Bounds } from '../utils/geometry';
import { clamp } from '../utils/math';
import type { Vec2 } from '../utils/vec2';

/**
 * Camera of the 2D plan: `scale` = screen pixels per centimeter,
 * `offsetX/offsetY` = screen position (CSS px) of the world origin,
 * `rotation` = how far the plan is turned on screen (degrees, clockwise; missing = 0). Turning the view
 * changes nothing in the model, it only shows the plan from another side.
 */
export interface ViewState {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly rotation?: number;
}

/** Turn of the view in radians (clockwise on screen). */
export const viewRotation = (view: ViewState): number => ((view.rotation ?? 0) * Math.PI) / 180;

const turn = (p: Vec2, radians: number): Vec2 => {
  if (radians === 0) return p;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
};

export const MIN_SCALE = 0.02; // 1 m = 2 px
export const MAX_SCALE = 20; // 1 cm = 20 px

export const DEFAULT_VIEW: ViewState = { scale: 0.5, offsetX: 120, offsetY: 120 };

export const worldToScreen = (view: ViewState, p: Vec2): Vec2 => {
  const r = turn(p, viewRotation(view));
  return { x: r.x * view.scale + view.offsetX, y: r.y * view.scale + view.offsetY };
};

export const screenToWorld = (view: ViewState, p: Vec2): Vec2 =>
  turn({ x: (p.x - view.offsetX) / view.scale, y: (p.y - view.offsetY) / view.scale }, -viewRotation(view));

/** View with `world` shown at the screen point `anchor` (keeps scale and rotation). */
function placeAt(view: ViewState, world: Vec2, anchor: Vec2): ViewState {
  const r = turn(world, viewRotation(view));
  return { ...view, offsetX: anchor.x - r.x * view.scale, offsetY: anchor.y - r.y * view.scale };
}

/** Zooms by `factor` while keeping the world point under `anchor` (screen px) fixed. */
export function zoomAt(view: ViewState, anchor: Vec2, factor: number): ViewState {
  const scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
  const world = screenToWorld(view, anchor);
  return placeAt({ ...view, scale }, world, anchor);
}

/** Turns the view to `degrees` (clockwise) around the screen point `anchor`, which stays where it is. */
export function rotateViewAt(view: ViewState, anchor: Vec2, degrees: number): ViewState {
  const world = screenToWorld(view, anchor);
  const normalized = ((degrees % 360) + 360) % 360;
  const rotation = Math.round(normalized * 1000) / 1000;
  const next: ViewState = { scale: view.scale, offsetX: view.offsetX, offsetY: view.offsetY, ...(rotation > 0 && rotation < 360 ? { rotation } : {}) };
  return placeAt(next, world, anchor);
}

/** Within this many degrees of a right angle, turning the view by hand snaps to it (a straight plan is easy to hit). */
export const VIEW_SNAP_DEGREES = 4;

/** Turn of the view after turning by hand: snaps to 0°, 90°, 180° and 270° when close, 0 … < 360 otherwise. */
export function snapViewRotation(degrees: number, tolerance = VIEW_SNAP_DEGREES): number {
  const normalized = ((degrees % 360) + 360) % 360;
  const nearest = Math.round(normalized / 90) * 90;
  const value = Math.abs(normalized - nearest) <= tolerance ? nearest % 360 : normalized;
  return Math.round(value * 10) / 10;
}

/** Smallest difference between two angles in degrees (−180 … 180). */
export function angleDelta(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

export const panBy = (view: ViewState, dx: number, dy: number): ViewState => ({
  ...view,
  offsetX: view.offsetX + dx,
  offsetY: view.offsetY + dy,
});

/** View that shows `bounds` completely inside a canvas of the given size (turned by `rotation` degrees). */
export function fitBounds(bounds: Bounds, width: number, height: number, padding = 60, rotation = 0): ViewState {
  const radians = (rotation * Math.PI) / 180;
  const corners = [
    { x: bounds.minX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.maxY },
    { x: bounds.minX, y: bounds.maxY },
  ].map((p) => turn(p, radians));
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const turned = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  const w = Math.max(turned.maxX - turned.minX, 100);
  const h = Math.max(turned.maxY - turned.minY, 100);
  const scale = clamp(
    Math.min((width - 2 * padding) / w, (height - 2 * padding) / h),
    MIN_SCALE,
    MAX_SCALE,
  );
  const cx = (turned.minX + turned.maxX) / 2;
  const cy = (turned.minY + turned.maxY) / 2;
  const view = { scale, offsetX: width / 2 - cx * scale, offsetY: height / 2 - cy * scale };
  return rotation ? { ...view, rotation } : view;
}
