import { decorItem, decorPieces, describePieces, freeDecorPieces } from '../catalog/decoration';
import type { CatalogItem } from '../catalog/types';
import { pointInPolygon } from '../utils/geometry';
import { type Command, editFloor } from './commands';
import { ProjectEditCommand } from './projectCommands';
import type { Floor, Id, PlacedObject, Project, Room } from './types';

/**
 * Where the house is decorated (format 22). A room says whether its furniture is decorated (Room.decor), a
 * single piece can differ from its room (PlacedObject.decor). What stands there follows from the furniture
 * (catalog/decoration.ts), so new or moved furniture simply takes on the setting of the room it stands in.
 */

type DecorFloor = Pick<Floor, 'rooms' | 'objects'>;

/** Furniture that can be decorated. */
export interface DecorHost {
  readonly object: PlacedObject;
  /** null: it stands outside, e.g. on the terrace. */
  readonly roomId: Id | null;
  readonly on: boolean;
  /** What stands there or would stand there, e.g. "4 Gedecke, Vase"; empty: own things take up all the room. */
  readonly pieces: string;
  /** The decoration to draw; null when it is off or finds no room. */
  readonly model: CatalogItem | null;
}

const roomAt = (floor: DecorFloor, object: PlacedObject): Room | undefined =>
  floor.rooms.find((room) => pointInPolygon(object.position, room.polygon));

const hostCache = new WeakMap<readonly PlacedObject[], { rooms: readonly Room[]; hosts: readonly DecorHost[] }>();

/** All furniture of a floor that can be decorated. */
export function decorHosts(floor: DecorFloor): readonly DecorHost[] {
  const cached = hostCache.get(floor.objects);
  if (cached?.rooms === floor.rooms) return cached.hosts;
  const hosts = floor.objects.flatMap((object): DecorHost[] => {
    if (decorPieces(object).length === 0) return [];
    const room = roomAt(floor, object);
    const on = object.decor ?? room?.decor ?? false;
    const pieces = freeDecorPieces(object, floor.objects);
    return [
      {
        object,
        roomId: room?.id ?? null,
        on,
        pieces: describePieces(pieces),
        model: on && pieces.length > 0 ? decorItem(object, pieces) : null,
      },
    ];
  });
  hostCache.set(floor.objects, { rooms: floor.rooms, hosts });
  return hosts;
}

/** The decoration to draw, by the id of the furniture it stands on. */
export function floorDecor(floor: DecorFloor): ReadonlyMap<Id, CatalogItem> {
  const result = new Map<Id, CatalogItem>();
  for (const { object, model } of decorHosts(floor)) if (model) result.set(object.id, model);
  return result;
}

/** A room (or the outside, id null) with the furniture that can be decorated there. */
export interface DecorPlace {
  readonly id: Id | null;
  readonly name: string;
  readonly hosts: readonly DecorHost[];
}

/** The rooms of a floor with something to decorate, in the order of the room list; the outside comes last. */
export function decorPlaces(floor: DecorFloor): DecorPlace[] {
  const hosts = decorHosts(floor);
  return [...floor.rooms.map((room) => ({ id: room.id as Id | null, name: room.name })), { id: null, name: floor.rooms.length ? 'Draußen' : 'Möbel' }]
    .map((place) => ({ ...place, hosts: hosts.filter((host) => host.roomId === place.id) }))
    .filter((place) => place.hosts.length > 0);
}

/** Turns the decoration of these places on or off; exceptions of single pieces there are gone afterwards. */
function decorate<F extends Floor>(floor: F, places: ReadonlySet<Id | null>, on: boolean): F {
  const hosts = new Map(decorHosts(floor).map((host) => [host.object.id, host.roomId]));
  const rooms = floor.rooms.map((room) => (places.has(room.id) && !!room.decor !== on ? { ...room, decor: on || undefined } : room));
  const objects = floor.objects.map((object) => {
    const roomId = hosts.get(object.id);
    if (roomId === undefined || !places.has(roomId)) return object;
    // Outside there is no room to ask, so the furniture says it itself
    const decor = roomId === null && on ? true : undefined;
    return object.decor === decor ? object : { ...object, decor };
  });
  return { ...floor, rooms, objects };
}

const label = (on: boolean) => (on ? 'Dekorieren' : 'Deko entfernen');

/** Decoration of a room (id null: of everything outside) on or off. */
export function setPlaceDecor(floor: Floor, placeId: Id | null, on: boolean): Command {
  const { rooms, objects } = decorate(floor, new Set([placeId]), on);
  return editFloor(floor, label(on), { rooms, objects });
}

/** Decoration of single pieces of furniture on or off. */
export function setObjectDecor(floor: Floor, ids: readonly Id[], on: boolean): Command {
  const objects = floor.objects.map((object) => {
    if (!ids.includes(object.id)) return object;
    // Same as the room: no exception needed, the furniture follows the room again
    const decor = (roomAt(floor, object)?.decor ?? false) === on ? undefined : on;
    return object.decor === decor ? object : { ...object, decor };
  });
  return editFloor(floor, label(on), { objects });
}

/** The project with decoration everywhere or nowhere. */
export const withDecor = (project: Project, on: boolean): Project => ({
  ...project,
  floors: project.floors.map((floor) => decorate(floor, new Set([null, ...floor.rooms.map((room) => room.id)]), on)),
});

/** Decoration of the whole house on or off, as one step to undo. */
export function setHouseDecor(project: Project, on: boolean): Command {
  return new ProjectEditCommand(label(on), project, withDecor(project, on));
}
