import { describe, expect, it } from 'vitest';
import { Raycaster, Vector3 } from 'three';
import { CATALOG, CATEGORIES, itemsInCategory } from '../catalog/catalog';
import {
  DOOR_OPEN_ANGLE,
  DOOR_STYLES,
  GARAGE_DOOR_OVERLAP,
  doorLayout,
  garageDoorClearance,
  garageSectionCount,
  garageSectionPoses,
} from '../catalog/doors';
import { createEmptyProject, createOpening, createWall } from '../model/factory';
import { detectRooms, reconcileRooms } from '../model/rooms';
import type { Floor, Opening, Project } from '../model/types';
import { MODEL_VERSION } from '../model/types';
import { parseProject, serializeProject } from '../io/projectJson';
import { DoorStates, nearbyDoorObstacles } from '../viewer3d/walk/doors';
import { PLAYER, buildObstacles, buildWorld, moveWithCollisions } from '../viewer3d/walk/physics';
import { applyGarageDoor, buildGarageDoor } from '../viewer3d/doors';
import { createMaterials } from '../viewer3d/materials';

/** A 6 × 7 m garage (walls 24 cm, 260 cm high) with a garage door in the lower wall (plan y = 700). */
function garageFloor(doorExtra: Partial<Opening> = {}): Floor {
  const walls = [
    createWall({ x: 0, y: 0 }, { x: 600, y: 0 }, { thickness: 24, height: 260 }),
    createWall({ x: 600, y: 0 }, { x: 600, y: 700 }, { thickness: 24, height: 260 }),
    createWall({ x: 600, y: 700 }, { x: 0, y: 700 }, { thickness: 24, height: 260 }),
    createWall({ x: 0, y: 700 }, { x: 0, y: 0 }, { thickness: 24, height: 260 }),
  ];
  const door = { ...createOpening('door', walls[2]!.id, 300, { width: 250, height: 212.5, sillHeight: 0 }), doorStyle: 'garage' as const, ...doorExtra };
  const base = createEmptyProject().floors[0]!;
  return { ...base, walls, openings: [door], rooms: reconcileRooms([], detectRooms(walls)) };
}

const layoutOf = (floor: Floor) => doorLayout(floor.walls[2]!, floor.openings[0]!, floor.rooms)!;
const projectOf = (floor: Floor): Project => ({ ...createEmptyProject(), floors: [floor] });

describe('garage door', () => {
  it('is a door design of its own', () => {
    expect(DOOR_STYLES.map((style) => style.id)).toContain('garage');
  });

  it('hangs on the room side of the wall and runs into the garage', () => {
    const floor = garageFloor();
    expect(floor.rooms.length).toBe(1);
    const layout = layoutOf(floor);
    expect(layout.style).toBe('garage');
    // The door wall is at plan y = 700, the garage lies above it (smaller y)
    expect(layout.swing.y).toBeCloseTo(-1);
    expect(layout.hinge.y).toBeLessThan(700 - 12);
    expect(layout.width).toBe(250 + 2 * GARAGE_DOOR_OVERLAP);
    // "Läuft zur anderen Seite" sends it outwards
    expect(layoutOf(garageFloor({ swingFlipped: true })).swing.y).toBeCloseTo(1);
  });

  it('is upright when closed and lies flat under the ceiling when open', () => {
    const layout = layoutOf(garageFloor());
    const count = garageSectionCount(layout);
    expect(count).toBeGreaterThanOrEqual(3);
    const closed = garageSectionPoses(layout, 0);
    expect(closed.every((pose) => pose.z === 0 && pose.tilt === 0)).toBe(true);
    expect(closed[0]!.y).toBeCloseTo(layout.bottom);
    expect(closed[count - 1]!.y + closed[count - 1]!.height).toBeCloseTo(layout.bottom + layout.height);
    const open = garageSectionPoses(layout, 1);
    for (const pose of open) expect(pose.tilt).toBeCloseTo(Math.PI / 2, 2);
    // The opening is free and the door stays below the ceiling (wall height)
    expect(garageDoorClearance(layout, 1)).toBeGreaterThanOrEqual(layout.openingHeight);
    expect(Math.max(...open.map((pose) => pose.y))).toBeLessThan(layout.wallHeight);
    // Opening lifts the lower edge steadily
    const edges = [0, 0.25, 0.5, 0.75, 1].map((t) => garageDoorClearance(layout, t));
    for (let i = 1; i < edges.length; i++) expect(edges[i]!).toBeGreaterThan(edges[i - 1]!);
  });

  it('builds a 3D door whose sections follow the track', () => {
    const layout = layoutOf(garageFloor());
    const materials = createMaterials();
    const door = buildGarageDoor(layout, { leaf: materials.frame, glass: materials.doorGlass, handle: materials.doorHandle });
    expect(door.children.length).toBe(garageSectionCount(layout));
    applyGarageDoor(door, layout, 1);
    for (const section of door.children) expect(section.rotation.x).toBeCloseTo(Math.PI / 2, 2);
    applyGarageDoor(door, layout, 0);
    expect(door.children[0]!.position.y).toBeCloseTo(layout.bottom / 100);
  });

  it.each([false, true])('seals every joint from both sides while moving with the door (flipped %s)', swingFlipped => {
    const layout = layoutOf(garageFloor({ swingFlipped }));
    const materials = createMaterials();
    const door = buildGarageDoor(layout, { leaf: materials.frame, glass: materials.doorGlass, handle: materials.doorHandle });
    const step = layout.height / garageSectionCount(layout);
    // Rays across and along the seams, at the centre grooves and just above the floor.
    const hit = (cm: number, side: number, slope: number) => {
      const start = door.localToWorld(new Vector3(-.31, cm / 100 - slope, side + .02));
      const end = door.localToWorld(new Vector3(.31, cm / 100 + slope, -side + .02));
      return new Raycaster(start, end.sub(start).normalize()).intersectObject(door, true).length > 0;
    };
    for (const open of [false, true, false]) {
      applyGarageDoor(door, layout, open ? 1 : 0);
      door.updateMatrixWorld(true);
      for (const side of [-1, 1]) {
        expect(hit(.1, side, 0)).toBe(!open);
        for (let h = step / 2; h < layout.openingHeight; h += step / 2) {
          for (const slope of [-.055, 0, .055]) expect(hit(h, side, slope)).toBe(!open);
        }
      }
    }
  });

  it('blocks the way when closed and lets the player through when open', () => {
    const floor = garageFloor();
    const world = buildWorld(projectOf(floor));
    const states = new DoorStates();
    const id = floor.openings[0]!.id;
    states.ensure(id, false, true);
    const from = { x: 3, y: 8 };
    const through = () => {
      const obstacles = [...buildObstacles(floor), ...nearbyDoorObstacles(world.doors, states, from)];
      return moveWithCollisions(from, { x: 0, y: -3 }, 0, obstacles);
    };
    // Closed: stopped in front of the door
    expect(through().y).toBeGreaterThan(7);
    states.set(id, true);
    for (let i = 0; i < 100; i++) states.step(0.05);
    expect(states.angle(id)).toBe(DOOR_OPEN_ANGLE);
    // Open: walks into the garage
    expect(through().y).toBeCloseTo(5, 5);
  });

  it('starts closed, keeps a state the player chose and moves slowly', () => {
    const states = new DoorStates();
    states.ensure('g', false, true);
    expect(states.isOpen('g')).toBe(false);
    states.toggle('g');
    states.ensure('g', false, true);
    expect(states.isOpen('g')).toBe(true);
    states.step(0.6);
    // A normal door would be fully open after 0.6 s, a garage door not yet
    expect(states.angle('g')).toBeLessThan(DOOR_OPEN_ANGLE / 2);
    // Normal doors start open, as drawn in the plan
    expect(states.angle('normal')).toBe(DOOR_OPEN_ANGLE);
  });

  it('player height fits under the open door', () => {
    const layout = layoutOf(garageFloor());
    expect(garageDoorClearance(layout, 1) / 100).toBeGreaterThan(PLAYER.height);
  });

  it('is saved in format 5 (or later) and older files still open', () => {
    expect(MODEL_VERSION).toBeGreaterThanOrEqual(5);
    const project = projectOf(garageFloor());
    const loaded = parseProject(serializeProject(project));
    expect(loaded.floors[0]!.openings[0]!.doorStyle).toBe('garage');
    // A version 4 file (no garage doors yet) is read and lifted to the current version
    const old = JSON.parse(serializeProject(project)) as { version: number; floors: Array<{ openings: Array<Record<string, unknown>> }> };
    old.version = 4;
    delete old.floors[0]!.openings[0]!.doorStyle;
    const migrated = parseProject(JSON.stringify(old));
    expect(migrated.version).toBe(MODEL_VERSION);
    expect(migrated.floors[0]!.openings[0]!.doorStyle).toBeUndefined();
  });
});

describe('garage and car catalog', () => {
  it('has its own category with carports and cars', () => {
    expect(CATEGORIES.some((category) => category.id === 'garage')).toBe(true);
    const ids = itemsInCategory('garage').map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining(['car-small', 'car-estate', 'car-suv', 'carport-single', 'carport-double', 'wallbox']));
  });

  it('lets the player walk under a carport roof but not through its posts', () => {
    const carport = CATALOG.find((item) => item.id === 'carport-single')!;
    expect(carport.collision).toBe('parts');
    const roof = carport.parts.find((part) => part.w > 300 && part.h <= 4)!;
    expect(roof.z / 100).toBeGreaterThan(PLAYER.height);
  });

  it('builds cars with four wheels that do not show in the plan', () => {
    for (const id of ['car-small', 'car-estate', 'car-suv']) {
      const car = CATALOG.find((item) => item.id === id)!;
      const wheels = car.parts.filter((part) => part.shape === 'cylinder' && part.hideInPlan);
      expect(wheels.length, id).toBe(12); // wheel arch, tyre and rim per wheel
      expect(car.depth).toBeGreaterThan(car.width * 2);
    }
  });
});
