import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, createWall } from '../model/factory';
import { DEFAULT_SOLAR } from '../model/solar';
import type { Floor, Roof, Vec2 } from '../model/types';
import { CLOSE_NEAR, depthResolution, orbitNear } from '../viewer3d/depthRange';
import { createMaterials } from '../viewer3d/materials';
import { GLASS_ABOVE_FRAME, buildSolarModules } from '../viewer3d/solarBuilder';

describe('no flickering stripes from afar', () => {
  it('moves the near plane out with the distance, so a street 6 mm above the ground stays apart', () => {
    // The old fixed near plane of 10 cm could not tell the street from the ground 100 m away
    expect(depthResolution(100, CLOSE_NEAR) * 1000).toBeGreaterThan(5);
    for (const distance of [20, 60, 100, 150, 300]) {
      const near = orbitNear(distance);
      // Well below the 6 mm between street and ground, also at the farthest orbit (300 m)
      expect(depthResolution(distance, near) * 1000).toBeLessThan(2); // mm
    }
    // Close up (inside the house) it stays at 10 cm, and it never grows beyond a few meters
    expect(orbitNear(3)).toBe(CLOSE_NEAR);
    expect(orbitNear(10_000)).toBeLessThanOrEqual(3);
    expect(orbitNear(Number.NaN)).toBe(CLOSE_NEAR);
  });

  it('pushes the ground back behind the flat areas lying on it', () => {
    const materials = createMaterials();
    expect(materials.ground.polygonOffset).toBe(true);
    expect(materials.ground.polygonOffsetFactor).toBeGreaterThan(0);
  });

  it('keeps the top of the module frames a centimeter below the glass', () => {
    const corners: Vec2[] = [
      { x: 0, y: 0 },
      { x: 1200, y: 0 },
      { x: 1200, y: 900 },
      { x: 0, y: 900 },
    ];
    const roof: Roof = { kind: 'gable', pitch: 35, overhang: 40, ridge: 'x', solar: { ...DEFAULT_SOLAR, faces: ['b'] } };
    const walls = corners.map((p, i) => createWall(p, corners[(i + 1) % corners.length]!, { thickness: 24, height: 260 }));
    const floor: Floor = { ...createEmptyProject().floors[0]!, walls, roof };
    const group = buildSolarModules(floor, roof, { glass: new THREE.MeshStandardMaterial(), frame: new THREE.MeshStandardMaterial() })!;
    const top = (name: string) => {
      const mesh = group.getObjectByName(name) as THREE.InstancedMesh;
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(0, matrix);
      // Highest point of the unit box: the top face along the box's y axis (out of the roof)
      const normal = new THREE.Vector3().setFromMatrixColumn(matrix, 1).normalize();
      const corner = new THREE.Vector3(0, 0.5, 0).applyMatrix4(matrix);
      return corner.dot(normal) * 100; // cm along the roof normal
    };
    expect(top('solar-glass') - top('solar-frames')).toBeCloseTo(GLASS_ABOVE_FRAME, 3);
  });
});
