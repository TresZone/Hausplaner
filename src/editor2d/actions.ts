import { replaceProjectCommand } from '../io/claudeExchange';
import type { FurnitureDesign } from '../model/types';
import { trimControls } from '../model/switches';
import { isKitchenUnit, readDesign } from '../catalog/design';
import { findCatalogItem } from '../catalog/catalog';
import { hasLabel, lineItem } from '../catalog/items/exterior';
import { isPlaceholderId } from '../catalog/items/placeholder';
import { isHexColor, objectItem } from '../catalog/objectItem';
import { CUSTOM_STAIR_ID, customStairItem, normalizeStairConfig } from '../catalog/stairs';
import { createId } from '../model/ids';
import { objectCorners, createPlacedObject, localToPlan, normalizeRotation, snapObject } from '../catalog/placement';
import {
  addObjects,
  type Command,
  type MaterialChange,
  type RoomMaterialChange,
  setOpenings,
  setSurfaceMaterials,
  setWallPanels,
  type WallMaterialChange,
  deleteItems,
  movePoints,
  updateObjects,
  updateOpenings,
  updateRoom,
  updateWalls,
  type ObjectProps,
  type OpeningProps,
  type WallProps,
} from '../model/commands';
import { setHouseDecor, setObjectDecor, setPlaceDecor } from '../model/decor';
import { createEmptyProject } from '../model/factory';
import { moveRoof, scaleRoof } from '../model/neighbourRoof';
import { mainParcel } from '../model/parcels';
import { createSampleProject } from '../model/sampleProject';
import {
  addCellarBelow,
  addFloorOnTop,
  addSiteArea as addSiteAreaCommand,
  createSiteArea,
  deleteFloor,
  moveFloor,
  deleteSiteAreas,
  addTerrainPoint as addTerrainPointCommand,
  createTerrainPoint,
  deleteTerrainPoints,
  updateTerrainPoints,
  renameFloor as renameFloorCommand,
  renameProject as renameProjectCommand,
  setFloorHeight as setFloorHeightCommand,
  rotatePlan as rotatePlanCommand,
  setAnnexRoof as setAnnexRoofCommand,
  setRoof as setRoofCommand,
  setShades,
  updateSiteAreas,
} from '../model/projectCommands';
import { isPitched, isRoofElement, MIN_ATTIC_PITCH, onSlope, roofSlopes } from '../model/attic';
import { bestLadderRotation } from '../model/building';
import { freeRoofElement, newRoofElement, roofElementSize } from '../model/roofElements';
import type { CatalogItem } from '../catalog/types';
import { groundFloor } from '../model/cellar';
export { groundFloor };
import { hasRailing, isPlatform } from '../model/platforms';
import { floorBelow, floorsBottomUp, stairHeightScale } from '../model/stairs';
import { canHaveShade } from '../catalog/shades';
import { facadeSpans, roomWallSpans, type WallStrip, withStrip } from '../model/wallPanels';
import { spotRowsFor, spotsInRoom } from '../model/roomSpots';
import { keepBack, mountToCeiling } from '../model/mounting';
import { aroundCorner, cornerOffset, cornerPartner, cornersFor } from '../model/cornerWindows';
import { canPlaceOpening, clampOffset } from '../model/openings';
import type { ProjectStore } from '../model/projectStore';
import { findFloor } from '../model/queries';
import { wallSideRooms, type WallSide } from '../model/surfaces';
import { roomAreaSquareMeters } from '../model/rooms';
import type { Floor, Id, OpenSides, Opening, PlacedObject, Project, ProjectMode, Roof, Room, Site, SiteArea, SiteAreaKind, StairConfig, StairRailingStyle, SwitchLink, TerrainPoint, Wall, WallPanel, WindowShade } from '../model/types';
import { groundHeightAt } from '../model/terrain';
import { boundsOf, pointInPolygon, projectOnSegment } from '../utils/geometry';
import { type Vec2, add, normalize, scale, sub } from '../utils/vec2';
import { roundToStep } from '../utils/math';
import type { EditorStore } from './editorState';
import { fitBounds, rotateViewAt, screenToWorld, zoomAt } from './viewport';

/** The two stores every part of the app works with. Passed around explicitly (no globals). */
export interface EditorServices {
  readonly project: ProjectStore;
  readonly editor: EditorStore;
}

export function activeFloor(services: EditorServices): Floor {
  const project = services.project.project;
  const floor = findFloor(project, services.editor.get().activeFloorId) ?? groundFloor(project);
  if (!floor) throw new Error('Project has no floors');
  return floor;
}

/** Selected objects of the active floor, sorted by type. */
export interface Selection {
  readonly walls: readonly Wall[];
  readonly openings: readonly Opening[];
  readonly rooms: readonly Room[];
  readonly objects: readonly PlacedObject[];
  /** Garden areas (they belong to the project, not to a floor). */
  readonly siteAreas: readonly SiteArea[];
  /** Height points of the terrain (format 12, also belong to the project). */
  readonly terrainPoints: readonly TerrainPoint[];
}

export function resolveSelection(floor: Floor, ids: readonly Id[], site?: Site): Selection {
  const set = new Set(ids);
  return {
    walls: floor.walls.filter((wall) => set.has(wall.id)),
    openings: floor.openings.filter((opening) => set.has(opening.id)),
    rooms: floor.rooms.filter((room) => set.has(room.id)),
    objects: floor.objects.filter((object) => set.has(object.id)),
    siteAreas: site ? site.areas.filter((area) => set.has(area.id)) : [],
    terrainPoints: site?.terrain ? site.terrain.points.filter((point) => set.has(point.id)) : [],
  };
}

/** Number of selected elements of all kinds. */
export const selectionCount = (selection: Selection): number =>
  selection.walls.length +
  selection.openings.length +
  selection.rooms.length +
  selection.objects.length +
  selection.siteAreas.length +
  selection.terrainPoints.length;

/** Zooms so that all walls of the active floor are visible. */
export function fitView(services: EditorServices): void {
  const { viewportWidth, viewportHeight } = services.editor.get();
  if (viewportWidth === 0 || viewportHeight === 0) return;
  const points: Vec2[] = activeFloor(services).walls.flatMap((wall) => [wall.start, wall.end]);
  // An empty plan with a loaded plot shows the plot (the house is planned on it)
  if (points.length === 0) points.push(...(mainParcel(services.project.project.site)?.polygon ?? []));
  const bounds = boundsOf(points) ?? { minX: -100, minY: -100, maxX: 900, maxY: 700 };
  const { view } = services.editor.get();
  services.editor.set({ view: fitBounds(bounds, viewportWidth, viewportHeight, 60, view.rotation ?? 0) });
}

/** Turns the 2D view (not the plan) by `delta` degrees clockwise around the middle of the canvas; null = back to 0°. */
export function rotateView(services: EditorServices, delta: number | null): void {
  const { view, viewportWidth, viewportHeight } = services.editor.get();
  const target = delta === null ? 0 : (view.rotation ?? 0) + delta;
  services.editor.set({ view: rotateViewAt(view, { x: viewportWidth / 2, y: viewportHeight / 2 }, target) });
}

/** Turns the view to `degrees` (clockwise) around the canvas center, e.g. while dragging the compass. */
export function setViewRotation(services: EditorServices, degrees: number): void {
  const { view, viewportWidth, viewportHeight } = services.editor.get();
  services.editor.set({ view: rotateViewAt(view, { x: viewportWidth / 2, y: viewportHeight / 2 }, degrees) });
}

/** Zooms around the canvas center (toolbar buttons). */
export function zoomBy(services: EditorServices, factor: number): void {
  const { view, viewportWidth, viewportHeight } = services.editor.get();
  services.editor.set({ view: zoomAt(view, { x: viewportWidth / 2, y: viewportHeight / 2 }, factor) });
}

export function deleteSelection(services: EditorServices): void {
  const ids = services.editor.get().selectedIds;
  if (ids.length === 0) return;
  const command = deleteItems(activeFloor(services), ids);
  if (!command.isEmpty) services.project.execute(command);
  const project = services.project.project;
  const areas = project.site.areas.filter((area) => ids.includes(area.id)).map((area) => area.id);
  if (areas.length > 0) services.project.execute(deleteSiteAreas(project, areas));
  const heights = (services.project.project.site.terrain?.points ?? []).filter((point) => ids.includes(point.id)).map((point) => point.id);
  if (heights.length > 0) services.project.execute(deleteTerrainPoints(services.project.project, heights));
  services.editor.set({ selectedIds: [] });
}

export function selectAll(services: EditorServices): void {
  const floor = activeFloor(services);
  services.editor.set({
    tool: 'select',
    selectedIds: [
      ...floor.walls.map((wall) => wall.id),
      ...floor.openings.map((opening) => opening.id),
      ...floor.objects.map((object) => object.id),
    ],
  });
}

/** Sets thickness and/or height of several walls in one undo step. */
export function setWallProperties(
  services: EditorServices,
  wallIds: readonly Id[],
  values: Partial<Pick<WallProps, 'thickness' | 'height'>>,
): void {
  const changes = new Map(wallIds.map((id) => [id, values]));
  services.project.execute(updateWalls(activeFloor(services), changes));
}

/** Changes a wall's length by moving its end point; walls connected at that end follow. */
export function setWallLength(services: EditorServices, wallId: Id, newLength: number): void {
  const floor = activeFloor(services);
  const wall = floor.walls.find((candidate) => candidate.id === wallId);
  if (!wall || newLength < 1) return;
  const direction = normalize(sub(wall.end, wall.start));
  const newEnd = add(wall.start, scale(direction, newLength));
  services.project.execute(movePoints(floor, [{ from: wall.end, to: newEnd }], 'Wandlänge ändern'));
}

/**
 * Changes doors/windows. Width and position are checked: the opening must stay inside its wall and
 * must not overlap another opening. Returns false (and changes nothing) if that is not possible.
 */
export function setOpeningProperties(
  services: EditorServices,
  openingIds: readonly Id[],
  values: Partial<OpeningProps>,
): boolean {
  const floor = activeFloor(services);
  const changes = new Map<Id, Partial<OpeningProps>>();
  let openings = floor.openings;
  for (const id of openingIds) {
    const opening = openings.find((candidate) => candidate.id === id);
    const wall = opening && floor.walls.find((candidate) => candidate.id === opening.wallId);
    if (!opening || !wall) continue;
    const next = { ...opening, ...values };
    if (opening.corner) {
      // Grows and shrinks away from the corner; the other half takes over height and colors
      next.offset = cornerOffset(wall, next.width, opening.corner);
      const partner = cornerPartner(opening, floor.walls, floor.openings);
      const { width: _width, offset: _offset, wallId: _wallId, ...both } = values;
      if (partner && !openingIds.includes(partner.id) && Object.keys(both).length > 0) changes.set(partner.id, { ...changes.get(partner.id), ...both });
    } else if (values.width !== undefined && values.offset === undefined) {
      // Grow/shrink around the center, but stay inside the wall
      const offset = clampOffset(wall, next.width, next.offset);
      if (offset === null) return false;
      next.offset = offset;
    }
    if (!canPlaceOpening(wall, openings, next, id, floor.walls)) return false;
    changes.set(id, values.width !== undefined || opening.corner ? { ...values, offset: next.offset } : values);
    openings = openings.map((candidate) => (candidate.id === id ? next : candidate));
  }
  if (changes.size > 0) services.project.execute(updateOpenings(floor, changes));
  return true;
}

/** Distance from the wall start to the opening's left edge (cm). */
/** Leads a window round the nearest corner of the house, with a second half in the next wall. */
export function makeCornerWindow(services: EditorServices, openingId: Id): boolean {
  const floor = activeFloor(services);
  const opening = floor.openings.find((candidate) => candidate.id === openingId);
  const corner = opening && cornersFor(opening, floor.walls, floor.openings)[0];
  if (!opening || !corner) return false;
  const [first, second] = aroundCorner(opening, corner, floor.walls, floor.openings);
  services.project.execute(setOpenings(floor, [...floor.openings.map((other) => (other.id === first.id ? first : other)), second], 'Fenster über Eck'));
  return true;
}

/** Ends a corner window: the other half goes, this one becomes an ordinary window beside the corner. */
export function endCornerWindow(services: EditorServices, openingId: Id): void {
  const floor = activeFloor(services);
  const opening = floor.openings.find((candidate) => candidate.id === openingId);
  const partner = opening && cornerPartner(opening, floor.walls, floor.openings);
  services.project.execute(setOpenings(floor, floor.openings.filter((other) => other.id !== partner?.id), 'Eckfenster auflösen'));
}

/** Changes the sun protection of windows; null takes it away. New ones hang half-way, so one sees them at once. */
export function setShade(services: EditorServices, ids: readonly Id[], values: Partial<WindowShade> | null, mergeKey?: string): void {
  const floor = activeFloor(services);
  const changes = new Map<Id, Partial<OpeningProps>>();
  for (const opening of floor.openings) {
    if (!ids.includes(opening.id) || !canHaveShade(opening)) continue;
    if (values === null) changes.set(opening.id, { shade: undefined });
    else if (opening.shade || values.kind) changes.set(opening.id, { shade: { kind: 'shutter', closed: 40, ...opening.shade, ...values } });
  }
  if (changes.size > 0) services.project.execute(updateOpenings(floor, changes, 'Sonnenschutz ändern'), { mergeKey });
}

/** Gives every window and terrace door of the house the sun protection of one of them, in one undo step. */
export function applyShadeEverywhere(services: EditorServices, from: Opening): void {
  const { project } = services.project;
  services.project.execute(setShades(project, from.shade));
  services.editor.notify('Sonnenschutz für alle Fenster übernommen');
}

export const openingStartDistance = (opening: Opening): number => opening.offset - opening.width / 2;

export function setOpeningStartDistance(services: EditorServices, opening: Opening, distance: number): boolean {
  return setOpeningProperties(services, [opening.id], { offset: distance + opening.width / 2 });
}

export function renameRoom(services: EditorServices, roomId: Id, name: string): void {
  const trimmed = name.trim();
  if (trimmed) services.project.execute(updateRoom(activeFloor(services), roomId, { name: trimmed }));
}

// ------------------------------------------------------------ surface materials (Phase 6)

/** Material of one side of the selected walls ("left" = side A, "right" = side B). */
export function setWallSideMaterial(
  services: EditorServices,
  wallIds: readonly Id[],
  side: WallSide,
  material: MaterialChange,
  mergeKey?: string,
): void {
  const change: WallMaterialChange = side === 'left' ? { left: material } : { right: material };
  const walls = new Map(wallIds.map((id) => [id, change] as const));
  services.project.execute(setSurfaceMaterials(activeFloor(services), walls, new Map(), 'Wandmaterial ändern'), { mergeKey });
}

export function setRoomSurfaceMaterial(
  services: EditorServices,
  roomId: Id,
  surface: 'floor' | 'ceiling',
  material: MaterialChange,
  mergeKey?: string,
): void {
  const change: RoomMaterialChange = surface === 'floor' ? { floor: material } : { ceiling: material };
  const label = surface === 'floor' ? 'Bodenbelag ändern' : 'Decke ändern';
  services.project.execute(setSurfaceMaterials(activeFloor(services), new Map(), new Map([[roomId, change]]), label), { mergeKey });
}

/** Gives all wall sides that face the room the same material. */
export function setRoomWallsMaterial(services: EditorServices, roomId: Id, material: MaterialChange, mergeKey?: string): void {
  const floor = activeFloor(services);
  const walls = new Map<Id, WallMaterialChange>();
  for (const wall of floor.walls) {
    const rooms = wallSideRooms(wall, floor.rooms);
    const left = rooms.left?.id === roomId;
    const right = rooms.right?.id === roomId;
    if (left || right) walls.set(wall.id, { ...(left ? { left: material } : {}), ...(right ? { right: material } : {}) });
  }
  if (walls.size === 0) return;
  services.project.execute(setSurfaceMaterials(floor, walls, new Map(), 'Wände des Raums ändern'), { mergeKey });
}

/** Strip of tiles or panelling along the floor of a room (format 23); null takes it away. */
export function setRoomStrip(services: EditorServices, roomId: Id, strip: WallStrip | null, mergeKey?: string): void {
  const floor = activeFloor(services);
  const room = floor.rooms.find((candidate) => candidate.id === roomId);
  if (room) services.project.execute(setWallPanels(floor, withStrip(roomWallSpans(floor, room), strip), 'Wände halbhoch verkleiden'), { mergeKey });
}

/** Plinth around the house: the lowest strip of all outer walls of the active floor. */
export function setPlinth(services: EditorServices, strip: WallStrip | null, mergeKey?: string): void {
  const floor = activeFloor(services);
  services.project.execute(setWallPanels(floor, withStrip(facadeSpans(floor), strip), 'Sockel ändern'), { mergeKey });
}

/** The panels of one wall. */
export function changeWallPanels(services: EditorServices, wallId: Id, panels: readonly WallPanel[], mergeKey?: string): void {
  services.project.execute(setWallPanels(activeFloor(services), new Map([[wallId, panels]])), { mergeKey });
}

/** Material of the facade: every wall side that does not face a room. */
export function setFacadeMaterial(services: EditorServices, material: MaterialChange, mergeKey?: string): void {
  const floor = activeFloor(services);
  const walls = new Map<Id, WallMaterialChange>();
  for (const wall of floor.walls) {
    const rooms = wallSideRooms(wall, floor.rooms);
    if (rooms.left && rooms.right) continue;
    walls.set(wall.id, { ...(!rooms.left ? { left: material } : {}), ...(!rooms.right ? { right: material } : {}) });
  }
  if (walls.size === 0) return;
  services.project.execute(setSurfaceMaterials(floor, walls, new Map(), 'Fassade ändern'), { mergeKey });
}

/**
 * Replaces the current project (new / opened file / example). Clears undo history and selection
 * and switches back to the start tool (default "Select", so a first tap never draws a wall by accident).
 */
export function loadProject(services: EditorServices, project: Project): void {
  services.project.load(project);
  services.editor.set({
    tool: services.editor.get().startTool,
    activeFloorId: groundFloor(project)?.id ?? '',
    selectedIds: [],
    placingItemId: null,
  });
  fitView(services);
}

/**
 * Replaces the plan with one pasted from Claude's answer, as one undoable step: Strg+Z brings the
 * previous plan back.
 */
export function replaceProjectUndoable(services: EditorServices, pasted: Project): void {
  const current = services.project.project;
  // The pasted plan never switches the mode (going online needs the user's own choice), and a plot loaded before
  // stays when the answer leaves it out (chats usually drop the long boundary lists)
  const project: Project = {
    ...pasted,
    mode: current.mode,
    site:
      pasted.site.parcels || !current.site.parcels
        ? pasted.site
        : { ...pasted.site, parcels: current.site.parcels, ...(current.site.geo ? { geo: current.site.geo } : {}) },
  };
  services.project.execute(replaceProjectCommand(current, project));
  const activeFloorId = services.editor.get().activeFloorId;
  services.editor.set({
    activeFloorId: project.floors.some((floor) => floor.id === activeFloorId) ? activeFloorId : (groundFloor(project)?.id ?? ''),
    selectedIds: [],
    placingItemId: null,
  });
  fitView(services);
}

export function newProject(services: EditorServices): void {
  loadProject(services, createEmptyProject());
}

export function loadSample(services: EditorServices): void {
  loadProject(services, createSampleProject());
}

// ------------------------------------------------------------ floors, roof (Phase 7)

export function switchFloor(services: EditorServices, floorId: Id): void {
  if (services.editor.get().activeFloorId === floorId) return;
  services.editor.set({ activeFloorId: floorId, selectedIds: [] });
}

/** Adds a floor on top (with the outer walls of the floor below) and switches to it. */
export function addFloor(services: EditorServices): void {
  const { command, floorId } = addFloorOnTop(services.project.project);
  services.project.execute(command);
  services.editor.set({ activeFloorId: floorId, selectedIds: [] });
  services.editor.notify('Neues Geschoss mit den Außenwänden von unten angelegt');
}

/** Adds a cellar below the house (with its outer walls) and switches to it. */
export function addCellar(services: EditorServices): void {
  const { command, floorId } = addCellarBelow(services.project.project);
  services.project.execute(command);
  services.editor.set({ activeFloorId: floorId, selectedIds: [] });
  services.editor.notify('Keller mit den Außenwänden des Hauses angelegt. Eine Treppe hier im Keller führt nach oben.');
}

/** Deletes a floor; the floor below (or the new lowest floor) becomes active. */
export function removeFloor(services: EditorServices, floorId: Id): boolean {
  const project = services.project.project;
  const command = deleteFloor(project, floorId);
  if (!command) return false;
  const floors = floorsBottomUp(project);
  const index = floors.findIndex((floor) => floor.id === floorId);
  const next = floors[index - 1] ?? floors[index + 1];
  services.project.execute(command);
  if (services.editor.get().activeFloorId === floorId && next) services.editor.set({ activeFloorId: next.id, selectedIds: [] });
  return true;
}

/** Moves a floor one level up or down (swaps it with its neighbour); returns the floor's new name. */
export function shiftFloor(services: EditorServices, floorId: Id, direction: 'up' | 'down'): string | null {
  const command = moveFloor(services.project.project, floorId, direction);
  if (!command) return null;
  services.project.execute(command);
  return services.project.project.floors.find((floor) => floor.id === floorId)?.name ?? null;
}

export function renameFloor(services: EditorServices, floorId: Id, name: string): void {
  const trimmed = name.trim();
  if (trimmed) services.project.execute(renameFloorCommand(services.project.project, floorId, trimmed));
}

/** Name of the house; empty names are ignored. */
export function renameProject(services: EditorServices, name: string): void {
  const trimmed = name.trim();
  if (trimmed && trimmed !== services.project.project.name) {
    services.project.execute(renameProjectCommand(services.project.project, trimmed));
  }
}

/** Starts an empty plan with a name and mode chosen by the user (welcome screen, "Neue Zeichnung"). */
export function newNamedProject(services: EditorServices, name: string, mode: ProjectMode = 'offline'): void {
  loadProject(services, createEmptyProject(name.trim() || DEFAULT_HOUSE_NAME, mode));
}

/** Name of a new house when the user does not type one. */
export const DEFAULT_HOUSE_NAME = 'Mein Haus';

export function setFloorHeight(services: EditorServices, floorId: Id, height: number): void {
  services.project.execute(setFloorHeightCommand(services.project.project, floorId, height));
}

/** Roof of the active floor; null removes it. mergeKey joins the steps of one slider drag. */
export function setRoof(services: EditorServices, roof: Roof | null, mergeKey?: string): void {
  const floor = activeFloor(services);
  services.project.execute(setRoofCommand(services.project.project, floor.id, roof, roof ? 'Dach ändern' : 'Dach entfernen'), {
    mergeKey,
  });
}

/** Own roof of a part of a floor without a floor above (format 15); null: back to the plain flat roof. */
export function setAnnexRoof(services: EditorServices, floorId: Id, at: Vec2, roof: Roof | null, mergeKey?: string): void {
  const annex = roof ? { ...roof, at } : null;
  services.project.execute(setAnnexRoofCommand(services.project.project, floorId, at, annex), { mergeKey });
}

// ------------------------------------------------------------ garden (Phase 7)

export function addSiteArea(services: EditorServices, kind: SiteAreaKind, polygon: readonly Vec2[]): SiteArea {
  const area = createSiteArea(kind, polygon);
  services.project.execute(addSiteAreaCommand(services.project.project, area));
  return area;
}

/** Catalog item that the garden tool draws as a line ("Hecke ziehen"). */
export const HEDGE_ITEM_ID = 'hedge';
/** Hedges shorter than this (cm) are not created: a slip of the finger, not a hedge. */
const MIN_HEDGE_LENGTH = 20;

/**
 * Hedge pieces along a drawn line: one hedge per segment, as long as the segment and turned along it.
 * Where two segments meet, both reach half the hedge depth past the corner, so the corner is closed.
 * `closed`: the line comes back to its first point (a hedge all around).
 * `plot`: the own plot's boundary. A piece drawn exactly on the boundary moves inwards by half its depth, so
 * the hedge stands on the own plot right up to the boundary.
 */
export function hedgeObjects(points: readonly Vec2[], closed = false, itemId = HEDGE_ITEM_ID, plot?: readonly Vec2[]): PlacedObject[] {
  const item = findCatalogItem(itemId);
  const ring = closed && points.length >= 3 ? [...points, points[0]!] : [...points];
  const count = ring.length - 1;
  const objects: PlacedObject[] = [];
  for (let i = 0; i < count; i++) {
    const a = ring[i]!;
    const b = ring[i + 1]!;
    const along = sub(b, a);
    const length = Math.hypot(along.x, along.y);
    if (length < MIN_HEDGE_LENGTH) continue;
    const direction = scale(along, 1 / length);
    // Joints: the hedge continues there, so this piece reaches past the corner
    const extendStart = closed || i > 0 ? item.depth / 2 : 0;
    const extendEnd = closed || i < count - 1 ? item.depth / 2 : 0;
    const start = sub(a, scale(direction, extendStart));
    const end = add(b, scale(direction, extendEnd));
    const width = length + extendStart + extendEnd;
    const rotation = normalizeRotation((Math.atan2(direction.y, direction.x) * 180) / Math.PI);
    let middle = scale(add(start, end), 0.5);
    if (plot && onBoundary(a, b, plot)) {
      const normal = { x: -direction.y, y: direction.x };
      const probe = add(scale(add(a, b), 0.5), scale(normal, 1));
      const inward = pointInPolygon(probe, plot) ? normal : scale(normal, -1);
      middle = add(middle, scale(inward, item.depth / 2));
    }
    const created = createPlacedObject(item, middle, rotation);
    objects.push({ ...created, scale: { ...created.scale, x: Math.round(width) / item.width } });
  }
  return objects;
}

/** Is the segment a–b on one edge of the polygon (both ends within 1 cm of the same edge)? */
function onBoundary(a: Vec2, b: Vec2, polygon: readonly Vec2[]): boolean {
  return polygon.some((p, i) => {
    const q = polygon[(i + 1) % polygon.length]!;
    return projectOnSegment(a, p, q).distance <= 1 && projectOnSegment(b, p, q).distance <= 1;
  });
}

/** Garden tool, along a line: adds the chosen hedge, fence or wall on the ground floor in one undo step. */
export function addLineObjects(services: EditorServices, points: readonly Vec2[], closed = false): PlacedObject[] {
  const floor = groundFloor(services.project.project) ?? activeFloor(services);
  const line = lineItem(services.editor.get().lineItemId);
  const objects = hedgeObjects(points, closed, line.id, mainParcel(services.project.project.site)?.polygon);
  if (objects.length > 0) services.project.execute(addObjects(floor, objects, `${line.name} ziehen`));
  return objects;
}

export function setSiteAreaKind(services: EditorServices, ids: readonly Id[], kind: SiteAreaKind): void {
  // Only a neighbouring house has a roof
  const changes = new Map(ids.map((id) => [id, kind === 'neighbour' ? { kind } : { kind, roof: undefined }] as const));
  services.project.execute(updateSiteAreas(services.project.project, changes, 'Flächenart ändern'));
}

/** Height of neighbouring houses (cm). */
export function setNeighbourHeight(services: EditorServices, ids: readonly Id[], height: number): void {
  // A height entered by hand is no longer an estimate
  const next = Math.round(Math.min(Math.max(height, 100), 10000));
  const roofs = new Map(services.project.project.site.areas.map((area) => [area.id, area.roof]));
  const changes = new Map(
    ids.map((id) => {
      const roof = roofs.get(id);
      return [id, { height: next, heightFrom: undefined, ...(roof ? { roof: scaleRoof(roof, next) } : {}) }] as const;
    }),
  );
  services.project.execute(updateSiteAreas(services.project.project, changes, 'Höhe ändern'));
}

/** Moves garden areas (dragging); mergeKey makes one drag a single undo step. */
export function moveSiteAreas(services: EditorServices, originals: readonly SiteArea[], delta: Vec2, mergeKey: string): void {
  const changes = new Map(
    originals.map(
      (area) => [area.id, { polygon: area.polygon.map((p) => add(p, delta)), ...(area.roof ? { roof: moveRoof(area.roof, delta) } : {}) }] as const,
    ),
  );
  services.project.execute(updateSiteAreas(services.project.project, changes, 'Fläche verschieben'), { mergeKey });
}

/** Moves one corner of a garden area. */
export function moveSiteAreaPoint(services: EditorServices, area: SiteArea, index: number, point: Vec2, mergeKey: string): void {
  const polygon = area.polygon.map((p, i) => (i === index ? point : p));
  // The real roof of a neighbouring house no longer fits another outline: it becomes a plain block
  const change = area.roof ? { polygon, roof: undefined } : { polygon };
  services.project.execute(updateSiteAreas(services.project.project, new Map([[area.id, change]]), 'Ecke verschieben'), { mergeKey });
}

// ------------------------------------------------------------ terrain (format 12)

/**
 * Garden tool, mode "Höhenpunkt": sets a height point. It starts with the height the ground has there now, so
 * setting a point changes nothing until its height is entered.
 */
export function addTerrainPoint(services: EditorServices, position: Vec2): TerrainPoint | null {
  const project = services.project.project;
  // With an imported terrain model the ground comes from it; height points would have no effect
  if (project.site.terrain?.grid) return null;
  const point = createTerrainPoint(position, groundHeightAt(project.site.terrain, position));
  services.project.execute(addTerrainPointCommand(project, point));
  return point;
}

/** Height (cm above ±0) of the given height points. */
export function setTerrainHeight(services: EditorServices, ids: readonly Id[], height: number): void {
  const changes = new Map(ids.map((id) => [id, { height }] as const));
  services.project.execute(updateTerrainPoints(services.project.project, changes, 'Höhe ändern'));
}

/** Moves height points (dragging); mergeKey makes one drag a single undo step. */
export function moveTerrainPoints(services: EditorServices, originals: readonly TerrainPoint[], delta: Vec2, mergeKey: string): void {
  const changes = new Map(originals.map((point) => [point.id, { position: add(point.position, delta) }] as const));
  services.project.execute(updateTerrainPoints(services.project.project, changes, 'Höhenpunkt verschieben'), { mergeKey });
}

/** Total net floor area of all rooms on the floor (m²). */
export const floorArea = (floor: Floor): number =>
  floor.rooms.reduce((sum, room) => sum + roomAreaSquareMeters(room), 0);

// ------------------------------------------------------------ furniture

/** Distance (cm) within which furniture jumps against a wall. */
export const WALL_SNAP_DISTANCE = 30;

/** Where new furniture goes without a pointer position: the middle of what the user is looking at. */
export function placementCenter(services: EditorServices): Vec2 {
  const state = services.editor.get();
  if (state.viewMode === '3d' && state.view3dCenter) return state.view3dCenter;
  const { view, viewportWidth, viewportHeight } = state;
  if (viewportWidth > 0 && viewportHeight > 0) {
    return screenToWorld(view, { x: viewportWidth / 2, y: viewportHeight / 2 });
  }
  return state.view3dCenter ?? { x: 0, y: 0 };
}

/** Snaps a moved object to grid / walls with the current magnet settings. */
export function snapObjectTo(services: EditorServices, object: PlacedObject, position: Vec2, magnet = true) {
  const { snap } = services.editor.get();
  return snapObject(object, position, {
    enabled: snap.enabled && magnet,
    gridSize: snap.gridSize,
    wallTolerance: WALL_SNAP_DISTANCE,
    walls: activeFloor(services).walls,
    boundary: plotBoundary(services),
  });
}

/** Lines of the own plot's boundary when the ground floor (with the garden) is being edited. */
export function plotBoundary(services: EditorServices): [Vec2, Vec2][] {
  const project = services.project.project;
  const parcel = mainParcel(project.site);
  if (!parcel || groundFloor(project)?.id !== services.editor.get().activeFloorId) return [];
  return parcel.polygon.map((p, i) => [p, parcel.polygon[(i + 1) % parcel.polygon.length]!] as [Vec2, Vec2]);
}

/** Adds a catalog item at `position` (default: middle of the view), selects it and switches to the select tool. */
export function placeCatalogItem(services: EditorServices, itemId: string, position?: Vec2): PlacedObject {
  const item = findCatalogItem(itemId);
  const floor = activeFloor(services);
  const created = mountToCeiling(floor, createPlacedObject(item, position ?? placementCenter(services)));
  // Stairs are as high as the floor, so their top step ends at the floor above
  // New attic ladders are folded: the hatch is closed until one goes up
  const draft = item.stair
    ? { ...created, scale: { x: 1, y: 1, z: stairHeightScale(floor, item) }, ...(item.stair.hatch ? { folded: true } : {}) }
    : created;
  const placement = snapObjectTo(services, draft, draft.position);
  const placed = { ...draft, position: placement.position, rotation: placement.rotation };
  // An attic ladder turns so that there is room to step off under the roof
  const object = item.stair?.hatch ? { ...placed, rotation: bestLadderRotation(floor, placed) } : placed;
  services.project.execute(addObjects(floor, [object], `${item.name} einfügen`));
  services.editor.set({ tool: 'select', selectedIds: [object.id], placingItemId: null });
  return object;
}

/** Adds what was picked in the catalog: furniture where it is put, roof windows and dormers (format 20) into the roof. */
export function placeFromCatalog(services: EditorServices, itemId: string, position?: Vec2): PlacedObject | null {
  const item = findCatalogItem(itemId);
  if (item.platform && !floorBelow(services.project.project, activeFloor(services))) {
    services.editor.notify(
      item.platform.kind === 'void'
        ? `${item.name}: bitte zuerst zum Obergeschoss wechseln, dort entsteht die Öffnung im Boden`
        : `${item.name}: bitte zuerst zum Obergeschoss wechseln, der Boden liegt auf dessen Höhe`,
      'error',
    );
    return null;
  }
  return item.roofElement ? placeRoofElement(services, item, position) : placeCatalogItem(services, itemId, position);
}

function placeRoofElement(services: EditorServices, item: CatalogItem, position?: Vec2): PlacedObject | null {
  const floor = activeFloor(services);
  // Without a point in the plan: beside what is there already
  const object = position ? newRoofElement(floor, item.id, position) : freeRoofElement(floor, item.id, placementCenter(services));
  if (!object) {
    const top = floorsBottomUp(services.project.project).at(-1);
    services.editor.notify(
      top && top.id !== floor.id && isPitched(top.roof)
        ? `${item.name}: bitte zuerst zum obersten Geschoss „${top.name}“ wechseln`
        : isPitched(floor.roof)
          ? `${item.name}: Auf dieser Dachfläche ist nicht genug Platz`
          : `${item.name}: Dafür braucht das Haus ein Sattel- oder Pultdach mit mindestens ${MIN_ATTIC_PITCH}°, keinen Walm (Eigenschaften, „Dach“)`,
      'error',
    );
    return null;
  }
  services.project.execute(addObjects(floor, [object], `${item.name} einfügen`));
  services.editor.set({ tool: 'select', selectedIds: [object.id], placingItemId: null });
  return object;
}

/** Size of roof windows and dormers (cm): windows are measured up the slope, `sill` moves them up or down it. */
export function setRoofElementSize(services: EditorServices, ids: readonly Id[], values: { readonly width?: number; readonly length?: number; readonly sill?: number }): void {
  const floor = activeFloor(services);
  const slopes = roofSlopes(floor);
  const changes = new Map<Id, Partial<ObjectProps>>();
  for (const object of floor.objects) {
    if (!ids.includes(object.id)) continue;
    const size = roofElementSize(floor, object);
    const place = onSlope(slopes, object);
    if (!size || !place) continue;
    const item = findCatalogItem(object.catalogId);
    const { slope } = place;
    const depth = (values.length ?? size.length) / (size.kind === 'window' ? Math.hypot(1, slope.tan) : 1);
    const up = values.sill !== undefined && size.sill !== null ? (values.sill - size.sill) / slope.tan : 0;
    changes.set(object.id, {
      position: slope.at(place.along, (place.front + place.back) / 2 + up),
      scale: { x: (values.width ?? size.width) / item.width, y: depth / item.depth, z: 1 },
    });
  }
  if (changes.size > 0) services.project.execute(updateObjects(floor, changes, 'Größe ändern'));
}

export interface ObjectDimensions {
  readonly width?: number;
  readonly depth?: number;
  readonly height?: number;
  readonly rotation?: number;
  readonly elevation?: number;
}

/** Sets size (cm), rotation and height above the floor of furniture in one undo step. */
/** Brightness of lamps (1 = 100 %, 0 = off). mergeKey joins the steps of one slider drag into one undo step. */
export function setLampBrightness(services: EditorServices, ids: readonly Id[], brightness: number, mergeKey?: string): void {
  const value = Math.max(0, Math.min(3, Math.round(brightness * 100) / 100));
  const changes = new Map<Id, Partial<ObjectProps>>(ids.map((id) => [id, { brightness: value }]));
  services.project.execute(updateObjects(activeFloor(services), changes, 'Helligkeit ändern'), { mergeKey });
}

/** What one key of a switch operates; an empty link means the usual of this switch (see model/switches.ts). */
export function setSwitchLink(services: EditorServices, id: Id, index: number, link: SwitchLink): void {
  const floor = activeFloor(services);
  const device = floor.objects.find((object) => object.id === id);
  const keys = device && objectItem(device).device?.keys;
  if (!device || !keys?.[index]) return;
  const controls = trimControls(keys.map((_, i) => (i === index ? link : (device.controls?.[i] ?? {}))));
  services.project.execute(updateObjects(floor, new Map([[id, { controls }]]), 'Schalter zuweisen'));
}

/** Railing style of the selected stairs ('none' removes it, as in files without one). */
export function setStairRailing(services: EditorServices, ids: readonly Id[], style: StairRailingStyle): void {
  const floor = activeFloor(services);
  const stairs = floor.objects.filter((object) => ids.includes(object.id) && hasRailing(object));
  // Left out in the file when it is the usual one: none for stairs, steel for balconies and voids
  const railingOf = (object: PlacedObject) => (style === (isPlatform(object) ? 'steel' : 'none') ? undefined : style);
  const changes = new Map<Id, Partial<ObjectProps>>(stairs.filter((object) => object.railing !== railingOf(object)).map((object) => [object.id, { railing: railingOf(object) }]));
  if (changes.size === 0) return;
  services.project.execute(updateObjects(floor, changes, 'Geländer ändern'));
}

export function setObjectProperties(services: EditorServices, ids: readonly Id[], values: ObjectDimensions): void {
  const floor = activeFloor(services);
  const changes = new Map<Id, Partial<ObjectProps>>();
  for (const object of floor.objects) {
    if (!ids.includes(object.id)) continue;
    const item = objectItem(object);
    const change: { -readonly [K in keyof ObjectProps]?: ObjectProps[K] } = {};
    if (values.width !== undefined || values.depth !== undefined || values.height !== undefined) {
      change.scale = {
        x: values.width !== undefined ? values.width / item.width : object.scale.x,
        y: values.depth !== undefined ? values.depth / item.depth : object.scale.y,
        z: values.height !== undefined ? values.height / item.height : object.scale.z,
      };
      // What leans against a wall grows into the room, its back stays at the wall
      if (values.depth !== undefined && item.againstWall && atWall(floor, object)) change.position = keepBack(object, values.depth);
    }
    if (values.rotation !== undefined) change.rotation = normalizeRotation(values.rotation);
    if (values.elevation !== undefined) change.elevation = values.elevation;
    changes.set(object.id, change);
  }
  if (changes.size > 0) services.project.execute(updateObjects(floor, changes));
}

/** Does the back of an object touch a wall? */
function atWall(floor: Floor, object: PlacedObject): boolean {
  const [a, b] = objectCorners(object);
  const back = scale(add(a, b), 0.5);
  return floor.walls.some((wall) => projectOnSegment(back, wall.start, wall.end).distance <= wall.thickness / 2 + 2);
}

/** Turns furniture around its own center (degrees, clockwise in the plan). */
export function rotateObjects(services: EditorServices, ids: readonly Id[], delta: number): void {
  const floor = activeFloor(services);
  const changes = new Map<Id, Partial<ObjectProps>>();
  for (const object of floor.objects) {
    if (ids.includes(object.id)) changes.set(object.id, { rotation: normalizeRotation(object.rotation + delta) });
  }
  if (changes.size > 0) services.project.execute(updateObjects(floor, changes, 'Möbel drehen'));
}

/** Recessed spots all over a room's ceiling, or away again. */
export function toggleRoomSpots(services: EditorServices, roomId: Id): void {
  const floor = activeFloor(services);
  const room = floor.rooms.find((candidate) => candidate.id === roomId);
  if (!room) return;
  const present = spotsInRoom(floor, room);
  if (present.length > 0) services.project.execute(deleteItems(floor, present.map((object) => object.id)));
  else {
    const rows = spotRowsFor(floor, room);
    if (rows.length > 0) services.project.execute(addObjects(floor, rows, 'Einbaustrahler einsetzen'));
  }
}

/** Back to the catalog size. */
export function resetObjectSize(services: EditorServices, ids: readonly Id[]): void {
  const floor = activeFloor(services);
  const changes = new Map<Id, Partial<ObjectProps>>(
    floor.objects.filter((object) => ids.includes(object.id)).map((object) => {
      const item = objectItem(object);
      // Stairs keep the floor height
      return [object.id, { scale: { x: 1, y: 1, z: item.stair ? stairHeightScale(floor, item) : 1 } }];
    }),
  );
  if (changes.size > 0) services.project.execute(updateObjects(floor, changes, 'Originalgröße'));
}

/** Copies the selected furniture a little offset and selects the copies (with all their settings). */
export function duplicateObjects(services: EditorServices, ids: readonly Id[]): void {
  const floor = activeFloor(services);
  const { snap } = services.editor.get();
  const offset = Math.max(roundToStep(30, snap.gridSize), snap.gridSize);
  const copies = floor.objects
    .filter((object) => ids.includes(object.id))
    .map((object) => ({
      ...object,
      id: createId('object'),
      // Roof windows and dormers: beside the first one on the same slope
      position: isRoofElement(object)
        ? localToPlan(object, { x: findCatalogItem(object.catalogId).width + 40 / object.scale.x, y: 0 })
        : add(object.position, { x: offset, y: offset }),
    }));
  if (copies.length === 0) return;
  services.project.execute(addObjects(floor, copies, copies.length === 1 ? 'Duplizieren' : `${copies.length} Möbel duplizieren`));
  services.editor.set({ selectedIds: copies.map((copy) => copy.id) });
}

/** Mirrors furniture left–right (e.g. a corner sofa with the long side on the other end); again undoes it. */
export function mirrorObjects(services: EditorServices, ids: readonly Id[]): void {
  const floor = activeFloor(services);
  const changes = new Map<Id, Partial<ObjectProps>>(
    floor.objects.filter((object) => ids.includes(object.id)).map((object) => [object.id, { mirrored: object.mirrored ? undefined : true }]),
  );
  if (changes.size > 0) services.project.execute(updateObjects(floor, changes, 'Spiegeln'));
}

/** Folds folding tables up (true) or opens them (false); the 3D view folds them with an animation. */
export function setFolded(services: EditorServices, ids: readonly Id[], folded: boolean): void {
  const floor = activeFloor(services);
  const value = folded || undefined;
  const changes = new Map<Id, Partial<ObjectProps>>(
    floor.objects
      .filter((object) => ids.includes(object.id) && findCatalogItem(object.catalogId).foldable && object.folded !== value)
      .map((object) => [object.id, { folded: value }]),
  );
  if (changes.size > 0) services.project.execute(updateObjects(floor, changes, folded ? 'Zuklappen' : 'Aufklappen'));
}

/** Decorates a room (null: everything outside) or clears it. */
export function decoratePlace(services: EditorServices, placeId: Id | null, on: boolean): void {
  services.project.execute(setPlaceDecor(activeFloor(services), placeId, on));
}

/** Decorates single pieces of furniture, or clears them. */
export function decorateObjects(services: EditorServices, ids: readonly Id[], on: boolean): void {
  services.project.execute(setObjectDecor(activeFloor(services), ids, on));
}

/** Decorates the whole house, or clears it. */
export function decorateHouse(services: EditorServices, on: boolean): void {
  services.project.execute(setHouseDecor(services.project.project, on));
}

// A second kitchen or a fridge in the pantry should keep its own look.
export function kitchenSelection(floor: Floor, objects: readonly PlacedObject[]) {
  if (!objects.length || !objects.every(o => isKitchenUnit(findCatalogItem(o.catalogId)))) return;
  const room = floor.rooms.find(r => objects.every(o => pointInPolygon(o.position, r.polygon)));
  if (!room && floor.rooms.length) return;
  const ids = floor.objects
    .filter(o => isKitchenUnit(findCatalogItem(o.catalogId)) && (!room || pointInPolygon(o.position, room.polygon)))
    .map(o => o.id);
  return { ids, inRoom: !!room };
}

// A preset replaces the existing choices. Individual edits preserve every
// other surface, including different overrides within a multi-selection.
export function setFurnitureDesign(
  services: EditorServices, ids: readonly Id[], change: FurnitureDesign, replace = false,
): void {
  const floor = activeFloor(services);
  const selected = new Set(ids);
  const changes = new Map<Id, Partial<ObjectProps>>();
  for (const object of floor.objects) {
    if (!selected.has(object.id)) continue;
    const design = readDesign(findCatalogItem(object.catalogId), replace ? change : {...object.design, ...change});
    if (JSON.stringify(design) !== JSON.stringify(object.design)) changes.set(object.id, {design});
  }
  if (changes.size) services.project.execute(updateObjects(floor, changes, 'Möbeldesign ändern'));
}

/** Leaves out the side panels of open shelves and wardrobes (null = both panels again). */
export function setOpenSides(services: EditorServices, ids: readonly Id[], sides: OpenSides | null): void {
  const floor = activeFloor(services);
  const value = sides ?? undefined;
  const changes = new Map<Id, Partial<ObjectProps>>(
    floor.objects
      .filter((object) => ids.includes(object.id) && findCatalogItem(object.catalogId).openSides && object.openSides !== value)
      .map((object) => [object.id, { openSides: value }]),
  );
  if (changes.size > 0) services.project.execute(updateObjects(floor, changes, 'Seitenwand ändern'));
}

/** Label of placeholders (empty text removes it). */
export function setObjectLabel(services: EditorServices, ids: readonly Id[], label: string): void {
  const floor = activeFloor(services);
  const text = label.trim().slice(0, 60);
  const changes = new Map<Id, Partial<ObjectProps>>(
    floor.objects
      .filter((object) => ids.includes(object.id) && hasLabel(object.catalogId) && (object.label ?? '') !== text)
      .map((object) => [object.id, { label: text || undefined }]),
  );
  if (changes.size > 0) services.project.execute(updateObjects(floor, changes, 'Beschriftung ändern'));
}

/** Color of placeholders ("#rrggbb"; null = catalog color). */
export function setObjectColor(services: EditorServices, ids: readonly Id[], color: string | null, mergeKey?: string): void {
  const floor = activeFloor(services);
  const value = color && isHexColor(color) ? color.toLowerCase() : undefined;
  const changes = new Map<Id, Partial<ObjectProps>>(
    floor.objects.filter((object) => ids.includes(object.id) && isPlaceholderId(object.catalogId)).map((object) => [object.id, { color: value }]),
  );
  if (changes.size > 0) services.project.execute(updateObjects(floor, changes, 'Farbe ändern'), { mergeKey });
}

/**
 * Stair made to measure from a catalog stair: same place, turn, railing and roughly the same size, but from
 * now on every dimension can be set (format 7).
 */
export function stairConfigFor(object: PlacedObject): StairConfig {
  if (object.catalogId === CUSTOM_STAIR_ID) return normalizeStairConfig(object.stair);
  const sx = object.scale.x;
  const sy = object.scale.y;
  const turn = object.catalogId === 'stair-l-right' ? 'right' : 'left';
  const round = (value: number) => Math.round(value);
  if (object.catalogId === 'stair-l-left' || object.catalogId === 'stair-l-right') {
    // Catalog L-stair: 100 cm flights, 7 steps, landing, 7 steps (275 × 275 cm)
    return normalizeStairConfig({ shape: 'l', turn, width: round(100 * Math.min(sx, sy)), risers: 15, tread: Math.round(25 * Math.max(sx, sy) * 10) / 10, landingAfter: 7 });
  }
  return normalizeStairConfig({ shape: 'straight', turn, width: round(100 * sx), risers: 15, tread: Math.round(25 * sy * 10) / 10, landingAfter: 0 });
}

/** Turns catalog stairs into stairs made to measure (keeps them in place). */
export function makeStairsCustom(services: EditorServices, ids: readonly Id[]): void {
  const floor = activeFloor(services);
  const changes = new Map<Id, Partial<ObjectProps>>();
  for (const object of floor.objects) {
    if (!ids.includes(object.id) || object.catalogId === CUSTOM_STAIR_ID || !objectItem(object).stair) continue;
    if (object.catalogId === 'stair-spiral') continue;
    const stair = stairConfigFor(object);
    const item = customStairItem(stair);
    changes.set(object.id, {
      catalogId: CUSTOM_STAIR_ID,
      stair,
      // Mirroring a catalog L-stair is the same as turning the other way
      mirrored: undefined,
      scale: { x: 1, y: 1, z: floor.height / item.height },
    });
  }
  if (changes.size > 0) services.project.execute(updateObjects(floor, changes, 'Treppe nach Maß'));
}

/** Changes dimensions of stairs made to measure; `mergeKey` joins the steps of one input into one undo step. */
export function setStairConfig(services: EditorServices, ids: readonly Id[], values: Partial<StairConfig>, mergeKey?: string): void {
  const floor = activeFloor(services);
  const changes = new Map<Id, Partial<ObjectProps>>();
  for (const object of floor.objects) {
    if (!ids.includes(object.id) || object.catalogId !== CUSTOM_STAIR_ID) continue;
    const before = normalizeStairConfig(object.stair);
    let next = { ...before, ...values };
    // A new shape gets a sensible landing: in the middle for L and U, none for straight stairs
    if (values.shape && values.shape !== before.shape && values.landingAfter === undefined) {
      next = { ...next, landingAfter: values.shape === 'straight' ? 0 : Math.floor((next.risers - 1) / 2) };
    }
    // More or fewer risers: keep the landing at the same share of the stair
    if (values.risers !== undefined && values.landingAfter === undefined && before.landingAfter > 0) {
      next = { ...next, landingAfter: Math.round((before.landingAfter * values.risers) / before.risers) };
    }
    const stair = normalizeStairConfig(next);
    changes.set(object.id, { stair, scale: { x: 1, y: 1, z: object.scale.z } });
  }
  if (changes.size > 0) services.project.execute(updateObjects(floor, changes, 'Treppe ändern'), { mergeKey });
}

/** Turns the whole plan (all floors, roofs, garden) clockwise by `degrees` around the middle of the house. */
export function rotateWholePlan(services: EditorServices, degrees: number): void {
  if (!Number.isFinite(degrees) || Math.abs(degrees % 360) < 1e-6) return;
  services.project.execute(rotatePlanCommand(services.project.project, degrees));
}

/**
 * Moves the selection by a few centimeters (arrow keys): furniture, walls (connected walls follow, as when
 * dragging) and garden areas. Repeated presses merge into one undo step.
 */
export function nudgeSelection(services: EditorServices, delta: Vec2): boolean {
  const floor = activeFloor(services);
  const selection = resolveSelection(floor, services.editor.get().selectedIds, services.project.project.site);
  const steps: Command[] = [];
  let current = floor;
  if (selection.walls.length > 0) {
    const points = new Map<string, Vec2>();
    for (const wall of selection.walls) {
      for (const p of [wall.start, wall.end]) points.set(`${p.x},${p.y}`, p);
    }
    const command = movePoints(current, [...points.values()].map((p) => ({ from: p, to: add(p, delta) })), 'Verschieben');
    steps.push(command);
    current = { ...current, ...command.result };
  }
  if (selection.objects.length > 0) {
    const changes = new Map<Id, Partial<ObjectProps>>(selection.objects.map((object) => [object.id, { position: add(object.position, delta) }]));
    steps.push(updateObjects(current, changes, 'Verschieben'));
  }
  if (selection.siteAreas.length > 0) {
    const changes = new Map(selection.siteAreas.map((area) => [area.id, { polygon: area.polygon.map((p) => add(p, delta)) }] as const));
    steps.push(updateSiteAreas(services.project.project, changes, 'Verschieben'));
  }
  if (steps.length === 0) return false;
  const command: Command = {
    label: 'Verschieben',
    apply: (project) => steps.reduce((p, step) => step.apply(p), project),
    revert: (project) => steps.reduceRight((p, step) => step.revert(p), project),
  };
  services.project.execute(command, { mergeKey: `nudge:${services.editor.get().selectedIds.join(',')}` });
  return true;
}
