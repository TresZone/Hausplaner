import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../model/factory';
import type { Project, SiteArea, SiteAreaKind, Vec2 } from '../model/types';
import type { Bounds } from '../utils/geometry';
import { AerialGround } from '../viewer3d/aerialGround';
import { surfaceHeight } from '../viewer3d/gardenSurface';
import { Horizon } from '../viewer3d/horizon';
import { buildSite } from '../viewer3d/siteBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { type DrawnGround, alongGround, groundGeometry, groundLattice, onDrawnGround, sceneGround } from '../viewer3d/terrainScene';
import { TextureCache } from '../viewer3d/textureCache';

/** An uneven, falling meadow as an official terrain model gives it: 1 m cells, bumps and a bank. */
const COLUMNS = 80;
const bumps = (x: number, y: number) =>
  Math.round(-18 * y + 45 * Math.sin(x * 1.6) * Math.cos(y * 1.4) - 60 * Math.min(1, Math.max(0, (y - 22) * 1.5)));
const meadow = (areas: SiteArea[] = []): Project => {
  const project = createEmptyProject();
  const heights = Array.from({ length: COLUMNS * COLUMNS }, (_, i) => bumps(i % COLUMNS, Math.floor(i / COLUMNS)));
  const grid = { origin: { x: -2000, y: -2000 }, angle: 17, step: 100, columns: COLUMNS, rows: COLUMNS, heights };
  return { ...project, site: { ...project.site, areas, terrain: { points: [], grid } } };
};
const REGION = { minX: -3000, minY: -3000, maxX: 7000, maxY: 7000 };

function drawn(project: Project): { ground: DrawnGround; under: (x: number, z: number) => number } {
  const ground = sceneGround(project)!;
  const lattice = groundLattice(ground, REGION);
  return { ground: onDrawnGround(ground, lattice), under: surfaceHeight(groundGeometry(lattice)) };
}

const ring = (...numbers: number[]): Vec2[] => Array.from({ length: numbers.length / 2 }, (_, i) => ({ x: numbers[2 * i]!, y: numbers[2 * i + 1]! }));
const area = (kind: SiteAreaKind, polygon: Vec2[], id: string = kind): SiteArea => ({ id, kind, polygon });
const surfaces = new SurfaceMaterials(new TextureCache(() => undefined));
const blank = new THREE.MeshBasicMaterial();
const plot = { boundary: blank, stone: blank, neighbour: blank };
const siteOf = (project: Project, ground: DrawnGround) => buildSite(project.site, surfaces, { water: blank, shore: blank }, new Set(), blank, plot, ground);

/** Smallest and largest distance (cm) of a surface above the drawn ground, all over its triangles. */
function gaps(geometry: THREE.BufferGeometry, under: (x: number, z: number) => number): [number, number] {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const [a, b, c, p] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let [low, high] = [Infinity, -Infinity];
  const count = index?.count ?? position.count;
  for (let i = 0; i < count; i += 3) {
    [a, b, c].forEach((corner, k) => corner.fromBufferAttribute(position, index ? index.getX(i + k) : i + k));
    for (const [u, v] of [[1 / 3, 1 / 3], [0.05, 0.05], [0.9, 0.05], [0.05, 0.9], [0.48, 0.48]] as const) {
      p.copy(a).multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v);
      const gap = (p.y - under(p.x, p.z)) * 100;
      low = Math.min(low, gap);
      high = Math.max(high, gap);
    }
  }
  return [low, high];
}

const mesh = (group: THREE.Object3D, name: string) => (group.getObjectByName(name) as THREE.Mesh).geometry;

describe('garden areas on uneven ground', () => {
  const street = ring(-1800, 1500, 5500, 2100, 5400, 2800, -1900, 2200);
  const drive = ring(500, 300, 1300, 250, 1700, 1900, 200, 1750);

  it('no lawn comes through streets and paving', () => {
    const project = meadow([area('paving', drive), area('road', street)]);
    const { ground, under } = drawn(project);
    const site = siteOf(project, ground);
    for (const [id, lift] of [['paving', 4], ['road', 3]] as const) {
      const [low, high] = gaps(mesh(site, `site:${id}`), under);
      expect(low).toBeCloseTo(lift, 1);
      expect(high).toBeCloseTo(lift, 1);
    }
  });

  it('keeps the whole surface and closes it without gaps', () => {
    const project = meadow([area('paving', drive)]);
    const geometry = mesh(siteOf(project, drawn(project).ground), 'site:paving');
    const position = geometry.getAttribute('position');
    const index = geometry.getIndex()!;
    const uses = new Map<string, number>();
    let size = 0;
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => index.getX(i + k)) as [number, number, number];
      const cross = (position.getZ(b) - position.getZ(a)) * (position.getX(c) - position.getX(a)) - (position.getX(b) - position.getX(a)) * (position.getZ(c) - position.getZ(a));
      expect(cross).toBeGreaterThanOrEqual(-1e-6); // all facing up
      size += cross / 2;
      for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
        const edge = p < q ? `${p},${q}` : `${q},${p}`;
        uses.set(edge, (uses.get(edge) ?? 0) + 1);
      }
    }
    const wanted = drive.reduce((sum, p, i) => sum + p.x * drive[(i + 1) % 4]!.y - drive[(i + 1) % 4]!.x * p.y, 0) / 2 / 10_000;
    expect(size).toBeCloseTo(Math.abs(wanted), 2);
    // Edges with only one triangle run along the outline: none inside
    const middle = (axis: 'x' | 'y', i: number, j: number) => ((axis === 'x' ? position.getX(i) + position.getX(j) : position.getZ(i) + position.getZ(j)) / 2) * 100;
    for (const [edge, count] of uses) {
      if (count > 1) continue;
      const [i, j] = edge.split(',').map(Number) as [number, number];
      const p = { x: middle('x', i, j), y: middle('y', i, j) };
      const distance = Math.min(...drive.map((a, k) => {
        const b = drive[(k + 1) % 4]!;
        return Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
      }));
      expect(distance).toBeLessThan(0.1);
    }
  });

  it('streets stay below paths and plot boundaries above both, however many areas there are', () => {
    const houses = Array.from({ length: 60 }, (_, i) => area('neighbour', ring(9000 + i, 0, 9100, 0, 9100, 100), `house${i}`));
    const base = meadow([area('paving', drive), ...houses, area('road', street), area('gravel', ring(0, 0, 100, 0, 0, 100))]);
    const parcels = [
      { id: 'own', main: true, label: '1', polygon: ring(0, 0, 3000, 0, 3000, 2500, 0, 2500) },
      { id: 'next', main: false, label: '2', polygon: ring(3000, 0, 5000, 0, 5000, 2500, 3000, 2500) },
    ];
    const project = { ...base, site: { ...base.site, parcels } };
    const { ground, under } = drawn(project);
    const site = siteOf(project, ground);
    const [path] = gaps(mesh(site, 'site:paving'), under);
    const [, street60] = gaps(mesh(site, 'site:road'), under);
    const [, gravel] = gaps(mesh(site, 'site:gravel'), under);
    expect(street60).toBeLessThan(path);
    for (const name of ['plot-boundary', 'plot-neighbours']) expect(gaps(mesh(site, name), under)[0]).toBeGreaterThan(gravel);
  });

  it('the aerial photo lies between the lawn and the streets', () => {
    const { ground, under } = drawn(meadow());
    const photo = new AerialGround();
    const corners = { nw: { x: -1500, y: -1500 }, ne: { x: 4500, y: -1200 }, se: { x: 4200, y: 4800 }, sw: { x: -1800, y: 4500 } };
    photo.update({ key: 'a', image: {} as CanvasImageSource, width: 1, height: 1 }, corners, 1, () => new THREE.Texture(), ground.grid);
    const [low, high] = gaps(photo.mesh.geometry, under);
    expect(low).toBeCloseTo(2, 1);
    expect(high).toBeCloseTo(2, 1);
  });

  it('a line over the ground bends at every edge of its triangles', () => {
    const { ground, under } = drawn(meadow());
    const points = alongGround({ x: 130, y: 90 }, { x: 2210, y: 1770 }, ground.grid);
    expect(points[0]).toEqual({ x: 130, y: 90 });
    expect(points[points.length - 1]!.x).toBeCloseTo(2210);
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1]!, points[i]!];
      const middle = (ground.heightAt(a) + ground.heightAt(b)) / 2;
      expect((under((a.x + b.x) / 200, (a.y + b.y) / 200) + 0.03) * 100).toBeCloseTo(middle, 1);
    }
  });
});

describe('hills at the horizon', () => {
  const bounds: Bounds = { minX: 0, minY: 0, maxX: 2000, maxY: 1600 };
  const ringOf = (project: Project | null) => {
    const scene = new THREE.Scene();
    const grid = project && drawn(project).ground.grid;
    const horizon = new Horizon();
    horizon.update(scene, bounds, true, 1, new THREE.Color(), grid);
    return { mesh: scene.getObjectByName('horizon') as THREE.Mesh, grid, horizon, scene };
  };

  it('stand in the ground all around, so no sky shows below them', () => {
    const { mesh, grid } = ringOf(meadow());
    const position = mesh.geometry.getAttribute('position');
    const foot = mesh.geometry.getAttribute('foot');
    let lowest = 0;
    for (let i = 0; i < position.count; i++) {
      const ground = grid!.heightAt({ x: (position.getX(i) + mesh.position.x) * 100, y: (position.getZ(i) + mesh.position.z) * 100 }) / 100;
      expect(foot.getX(i)).toBeCloseTo(ground, 4);
      lowest = Math.min(lowest, ground);
      // Lower edge below the ground, upper edge above the highest hill on it
      if (position.getY(i) < ground) expect(position.getY(i)).toBeLessThan(ground - 3);
      else expect(position.getY(i)).toBeGreaterThan(ground + 0.08 * 192);
    }
    expect(lowest).toBeLessThan(-8); // the old ring ended 3.8 m below the house
  });

  it('follow a changed terrain and are where they were on flat ground', () => {
    const { mesh, horizon, scene } = ringOf(meadow());
    horizon.update(scene, bounds, true, 1, new THREE.Color(), null);
    expect(Math.max(...(mesh.geometry.getAttribute('foot').array as Float32Array))).toBe(0);
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox!.min.y).toBeLessThan(-3);
    expect([mesh.position.x, mesh.position.y, mesh.position.z]).toEqual([10, 0, 8]);
  });
});
