import { describe, expect, it } from 'vitest';
import { addOpening, addWalls, deleteItems, movePoints, updateRoom } from '../model/commands';
import { createEmptyProject, createOpening, createSampleFloor, createWall } from '../model/factory';
import { canPlaceOpening, fitOpenings } from '../model/openings';
import { ProjectStore } from '../model/projectStore';
import { detectRooms, roomAreaSquareMeters } from '../model/rooms';
import { parseProject, serializeProject } from '../io/projectJson';
import { MODEL_VERSION, type Vec2 } from '../model/types';

const setup = () => new ProjectStore(createEmptyProject());
const floor = (store: ProjectStore) => store.project.floors[0]!;
const p = (x: number, y: number): Vec2 => ({ x, y });

/** Closed rectangle of walls with the given thickness. */
const rectangle = (w: number, h: number, thickness = 20) => [
  createWall(p(0, 0), p(w, 0), { thickness }),
  createWall(p(w, 0), p(w, h), { thickness }),
  createWall(p(w, h), p(0, h), { thickness }),
  createWall(p(0, h), p(0, 0), { thickness }),
];

describe('commands and history', () => {
  it('adds, undoes and redoes walls', () => {
    const store = setup();
    store.execute(addWalls(floor(store), [createWall(p(0, 0), p(100, 0))]));
    expect(floor(store).walls).toHaveLength(1);
    store.undo();
    expect(floor(store).walls).toHaveLength(0);
    store.redo();
    expect(floor(store).walls).toHaveLength(1);
  });

  it('restores deleted walls including their openings', () => {
    const store = setup();
    const [a, b, c] = [createWall(p(0, 0), p(300, 0)), createWall(p(300, 0), p(300, 300)), createWall(p(300, 300), p(0, 300))];
    store.execute(addWalls(floor(store), [a!, b!, c!]));
    store.execute(addOpening(floor(store), createOpening('door', b!.id, 150)));
    store.execute(deleteItems(floor(store), [b!.id]));
    expect(floor(store).walls.map((w) => w.id)).toEqual([a!.id, c!.id]);
    expect(floor(store).openings).toHaveLength(0);
    store.undo();
    expect(floor(store).walls.map((w) => w.id)).toEqual([a!.id, b!.id, c!.id]);
    expect(floor(store).openings).toHaveLength(1);
  });

  it('moves connected wall ends together and merges a drag into one undo step', () => {
    const store = setup();
    store.execute(addWalls(floor(store), [createWall(p(0, 0), p(100, 0)), createWall(p(100, 0), p(100, 100))]));
    const base = floor(store);
    for (const x of [110, 120, 130]) {
      store.execute(movePoints(base, [{ from: p(100, 0), to: p(x, 0) }]), { mergeKey: 'drag-1' });
    }
    expect(floor(store).walls[0]!.end).toEqual(p(130, 0));
    expect(floor(store).walls[1]!.start).toEqual(p(130, 0));
    store.undo();
    expect(floor(store).walls[0]!.end).toEqual(p(100, 0));
    store.undo();
    expect(floor(store).walls).toHaveLength(0);
  });
});

describe('room detection', () => {
  it('finds a rectangular room with its net area', () => {
    const rooms = detectRooms(rectangle(500, 400, 20));
    expect(rooms).toHaveLength(1);
    // inner faces: 480 × 380 cm
    expect(roomAreaSquareMeters(rooms[0]!)).toBeCloseTo(18.24, 4);
  });

  it('ignores open outlines and dead-end walls', () => {
    const walls = rectangle(500, 400);
    expect(detectRooms(walls.slice(0, 3))).toHaveLength(0);
    expect(detectRooms([...walls, createWall(p(250, 0), p(250, 150))])).toHaveLength(1);
  });

  it('splits a room by a wall ending on other walls (T-junctions)', () => {
    const walls = [...rectangle(600, 400, 20), createWall(p(300, 0), p(300, 400), { thickness: 10 })];
    const areas = detectRooms(walls).map(roomAreaSquareMeters).sort();
    // each half: (300 - 10 - 5) × 380
    expect(areas[0]).toBeCloseTo(2.85 * 3.8, 4);
    expect(areas[1]).toBeCloseTo(2.85 * 3.8, 4);
  });

  it('handles walls crossing each other', () => {
    const walls = [...rectangle(600, 600, 0.0001), createWall(p(300, -100), p(300, 700), { thickness: 0.0001 }), createWall(p(-100, 300), p(700, 300), { thickness: 0.0001 })];
    const rooms = detectRooms(walls);
    expect(rooms).toHaveLength(4);
    for (const room of rooms) expect(roomAreaSquareMeters(room)).toBeCloseTo(9, 2);
  });

  it('keeps room names when walls move', () => {
    const store = setup();
    store.execute(addWalls(floor(store), rectangle(500, 400)));
    const room = floor(store).rooms[0]!;
    store.execute(updateRoom(floor(store), room.id, { name: 'Küche' }));
    store.execute(movePoints(floor(store), [{ from: p(500, 0), to: p(600, 0) }, { from: p(500, 400), to: p(600, 400) }]));
    expect(floor(store).rooms).toHaveLength(1);
    expect(floor(store).rooms[0]!.name).toBe('Küche');
    expect(floor(store).rooms[0]!.id).toBe(room.id);
  });

  it('detects the four rooms of the example plan', () => {
    const sample = createSampleFloor(createEmptyProject().floors[0]!);
    expect(sample.rooms.map((room) => room.name).sort()).toEqual(['Bad', 'Kind', 'Schlafen', 'Wohnen / Essen']);
  });
});

describe('openings', () => {
  const wall = createWall(p(0, 0), p(400, 0));
  it('rejects overlaps and openings outside the wall', () => {
    const door = createOpening('door', wall.id, 100, { width: 90, height: 200, sillHeight: 0 });
    expect(canPlaceOpening(wall, [door], { offset: 160, width: 90 })).toBe(false);
    expect(canPlaceOpening(wall, [door], { offset: 200, width: 90 })).toBe(true);
    expect(canPlaceOpening(wall, [door], { offset: 380, width: 90 })).toBe(false);
  });

  it('moves openings back into a shortened wall and drops them if the wall is too short', () => {
    const door = createOpening('door', wall.id, 350, { width: 90, height: 200, sillHeight: 0 });
    const shorter = { ...wall, end: p(300, 0) };
    expect(fitOpenings([shorter], [door])[0]!.offset).toBe(255);
    expect(fitOpenings([{ ...wall, end: p(50, 0) }], [door])).toHaveLength(0);
  });
});

describe('JSON', () => {
  it('round-trips a project with walls, openings and rooms', () => {
    const project = createEmptyProject('Test');
    const withSample = { ...project, floors: [createSampleFloor(project.floors[0]!)] };
    const parsed = parseProject(serializeProject(withSample));
    expect(parsed).toEqual(withSample);
    expect(parsed.version).toBe(MODEL_VERSION);
  });

  it('rejects broken files and files from newer versions', () => {
    expect(() => parseProject('kein json')).toThrow();
    expect(() => parseProject(JSON.stringify({ version: MODEL_VERSION + 1, floors: [{}] }))).toThrow();
    expect(() => parseProject(JSON.stringify({ version: MODEL_VERSION, floors: [] }))).toThrow();
  });
});

describe('openings next to other walls', () => {
  it('does not allow an opening where another wall is attached', () => {
    const wall = createWall(p(0, 0), p(600, 0), { thickness: 24 });
    const inner = createWall(p(300, 0), p(300, 400), { thickness: 12 });
    expect(canPlaceOpening(wall, [], { offset: 300, width: 90 }, undefined, [wall, inner])).toBe(false);
    expect(canPlaceOpening(wall, [], { offset: 150, width: 90 }, undefined, [wall, inner])).toBe(true);
  });
});
