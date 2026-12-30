import { doorSides, isOuterDoor } from '../catalog/doors';
import { canHaveShade } from '../catalog/shades';
import { objectItem } from '../catalog/objectItem';
import { normalizeRotation } from '../catalog/placement';
import { boundsOf } from '../utils/geometry';
import { cleanNumber } from '../utils/math';
import { rotate as rotateVec, sub } from '../utils/vec2';
import { groundIndex } from './cellar';
import type { Command } from './commands';
import { createFloor, DEFAULT_FLOOR_HEIGHT } from './factory';
import { createId } from './ids';
import { detectRooms, reconcileRooms } from './rooms';
import { wallSideRooms } from './surfaces';
import { isRoofElement } from './attic';
import { refitRoofElements } from './roofElements';
import { isStair, stairHeightScale } from './stairs';
import { TERRAIN_HEIGHT_RANGE, type AnnexRoof, type Floor, type Id, type Project, type Roof, type Site, type SiteArea, type SiteAreaKind, type Terrain, type TerrainPoint, type Vec2, type Wall, type WindowShade } from './types';

/** The parts of the project that floor and garden commands change. */
export interface ProjectContent {
  readonly floors: readonly Floor[];
  readonly site: Site;
}

/**
 * Command for changes above the level of one floor: adding, removing and renaming floors,
 * floor heights, roofs and the garden. Like FloorEditCommand it stores the state before and after;
 * unchanged floors are shared, so this is cheap.
 */
export class ProjectEditCommand implements Command {
  constructor(
    readonly label: string,
    private readonly before: ProjectContent,
    private readonly after: ProjectContent,
  ) {}

  get result(): ProjectContent {
    return this.after;
  }

  apply(project: Project): Project {
    return { ...project, floors: this.after.floors, site: this.after.site };
  }

  revert(project: Project): Project {
    return { ...project, floors: this.before.floors, site: this.before.site };
  }
}

function editProject(project: Project, label: string, changes: Partial<ProjectContent>): ProjectEditCommand {
  // Roof windows and dormers follow every change of the roof and of the floor below it
  const floors = changes.floors?.map((floor) => refitRoofElements(project.floors.find((before) => before.id === floor.id) ?? floor, floor));
  return new ProjectEditCommand(
    label,
    { floors: project.floors, site: project.site },
    { floors: floors ?? project.floors, site: changes.site ?? project.site },
  );
}

// ------------------------------------------------------------ floors

/**
 * Stacks the floors without gaps: each floor starts where the one below ends (elevation + height).
 * The ground floor keeps its elevation, cellars reach down from it. Also sorts the list from bottom to top.
 */
export function stackFloors(floors: readonly Floor[]): Floor[] {
  const sorted = [...floors].sort((a, b) => a.elevation - b.elevation);
  const ground = groundIndex(sorted);
  return sorted.length === 0 ? [] : stackAround(sorted, ground, sorted[ground]!.elevation);
}

/** Floors in the given order, floor number `index` at `elevation`. */
function stackAround(floors: readonly Floor[], index: number, elevation: number): Floor[] {
  let next = elevation - floors.slice(0, index).reduce((sum, floor) => sum + floor.height, 0);
  return floors.map((floor) => {
    const at = next;
    next += floor.height;
    return floor.elevation === at ? floor : { ...floor, elevation: at };
  });
}

/** German name for the n-th floor above the ground floor. */
export function upperFloorName(index: number): string {
  return index <= 1 ? 'Obergeschoss' : `${index}. Obergeschoss`;
}

/**
 * Adds a floor on top of the house. It gets a copy of the outer walls of the floor below
 * (with their facade material), so the house continues upwards right away.
 * The roof moves up to the new top floor.
 */
export function addFloorOnTop(project: Project): { command: ProjectEditCommand; floorId: Id } {
  const floors = stackFloors(project.floors);
  const top = floors[floors.length - 1];
  const used = new Set(project.floors.map((floor) => floor.name));
  let index = floors.length - groundIndex(floors); // ground floor + (n - 1) upper floors exist
  while (used.has(upperFloorName(index))) index++;
  const base = createFloor(upperFloorName(index), top ? top.elevation + top.height : 0);
  const walls: Wall[] = top ? copiedWalls(top) : [];
  const floor: Floor = {
    ...base,
    height: top?.height ?? DEFAULT_FLOOR_HEIGHT,
    walls,
    // What lies in the roof moves up with it
    ...(top?.roof ? { roof: top.roof, objects: top.objects.filter(isRoofElement) } : {}),
  };
  const lowered = floors.map((candidate) => (candidate === top && top.roof ? withoutRoofElements(withoutRoof(top)) : candidate));
  const withRooms = withDetectedRooms(floor);
  return {
    command: editProject(project, 'Geschoss hinzufügen', { floors: stackFloors([...lowered, withRooms]) }),
    floorId: floor.id,
  };
}

/** Outer walls for the floor above or below: with their materials, without panels (a plinth belongs to one floor). */
const copiedWalls = (floor: Floor): Wall[] => outerWalls(floor).map(({ panels: _panels, ...wall }) => ({ ...wall, id: createId('wall') }));

/** Name of the n-th floor below the ground floor. */
export const cellarName = (index: number): string => (index <= 1 ? 'Kellergeschoss' : `${index}. Untergeschoss`);

/** Adds a cellar below the house, with the outer walls of the lowest floor. The house stays where it is. */
export function addCellarBelow(project: Project): { command: ProjectEditCommand; floorId: Id } {
  const floors = stackFloors(project.floors);
  const lowest = floors[0];
  const height = lowest?.height ?? DEFAULT_FLOOR_HEIGHT;
  const floor = withDetectedRooms({
    ...createFloor(cellarName(groundIndex(floors) + 1), (lowest?.elevation ?? 0) - height),
    height,
    walls: lowest ? copiedWalls(lowest) : [],
  });
  return { command: editProject(project, 'Keller hinzufügen', { floors: stackFloors([floor, ...floors]) }), floorId: floor.id };
}

function withoutRoof(floor: Floor): Floor {
  const { roof: _roof, ...rest } = floor;
  return rest;
}

function withoutRoofElements(floor: Floor): Floor {
  return floor.objects.some(isRoofElement) ? { ...floor, objects: floor.objects.filter((object) => !isRoofElement(object)) } : floor;
}

/** Walls of a floor that have the outside on at least one side. */
function outerWalls(floor: Floor): Wall[] {
  return floor.walls.filter((wall) => {
    const rooms = wallSideRooms(wall, floor.rooms);
    return !rooms.left || !rooms.right;
  });
}

function withDetectedRooms(floor: Floor): Floor {
  return { ...floor, rooms: reconcileRooms([], detectRooms(floor.walls)) };
}

/** Removes a floor (never the last one). The floors above move down; a roof on it moves to the new top floor. */
export function deleteFloor(project: Project, floorId: Id): ProjectEditCommand | null {
  if (project.floors.length <= 1) return null;
  const removed = project.floors.find((floor) => floor.id === floorId);
  if (!removed) return null;
  // Without the ground floor the next one takes its place (from above, else the cellar comes up)
  const sorted = stackFloors(project.floors);
  const at = sorted.findIndex((floor) => floor.id === floorId);
  const heir = at === groundIndex(sorted) ? (sorted[at + 1] ?? sorted[at - 1])?.id : undefined;
  let floors = stackFloors(sorted.filter((floor) => floor.id !== floorId).map((floor) => (floor.id === heir ? { ...floor, elevation: sorted[at]!.elevation } : floor)));
  const top = floors[floors.length - 1];
  if (removed.roof && top && !top.roof && removed.elevation > top.elevation) {
    floors = floors.map((floor) => (floor === top ? { ...floor, roof: removed.roof, objects: [...floor.objects, ...removed.objects.filter(isRoofElement)] } : floor));
  }
  return editProject(project, `${removed.name} löschen`, { floors });
}

/** Names that describe a level of the house rather than its content: they stay on their level when floors swap. */
const LEVEL_NAME = /^(Erdgeschoss|Obergeschoss|\d+\. Obergeschoss|Dachgeschoss|Kellergeschoss|Keller|Untergeschoss|EG|OG|\d+\. OG|DG|KG|UG)$/i;

/**
 * Moves a floor one level up or down: it swaps places with the floor above or below, with everything on it
 * (walls, rooms, furniture, stairs, floor height). The floors are stacked again around the ground floor.
 * What belongs to the level stays where it is: names like "Erdgeschoss" or "Obergeschoss" (a custom name
 * moves with the floor) and the roof, which stays on top of the house.
 */
export function moveFloor(project: Project, floorId: Id, direction: 'up' | 'down'): ProjectEditCommand | null {
  const floors = stackFloors(project.floors);
  const index = floors.findIndex((floor) => floor.id === floorId);
  const other = direction === 'up' ? index + 1 : index - 1;
  if (index < 0 || other < 0 || other >= floors.length) return null;
  const moved = floors[index]!;
  const swapped = floors[other]!;
  const levelNames = LEVEL_NAME.test(moved.name) && LEVEL_NAME.test(swapped.name);
  // Content changes places, the level keeps its name (if it is a level name) and its roof
  const onLevel = (floor: Floor, level: Floor): Floor => {
    const { roof: _roof, ...content } = withoutRoofElements(floor);
    const objects = level.roof ? [...content.objects, ...level.objects.filter(isRoofElement)] : content.objects;
    return { ...content, objects, ...(levelNames ? { name: level.name } : {}), ...(level.roof ? { roof: level.roof } : {}) };
  };
  const order = [...floors];
  order[index] = onLevel(swapped, moved);
  order[other] = onLevel(moved, swapped);
  const ground = groundIndex(floors);
  const stacked = stackAround(order, ground, floors[ground]!.elevation);
  const label = direction === 'up' ? `${moved.name} nach oben` : `${moved.name} nach unten`;
  return editProject(project, label, { floors: stacked });
}

function updateFloorById(project: Project, floorId: Id, update: (floor: Floor) => Floor): Floor[] {
  return project.floors.map((floor) => (floor.id === floorId ? update(floor) : floor));
}

export function renameFloor(project: Project, floorId: Id, name: string): ProjectEditCommand {
  return editProject(project, 'Geschoss umbenennen', { floors: updateFloorById(project, floorId, (floor) => ({ ...floor, name })) });
}

/** Gives the house (the whole project) a new name; shown on the welcome screen and used as file name. */
export function renameProject(project: Project, name: string): Command {
  const previous = project.name;
  return {
    label: 'Haus umbenennen',
    apply: (current) => ({ ...current, name }),
    revert: (current) => ({ ...current, name: previous }),
  };
}

export const MIN_FLOOR_HEIGHT = 200;
export const MAX_FLOOR_HEIGHT = 600;

/**
 * Changes the floor height (from this floor's floor to the next floor's floor, ceiling included).
 * The floors above move up or down, and the stairs of this floor follow so they still reach the floor above.
 */
export function setFloorHeight(project: Project, floorId: Id, height: number): ProjectEditCommand {
  const value = Math.min(Math.max(height, MIN_FLOOR_HEIGHT), MAX_FLOOR_HEIGHT);
  const floors = updateFloorById(project, floorId, (floor) => ({
    ...floor,
    height: value,
    objects: floor.objects.map((object) =>
      isStair(object)
        ? { ...object, scale: { ...object.scale, z: stairHeightScale({ ...floor, height: value }, objectItem(object)) } }
        : object,
    ),
  }));
  return editProject(project, 'Geschosshöhe ändern', { floors: stackFloors(floors) });
}

// ------------------------------------------------------------ sun protection

/** The same roller shutter or blind (or none) for every window and glass door in the outer walls of all floors. */
export function setShades(project: Project, shade: WindowShade | undefined): ProjectEditCommand {
  const floors = project.floors.map((floor) => ({
    ...floor,
    openings: floor.openings.map((opening) => {
      const wall = floor.walls.find((candidate) => candidate.id === opening.wallId);
      return wall && canHaveShade(opening) && isOuterDoor(doorSides(wall, opening, floor.rooms)) ? { ...opening, shade } : opening;
    }),
  }));
  return editProject(project, 'Sonnenschutz für alle Fenster', { floors });
}

// ------------------------------------------------------------ roof

export const DEFAULT_ROOF: Roof = { kind: 'gable', pitch: 35, overhang: 50, ridge: 'x', gutter: 'zinc' };

/** The roof without fields that were switched off, as in files that never had them. */
function cleanRoof(roof: Roof): Roof {
  const { knee, open, gutter, ...rest } = roof;
  const sloped = roof.kind === 'gable' || roof.kind === 'shed';
  return {
    ...rest,
    ...(knee !== undefined && sloped ? { knee } : {}),
    ...(open && sloped ? { open: true } : {}),
    ...(gutter && roof.kind !== 'flat' ? { gutter } : {}),
  };
}

/** Highest knee wall (Roof.knee, cm). */
export const MAX_KNEE = 400;

/** Sets, changes or (with null) removes the roof of a floor. */
export function setRoof(project: Project, floorId: Id, roof: Roof | null, label = 'Dach ändern'): ProjectEditCommand {
  return editProject(project, label, {
    floors: updateFloorById(project, floorId, (floor) => (roof ? { ...floor, roof: cleanRoof(roof) } : withoutRoof(floor))),
  });
}

/**
 * Sets, changes or (with null) removes the own roof of a part of a floor (format 15). The part is named by the
 * point stored with its roof (AnnexRoof.at): a roof with the same point is replaced.
 */
export function setAnnexRoof(project: Project, floorId: Id, at: Vec2, roof: AnnexRoof | null, label = roof ? 'Dach ändern' : 'Dach entfernen'): ProjectEditCommand {
  return editProject(project, label, {
    floors: updateFloorById(project, floorId, (floor) => {
      const others = (floor.annexRoofs ?? []).filter((entry) => entry.at.x !== at.x || entry.at.y !== at.y);
      const index = (floor.annexRoofs ?? []).findIndex((entry) => entry.at.x === at.x && entry.at.y === at.y);
      // A changed roof keeps its place in the list, a new one goes to the end
      const place = index < 0 ? others.length : index;
      const roofs = roof ? [...others.slice(0, place), roof, ...others.slice(place)] : others;
      const { annexRoofs: _old, ...rest } = floor;
      return roofs.length > 0 ? { ...rest, annexRoofs: roofs } : rest;
    }),
  });
}

// ------------------------------------------------------------ garden

export function createSiteArea(kind: SiteAreaKind, polygon: readonly Vec2[]): SiteArea {
  return { id: createId('site'), kind, polygon };
}

export function addSiteArea(project: Project, area: SiteArea): ProjectEditCommand {
  return editProject(project, 'Fläche zeichnen', { site: { ...project.site, areas: [...project.site.areas, area] } });
}

export function updateSiteAreas(
  project: Project,
  changes: ReadonlyMap<Id, { readonly [K in 'kind' | 'polygon' | 'height' | 'heightFrom' | 'roof']?: SiteArea[K] | undefined }>,
  label = 'Fläche ändern',
): ProjectEditCommand {
  const areas = project.site.areas.map((area) => {
    const change = changes.get(area.id);
    if (!change) return area;
    // A change to undefined removes the field (e.g. heightFrom once the height is entered by hand)
    const next: Record<string, unknown> = { ...area, ...change };
    for (const key of Object.keys(change)) if (next[key] === undefined) delete next[key];
    return next as unknown as SiteArea;
  });
  return editProject(project, label, { site: { ...project.site, areas } });
}

export function deleteSiteAreas(project: Project, ids: readonly Id[]): ProjectEditCommand {
  const set = new Set(ids);
  return editProject(project, 'Fläche löschen', {
    site: { ...project.site, areas: project.site.areas.filter((area) => !set.has(area.id)) },
  });
}

// ------------------------------------------------------------ terrain (format 12)

/** Height within TERRAIN_HEIGHT_RANGE, rounded to whole cm. */
export const clampTerrainHeight = (height: number): number =>
  Math.round(Math.min(Math.max(height, TERRAIN_HEIGHT_RANGE[0]), TERRAIN_HEIGHT_RANGE[1]));

export function createTerrainPoint(position: Vec2, height: number): TerrainPoint {
  return { id: createId('height'), position, height: clampTerrainHeight(height) };
}

function withTerrainPoints(project: Project, points: readonly TerrainPoint[]): Site {
  const { terrain, ...site } = project.site;
  // An imported terrain model stays when the last height point goes
  if (terrain?.grid) return { ...site, terrain: { ...terrain, points } };
  return points.length > 0 ? { ...site, terrain: { ...(terrain ?? {}), points } } : site;
}

export function addTerrainPoint(project: Project, point: TerrainPoint): ProjectEditCommand {
  return editProject(project, 'Höhenpunkt setzen', { site: withTerrainPoints(project, [...(project.site.terrain?.points ?? []), point]) });
}

export function updateTerrainPoints(
  project: Project,
  changes: ReadonlyMap<Id, { readonly position?: Vec2; readonly height?: number }>,
  label: string,
): ProjectEditCommand {
  const points = (project.site.terrain?.points ?? []).map((point) => {
    const change = changes.get(point.id);
    if (!change) return point;
    return {
      ...point,
      ...(change.position ? { position: change.position } : {}),
      ...(change.height !== undefined ? { height: clampTerrainHeight(change.height) } : {}),
    };
  });
  return editProject(project, label, { site: withTerrainPoints(project, points) });
}

export function deleteTerrainPoints(project: Project, ids: readonly Id[]): ProjectEditCommand {
  const set = new Set(ids);
  const points = (project.site.terrain?.points ?? []).filter((point) => !set.has(point.id));
  return editProject(project, ids.length === 1 ? 'Höhenpunkt löschen' : 'Höhenpunkte löschen', { site: withTerrainPoints(project, points) });
}

/** Replaces the whole terrain; undefined: flat ground. */
export function setTerrain(project: Project, terrain: Terrain | undefined, label: string): ProjectEditCommand {
  const { terrain: _terrain, ...site } = project.site;
  return editProject(project, label, { site: terrain && (terrain.points.length > 0 || terrain.grid) ? { ...site, terrain } : site });
}

/**
 * Raises the house against the ground by `delta` cm (negative: lowers it): every height point and the imported
 * terrain model move down by as much, since heights count from the ground floor; ±0 then lies higher above sea
 * level (datum).
 */
export function raiseHouse(project: Project, delta: number): ProjectEditCommand {
  const terrain = project.site.terrain;
  if (!terrain) return setTerrain(project, undefined, 'Haus anheben');
  const points = terrain.points.map((point) => ({ ...point, height: clampTerrainHeight(point.height - delta) }));
  const grid = terrain.grid ? { ...terrain.grid, heights: terrain.grid.heights.map((h) => clampTerrainHeight(h - delta)) } : undefined;
  const moved: Terrain = {
    points,
    ...(grid ? { grid } : {}),
    ...(terrain.datum !== undefined ? { datum: terrain.datum + Math.round(delta) } : {}),
  };
  return setTerrain(project, moved, delta >= 0 ? 'Haus anheben' : 'Haus absenken');
}

// ------------------------------------------------------------ turning the whole plan (format 7)

/** Middle of the rectangle around all walls of all floors (plan cm), the point the plan turns around. */
export function planCenter(project: Project): Vec2 {
  const points = project.floors.flatMap((floor) => floor.walls.flatMap((wall) => [wall.start, wall.end]));
  if (points.length === 0) {
    const objects = project.floors.flatMap((floor) => floor.objects.map((object) => object.position));
    points.push(...objects, ...project.site.areas.flatMap((area) => area.polygon));
  }
  const bounds = boundsOf(points);
  return bounds ? { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 } : { x: 0, y: 0 };
}

/**
 * Roof after turning the plan by `degrees` (clockwise). Whole quarter turns swap the ridge direction and,
 * where needed, the high side of a shed roof; only the rest is kept as Roof.angle, so a plan turned by 90°
 * keeps a plain roof.
 */
export function turnRoof<R extends Roof>(roof: R, degrees: number): R {
  // The roof is built turned by its angle (see viewer3d/roofBuilder.ts); split the new total angle into
  // quarter turns, which become ridge/flipped, and a rest below 90°
  const total = ((((roof.angle ?? 0) + degrees) % 360) + 360) % 360;
  const quarters = Math.floor((total + 1e-6) / 90);
  const rest = Math.max(0, total - 90 * quarters);
  let { ridge } = roof;
  let flipped = roof.flipped === true;
  for (let i = 0; i < quarters % 4; i++) {
    // A quarter turn clockwise: small y becomes large x, small x stays small y (high side of a shed roof)
    if (ridge === 'x' && roof.kind === 'shed') flipped = !flipped;
    ridge = ridge === 'x' ? 'y' : 'x';
  }
  const { angle: _angle, flipped: _flipped, ...plain } = roof;
  const angle = Math.round(rest * 1000) / 1000;
  // Only the turn changes: whatever else a roof carries (AnnexRoof.at) stays as it is
  return { ...plain, ridge, ...(flipped ? { flipped: true } : {}), ...(angle > 0 && angle < 90 ? { angle } : {}) } as unknown as R;
}

/**
 * Turns the whole plan – every floor with its walls, rooms, doors, furniture and stairs, the roofs and the
 * garden – by `degrees` clockwise around `center` (default: the middle of the house). The plot (parcels and
 * geo reference) stays where it is, so this is how the house is fitted onto the real plot.
 */
export function rotatePlan(project: Project, degrees: number, center: Vec2 = planCenter(project)): ProjectEditCommand {
  const radians = (degrees * Math.PI) / 180;
  const turn = (p: Vec2): Vec2 => {
    const r = rotateVec(sub(p, center), radians);
    return { x: cleanNumber(center.x + r.x), y: cleanNumber(center.y + r.y) };
  };
  const floors = project.floors.map((floor) => ({
    ...floor,
    walls: floor.walls.map((wall) => ({ ...wall, start: turn(wall.start), end: turn(wall.end) })),
    rooms: floor.rooms.map((room) => ({ ...room, polygon: room.polygon.map(turn) })),
    objects: floor.objects.map((object) => ({
      ...object,
      position: turn(object.position),
      rotation: normalizeRotation(object.rotation + degrees),
    })),
    ...(floor.roof ? { roof: turnRoof(floor.roof, degrees) } : {}),
    ...(floor.annexRoofs ? { annexRoofs: floor.annexRoofs.map((roof) => ({ ...turnRoof(roof, degrees), at: turn(roof.at) })) } : {}),
  }));
  const site = {
    ...project.site,
    areas: project.site.areas.map((area) => ({
      ...area,
      polygon: area.polygon.map(turn),
      ...(area.roof ? { roof: area.roof.map((face) => face.map((p) => ({ ...turn(p), z: p.z }))) } : {}),
    })),
  };
  const label = `Grundriss um ${Math.round(Math.abs(degrees) * 10) / 10}° ${degrees >= 0 ? 'im' : 'gegen den'} Uhrzeigersinn drehen`;
  return editProject(project, label, { floors, site });
}
