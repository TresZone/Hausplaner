import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DOOR_OPEN_ANGLE, doorLayout } from '../catalog/doors';
import { createEmptyProject, createOpening, createWall } from '../model/factory';
import type { DoorStyle, Floor } from '../model/types';
import { DOOR_PIVOT, type DoorPivotData } from '../viewer3d/doors';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { createMaterials } from '../viewer3d/materials';
import { buildFloor } from '../viewer3d/sceneBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';

const THICKNESS = 24;

/** A 4 m wall along x with a 100 cm door in the middle. */
function doorScene(doorStyle: DoorStyle, flags: { swingFlipped: boolean; hingeFlipped: boolean }, angle: number) {
  const wall = createWall({ x: -200, y: 0 }, { x: 200, y: 0 }, { thickness: THICKNESS, height: 250 });
  const door = { ...createOpening('door', wall.id, 200, { width: 100, height: 210, sillHeight: 0 }, flags), doorStyle };
  const floor: Floor = { ...createEmptyProject().floors[0]!, walls: [wall], openings: [door] };
  const materials = createMaterials();
  const textures = new TextureCache();
  const furniture = new FurnitureLibrary(textures);
  const surfaces = new SurfaceMaterials(textures);
  const group = buildFloor(floor, new Set(), { materials, surfaces, furniture, mode: 'planning', maxLamps: 0, lampsOn: false });
  group.traverse((object) => {
    const data = object.userData[DOOR_PIVOT] as DoorPivotData | undefined;
    if (data) object.rotation.y = data.sign * angle;
  });
  group.updateMatrixWorld(true);
  return { group, layout: doorLayout(wall, door, [])! };
}

/** Plan points in cm, seen at `height` cm: is anything between them? */
function blocked(group: THREE.Object3D, from: { x: number; y: number }, to: { x: number; y: number }, height: number, toHeight = height): boolean {
  const a = new THREE.Vector3(from.x, height, from.y).multiplyScalar(0.01);
  const b = new THREE.Vector3(to.x, toHeight, to.y).multiplyScalar(0.01);
  const ray = new THREE.Raycaster(a, b.clone().sub(a).normalize(), 0, a.distanceTo(b));
  return ray.intersectObject(group, true).length > 0;
}

const flips = [false, true].flatMap((swingFlipped) => [false, true].map((hingeFlipped) => ({ swingFlipped, hingeFlipped })));

describe('gaps around a door leaf', () => {
  for (const style of ['flat', 'panels', 'country', 'glass', 'entrance', 'terrace'] as const) {
    it(`${style}: nothing shines through beside the closed leaf`, () => {
      for (const flags of flips) {
        const { group } = doorScene(style, flags, 0);
        for (const side of [1, -1]) {
          // Through every point of the gap, from straight ahead to far from the side
          for (let x = 42; x < 50; x += 0.05) {
            for (const slope of [-3, -1, -0.4, -0.1, 0, 0.1, 0.4, 1, 3]) {
              const at = (y: number) => ({ x: side * x + slope * y, y });
              expect(blocked(group, at(60), at(-60), 140), `x ${side * x} slope ${slope} ${JSON.stringify(flags)}`).toBe(true);
            }
          }
        }
        for (let y = 200; y < 209; y += 0.05) expect(blocked(group, { x: 3, y: 60 }, { x: 3, y: -60 }, y), `top ${y}`).toBe(true);
      }
    });

    it(`${style}: nothing shines through between the hinges of the open leaf`, () => {
      for (const flags of flips) {
        const { group, layout } = doorScene(style, flags, DOOR_OPEN_ANGLE);
        // Behind the open leaf, close to the wall, looking past the hinges into the doorway
        const { hinge, closed, swing } = layout;
        for (let degrees = 2; degrees < 88; degrees += 0.5) {
          const angle = (degrees * Math.PI) / 180;
          for (let along = -0.6; along < 0.6; along += 0.05) {
            const through = { x: hinge.x + closed.x * along, y: hinge.y + closed.y * along };
            const way = { x: closed.x * Math.cos(angle) - swing.x * Math.sin(angle), y: closed.y * Math.cos(angle) - swing.y * Math.sin(angle) };
            if (style === 'terrace' && Math.tan(angle) < 0.15) continue; // the plaster beside the frame is in the way
            const point = (t: number) => ({ x: through.x + way.x * t, y: through.y + way.y * t });
            expect(blocked(group, point(-30), point(30), 140), `${degrees}° ${along.toFixed(2)} ${JSON.stringify(flags)}`).toBe(true);
          }
        }
      }
    });
  }

  it('front doors and terrace doors are closed at the bottom too', () => {
    for (const style of ['entrance', 'terrace'] as const) {
      const { group } = doorScene(style, flips[0]!, 0);
      for (let y = 0.1; y < 6; y += 0.05) expect(blocked(group, { x: 3, y: 60 }, { x: 3, y: -60 }, y), `${style} ${y}`).toBe(true);
    }
  });

  it('lift-and-slide: the panes close against each other in the middle', () => {
    const { group } = doorScene('lift-slide', flips[0]!, 0);
    for (let x = -4; x < 4; x += 0.1) {
      for (const slope of [-6, -4, -2, 0, 2, 4, 6]) {
        const at = (y: number) => ({ x: x + slope * y, y });
        expect(blocked(group, at(9), at(-9), 140), `x ${x} slope ${slope}`).toBe(true);
      }
    }
  });
});
