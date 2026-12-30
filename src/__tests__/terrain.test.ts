import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseProject, parseProjectWithReport, serializeProject } from '../io/projectJson';
import { createEmptyProject } from '../model/factory';
import { movePlot } from '../model/parcels';
import {
  addTerrainPoint,
  createTerrainPoint,
  deleteTerrainPoints,
  raiseHouse,
  rotatePlan,
  setTerrain,
  updateTerrainPoints,
} from '../model/projectCommands';
import { createSampleProject } from '../model/sampleProject';
import { contourStep, delaunay, formatTerrainHeight, groundHeightAt, hasTerrain, terrainContours, terrainSurface } from '../model/terrain';
import { MODEL_VERSION, type Project, type Terrain, type TerrainPoint, type Vec2 } from '../model/types';
import { drapeGeometry, gridLines, groundGeometry, groundLattice, groundTiles, plinthGeometry, projectOnGround, sceneGround } from '../viewer3d/terrainScene';
import { buildWorld, worldGround } from '../viewer3d/walk/physics';
import { isHouseObject } from '../model/housePlacement';

const point = (id: string, x: number, y: number, height: number): TerrainPoint => ({ id, position: { x, y }, height });
const terrainOf = (...points: TerrainPoint[]): Terrain => ({ points });
const at = (terrain: Terrain, x: number, y: number) => groundHeightAt(terrain, { x, y });

/** An even slope: 1 m up every 10 m towards +y (plan cm), corners of a 20 m square. */
const SLOPE = terrainOf(point('a', 0, 0, 0), point('b', 2000, 0, 0), point('c', 0, 2000, 200), point('d', 2000, 2000, 200));

describe('terrain heights (format 12)', () => {
  it('is flat at ±0 without points, level at the height of a single point', () => {
    expect(groundHeightAt(undefined, { x: 5, y: 5 })).toBe(0);
    expect(hasTerrain(undefined)).toBe(false);
    expect(hasTerrain({ points: [] })).toBe(false);
    const one = terrainOf(point('a', 100, 100, -45));
    expect(at(one, -5000, 9000)).toBe(-45);
    expect(terrainSurface(one).sloped).toBe(false);
  });

  it('runs straight between two points and stays level across the line and beyond the ends', () => {
    const two = terrainOf(point('a', 0, 0, 0), point('b', 1000, 0, 100));
    expect(at(two, 500, 0)).toBeCloseTo(50);
    expect(at(two, 500, 777)).toBeCloseTo(50); // across: the same
    expect(at(two, -300, 0)).toBeCloseTo(0);
    expect(at(two, 1500, 0)).toBeCloseTo(100);
  });

  it('interpolates inside the triangle net and keeps the height of the nearest edge outside', () => {
    expect(at(SLOPE, 1000, 1000)).toBeCloseTo(100);
    expect(at(SLOPE, 300, 1500)).toBeCloseTo(150);
    expect(at(SLOPE, 1000, 5000)).toBeCloseTo(200); // beyond the upper edge: level
    expect(at(SLOPE, -4000, 500)).toBeCloseTo(50); // beside the net: height of the side edge there
    const surface = terrainSurface(SLOPE);
    expect(surface.sloped).toBe(true);
    expect([surface.minHeight, surface.maxHeight]).toEqual([0, 200]);
    expect(terrainSurface(SLOPE)).toBe(surface); // computed once per terrain
  });

  it('triangulates without slivers and averages points on the same spot', () => {
    const grid: Vec2[] = [];
    for (let x = 0; x < 5; x++) for (let y = 0; y < 4; y++) grid.push({ x: x * 100, y: y * 100 });
    const triangles = delaunay(grid);
    expect(triangles).toHaveLength(2 * 4 * 3); // a 5 × 4 grid has 4 × 3 cells of two triangles
    expect(delaunay([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }])).toEqual([]); // all on one line
    const twice = terrainOf(point('a', 0, 0, 10), point('b', 0.2, 0, 30));
    expect(at(twice, 0, 0)).toBeCloseTo(20);
  });

  it('draws contour lines every 50 cm (every whole meter marked) along the slope', () => {
    expect(contourStep(terrainSurface(SLOPE))).toBe(50);
    const lines = terrainContours(SLOPE);
    const heights = [...new Set(lines.map((segment) => segment.height))].sort((a, b) => a - b);
    expect(heights).toEqual([0, 50, 100, 150]); // the top (2 m) is the level ground beyond the last points
    // The 1 m line runs across the slope at y = 10 m
    const meter = lines.filter((segment) => segment.height === 100);
    expect(meter.every((segment) => segment.major)).toBe(true);
    for (const segment of meter) {
      if (segment.a.x > 0 && segment.a.x < 2000) expect(segment.a.y).toBeCloseTo(1000, 0);
    }
    expect(lines.some((segment) => segment.height === 50 && segment.major)).toBe(false);
    expect(terrainContours(terrainOf(point('a', 0, 0, 30)))).toEqual([]);
    expect(contourStep(terrainSurface(terrainOf(point('a', 0, 0, 0), point('b', 5000, 0, 1500))))).toBe(100);
  });

  it('writes heights like on a site plan', () => {
    expect(formatTerrainHeight(120)).toBe('+1,20 m');
    expect(formatTerrainHeight(-45)).toBe('−0,45 m');
    expect(formatTerrainHeight(0.2)).toBe('±0,00 m');
  });
});

describe('terrain in the file and in commands', () => {
  const withTerrain = (project: Project, terrain: Terrain | undefined) => setTerrain(project, terrain, 'test').apply(project);

  it('opens files of format 11 with flat ground and keeps the terrain when saving', () => {
    const empty = createEmptyProject();
    const old = JSON.parse(serializeProject(empty)) as Record<string, unknown>;
    old.version = 11;
    const opened = parseProject(JSON.stringify(old));
    expect(opened.version).toBe(MODEL_VERSION);
    expect(MODEL_VERSION).toBeGreaterThanOrEqual(12);
    expect(opened.site.terrain).toBeUndefined();
    const saved = withTerrain(empty, SLOPE);
    const again = parseProject(serializeProject(saved));
    expect(again.site.terrain?.points.map((p) => [p.position.x, p.position.y, p.height])).toEqual(SLOPE.points.map((p) => [p.position.x, p.position.y, p.height]));
  });

  it('skips unusable height points with a note and limits heights to ±50 m', () => {
    const data = JSON.parse(serializeProject(createEmptyProject())) as { site: Record<string, unknown> };
    data.site.terrain = { points: [{ position: { x: 1, y: 2 }, height: 99999 }, { position: { x: 1 }, height: 3 }, { height: 4 }] };
    const { project, warnings } = parseProjectWithReport(JSON.stringify(data));
    expect(project.site.terrain?.points).toHaveLength(1);
    expect(project.site.terrain?.points[0]?.height).toBe(5000);
    expect(project.site.terrain?.points[0]?.id).toBeTruthy();
    expect(warnings.some((warning) => warning.includes('Höhenpunkt'))).toBe(true);
  });

  it('sets, changes, moves and deletes height points as undoable steps', () => {
    const empty = createEmptyProject();
    const created = createTerrainPoint({ x: 10, y: 20 }, -33.4);
    expect(created.height).toBe(-33);
    const add = addTerrainPoint(empty, created);
    const one = add.apply(empty);
    expect(one.site.terrain?.points).toEqual([created]);
    expect(add.revert(one).site.terrain).toBeUndefined();
    const change = updateTerrainPoints(one, new Map([[created.id, { height: 80, position: { x: 50, y: 60 } }]]), 'Höhe ändern');
    const changed = change.apply(one);
    expect(changed.site.terrain?.points[0]).toMatchObject({ height: 80, position: { x: 50, y: 60 } });
    expect(change.revert(changed).site.terrain?.points[0]).toEqual(created);
    // The last point gone: flat ground again, no empty terrain left in the file
    expect(deleteTerrainPoints(changed, [created.id]).apply(changed).site.terrain).toBeUndefined();
  });

  it('raises the house by moving every height point down', () => {
    const project = withTerrain(createEmptyProject(), SLOPE);
    const raised = raiseHouse(project, 40).apply(project);
    expect(raised.site.terrain?.points.map((p) => p.height)).toEqual([-40, -40, 160, 160]);
  });

  it('keeps the ground with the plot: moving the plot moves it, turning the plan does not', () => {
    const base = createSampleProject();
    const plot = {
      ...base.site,
      parcels: [{ id: 'p', main: true, label: 'Flurstück 1', polygon: [{ x: -500, y: -500 }, { x: 2000, y: -500 }, { x: 2000, y: 1500 }, { x: -500, y: 1500 }] }],
    };
    const project = withTerrain({ ...base, site: plot }, SLOPE);
    const moved = movePlot(project, { x: 100, y: 0 }, 0).apply(project);
    expect(moved.site.terrain?.points[0]?.position).toEqual({ x: 100, y: 0 });
    const turned = rotatePlan(project, 90).apply(project);
    expect(turned.site.terrain).toBe(project.site.terrain);
  });
});

describe('terrain in 3D', () => {
  const house = createSampleProject();
  const sample: Project = { ...house, site: { ...house.site, terrain: undefined } };
  // Sample house: walls from (0, 0) to (1500, 1000); the ground rises 2 m from front to back, 20 cm below ±0 in the middle
  const terrain = terrainOf(point('a', -800, -800, -160), point('b', 2300, -800, -160), point('c', -800, 1800, 140), point('d', 2300, 1800, 140));
  const project: Project = { ...sample, site: { ...sample.site, terrain } };

  it('is flat (no special ground) without terrain or with all points at ±0', () => {
    expect(sceneGround(sample)).toBeNull();
    expect(sceneGround({ ...sample, site: { ...sample.site, terrain: terrainOf(point('a', 0, 0, 0)) } })).toBeNull();
    expect(projectOnGround(sample)).toBe(sample);
  });

  it('keeps the ground below the floors inside the house and follows the slope outside', () => {
    const ground = sceneGround(project)!;
    expect(ground).not.toBeNull();
    // Back of the house: the slope is above ±0, but inside the rooms the ground stays under the floor
    expect(ground.terrainAt({ x: 750, y: 950 })).toBeGreaterThan(0);
    expect(ground.heightAt({ x: 750, y: 950 })).toBeLessThanOrEqual(-3);
    expect(ground.heightAt({ x: 750, y: 1300 })).toBeCloseTo(ground.terrainAt({ x: 750, y: 1300 }));
    expect(sceneGround(project)).toBe(ground);
  });

  it('builds the ground mesh fine near the house and wide to the edge, with heights from the terrain', () => {
    const ground = sceneGround(project)!;
    const geometry = groundGeometry(groundLattice(ground, { minX: -1800, minY: -1800, maxX: 3300, maxY: 2800 }));
    const position = geometry.getAttribute('position');
    let maxY = -Infinity;
    let minX = Infinity;
    for (let i = 0; i < position.count; i++) {
      maxY = Math.max(maxY, position.getY(i));
      minX = Math.min(minX, position.getX(i));
    }
    expect(maxY).toBeCloseTo((140 - 3) / 100, 2);
    expect(minX).toBeCloseTo(-200, 0); // the ground reaches 200 m out, like the flat plane
    expect(position.count).toBeLessThan(200_000);
    const lines = gridLines(0, 1000, 400, 600, 50, 20, 20000);
    expect(lines[0]).toBe(-20000);
    expect(lines[lines.length - 1]).toBe(20000);
    expect(lines).toContain(420);
    expect(lines.filter((x) => x >= 0 && x <= 1000).length).toBeGreaterThan(20);
  });

  it('splits the ground into parts that together are the same ground and know where they lie', () => {
    const geometry = groundGeometry(groundLattice(sceneGround(project)!, { minX: -1800, minY: -1800, maxX: 3300, maxY: 2800 }));
    const parts = groundTiles(geometry);
    expect(parts.length).toBeGreaterThan(30);
    const triangles = (list: THREE.BufferGeometry[]) => new Set(list.flatMap((part) => {
      const index = part.getIndex()!.array;
      return Array.from({ length: index.length / 3 }, (_, i) => index.slice(3 * i, 3 * i + 3).join());
    }));
    const all = triangles([geometry]);
    expect(triangles(parts)).toEqual(all);
    expect(parts.reduce((sum, part) => sum + part.getIndex()!.count / 3, 0)).toBe(all.size);
    const point = new THREE.Vector3();
    for (const part of parts) {
      // Shared corners take no memory of their own
      expect(part.getAttribute('position')).toBe(geometry.getAttribute('position'));
      expect(part.getIndex()!.count / 3).toBeLessThan(all.size / 15);
      const index = part.getIndex()!;
      for (let i = 0; i < index.count; i += 50) {
        point.fromBufferAttribute(part.getAttribute('position'), index.getX(i));
        expect(part.boundingBox!.containsPoint(point)).toBe(true);
        expect(part.boundingSphere!.distanceToPoint(point)).toBeLessThan(1e-3);
      }
    }
  });

  it('lays flat things onto the slope and builds a plinth where the ground falls below the floor', () => {
    const ground = sceneGround(project)!;
    const grid = groundLattice(ground, { minX: -1800, minY: -1800, maxX: 3300, maxY: 2800 });
    const flat = new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2).translate(7.5, 0, 20);
    const draped = drapeGeometry(flat, grid, 0);
    const position = draped.getAttribute('position');
    expect(position.count).toBeGreaterThan(6 * 10);
    for (let i = 0; i < position.count; i += 7) {
      const expected = grid.heightAt({ x: position.getX(i) * 100, y: position.getZ(i) * 100 }) / 100;
      expect(position.getY(i)).toBeCloseTo(expected, 5);
    }
    const plinth = plinthGeometry(ground.footprints.find(({ floor }) => floor.elevation === 0)!, ground);
    expect(plinth).not.toBeNull();
    const ys = Array.from({ length: plinth!.getAttribute('position').count }, (_, i) => plinth!.getAttribute('position').getY(i));
    expect(Math.max(...ys)).toBeCloseTo(0);
    // Down to the ground at the low front of the house (about −0.68 m there) and 30 cm into it
    expect(Math.min(...ys)).toBeCloseTo(-0.68 - 0.3, 1);
  });

  it('puts garden furniture on the slope and leaves furniture in the house where it is', () => {
    const lifted = projectOnGround(project);
    const floor = lifted.floors.find((f) => f.elevation === 0)!;
    const original = project.floors.find((f) => f.id === floor.id)!;
    const garden = original.objects.filter((object) => !isHouseObject(original, object));
    const inside = original.objects.filter((object) => isHouseObject(original, object));
    expect(garden.length).toBeGreaterThan(0);
    const movedGarden = garden.filter((object) => floor.objects.find((o) => o.id === object.id)!.elevation !== object.elevation);
    expect(movedGarden.length).toBeGreaterThan(0);
    for (const object of inside) expect(floor.objects.find((o) => o.id === object.id)).toBe(object);
    expect(projectOnGround(project)).toBe(lifted);
  });

  it('lets the walk follow the slope outside and the floors inside', () => {
    const world = buildWorld(project);
    const ground = worldGround(world);
    const outside = { x: 7.5, y: -5 };
    expect(ground(outside, -2)).toBeCloseTo(sceneGround(project)!.heightAt({ x: 750, y: -500 }) / 100, 5);
    expect(ground({ x: 7.5, y: 9.5 }, 0)).toBeCloseTo(0); // in a room: its floor
  });
});
