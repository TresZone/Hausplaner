import { fitCornerWindows } from './cornerWindows';
import { fitOpenings } from './openings';
import { samePoint } from './queries';
import { refitRoofElements } from './roofElements';
import { detectRooms, reconcileRooms } from './rooms';
import type { Floor, Id, Opening, PlacedObject, Project, Room, Vec2, Wall, WallPanel } from './types';

/**
 * Every change to the project goes through a command.
 * apply() and revert() are pure functions: they return a new project and never mutate the old one.
 */
export interface Command {
  readonly label: string;
  apply(project: Project): Project;
  revert(project: Project): Project;
}

/** The parts of a floor that editing commands change. */
export interface FloorContent {
  readonly walls: readonly Wall[];
  readonly openings: readonly Opening[];
  readonly rooms: readonly Room[];
  readonly objects: readonly PlacedObject[];
}

function updateFloor(project: Project, floorId: Id, update: (floor: Floor) => Floor): Project {
  return {
    ...project,
    floors: project.floors.map((floor) => (floor.id === floorId ? update(floor) : floor)),
  };
}

/**
 * Generic command for editing walls, openings, rooms and furniture of one floor.
 * It stores the content before and after the change. Because the model is immutable,
 * unchanged walls are shared between both states, so this is cheap.
 */
export class FloorEditCommand implements Command {
  constructor(
    private readonly floorId: Id,
    readonly label: string,
    private readonly before: FloorContent,
    private readonly after: FloorContent,
  ) {}

  get isEmpty(): boolean {
    return (
      this.before.walls === this.after.walls &&
      this.before.openings === this.after.openings &&
      this.before.rooms === this.after.rooms &&
      this.before.objects === this.after.objects
    );
  }

  /** Resulting floor content (used by tests and previews). */
  get result(): FloorContent {
    return this.after;
  }

  apply(project: Project): Project {
    return updateFloor(project, this.floorId, (floor) => ({ ...floor, ...this.after }));
  }

  revert(project: Project): Project {
    return updateFloor(project, this.floorId, (floor) => ({ ...floor, ...this.before }));
  }
}

/**
 * Builds a FloorEditCommand. Keeps the floor consistent:
 * openings are fitted to changed walls and rooms are detected again whenever walls change.
 */
export function editFloor(
  floor: Floor,
  label: string,
  changes: {
    walls?: readonly Wall[];
    openings?: readonly Opening[];
    rooms?: readonly Room[];
    objects?: readonly PlacedObject[];
  },
): FloorEditCommand {
  const walls = changes.walls ?? floor.walls;
  const openings = fitCornerWindows(walls, fitOpenings(walls, changes.openings ?? floor.openings));
  const rooms =
    changes.rooms ?? (walls !== floor.walls ? reconcileRooms(floor.rooms, detectRooms(walls)) : floor.rooms);
  // Roof windows and dormers stay on the roof, wherever they are moved and however the walls change
  const { objects } = refitRoofElements(floor, { ...floor, walls, rooms, objects: changes.objects ?? floor.objects });
  return new FloorEditCommand(
    floor.id,
    label,
    { walls: floor.walls, openings: floor.openings, rooms: floor.rooms, objects: floor.objects },
    { walls, openings, rooms, objects },
  );
}

// ------------------------------------------------------------ walls

export function addWalls(floor: Floor, walls: readonly Wall[]): FloorEditCommand {
  const label = walls.length === 1 ? 'Wand zeichnen' : `${walls.length} Wände hinzufügen`;
  return editFloor(floor, label, { walls: [...floor.walls, ...walls] });
}

export type WallProps = Pick<Wall, 'start' | 'end' | 'thickness' | 'height'>;

/** Changes properties (points, thickness, height) of one or more walls. */
export function updateWalls(
  floor: Floor,
  changes: ReadonlyMap<Id, Partial<WallProps>>,
  label = 'Wand ändern',
): FloorEditCommand {
  if (changes.size === 0) return editFloor(floor, label, {});
  return editFloor(floor, label, {
    walls: floor.walls.map((wall) => {
      const values = changes.get(wall.id);
      return values ? { ...wall, ...values } : wall;
    }),
  });
}

export interface PointMove {
  readonly from: Vec2;
  readonly to: Vec2;
}

/**
 * Moves wall end points. Every wall end that sits on a moved point follows, so connected walls stay connected.
 * `floor` must be the state before the move (e.g. captured when a drag starts).
 */
export function movePoints(floor: Floor, moves: readonly PointMove[], label = 'Verschieben'): FloorEditCommand {
  const target = (p: Vec2): Vec2 | null => moves.find((move) => samePoint(move.from, p))?.to ?? null;
  const changes = new Map<Id, Partial<WallProps>>();
  for (const wall of floor.walls) {
    const newStart = target(wall.start);
    const newEnd = target(wall.end);
    if (newStart || newEnd) changes.set(wall.id, { start: newStart ?? wall.start, end: newEnd ?? wall.end });
  }
  return updateWalls(floor, changes, label);
}

// ------------------------------------------------------------ deleting

/** Deletes walls, openings and furniture by id. Openings in deleted walls are removed as well. */
export function deleteItems(floor: Floor, ids: readonly Id[]): FloorEditCommand {
  const idSet = new Set(ids);
  const walls = floor.walls.filter((wall) => !idSet.has(wall.id));
  const removedWalls = new Set(floor.walls.filter((wall) => idSet.has(wall.id)).map((wall) => wall.id));
  const openings = floor.openings.filter((opening) => !idSet.has(opening.id) && !removedWalls.has(opening.wallId));
  const objects = floor.objects.filter((object) => !idSet.has(object.id));
  const count =
    floor.walls.length - walls.length + (floor.openings.length - openings.length) + (floor.objects.length - objects.length);
  return editFloor(floor, count === 1 ? 'Löschen' : `${count} Elemente löschen`, {
    walls: walls.length === floor.walls.length ? floor.walls : walls,
    openings: openings.length === floor.openings.length ? floor.openings : openings,
    objects: objects.length === floor.objects.length ? floor.objects : objects,
  });
}

// ------------------------------------------------------------ openings

export function addOpening(floor: Floor, opening: Opening): FloorEditCommand {
  return editFloor(floor, opening.kind === 'door' ? 'Tür einsetzen' : 'Fenster einsetzen', {
    openings: [...floor.openings, opening],
  });
}

export type OpeningProps = Omit<Opening, 'id' | 'kind'>;

export function updateOpenings(
  floor: Floor,
  changes: ReadonlyMap<Id, Partial<OpeningProps>>,
  label = 'Öffnung ändern',
): FloorEditCommand {
  return editFloor(floor, label, {
    openings: floor.openings.map((opening) => {
      const values = changes.get(opening.id);
      return values ? { ...opening, ...values } : opening;
    }),
  });
}

/** All doors and windows of a floor at once. */
export const setOpenings = (floor: Floor, openings: readonly Opening[], label: string): FloorEditCommand => editFloor(floor, label, { openings });

// ------------------------------------------------------------ rooms

export function updateRoom(floor: Floor, roomId: Id, values: Partial<Pick<Room, 'name'>>): FloorEditCommand {
  return editFloor(floor, 'Raum umbenennen', {
    rooms: floor.rooms.map((room) => (room.id === roomId ? { ...room, ...values } : room)),
  });
}

// ------------------------------------------------------------ surface materials

/** New material per surface: a material id, or null to go back to the default. */
export type MaterialChange = Id | null;

export interface WallMaterialChange {
  readonly left?: MaterialChange;
  readonly right?: MaterialChange;
}

export interface RoomMaterialChange {
  readonly floor?: MaterialChange;
  readonly ceiling?: MaterialChange;
}

/** Sets or clears an optional material field without leaving an "undefined" key behind. */
function withMaterial<T extends object, K extends keyof T>(item: T, key: K, change: MaterialChange | undefined): T {
  if (change === undefined) return item;
  if (change === null) {
    if (!(key in item)) return item;
    const copy = { ...item };
    delete copy[key];
    return copy;
  }
  return { ...item, [key]: change };
}

/** Changes materials of wall sides, room floors and ceilings in one undo step. */
export function setSurfaceMaterials(
  floor: Floor,
  walls: ReadonlyMap<Id, WallMaterialChange>,
  rooms: ReadonlyMap<Id, RoomMaterialChange>,
  label = 'Material ändern',
): FloorEditCommand {
  return editFloor(floor, label, {
    walls: floor.walls.map((wall) => {
      const change = walls.get(wall.id);
      if (!change) return wall;
      return withMaterial(withMaterial(wall, 'materialLeftId', change.left), 'materialRightId', change.right);
    }),
    // Same geometry, so the rooms stay as they are (only their materials change)
    rooms: floor.rooms.map((room) => {
      const change = rooms.get(room.id);
      if (!change) return room;
      return withMaterial(withMaterial(room, 'floorMaterialId', change.floor), 'ceilingMaterialId', change.ceiling);
    }),
  });
}

/** New panels (Wall.panels) of some walls; an empty list takes them all away. */
export function setWallPanels(floor: Floor, changes: ReadonlyMap<Id, readonly WallPanel[]>, label = 'Wandfeld ändern'): FloorEditCommand {
  return editFloor(floor, label, {
    walls: floor.walls.map((wall) => {
      const panels = changes.get(wall.id);
      if (!panels) return wall;
      const { panels: _, ...rest } = wall;
      return panels.length > 0 ? { ...rest, panels } : rest;
    }),
    rooms: floor.rooms,
  });
}

// ------------------------------------------------------------ furniture

export function addObjects(floor: Floor, objects: readonly PlacedObject[], label = 'Möbel einfügen'): FloorEditCommand {
  return editFloor(floor, label, { objects: [...floor.objects, ...objects] });
}

/** Everything of a placed object except its id (the catalog id changes e.g. when a stair is made to measure). */
export type ObjectProps = Omit<PlacedObject, 'id'>;

export function updateObjects(
  floor: Floor,
  changes: ReadonlyMap<Id, Partial<ObjectProps>>,
  label = 'Möbel ändern',
): FloorEditCommand {
  if (changes.size === 0) return editFloor(floor, label, {});
  return editFloor(floor, label, {
    objects: floor.objects.map((object) => {
      const values = changes.get(object.id);
      return values ? { ...object, ...values } : object;
    }),
  });
}
