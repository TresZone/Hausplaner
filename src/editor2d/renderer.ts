import { boxesOverlap, canvasMeasure, drawTextBlock, fitText, keepApart, rotatedLabelBox, type ScreenBox, type TextBlock } from './textLayout';
import type { AtticPlan } from '../model/atticPlan';
import { floorDecor } from '../model/decor';
import { isPlatform } from '../model/platforms';
import { roomAreaSquareMeters } from '../model/rooms';
import { wallSideRooms } from '../model/surfaces';
import { type Opening, type Parcel, type PlacedObject, type Room, type SiteArea, type SiteAreaKind, type TerrainPoint, type Wall } from '../model/types';
import { type ContourSegment, formatTerrainHeight } from '../model/terrain';
import { parcelArea } from '../model/parcels';
import { type BoundaryRun, arcLabel, boundaryRuns } from '../model/boundaryRuns';
import { neighbourHeightText } from '../model/surroundings';
import { boundsOf, labelPoint } from '../utils/geometry';
import { formatMeters, formatSquareMeters } from '../utils/format';
import { type Vec2, add, angleOf, cross, distance, normalize, perp, scale, sub } from '../utils/vec2';
import { doorLeaf, type OpeningFrame, openingFrame } from './openingGeometry';
import { findCatalogItem } from '../catalog/catalog';
import { lineItem } from '../catalog/items/exterior';
import { LIFT_SLIDE_FRAME, doorLayout, isPassage, slideTravel } from '../catalog/doors';
import type { SiteToolKind } from './editorState';
import type { SnapResult } from './snapping';
import { type ViewState, screenToWorld, viewRotation, worldToScreen } from './viewport';
import { panelRange } from '../model/wallPanels';
import { wallLength } from '../model/queries';
import { DEFAULT_MATERIALS, findSurfaceMaterial } from '../catalog/materials';
import { computeJointCaps, computeWallOutlines, type JointCap, type WallOutline } from '../model/wallOutlines';
import { type DeviceLinks, deviceStacks, drawDeviceLinks, isDevice } from './deviceSymbols';
import { type ObjectHandleId, type ObjectHandles, drawObject, drawObjectHandles } from './furnitureRenderer';

export const DRAFT_WALL_ID = '__draft__';

/** Colors of the plan for the light and the dark theme. */
export const PLAN_PALETTES = {
  light: {
    background: '#f6f5f1',
    gridMinor: '#e6e4dd',
    gridMajor: '#cfccc2',
    axis: '#b9b4a6',
    wallFill: '#5d5d5a',
    wallStroke: '#1f1f1d',
    wallHover: '#7c7c78',
    wallSelected: '#2f6fe0',
    draftFill: 'rgba(47, 111, 224, 0.45)',
    dimension: '#9a4a17',
    dimensionDraft: '#2f6fe0',
    handle: '#ffffff',
    snap: '#e0362f',
    labelBackground: 'rgba(246, 245, 241, 0.92)',
    roomFill: 'rgba(222, 205, 170, 0.35)',
    roomSelected: 'rgba(47, 111, 224, 0.16)',
    roomHover: 'rgba(222, 205, 170, 0.6)',
    roomText: '#3d3a33',
    opening: '#1f1f1d',
    openingInvalid: '#e0362f',
    glass: '#4d8fd1',
    objectStroke: '#5b564d',
    /** Switches and sockets: the red-brown of electrical plans. */
    deviceStroke: '#a8321f',
    plotLine: '#c8641e',
    plotFill: 'rgba(200, 100, 30, 0.05)',
    neighbourLine: '#a7a196',
    contour: '#8d6b3c',
    slopeLine: '#7a5aa6',
  },
  dark: {
    background: '#1b1d21',
    gridMinor: '#25282d',
    gridMajor: '#33373e',
    axis: '#4a4f57',
    wallFill: '#b9b6ad',
    wallStroke: '#e8e6e0',
    wallHover: '#d6d3cb',
    wallSelected: '#5b8cff',
    draftFill: 'rgba(91, 140, 255, 0.45)',
    dimension: '#e39a5c',
    dimensionDraft: '#7aa2ff',
    handle: '#1b1d21',
    snap: '#ff6b5e',
    labelBackground: 'rgba(27, 29, 33, 0.9)',
    roomFill: 'rgba(160, 140, 105, 0.16)',
    roomSelected: 'rgba(91, 140, 255, 0.2)',
    roomHover: 'rgba(160, 140, 105, 0.3)',
    roomText: '#e6e3dc',
    opening: '#e8e6e0',
    openingInvalid: '#ff6b5e',
    glass: '#6fb0ef',
    objectStroke: '#d9d4ca',
    deviceStroke: '#ff9a80',
    plotLine: '#f09a4f',
    plotFill: 'rgba(240, 154, 79, 0.06)',
    neighbourLine: '#5d626b',
    contour: '#c4a477',
    slopeLine: '#b79be0',
  },
} as const;

export type PlanPalette = { readonly [K in keyof (typeof PLAN_PALETTES)['light']]: string };


export interface DraftWall {
  readonly start: Vec2;
  readonly end: Vec2;
  readonly thickness: number;
}

/** Look of garden areas in the plan, and their names (also used by the UI). */
export const SITE_KINDS: ReadonlyArray<{ readonly id: SiteAreaKind; readonly name: string; readonly color: string }> = [
  { id: 'lawn', name: 'Rasen', color: '#8dbb68' },
  { id: 'terrace', name: 'Terrasse', color: '#b98c5f' },
  { id: 'paving', name: 'Weg / Pflaster', color: '#a9a49b' },
  { id: 'gravel', name: 'Kies', color: '#d2c7b1' },
  { id: 'bed', name: 'Beet', color: '#86624a' },
  { id: 'water', name: 'Wasser', color: '#5a9fcf' },
  { id: 'road', name: 'Straße', color: '#6b6e73' },
  { id: 'sidewalk', name: 'Gehweg', color: '#bdb8ae' },
  { id: 'neighbour', name: 'Nachbarhaus', color: '#8f949b' },
];

/** Drawing order in the plan: streets at the bottom, neighbouring houses on top of everything else. */
const SITE_LAYER: Partial<Record<SiteAreaKind, number>> = { road: -2, sidewalk: -1, neighbour: 1 };
const siteLayer = (area: SiteArea) => SITE_LAYER[area.kind] ?? 0;

export const siteKindInfo = (kind: SiteAreaKind) => SITE_KINDS.find((entry) => entry.id === kind) ?? SITE_KINDS[0]!;

/** Everything the garden tool can draw: the areas and hedges along a line. */
export const SITE_TOOL_KINDS: ReadonlyArray<{ readonly id: SiteToolKind; readonly name: string; readonly color: string }> = [
  ...SITE_KINDS,
  { id: 'hedge', name: 'Hecke, Zaun oder Mauer ziehen', color: '#4a7440' },
  { id: 'height', name: 'Höhenpunkt', color: '#8d6b3c' },
];

/** Garden area being drawn: placed corners and the corner that follows the cursor. */
export interface SiteDraft {
  readonly points: readonly Vec2[];
  readonly cursor: Vec2 | null;
  readonly kind: SiteToolKind;
  /** Along a line: what it becomes (see LINE_ITEMS). */
  readonly lineItemId?: string;
}

export interface RenderInput {
  /** Draw the grid (default true; off for exports). */
  readonly grid?: boolean;
  /** Walls of the floor below, drawn faintly as orientation (Phase 7). */
  readonly lowerWalls: readonly Wall[];
  /** Holes in this floor where stairs come up from below (plan cm). */
  readonly stairwells: readonly (readonly Vec2[])[];
  /** Railings around the stairwells (plan cm). */
  readonly railings: ReadonlyArray<readonly [Vec2, Vec2]>;
  /** Garden areas (only on the ground floor). */
  readonly siteAreas: readonly SiteArea[];
  /** Land parcels of the real plot (only on the ground floor, format 6). */
  readonly parcels?: readonly Parcel[];
  /** Aerial photo under the plan (only on the ground floor): the image and the plan points of its corners. */
  readonly aerial?: PlanImage | null;
  /** Direction of north (clockwise degrees from up) for the north arrow; null/missing: no arrow. */
  readonly north?: number | null;
  readonly siteDraft: SiteDraft | null;
  /** Height points of the ground (only on the ground floor, format 12). */
  readonly terrainPoints?: readonly TerrainPoint[];
  /** Contour lines of the ground (only on the ground floor, format 12). */
  readonly contours?: readonly ContourSegment[];
  /** Canvas size in CSS pixels. */
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly palette: PlanPalette;
  readonly view: ViewState;
  readonly walls: readonly Wall[];
  readonly openings: readonly Opening[];
  readonly rooms: readonly Room[];
  readonly objects: readonly PlacedObject[];
  /** Rooms under a sloped roof: height lines and living areas (format 20). */
  readonly attic?: AtticPlan | null;
  /** Selected walls, openings, rooms and furniture. */
  readonly selectedIds: ReadonlySet<string>;
  readonly hoverId: string | null;
  readonly showDimensions: boolean;
  /** Inner walls get their length at any zoom (printed plans); otherwise only when zoomed in or selected. */
  readonly innerDimensions?: boolean;
  readonly gridSize: number;
  readonly draft: DraftWall | null;
  readonly snap: SnapResult | null;
  readonly handles: readonly Vec2[];
  readonly hoverHandle: Vec2 | null;
  /** Door/window that follows the mouse while the door or window tool is active. */
  readonly openingPreview: OpeningPreview | null;
  /** Last point of the wall chain being drawn (marked so touch users see where the next wall starts). */
  readonly chainPoint: Vec2 | null;
  /** Furniture that follows the mouse while placing an item from the catalog. */
  readonly objectPreview: PlacedObject | null;
  /** The selected switch with everything it operates. */
  readonly deviceLinks?: DeviceLinks | null;
  /** Rotate and resize handles of the selected piece of furniture. */
  readonly objectHandles: ObjectHandles | null;
  readonly hoverObjectHandle: ObjectHandleId | null;
  /** "Haus platzieren": frame around the house with the turning handle. */
  readonly houseFrame?: HouseFrame | null;
}

/** An image lying flat under the plan, e.g. the aerial photo: its corners in the plan (cm). */
export interface PlanImage {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  readonly nw: Vec2;
  readonly ne: Vec2;
  readonly sw: Vec2;
}

/** Frame around the house while it is placed on the plot (plan cm). */
export interface HouseFrame {
  readonly corners: readonly Vec2[];
  readonly center: Vec2;
  /** Round handle to turn the house. */
  readonly handle: Vec2;
  /** Shown next to the handle, e.g. "12,5°" while turning. */
  readonly label?: string | null;
}

export interface OpeningPreview {
  readonly wall: Wall;
  readonly opening: Opening;
  readonly valid: boolean;
}

/** Draws the complete 2D plan. Pure function of its input (the model is never changed here). */
export function renderPlan(ctx: CanvasRenderingContext2D, input: RenderInput): void {
  const COLORS = input.palette;
  const { width, height, pixelRatio, view } = input;
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, width, height);

  if (input.grid !== false) drawGrid(ctx, input);
  if (input.aerial) drawPlanImage(ctx, view, input.aerial, COLORS.background === PLAN_PALETTES.dark.background ? 0.7 : 0.9);
  drawParcelAreas(ctx, view, input);
  drawSite(ctx, view, input);
  drawContours(ctx, view, input);
  drawParcelLines(ctx, view, input);
  drawLowerFloor(ctx, view, input);

  const walls: Wall[] = [...input.walls];
  if (input.draft && distance(input.draft.start, input.draft.end) > 0.5) {
    walls.push({ id: DRAFT_WALL_ID, ...input.draft, height: 0 });
  }
  const wallSource = input.draft ? walls : input.walls;
  const outlines = computeWallOutlines(wallSource);
  const caps = computeJointCaps(wallSource);

  drawWalls(ctx, view, walls, outlines, caps, input);
  drawWallPanels(ctx, view, walls);

  // Openings: first cut the gaps into the walls, then rooms, then the door/window symbols on top.
  const wallById = new Map(input.walls.map((wall) => [wall.id, wall]));
  const placed: Array<{ wall: Wall; opening: Opening; color: string }> = [];
  for (const opening of input.openings) {
    const wall = wallById.get(opening.wallId);
    if (!wall) continue;
    const color = input.selectedIds.has(opening.id)
      ? COLORS.wallSelected
      : opening.id === input.hoverId
        ? COLORS.wallHover
        : COLORS.opening;
    placed.push({ wall, opening, color });
  }
  const preview = input.openingPreview;
  if (preview) {
    placed.push({
      wall: preview.wall,
      opening: preview.opening,
      color: preview.valid ? COLORS.wallSelected : COLORS.openingInvalid,
    });
  }
  for (const item of placed) cutOpening(ctx, view, openingFrame(item.wall, item.opening), COLORS, item.opening.corner);
  drawRooms(ctx, view, input);
  drawStairwells(ctx, view, input);
  const decor = floorDecor(input);
  const stacks = deviceStacks(input.objects, view);
  const drawAll = (objects: readonly PlacedObject[]) => {
    for (const object of objects) {
      const look = input.selectedIds.has(object.id) ? 'selected' : object.id === input.hoverId ? 'hover' : 'normal';
      drawObject(ctx, view, object, COLORS, look, decor.get(object.id), stacks.get(object.id));
    }
  };
  // Balconies lie under what stands on them, their railings in between
  drawAll(input.objects.filter(isPlatform));
  drawRailings(ctx, view, input);
  // Switches and sockets come last: the furniture in front of them must not hide them
  drawAll(input.objects.filter((object) => !isPlatform(object) && !isDevice(object)));
  drawAll(input.objects.filter(isDevice));
  if (input.attic) drawAtticLines(ctx, view, input.attic, COLORS);
  if (input.objectPreview) drawObject(ctx, view, input.objectPreview, COLORS, 'preview');
  for (const item of placed) drawOpeningSymbol(ctx, view, item.wall, item.opening, item.color, COLORS, input.rooms);

  const parcelLabels = drawParcelNames(ctx, view, input);

  const centroid = centroidOf(input.walls);
  // Room names come first: wall lengths that would cover them leave out their number
  const roomLabels = layoutRoomLabels(ctx, view, input);
  if (input.showDimensions) {
    // Dimension labels also keep clear of each other; outer walls first, the longest first
    const avoid = [...roomLabels.map((label) => label.box), ...parcelLabels];
    for (const wall of dimensionedWalls(view, input)) {
      const box = drawWallDimension(ctx, view, wall, centroid, COLORS.dimension, COLORS, avoid);
      if (box) avoid.push(box);
    }
  }
  const draftWall = walls.find((wall) => wall.id === DRAFT_WALL_ID);
  if (draftWall) drawWallDimension(ctx, view, draftWall, centroid, COLORS.dimensionDraft, COLORS);

  // Distances of the selected / previewed opening to the wall ends
  for (const opening of input.openings) {
    const wall = wallById.get(opening.wallId);
    if (wall && input.selectedIds.has(opening.id)) drawOpeningDimensions(ctx, view, wall, opening, centroid, COLORS);
  }
  if (preview) drawOpeningDimensions(ctx, view, preview.wall, preview.opening, centroid, COLORS);

  drawRoomLabels(ctx, input, roomLabels);
  drawTerrainPoints(ctx, view, input);

  drawSiteDraft(ctx, view, input);
  if (input.houseFrame) drawHouseFrame(ctx, view, input.houseFrame, input);
  if (input.deviceLinks) drawDeviceLinks(ctx, view, input.deviceLinks, COLORS);
  if (input.objectHandles) drawObjectHandles(ctx, view, input.objectHandles, input.hoverObjectHandle, COLORS);
  drawHandles(ctx, view, input.chainPoint ? [...input.handles, input.chainPoint] : input.handles, input.hoverHandle, COLORS);
  if (input.snap) drawSnapIndicator(ctx, view, input.snap, COLORS);
  if (input.north !== undefined && input.north !== null) drawNorthArrow(ctx, view, input.north, input);
}

/** Dashed lines where the slopes are 1 m and 2 m high, and the ridge of rooms open up to it. */
function drawAtticLines(ctx: CanvasRenderingContext2D, view: ViewState, attic: AtticPlan, COLORS: PlanPalette): void {
  const line = (a: Vec2, b: Vec2) => {
    const p = worldToScreen(view, a);
    const q = worldToScreen(view, b);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
    return Math.hypot(q.x - p.x, q.y - p.y);
  };
  ctx.save();
  ctx.strokeStyle = COLORS.slopeLine;
  for (const { height, segments } of attic.lines) {
    ctx.lineWidth = height === 200 ? 1.4 : 1;
    ctx.setLineDash(height === 200 ? [9, 5] : [3, 4]);
    let longest: { segment: readonly [Vec2, Vec2]; length: number } | null = null;
    for (const segment of segments) {
      const length = line(segment[0], segment[1]);
      if (!longest || length > longest.length) longest = { segment, length };
    }
    if (!longest || longest.length < 90) continue;
    // Label near one end, where furniture and room names are rarely in the way
    const { segment: [a, b] } = longest;
    const start = worldToScreen(view, a);
    const end = worldToScreen(view, b);
    const t = Math.min(0.5, 30 / longest.length);
    const steep = Math.abs(end.y - start.y) > Math.abs(end.x - start.x);
    ctx.setLineDash([]);
    drawLabel(ctx, { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t }, steep ? -Math.PI / 2 : 0, `${height / 100} m`, COLORS.slopeLine, Infinity, COLORS);
  }
  if (attic.ridge) {
    ctx.lineWidth = 1;
    ctx.setLineDash([12, 4, 2, 4]);
    line(attic.ridge[0], attic.ridge[1]);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- real plot (format 6)

/** Draws an image whose corners lie at plan points (follows zoom, panning and the turned plan). */
export function drawPlanImage(ctx: CanvasRenderingContext2D, view: ViewState, plan: PlanImage, opacity: number): void {
  const nw = worldToScreen(view, plan.nw);
  const ne = worldToScreen(view, plan.ne);
  const sw = worldToScreen(view, plan.sw);
  if (plan.width <= 0 || plan.height <= 0) return;
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.transform(
    (ne.x - nw.x) / plan.width,
    (ne.y - nw.y) / plan.width,
    (sw.x - nw.x) / plan.height,
    (sw.y - nw.y) / plan.height,
    nw.x,
    nw.y,
  );
  ctx.drawImage(plan.image, 0, 0, plan.width, plan.height);
  ctx.restore();
}

/** "Haus platzieren": dashed frame around the house, a stem up to the turning handle and the handle. */
function drawHouseFrame(ctx: CanvasRenderingContext2D, view: ViewState, frame: HouseFrame, input: RenderInput): void {
  const accent = input.palette.wallSelected;
  const corners = frame.corners.map((p) => worldToScreen(view, p));
  ctx.save();
  ctx.beginPath();
  corners.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.setLineDash([8, 5]);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);
  const handle = worldToScreen(view, frame.handle);
  const top = worldToScreen(view, scale(add(frame.corners[0]!, frame.corners[1]!), 0.5));
  ctx.beginPath();
  ctx.moveTo(top.x, top.y);
  ctx.lineTo(handle.x, handle.y);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(handle.x, handle.y, HOUSE_HANDLE_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = input.palette.background;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.stroke();
  // Turning arrow inside the handle
  ctx.beginPath();
  ctx.arc(handle.x, handle.y, HOUSE_HANDLE_RADIUS - 6, -Math.PI * 0.85, Math.PI * 0.35);
  ctx.stroke();
  const tip = { x: handle.x + Math.cos(Math.PI * 0.35) * (HOUSE_HANDLE_RADIUS - 6), y: handle.y + Math.sin(Math.PI * 0.35) * (HOUSE_HANDLE_RADIUS - 6) };
  ctx.beginPath();
  ctx.moveTo(tip.x - 5, tip.y - 1);
  ctx.lineTo(tip.x, tip.y);
  ctx.lineTo(tip.x + 1, tip.y - 5);
  ctx.stroke();
  // Cross in the middle: the house turns around it
  const center = worldToScreen(view, frame.center);
  ctx.beginPath();
  ctx.moveTo(center.x - 6, center.y);
  ctx.lineTo(center.x + 6, center.y);
  ctx.moveTo(center.x, center.y - 6);
  ctx.lineTo(center.x, center.y + 6);
  ctx.stroke();
  if (frame.label) {
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const text = frame.label;
    const width = ctx.measureText(text).width + 12;
    const x = handle.x + HOUSE_HANDLE_RADIUS + 6;
    ctx.fillStyle = input.palette.background;
    ctx.fillRect(x, handle.y - 11, width, 22);
    ctx.fillStyle = accent;
    ctx.fillText(text, x + 6, handle.y);
  }
  ctx.restore();
}

/** Radius of the round handle that turns the house (screen px). */
export const HOUSE_HANDLE_RADIUS = 16;

/** Faint fill of the own plot, under the garden areas. */
function drawParcelAreas(ctx: CanvasRenderingContext2D, view: ViewState, input: RenderInput): void {
  for (const parcel of input.parcels ?? []) {
    if (!parcel.main || parcel.polygon.length < 3) continue;
    ctx.beginPath();
    tracePoints(ctx, view, parcel.polygon);
    ctx.fillStyle = input.palette.plotFill;
    ctx.fill();
  }
}

/**
 * Plot boundaries over the garden: neighbours thin and dashed, the own plot strong with its corner stones,
 * the length of each side and its name and area.
 */
function drawParcelLines(ctx: CanvasRenderingContext2D, view: ViewState, input: RenderInput): void {
  const parcels = input.parcels ?? [];
  if (parcels.length === 0) return;
  const COLORS = input.palette;
  ctx.save();
  for (const parcel of parcels) {
    if (parcel.main || parcel.polygon.length < 3) continue;
    ctx.beginPath();
    tracePoints(ctx, view, parcel.polygon);
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = COLORS.neighbourLine;
    ctx.lineWidth = 1;
    ctx.stroke();
    const bounds = screenBounds(view, parcel.polygon);
    if (parcel.number && bounds && bounds.maxX - bounds.minX > 50 && bounds.maxY - bounds.minY > 20) {
      const label = worldToScreen(view, labelPoint(parcel.polygon));
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COLORS.neighbourLine;
      ctx.fillText(parcel.number, label.x, label.y);
    }
  }
  ctx.setLineDash([]);
  for (const parcel of parcels) {
    if (!parcel.main || parcel.polygon.length < 3) continue;
    ctx.beginPath();
    tracePoints(ctx, view, parcel.polygon);
    ctx.strokeStyle = COLORS.plotLine;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
    // Boundary stones at the corners; the many short pieces of a curve get none in between
    const runs = boundaryRuns(parcel.polygon);
    ctx.fillStyle = COLORS.background;
    for (const corner of runs.map((run) => run.points[0]!)) {
      const s = worldToScreen(view, corner);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    if (input.showDimensions) drawParcelSides(ctx, view, runs, signedAreaOf(parcel.polygon) > 0, COLORS);
  }
  ctx.restore();
}

/** Name and area of the own plot, drawn over the garden and its furniture so nothing covers it. */
function drawParcelNames(ctx: CanvasRenderingContext2D, view: ViewState, input: RenderInput): ScreenBox[] {
  const boxes: ScreenBox[] = [];
  ctx.save();
  for (const parcel of input.parcels ?? []) {
    if (!parcel.main || parcel.polygon.length < 3) continue;
    const box = drawParcelName(ctx, view, parcel, input.palette);
    if (box) boxes.push(box);
  }
  ctx.restore();
  return boxes;
}

/**
 * Side lengths outside the plot, only for sides long enough on screen. A curve (many short pieces in the
 * registry) gets one label with its length along the curve and its radius.
 */
function drawParcelSides(
  ctx: CanvasRenderingContext2D,
  view: ViewState,
  runs: readonly BoundaryRun[],
  clockwise: boolean,
  COLORS: PlanPalette,
): void {
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const run of runs) {
    if (run.length * view.scale < 70) continue;
    // Directions on screen (the view may be turned); turning keeps the polygon's orientation
    const sa = worldToScreen(view, run.points[0]!);
    const sb = worldToScreen(view, run.points[run.points.length - 1]!);
    const direction = normalize(sub(sb, sa));
    // Outside of the plot: to the left of the side for a clockwise polygon (on screen), otherwise to the right
    const outward = scale(perp(direction), clockwise ? -1 : 1);
    const middle = worldToScreen(view, pointAlong(run.points, run.length / 2));
    const at = add(middle, scale(outward, 12));
    let angle = angleOf(direction);
    if (angle > Math.PI / 2) angle -= Math.PI;
    if (angle < -Math.PI / 2) angle += Math.PI;
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.rotate(angle);
    const text = run.kind === 'arc' ? arcLabel(run) : formatMeters(run.length);
    const width = ctx.measureText(text).width + 6;
    ctx.fillStyle = COLORS.labelBackground;
    ctx.fillRect(-width / 2, -7, width, 14);
    ctx.fillStyle = COLORS.plotLine;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
}

/** Point at `at` (cm) along a polyline. */
function pointAlong(points: readonly Vec2[], at: number): Vec2 {
  let left = at;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const length = distance(a, b);
    if (left <= length && length > 0) return add(a, scale(sub(b, a), left / length));
    left -= length;
  }
  return points[points.length - 1]!;
}

function signedAreaOf(polygon: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** Name and area just inside the top of the plot (the house usually stands in its middle). */
function drawParcelName(ctx: CanvasRenderingContext2D, view: ViewState, parcel: Parcel, COLORS: PlanPalette): ScreenBox | null {
  const bounds = boundsOf(parcel.polygon);
  if (!bounds || (bounds.maxX - bounds.minX) * view.scale < 120) return null;
  const top = worldToScreen(view, { x: (bounds.minX + bounds.maxX) / 2, y: bounds.minY });
  const text = `${parcel.label} · ${formatSquareMeters(parcelArea(parcel))}`;
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(text).width + 10;
  const y = top.y + 18;
  ctx.fillStyle = COLORS.labelBackground;
  ctx.fillRect(top.x - width / 2, y - 9, width, 18);
  ctx.fillStyle = COLORS.plotLine;
  ctx.fillText(text, top.x, y);
  return rotatedLabelBox({ x: top.x, y }, 0, width, 18);
}

/**
 * Small compass beside the top right corner of the own plot (it moves with the plan, so no button covers it):
 * the arrow points north.
 */
function drawNorthArrow(ctx: CanvasRenderingContext2D, view: ViewState, degrees: number, input: RenderInput): void {
  const COLORS = input.palette;
  const main = input.parcels?.find((parcel) => parcel.main);
  const bounds = main && boundsOf(main.polygon);
  if (!bounds) return;
  const corner = worldToScreen(view, { x: bounds.maxX, y: bounds.minY });
  const center = { x: corner.x + 30, y: corner.y + 6 };
  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.beginPath();
  ctx.arc(0, 0, 17, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.labelBackground;
  ctx.fill();
  ctx.strokeStyle = COLORS.gridMajor;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.rotate((degrees * Math.PI) / 180 + viewRotation(view));
  ctx.beginPath();
  ctx.moveTo(0, -12);
  ctx.lineTo(5, 4);
  ctx.lineTo(0, 1);
  ctx.lineTo(-5, 4);
  ctx.closePath();
  ctx.fillStyle = COLORS.plotLine;
  ctx.fill();
  ctx.font = '600 9px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.roomText;
  ctx.fillText('N', 0, 10);
  ctx.restore();
}

// ---------------------------------------------------------------- garden, floor below, stairwells (Phase 7)

function tracePoints(ctx: CanvasRenderingContext2D, view: ViewState, points: readonly Vec2[]): void {
  points.forEach((p, index) => {
    const s = worldToScreen(view, p);
    if (index === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  });
  ctx.closePath();
}

function drawSite(ctx: CanvasRenderingContext2D, view: ViewState, input: RenderInput): void {
  const COLORS = input.palette;
  const dark = COLORS.background === PLAN_PALETTES.dark.background;
  const areas = [...input.siteAreas].sort((a, b) => siteLayer(a) - siteLayer(b));
  for (const area of areas) {
    if (area.polygon.length < 3) continue;
    const info = siteKindInfo(area.kind);
    const neighbour = area.kind === 'neighbour';
    ctx.beginPath();
    tracePoints(ctx, view, area.polygon);
    // Over the aerial photo the garden is only tinted, so the real ground shows through
    ctx.globalAlpha = neighbour ? (dark ? 0.6 : 0.75) : input.aerial ? 0.25 : dark ? 0.35 : 0.5;
    ctx.fillStyle = info.color;
    ctx.fill();
    ctx.globalAlpha = 1;
    const selected = input.selectedIds.has(area.id);
    ctx.strokeStyle = selected ? COLORS.wallSelected : area.id === input.hoverId ? COLORS.wallHover : info.color;
    ctx.lineWidth = selected ? 2 : 1;
    ctx.stroke();
    if (neighbour) hatch(ctx, view, area.polygon, dark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.16)');
    if (area.roof) {
      // Ridges, hips and valleys of the real roof (format 21)
      ctx.beginPath();
      for (const face of area.roof) tracePoints(ctx, view, face);
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.4)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // Name in the middle when there is room for it; neighbouring houses also say how tall they are
    const bounds = screenBounds(view, area.polygon);
    if (bounds && bounds.maxX - bounds.minX > 60 && bounds.maxY - bounds.minY > 24) {
      const label = worldToScreen(view, labelPoint(area.polygon));
      const twoLines = neighbour && bounds.maxX - bounds.minX > 100 && bounds.maxY - bounds.minY > 40;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = COLORS.roomText;
      ctx.globalAlpha = 0.75;
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(info.name, label.x, twoLines ? label.y - 7 : label.y);
      if (twoLines) {
        ctx.font = '11px system-ui, sans-serif';
        ctx.fillText(neighbourHeightText(area), label.x, label.y + 8);
      }
      ctx.globalAlpha = 1;
    }
  }
}

/** Diagonal lines inside a polygon (neighbouring houses: built, but not ours). */
function hatch(ctx: CanvasRenderingContext2D, view: ViewState, polygon: readonly Vec2[], color: string): void {
  const bounds = screenBounds(view, polygon);
  if (!bounds) return;
  ctx.save();
  ctx.beginPath();
  tracePoints(ctx, view, polygon);
  ctx.clip();
  ctx.beginPath();
  const spacing = 8;
  const height = bounds.maxY - bounds.minY;
  for (let x = bounds.minX - height; x < bounds.maxX; x += spacing) {
    ctx.moveTo(x, bounds.maxY);
    ctx.lineTo(x + height, bounds.minY);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- terrain (format 12)

/** Contour lines: thin, whole meters a little stronger, each whole meter labeled once near the middle. */
function drawContours(ctx: CanvasRenderingContext2D, view: ViewState, input: RenderInput): void {
  const contours = input.contours ?? [];
  if (contours.length === 0) return;
  ctx.save();
  ctx.strokeStyle = input.palette.contour;
  for (const major of [false, true]) {
    ctx.beginPath();
    for (const segment of contours) {
      if (segment.major !== major) continue;
      const a = worldToScreen(view, segment.a);
      const b = worldToScreen(view, segment.b);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.globalAlpha = major ? 0.85 : 0.5;
    ctx.lineWidth = major ? 1.4 : 0.8;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // One label per whole meter: on the piece of the line nearest to the middle of the screen
  const middle = { x: input.width / 2, y: input.height / 2 };
  const best = new Map<number, { point: Vec2; angle: number; distance: number }>();
  for (const segment of contours) {
    if (!segment.major) continue;
    const a = worldToScreen(view, segment.a);
    const b = worldToScreen(view, segment.b);
    const point = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (point.x < 20 || point.y < 20 || point.x > input.width - 20 || point.y > input.height - 20) continue;
    const d = distance(point, middle);
    const known = best.get(segment.height);
    if (!known || d < known.distance) {
      let angle = Math.atan2(b.y - a.y, b.x - a.x);
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      best.set(segment.height, { point, angle, distance: d });
    }
  }
  ctx.font = '10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [height, label] of best) {
    const text = formatTerrainHeight(height);
    ctx.save();
    ctx.translate(label.point.x, label.point.y);
    ctx.rotate(label.angle);
    const w = ctx.measureText(text).width + 6;
    ctx.fillStyle = input.palette.labelBackground;
    ctx.fillRect(-w / 2, -7, w, 14);
    ctx.fillStyle = input.palette.contour;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/** Height points: a small cross in a circle and the height next to it. */
function drawTerrainPoints(ctx: CanvasRenderingContext2D, view: ViewState, input: RenderInput): void {
  const points = input.terrainPoints ?? [];
  if (points.length === 0) return;
  ctx.save();
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const point of points) {
    const s = worldToScreen(view, point.position);
    if (s.x < -60 || s.y < -20 || s.x > input.width + 60 || s.y > input.height + 20) continue;
    const selected = input.selectedIds.has(point.id);
    const color = selected ? input.palette.wallSelected : point.id === input.hoverId ? input.palette.wallHover : input.palette.contour;
    ctx.beginPath();
    ctx.arc(s.x, s.y, selected ? 7 : 6, 0, Math.PI * 2);
    ctx.fillStyle = input.palette.handle;
    ctx.fill();
    ctx.lineWidth = selected ? 2.5 : 1.5;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s.x - 4, s.y);
    ctx.lineTo(s.x + 4, s.y);
    ctx.moveTo(s.x, s.y - 4);
    ctx.lineTo(s.x, s.y + 4);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    const text = formatTerrainHeight(point.height);
    const w = ctx.measureText(text).width + 6;
    ctx.fillStyle = input.palette.labelBackground;
    ctx.fillRect(s.x + 9, s.y - 8, w, 16);
    ctx.fillStyle = color;
    ctx.fillText(text, s.x + 12, s.y);
  }
  ctx.restore();
}

function drawSiteDraft(ctx: CanvasRenderingContext2D, view: ViewState, input: RenderInput): void {
  const draft = input.siteDraft;
  if (!draft || draft.kind === 'height') return;
  const points = draft.cursor ? [...draft.points, draft.cursor] : [...draft.points];
  if (points.length === 0) return;
  if (draft.kind === 'hedge') {
    drawHedgeDraft(ctx, view, input, points);
    return;
  }
  const info = siteKindInfo(draft.kind);
  ctx.beginPath();
  points.forEach((p, index) => {
    const s = worldToScreen(view, p);
    if (index === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  });
  if (points.length >= 3) {
    ctx.closePath();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = info.color;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = input.palette.wallSelected;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);
  // Corners; the first one is larger: click it to close the area
  draft.points.forEach((p, index) => {
    const s = worldToScreen(view, p);
    ctx.beginPath();
    ctx.arc(s.x, s.y, index === 0 ? 7 : 4, 0, Math.PI * 2);
    ctx.fillStyle = index === 0 ? input.palette.wallSelected : input.palette.handle;
    ctx.fill();
    ctx.strokeStyle = input.palette.wallSelected;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });
}

/** Hedge, fence or wall being drawn: a band as wide as it will be along the line, and its points. */
function drawHedgeDraft(ctx: CanvasRenderingContext2D, view: ViewState, input: RenderInput, points: readonly Vec2[]): void {
  const draft = input.siteDraft!;
  ctx.beginPath();
  points.forEach((p, index) => {
    const s = worldToScreen(view, p);
    if (index === 0) ctx.moveTo(s.x, s.y);
    else ctx.lineTo(s.x, s.y);
  });
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.55;
  const line = lineItem(draft.lineItemId ?? 'hedge');
  ctx.strokeStyle = line.color;
  ctx.lineWidth = Math.max(4, findCatalogItem(line.id).depth * view.scale);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = input.palette.wallSelected;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);
  draft.points.forEach((p, index) => {
    const s = worldToScreen(view, p);
    ctx.beginPath();
    ctx.arc(s.x, s.y, index === 0 ? 7 : 4, 0, Math.PI * 2);
    ctx.fillStyle = index === 0 ? input.palette.wallSelected : input.palette.handle;
    ctx.fill();
    ctx.strokeStyle = input.palette.wallSelected;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });
}

/** Walls of the floor below as a faint outline, so the new floor can be drawn on top of them. */
function drawLowerFloor(ctx: CanvasRenderingContext2D, view: ViewState, input: RenderInput): void {
  if (input.lowerWalls.length === 0) return;
  const outlines = computeWallOutlines(input.lowerWalls);
  ctx.beginPath();
  for (const outline of outlines.values()) tracePolygon(ctx, view, outline);
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = input.palette.wallFill;
  ctx.fill();
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle = input.palette.wallFill;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

/** Openings in the floor where stairs come up: crossed out like "Luftraum" in a German plan. */
function drawStairwells(ctx: CanvasRenderingContext2D, view: ViewState, input: RenderInput): void {
  for (const hole of input.stairwells) {
    if (hole.length < 3) continue;
    ctx.beginPath();
    tracePoints(ctx, view, hole);
    ctx.fillStyle = input.palette.background;
    ctx.fill();
    ctx.strokeStyle = input.palette.wallStroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Diagonal cross
    const bounds = boundsOf(hole);
    if (!bounds) continue;
    ctx.save();
    ctx.beginPath();
    tracePoints(ctx, view, hole);
    ctx.clip();
    const a = worldToScreen(view, { x: bounds.minX, y: bounds.minY });
    const b = worldToScreen(view, { x: bounds.maxX, y: bounds.maxY });
    const c = worldToScreen(view, { x: bounds.maxX, y: bounds.minY });
    const d = worldToScreen(view, { x: bounds.minX, y: bounds.maxY });
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.6;
    ctx.stroke();
    ctx.restore();
  }
}

/** Railings around stairwells and voids and on balconies. */
function drawRailings(ctx: CanvasRenderingContext2D, view: ViewState, input: RenderInput): void {
  ctx.strokeStyle = input.palette.wallStroke;
  ctx.lineWidth = Math.max(2, 4 * view.scale);
  ctx.beginPath();
  for (const [a, b] of input.railings) {
    const sa = worldToScreen(view, a);
    const sb = worldToScreen(view, b);
    ctx.moveTo(sa.x, sa.y);
    ctx.lineTo(sb.x, sb.y);
  }
  ctx.stroke();
}

// ---------------------------------------------------------------- grid

const MINOR_STEPS = [1, 5, 10, 25, 50, 100, 500, 1000, 5000, 10000];
const MAJOR_STEPS = [100, 500, 1000, 5000, 10000, 50000];

function drawGrid(ctx: CanvasRenderingContext2D, input: RenderInput): void {
  const COLORS = input.palette;
  const { view, width, height } = input;
  const minor = MINOR_STEPS.find((step) => step >= input.gridSize && step * view.scale >= 8) ?? 10000;
  const major =
    MAJOR_STEPS.find((step) => step >= minor * 2 && step % minor === 0 && step * view.scale >= 40) ?? 50000;

  // World rectangle that covers the whole (possibly turned) canvas
  const screenCorners = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ].map((p) => screenToWorld(view, p));
  const visible = boundsOf(screenCorners) ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const turned = viewRotation(view) !== 0;
  /** Screen line for a world line; straight views snap to whole pixels so lines stay crisp. */
  const line = (from: Vec2, to: Vec2) => {
    const a = worldToScreen(view, from);
    const b = worldToScreen(view, to);
    if (turned) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    } else if (a.x === b.x) {
      ctx.moveTo(Math.round(a.x) + 0.5, a.y);
      ctx.lineTo(Math.round(b.x) + 0.5, b.y);
    } else {
      ctx.moveTo(a.x, Math.round(a.y) + 0.5);
      ctx.lineTo(b.x, Math.round(b.y) + 0.5);
    }
  };

  const drawLines = (step: number, color: string) => {
    ctx.beginPath();
    for (let x = Math.ceil(visible.minX / step) * step; x <= visible.maxX; x += step) {
      line({ x, y: visible.minY }, { x, y: visible.maxY });
    }
    for (let y = Math.ceil(visible.minY / step) * step; y <= visible.maxY; y += step) {
      line({ x: visible.minX, y }, { x: visible.maxX, y });
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();
  };
  drawLines(minor, COLORS.gridMinor);
  drawLines(major, COLORS.gridMajor);

  // Origin axes
  ctx.beginPath();
  line({ x: 0, y: visible.minY }, { x: 0, y: visible.maxY });
  line({ x: visible.minX, y: 0 }, { x: visible.maxX, y: 0 });
  ctx.strokeStyle = COLORS.axis;
  ctx.stroke();
}

// ---------------------------------------------------------------- walls

function tracePolygon(ctx: CanvasRenderingContext2D, view: ViewState, outline: WallOutline | JointCap): void {
  outline.forEach((corner, index) => {
    const p = worldToScreen(view, corner);
    if (index === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
}

function drawWalls(
  ctx: CanvasRenderingContext2D,
  view: ViewState,
  walls: readonly Wall[],
  outlines: ReadonlyMap<string, WallOutline>,
  caps: ReadonlyMap<string, readonly JointCap[]>,
  input: RenderInput,
): void {
  const COLORS = input.palette;
  // Trick for clean junctions: stroke every outline first, then fill all of them on top.
  // Inner edges where walls overlap get covered, only the outer contour stays visible.
  ctx.beginPath();
  for (const wall of walls) {
    const outline = outlines.get(wall.id);
    if (outline && wall.id !== DRAFT_WALL_ID) tracePolygon(ctx, view, outline);
  }
  // Joint caps close the center of joints where three or more walls meet.
  // They lie fully inside the wall contour, so their edges get covered by the fill as well.
  for (const [wallId, wallCaps] of caps) {
    if (wallId === DRAFT_WALL_ID) continue;
    for (const cap of wallCaps) tracePolygon(ctx, view, cap);
  }
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = COLORS.wallStroke;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = COLORS.wallFill;
  ctx.fill();

  for (const wall of walls) {
    const outline = outlines.get(wall.id);
    if (!outline) continue;
    let fill: string | null = null;
    if (wall.id === DRAFT_WALL_ID) fill = COLORS.draftFill;
    else if (input.selectedIds.has(wall.id)) fill = COLORS.wallSelected;
    else if (wall.id === input.hoverId) fill = COLORS.wallHover;
    if (!fill) continue;
    ctx.beginPath();
    tracePolygon(ctx, view, outline);
    ctx.fillStyle = fill;
    ctx.fill();
    if (wall.id === DRAFT_WALL_ID) {
      ctx.strokeStyle = COLORS.wallSelected;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
}

/** Fields with a surface of their own (Wall.panels) as a colored line along their side of the wall. */
function drawWallPanels(ctx: CanvasRenderingContext2D, view: ViewState, walls: readonly Wall[]): void {
  ctx.lineWidth = 3;
  ctx.lineCap = 'butt';
  for (const wall of walls) {
    const length = wallLength(wall);
    if (!wall.panels || length < 1) continue;
    const direction = { x: (wall.end.x - wall.start.x) / length, y: (wall.end.y - wall.start.y) / length };
    for (const panel of wall.panels) {
      const [from, to] = panelRange(wall, panel);
      const offset = ((panel.side === 'left' ? 1 : -1) * wall.thickness) / 2;
      const point = (u: number) =>
        worldToScreen(view, { x: wall.start.x + direction.x * u - direction.y * offset, y: wall.start.y + direction.y * u + direction.x * offset });
      const [a, b] = [point(from), point(to)];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = findSurfaceMaterial(panel.materialId, DEFAULT_MATERIALS.wall).color;
      ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------- dimensions

function centroidOf(walls: readonly Wall[]): Vec2 | null {
  if (walls.length === 0) return null;
  let x = 0;
  let y = 0;
  for (const wall of walls) {
    x += wall.start.x + wall.end.x;
    y += wall.start.y + wall.end.y;
  }
  return { x: x / (walls.length * 2), y: y / (walls.length * 2) };
}

/** Side of the wall facing away from the plan's center (+1 = wall's left normal, −1 = right). */
function outerSide(wall: Wall, centroid: Vec2 | null): 1 | -1 {
  if (!centroid) return 1;
  const direction = normalize(sub(wall.end, wall.start));
  const mid = scale(add(wall.start, wall.end), 0.5);
  const toMid = sub(mid, centroid);
  const normal = perp(direction);
  return toMid.x * normal.x + toMid.y * normal.y < 0 ? -1 : 1;
}

/** From this zoom on (px per cm, 1 m = 60 px) inner walls get their length too; before, only when selected. */
export const INNER_DIMENSION_SCALE = 0.6;

/**
 * Walls whose length the plan shows: outer walls always, inner walls (rooms on both sides) only when zoomed
 * in or selected, so their dimension lines do not run through the rooms of a small plan. Outer and long
 * walls come first, so their labels win where labels would overlap.
 */
export function dimensionedWalls(
  view: Pick<ViewState, 'scale'>,
  input: Pick<RenderInput, 'walls' | 'rooms' | 'selectedIds' | 'hoverId' | 'innerDimensions'>,
): Wall[] {
  const zoomed = input.innerDimensions === true || view.scale >= INNER_DIMENSION_SCALE;
  const entries = input.walls.map((wall) => {
    const sides = wallSideRooms(wall, input.rooms);
    const inner = sides.left !== null && sides.right !== null;
    return { wall, inner, length: distance(wall.start, wall.end) };
  });
  return entries
    .filter(({ wall, inner }) => !inner || zoomed || input.selectedIds.has(wall.id) || input.hoverId === wall.id)
    .sort((a, b) => Number(a.inner) - Number(b.inner) || b.length - a.length)
    .map((entry) => entry.wall);
}

/** Wall length, placed on the side facing away from the plan's center; returns where its label went. */
function drawWallDimension(
  ctx: CanvasRenderingContext2D,
  view: ViewState,
  wall: Wall,
  centroid: Vec2 | null,
  color: string,
  COLORS: PlanPalette,
  avoid: readonly ScreenBox[] = [],
): ScreenBox | null {
  const side = outerSide(wall, centroid);
  return drawDimension(ctx, view, wall.start, wall.end, side, (wall.thickness / 2) * view.scale, 18, color, COLORS, avoid);
}

/** Chain dimension: wall start → opening → wall end, on the inner side of the wall. */
function drawOpeningDimensions(
  ctx: CanvasRenderingContext2D,
  view: ViewState,
  wall: Wall,
  opening: Opening,
  centroid: Vec2 | null,
  COLORS: PlanPalette,
): void {
  const frame = openingFrame(wall, opening);
  const side = outerSide(wall, centroid) === 1 ? -1 : 1;
  const half = (wall.thickness / 2) * view.scale;
  const points = [wall.start, frame.a, frame.b, wall.end];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (distance(a, b) > 0.5) drawDimension(ctx, view, a, b, side, half, 16, COLORS.dimensionDraft, COLORS);
  }
}

/**
 * Dimension line parallel to a–b with extension lines and architectural ticks.
 * `side` picks the side relative to a→b, `startPx` is where the extension lines begin (e.g. wall face).
 */
function drawDimension(
  ctx: CanvasRenderingContext2D,
  view: ViewState,
  worldA: Vec2,
  worldB: Vec2,
  side: 1 | -1,
  startPx: number,
  gapPx: number,
  color: string,
  COLORS: PlanPalette,
  avoid: readonly ScreenBox[] = [],
): ScreenBox | null {
  const a = worldToScreen(view, worldA);
  const b = worldToScreen(view, worldB);
  const screenLength = distance(a, b);
  if (screenLength < 24) return null;

  const direction = normalize(sub(b, a));
  const normal = scale(perp(direction), side);
  const lineOffset = startPx + gapPx;
  const p1 = add(a, scale(normal, lineOffset));
  const p2 = add(b, scale(normal, lineOffset));

  ctx.beginPath();
  for (const base of [a, b]) {
    const from = add(base, scale(normal, startPx + 3));
    const to = add(base, scale(normal, lineOffset + 5));
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
  }
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  const tick = scale(normalize(add(direction, normal)), 5);
  for (const p of [p1, p2]) {
    ctx.moveTo(p.x - tick.x, p.y - tick.y);
    ctx.lineTo(p.x + tick.x, p.y + tick.y);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.stroke();

  const label = formatMeters(distance(worldA, worldB));
  const mid = scale(add(p1, p2), 0.5);
  let angle = angleOf(direction);
  if (angle > Math.PI / 2 || angle <= -Math.PI / 2) angle += Math.PI;
  return drawLabel(ctx, mid, angle, label, color, screenLength, COLORS, avoid);
}

// ---------------------------------------------------------------- openings

/** Erases the wall where the opening is (slightly wider than the wall to also remove its outline). */
function cutOpening(ctx: CanvasRenderingContext2D, view: ViewState, frame: OpeningFrame, COLORS: PlanPalette, corner?: Opening['corner']): void {
  const across = frame.halfThickness + 2 / view.scale;
  // A corner window leaves nothing of the corner itself
  const a = corner === 'start' ? add(frame.a, scale(frame.direction, -across)) : frame.a;
  const b = corner === 'end' ? add(frame.b, scale(frame.direction, across)) : frame.b;
  const corners = [
    add(a, scale(frame.normal, across)),
    add(b, scale(frame.normal, across)),
    add(b, scale(frame.normal, -across)),
    add(a, scale(frame.normal, -across)),
  ].map((p) => worldToScreen(view, p));
  ctx.beginPath();
  corners.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = COLORS.background;
  ctx.fill();
}

function drawOpeningSymbol(
  ctx: CanvasRenderingContext2D,
  view: ViewState,
  wall: Wall,
  opening: Opening,
  color: string,
  COLORS: PlanPalette,
  rooms: readonly Room[],
): void {
  const frame = openingFrame(wall, opening);
  const s = (p: Vec2) => worldToScreen(view, p);
  const across = (p: Vec2, amount: number) => s(add(p, scale(frame.normal, amount)));
  const t = frame.halfThickness;

  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  // Jambs (the wall's end faces next to the opening)
  for (const jamb of [frame.a, frame.b]) {
    if (opening.corner === (jamb === frame.a ? 'start' : 'end')) continue;
    const p = across(jamb, t);
    const q = across(jamb, -t);
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
  }
  ctx.stroke();

  if (opening.kind === 'window') {
    // Frame outline on both faces plus the glass in the middle
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const offset of [t, -t]) {
      const p = across(frame.a, offset);
      const q = across(frame.b, offset);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();
    ctx.beginPath();
    for (const offset of [t * 0.15, -t * 0.15]) {
      const p = across(frame.a, offset);
      const q = across(frame.b, offset);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    ctx.strokeStyle = color === COLORS.opening ? COLORS.glass : color;
    ctx.stroke();
    return;
  }

  if (isPassage(opening)) {
    // Open doorway: only the edges of the lintel above, dashed like everything above the cut
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    for (const offset of [t, -t]) {
      const p = across(frame.a, offset);
      const q = across(frame.b, offset);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    return;
  }
  if (opening.doorStyle === 'garage') {
    drawGarageDoorSymbol(ctx, view, wall, opening, rooms);
    return;
  }
  if (opening.doorStyle === 'sliding' || opening.doorStyle === 'lift-slide') {
    drawSlidingDoorSymbol(ctx, view, wall, opening, rooms, color === COLORS.opening ? COLORS.glass : color);
    return;
  }

  // Door: leaf opened by 90° and the swing arc
  const leaf = doorLeaf(frame, opening);
  const hinge = s(leaf.hinge);
  const leafEnd = s(leaf.leafEnd);
  const closedEnd = s(leaf.closedEnd);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(hinge.x, hinge.y);
  ctx.lineTo(leafEnd.x, leafEnd.y);
  ctx.stroke();

  const from = sub(leafEnd, hinge);
  const to = sub(closedEnd, hinge);
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.arc(hinge.x, hinge.y, distance(hinge, leafEnd), angleOf(from), angleOf(to), cross(from, to) < 0);
  ctx.stroke();
  ctx.setLineDash([]);
}

/**
 * Garage door: the closed door as a bold line on the wall face it hangs on, and the open door under the
 * ceiling as a dashed outline (where it runs to when opened). Stroke color is set by the caller.
 */
function drawGarageDoorSymbol(ctx: CanvasRenderingContext2D, view: ViewState, wall: Wall, opening: Opening, rooms: readonly Room[]): void {
  const layout = doorLayout(wall, opening, rooms);
  if (!layout) return;
  const s = (p: Vec2) => worldToScreen(view, p);
  const half = scale(layout.direction, layout.width / 2);
  const face = add(layout.hinge, scale(layout.swing, layout.thickness / 2));
  const a = s(sub(face, half));
  const b = s(add(face, half));
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  // Open: lies flat under the ceiling, as deep as the door is high
  const reach = scale(layout.swing, layout.height);
  const c = s(add(add(face, half), reach));
  const d = s(add(sub(face, half), reach));
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.lineTo(d.x, d.y);
  ctx.lineTo(a.x, a.y);
  ctx.stroke();
  ctx.setLineDash([]);
}

/**
 * Sliding door: the closed leaf as a bold line in front of the wall and its way as a dashed line with an
 * arrow head. Lift-and-slide door: the frame like a window, the two panes on their tracks and an arrow for
 * the sliding pane. Stroke color is set by the caller; `glass` colors the glass panes.
 */
function drawSlidingDoorSymbol(
  ctx: CanvasRenderingContext2D,
  view: ViewState,
  wall: Wall,
  opening: Opening,
  rooms: readonly Room[],
  glass: string,
): void {
  const layout = doorLayout(wall, opening, rooms);
  if (!layout) return;
  const s = (p: Vec2) => worldToScreen(view, p);
  const line = (a: Vec2, b: Vec2) => {
    const p = s(a);
    const q = s(b);
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
  };
  const stroke = ctx.strokeStyle;
  const travel = slideTravel(layout);
  if (layout.style === 'lift-slide') {
    const half = layout.openingWidth / 2 - LIFT_SLIDE_FRAME;
    const t = layout.wallThickness / 2;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const offset of [t, -t]) {
      const across = scale(layout.swing, offset);
      line(add(add(layout.center, scale(layout.direction, -layout.openingWidth / 2)), across), add(add(layout.center, scale(layout.direction, layout.openingWidth / 2)), across));
    }
    ctx.stroke();
    // Fixed pane on the outer track, sliding pane on the inner track
    const inside = scale(layout.swing, layout.thickness / 2 + 0.5);
    const fixedFrom = add(layout.center, scale(layout.closed, half - layout.width));
    const fixedTo = add(layout.center, scale(layout.closed, half));
    const movingFrom = add(layout.center, scale(layout.closed, -half));
    const movingTo = add(movingFrom, scale(layout.closed, layout.width));
    ctx.strokeStyle = glass;
    ctx.lineWidth = 2;
    ctx.beginPath();
    line(sub(fixedFrom, inside), sub(fixedTo, inside));
    line(add(movingFrom, inside), add(movingTo, inside));
    ctx.stroke();
    ctx.strokeStyle = stroke;
    drawArrow(ctx, s(add(add(movingFrom, scale(inside, 3)), scale(layout.closed, layout.width * 0.2))), s(add(add(movingFrom, scale(inside, 3)), scale(layout.closed, layout.width * 0.2 + travel * 0.6))));
    return;
  }
  // Leaf in front of the wall, then its way along the wall
  const half = scale(layout.closed, layout.width / 2);
  const face = add(layout.hinge, scale(layout.swing, layout.thickness / 2));
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  line(sub(face, half), add(face, half));
  ctx.stroke();
  const ahead = scale(layout.swing, layout.thickness + 4);
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  line(add(face, half), add(add(face, half), scale(layout.closed, travel)));
  ctx.stroke();
  ctx.setLineDash([]);
  drawArrow(ctx, s(add(sub(face, scale(half, 0.6)), ahead)), s(add(add(face, scale(half, 0.6)), ahead)));
}

/** Line from `from` to `to` (screen px) with an arrow head at `to`. */
function drawArrow(ctx: CanvasRenderingContext2D, from: Vec2, to: Vec2): void {
  const length = distance(from, to);
  if (length < 6) return;
  const unit = scale(sub(to, from), 1 / length);
  const head = Math.min(7, length / 3);
  const left = add(to, add(scale(unit, -head), scale(perp(unit), head * 0.6)));
  const right = add(to, add(scale(unit, -head), scale(perp(unit), -head * 0.6)));
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.moveTo(left.x, left.y);
  ctx.lineTo(to.x, to.y);
  ctx.lineTo(right.x, right.y);
  ctx.stroke();
}

// ---------------------------------------------------------------- rooms

function traceRoom(ctx: CanvasRenderingContext2D, view: ViewState, room: Room): void {
  room.polygon.forEach((corner, index) => {
    const p = worldToScreen(view, corner);
    if (index === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
}

function drawRooms(ctx: CanvasRenderingContext2D, view: ViewState, input: RenderInput): void {
  const COLORS = input.palette;
  for (const room of input.rooms) {
    ctx.beginPath();
    traceRoom(ctx, view, room);
    ctx.fillStyle = input.selectedIds.has(room.id)
      ? COLORS.roomSelected
      : room.id === input.hoverId
        ? COLORS.roomHover
        : COLORS.roomFill;
    ctx.fill();
    if (input.selectedIds.has(room.id)) {
      ctx.strokeStyle = COLORS.wallSelected;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

/** Rectangle on screen (px) around a plan polygon; the view may be turned. */
function screenBounds(view: ViewState, polygon: readonly Vec2[]) {
  return boundsOf(polygon.map((p) => worldToScreen(view, p)));
}

interface RoomLabel {
  readonly room: Room;
  /** Middle of the label on screen. */
  readonly at: Vec2;
  readonly name: TextBlock | null;
  readonly area: string;
  /** Second line under a sloped roof: how much of it counts as living area. */
  readonly living: string | null;
  readonly box: ScreenBox;
}

/**
 * Where room names and areas go (middle of each room, hidden when the room is too small on screen). Bigger rooms
 * come first; a label that would cover another room's label is left out.
 */
function layoutRoomLabels(ctx: CanvasRenderingContext2D, view: ViewState, input: RenderInput): RoomLabel[] {
  const labels: Array<RoomLabel & { readonly size: number }> = [];
  for (const room of input.rooms) {
    const bounds = screenBounds(view, room.polygon);
    if (!bounds) continue;
    const screenWidth = bounds.maxX - bounds.minX;
    const screenHeight = bounds.maxY - bounds.minY;
    if (screenWidth < 60 || screenHeight < 34) continue;
    const at = worldToScreen(view, labelPoint(room.polygon));
    // Long names wrap (and get a little smaller if needed) instead of being squeezed sideways
    const name = fitText(room.name, screenWidth - 8, Math.min(screenHeight - 26, 52), canvasMeasure(ctx, '600'), { size: 13, minSize: 10 });
    const area = formatSquareMeters(roomAreaSquareMeters(room));
    const square = input.attic?.living.get(room.id);
    const living = square !== undefined && screenHeight >= 60 && square < roomAreaSquareMeters(room) - 0.05 ? `Wohnfläche ${formatSquareMeters(square)}` : null;
    ctx.font = '11px system-ui, sans-serif';
    const livingWidth = living ? ctx.measureText(living).width : 0;
    ctx.font = '12px system-ui, sans-serif';
    let width = Math.max(ctx.measureText(area).width, livingWidth);
    const measureName = canvasMeasure(ctx, '600');
    if (name) for (const line of name.lines) width = Math.max(width, measureName(line, name.size));
    const nameHeight = name ? name.lines.length * name.lineHeight : 0;
    const box = { minX: at.x - width / 2 - 2, maxX: at.x + width / 2 + 2, minY: at.y - 8 - nameHeight + 4, maxY: at.y + (living ? 31 : 16) };
    labels.push({ room, at, name, area, living, box, size: screenWidth * screenHeight });
  }
  return keepApart([...labels].sort((a, b) => b.size - a.size));
}

/** Room name and net area in the middle of each room. */
function drawRoomLabels(ctx: CanvasRenderingContext2D, input: RenderInput, labels: readonly RoomLabel[]): void {
  const COLORS = input.palette;
  for (const { room, at, name, area, living } of labels) {
    ctx.fillStyle = input.selectedIds.has(room.id) ? COLORS.wallSelected : COLORS.roomText;
    // The name's last line sits where a one-line name always sat; more lines grow upwards
    if (name) drawTextBlock(ctx, name, at.x, at.y - 8 - ((name.lines.length - 1) * name.lineHeight) / 2, '600');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(area, at.x, at.y + 9);
    if (living) {
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillText(living, at.x, at.y + 24);
    }
  }
}

function drawLabel(
  ctx: CanvasRenderingContext2D,
  at: Vec2,
  angle: number,
  text: string,
  color: string,
  maxWidth = Infinity,
  COLORS: PlanPalette,
  avoid: readonly ScreenBox[] = [],
): ScreenBox | null {
  ctx.save();
  ctx.font = '12px system-ui, sans-serif';
  const textWidth = ctx.measureText(text).width;
  const box = rotatedLabelBox(at, angle, textWidth + 6, 16);
  const covered = avoid.some((other) => boxesOverlap(other, box));
  const shown = textWidth + 8 <= maxWidth && !covered;
  ctx.translate(at.x, at.y);
  ctx.rotate(angle);
  if (shown) {
    ctx.fillStyle = COLORS.labelBackground;
    ctx.fillRect(-textWidth / 2 - 3, -8, textWidth + 6, 16);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0.5);
  }
  ctx.restore();
  return shown ? box : null;
}

// ---------------------------------------------------------------- handles & snapping

function drawHandles(
  ctx: CanvasRenderingContext2D,
  view: ViewState,
  handles: readonly Vec2[],
  hover: Vec2 | null,
  COLORS: PlanPalette,
): void {
  for (const handle of handles) {
    const p = worldToScreen(view, handle);
    const isHover = hover !== null && distance(hover, handle) < 0.01;
    const size = isHover ? 6 : 4.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
    ctx.fillStyle = isHover ? COLORS.wallSelected : COLORS.handle;
    ctx.fill();
    ctx.strokeStyle = COLORS.wallSelected;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function drawSnapIndicator(ctx: CanvasRenderingContext2D, view: ViewState, snap: SnapResult, COLORS: PlanPalette): void {
  const p = worldToScreen(view, snap.point);
  ctx.strokeStyle = COLORS.snap;
  ctx.lineWidth = 1.5;

  if (snap.kind === 'angle' && snap.anchor) {
    // Guide line through the anchor in the snapped direction
    const a = worldToScreen(view, snap.anchor);
    const dir = normalize(sub(p, a));
    if (dir.x !== 0 || dir.y !== 0) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(a.x - dir.x * 4000, a.y - dir.y * 4000);
      ctx.lineTo(a.x + dir.x * 4000, a.y + dir.y * 4000);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.beginPath();
  switch (snap.kind) {
    case 'endpoint':
      ctx.rect(p.x - 6, p.y - 6, 12, 12);
      break;
    case 'wall':
      ctx.moveTo(p.x, p.y - 7);
      ctx.lineTo(p.x + 7, p.y);
      ctx.lineTo(p.x, p.y + 7);
      ctx.lineTo(p.x - 7, p.y);
      ctx.closePath();
      break;
    case 'boundary':
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      break;
    default:
      ctx.moveTo(p.x - 8, p.y);
      ctx.lineTo(p.x + 8, p.y);
      ctx.moveTo(p.x, p.y - 8);
      ctx.lineTo(p.x, p.y + 8);
  }
  ctx.stroke();
}
