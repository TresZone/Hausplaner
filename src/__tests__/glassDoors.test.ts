import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  DOOR_OPEN_ANGLE,
  DOOR_STYLES,
  LIFT_SLIDE_FRAME,
  doorLayout,
  doorStartsOpen,
  frameColorsBySide,
  slideTravel,
  slidingDoorFootprint,
} from '../catalog/doors';
import { createEmptyProject, createOpening, createWall } from '../model/factory';
import { detectRooms, reconcileRooms } from '../model/rooms';
import type { Floor, Opening } from '../model/types';
import { MODEL_VERSION } from '../model/types';
import { parseProject, serializeProject } from '../io/projectJson';
import { applyMovingDoor, buildSlidingDoor } from '../viewer3d/doors';
import { createMaterials } from '../viewer3d/materials';
import { buildFloor } from '../viewer3d/sceneBuilder';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { DoorStates, ensureDoorStart, nearbyDoorObstacles } from '../viewer3d/walk/doors';
import { buildWorld, moveWithCollisions } from '../viewer3d/walk/physics';
import { customStairItem, normalizeStairConfig } from '../catalog/stairs';

/** A 6 × 5 m room (walls 24 cm) with an opening in the lower wall (plan y = 500); outside is below. */
function roomWith(opening: Partial<Opening> & { kind?: 'door' | 'window' }): Floor {
  const walls = [
    createWall({ x: 0, y: 0 }, { x: 600, y: 0 }, { thickness: 24, height: 260 }),
    createWall({ x: 600, y: 0 }, { x: 600, y: 500 }, { thickness: 24, height: 260 }),
    createWall({ x: 600, y: 500 }, { x: 0, y: 500 }, { thickness: 24, height: 260 }),
    createWall({ x: 0, y: 500 }, { x: 0, y: 0 }, { thickness: 24, height: 260 }),
  ];
  const { kind = 'door', ...rest } = opening;
  const created = createOpening(kind, walls[2]!.id, 300, { width: 240, height: 215, sillHeight: kind === 'window' ? 90 : 0 });
  const base = createEmptyProject().floors[0]!;
  return { ...base, walls, openings: [{ ...created, ...rest }], rooms: reconcileRooms([], detectRooms(walls)) };
}
const layoutOf = (floor: Floor) => doorLayout(floor.walls[2]!, floor.openings[0]!, floor.rooms)!;

describe('format 8: new doors and frame colors', () => {
  it('opens format 7 files unchanged and keeps the new fields', () => {
    const v7 = {
      format: 'hausplaner',
      version: 7,
      floors: [
        {
          id: 'f',
          walls: [{ id: 'w', start: { x: 0, y: 0 }, end: { x: 600, y: 0 }, thickness: 24, height: 260 }],
          openings: [{ id: 'o', wallId: 'w', kind: 'door', offset: 300, width: 88.5, height: 201, sillHeight: 0, doorStyle: 'glass' }],
        },
      ],
    };
    const old = parseProject(JSON.stringify(v7));
    expect(MODEL_VERSION).toBeGreaterThanOrEqual(8);
    expect(old.version).toBe(MODEL_VERSION);
    expect(old.floors[0]!.openings[0]).toMatchObject({ doorStyle: 'glass' });
    expect(old.floors[0]!.openings[0]!.frameInside).toBeUndefined();

    const floor = roomWith({ doorStyle: 'lift-slide', frameInside: 'oak', frameOutside: 'anthracite' });
    const project = { ...createEmptyProject(), floors: [floor] };
    const again = parseProject(serializeProject(project)).floors[0]!.openings[0]!;
    expect(again).toMatchObject({ doorStyle: 'lift-slide', frameInside: 'oak', frameOutside: 'anthracite' });
    // Unknown colors are dropped (white)
    const broken = JSON.parse(serializeProject(project));
    broken.floors[0].openings[0].frameOutside = 'pink';
    expect(parseProject(JSON.stringify(broken)).floors[0]!.openings[0]!.frameOutside).toBeUndefined();
  });

  it('offers terrace, sliding and lift-and-slide doors', () => {
    expect(DOOR_STYLES.map((style) => style.id)).toEqual(expect.arrayContaining(['terrace', 'sliding', 'lift-slide']));
    expect(doorStartsOpen('lift-slide')).toBe(false);
    expect(doorStartsOpen('sliding')).toBe(true);
  });

  it('colors the frame by the rooms: outside is the side without a room', () => {
    const floor = roomWith({ kind: 'window', frameInside: 'white', frameOutside: 'anthracite' });
    // The lower wall runs right to left: its left side (+normal) points up, into the room
    expect(frameColorsBySide(floor.walls[2]!, floor.openings[0]!, floor.rooms)).toEqual({ left: 'white', right: 'anthracite' });
    // Without rooms (or between two rooms) both sides are inside
    expect(frameColorsBySide(floor.walls[2]!, floor.openings[0]!, [])).toEqual({ left: 'white', right: 'white' });
  });

  it('builds window frames in two colors', () => {
    const textures = new TextureCache();
    const surfaces = new SurfaceMaterials(textures);
    surfaces.configure('planning', 64);
    const furniture = new FurnitureLibrary(textures);
    furniture.configure({ mode: 'planning', textureSize: 64, detailed: false });
    const floor = roomWith({ kind: 'window', frameInside: 'white', frameOutside: 'black' });
    const group = buildFloor(floor, new Set(), { materials: createMaterials(), surfaces, furniture, mode: 'planning', maxLamps: 0, lampsOn: false });
    const frames = group.children.filter((child) => child.name.startsWith('window-frames')) as THREE.Mesh[];
    expect(frames.map((mesh) => (mesh.material as THREE.Material).name).sort()).toEqual(['door-frame-black|door', 'door-frame-white|door']);
  });
});

describe('sliding doors', () => {
  it('slide in front of the wall by their opening width and block where the leaf is', () => {
    const layout = layoutOf(roomWith({ doorStyle: 'sliding', width: 90, height: 201 }));
    expect(layout.style).toBe('sliding');
    // In front of the room-side face (the swing side), not in the wall
    expect(Math.abs(layout.hinge.y - 500)).toBeGreaterThan(12);
    expect(slideTravel(layout)).toBe(90);
    const closed = slidingDoorFootprint(layout, 0);
    const open = slidingDoorFootprint(layout, 1);
    const middle = (quad: readonly { x: number; y: number }[]) => (quad[0]!.x + quad[1]!.x) / 2;
    expect(Math.abs(middle(open) - middle(closed))).toBeCloseTo(90, 6);
  });

  it('lift-and-slide: closed glass blocks the whole doorway, open leaves half of it free', () => {
    const floor = roomWith({ doorStyle: 'lift-slide' });
    const layout = layoutOf(floor);
    expect(layout.style).toBe('lift-slide');
    const inner = 240 - 2 * LIFT_SLIDE_FRAME;
    const span = (quad: readonly { x: number; y: number }[]) => Math.abs(quad[1]!.x - quad[0]!.x);
    expect(span(slidingDoorFootprint(layout, 0))).toBeCloseTo(inner, 6);
    // Open, both panes stand on the fixed half (they overlap by a few centimeters in the middle)
    expect(span(slidingDoorFootprint(layout, 1))).toBeLessThan(inner / 2 + 3);

    // Walking: starts closed, open it and walk out onto the terrace
    const world = buildWorld({ ...createEmptyProject(), floors: [floor] });
    const states = new DoorStates();
    for (const door of world.doors) ensureDoorStart(states, door.layout);
    expect(states.angle(layout.openingId)).toBe(0);
    const start = { x: 2.3, y: 4.3 };
    const step = { x: 0, y: 1.5 };
    const blocked = moveWithCollisions(start, step, 0, [...world.obstacles, ...nearbyDoorObstacles(world.doors, states, start)]);
    expect(blocked.y).toBeLessThan(4.9);
    states.set(layout.openingId, true);
    states.step(5);
    expect(states.angle(layout.openingId)).toBe(DOOR_OPEN_ANGLE);
    // The free half is on the side the sliding pane came from
    const freeX = layout.closed.x > 0 ? 3 - inner / 400 : 3 + inner / 400;
    const from = { x: freeX, y: 4.3 };
    const walked = moveWithCollisions(from, step, 0, [...world.obstacles, ...nearbyDoorObstacles(world.doors, states, from)]);
    expect(walked.y).toBeGreaterThan(5.5);
  });

  it('moves only the sliding part in 3D', () => {
    const layout = layoutOf(roomWith({ doorStyle: 'sliding', width: 90, height: 201 }));
    const materials = createMaterials();
    const door = buildSlidingDoor(layout, { leaf: materials.frame, glass: materials.doorGlass, handle: materials.doorHandle });
    const slide = door.getObjectByName('door-slide')!;
    expect(slide.position.x).toBe(0);
    applyMovingDoor(door, layout, 1);
    expect(slide.position.x).toBeCloseTo(0.9, 6);
  });
});

describe('modern stairs (format 8)', () => {
  const base = { shape: 'straight' as const, turn: 'left' as const, width: 100, risers: 16, tread: 26, landingAfter: 0, landingDepth: 100, gap: 10 };

  it('keeps solid as the default and does not write it', () => {
    expect(normalizeStairConfig({ ...base, construction: 'solid' }).construction).toBeUndefined();
    expect(normalizeStairConfig({ ...base, construction: 'open' }).construction).toBe('open');
    expect(normalizeStairConfig({ ...base, construction: 'wobbly' as never }).construction).toBeUndefined();
  });

  it('open: floating treads on steel plates, free underneath', () => {
    const item = customStairItem({ ...base, construction: 'open' });
    const treads = item.parts.filter((part) => part.shape === 'box');
    const plates = item.parts.filter((part) => part.shape === 'prism');
    expect(treads).toHaveLength(16);
    expect(plates).toHaveLength(32);
    // Upper treads are thin slabs high above the floor; nothing of the stair is near the floor at the back
    const last = treads[treads.length - 1]!;
    expect(last.h).toBeLessThanOrEqual(6);
    expect(Math.min(...item.parts.filter((part) => part.y < -150).map((part) => part.z))).toBeGreaterThan(150);
    // Different from the solid stair in the model cache
    expect(item.id).not.toBe(customStairItem(base).id);
  });

  it('storage: a cupboard door in the side of the stair where it is high enough', () => {
    const item = customStairItem({ ...base, construction: 'storage' });
    const door = item.parts.find((part) => part.color === '#ebe8e1');
    expect(door).toBeDefined();
    expect(door!.h).toBeGreaterThanOrEqual(150);
    expect(door!.x).toBeGreaterThan(item.width / 2 - 1);
  });

  it('can be walked under where the open stair is high enough', () => {
    const walls = [createWall({ x: -400, y: -400 }, { x: 400, y: -400 }, { thickness: 24, height: 260 })];
    const floorBase = createEmptyProject().floors[0]!;
    const stair = { id: 's', catalogId: 'stair-custom', position: { x: 0, y: 0 }, rotation: 0, elevation: 0, scale: { x: 1, y: 1, z: floorBase.height / 275 }, stair: { ...base, construction: 'open' as const } };
    const floor: Floor = { ...floorBase, walls, objects: [stair] };
    const world = buildWorld({ ...createEmptyProject(), floors: [floor] });
    // Walk across under the back of the stair (its high end, at plan y = −180 cm), from left to right
    const after = moveWithCollisions({ x: -1.2, y: -1.8 }, { x: 2.4, y: 0 }, 0, world.obstacles);
    expect(after.x).toBeGreaterThan(1.1);
  });
});
