import { objectItem } from '../catalog/objectItem';
import { objectSize, planToObjectAxes } from '../catalog/placement';
import type { CatalogItem } from '../catalog/types';
import type { PlacedObject } from '../model/types';
import { degToRad } from '../utils/math';
import type { Vec2 } from '../utils/vec2';
import type { PlanPalette } from './renderer';
import { type ViewState, viewRotation, worldToScreen } from './viewport';

/**
 * Switches, sockets and other wall devices in the plan. At real size (8 × 1.4 cm) they would be a speck, so they are
 * drawn as the symbols of an electrical plan, at a size that can be read and tapped at any zoom.
 */

/** Size of a symbol on screen (px): grows with the plan, within limits. */
const LARGEST = 24;
const SMALLEST = 10;
const DRAWN_CM = 22;
/** Far out (the whole plot in view) they shrink after all, so they do not cover the rooms. */
const LARGEST_CM = 45;

const symbolSize = (scale: number): number =>
  Math.max(Math.min(SMALLEST, LARGEST_CM * scale), Math.min(LARGEST, DRAWN_CM * scale));

/** Ceiling devices are drawn around their middle, wall devices from their back into the room. */
const onCeiling = (item: CatalogItem): boolean => item.mount === 'ceiling';

export const isDevice = (object: PlacedObject): boolean => objectItem(object).device !== undefined;

/** How many symbols stand between a device and its wall, by object id (missing: none). */
export type DeviceStacks = ReadonlyMap<string, number>;

/**
 * A socket below a switch, a thermostat above it: from above they are in the same place. As in an electrical plan
 * their symbols stand one behind the other then, the lowest device at the wall.
 */
export function deviceStacks(objects: readonly PlacedObject[], view: ViewState): DeviceStacks {
  const reach = (symbolSize(view.scale) / view.scale) * 0.7;
  const placed = objects.filter((object) => isDevice(object) && !onCeiling(objectItem(object))).sort((a, b) => a.elevation - b.elevation);
  const stacks = new Map<string, number>();
  placed.forEach((object, index) => {
    const taken = new Set<number>();
    for (const other of placed.slice(0, index)) {
      if (other.rotation !== object.rotation) continue;
      const local = planToObjectAxes(object, other.position);
      if (Math.abs(local.x) < reach && Math.abs(local.y) < 6) taken.add(stacks.get(other.id) ?? 0);
    }
    let level = 0;
    while (taken.has(level)) level += 1;
    if (level) stacks.set(object.id, level);
  });
  return stacks;
}

/** Whether the symbol of a device is under the pointer (`tolerance` in cm). */
export function deviceContains(object: PlacedObject, p: Vec2, view: ViewState, tolerance: number, stack = 0): boolean {
  const size = symbolSize(view.scale) / view.scale;
  const local = planToObjectAxes(object, p);
  const back = onCeiling(objectItem(object)) ? -size / 2 : stack * size - objectSize(object).depth / 2;
  return Math.abs(local.x) <= size / 2 + tolerance && local.y >= back - tolerance && local.y <= back + size + tolerance;
}

/** The middle of the symbol in the plan (cm): where the lines to its lamps start. */
export function deviceCenter(object: PlacedObject, view: ViewState, stack = 0): Vec2 {
  if (onCeiling(objectItem(object))) return object.position;
  const reach = (symbolSize(view.scale) / view.scale) * (stack + 0.5) - objectSize(object).depth / 2;
  const angle = degToRad(object.rotation);
  return { x: object.position.x - Math.sin(angle) * reach, y: object.position.y + Math.cos(angle) * reach };
}

export function drawDevice(
  ctx: CanvasRenderingContext2D,
  view: ViewState,
  object: PlacedObject,
  palette: PlanPalette,
  look: 'normal' | 'hover' | 'selected' | 'preview',
  stack = 0,
): void {
  const item = objectItem(object);
  const size = symbolSize(view.scale);
  const color = look === 'normal' ? palette.deviceStroke : palette.wallSelected;
  const center = worldToScreen(view, object.position);
  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.rotate(degToRad(object.rotation) + viewRotation(view));
  // From here on: x along the wall, y from the wall into the room, 1 = the size of the symbol
  ctx.translate(0, onCeiling(item) ? -size / 2 : stack * size - (objectSize(object).depth / 2) * view.scale);
  ctx.scale(size, size);
  ctx.globalAlpha = look === 'preview' ? 0.7 : 1;
  if (look === 'selected' || look === 'preview') {
    ctx.beginPath();
    ctx.roundRect(-0.58, -0.08, 1.16, 1.16, 0.2);
    ctx.fillStyle = palette.roomSelected;
    ctx.fill();
  }
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.3, size * 0.075) / size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  SYMBOLS[item.device!.symbol](ctx, item, palette);
  ctx.restore();
}

type Ctx = CanvasRenderingContext2D;
type Draw = (ctx: Ctx, item: CatalogItem, palette: PlanPalette) => void;

const line = (ctx: Ctx, ...points: ReadonlyArray<readonly [number, number]>): void => {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
};
const circle = (ctx: Ctx, x: number, y: number, r: number, fill?: string): void => {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) {
    const own = ctx.fillStyle;
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.fillStyle = own;
  }
  ctx.stroke();
};
const arrowHead = (ctx: Ctx, x: number, y: number, up: boolean): void => {
  const tip = up ? y - 0.16 : y + 0.16;
  ctx.beginPath();
  ctx.moveTo(x - 0.13, y);
  ctx.lineTo(x + 0.13, y);
  ctx.lineTo(x, tip);
  ctx.closePath();
  ctx.fill();
};

/** Socket outlets of an item, counted on the model itself. */
const outlets = (item: CatalogItem): number => Math.max(1, item.parts.filter((part) => part.shape === 'lathe').length);

const SYMBOLS: Record<NonNullable<CatalogItem['device']>['symbol'], Draw> = {
  // A ring on the wall with one arm per key
  switch: (ctx, item, palette) => {
    const keys = item.device!.keys;
    circle(ctx, 0, 0.24, 0.17, palette.background);
    const arms = keys.length === 1 ? [0.75] : keys.length === 2 ? [-0.75, 0.75] : [-0.95, 0, 0.95];
    arms.forEach((angle, i) => {
      const at = (r: number, side = 0): [number, number] => [Math.sin(angle) * r + Math.cos(angle) * side, 0.24 + Math.cos(angle) * r - Math.sin(angle) * side];
      line(ctx, at(0.17), at(0.68), at(0.68, angle < 0 ? -0.2 : 0.2));
      if (keys[i]!.kind === 'shade') arrowHead(ctx, at(0.45)[0], at(0.45)[1] - 0.02, false);
    });
    if (keys[0]?.kind === 'dimmer') line(ctx, [-0.42, 0.62], [-0.12, 0.62], [-0.12, 0.88], [-0.42, 0.62]);
  },
  shade: (ctx, _item, palette) => {
    circle(ctx, 0, 0.45, 0.38, palette.background);
    arrowHead(ctx, 0, 0.4, true);
    arrowHead(ctx, 0, 0.5, false);
    line(ctx, [0, 0], [0, 0.07]);
  },
  // Schuko: the open bowl with the bar of the earth contact, one behind the other for several
  socket: (ctx, item) => {
    const count = outlets(item);
    line(ctx, [0, 0], [0, 0.24]);
    line(ctx, [-0.3, 0.24], [0.3, 0.24]);
    for (let i = 0; i < count; i++) {
      ctx.beginPath();
      ctx.arc(0, 0.6 + i * 0.17, 0.36, Math.PI, Math.PI * 2);
      ctx.stroke();
    }
  },
  data: (ctx, _item, palette) => {
    line(ctx, [0, 0], [0, 0.22]);
    ctx.beginPath();
    ctx.rect(-0.34, 0.22, 0.68, 0.56);
    ctx.save();
    ctx.fillStyle = palette.background;
    ctx.fill();
    ctx.restore();
    ctx.stroke();
    line(ctx, [-0.18, 0.62], [-0.18, 0.42], [0.18, 0.42], [0.18, 0.62]);
  },
  climate: (ctx, _item, palette) => {
    circle(ctx, 0, 0.46, 0.4, palette.background);
    circle(ctx, 0, 0.62, 0.09);
    line(ctx, [0, 0.52], [0, 0.22]);
  },
  bell: (ctx, _item, palette) => {
    line(ctx, [0, 0], [0, 0.18]);
    ctx.beginPath();
    ctx.arc(0, 0.54, 0.36, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.save();
    ctx.fillStyle = palette.background;
    ctx.fill();
    ctx.restore();
    ctx.stroke();
    circle(ctx, 0, 0.7, 0.07);
  },
  sensor: (ctx, _item, palette) => {
    circle(ctx, 0, 0.5, 0.4, palette.background);
    circle(ctx, 0, 0.5, 0.16);
  },
};

/** What the selected switch operates: from its symbol to every lamp and shutter of this floor. */
export interface DeviceLinks {
  readonly from: Vec2;
  readonly to: readonly Vec2[];
}

export function drawDeviceLinks(ctx: CanvasRenderingContext2D, view: ViewState, links: DeviceLinks, palette: PlanPalette): void {
  const from = worldToScreen(view, links.from);
  ctx.save();
  ctx.strokeStyle = palette.wallSelected;
  for (const target of links.to) {
    const to = worldToScreen(view, target);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(to.x, to.y, 7, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}
