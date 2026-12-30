import { objectItem } from '../catalog/objectItem';
import { objectSize } from '../catalog/placement';
import { canHaveShade, shadeOf } from '../catalog/shades';
import type { CatalogItem, DeviceKey } from '../catalog/types';
import { labelPoint, pointInPolygon } from '../utils/geometry';
import { type Vec2, add, rotate, scale } from '../utils/vec2';
import { outerSide } from './roofWall';
import type { Floor, Id, LightGroup, Opening, PlacedObject, Project, Room, SwitchLink } from './types';

/**
 * Switches (format 25): which lamps and shutters a key operates. A new switch works at once, for everything in the
 * room it hangs in; PlacedObject.controls stores what differs from that. Nothing here is on or off: that belongs to
 * the 3D view (viewer3d/switchStates.ts), like open doors.
 */

/** Light strips of a piece of furniture (PlacedObject.indirect), next to a lamp it may have itself. */
const STRIPS = '#led';
/** Light gap of a suspended ceiling (Room.cove). */
const COVE = 'room:';
export const stripsRef = (objectId: Id): string => objectId + STRIPS;
export const coveRef = (roomId: Id): string => COVE + roomId;

/** Something a light switch can turn on and off. */
export interface SwitchLamp {
  readonly ref: string;
  /** At the ceiling, or everything else: indirect light, floor, table and wall lamps. */
  readonly group: 'main' | 'accent';
  readonly name: string;
  readonly floorId: Id;
  /** Null: outside. */
  readonly roomId: Id | null;
  /** Where it is in the plan (cm). */
  readonly position: Vec2;
}

export interface SwitchShade {
  readonly id: Id;
  readonly name: string;
  readonly floorId: Id;
  readonly roomId: Id | null;
  readonly position: Vec2;
}

const LED_LAMPS = new Set(['led-cove', 'led-task']);

/** The reference of an object's own lamp. Fires are lit by hand, light bars and their strip are one and the same. */
export function lampRef(object: PlacedObject): string | null {
  const light = objectItem(object).light;
  return light && !light.fire ? object.id : null;
}

/** The reference of an object's light strips. */
export const objectStripsRef = (object: Pick<PlacedObject, 'id' | 'catalogId'>): string =>
  LED_LAMPS.has(object.catalogId) ? object.id : stripsRef(object.id);

const roomAt = (floor: Floor, p: Vec2): Room | undefined => floor.rooms.find((room) => pointInPolygon(p, room.polygon));

/** The room an object belongs to: seen from a little in front of its back, which can lie in the wall. */
function roomOfObject(floor: Floor, object: PlacedObject): Room | undefined {
  return roomAt(floor, object.position) ?? roomAt(floor, inFront(object, 8)) ?? undefined;
}

/** A point `distance` cm in front of the object. */
function inFront(object: PlacedObject, distance: number): Vec2 {
  const reach = objectSize(object).depth / 2 + distance;
  return add(object.position, scale(rotate({ x: 0, y: 1 }, (object.rotation * Math.PI) / 180), reach));
}

/** The room a switch hangs in (undefined: outside, or a room without closed walls). */
export const switchRoom = (floor: Floor, device: PlacedObject): Room | undefined =>
  [8, 25].map((distance) => roomAt(floor, inFront(device, distance))).find((room) => room);

const lampCache = new WeakMap<Floor, SwitchLamp[]>();
/** Every lamp of a floor that a switch can operate, in the order of the plan. */
export function floorSwitchLamps(floor: Floor): SwitchLamp[] {
  const cached = lampCache.get(floor);
  if (cached) return cached;
  const lamps: SwitchLamp[] = [];
  for (const room of floor.rooms) {
    if (!room.cove) continue;
    lamps.push({ ref: coveRef(room.id), group: 'accent', name: 'Lichtvoute der Decke', floorId: floor.id, roomId: room.id, position: labelPoint(room.polygon) });
  }
  for (const object of floor.objects) {
    const item = objectItem(object);
    const roomId = roomOfObject(floor, object)?.id ?? null;
    const own = lampRef(object);
    const place = { floorId: floor.id, roomId, position: object.position };
    if (own) lamps.push({ ref: own, group: item.mount === 'ceiling' ? 'main' : 'accent', name: item.name, ...place });
    if (object.indirect && Object.keys(object.indirect).length > 0 && !LED_LAMPS.has(object.catalogId)) {
      lamps.push({ ref: stripsRef(object.id), group: 'accent', name: `${item.name}: indirektes Licht`, ...place });
    }
  }
  const numbered = numberTwins(lamps);
  lampCache.set(floor, numbered);
  return numbered;
}

/** "Pendelleuchte 1", "Pendelleuchte 2": several alike in one room need a number to choose from. */
function numberTwins<T extends { readonly name: string; readonly roomId: Id | null }>(entries: readonly T[]): T[] {
  const key = (entry: T) => `${entry.roomId}|${entry.name}`;
  const total = new Map<string, number>();
  for (const entry of entries) total.set(key(entry), (total.get(key(entry)) ?? 0) + 1);
  const count = new Map<string, number>();
  return entries.map((entry) => {
    if (total.get(key(entry)) === 1) return entry;
    const n = (count.get(key(entry)) ?? 0) + 1;
    count.set(key(entry), n);
    return { ...entry, name: `${entry.name} ${n}` };
  });
}

const shadeCache = new WeakMap<Floor, SwitchShade[]>();
/** Every shutter and blind of a floor. */
export function floorSwitchShades(floor: Floor): SwitchShade[] {
  const cached = shadeCache.get(floor);
  if (cached) return cached;
  const walls = new Map(floor.walls.map((wall) => [wall.id, wall]));
  const shades = floor.openings.flatMap((opening): SwitchShade[] => {
    const wall = walls.get(opening.wallId);
    if (!wall || !shadeOf(opening) || !canHaveShade(opening)) return [];
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) || 1;
    const direction = { x: (wall.end.x - wall.start.x) / length, y: (wall.end.y - wall.start.y) / length };
    const position = add(wall.start, scale(direction, opening.offset));
    const outer = outerSide(wall);
    const reach = wall.thickness / 2 + 4;
    const room = ([1, -1] as const).filter((side) => outer !== (side === 1 ? 'left' : 'right'))
      .map((side) => roomAt(floor, add(position, scale({ x: -direction.y, y: direction.x }, side * reach)))).find((found) => found);
    return [{ id: opening.id, name: shadeName(opening), floorId: floor.id, roomId: room?.id ?? null, position }];
  });
  const numbered = numberTwins(shades);
  shadeCache.set(floor, numbered);
  return numbered;
}

const shadeName = (opening: Opening): string =>
  `${opening.shade?.kind === 'raffstore' ? 'Raffstore' : 'Rollladen'}, ${opening.kind === 'window' ? 'Fenster' : 'Terrassentür'} ${Math.round(opening.width)} cm`;

/** What a key does: the choice stored with the switch, otherwise what this kind of switch does by default. */
export function lightsOf(device: PlacedObject, index: number, key: DeviceKey): LightGroup | readonly string[] {
  return device.controls?.[index]?.lights ?? key.lights ?? 'all';
}
export function shadesOf(device: PlacedObject, index: number, key: DeviceKey): 'room' | 'house' | readonly Id[] {
  return device.controls?.[index]?.shades ?? key.shades ?? 'room';
}

/** The lamps a light key operates. References to lamps that no longer exist are left out. */
export function keyLamps(project: Pick<Project, 'floors'>, floor: Floor, device: PlacedObject, index: number): SwitchLamp[] {
  const key = objectItem(device).device?.keys[index];
  if (!key || key.kind === 'shade') return [];
  const lights = lightsOf(device, index, key);
  if (lights === 'house') return project.floors.flatMap((entry) => floorSwitchLamps(entry));
  if (typeof lights !== 'string') {
    const wanted = new Set(lights);
    return project.floors.flatMap((entry) => floorSwitchLamps(entry).filter((lamp) => wanted.has(lamp.ref)));
  }
  const room = switchRoom(floor, device);
  return floorSwitchLamps(floor).filter((lamp) => lamp.roomId === (room?.id ?? null) && (lights === 'all' || lamp.group === lights));
}

/** The shutters and blinds a shutter key operates. */
export function keyShades(project: Pick<Project, 'floors'>, floor: Floor, device: PlacedObject, index: number): SwitchShade[] {
  const key = objectItem(device).device?.keys[index];
  if (!key || key.kind !== 'shade') return [];
  const shades = shadesOf(device, index, key);
  if (shades === 'house') return project.floors.flatMap((entry) => floorSwitchShades(entry));
  if (typeof shades !== 'string') {
    const wanted = new Set(shades);
    return project.floors.flatMap((entry) => floorSwitchShades(entry).filter((shade) => wanted.has(shade.id)));
  }
  const room = switchRoom(floor, device);
  return room ? floorSwitchShades(floor).filter((shade) => shade.roomId === room.id) : [];
}

const isLightGroup = (value: unknown): value is LightGroup => value === 'all' || value === 'main' || value === 'accent' || value === 'house';
const refs = (value: unknown): readonly string[] | undefined =>
  Array.isArray(value) ? [...new Set(value.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0 && entry.length <= 200))] : undefined;

/** Reads PlacedObject.controls from a file: only what fits the keys of this switch. */
export function readControls(item: CatalogItem, value: unknown): readonly SwitchLink[] | undefined {
  const keys = item.device?.keys ?? [];
  if (!keys.length || !Array.isArray(value)) return undefined;
  const links = keys.map((key, i): SwitchLink => {
    const entry = value[i] as { lights?: unknown; shades?: unknown } | null | undefined;
    if (!entry || typeof entry !== 'object') return {};
    if (key.kind === 'shade') {
      const shades = entry.shades === 'room' || entry.shades === 'house' ? entry.shades : refs(entry.shades);
      return shades ? { shades } : {};
    }
    const lights = isLightGroup(entry.lights) ? entry.lights : refs(entry.lights);
    return lights ? { lights } : {};
  });
  return trimControls(links);
}

/** Without empty entries at the end; undefined when nothing is left. */
export function trimControls(links: readonly SwitchLink[]): readonly SwitchLink[] | undefined {
  let end = links.length;
  while (end > 0 && !links[end - 1]!.lights && !links[end - 1]!.shades) end -= 1;
  return end > 0 ? links.slice(0, end) : undefined;
}
