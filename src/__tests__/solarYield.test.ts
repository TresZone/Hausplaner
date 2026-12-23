import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { createPlacedObject } from '../catalog/placement';
import { annexParts, annexRoofSite } from '../model/buildingParts';
import { createEmptyProject, createWall } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import { DEFAULT_SOLAR, solarLayout } from '../model/solar';
import { hitsPart, modulePlanes, type SolarYield } from '../model/solarYield';
import type { Floor, Project, Roof, SiteArea, Vec2 } from '../model/types';
import { buildSolarModules } from '../viewer3d/solarBuilder';
import { roofYield } from '../viewer3d/roofYield';
import { prismPart } from '../viewer3d/solarObstacles';

const HOUSE: Vec2[] = [
  { x: 0, y: 0 },
  { x: 1200, y: 0 },
  { x: 1200, y: 900 },
  { x: 0, y: 900 },
];
/** Ridge along x: face a looks north, face b south (north is up). */
const GABLE: Roof = { kind: 'gable', pitch: 38, overhang: 40, ridge: 'x', solar: { ...DEFAULT_SOLAR, faces: ['b'] } };
const FLAT: Roof = { kind: 'flat', pitch: 0, overhang: 40, ridge: 'x', solar: { ...DEFAULT_SOLAR, faces: ['a'] } };

function floorWith(corners: readonly Vec2[], values: Partial<Floor> = {}): Floor {
  const walls = corners.map((p, i) => createWall(p, corners[(i + 1) % corners.length]!, { thickness: 24, height: 260 }));
  return { ...createEmptyProject().floors[0]!, walls, ...values };
}
const house = (roof: Roof, values: Partial<Floor> = {}, areas: SiteArea[] = []): Project => {
  const project = createEmptyProject();
  return { ...project, floors: [floorWith(HOUSE, { roof, ...values })], site: { ...project.site, areas } };
};
/** A plot near Fulda (50.548 N, 9.694 E) with the plan turned by `rotation` against north. */
const turned = (project: Project, rotation: number): Project => ({
  ...project,
  site: { ...project.site, geo: { crs: 'EPSG:25832', easting: 549_169, northing: 5_599_793, rotation } },
});
const yieldOf = (project: Project, north = 0): SolarYield => {
  const floor = project.floors[project.floors.length - 1]!;
  return roofYield(turned(project, north), floor, floor.roof!)!;
};
const perKwp = (roof: Roof, north = 0) => {
  const project = house(roof);
  return yieldOf(project, north).openKwh / solarLayout(project.floors[0]!, roof, north).kwp;
};
const block = (x0: number, y0: number, x1: number, y1: number, height: number): SiteArea => ({
  id: 'n',
  kind: 'neighbour',
  polygon: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
  height,
});
const plant = (id: string, x: number, y: number, scale = 1) => ({
  ...createPlacedObject(findCatalogItem(id), { x, y }),
  scale: { x: scale, y: scale, z: scale },
});
const tree = (x: number, y: number) => plant('tree', x, y, 2.5);

describe('yield without shade', () => {
  it('agrees with PVGIS for a roof near Fulda (38°, south)', () => {
    const result = yieldOf(house(GABLE));
    const kwp = solarLayout(house(GABLE).floors[0]!, GABLE).kwp;
    // PVGIS: 4320 kWh for 4 kWp with 10 % system losses, here 14 %
    const expected = (4320 / 4) * (0.86 / 0.9);
    expect(Math.abs(result.kwh / kwp / expected - 1)).toBeLessThan(0.015);
    expect(result.kwh).toBeCloseTo(result.openKwh, 6);
    expect(result.losses).toEqual([]);
    expect(result.months).toHaveLength(12);
    expect(result.months.reduce((sum, value) => sum + value, 0)).toBeCloseTo(result.kwh, 6);
    // Light on the module in PVGIS, month by month
    const light = [41.6, 62, 106.3, 149.3, 154.6, 157.8, 167.8, 152.9, 125.2, 86.4, 46.9, 33.8];
    const performance = [0.893, 0.887, 0.855, 0.831, 0.826, 0.808, 0.793, 0.802, 0.821, 0.846, 0.862, 0.875];
    const usable = light.map((value, i) => value * performance[i]!);
    const year = usable.reduce((sum, value) => sum + value, 0);
    result.months.forEach((value, i) => expect(Math.abs(value / result.kwh - usable[i]! / year)).toBeLessThan(0.004));
  });

  it('knows how much the other directions bring', () => {
    const south = perKwp(GABLE);
    // The plan turned by 90°: face b looks east; by 180°: north
    expect(perKwp(GABLE, 90) / south).toBeGreaterThan(0.75);
    expect(perKwp(GABLE, 90) / south).toBeLessThan(0.85);
    expect(perKwp(GABLE, 180) / south).toBeLessThan(0.55);
    expect(perKwp(FLAT) / south).toBeGreaterThan(0.8);
    expect(perKwp(FLAT) / south).toBeLessThan(0.88);
  });
});

describe('modules in space', () => {
  const matches = (roof: Roof, north: number) => {
    const floor = floorWith(HOUSE, { roof });
    const planes = modulePlanes(solarLayout(floor, roof, north), 0);
    const material = new THREE.MeshBasicMaterial();
    const glass = buildSolarModules(floor, roof, { glass: material, frame: material }, north)!.getObjectByName('solar-glass') as THREE.InstancedMesh;
    expect(planes.length).toBe(glass.count);
    const matrix = new THREE.Matrix4();
    planes.forEach((plane, i) => {
      glass.getMatrixAt(i, matrix);
      // Top of the glass in the 3D view
      const top = new THREE.Vector3(0, 0.5, 0).applyMatrix4(matrix).multiplyScalar(100);
      expect(top.x).toBeCloseTo(plane.center.x, 3);
      expect(top.z).toBeCloseTo(plane.center.y, 3);
      expect(top.y).toBeCloseTo(plane.center.z, 3);
      const normal = new THREE.Vector3().setFromMatrixColumn(matrix, 1).normalize();
      expect(normal.x).toBeCloseTo(plane.normal.x, 5);
      expect(normal.z).toBeCloseTo(plane.normal.y, 5);
      expect(normal.y).toBeCloseTo(plane.normal.z, 5);
    });
  };
  it('lie where the 3D view shows them', () => {
    matches({ ...GABLE, angle: 20, solar: { ...DEFAULT_SOLAR, faces: ['a', 'b'] } }, 0);
    for (const ridge of ['x', 'y'] as const) {
      for (const mount of ['flat', 'south', 'eastWest'] as const) matches({ ...FLAT, ridge, solar: { ...FLAT.solar!, mount } }, 30);
    }
  });
});

describe('shade', () => {
  it('finds what stands between a module and the sun', () => {
    const cube = prismPart([{ x: 100, y: -50 }, { x: 200, y: -50 }, { x: 200, y: 50 }, { x: 100, y: 50 }], 0, 100);
    const origin = { x: 0, y: 0, z: 50 };
    expect(hitsPart(cube, origin, { x: 1, y: 0, z: 0 })).toBe(true);
    expect(hitsPart(cube, origin, { x: -1, y: 0, z: 0 })).toBe(false);
    expect(hitsPart(cube, origin, { x: Math.SQRT1_2, y: 0, z: Math.SQRT1_2 })).toBe(false);
    const ball = { center: { x: 300, y: 0, z: 50 }, radius: 100, ellipsoid: { rx: 100, ry: 20, rz: 50, angle: Math.PI / 2 } };
    expect(hitsPart(ball, origin, { x: 1, y: 0, z: 0 })).toBe(true);
    // Turned by 90° it is 200 cm wide in y
    const past = (y: number) => ({ x: 300 / Math.hypot(300, y), y: y / Math.hypot(300, y), z: 0 });
    expect(hitsPart(ball, origin, past(90))).toBe(true);
    expect(hitsPart(ball, origin, past(110))).toBe(false);
  });

  it('takes light away for a tall house in the south, not in the north', () => {
    const open = yieldOf(house(GABLE));
    const south = yieldOf(house(GABLE, {}, [block(-200, 1400, 1400, 2200, 1200)]));
    const north = yieldOf(house(GABLE, {}, [block(-200, -1300, 1400, -500, 700)]));
    expect(south.openKwh).toBeCloseTo(open.kwh, 6);
    expect(south.kwh / open.kwh).toBeLessThan(0.8);
    expect(south.losses[0]!.name).toBe('Nachbarhaus im Süden');
    expect(south.losses.reduce((sum, loss) => sum + loss.kwh, 0)).toBeCloseTo(south.openKwh - south.kwh, 4);
    expect(north.kwh / open.kwh).toBeGreaterThan(0.995);
    // The low winter sun suffers most
    expect(south.months[11]! / open.months[11]!).toBeLessThan(south.months[5]! / open.months[5]!);
    // Modules near the eave get less than those at the ridge
    const byHeight = [...south.modules].sort((a, b) => a.plane.center.z - b.plane.center.z);
    expect(byHeight[0]!.kwh).toBeLessThan(byHeight[byHeight.length - 1]!.kwh);
  });

  it('turns with the plot: the same tree matters when north lies on the other side', () => {
    const project = house(FLAT, { objects: [tree(600, 1400)] });
    const inSouth = yieldOf(project, 0);
    const inNorth = yieldOf(project, 180);
    expect(inSouth.losses[0]!.name).toBe('Baum im Süden');
    expect(inSouth.kwh).toBeLessThan(inNorth.kwh * 0.97);
    expect(1 - inNorth.kwh / inNorth.openKwh).toBeLessThan(0.05);
  });

  it('lets light through bare trees in winter', () => {
    const asTree = yieldOf(house(GABLE, { objects: [tree(600, 1700)] }));
    const open = yieldOf(house(GABLE));
    const share = (month: number) => asTree.months[month]! / open.months[month]!;
    expect(share(0)).toBeGreaterThan(0.5);
    expect(share(0)).toBeLessThan(1);
    // A tree in the middle of a room or lower than the roof does not matter
    const small = yieldOf(house(GABLE, { objects: [plant('shrub', 600, 1700)] }));
    expect(small.kwh).toBeCloseTo(open.kwh, 6);
  });

  it('counts the parapet and rows that shade each other on a flat roof', () => {
    const racked = (mount: 'south' | 'eastWest', overhang = 40): Roof => ({ ...FLAT, overhang, solar: { ...FLAT.solar!, mount } });
    const rows = yieldOf(house(racked('south')));
    expect(rows.losses.map((loss) => loss.name)).toEqual(['Modulreihen untereinander']);
    expect(rows.kwh / rows.openKwh).toBeGreaterThan(0.97);
    expect(rows.kwh / rows.openKwh).toBeLessThan(0.999);
    const parapet = yieldOf(house(racked('south', 0)));
    expect(parapet.losses.map((loss) => loss.name)).toContain('Dachrand (Attika)');
  });

  it('sees the higher part of the house next to a single-storey part', () => {
    const wide = [{ x: 0, y: 0 }, { x: 1800, y: 0 }, { x: 1800, y: 900 }, { x: 0, y: 900 }];
    const annex = { ...FLAT, id: 'annex', at: { x: 1500, y: 450 } };
    const room = { id: 'r', name: 'Anbau', polygon: [{ x: 1212, y: 12 }, { x: 1788, y: 12 }, { x: 1788, y: 888 }, { x: 1212, y: 888 }] };
    const ground = floorWith(wide, { rooms: [room as Floor['rooms'][number]], annexRoofs: [annex] });
    const upper = { ...floorWith(HOUSE), id: 'upper', elevation: 280 };
    const project: Project = { ...createEmptyProject(), floors: [ground, upper] };
    const site = annexRoofSite(ground, upper, annexParts(ground, upper)[0]!, annex);
    const share = (rotation: number) => {
      const result = roofYield(turned(project, rotation), ground, annex, site)!;
      return result.kwh / result.openKwh;
    };
    const result = roofYield(project, ground, annex, site)!;
    expect(result.losses[0]!.name).toBe('Eigene Hausteile');
    expect(result.kwh / result.openKwh).toBeLessThan(0.9);
    // The higher house stands left of the annex: with north on the left it takes least, with south on the left most
    expect(share(270)).toBeGreaterThan(share(0));
    expect(share(90)).toBeLessThan(share(0));
  });

  it('calculates the sample house quickly', () => {
    const project = createSampleProject();
    const floor = project.floors.find((item) => item.roof)!;
    const roof: Roof = { ...floor.roof!, solar: { ...DEFAULT_SOLAR, faces: ['a', 'b'] } };
    const before = performance.now();
    const result = roofYield(project, floor, roof)!;
    expect(performance.now() - before).toBeLessThan(5000);
    expect(result.kwh).toBeGreaterThan(0);
    expect(result.kwh).toBeLessThanOrEqual(result.openKwh);
    expect(roofYield(project, floor, floor.roof!.solar ? { ...floor.roof!, solar: { ...roof.solar!, margin: 200000 } } : floor.roof!)).toBeNull();
  });
});
