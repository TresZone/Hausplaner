import { createId } from '../model/ids';
import { createEmptyProject, createFloor, createOpening, createWall } from '../model/factory';
import { newRoofElement } from '../model/roofElements';
import { detectRooms, reconcileRooms } from '../model/rooms';
import type { Floor, PlacedObject, Project, Roof, Vec2 } from '../model/types';

/** A small house with an attic floor for tests: 10 × 8 m outside, ground floor and attic under a gable roof. */
export const ATTIC_ROOF: Roof = { kind: 'gable', pitch: 42, overhang: 50, ridge: 'x', knee: 100 };

export const placed = (catalogId: string, x: number, y: number, rotation = 0, extra: Partial<PlacedObject> = {}): PlacedObject => ({
  id: createId('object'), catalogId, position: { x, y }, elevation: 0, rotation, scale: { x: 1, y: 1, z: 1 }, ...extra,
});

const p = (x: number, y: number): Vec2 => ({ x, y });

export function box(name: string, elevation: number, inner = false): Floor {
  const outer = { thickness: 30 };
  const walls = [
    createWall(p(15, 15), p(985, 15), outer),
    createWall(p(985, 15), p(985, 785), outer),
    createWall(p(985, 785), p(15, 785), outer),
    createWall(p(15, 785), p(15, 15), outer),
    ...(inner ? [createWall(p(600, 15), p(600, 785), { thickness: 12 })] : []),
  ];
  const [north, east, south, west, middle] = walls;
  const openings = [
    ...(elevation === 0 ? [createOpening('window', north!.id, 300), createOpening('window', south!.id, 250), createOpening('door', south!.id, 600)] : []),
    createOpening('window', east!.id, 385),
    createOpening('window', west!.id, 385),
    ...(middle ? [createOpening('door', middle.id, 385)] : []),
  ];
  return { ...createFloor(name, elevation), walls, openings, rooms: reconcileRooms([], detectRooms(walls)) };
}

export interface AtticHouseOptions {
  readonly roof?: Partial<Roof>;
  /** Roof windows and dormers: catalog id and a point near where they belong. */
  readonly elements?: readonly (readonly [string, number, number])[];
  readonly objects?: readonly PlacedObject[];
  readonly inner?: boolean;
}

export function atticHouse({ roof, elements = [], objects = [], inner = true }: AtticHouseOptions = {}): Project {
  const ground = box('Erdgeschoss', 0);
  const plain: Floor = { ...box('Dachgeschoss', ground.height, inner), roof: { ...ATTIC_ROOF, ...roof }, objects: [...objects] };
  const top = elements.reduce<Floor>((floor, [id, x, y]) => {
    const object = newRoofElement(floor, id, { x, y });
    return object ? { ...floor, objects: [...floor.objects, object] } : floor;
  }, plain);
  return { ...createEmptyProject('Dachhaus'), floors: [ground, top] };
}

export const topFloor = (project: Project): Floor => project.floors[project.floors.length - 1]!;
