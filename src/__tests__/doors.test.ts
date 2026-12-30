import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { groundFloor } from '../model/cellar';
import { DOOR_OPEN_ANGLE, doorLayout, doorLeafFootprint } from '../catalog/doors';
import { parseProject, serializeProject } from '../io/projectJson';
import { createEmptyProject, createOpening, createSampleFloor, createWall } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import { MODEL_VERSION, type Floor, type Project } from '../model/types';
import { createMaterials } from '../viewer3d/materials';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { buildFloor } from '../viewer3d/sceneBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { DOOR_PIVOT, type DoorPivotData, buildDoorLeaf } from '../viewer3d/doors';
import { DoorStates, ensureDoorStart, targetDoor } from '../viewer3d/walk/doors';
import { buildDoors, buildObstacles, doorObstacle, moveWithCollisions } from '../viewer3d/walk/physics';
import { walkInput } from '../viewer3d/walk/WalkMode';

const baseFloor = (): Floor => createEmptyProject().floors[0]!;

/** One 4 m wall along x at plan y = 0 with a 100 cm door in the middle (no rooms: an inner door). */
function floorWithDoor(flags: { swingFlipped?: boolean; hingeFlipped?: boolean } = {}): Floor {
  const wall = createWall({ x: -200, y: 0 }, { x: 200, y: 0 }, { thickness: 24, height: 250 });
  const door = createOpening('door', wall.id, 200, { width: 100, height: 210, sillHeight: 0 }, flags);
  return { ...baseFloor(), walls: [wall], openings: [door] };
}

/** Walks from 1 m in front of the wall straight through the door's center (meters). */
const walkThrough = (floor: Floor, angle: number) => {
  const door = buildDoors(floor)[0]!;
  return moveWithCollisions({ x: 0, y: -1 }, { x: 0, y: 2 }, 0, [...buildObstacles(floor), doorObstacle(door, angle)]);
};

describe('door designs in the project file (format version 3)', () => {
  it('saves and loads design and surface', () => {
    const project = createSampleProject();
    const floor = groundFloor(project)!;
    const door = floor.openings.find((opening) => opening.kind === 'door')!;
    const changed: Project = {
      ...project,
      floors: project.floors.map((other) => (other === floor ? { ...floor, openings: floor.openings.map((o) => (o.id === door.id ? { ...o, doorStyle: 'glass', doorFinish: 'walnut' } : o)) } : other)),
    };
    const loaded = parseProject(serializeProject(changed)).floors[1]!.openings.find((o) => o.id === door.id)!;
    expect(loaded.doorStyle).toBe('glass');
    expect(loaded.doorFinish).toBe('walnut');
  });

  it('opens version 2 files unchanged and ignores unknown designs', () => {
    const wall = { id: 'w', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, thickness: 24, height: 250 };
    const v2 = {
      format: 'hausplaner',
      version: 2,
      id: 'p',
      name: 'Alt',
      floors: [{ id: 'f', name: 'EG', walls: [wall], openings: [{ id: 'd', wallId: 'w', kind: 'door', offset: 200, width: 90, height: 210, sillHeight: 0, doorStyle: 'gold' }], rooms: [], objects: [] }],
      materials: [],
      site: { areas: [] },
    };
    const project = parseProject(JSON.stringify(v2));
    expect(project.version).toBe(MODEL_VERSION);
    expect(MODEL_VERSION).toBeGreaterThanOrEqual(3);
    const door = project.floors[0]!.openings[0]!;
    expect(door.width).toBe(90);
    expect(door.doorStyle).toBeUndefined();
  });
});

describe('door layout', () => {
  it('shows a front door in outer walls and a plain door inside, unless a design was chosen', () => {
    const floor = createSampleFloor(baseFloor());
    const walls = new Map(floor.walls.map((wall) => [wall.id, wall]));
    const layouts = floor.openings
      .filter((opening) => opening.kind === 'door')
      .map((opening) => doorLayout(walls.get(opening.wallId)!, opening, floor.rooms)!);
    expect(layouts.map((layout) => layout.style)).toEqual(['entrance', 'flat', 'flat', 'flat']);
    expect(layouts[0]!.finish).toBe('anthracite');
    expect(layouts[0]!.outside).not.toBe(0);
    const door = floor.openings.find((opening) => opening.kind === 'door')!;
    const chosen = doorLayout(walls.get(door.wallId)!, { ...door, doorStyle: 'country' }, floor.rooms)!;
    expect(chosen.style).toBe('country');
    expect(chosen.finish).toBe('oak');
  });

  it('closes across the doorway and opens by 90° to the chosen side', () => {
    for (const swingFlipped of [false, true]) {
      for (const hingeFlipped of [false, true]) {
        const floor = floorWithDoor({ swingFlipped, hingeFlipped });
        const layout = doorLayout(floor.walls[0]!, floor.openings[0]!, [])!;
        const closed = doorLeafFootprint(layout, 0);
        const xs = closed.map((p) => p.x);
        // Closed: spans (almost) the whole opening along the wall, inside the wall thickness
        expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(90);
        for (const p of closed) expect(Math.abs(p.y)).toBeLessThanOrEqual(12.01);
        // Open: reaches out of the wall on the swing side (+normal = +y for this wall unless flipped)
        const open = doorLeafFootprint(layout, DOOR_OPEN_ANGLE);
        const side = swingFlipped ? -1 : 1;
        expect(Math.max(...open.map((p) => side * p.y))).toBeGreaterThan(90);
        // and stands at the hinge jamb
        const hingeX = hingeFlipped ? 1 : -1;
        for (const p of open) expect(hingeX * p.x).toBeGreaterThan(40);
      }
    }
  });
});

describe('opening and closing doors while walking', () => {
  it('a closed door blocks the way, an open one lets you through', () => {
    expect(walkThrough(floorWithDoor(), DOOR_OPEN_ANGLE).y).toBeCloseTo(1, 5);
    // The closed leaf sits at the wall face of the swing side (+y): you stop in front of it
    expect(walkThrough(floorWithDoor(), 0).y).toBeLessThan(0);
  });

  it('the door key F does not move or turn the player (E turns right)', () => {
    expect(walkInput(new Set(['KeyF']))).toEqual({ forward: 0, right: 0, turn: 0 });
    expect(walkInput(new Set(['KeyE'])).turn).toBe(1);
  });

  it('doors start open, toggle and swing smoothly', () => {
    const states = new DoorStates();
    expect(states.isOpen('d')).toBe(true);
    expect(states.angle('d')).toBeCloseTo(DOOR_OPEN_ANGLE);
    states.toggle('d');
    expect(states.isOpen('d')).toBe(false);
    expect(states.step(0.1)).toBe(true);
    const halfway = states.angle('d');
    expect(halfway).toBeGreaterThan(0);
    expect(halfway).toBeLessThan(DOOR_OPEN_ANGLE);
    for (let i = 0; i < 20; i++) states.step(0.1);
    expect(states.angle('d')).toBe(0);
    expect(states.moving).toBe(false);
    expect(states.step(0.1)).toBe(false);
  });

  it('unlatches first, reverses in place and releases after closing', () => {
    const states = new DoorStates();
    const floor = floorWithDoor();
    const layout = doorLayout(floor.walls[0]!, floor.openings[0]!, [])!;
    const id = layout.openingId;
    ensureDoorStart(states, layout);
    states.set(id, false);
    states.step(1);
    expect(states.leverAngle(id)).toBe(0);
    states.toggle(id);
    states.step(.11);
    expect(states.angle(id)).toBe(0);
    expect(states.leverAngle(id)).toBeGreaterThan(.5);
    states.step(.13);
    const swing = states.angle(id);
    const pressed = states.leverAngle(id);
    expect(swing).toBeGreaterThan(0);
    expect(pressed).toBeGreaterThan(0);
    states.toggle(id);
    expect(states.angle(id)).toBe(swing);
    expect(states.leverAngle(id)).toBe(pressed);
    states.step(.13);
    expect(states.angle(id)).toBe(0);
    expect(states.leverAngle(id)).toBeGreaterThan(.5);
    states.step(.12);
    expect(states.leverAngle(id)).toBe(0);
    states.toggle(id);
    states.step(.61);
    expect(states.angle(id)).toBe(DOOR_OPEN_ANGLE);
    expect(states.leverAngle(id)).toBe(0);
    // Reusing the opening for a different style must remove the latch.
    ensureDoorStart(states, { ...layout, style: 'garage' });
    states.toggle(id);
    states.step(2.7);
    expect(states.angle(id)).toBeCloseTo(.1 * DOOR_OPEN_ANGLE);
    expect(states.leverAngle(id)).toBe(0);
  });

  it('finds the door in front of the player, not one behind or on another floor', () => {
    const floor = floorWithDoor();
    const doors = buildDoors(floor);
    const states = new DoorStates();
    // yaw 0 looks towards −y; the door is at y = 0
    expect(targetDoor(doors, states, { x: 0, y: 1 }, 0, 0)).toBe(doors[0]);
    expect(targetDoor(doors, states, { x: 0, y: 1 }, 0, Math.PI)).toBeNull();
    expect(targetDoor(doors, states, { x: 0, y: 3 }, 0, 0)).toBeNull();
    expect(targetDoor(doors, states, { x: 0, y: 1 }, 2.75, 0)).toBeNull();
  });

  it('the open leaf beside the player does not hide the doorway in front (front door of the example house)', () => {
    const world = buildDoors(groundFloor(createSampleProject())!);
    const front = world.find((door) => door.layout.style === 'entrance')!;
    const center = { x: front.layout.center.x / 100, y: front.layout.center.y / 100 - 1.3 };
    // Looking at the front door from 1.3 m inside the house (towards +y = yaw π)
    expect(targetDoor(world, new DoorStates(), center, 0, Math.PI)).toBe(front);
  });
});

describe('3D doors', () => {
  const context = () => {
    const textures = new TextureCache();
    const surfaces = new SurfaceMaterials(textures);
    surfaces.configure('realistic', 64);
    const furniture = new FurnitureLibrary(textures);
    furniture.configure({ mode: 'realistic', textureSize: 64, detailed: true });
    return { materials: createMaterials(), surfaces, furniture, mode: 'realistic' as const, maxLamps: 0, lampsOn: false };
  };

  it('builds lining, leaf, handles and glass for every design', () => {
    const base = createSampleFloor(baseFloor());
    for (const style of ['flat', 'panels', 'country', 'glass', 'entrance'] as const) {
      const floor = { ...base, openings: base.openings.map((o) => (o.kind === 'door' ? { ...o, doorStyle: style } : o)) };
      const group = buildFloor(floor, new Set(), context());
      const count = floor.openings.filter((o) => o.kind === 'door').length;
      const names: string[] = [];
      group.traverse((object) => names.push(object.name.split(':')[0]!));
      expect(names.filter((name) => name === 'door-leaf')).toHaveLength(count);
      expect(names.filter((name) => name === 'door-panel')).toHaveLength(count);
      expect(names.filter((name) => name === 'door-handle')).toHaveLength(count);
      expect(names).toContain('door-frames');
      expect(names.includes('door-glass')).toBe(style === 'glass' || style === 'entrance');
    }
  });

  it('lowers both levers on mirrored doors but leaves the outside pull and hardware stationary', () => {
    const { frame: leaf, glass, doorHandle: handle } = createMaterials();
    for (const style of ['flat', 'entrance'] as const) {
      for (const swingFlipped of [false, true]) {
        const floor = floorWithDoor({ swingFlipped });
        const layout = doorLayout(floor.walls[0]!, floor.openings[0]!, [])!;
        const group = buildDoorLeaf({ ...layout, style, outside: 1 }, { leaf, glass, handle }, 0);
        const mesh = group.getObjectByName('door-handle') as THREE.Mesh;
        const data = mesh.parent!.userData[DOOR_PIVOT] as DoorPivotData;
        const attr = mesh.geometry.getAttribute('position');
        const rest = attr.array.slice();
        data.press(Math.PI / 6);
        const sides = new Set<number>();
        for (let i = 0; i < attr.count; i++) {
          const y = rest[i * 3 + 1]!, z = rest[i * 3 + 2]!;
          if (y - attr.getY(i) > .055) sides.add(Math.sign(z));
          // Includes the hinges, spindle and the entrance pull.
          if (Math.abs(y - 1.05) > .011 || Math.abs(z) < .04) {
            if (attr.getX(i) !== rest[i * 3] || attr.getY(i) !== y) throw Error('stationary hardware moved');
          }
        }
        expect(sides.size).toBe(style === 'entrance' ? 1 : 2);
        data.press(.21);
        data.press(0);
        expect(attr.array).toEqual(rest);
      }
    }
  });

  it('turning the pivot by the door angle puts the leaf where the walk expects it', () => {
    for (const swingFlipped of [false, true]) {
      for (const hingeFlipped of [false, true]) {
        const floor = floorWithDoor({ swingFlipped, hingeFlipped });
        const group = buildFloor(floor, new Set(), context());
        const layout = doorLayout(floor.walls[0]!, floor.openings[0]!, [])!;
        for (const angle of [0, DOOR_OPEN_ANGLE / 2, DOOR_OPEN_ANGLE]) {
          group.traverse((object) => {
            const data = object.userData[DOOR_PIVOT] as DoorPivotData | undefined;
            if (data) object.rotation.y = data.sign * angle;
          });
          group.updateMatrixWorld(true);
          const panel = group.getObjectByName('door-panel') as THREE.Mesh;
          panel.geometry.computeBoundingBox();
          const box = panel.geometry.boundingBox!.clone().applyMatrix4(panel.matrixWorld);
          const footprint = doorLeafFootprint(layout, angle).map((p) => ({ x: p.x / 100, y: p.y / 100 }));
          const minX = Math.min(...footprint.map((p) => p.x));
          const maxX = Math.max(...footprint.map((p) => p.x));
          const minY = Math.min(...footprint.map((p) => p.y));
          const maxY = Math.max(...footprint.map((p) => p.y));
          expect(box.min.x).toBeCloseTo(minX, 2);
          expect(box.max.x).toBeCloseTo(maxX, 2);
          expect(box.min.z).toBeCloseTo(minY, 2);
          expect(box.max.z).toBeCloseTo(maxY, 2);
        }
      }
    }
  });
});
