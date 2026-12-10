import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseProject, parseProjectWithReport, serializeProject } from '../io/projectJson';
import { createEmptyProject, createWall } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import {
  AUTO_MARGIN,
  DEFAULT_SOLAR,
  MIN_FACE_YIELD,
  RACK_TILT,
  ROW_GAP_FACTOR,
  autoSolar,
  compassAzimuth,
  faceAxes,
  rackAxis,
  roofFaces,
  solarLayout,
} from '../model/solar';
import { MODEL_VERSION, type Floor, type Roof, type Vec2 } from '../model/types';
import { buildSolarModules } from '../viewer3d/solarBuilder';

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
const FLAT: Roof = { kind: 'flat', pitch: 0, overhang: 0, ridge: 'x' };

describe('"Automatisch belegen"', () => {
  it('covers the south side of a steep gable roof and leaves the north side free', () => {
    const roof: Roof = { kind: 'gable', pitch: 40, overhang: 40, ridge: 'x' };
    const floor = floorWith(HOUSE, roof);
    const result = autoSolar(floor, roof, 0)!;
    // Ridge along x, north up: face b looks south
    expect(result.solar.faces).toEqual(['b']);
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]!.name).toBe('Nordseite');
    expect(result.skipped[0]!.share).toBeLessThan(MIN_FACE_YIELD);
    expect(result.solar.margin).toBe(AUTO_MARGIN.pitched);
  });

  it('covers both sides of a roof looking east and west', () => {
    const roof: Roof = { kind: 'gable', pitch: 35, overhang: 40, ridge: 'y' };
    const result = autoSolar(floorWith(HOUSE, roof), roof, 0)!;
    expect([...result.solar.faces].sort()).toEqual(['a', 'b']);
    expect(result.skipped).toEqual([]);
  });

  it('follows the north of the plot: the same roof turned by 180° covers the other side', () => {
    const roof: Roof = { kind: 'gable', pitch: 40, overhang: 40, ridge: 'x' };
    expect(autoSolar(floorWith(HOUSE, roof), roof, 180)!.solar.faces).toEqual(['a']);
  });

  it('picks upright or lying, whichever brings more', () => {
    const roof: Roof = { kind: 'gable', pitch: 40, overhang: 40, ridge: 'x' };
    const floor = floorWith(HOUSE, roof);
    const result = autoSolar(floor, roof, 0)!;
    const other = { ...result.solar, portrait: !result.solar.portrait };
    expect(solarLayout(floor, { ...roof, solar: result.solar }).yearlyKwh).toBeGreaterThanOrEqual(solarLayout(floor, { ...roof, solar: other }).yearlyKwh);
  });

  it('still covers the best face of a roof that only looks north', () => {
    const roof: Roof = { kind: 'shed', pitch: 40, overhang: 20, ridge: 'x', flipped: true };
    const floor = floorWith(HOUSE, roof);
    const face = roofFaces(floor, roof)[0]!;
    expect(compassAzimuth(face.downslope, 0)).toBeCloseTo(0);
    expect(autoSolar(floor, roof, 0)!.solar.faces).toEqual(['a']);
  });

  it('raises the modules on a flat roof and keeps more distance from its edges', () => {
    const floor = floorWith(HOUSE, FLAT);
    const result = autoSolar(floor, FLAT, 0)!;
    expect(['south', 'eastWest']).toContain(result.solar.mount);
    expect(result.solar.margin).toBe(AUTO_MARGIN.flat);
    // Better than lying flat
    const lying = solarLayout(floor, { ...FLAT, solar: { ...result.solar, mount: 'flat' } }).yearlyKwh;
    expect(solarLayout(floor, { ...FLAT, solar: result.solar }).yearlyKwh).toBeGreaterThan(lying);
  });
});

describe('racks on a flat roof', () => {
  const floor = floorWith(HOUSE, FLAT);
  const face = roofFaces(floor, FLAT)[0]!;

  it('face south with rows far enough apart not to shade each other', () => {
    const solar = { ...DEFAULT_SOLAR, faces: ['a' as const], mount: 'south' as const, portrait: false };
    const layout = solarLayout(floor, { ...FLAT, solar }, 0).faces[0]!;
    expect(layout.rack).toEqual({ tilt: RACK_TILT.south, axis: 'up' });
    const facing = rackAxis(face, 'south', 0);
    const dir = faceAxes(face)[facing.axis];
    expect(compassAzimuth({ x: dir.x * facing.facing, y: dir.y * facing.facing }, 0)).toBeCloseTo(180);
    expect(layout.modules.every((module) => module.facing === facing.facing)).toBe(true);
    // Rows: distance between their middles = footprint + 3 × raised height
    const rows = [...new Set(layout.modules.map((module) => Math.round(module.up)))].sort((a, b) => a - b);
    expect(rows.length).toBeGreaterThan(1);
    const depth = DEFAULT_SOLAR.module.width;
    const t = (RACK_TILT.south * Math.PI) / 180;
    expect(rows[1]! - rows[0]!).toBeCloseTo(depth * Math.cos(t) + ROW_GAP_FACTOR * depth * Math.sin(t), 0);
    expect(layout.azimuth).toBeCloseTo(180);
  });

  it('turn with the north of the plot', () => {
    expect(rackAxis(face, 'south', 90).axis).toBe('along');
  });

  it('stand in east-west pairs, half of them looking each way', () => {
    const solar = { ...DEFAULT_SOLAR, faces: ['a' as const], mount: 'eastWest' as const };
    const layout = solarLayout(floor, { ...FLAT, solar }, 0).faces[0]!;
    expect(layout.rack?.axis).toBe('along');
    const east = layout.modules.filter((module) => module.facing === 1).length;
    const west = layout.modules.filter((module) => module.facing === -1).length;
    expect(east).toBe(west);
    expect(east).toBeGreaterThan(0);
  });

  it('are built in 3D with posts and lean towards the side they face', () => {
    const solar = { ...DEFAULT_SOLAR, faces: ['a' as const], mount: 'south' as const };
    const roof = { ...FLAT, solar };
    const layout = solarLayout(floor, roof, 0);
    const materials = { glass: new THREE.MeshStandardMaterial(), frame: new THREE.MeshStandardMaterial() };
    const group = buildSolarModules(floor, roof, materials, 0)!;
    const glass = group.getObjectByName('solar-glass') as THREE.InstancedMesh;
    const racks = group.getObjectByName('solar-racks') as THREE.InstancedMesh;
    expect(glass.count).toBe(layout.count);
    expect(racks.count).toBe(layout.count * 3);
    const matrix = new THREE.Matrix4();
    glass.getMatrixAt(0, matrix);
    expect(matrix.determinant()).toBeGreaterThan(0);
    // The module's normal leans towards south (plan +y with north up)
    const normal = new THREE.Vector3().setFromMatrixColumn(matrix, 1).normalize();
    expect(normal.y).toBeGreaterThan(0.9);
    expect(normal.z).toBeGreaterThan(0.1);
  });
});

describe('own module and file format 14', () => {
  it('counts the watts of an own module', () => {
    const roof: Roof = { kind: 'gable', pitch: 35, overhang: 40, ridge: 'x', solar: { ...DEFAULT_SOLAR, faces: ['b'], module: { length: 180, width: 110, watts: 455 } } };
    const layout = solarLayout(floorWith(HOUSE, roof), roof);
    expect(layout.kwp).toBeCloseTo((layout.count * 455) / 1000);
  });

  it('saves and reads the racks; older files keep lying modules', () => {
    const project = createSampleProject();
    const top = project.floors[project.floors.length - 1]!;
    const withRacks = {
      ...project,
      floors: project.floors.map((floor) =>
        floor.id === top.id ? { ...floor, roof: { ...FLAT, solar: { ...DEFAULT_SOLAR, faces: ['a' as const], mount: 'eastWest' as const } } } : floor,
      ),
    };
    const read = parseProject(serializeProject(withRacks));
    expect(read.version).toBe(MODEL_VERSION);
    expect(MODEL_VERSION).toBeGreaterThanOrEqual(14);
    expect(read.floors.find((floor) => floor.id === top.id)!.roof!.solar!.mount).toBe('eastWest');
    const old = JSON.parse(serializeProject(withRacks)) as { version: number; floors: Array<{ roof?: { solar?: { mount?: string } } }> };
    old.version = 13;
    for (const floor of old.floors) if (floor.roof?.solar) floor.roof.solar.mount = 'sideways';
    const migrated = parseProjectWithReport(JSON.stringify(old)).project;
    expect(migrated.floors.find((floor) => floor.id === top.id)!.roof!.solar!.mount).toBeUndefined();
  });
});
