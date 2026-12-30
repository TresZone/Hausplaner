import { findCatalogItem } from '../catalog/catalog';
import { objectItem } from '../catalog/objectItem';
import { createPlacedObject, normalizeRotation, objectContains, objectSize, planToObjectAxes } from '../catalog/placement';
import { addOpening, addWalls, movePoints, updateObjects, updateOpenings, type ObjectProps } from '../model/commands';
import { keyLamps, keyShades } from '../model/switches';
import { isRoofElement } from '../model/attic';
import { atticPlan } from '../model/atticPlan';
import { newRoofElement } from '../model/roofElements';
import { CELLAR_WINDOW, DEFAULT_WINDOW, createOpening, createWall } from '../model/factory';
import { isCellar } from '../model/cellar';
import { lineItem } from '../catalog/items/exterior';
import { mountToCeiling } from '../model/mounting';
import { canPlaceOpening, clampOffset } from '../model/openings';
import { samePoint } from '../model/queries';
import type { Floor, Id, Opening, OpeningKind, PlacedObject, SiteArea, TerrainPoint, Wall } from '../model/types';
import { terrainContours } from '../model/terrain';
import { floorBelow } from '../model/stairs';
import { floorHoles, floorRailings, isPlatform } from '../model/platforms';
import { pointInPolygon, projectOnSegment } from '../utils/geometry';
import { degToRad, roundToStep } from '../utils/math';
import { cleanNumber, radToDeg } from '../utils/math';
import { formatDegrees, formatMeters, parseNumber } from '../utils/format';
import { axisTurn, houseFit, housePoints, mainAxis, placeHouse, polygonEdges } from '../model/housePlacement';
import { mainParcel } from '../model/parcels';
import { aerialPlanImage } from './aerialLoader';
import { planCenter } from '../model/projectCommands';
import type { Project } from '../model/types';
import { boundsOf } from '../utils/geometry';
import { type Vec2, add, angleOf, distance, dot, normalize, perp, rotate, scale, sub } from '../utils/vec2';
import {
  type EditorServices,
  activeFloor,
  addLineObjects,
  addSiteArea,
  addTerrainPoint,
  deleteSelection,
  groundFloor,
  moveSiteAreaPoint,
  moveSiteAreas,
  moveTerrainPoints,
  duplicateObjects,
  fitView,
  placeFromCatalog,
  mirrorObjects,
  nudgeSelection,
  rotateObjects,
  selectAll,
  snapObjectTo,
} from './actions';
import { isCatalogTool } from './editorState';
import { deviceCenter, deviceContains, deviceStacks, type DeviceLinks, isDevice } from './deviceSymbols';
import { type ObjectHandleId, objectHandles } from './furnitureRenderer';
import { hitsOpening, openingFrame } from './openingGeometry';
import { HOUSE_HANDLE_RADIUS, type HouseFrame, type OpeningPreview, PLAN_PALETTES, renderPlan } from './renderer';
import { setHouseEdit } from './plotActions';
import { type SnapResult, snapPoint } from './snapping';
import { angleDelta, panBy, rotateViewAt, screenToWorld, snapViewRotation, viewRotation, worldToScreen, zoomAt } from './viewport';
import { dialogOpen, isTypingTarget } from '../utils/typing';

const ARROW_DIRECTIONS: Readonly<Record<string, Vec2>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/** Catch radius for snapping and picking, in screen pixels (fingers are less precise than a mouse). */
const PICK_RADIUS_PX = 10;
const PICK_RADIUS_TOUCH_PX = 22;
/** Movement (px) before a press becomes a drag. */
const DRAG_THRESHOLD_PX = 4;
const DRAG_THRESHOLD_TOUCH_PX = 10;
/** Holding a finger still this long acts like a right click (ends the wall chain). */
const LONG_PRESS_MS = 550;

type PressTarget =
  | { readonly type: 'handle'; readonly point: Vec2; readonly anchor: Vec2 | null }
  | { readonly type: 'objectHandle'; readonly id: Id; readonly handle: ObjectHandleId }
  | { readonly type: 'opening'; readonly id: Id }
  | { readonly type: 'object'; readonly id: Id }
  | { readonly type: 'wall'; readonly id: Id }
  | { readonly type: 'room'; readonly id: Id }
  | { readonly type: 'site'; readonly id: Id }
  | { readonly type: 'siteCorner'; readonly id: Id; readonly index: number }
  | { readonly type: 'height'; readonly id: Id }
  | { readonly type: 'empty' };

type Interaction =
  | { readonly kind: 'idle' }
  /** Finger on the canvas with a drawing tool: the preview follows the finger, lifting it places the point. */
  | { readonly kind: 'touchPlace'; readonly start: Vec2; moved: boolean }
  /**
   * Two fingers: pinch to zoom, move to pan and twist to turn the view (once the twist is clear, so a pinch
   * does not turn by accident). Ends when all fingers are lifted.
   */
  | { readonly kind: 'gesture'; distance: number; mid: Vec2; angle: number; twist: number; readonly baseRotation: number }
  /** "Haus platzieren": dragging moves the house on the plot (computed from the house as it was at the start). */
  | { readonly kind: 'moveHouse'; readonly start: Vec2; readonly original: Project; readonly center: Vec2; readonly mergeKey: string }
  /** "Haus platzieren": the round handle turns the house around its middle. */
  | {
      readonly kind: 'turnHouse';
      readonly center: Vec2;
      readonly startAngle: number;
      readonly original: Project;
      readonly mergeKey: string;
      /** Turn (degrees) that makes the walls parallel to the boundary, if there is a plot. */
      readonly alignTurn: number | null;
    }
  /** Shift + right (or middle) mouse button: turn the view around the middle of the plan like a knob. */
  | { readonly kind: 'rotateView'; readonly center: Vec2; readonly startAngle: number; readonly baseRotation: number }
  | { readonly kind: 'gestureEnd' }
  | { readonly kind: 'pan'; readonly button: number; last: Vec2; moved: boolean; readonly start: Vec2 }
  | { readonly kind: 'press'; readonly start: Vec2; readonly target: PressTarget; readonly additive: boolean }
  | {
      readonly kind: 'dragWalls';
      readonly mergeKey: string;
      readonly startWorld: Vec2;
      readonly points: readonly Vec2[];
      /** Ends of other walls that touch a moved wall in the middle (T-junction), with that wall's normal. */
      readonly attached: ReadonlyArray<{ readonly point: Vec2; readonly normal: Vec2 }>;
      readonly floor: Floor;
    }
  | {
      readonly kind: 'dragHandle';
      readonly mergeKey: string;
      readonly point: Vec2;
      readonly anchor: Vec2 | null;
      readonly floor: Floor;
    }
  | {
      readonly kind: 'dragOpening';
      readonly mergeKey: string;
      readonly openingId: Id;
      /** Cursor position relative to the opening center when the drag started (along the wall). */
      readonly grabOffset: number;
      readonly floor: Floor;
    }
  | {
      readonly kind: 'dragObjects';
      readonly mergeKey: string;
      readonly startWorld: Vec2;
      /** The object under the cursor; it decides snapping, the others keep their relative position. */
      readonly primaryId: Id;
      readonly ids: readonly Id[];
      readonly floor: Floor;
    }
  | { readonly kind: 'rotateObject'; readonly mergeKey: string; readonly id: Id; readonly floor: Floor }
  | {
      readonly kind: 'resizeObject';
      readonly mergeKey: string;
      readonly id: Id;
      /** Corner index: 0 back-left, 1 back-right, 2 front-right, 3 front-left. */
      readonly corner: number;
      readonly floor: Floor;
    }
  | { readonly kind: 'dragSite'; readonly mergeKey: string; readonly startWorld: Vec2; readonly areas: readonly SiteArea[] }
  | { readonly kind: 'dragSiteCorner'; readonly mergeKey: string; readonly area: SiteArea; readonly index: number }
  | { readonly kind: 'dragHeight'; readonly mergeKey: string; readonly startWorld: Vec2; readonly points: readonly TerrainPoint[] };

const PREVIEW_OBJECT_ID = '__preview__';
/** Smallest size (cm) furniture can be shrunk to by dragging a corner. */
const MIN_OBJECT_SIZE = 5;

/** State of the wall tool while drawing a chain of connected walls. */
interface WallChain {
  readonly start: Vec2;
  readonly last: Vec2;
  readonly lastWallId: Id | null;
}

/** Resolution limit of the plan on phones and tablets (see onResize). */
const MAX_TOUCH_PIXEL_RATIO = 2;

/**
 * Connects the canvas to the stores: translates mouse/keyboard input into commands and
 * redraws the plan whenever something changes. Contains no React code.
 */
export class EditorController {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly cleanups: Array<() => void> = [];
  private frameHandle: number | null = null;
  private pixelRatio = 1;

  private interaction: Interaction = { kind: 'idle' };
  private chain: WallChain | null = null;
  private typedLength = '';
  private preview: SnapResult | null = null;
  private pointer: Vec2 | null = null;
  private shiftPressed = false;
  private spacePressed = false;
  private hoverId: Id | null = null;
  private openingPreview: OpeningPreview | null = null;
  private objectPreview: PlacedObject | null = null;
  private hoverObjectHandle: ObjectHandleId | null = null;
  private hoverHandle: Vec2 | null = null;
  private dragCounter = 0;
  private hasInitialView = false;
  /** Active pointers (fingers / mouse) by id, in canvas coordinates. */
  private readonly pointers = new Map<number, Vec2>();
  private pointerType = 'mouse';
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;
  /** Direction of the last drawn wall, used for typed lengths when there is no mouse preview (touch). */
  private lastDirection: Vec2 = { x: 1, y: 0 };
  /** Corners of the garden area being drawn with the garden tool. */
  private siteDraft: Vec2[] = [];
  /** "Haus platzieren": text next to the turning handle (angle or distance to the boundary) while dragging. */
  private houseLabel: string | null = null;
  private houseDrags = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly services: EditorServices,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context not available');
    this.ctx = ctx;
    this.attachEvents();
  }

  dispose(): void {
    for (const cleanup of this.cleanups) cleanup();
    if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
  }

  // ------------------------------------------------------------ setup

  private attachEvents(): void {
    const listen = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement,
      type: K,
      handler: (event: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      target.addEventListener(type, handler, options);
      this.cleanups.push(() => target.removeEventListener(type, handler, options));
    };
    listen(this.canvas, 'pointerdown', (e) => this.onPointerDown(e));
    listen(this.canvas, 'pointermove', (e) => this.onPointerMove(e));
    listen(this.canvas, 'pointerup', (e) => this.onPointerUp(e));
    listen(this.canvas, 'pointercancel', (e) => this.onPointerCancel(e));
    listen(this.canvas, 'pointerleave', () => this.onPointerLeave());
    listen(this.canvas, 'dblclick', () => {
      this.finishChain();
      this.finishSiteArea();
    });
    listen(this.canvas, 'contextmenu', (e) => e.preventDefault());
    listen(this.canvas, 'wheel', (e) => this.onWheel(e), { passive: false });

    const onKeyDown = (e: KeyboardEvent) => this.onKeyDown(e);
    const onKeyUp = (e: KeyboardEvent) => this.onKeyUp(e);
    const onBlur = () => {
      this.shiftPressed = false;
      this.spacePressed = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    this.cleanups.push(() => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    });

    const container = this.canvas.parentElement;
    if (container) {
      const observer = new ResizeObserver(() => this.onResize(container));
      observer.observe(container);
      this.cleanups.push(() => observer.disconnect());
      this.onResize(container);
    }

    this.cleanups.push(this.services.project.subscribe(() => this.onProjectChanged()));
    this.cleanups.push(
      this.services.editor.onRequest((request) => {
        if (request.type === 'finishChain') this.finishChain();
        else if (request.type === 'finishSiteArea') this.finishSiteArea();
        else if (request.type === 'cancelSiteArea') this.resetSiteDraft();
        else if (request.type === 'applyLength') {
          this.typedLength = String(request.length);
          this.applyTypedLength();
        }
      }),
    );
    this.cleanups.push(() => this.clearLongPress());
    let previousTool = this.services.editor.get().tool;
    this.cleanups.push(
      this.services.editor.subscribe(() => {
        const tool = this.services.editor.get().tool;
        if (tool !== previousTool) {
          previousTool = tool;
          this.onToolChanged();
        }
        this.requestRender();
      }),
    );
  }

  private onResize(container: HTMLElement): void {
    const width = container.clientWidth;
    const height = container.clientHeight;
    // Phones have 3× screens; 2× looks the same for lines and text but is less than half the pixels to draw
    const touch = window.matchMedia('(pointer: coarse)').matches;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, touch ? MAX_TOUCH_PIXEL_RATIO : 4);
    this.canvas.width = Math.max(1, Math.round(width * this.pixelRatio));
    this.canvas.height = Math.max(1, Math.round(height * this.pixelRatio));
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.services.editor.set({ viewportWidth: width, viewportHeight: height });
    if (!this.hasInitialView && width > 0 && height > 0) {
      this.hasInitialView = true;
      if (activeFloor(this.services).walls.length > 0) fitView(this.services);
      else this.services.editor.set({ view: { scale: 0.5, offsetX: width * 0.25, offsetY: height * 0.25 } });
    }
    this.requestRender();
  }

  private onProjectChanged(): void {
    // Undo of "Geschoss hinzufügen" can remove the active floor
    const project = this.services.project.project;
    const ground = groundFloor(project);
    if (ground && !project.floors.some((candidate) => candidate.id === this.state.activeFloorId)) {
      this.services.editor.set({ activeFloorId: ground.id, selectedIds: [] });
    }
    const floor = activeFloor(this.services);
    const existing = new Set([
      ...floor.walls.map((wall) => wall.id),
      ...floor.openings.map((opening) => opening.id),
      ...floor.rooms.map((room) => room.id),
      ...floor.objects.map((object) => object.id),
      ...this.services.project.project.site.areas.map((area) => area.id),
    ]);
    // Undo may remove the wall the chain continues from -> stop drawing.
    if (this.chain?.lastWallId && !existing.has(this.chain.lastWallId)) this.resetChain();
    const { selectedIds } = this.services.editor.get();
    if (selectedIds.some((id) => !existing.has(id))) {
      this.services.editor.set({ selectedIds: selectedIds.filter((id) => existing.has(id)) });
    }
    this.requestRender();
  }

  private onToolChanged(): void {
    if (this.state.houseEdit && this.state.tool !== 'select') this.services.editor.set({ houseEdit: false });
    this.resetChain();
    this.resetSiteDraft();
    // The garden is drawn on the ground floor
    if (this.state.tool === 'site') {
      const ground = groundFloor(this.services.project.project);
      if (ground && ground.id !== this.state.activeFloorId) {
        this.services.editor.set({ activeFloorId: ground.id, selectedIds: [] });
        this.services.editor.notify(`Garten wird im ${ground.name} gezeichnet`);
      }
    }
    this.hoverId = null;
    this.hoverHandle = null;
    this.preview = null;
    this.openingPreview = null;
    this.objectPreview = null;
    this.hoverObjectHandle = null;
    if (!isCatalogTool(this.state.tool) && this.state.placingItemId) this.services.editor.set({ placingItemId: null });
    this.updateCursorStyle();
    this.refreshPointer();
  }

  // ------------------------------------------------------------ helpers

  private get state() {
    return this.services.editor.get();
  }

  private toWorld(screen: Vec2): Vec2 {
    return screenToWorld(this.state.view, screen);
  }

  private get isTouch(): boolean {
    return this.pointerType === 'touch' || this.pointerType === 'pen';
  }

  private get pickTolerance(): number {
    return (this.isTouch ? PICK_RADIUS_TOUCH_PX : PICK_RADIUS_PX) / this.state.view.scale;
  }

  private get dragThreshold(): number {
    return this.isTouch ? DRAG_THRESHOLD_TOUCH_PX : DRAG_THRESHOLD_PX;
  }

  private localPoint(event: MouseEvent): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private snap(raw: Vec2, extra: { anchor?: Vec2 | null; excludePoints?: readonly Vec2[] } = {}): SnapResult {
    const { snap } = this.state;
    return snapPoint(raw, {
      enabled: snap.enabled && !this.shiftPressed,
      gridSize: snap.gridSize,
      angleStep: snap.angleStep,
      tolerance: this.pickTolerance,
      walls: activeFloor(this.services).walls,
      anchor: extra.anchor,
      excludePoints: extra.excludePoints,
      guides: this.boundaryGuides(),
    });
  }

  /** Lines of the plot boundary to snap to (on the ground floor, where the garden is drawn). */
  private boundaryGuides(): [Vec2, Vec2][] {
    if (!this.siteVisible) return [];
    const parcel = mainParcel(this.services.project.project.site);
    return parcel ? polygonEdges(parcel.polygon) : [];
  }

  private wallAt(world: Vec2, extraTolerance = this.pickTolerance * 0.5): Wall | null {
    let best: Wall | null = null;
    let bestDistance = Infinity;
    for (const wall of activeFloor(this.services).walls) {
      const { distance: d } = projectOnSegment(world, wall.start, wall.end);
      if (d <= wall.thickness / 2 + extraTolerance && d < bestDistance) {
        best = wall;
        bestDistance = d;
      }
    }
    return best;
  }

  private openingAt(world: Vec2): Opening | null {
    const floor = activeFloor(this.services);
    for (const opening of floor.openings) {
      const wall = floor.walls.find((candidate) => candidate.id === opening.wallId);
      if (wall && hitsOpening(openingFrame(wall, opening), world, this.pickTolerance * 0.5)) return opening;
    }
    return null;
  }

  private roomAt(world: Vec2): Id | null {
    return activeFloor(this.services).rooms.find((room) => pointInPolygon(world, room.polygon))?.id ?? null;
  }

  /** The garden is shown and edited only on the lowest floor. */
  private get siteVisible(): boolean {
    return groundFloor(this.services.project.project)?.id === this.state.activeFloorId;
  }

  /** Topmost garden area under the cursor (later areas are drawn on top). */
  private siteAreaAt(world: Vec2): SiteArea | null {
    if (!this.siteVisible) return null;
    const areas = this.services.project.project.site.areas;
    for (let i = areas.length - 1; i >= 0; i--) {
      if (pointInPolygon(world, areas[i]!.polygon)) return areas[i]!;
    }
    return null;
  }

  /** Height point of the terrain under the cursor (format 12). */
  private terrainPointAt(world: Vec2): TerrainPoint | null {
    if (!this.siteVisible) return null;
    const points = this.services.project.project.site.terrain?.points ?? [];
    let best: TerrainPoint | null = null;
    let bestDistance = this.pickTolerance * 1.5;
    for (const point of points) {
      const d = distance(world, point.position);
      if (d <= bestDistance) {
        best = point;
        bestDistance = d;
      }
    }
    return best;
  }

  /** The single selected garden area. */
  private selectedSiteArea(): SiteArea | null {
    if (this.state.tool !== 'select' || this.state.selectedIds.length !== 1 || !this.siteVisible) return null;
    const id = this.state.selectedIds[0];
    return this.services.project.project.site.areas.find((area) => area.id === id) ?? null;
  }

  /** Object under the cursor for the select tool, in picking priority order. */
  private pickTarget(world: Vec2): PressTarget {
    const objectHandle = this.objectHandleAt(world);
    if (objectHandle) return objectHandle;
    const area = this.selectedSiteArea();
    if (area) {
      const index = area.polygon.findIndex((corner) => distance(world, corner) <= this.pickTolerance);
      if (index >= 0) return { type: 'siteCorner', id: area.id, index };
    }
    const height = this.terrainPointAt(world);
    if (height) return { type: 'height', id: height.id };
    const handle = this.handleAt(world);
    if (handle) return { type: 'handle', ...handle };
    const opening = this.openingAt(world);
    if (opening) return { type: 'opening', id: opening.id };
    const object = this.objectAt(world);
    if (object) return { type: 'object', id: object.id };
    const wall = this.wallAt(world);
    if (wall) return { type: 'wall', id: wall.id };
    const room = this.roomAt(world);
    if (room) return { type: 'room', id: room };
    const site = this.siteAreaAt(world);
    if (site) return { type: 'site', id: site.id };
    return { type: 'empty' };
  }

  /**
   * Where a door/window would go for the given cursor position: on the nearest wall, snapped so that
   * the distance from the wall start to the opening edge is a multiple of the grid step.
   */
  private placeOpening(
    world: Vec2,
    width: number,
    grabOffset = 0,
    ignoreId?: Id,
  ): { wall: Wall; offset: number; valid: boolean; side: 1 | -1 } | null {
    const wall = this.wallAt(world, this.pickTolerance * 1.5);
    if (!wall) return null;
    const direction = normalize(sub(wall.end, wall.start));
    let offset = dot(sub(world, wall.start), direction) - grabOffset;
    const { snap } = this.state;
    if (snap.enabled && !this.shiftPressed) offset = roundToStep(offset - width / 2, snap.gridSize) + width / 2;
    const clamped = clampOffset(wall, width, offset);
    const side: 1 | -1 = dot(sub(world, wall.start), perp(direction)) >= 0 ? 1 : -1;
    if (clamped === null) return { wall, offset, valid: false, side };
    const floor = activeFloor(this.services);
    const valid = canPlaceOpening(wall, floor.openings, { offset: clamped, width }, ignoreId, floor.walls);
    return { wall, offset: clamped, valid, side };
  }

  /** Topmost piece of furniture under the cursor (the last one drawn wins). */
  private objectAt(world: Vec2): PlacedObject | null {
    const { objects } = activeFloor(this.services);
    const hits = objects.filter((object) => objectContains(object, world, this.pickTolerance * 0.3)).reverse();
    // Switches and sockets are drawn on top and larger than they are; the nearest one counts
    const { view } = this.state;
    const stacks = deviceStacks(objects, view);
    const away = (object: PlacedObject) => distance(deviceCenter(object, view, stacks.get(object.id)), world);
    const [device] = objects
      .filter((object) => isDevice(object) && deviceContains(object, world, view, this.pickTolerance * 0.3, stacks.get(object.id)))
      .sort((a, b) => away(a) - away(b));
    // What stands on a balcony comes before the balcony
    return device ?? hits.find((object) => !isPlatform(object)) ?? hits[0] ?? null;
  }

  /** The single selected piece of furniture (handles are only shown for one object). */
  private selectedObject(): PlacedObject | null {
    if (this.state.tool !== 'select' || this.state.selectedIds.length !== 1) return null;
    const id = this.state.selectedIds[0];
    return activeFloor(this.services).objects.find((object) => object.id === id) ?? null;
  }

  /** Lines from the selected switch to the lamps and shutters it operates on this floor. */
  private deviceLinks(): DeviceLinks | null {
    const device = this.selectedObject();
    if (!device || !objectItem(device).device?.keys.length) return null;
    const { project } = this.services.project;
    const floor = activeFloor(this.services);
    const targets = objectItem(device).device!.keys.flatMap((_, i) => [...keyLamps(project, floor, device, i), ...keyShades(project, floor, device, i)]);
    const to = new Map(targets.filter((target) => target.floorId === floor.id).map((target) => [`${target.position.x}|${target.position.y}`, target.position]));
    return { from: deviceCenter(device, this.state.view, deviceStacks(floor.objects, this.state.view).get(device.id)), to: [...to.values()] };
  }

  private objectHandleAt(world: Vec2): PressTarget | null {
    const object = this.selectedObject();
    if (!object) return null;
    const handles = objectHandles(object, this.state.view);
    if (handles.rotate && distance(world, handles.rotate) <= this.pickTolerance * 1.2) {
      return { type: 'objectHandle', id: object.id, handle: { type: 'rotate' } };
    }
    const index = handles.corners.findIndex((corner) => distance(world, corner) <= this.pickTolerance);
    if (index >= 0) return { type: 'objectHandle', id: object.id, handle: { type: 'corner', index } };
    return null;
  }

  /** End point handle of a selected wall under the cursor, with the opposite wall end as angle anchor. */
  private handleAt(world: Vec2): { point: Vec2; anchor: Vec2 | null } | null {
    if (this.state.tool !== 'select') return null;
    const selected = new Set(this.state.selectedIds);
    for (const wall of activeFloor(this.services).walls) {
      if (!selected.has(wall.id)) continue;
      if (distance(world, wall.start) <= this.pickTolerance) return { point: wall.start, anchor: wall.end };
      if (distance(world, wall.end) <= this.pickTolerance) return { point: wall.end, anchor: wall.start };
    }
    return null;
  }

  private selectedHandles(): Vec2[] {
    if (this.state.tool !== 'select') return [];
    const selected = new Set(this.state.selectedIds);
    const handles: Vec2[] = [];
    for (const wall of activeFloor(this.services).walls) {
      if (!selected.has(wall.id)) continue;
      for (const p of [wall.start, wall.end]) if (!handles.some((h) => samePoint(h, p))) handles.push(p);
    }
    const area = this.selectedSiteArea();
    if (area) handles.push(...area.polygon);
    return handles;
  }

  /** The catalog is open, but nothing from it is being placed. */
  private get catalogIdle(): boolean {
    return isCatalogTool(this.state.tool) && !this.state.placingItemId;
  }

  private updateCursorStyle(): void {
    let cursor = 'default';
    if (this.interaction.kind === 'pan') cursor = 'grabbing';
    else if (this.interaction.kind === 'rotateView') cursor = 'alias';
    else if (this.spacePressed) cursor = 'grab';
    else if (this.state.placingItemId && isCatalogTool(this.state.tool)) cursor = this.objectPreview ? 'copy' : 'default';
    else if (this.state.tool !== 'select' && !this.catalogIdle) cursor = this.openingPreview?.valid === false ? 'not-allowed' : 'crosshair';
    else if (
      this.interaction.kind === 'dragWalls' ||
      this.interaction.kind === 'dragOpening' ||
      this.interaction.kind === 'dragObjects' ||
      this.interaction.kind === 'dragSite' ||
      this.interaction.kind === 'dragHeight'
    )
      cursor = 'move';
    else if (this.interaction.kind === 'rotateObject') cursor = 'grabbing';
    else if (this.hoverObjectHandle?.type === 'rotate') cursor = 'grab';
    else if (this.hoverObjectHandle?.type === 'corner' || this.interaction.kind === 'resizeObject') cursor = 'nwse-resize';
    else if (this.hoverHandle || this.interaction.kind === 'dragHandle' || this.interaction.kind === 'dragSiteCorner') cursor = 'pointer';
    else if (this.hoverId && !activeFloor(this.services).rooms.some((room) => room.id === this.hoverId)) cursor = 'move';
    this.canvas.style.cursor = cursor;
  }

  // ------------------------------------------------------------ pointer input

  private onPointerDown(event: PointerEvent): void {
    this.canvas.focus();
    const screen = this.localPoint(event);
    this.pointers.set(event.pointerId, screen);
    this.pointerType = event.pointerType || 'mouse';
    this.pointer = screen;
    this.shiftPressed = event.shiftKey;
    this.canvas.setPointerCapture(event.pointerId);

    // Second finger: switch to pinch zoom / pan and abandon whatever the first finger started
    if (this.pointers.size === 2) {
      this.abortInteraction();
      const [p1, p2] = [...this.pointers.values()] as [Vec2, Vec2];
      this.interaction = {
        kind: 'gesture',
        distance: distance(p1, p2),
        mid: scale(add(p1, p2), 0.5),
        angle: screenAngle(p1, p2),
        twist: 0,
        baseRotation: this.state.view.rotation ?? 0,
      };
      this.preview = null;
      this.openingPreview = null;
      this.requestRender();
      return;
    }
    if (this.pointers.size > 2 || this.interaction.kind === 'gestureEnd') return;

    if ((event.button === 1 || event.button === 2) && event.shiftKey) {
      event.preventDefault();
      const center = { x: this.state.viewportWidth / 2, y: this.state.viewportHeight / 2 };
      this.interaction = { kind: 'rotateView', center, startAngle: screenAngle(center, screen), baseRotation: this.state.view.rotation ?? 0 };
      this.updateCursorStyle();
      return;
    }
    const wantsPan = event.button === 1 || event.button === 2 || (event.button === 0 && this.spacePressed);
    if (wantsPan) {
      event.preventDefault();
      this.interaction = { kind: 'pan', button: event.button, last: screen, start: screen, moved: false };
      this.updateCursorStyle();
      return;
    }
    if (event.button !== 0) return;

    const world = this.toWorld(screen);
    if (this.state.houseEdit) {
      this.startHouseEdit(screen, world);
      return;
    }
    // The catalog is open but nothing is chosen from it: a click selects, as with "Auswählen"
    if (!this.isTouch && this.catalogIdle) this.services.editor.chooseTool('select');
    const tool = this.state.tool;
    if (this.isTouch) this.startLongPress();

    if (tool !== 'select' && this.isTouch) {
      // Touch: show where the point will go, place it when the finger is lifted
      this.interaction = { kind: 'touchPlace', start: screen, moved: false };
      this.updateHover(screen);
      return;
    }
    if (tool === 'wall') {
      const snapped = this.snap(world, { anchor: this.chain?.last });
      this.placePoint(snapped.point);
      this.refreshPointer();
      return;
    }
    if (tool === 'door' || tool === 'window') {
      this.insertOpening(tool, world);
      this.refreshPointer();
      return;
    }
    if (tool === 'site') {
      this.addSitePoint(this.snap(world, { anchor: this.siteDraft[this.siteDraft.length - 1] ?? null }).point);
      this.refreshPointer();
      return;
    }
    if (isCatalogTool(tool)) {
      const itemId = this.state.placingItemId;
      if (itemId) placeFromCatalog(this.services, itemId, world);
      return;
    }

    const target = this.pickTarget(world);
    this.interaction = { kind: 'press', start: screen, target, additive: event.shiftKey || event.ctrlKey };
  }

  private onPointerMove(event: PointerEvent): void {
    const screen = this.localPoint(event);
    if (this.pointers.has(event.pointerId)) this.pointers.set(event.pointerId, screen);
    else if (event.pointerType !== 'mouse') return; // finger hovering without contact (pen)
    this.pointer = screen;
    this.shiftPressed = event.shiftKey;
    const interaction = this.interaction;

    switch (interaction.kind) {
      case 'gesture':
        this.updateGesture(interaction);
        return;
      case 'gestureEnd':
        return;
      case 'moveHouse': {
        let delta = sub(this.toWorld(screen), interaction.start);
        const { snap } = this.state;
        if (snap.enabled && !event.shiftKey) delta = { x: roundToStep(delta.x, snap.gridSize), y: roundToStep(delta.y, snap.gridSize) };
        const command = placeHouse(interaction.original, delta, 0, interaction.center);
        this.services.project.execute(command, { mergeKey: interaction.mergeKey });
        const fit = houseFit(this.services.project.project);
        this.houseLabel = fit ? (fit.inside ? `Abstand ${formatMeters(fit.clearance)}` : 'über der Grenze') : null;
        return;
      }
      case 'turnHouse': {
        const world = this.toWorld(screen);
        if (distance(world, interaction.center) * this.state.view.scale < 12) return;
        let degrees = angleDelta(interaction.startAngle, radToDeg(Math.atan2(world.y - interaction.center.y, world.x - interaction.center.x)));
        if (this.state.snap.enabled && !event.shiftKey) {
          // Parallel to the boundary when close, otherwise whole degrees
          const align = interaction.alignTurn;
          const parallel = align === null ? null : [-360, -270, -180, -90, 0, 90, 180, 270, 360].map((k) => align + k).find((turn) => Math.abs(turn - degrees) <= HOUSE_ALIGN_SNAP);
          degrees = parallel ?? Math.round(degrees);
        } else degrees = Math.round(degrees * 10) / 10;
        this.services.project.execute(placeHouse(interaction.original, { x: 0, y: 0 }, degrees, interaction.center), { mergeKey: interaction.mergeKey });
        const parallel = interaction.alignTurn !== null && Math.abs(((degrees - interaction.alignTurn) % 90 + 90) % 90) < 1e-6;
        this.houseLabel = `${formatDegrees(degrees)}${parallel ? ' · parallel zur Grenze' : ''}`;
        return;
      }
      case 'rotateView': {
        if (distance(screen, interaction.center) < 12) return; // too close to the middle: the angle jumps
        const turned = angleDelta(interaction.startAngle, screenAngle(interaction.center, screen));
        const rotation = snapViewRotation(interaction.baseRotation + turned);
        this.services.editor.set({ view: rotateViewAt(this.state.view, interaction.center, rotation) });
        return;
      }
      case 'pan': {
        const dx = screen.x - interaction.last.x;
        const dy = screen.y - interaction.last.y;
        interaction.last = screen;
        if (distance(screen, interaction.start) > this.dragThreshold) {
          interaction.moved = true;
          this.clearLongPress();
        }
        this.services.editor.set({ view: panBy(this.state.view, dx, dy) });
        return;
      }
      case 'touchPlace':
        if (distance(screen, interaction.start) > this.dragThreshold) {
          interaction.moved = true;
          this.clearLongPress();
        }
        this.updateHover(screen);
        return;
      case 'press':
        if (distance(screen, interaction.start) > this.dragThreshold) {
          this.clearLongPress();
          this.startDrag(interaction);
        }
        return;
      case 'dragWalls':
        this.updateWallDrag(interaction, this.toWorld(screen));
        return;
      case 'dragHandle':
        this.updateHandleDrag(interaction, this.toWorld(screen));
        return;
      case 'dragOpening':
        this.updateOpeningDrag(interaction, this.toWorld(screen));
        return;
      case 'dragObjects':
        this.updateObjectDrag(interaction, this.toWorld(screen));
        return;
      case 'rotateObject':
        this.updateObjectRotation(interaction, this.toWorld(screen));
        return;
      case 'resizeObject':
        this.updateObjectResize(interaction, this.toWorld(screen));
        return;
      case 'dragSite':
        this.updateSiteDrag(interaction, this.toWorld(screen));
        return;
      case 'dragSiteCorner':
        this.updateSiteCornerDrag(interaction, this.toWorld(screen));
        return;
      case 'dragHeight':
        this.updateHeightDrag(interaction, this.toWorld(screen));
        return;
      case 'idle':
        this.updateHover(screen);
    }
  }

  private onPointerUp(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    this.clearLongPress();
    const interaction = this.interaction;

    if (interaction.kind === 'gesture' || interaction.kind === 'gestureEnd') {
      // Wait until every finger is lifted before accepting new input
      this.interaction = this.pointers.size === 0 ? { kind: 'idle' } : { kind: 'gestureEnd' };
      return;
    }
    this.interaction = { kind: 'idle' };

    if (interaction.kind === 'moveHouse' || interaction.kind === 'turnHouse') {
      // The distance or angle only shows while dragging
      this.houseLabel = null;
      this.requestRender();
    } else if (interaction.kind === 'pan') {
      // A right click without dragging ends the current wall chain.
      if (!interaction.moved && interaction.button === 2) this.finishChain();
    } else if (interaction.kind === 'press') {
      this.handleClick(interaction.target, interaction.additive);
    } else if (interaction.kind === 'touchPlace') {
      const tool = this.state.tool;
      const world = this.toWorld(this.localPoint(event));
      if (tool === 'wall' && this.preview) this.placePoint(this.preview.point);
      else if (tool === 'site' && this.preview) this.addSitePoint(this.preview.point);
      else if (tool === 'door' || tool === 'window') this.insertOpening(tool, world);
      else if (isCatalogTool(tool) && this.state.placingItemId) placeFromCatalog(this.services, this.state.placingItemId, world);
      else if (this.catalogIdle && !interaction.moved) {
        // Only when the finger is lifted: it may have been the first one of a zoom
        this.services.editor.chooseTool('select');
        this.handleClick(this.pickTarget(world), false);
      }
      // No hover on touch screens: hide the preview once the finger is gone
      this.preview = null;
      this.openingPreview = null;
      this.objectPreview = null;
      this.pointer = null;
      this.publishStatus(world, 'none');
      this.updateCursorStyle();
      this.requestRender();
      return;
    }
    this.updateCursorStyle();
    if (this.isTouch) {
      this.pointer = null;
      this.hoverId = null;
      this.hoverHandle = null;
      this.hoverObjectHandle = null;
    }
    this.refreshPointer();
  }

  private onPointerCancel(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    this.clearLongPress();
    this.abortInteraction();
    this.interaction = this.pointers.size === 0 ? { kind: 'idle' } : { kind: 'gestureEnd' };
    this.updateCursorStyle();
  }

  /** Two-finger pinch: zoom around the fingers' midpoint and pan with it. */
  private updateGesture(gesture: Extract<Interaction, { kind: 'gesture' }>): void {
    const [p1, p2] = [...this.pointers.values()];
    if (!p1 || !p2) return;
    const newDistance = distance(p1, p2);
    const newMid = scale(add(p1, p2), 0.5);
    let view = panBy(this.state.view, newMid.x - gesture.mid.x, newMid.y - gesture.mid.y);
    if (gesture.distance > 1 && newDistance > 1) view = zoomAt(view, newMid, newDistance / gesture.distance);
    const newAngle = screenAngle(p1, p2);
    gesture.twist += angleDelta(gesture.angle, newAngle);
    gesture.angle = newAngle;
    const turn = twistTurn(gesture.twist);
    if (turn !== 0 || (view.rotation ?? 0) !== gesture.baseRotation) {
      view = rotateViewAt(view, newMid, snapViewRotation(gesture.baseRotation + turn));
    }
    gesture.distance = newDistance;
    gesture.mid = newMid;
    this.services.editor.set({ view });
  }

  /** Undoes an unfinished drag (e.g. when a second finger turns it into a pinch). */
  private abortInteraction(): void {
    const interaction = this.interaction;
    if ('mergeKey' in interaction) this.services.project.cancelMerge(interaction.mergeKey);
    this.clearLongPress();
    this.houseLabel = null;
    this.interaction = { kind: 'idle' };
  }

  private startLongPress(): void {
    this.clearLongPress();
    this.longPressTimer = setTimeout(() => {
      this.longPressTimer = null;
      // Long press = right click: ends the wall chain without placing a point
      if (this.state.tool === 'wall' && this.chain && this.interaction.kind === 'touchPlace' && !this.interaction.moved) {
        this.interaction = { kind: 'gestureEnd' };
        this.preview = null;
        this.finishChain();
        if (navigator.vibrate) navigator.vibrate(15);
      } else if (this.state.tool === 'site' && this.siteDraft.length >= this.siteMinPoints && this.interaction.kind === 'touchPlace' && !this.interaction.moved) {
        this.interaction = { kind: 'gestureEnd' };
        this.preview = null;
        this.finishSiteArea();
        if (navigator.vibrate) navigator.vibrate(15);
      }
    }, LONG_PRESS_MS);
  }

  private clearLongPress(): void {
    if (this.longPressTimer !== null) clearTimeout(this.longPressTimer);
    this.longPressTimer = null;
  }

  private onPointerLeave(): void {
    if (this.interaction.kind !== 'idle') return;
    this.pointer = null;
    this.preview = null;
    this.openingPreview = null;
    this.objectPreview = null;
    this.hoverId = null;
    this.hoverHandle = null;
    this.hoverObjectHandle = null;
    this.services.editor.set({ cursor: null, snapKind: 'none' });
    this.requestRender();
  }

  private onWheel(event: WheelEvent): void {
    event.preventDefault();
    const deltaPixels = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
    const factor = Math.exp(-deltaPixels * 0.0015);
    this.services.editor.set({ view: zoomAt(this.state.view, this.localPoint(event), factor) });
    this.refreshPointer();
  }

  /** Re-evaluates hover/snap preview, e.g. after zooming or toggling Shift. */
  private refreshPointer(): void {
    if (this.pointer && this.interaction.kind === 'idle') this.updateHover(this.pointer);
    else this.requestRender();
  }

  private updateHover(screen: Vec2): void {
    const world = this.toWorld(screen);
    const tool = this.state.tool;
    this.openingPreview = null;
    this.objectPreview = null;
    this.hoverObjectHandle = null;
    if (tool === 'wall') {
      this.preview = this.snap(world, { anchor: this.chain?.last });
      this.publishStatus(this.preview.point, this.preview.kind);
    } else if (tool === 'site') {
      this.preview = this.snap(world, { anchor: this.siteDraft[this.siteDraft.length - 1] ?? null });
      this.publishStatus(this.preview.point, this.preview.kind);
    } else if (tool === 'door' || tool === 'window') {
      this.preview = null;
      this.openingPreview = this.previewOpening(tool, world);
      this.publishStatus(world, 'none');
    } else if (isCatalogTool(tool) && !this.catalogIdle) {
      this.preview = null;
      this.objectPreview = this.previewObject(world);
      this.publishStatus(world, 'none');
    } else {
      this.preview = null;
      const target = this.pickTarget(world);
      this.hoverHandle = target.type === 'handle' ? target.point : null;
      this.hoverObjectHandle = target.type === 'objectHandle' ? target.handle : null;
      this.hoverId =
        target.type === 'opening' ||
        target.type === 'wall' ||
        target.type === 'room' ||
        target.type === 'object' ||
        target.type === 'site' ||
        target.type === 'height'
          ? target.id
          : null;
      if (target.type === 'siteCorner') {
        const area = this.services.project.project.site.areas.find((candidate) => candidate.id === target.id);
        this.hoverHandle = area?.polygon[target.index] ?? null;
      }
      this.publishStatus(world, 'none');
    }
    this.updateCursorStyle();
    this.requestRender();
  }

  private publishStatus(cursor: Vec2, snapKind: SnapResult['kind']): void {
    let draft = null;
    if (this.chain && this.preview) {
      const delta = sub(this.preview.point, this.chain.last);
      // Angle shown like on paper: counter-clockwise from the positive x axis (screen y points down).
      let angle = radToDeg(-angleOf(delta));
      if (angle < 0) angle += 360;
      draft = { length: distance(this.preview.point, this.chain.last), angle: cleanNumber(angle), typedLength: this.typedLength };
    }
    this.services.editor.set({ cursor, snapKind, draft });
  }

  // ------------------------------------------------------------ select tool

  private handleClick(target: PressTarget, additive: boolean): void {
    const { selectedIds } = this.state;
    if (
      target.type === 'wall' ||
      target.type === 'opening' ||
      target.type === 'room' ||
      target.type === 'object' ||
      target.type === 'site' ||
      target.type === 'height'
    ) {
      if (additive) {
        const next = selectedIds.includes(target.id)
          ? selectedIds.filter((id) => id !== target.id)
          : [...selectedIds, target.id];
        this.services.editor.set({ selectedIds: next });
      } else {
        this.services.editor.set({ selectedIds: [target.id] });
      }
    } else if (target.type === 'empty' && !additive) {
      this.services.editor.set({ selectedIds: [] });
    }
  }

  private startDrag(press: Extract<Interaction, { kind: 'press' }>): void {
    const floor = activeFloor(this.services);
    const mergeKey = `drag-${++this.dragCounter}`;
    const target = press.target;
    if (target.type === 'handle') {
      this.interaction = { kind: 'dragHandle', mergeKey, point: target.point, anchor: target.anchor, floor };
    } else if (target.type === 'objectHandle') {
      this.interaction =
        target.handle.type === 'rotate'
          ? { kind: 'rotateObject', mergeKey, id: target.id, floor }
          : { kind: 'resizeObject', mergeKey, id: target.id, corner: target.handle.index, floor };
    } else if (target.type === 'object') {
      let selected = this.state.selectedIds;
      if (!selected.includes(target.id)) {
        selected = [target.id];
        this.services.editor.set({ selectedIds: selected });
      }
      const ids = floor.objects.filter((object) => selected.includes(object.id)).map((object) => object.id);
      this.interaction = {
        kind: 'dragObjects',
        mergeKey,
        startWorld: this.toWorld(press.start),
        primaryId: target.id,
        ids,
        floor,
      };
    } else if (target.type === 'opening') {
      const opening = floor.openings.find((candidate) => candidate.id === target.id);
      const wall = opening && floor.walls.find((candidate) => candidate.id === opening.wallId);
      if (!opening || !wall) return;
      this.services.editor.set({ selectedIds: [opening.id] });
      const direction = normalize(sub(wall.end, wall.start));
      if (opening.corner) {
        this.services.editor.notify('Eckfenster bleibt an der Ecke. Größe rechts ändern oder „Von der Ecke lösen“.');
        return;
      }
      const grabOffset = dot(sub(this.toWorld(press.start), wall.start), direction) - opening.offset;
      this.interaction = { kind: 'dragOpening', mergeKey, openingId: opening.id, grabOffset, floor };
    } else if (target.type === 'wall') {
      let selected = this.state.selectedIds;
      if (!selected.includes(target.id)) {
        selected = [target.id];
        this.services.editor.set({ selectedIds: selected });
      }
      const ids = new Set(selected);
      const points: Vec2[] = [];
      for (const wall of floor.walls) {
        if (!ids.has(wall.id)) continue;
        for (const p of [wall.start, wall.end]) if (!points.some((q) => samePoint(p, q))) points.push(p);
      }
      // Walls attached in the middle of a moved wall (T-junctions) should stay attached
      const attached: Array<{ point: Vec2; normal: Vec2 }> = [];
      for (const wall of floor.walls) {
        if (!ids.has(wall.id)) continue;
        const normal = perp(normalize(sub(wall.end, wall.start)));
        for (const other of floor.walls) {
          if (ids.has(other.id)) continue;
          for (const p of [other.start, other.end]) {
            if (points.some((q) => samePoint(p, q)) || attached.some((a) => samePoint(a.point, p))) continue;
            if (projectOnSegment(p, wall.start, wall.end).distance <= 0.5) attached.push({ point: p, normal });
          }
        }
      }
      this.interaction = {
        kind: 'dragWalls',
        mergeKey,
        startWorld: this.toWorld(press.start),
        points,
        attached,
        floor,
      };
    } else if (target.type === 'site') {
      let selected = this.state.selectedIds;
      if (!selected.includes(target.id)) {
        selected = [target.id];
        this.services.editor.set({ selectedIds: selected });
      }
      const areas = this.services.project.project.site.areas.filter((area) => selected.includes(area.id));
      this.interaction = { kind: 'dragSite', mergeKey, startWorld: this.toWorld(press.start), areas };
    } else if (target.type === 'siteCorner') {
      const area = this.services.project.project.site.areas.find((candidate) => candidate.id === target.id);
      if (!area) return;
      this.interaction = { kind: 'dragSiteCorner', mergeKey, area, index: target.index };
    } else if (target.type === 'height') {
      let selected = this.state.selectedIds;
      if (!selected.includes(target.id)) {
        selected = [target.id];
        this.services.editor.set({ selectedIds: selected });
      }
      const points = (this.services.project.project.site.terrain?.points ?? []).filter((point) => selected.includes(point.id));
      this.interaction = { kind: 'dragHeight', mergeKey, startWorld: this.toWorld(press.start), points };
    } else {
      this.interaction = { kind: 'idle' }; // box selection may follow in a later phase
    }
    this.hoverId = null;
    this.updateCursorStyle();
  }

  private updateWallDrag(drag: Extract<Interaction, { kind: 'dragWalls' }>, world: Vec2): void {
    const reference = drag.points[0];
    if (!reference) return;
    // Snap the first moved point; the others keep their relative position.
    const moved = add(reference, sub(world, drag.startWorld));
    const snapped = this.snap(moved, { excludePoints: drag.points }).point;
    const delta = sub(snapped, reference);
    this.publishStatus(world, 'none');
    if (Math.abs(delta.x) < 1e-9 && Math.abs(delta.y) < 1e-9) {
      this.services.project.cancelMerge(drag.mergeKey);
      return;
    }
    const moves = drag.points.map((from) => ({ from, to: add(from, delta) }));
    // Attached walls follow only the movement across the wall, so their end slides along it
    for (const { point, normal } of drag.attached) {
      moves.push({ from: point, to: add(point, scale(normal, dot(delta, normal))) });
    }
    this.services.project.execute(movePoints(drag.floor, moves, 'Wand verschieben'), { mergeKey: drag.mergeKey });
  }

  private updateHandleDrag(drag: Extract<Interaction, { kind: 'dragHandle' }>, world: Vec2): void {
    const snapped = this.snap(world, { anchor: drag.anchor, excludePoints: [drag.point] });
    this.preview = { ...snapped };
    this.publishStatus(snapped.point, snapped.kind);
    if (samePoint(snapped.point, drag.point)) {
      this.services.project.cancelMerge(drag.mergeKey);
      return;
    }
    const command = movePoints(drag.floor, [{ from: drag.point, to: snapped.point }], 'Wandende verschieben');
    this.services.project.execute(command, { mergeKey: drag.mergeKey });
  }

  /** Moves a door/window along its wall or onto another wall. Invalid positions are skipped. */
  private updateOpeningDrag(drag: Extract<Interaction, { kind: 'dragOpening' }>, world: Vec2): void {
    const opening = drag.floor.openings.find((candidate) => candidate.id === drag.openingId);
    if (!opening) return;
    const grab = this.placeOpening(world, opening.width, 0, opening.id);
    // Keep the grab point only while staying on the same wall
    const placement =
      grab && grab.wall.id === opening.wallId ? this.placeOpening(world, opening.width, drag.grabOffset, opening.id) : grab;
    this.publishStatus(world, 'none');
    if (!placement?.valid) return;
    if (placement.wall.id === opening.wallId && Math.abs(placement.offset - opening.offset) < 1e-6) {
      this.services.project.cancelMerge(drag.mergeKey);
      return;
    }
    const changes = new Map([[opening.id, { wallId: placement.wall.id, offset: placement.offset }]]);
    this.services.project.execute(updateOpenings(drag.floor, changes, 'Öffnung verschieben'), {
      mergeKey: drag.mergeKey,
    });
  }

  // ------------------------------------------------------------ garden areas

  /** Moves the selected garden areas; the first corner snaps to the grid. */
  private updateSiteDrag(drag: Extract<Interaction, { kind: 'dragSite' }>, world: Vec2): void {
    const reference = drag.areas[0]?.polygon[0];
    if (!reference) return;
    const moved = add(reference, sub(world, drag.startWorld));
    const delta = sub(this.snap(moved).point, reference);
    this.publishStatus(world, 'none');
    if (Math.abs(delta.x) < 1e-9 && Math.abs(delta.y) < 1e-9) {
      this.services.project.cancelMerge(drag.mergeKey);
      return;
    }
    moveSiteAreas(this.services, drag.areas, delta, drag.mergeKey);
  }

  /** Moves the selected height points; the dragged one snaps to the grid. */
  private updateHeightDrag(drag: Extract<Interaction, { kind: 'dragHeight' }>, world: Vec2): void {
    const reference = drag.points[0]?.position;
    if (!reference) return;
    const moved = add(reference, sub(world, drag.startWorld));
    const delta = sub(this.snap(moved).point, reference);
    this.publishStatus(world, 'none');
    if (Math.abs(delta.x) < 1e-9 && Math.abs(delta.y) < 1e-9) {
      this.services.project.cancelMerge(drag.mergeKey);
      return;
    }
    moveTerrainPoints(this.services, drag.points, delta, drag.mergeKey);
  }

  private updateSiteCornerDrag(drag: Extract<Interaction, { kind: 'dragSiteCorner' }>, world: Vec2): void {
    const snapped = this.snap(world);
    this.preview = snapped;
    this.publishStatus(snapped.point, snapped.kind);
    moveSiteAreaPoint(this.services, drag.area, drag.index, snapped.point, drag.mergeKey);
  }

  /** "Haus platzieren": frame around all walls with the turning handle above it (plan cm). */
  private houseFrame(): HouseFrame | null {
    if (!this.state.houseEdit) return null;
    const bounds = boundsOf(housePoints(this.services.project.project));
    if (!bounds) return null;
    const corners = [
      { x: bounds.minX, y: bounds.minY },
      { x: bounds.maxX, y: bounds.minY },
      { x: bounds.maxX, y: bounds.maxY },
      { x: bounds.minX, y: bounds.maxY },
    ];
    const center = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
    const handle = { x: center.x, y: bounds.minY - HOUSE_HANDLE_OFFSET / this.state.view.scale };
    return { corners, center, handle, label: this.houseLabel };
  }

  /** Press while placing the house: on the handle turns it, on the house moves it, elsewhere moves the view. */
  private startHouseEdit(screen: Vec2, world: Vec2): void {
    const frame = this.houseFrame();
    const project = this.services.project.project;
    const mergeKey = `house-${++this.houseDrags}`;
    if (frame && distance(screen, worldToScreen(this.state.view, frame.handle)) <= HOUSE_HANDLE_RADIUS + 8) {
      const center = planCenter(project);
      const parcel = mainParcel(project.site);
      const walls = project.floors.flatMap((floor) => floor.walls.map((wall) => [wall.start, wall.end] as [Vec2, Vec2]));
      const houseAxis = mainAxis(walls);
      const plotAxis = parcel ? mainAxis(polygonEdges(parcel.polygon)) : null;
      this.interaction = {
        kind: 'turnHouse',
        center,
        startAngle: radToDeg(Math.atan2(world.y - center.y, world.x - center.x)),
        original: project,
        mergeKey,
        alignTurn: houseAxis !== null && plotAxis !== null ? axisTurn(houseAxis, plotAxis) : null,
      };
    } else if (frame && pointInPolygon(world, frame.corners)) {
      this.interaction = { kind: 'moveHouse', start: world, original: project, center: planCenter(project), mergeKey };
    } else {
      this.interaction = { kind: 'pan', button: 0, last: screen, start: screen, moved: false };
    }
    this.houseLabel = null;
    this.updateCursorStyle();
  }

  /** Garden tool: hedges are drawn as a line (2 points are enough), areas need 3 corners. */
  private get siteMinPoints(): number {
    if (this.state.siteKind === 'height') return 1;
    return this.state.siteKind === 'hedge' ? 2 : 3;
  }

  /** Garden tool: adds a corner; clicking the first corner again closes the area (or the hedge ring). */
  private addSitePoint(point: Vec2): void {
    if (this.state.siteKind === 'height') {
      // A height point is set with one click; its height is entered in the panel
      const created = addTerrainPoint(this.services, point);
      if (!created) {
        this.services.editor.notify('Das Gelände kommt aus dem Höhenmodell. Für Höhenpunkte erst im Panel „Gelände entfernen“.');
        return;
      }
      this.services.editor.set({ selectedIds: [created.id] });
      this.services.editor.notify('Höhenpunkt gesetzt – Höhe im Seitenpanel eintragen');
      return;
    }
    const first = this.siteDraft[0];
    if (first && this.siteDraft.length >= 3 && distance(point, first) <= Math.max(this.pickTolerance, 1)) {
      this.finishSiteArea(true);
      return;
    }
    const last = this.siteDraft[this.siteDraft.length - 1];
    if (last && distance(point, last) < 1) return; // second click of a double click
    this.siteDraft = [...this.siteDraft, point];
    this.services.editor.set({ siteDraftPoints: this.siteDraft.length });
  }

  private finishSiteArea(closed = false): void {
    if (this.state.siteKind === 'hedge' && this.siteDraft.length >= 2) {
      const hedges = addLineObjects(this.services, this.siteDraft, closed);
      this.siteDraft = [];
      this.services.editor.set({ siteDraftPoints: 0, selectedIds: hedges.map((hedge) => hedge.id) });
      if (hedges.length > 0) this.services.editor.notify(hedges.length === 1 ? `${lineItem(this.state.lineItemId).name}: gezogen` : `${lineItem(this.state.lineItemId).name}: ${hedges.length} Stücke gezogen`);
    } else if (this.state.siteKind !== 'hedge' && this.state.siteKind !== 'height' && this.siteDraft.length >= 3) {
      const area = addSiteArea(this.services, this.state.siteKind, this.siteDraft);
      this.services.editor.notify('Fläche angelegt');
      this.siteDraft = [];
      this.services.editor.set({ siteDraftPoints: 0, selectedIds: [area.id] });
    } else this.resetSiteDraft();
    this.refreshPointer();
  }

  private resetSiteDraft(): void {
    this.siteDraft = [];
    if (this.state.siteDraftPoints !== 0) this.services.editor.set({ siteDraftPoints: 0 });
    this.requestRender();
  }

  // ------------------------------------------------------------ furniture

  /** Moves the dragged furniture. A single object snaps against walls (and turns its back to them). */
  private updateObjectDrag(drag: Extract<Interaction, { kind: 'dragObjects' }>, world: Vec2): void {
    const primary = drag.floor.objects.find((object) => object.id === drag.primaryId);
    if (!primary) return;
    const target = add(primary.position, sub(world, drag.startWorld));
    // What lies in the roof keeps to the slope by itself (see editFloor)
    const placement = isRoofElement(primary) ? { position: target, rotation: primary.rotation } : snapObjectTo(this.services, primary, target, !this.shiftPressed);
    const delta = sub(placement.position, primary.position);
    this.publishStatus(world, 'none');
    const changes = new Map<Id, Partial<ObjectProps>>();
    for (const object of drag.floor.objects) {
      if (!drag.ids.includes(object.id)) continue;
      if (drag.ids.length === 1) changes.set(object.id, { position: placement.position, rotation: placement.rotation });
      else changes.set(object.id, { position: add(object.position, delta) });
    }
    if (Math.abs(delta.x) < 1e-9 && Math.abs(delta.y) < 1e-9 && placement.rotation === primary.rotation) {
      this.services.project.cancelMerge(drag.mergeKey);
      return;
    }
    this.services.project.execute(updateObjects(drag.floor, changes, 'Möbel verschieben'), { mergeKey: drag.mergeKey });
  }

  /** Turns furniture with the rotate handle; with the magnet in steps of the angle setting (default 15°). */
  private updateObjectRotation(drag: Extract<Interaction, { kind: 'rotateObject' }>, world: Vec2): void {
    const object = drag.floor.objects.find((candidate) => candidate.id === drag.id);
    if (!object) return;
    const toCursor = sub(world, object.position);
    if (Math.hypot(toCursor.x, toCursor.y) < 1e-6) return;
    // The handle sits in front of the object; the front direction is the rotation + 90°
    let rotation = (angleOf(toCursor) * 180) / Math.PI - 90;
    const { snap } = this.state;
    if (snap.enabled && !this.shiftPressed && snap.angleStep > 0) rotation = roundToStep(rotation, snap.angleStep);
    else rotation = Math.round(rotation); // free: whole degrees
    rotation = normalizeRotation(rotation);
    this.services.editor.set({ cursor: world });
    if (rotation === object.rotation) {
      this.services.project.cancelMerge(drag.mergeKey);
      return;
    }
    this.services.project.execute(updateObjects(drag.floor, new Map([[object.id, { rotation }]]), 'Möbel drehen'), {
      mergeKey: drag.mergeKey,
    });
  }

  /** Resizes furniture by dragging a corner; the opposite corner stays where it is. */
  private updateObjectResize(drag: Extract<Interaction, { kind: 'resizeObject' }>, world: Vec2): void {
    const object = drag.floor.objects.find((candidate) => candidate.id === drag.id);
    if (!object) return;
    const item = objectItem(object);
    const { width, depth } = objectSize(object, item);
    const signX = drag.corner === 1 || drag.corner === 2 ? 1 : -1;
    const signY = drag.corner >= 2 ? 1 : -1;
    const opposite = { x: (-signX * width) / 2, y: (-signY * depth) / 2 };
    const local = planToObjectAxes(object, world);
    const { snap } = this.state;
    const fit = (value: number) => {
      const snapped = snap.enabled && !this.shiftPressed ? roundToStep(value, snap.gridSize) : value;
      return Math.max(MIN_OBJECT_SIZE, snapped);
    };
    const newWidth = fit((local.x - opposite.x) * signX);
    const newDepth = fit((local.y - opposite.y) * signY);
    const centerLocal = { x: opposite.x + (signX * newWidth) / 2, y: opposite.y + (signY * newDepth) / 2 };
    const position = add(object.position, rotate(centerLocal, degToRad(object.rotation)));
    this.services.editor.set({ cursor: world });
    const change = {
      position,
      scale: { x: newWidth / item.width, y: newDepth / item.depth, z: object.scale.z },
    };
    this.services.project.execute(updateObjects(drag.floor, new Map([[object.id, change]]), 'Möbelgröße ändern'), {
      mergeKey: drag.mergeKey,
    });
  }

  /** Catalog item that follows the mouse while the furniture tool is active. */
  private previewObject(world: Vec2): PlacedObject | null {
    const itemId = this.state.placingItemId;
    if (!itemId) return null;
    if (findCatalogItem(itemId).roofElement) {
      const element = newRoofElement(activeFloor(this.services), itemId, world);
      return element && { ...element, id: PREVIEW_OBJECT_ID };
    }
    const draft = { ...mountToCeiling(activeFloor(this.services), createPlacedObject(findCatalogItem(itemId), world)), id: PREVIEW_OBJECT_ID };
    const placement = snapObjectTo(this.services, draft, world, !this.shiftPressed);
    return { ...draft, position: placement.position, rotation: placement.rotation };
  }

  // ------------------------------------------------------------ door / window tools

  private previewOpening(kind: OpeningKind, world: Vec2): OpeningPreview | null {
    // An untouched window size would need a two metre deep light well in a cellar
    const cellar = kind === 'window' && this.state.windowDefaults === DEFAULT_WINDOW && isCellar(activeFloor(this.services));
    const size = kind === 'door' ? this.state.doorDefaults : cellar ? CELLAR_WINDOW : this.state.windowDefaults;
    const placement = this.placeOpening(world, size.width);
    if (!placement) return null;
    return {
      wall: placement.wall,
      opening: createOpening(kind, placement.wall.id, placement.offset, size, { swingFlipped: placement.side < 0 }),
      valid: placement.valid,
    };
  }

  private insertOpening(kind: OpeningKind, world: Vec2): void {
    const preview = this.previewOpening(kind, world);
    if (!preview?.valid) return;
    this.services.project.execute(addOpening(activeFloor(this.services), preview.opening));
  }

  // ------------------------------------------------------------ wall tool

  private placePoint(point: Vec2): void {
    const chain = this.chain;
    this.typedLength = '';
    if (!chain) {
      this.chain = { start: point, last: point, lastWallId: null };
      this.services.editor.set({ chainActive: true });
      return;
    }
    if (distance(point, chain.last) < 1) return; // e.g. second click of a double click
    this.lastDirection = normalize(sub(point, chain.last));
    const { wallDefaults, activeFloorId } = this.state;
    const wall = createWall(chain.last, point, wallDefaults);
    const floor = this.services.project.project.floors.find((candidate) => candidate.id === activeFloorId);
    if (!floor) return;
    this.services.project.execute(addWalls(floor, [wall]));
    // Clicking the chain's first point closes the outline and ends the chain.
    if (samePoint(point, chain.start)) {
      this.chain = null;
      this.services.editor.set({ chainActive: false, draft: null });
      this.services.editor.notify('Raum geschlossen');
    } else this.chain = { start: chain.start, last: point, lastWallId: wall.id };
  }

  private finishChain(): void {
    if (!this.chain) return;
    this.resetChain();
    this.refreshPointer();
  }

  private resetChain(): void {
    this.chain = null;
    this.typedLength = '';
    this.services.editor.set({ draft: null, chainActive: false });
  }

  /** Applies a length typed on the keyboard in the current drawing direction. */
  private applyTypedLength(): void {
    const chain = this.chain;
    const value = parseNumber(this.typedLength);
    if (!chain || value === null || value < 1) {
      this.typedLength = '';
      this.refreshPointer();
      return;
    }
    let direction = this.preview ? normalize(sub(this.preview.point, chain.last)) : { x: 0, y: 0 };
    if (direction.x === 0 && direction.y === 0) direction = this.lastDirection;
    const end = add(chain.last, scale(direction, value));
    this.placePoint({ x: cleanNumber(end.x), y: cleanNumber(end.y) });
    this.refreshPointer();
  }

  // ------------------------------------------------------------ keyboard

  private onKeyDown(event: KeyboardEvent): void {
    if (isTypingTarget(event.target) || dialogOpen()) return;
    if (this.state.walking || this.state.viewMode === '3d') return; // keys belong to the 3D walk mode

    if (event.key === 'Shift' && !this.shiftPressed) {
      this.shiftPressed = true;
      this.refreshPointer();
      return;
    }
    const ctrl = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (ctrl && key === 'z') {
      event.preventDefault();
      if (event.shiftKey) this.services.project.redo();
      else this.services.project.undo();
      return;
    }
    if (ctrl && key === 'y') {
      event.preventDefault();
      this.services.project.redo();
      return;
    }
    if (ctrl && key === 'a') {
      event.preventDefault();
      selectAll(this.services);
      return;
    }
    if (ctrl && key === 'd') {
      event.preventDefault();
      duplicateObjects(this.services, this.state.selectedIds);
      return;
    }
    if (ctrl || event.altKey) return;

    // Typing a length while drawing a wall
    if (this.chain && /^[0-9.,]$/.test(event.key)) {
      event.preventDefault();
      this.typedLength += event.key;
      this.refreshPointer();
      return;
    }
    if (this.chain && event.key === 'Backspace' && this.typedLength) {
      event.preventDefault();
      this.typedLength = this.typedLength.slice(0, -1);
      this.refreshPointer();
      return;
    }

    // Arrow keys: move the selection by 1 cm (Shift: 10 cm) in screen directions, also when the view is turned
    const arrow = ARROW_DIRECTIONS[event.key];
    if (arrow && this.state.selectedIds.length > 0 && !this.chain) {
      const step = event.shiftKey ? 10 : 1;
      const angle = -viewRotation(this.state.view);
      const delta = {
        x: (arrow.x * Math.cos(angle) - arrow.y * Math.sin(angle)) * step,
        y: (arrow.x * Math.sin(angle) + arrow.y * Math.cos(angle)) * step,
      };
      if (nudgeSelection(this.services, delta)) event.preventDefault();
      return;
    }

    if (this.state.houseEdit && (event.key === 'Enter' || event.key === 'Escape')) {
      setHouseEdit(this.services, false);
      return;
    }
    switch (event.key) {
      case 'Enter':
        if (this.typedLength) this.applyTypedLength();
        else if (this.siteDraft.length > 0) this.finishSiteArea();
        else this.finishChain();
        break;
      case 'Escape':
        if (this.siteDraft.length > 0) this.resetSiteDraft();
        else if (this.typedLength) {
          this.typedLength = '';
          this.refreshPointer();
        } else if (this.chain) this.finishChain();
        else if (isCatalogTool(this.state.tool) && this.state.placingItemId) this.services.editor.set({ placingItemId: null });
        else if (this.state.selectedIds.length > 0) this.services.editor.set({ selectedIds: [] });
        else this.services.editor.set({ tool: 'select' });
        break;
      case 'Delete':
      case 'Backspace':
        event.preventDefault();
        deleteSelection(this.services);
        break;
      case ' ':
        event.preventDefault();
        if (!this.spacePressed) {
          this.spacePressed = true;
          this.updateCursorStyle();
        }
        break;
      default:
        if (key === 'v') this.services.editor.set({ tool: 'select' });
        else if (key === 'w') this.services.editor.chooseTool('wall');
        else if (key === 't') this.services.editor.chooseTool('door');
        else if (key === 'n') this.services.editor.chooseTool('window');
        else if (key === 'm') this.services.editor.chooseTool('furniture');
        else if (key === 's') this.services.editor.set({ tool: 'stairs' });
        else if (key === 'g') this.services.editor.chooseTool('site');
        else if (key === 'r') rotateObjects(this.services, this.state.selectedIds, event.shiftKey ? -90 : 90);
        // Q / E: turn furniture in fine steps (15°, with Shift 1°)
        else if (key === 'q' || key === 'e') {
          rotateObjects(this.services, this.state.selectedIds, (key === 'q' ? -1 : 1) * (event.shiftKey ? 1 : 15));
        }
        else if (key === 'x') mirrorObjects(this.services, this.state.selectedIds);
        else if (key === 'f') fitView(this.services);
    }
  }

  private onKeyUp(event: KeyboardEvent): void {
    if (event.key === 'Shift') {
      this.shiftPressed = false;
      this.refreshPointer();
    } else if (event.key === ' ') {
      this.spacePressed = false;
      this.updateCursorStyle();
    }
  }

  // ------------------------------------------------------------ rendering

  requestRender(): void {
    if (this.frameHandle !== null) return;
    this.frameHandle = requestAnimationFrame(() => {
      this.frameHandle = null;
      this.render();
    });
  }

  private render(): void {
    const state = this.state;
    const floor = activeFloor(this.services);
    const isDrawing = state.tool === 'wall';
    const project = this.services.project.project;
    const below = floorBelow(project, floor);
    const siteSelected = this.siteVisible;
    renderPlan(this.ctx, {
      lowerWalls: below?.walls ?? [],
      stairwells: floorHoles(below, floor),
      railings: floorRailings(below, floor).map((railing) => railing.segment),
      siteAreas: siteSelected ? project.site.areas : [],
      parcels: siteSelected ? (project.site.parcels ?? []) : [],
      terrainPoints: siteSelected ? (project.site.terrain?.points ?? []) : [],
      contours: siteSelected && project.site.terrain ? terrainContours(project.site.terrain) : [],
      aerial: siteSelected ? aerialPlanImage(project, state.aerial) : null,
      north: project.site.geo ? project.site.geo.rotation : null,
      siteDraft:
        state.tool === 'site' && (this.siteDraft.length > 0 || this.preview)
          ? { points: this.siteDraft, cursor: this.preview?.point ?? null, kind: state.siteKind, lineItemId: state.lineItemId }
          : null,
      width: state.viewportWidth,
      height: state.viewportHeight,
      pixelRatio: this.pixelRatio,
      palette: PLAN_PALETTES[state.theme],
      view: state.view,
      walls: floor.walls,
      openings: floor.openings,
      rooms: floor.rooms,
      selectedIds: new Set(state.selectedIds),
      hoverId: this.hoverId,
      showDimensions: state.showDimensions,
      gridSize: state.snap.gridSize,
      draft:
        isDrawing && this.chain && this.preview
          ? { start: this.chain.last, end: this.preview.point, thickness: state.wallDefaults.thickness }
          : null,
      snap:
        ((isDrawing || state.tool === 'site') && this.pointer) ||
        this.interaction.kind === 'dragHandle' ||
        this.interaction.kind === 'dragSiteCorner'
          ? this.preview
          : null,
      handles: this.selectedHandles(),
      hoverHandle: this.hoverHandle,
      openingPreview: state.tool === 'door' || state.tool === 'window' ? this.openingPreview : null,
      chainPoint: isDrawing ? (this.chain?.last ?? null) : null,
      attic: atticPlan(floor),
      objects: floor.objects,
      objectPreview: isCatalogTool(state.tool) ? this.objectPreview : null,
      objectHandles: (() => {
        const selected = this.selectedObject();
        return selected ? objectHandles(selected, state.view) : null;
      })(),
      hoverObjectHandle: this.hoverObjectHandle,
      deviceLinks: this.deviceLinks(),
      houseFrame: this.houseFrame(),
    });
  }
}

/** "Haus platzieren": the turning handle sits this far (screen px) above the house. */
const HOUSE_HANDLE_OFFSET = 44;
/** Turning the house snaps parallel to the boundary within this many degrees. */
const HOUSE_ALIGN_SNAP = 3;

/** Direction from `a` to `b` on screen in degrees (clockwise from the x axis, as the plan view turns). */
function screenAngle(a: Vec2, b: Vec2): number {
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
}

/** Two fingers must turn this far (degrees) before the view turns with them: pinching alone never turns it. */
export const TWIST_START = 10;

/** How far the view turns for a twist of the fingers (degrees): nothing below TWIST_START, then smoothly from 0. */
export function twistTurn(twist: number): number {
  return Math.abs(twist) <= TWIST_START ? 0 : twist - Math.sign(twist) * TWIST_START;
}
