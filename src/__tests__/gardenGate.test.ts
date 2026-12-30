import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { doorLeafFootprint } from '../catalog/doors';
import { gateLayouts } from '../catalog/gates';
import { createEmptyProject } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import type { Floor, PlacedObject } from '../model/types';
import { DOOR_PIVOT, type DoorPivotData } from '../viewer3d/doors';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { openingLabel } from '../viewer3d/walk/actions';
import { DoorStates, ensureDoorStart, nearbyDoorObstacles, targetDoor } from '../viewer3d/walk/doors';
import { buildGates, buildObstacles, buildWorld, moveWithCollisions } from '../viewer3d/walk/physics';
import { placed } from './atticHouse';

const garden = (gate: PlacedObject): Floor => ({ ...createEmptyProject().floors[0]!, objects: [gate] });
const wide = { scale: { x: 2.4, y: 1, z: 1 } };

/** Walks 3 m straight at the gate from its front (+y) and says how far one gets. */
function walk(gate: PlacedObject, turned: (states: DoorStates) => void = () => {}): number {
  const floor = garden(gate);
  const doors = buildGates(floor);
  const states = new DoorStates();
  for (const { layout } of doors) ensureDoorStart(states, layout);
  turned(states);
  for (let i = 0; i < 200; i++) states.step(1 / 30);
  const obstacles = buildObstacles(floor);
  let position = { x: 0, y: 1.5 };
  for (let i = 0; i < 150; i++)
    position = moveWithCollisions(position, { x: 0, y: -0.02 }, 0, [...obstacles, ...nearbyDoorObstacles(doors, states, position)]);
  return position.y;
}

describe('garden gate', () => {
  it.each([['one leaf', {}], ['two leaves', wide], ['mirrored', { mirrored: true }]] as const)('blocks the way until it is opened (%s)', (_, extra) => {
    const gate = placed('garden-gate', 0, 0, 0, extra);
    expect(walk(gate)).toBeGreaterThan(0);
    expect(walk(gate, (states) => states.toggle(gate.id))).toBeCloseTo(-1.5, 1);
    expect(walk(gate, (states) => { states.toggle(gate.id); states.step(5); states.toggle(gate.id); })).toBeGreaterThan(0);
  });

  it('has one leaf, or two that open together from 1.80 m on', () => {
    expect(gateLayouts(placed('garden-gate', 0, 0))).toHaveLength(1);
    const double = gateLayouts(placed('garden-gate', 0, 0, 0, wide));
    expect(double).toHaveLength(2);
    expect(new Set(double.map(({ openingId }) => openingId)).size).toBe(1);
    expect(gateLayouts(placed('fence-boards', 0, 0))).toEqual([]);
  });

  it('can be reached in the sample house and says what it is', () => {
    const world = buildWorld(createSampleProject());
    const gate = world.doors.find(({ layout }) => layout.name)!;
    const states = new DoorStates();
    for (const { layout } of world.doors) ensureDoorStart(states, layout);
    const { x, y } = gate.layout.center;
    expect(targetDoor(world.doors, states, { x: x / 100, y: y / 100 + 1.1 }, gate.base, 0)).toBe(gate);
    expect(states.isOpen(gate.layout.openingId)).toBe(false);
    expect(openingLabel(false, null, gate.layout.name).label).toBe('Gartentor öffnen');
    expect(openingLabel(true, null).label).toBe('Tür schließen');
  });

  it.each([
    ['straight', 0, {}], ['turned', 90, {}], ['askew', 37, {}], ['mirrored', 0, { mirrored: true }],
    ['mirrored and turned', 200, { mirrored: true }], ['two leaves', 0, wide], ['two leaves, askew', 130, { ...wide, mirrored: true }],
  ] as const)('swings in the picture exactly where it blocks the way (%s)', (_, rotation, extra) => {
    const gate = placed('garden-gate', 300, -200, rotation, extra);
    const furniture = new FurnitureLibrary();
    const group = furniture.build([gate], new Set(), garden(gate));
    const pivots: THREE.Object3D[] = [];
    group.traverse((object) => { if (object.userData[DOOR_PIVOT]) pivots.push(object); });
    const layouts = gateLayouts(gate);
    expect(pivots).toHaveLength(layouts.length);
    pivots.forEach((pivot, i) => {
      const { id, sign, startsClosed } = pivot.userData[DOOR_PIVOT] as DoorPivotData;
      expect([id, startsClosed]).toEqual([gate.id, true]);
      for (const angle of [0, 0.7, Math.PI / 2]) {
        pivot.rotation.y = sign * angle;
        group.updateMatrixWorld(true);
        const corners = doorLeafFootprint(layouts[i]!, angle);
        const middle = corners.reduce((sum, p) => ({ x: sum.x + p.x / 4, y: sum.y + p.y / 4 }), { x: 0, y: 0 });
        // Hinges and plates stick out by millimetres only
        const local = new THREE.Box3();
        const inverse = pivot.matrixWorld.clone().invert();
        for (const mesh of pivot.children) {
          if (!(mesh instanceof THREE.Mesh)) continue;
          const geometry = mesh.geometry as THREE.BufferGeometry;
          geometry.computeBoundingBox();
          local.union(geometry.boundingBox!.clone().applyMatrix4(inverse.clone().multiply(mesh.matrixWorld)));
        }
        const seen = local.getCenter(new THREE.Vector3()).applyMatrix4(pivot.matrixWorld);
        expect(Math.hypot(seen.x * 100 - middle.x, seen.z * 100 - middle.y)).toBeLessThan(1.5);
      }
    });
  });
});
