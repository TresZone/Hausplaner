import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseProject, serializeProject } from '../io/projectJson';
import { createEmptyProject, createWall } from '../model/factory';
import { roofBounds } from '../model/roofShape';
import { createSampleProject } from '../model/sampleProject';
import { DEFAULT_SOLAR, MODULE_GAP, compassAzimuth, compassName, faceHeight, goodFaces, roofFaces, solarLayout, yieldFactor } from '../model/solar';
import type { Floor, Roof, Vec2 } from '../model/types';
import { pointInPolygon } from '../utils/geometry';
import { buildSolarModules } from '../viewer3d/solarBuilder';

/** Ground floor with closed outer walls along the given corners (plan cm). */
function floorWith(corners: Vec2[], roof?: Roof): Floor {
  const walls = corners.map((p, i) => createWall(p, corners[(i + 1) % corners.length]!, { thickness: 24, height: 260 }));
  return { ...createEmptyProject().floors[0]!, walls, ...(roof ? { roof } : {}) };
}

const HOUSE: Vec2[] = [
  { x: 0, y: 0 },
  { x: 1200, y: 0 },
  { x: 1200, y: 900 },
  { x: 0, y: 900 },
];
const GABLE: Roof = { kind: 'gable', pitch: 35, overhang: 40, ridge: 'x' };

describe('solar modules on the roof', () => {
  it('knows which way each roof face looks', () => {
    const floor = floorWith(HOUSE, GABLE);
    const [a, b] = roofFaces(floor, GABLE);
    // Ridge along x: face a looks to the top of the plan (north), face b to the bottom (south)
    expect(compassName(compassAzimuth(a!.downslope, 0))).toBe('Nord');
    expect(compassName(compassAzimuth(b!.downslope, 0))).toBe('Süd');
    // The plan turned 90° against north (north points to the right): the bottom of the plan now looks east
    expect(compassName(compassAzimuth(b!.downslope, 90))).toBe('Ost');
    expect(goodFaces(floor, GABLE, 0)).toEqual(['b']);
    // East–west roof: both faces are worth it
    expect(goodFaces(floor, GABLE, 90)).toEqual(['a', 'b']);
    // Shed roofs fall away from the high side
    const shed: Roof = { ...GABLE, kind: 'shed' };
    expect(compassName(compassAzimuth(roofFaces(floor, shed)[0]!.downslope, 0))).toBe('Süd');
    expect(compassName(compassAzimuth(roofFaces(floor, { ...shed, flipped: true })[0]!.downslope, 0))).toBe('Nord');
  });

  it('fills a face with a centered grid that keeps away from the edges', () => {
    const roof: Roof = { ...GABLE, solar: { ...DEFAULT_SOLAR, faces: ['b'] } };
    const floor = floorWith(HOUSE, roof);
    const layout = solarLayout(floor, roof, 0);
    const face = layout.faces[0]!;
    const bounds = roofBounds(floor, roof)!;
    const length = bounds.maxX - bounds.minX + 80;
    const slope = ((bounds.maxY - bounds.minY) / 2 + 40) / Math.cos((35 * Math.PI) / 180);
    const columns = Math.floor((length - 60 + MODULE_GAP) / (113 + MODULE_GAP));
    const rows = Math.floor((slope - 60 + MODULE_GAP) / (172 + MODULE_GAP));
    expect(layout.count).toBe(columns * rows);
    expect(layout.count).toBeGreaterThan(20);
    expect(layout.kwp).toBeCloseTo((columns * rows * 430) / 1000, 6);
    // South at 35°: nearly the best yield
    expect(face.yearlyKwh / layout.kwp).toBeGreaterThan(930);
    for (const module of face.modules) {
      expect(module.along - 113 / 2).toBeGreaterThanOrEqual(face.face.l0 + 30 - 1e-6);
      expect(module.along + 113 / 2).toBeLessThanOrEqual(face.face.l1 - 30 + 1e-6);
      expect(module.up - 172 / 2).toBeGreaterThanOrEqual(30 - 1e-6);
      expect(module.up + 172 / 2).toBeLessThanOrEqual(face.face.slopeLength - 30 + 1e-6);
    }
    // Lying modules: a different grid on the same face
    const lying = solarLayout(floor, { ...roof, solar: { ...roof.solar!, portrait: false } }, 0);
    expect(lying.count).not.toBe(layout.count);
  });

  it('estimates the yield by direction and slope', () => {
    expect(yieldFactor(30, 180)).toBe(1);
    expect(yieldFactor(30, 90)).toBeCloseTo(0.83);
    expect(yieldFactor(30, 270)).toBeCloseTo(0.83);
    expect(yieldFactor(0, 0)).toBeCloseTo(0.87);
    expect(yieldFactor(37.5, 180)).toBeCloseTo(0.99);
    expect(yieldFactor(30, 0)).toBeLessThan(yieldFactor(30, 90));
  });

  it('keeps modules on the roof of an L-shaped house with a flat roof', () => {
    const l: Vec2[] = [
      { x: 0, y: 0 },
      { x: 1400, y: 0 },
      { x: 1400, y: 600 },
      { x: 600, y: 600 },
      { x: 600, y: 1200 },
      { x: 0, y: 1200 },
    ];
    const roof: Roof = { kind: 'flat', pitch: 0, overhang: 0, ridge: 'x', solar: { ...DEFAULT_SOLAR, faces: ['a'] } };
    const floor = floorWith(l, roof);
    const layout = solarLayout(floor, roof, 0);
    expect(layout.count).toBeGreaterThan(10);
    const outline = [
      { x: -12, y: -12 },
      { x: 1412, y: -12 },
      { x: 1412, y: 612 },
      { x: 612, y: 612 },
      { x: 612, y: 1212 },
      { x: -12, y: 1212 },
    ];
    const face = layout.faces[0]!;
    for (const module of face.modules) {
      const along = module.along;
      const across = face.face.cLow + module.up;
      expect(pointInPolygon({ x: along, y: across }, outline)).toBe(true);
    }
    // The empty corner of the L gets no modules
    expect(face.modules.some((module) => module.along > 700 && face.face.cLow + module.up > 700)).toBe(false);
  });

  it('builds the modules in 3D as two instanced meshes on top of the roof', () => {
    const roof: Roof = { ...GABLE, solar: { ...DEFAULT_SOLAR, faces: ['a', 'b'] } };
    const floor = floorWith(HOUSE, roof);
    const layout = solarLayout(floor, roof);
    const materials = { glass: new THREE.MeshStandardMaterial(), frame: new THREE.MeshStandardMaterial() };
    const group = buildSolarModules(floor, roof, materials)!;
    const glass = group.getObjectByName('solar-glass') as THREE.InstancedMesh;
    expect(glass.count).toBe(layout.count);
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const face = layout.faces[1]!;
    glass.getMatrixAt(layout.faces[0]!.modules.length, matrix);
    position.setFromMatrixPosition(matrix);
    // Above the covering, not inside it
    expect(position.y * 100).toBeGreaterThan(faceHeight(face.face, face.modules[0]!.up));
    // Right-handed placement: the boxes are not mirrored
    expect(matrix.determinant()).toBeGreaterThan(0);
    expect(buildSolarModules(floor, { ...GABLE }, materials)).toBeNull();
  });
});

describe('sample house', () => {
  it('has solar modules on the south face of its roof', () => {
    const project = createSampleProject();
    const top = project.floors[project.floors.length - 1]!;
    const layout = solarLayout(top, top.roof!, 0);
    expect(layout.faces.map((face) => compassName(face.azimuth))).toEqual(['Süd']);
    expect(layout.count).toBeGreaterThan(15);
  });
});

describe('file format 10', () => {
  it('keeps the solar modules of a roof and repairs odd values', () => {
    const roof: Roof = { ...GABLE, solar: { faces: ['b'], module: { length: 196, width: 113, watts: 500 }, portrait: false, margin: 40 } };
    const project = createEmptyProject();
    const withRoof = { ...project, floors: [{ ...project.floors[0]!, roof }] };
    expect(parseProject(serializeProject(withRoof)).floors[0]!.roof).toEqual(roof);

    const old = JSON.parse(serializeProject(withRoof));
    old.version = 9;
    old.floors[0].roof.solar = { faces: ['b', 'x'], module: { length: 5000, watts: 'viel' }, margin: -3 };
    const read = parseProject(JSON.stringify(old)).floors[0]!.roof!.solar!;
    expect(read).toEqual({ faces: ['b'], module: { length: 300, width: 113, watts: 430 }, portrait: true, margin: 0 });
    old.floors[0].roof.solar = { faces: [] };
    expect(parseProject(JSON.stringify(old)).floors[0]!.roof!.solar).toBeUndefined();
  });
});
