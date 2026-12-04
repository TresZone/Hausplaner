import { findCatalogItem } from '../catalog/catalog';
import type { Command } from './commands';
import { createFloor, DEFAULT_FLOOR_HEIGHT } from './factory';
import { createId } from './ids';
import { detectRooms, reconcileRooms } from './rooms';
import { wallSideRooms } from './surfaces';
import { isStair } from './stairs';
import type { Floor, Id, Project, Roof, Site, SiteArea, SiteAreaKind, Vec2, Wall } from './types';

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
  return new ProjectEditCommand(
    label,
    { floors: project.floors, site: project.site },
    { floors: changes.floors ?? project.floors, site: changes.site ?? project.site },
  );
}

// ------------------------------------------------------------ floors

/**
 * Stacks the floors without gaps: each floor starts where the one below ends (elevation + height).
 * The lowest floor keeps its elevation. Also sorts the list from bottom to top.
 */
export function stackFloors(floors: readonly Floor[]): Floor[] {
  const sorted = [...floors].sort((a, b) => a.elevation - b.elevation);
  const result: Floor[] = [];
  for (const floor of sorted) {
    const below = result[result.length - 1];
    const elevation = below ? below.elevation + below.height : floor.elevation;
    result.push(floor.elevation === elevation ? floor : { ...floor, elevation });
  }
  return result;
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
  let index = floors.length; // ground floor + (n - 1) upper floors exist
  while (used.has(upperFloorName(index))) index++;
  const base = createFloor(upperFloorName(index), top ? top.elevation + top.height : 0);
  const walls: Wall[] = top ? outerWalls(top).map((wall) => ({ ...wall, id: createId('wall') })) : [];
  const floor: Floor = {
    ...base,
    height: top?.height ?? DEFAULT_FLOOR_HEIGHT,
    walls,
    ...(top?.roof ? { roof: top.roof } : {}),
  };
  const lowered = floors.map((candidate) => (candidate === top && top.roof ? withoutRoof(top) : candidate));
  const withRooms = withDetectedRooms(floor);
  return {
    command: editProject(project, 'Geschoss hinzufügen', { floors: stackFloors([...lowered, withRooms]) }),
    floorId: floor.id,
  };
}

function withoutRoof(floor: Floor): Floor {
  const { roof: _roof, ...rest } = floor;
  return rest;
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
  let floors = stackFloors(project.floors.filter((floor) => floor.id !== floorId));
  const top = floors[floors.length - 1];
  if (removed.roof && top && !top.roof && removed.elevation > top.elevation) {
    floors = floors.map((floor) => (floor === top ? { ...floor, roof: removed.roof } : floor));
  }
  return editProject(project, `${removed.name} löschen`, { floors });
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
        ? { ...object, scale: { ...object.scale, z: value / findCatalogItem(object.catalogId).height } }
        : object,
    ),
  }));
  return editProject(project, 'Geschosshöhe ändern', { floors: stackFloors(floors) });
}

// ------------------------------------------------------------ roof

export const DEFAULT_ROOF: Roof = { kind: 'gable', pitch: 35, overhang: 50, ridge: 'x' };

/** Sets, changes or (with null) removes the roof of a floor. */
export function setRoof(project: Project, floorId: Id, roof: Roof | null, label = 'Dach ändern'): ProjectEditCommand {
  return editProject(project, label, {
    floors: updateFloorById(project, floorId, (floor) => (roof ? { ...floor, roof } : withoutRoof(floor))),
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
  changes: ReadonlyMap<Id, Partial<Pick<SiteArea, 'kind' | 'polygon'>>>,
  label = 'Fläche ändern',
): ProjectEditCommand {
  const areas = project.site.areas.map((area) => {
    const change = changes.get(area.id);
    return change ? { ...area, ...change } : area;
  });
  return editProject(project, label, { site: { ...project.site, areas } });
}

export function deleteSiteAreas(project: Project, ids: readonly Id[]): ProjectEditCommand {
  const set = new Set(ids);
  return editProject(project, 'Fläche löschen', {
    site: { ...project.site, areas: project.site.areas.filter((area) => !set.has(area.id)) },
  });
}
