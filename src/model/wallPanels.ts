import { roofWall } from './roofWall';
import { openingInterval } from './openings';
import { type WallSide, wallSideRooms } from './surfaces';
import type { Floor, Id, Opening, Room, Wall, WallPanel } from './types';
import { wallLength } from './queries';

/**
 * Parts of a wall side with a surface of their own (Wall.panels, format 23): half-height tiles in a bathroom,
 * the plinth of the house, wooden fields between the windows. The last panel in the list lies on top.
 */

export const OPPOSITE: Readonly<Record<WallSide, WallSide>> = { left: 'right', right: 'left' };

/** Where a panel starts and ends along the wall, inside the wall (cm from its start). */
export function panelRange(wall: Wall, panel: Pick<WallPanel, 'from' | 'to'>): [from: number, to: number] {
  const length = wallLength(wall);
  const from = Math.min(Math.max(panel.from ?? 0, 0), length);
  return [from, Math.min(Math.max(panel.to ?? length, from), length)];
}

/** The panel at a point of a wall side, if any (u along the wall, h above the floor). */
export function panelAt(wall: Wall, side: WallSide, u: number, h: number): WallPanel | undefined {
  const panels = wall.panels ?? [];
  for (let i = panels.length - 1; i >= 0; i--) {
    const panel = panels[i]!;
    if (panel.side !== side || h < panel.bottom || h > panel.top) continue;
    const [from, to] = panelRange(wall, panel);
    if (u > from && u < to) return panel;
  }
  return undefined;
}

/** The same panels on the same faces when the wall is written from its other end. */
export function reversedPanels(wall: Wall): readonly WallPanel[] | undefined {
  const length = wallLength(wall);
  return wall.panels?.map(({ from, to, ...panel }) => ({
    ...panel,
    side: OPPOSITE[panel.side],
    ...(to !== undefined ? { from: length - to } : {}),
    ...(from !== undefined ? { to: length - from } : {}),
  }));
}

/** A stretch of one wall side; without from/to the whole wall. */
export interface WallSpan {
  readonly wall: Wall;
  readonly side: WallSide;
  readonly from?: number;
  readonly to?: number;
}

/** Every stretch of wall that looks into a room, also where a long wall passes several rooms. */
export function roomWallSpans(floor: Floor, room: Room): WallSpan[] {
  const spans: WallSpan[] = [];
  for (const wall of floor.walls) {
    const length = wallLength(wall);
    if (length < 1 || roofWall(wall)) continue;
    const dx = (wall.end.x - wall.start.x) / length;
    const dy = (wall.end.y - wall.start.y) / length;
    for (const side of ['left', 'right'] as const) {
      const sign = side === 'left' ? 1 : -1;
      let from = Infinity;
      let to = -Infinity;
      room.polygon.forEach((a, i) => {
        const b = room.polygon[(i + 1) % room.polygon.length]!;
        const distance = (p: typeof a) => sign * (-dy * (p.x - wall.start.x) + dx * (p.y - wall.start.y)) - wall.thickness / 2;
        if (Math.abs(distance(a)) > 1 || Math.abs(distance(b)) > 1) return;
        const along = [a, b].map((p) => dx * (p.x - wall.start.x) + dy * (p.y - wall.start.y));
        from = Math.min(from, ...along);
        to = Math.max(to, ...along);
      });
      if (Math.min(to, length) - Math.max(from, 0) < 1) continue;
      // Up to the corners of the house the panel simply covers the whole wall, also when the wall grows later
      const slack = 45;
      spans.push({ wall, side, ...(from > slack ? { from: Math.round(from) } : {}), ...(to < length - slack ? { to: Math.round(to) } : {}) });
    }
  }
  return spans;
}

/** Every wall side of a floor that does not face a room. */
export const facadeSpans = (floor: Floor): WallSpan[] =>
  floor.walls.flatMap((wall) => {
    if (roofWall(wall)) return [];
    const rooms = wallSideRooms(wall, floor.rooms);
    return (['left', 'right'] as const).filter((side) => !rooms[side]).map((side) => ({ wall, side }));
  });

/** A strip along the floor around a room or a house: one surface up to one height. */
export interface WallStrip {
  readonly materialId: Id;
  readonly height: number;
}

const near = (a: number | undefined, b: number | undefined) => (a === undefined || b === undefined ? a === b : Math.abs(a - b) < 2);
const isStripOf = (span: WallSpan) => (panel: WallPanel) =>
  panel.side === span.side && panel.bottom === 0 && near(panel.from, span.from) && near(panel.to, span.to);

/** The strip these wall sides share; null without one or when they differ. */
export function commonStrip(spans: readonly WallSpan[]): WallStrip | null {
  let strip: WallStrip | null = null;
  for (const span of spans) {
    const panel = span.wall.panels?.find(isStripOf(span));
    if (!panel || (strip && (strip.materialId !== panel.materialId || strip.height !== panel.top))) return null;
    strip = { materialId: panel.materialId, height: panel.top };
  }
  return strip;
}

/** Whether any of the wall sides has a strip (they may differ). */
export const hasStrip = (spans: readonly WallSpan[]): boolean => spans.some((span) => span.wall.panels?.some(isStripOf(span)));

/** New panels of all touched walls: the strip is put along the spans, replaced, or taken away (null). */
export function withStrip(spans: readonly WallSpan[], strip: WallStrip | null): Map<Id, readonly WallPanel[]> {
  const result = new Map<Id, readonly WallPanel[]>();
  for (const span of spans) {
    const others = (result.get(span.wall.id) ?? span.wall.panels ?? []).filter((panel) => !isStripOf(span)(panel));
    const own: WallPanel[] = strip
      ? [{ side: span.side, materialId: strip.materialId, bottom: 0, top: strip.height, ...(span.from !== undefined ? { from: span.from } : {}), ...(span.to !== undefined ? { to: span.to } : {}) }]
      : [];
    // Below the other panels, so a field in the facade stays on top of the plinth
    result.set(span.wall.id, [...own, ...others]);
  }
  return result;
}

/** A field as wide and high as the windows of a wall, from the first to the last one; without windows the middle third. */
export function windowField(wall: Wall, openings: readonly Opening[]): Pick<WallPanel, 'from' | 'to' | 'bottom' | 'top'> {
  const length = wallLength(wall);
  const windows = openings.filter((opening) => opening.wallId === wall.id && opening.kind === 'window');
  if (windows.length === 0) return { from: Math.round(length / 3), to: Math.round((2 * length) / 3), bottom: 0, top: wall.height };
  let from = Math.min(...windows.map((opening) => openingInterval(opening)[0]));
  let to = Math.max(...windows.map((opening) => openingInterval(opening)[1]));
  // One window alone: a wide field beside it on both sides
  if (windows.length === 1) [from, to] = [from - 60, to + 60];
  return {
    from: Math.round(Math.max(0, from)),
    to: Math.round(Math.min(length, to)),
    bottom: Math.min(...windows.map((opening) => opening.sillHeight)),
    top: Math.min(wall.height, Math.max(...windows.map((opening) => opening.sillHeight + opening.height))),
  };
}
