import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { createPlacedObject } from '../catalog/placement';
import { createEmptyProject, createSampleFloor } from '../model/factory';
import { createSiteArea } from '../model/projectCommands';
import type { Project } from '../model/types';
import { snapshot } from '../viewer3d/architecturePhoto';
import { FurnitureLibrary, OBJECT_IDS } from '../viewer3d/furniture';
import { GardenCover } from '../viewer3d/gardenCover';
import { gardenSurface, surfaceHeight } from '../viewer3d/gardenSurface';
import { hedgeGeometry } from '../viewer3d/hedge';
import { buildSite } from '../viewer3d/siteBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { GROUND_EXTENT } from '../viewer3d/terrainScene';
import { TextureCache } from '../viewer3d/textureCache';

const square = (x: number, y: number, w: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + w },
  { x, y: y + w },
];

function plot() {
  const project = createEmptyProject();
  const areas = [
    createSiteArea('lawn', square(-500, -500, 1400)),
    createSiteArea('gravel', square(0, 0, 300)),
    createSiteArea('bed', square(100, 100, 80)),
    createSiteArea('paving', square(0, 100, 90)),
    createSiteArea('water', square(-700, -700, 150)),
    createSiteArea('terrace', square(330, 0, 180)),
    createSiteArea('road', square(-90, -90, 400)),
  ];
  const site = { areas };
  const blank = new THREE.MeshBasicMaterial();
  const surfaces = new SurfaceMaterials(new TextureCache());
  return { project: { ...project, site }, meshes: buildSite(site, surfaces, blank, new Set(), blank) };
}

describe('garden visit', () => {
  it('covers both sizes of hedge on the sides and top, regardless of scale', () => {
    for (const id of ['hedge', 'hedge-low']) {
      const item = findCatalogItem(id);
      const basic = hedgeGeometry(item, { x: 1, y: 1, z: 1 }, id === 'hedge-low', false);
      const long = hedgeGeometry(item, { x: 4, y: 0.8, z: 1.2 }, id === 'hedge-low', false);
      const shoots = long.spray.getAttribute('position');
      expect(shoots.count).toBeGreaterThan(basic.spray.getAttribute('position').count);
      expect(shoots.array.every(Number.isFinite)).toBe(true);
      long.spray.computeBoundingBox();
      const bounds = long.spray.boundingBox!;
      expect(bounds.max.x * 2).toBeCloseTo(item.width / 100, 1);
      expect(bounds.max.y).toBeGreaterThan((item.height / 100) * 0.92);
      expect(bounds.min.y).toBeLessThan(0.05);
      expect(bounds.max.z).toBeGreaterThan(item.depth / 210);
      expect(bounds.min.z).toBeLessThan(-item.depth / 210);
      const huge = hedgeGeometry(item, { x: 200, y: 1, z: 1 }, id === 'hedge-low', true);
      expect(huge.spray.index!.count / 3).toBeLessThan(50000);
    }
  });

  it('shares opaque canopy and cutout branches between repeated objects only in visits', () => {
    const lib = new FurnitureLibrary();
    const plants = [0, 200].map((x) => createPlacedObject(findCatalogItem('hedge'), { x, y: 0 }));
    const build = () =>
      lib.build(plants, new Set()).children as THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
    const before = build().map((m) => m.geometry.getAttribute('position').count);
    lib.configure({ mode: 'realistic', detailed: false, textureSize: 256, finishSize: 512 });
    const [core, shoots] = build();
    expect(core!.count).toBe(2);
    expect(core!.castShadow).toBe(true);
    expect(shoots!.material.alphaTest).toBeGreaterThan(0);
    expect(shoots!.material.transparent).toBe(false);
    expect(shoots!.userData[OBJECT_IDS]).toEqual(plants.map((p) => p.id));
    const disposed = vi.fn();
    shoots!.material.map!.addEventListener('dispose', disposed);
    lib.configure({ mode: 'planning', detailed: false, textureSize: 256 });
    expect(disposed).toHaveBeenCalledOnce();
    expect(build().map((m) => m.geometry.getAttribute('position').count)).toEqual(before);
    lib.dispose();
  });

  it('keeps the grass pattern continuous across drawn lawns in a visit', () => {
    const surfaces = new SurfaceMaterials(new TextureCache());
    vi.spyOn(surfaces, 'visiting', 'get').mockReturnValue(true);
    const blank = new THREE.MeshBasicMaterial();
    const area = createSiteArea('lawn', square(-250, 40, 300));
    const site = buildSite({ areas: [area] }, surfaces, blank, new Set(), blank);
    const lawn = site.getObjectByName('site:' + area.id) as THREE.Mesh;
    const pos = lawn.geometry.getAttribute('position');
    const uv = lawn.geometry.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      expect(uv.getX(i)).toBeCloseTo(GROUND_EXTENT / 2 + pos.getX(i));
      expect(uv.getY(i)).toBeCloseTo(GROUND_EXTENT / 2 - pos.getZ(i));
    }
    surfaces.dispose();
  });

  it('respects overlapping polygons, the low road, pavement, raised decks and water', () => {
    const { project, meshes } = plot();
    const sample = gardenSurface(project, meshes)(-7, -7, 13);
    expect(sample(0.5, 0.5, 3, true)).toBeUndefined();
    expect(sample(0.5, 0.5, 3, false)?.bed).toBe(false);
    expect(sample(1.3, 1.3, 3, false)?.bed).toBe(true);
    expect(sample(0.6, 1.5, 3, false)).toBeUndefined();
    expect(sample(-6.1, -6.1, 3, true)).toBeUndefined();
    expect(sample(4, 0.6, 3, true)).toBeUndefined();
    expect(sample(-1, 0, 3, true)?.y).toBeCloseTo(-0.02);
    expect(sample(2.99, 0.5, 3, false)).toBeUndefined();
  });

  it('keeps interiors, plot lines and aerial imagery free while honoring explicit garden areas', () => {
    const { project, meshes } = plot();
    const [nw, ne, se, sw] = square(-1400, -1400, 1200);
    const home: Project = {
      ...project,
      floors: [createSampleFloor(project.floors[0]!)],
      site: { ...project.site, parcels: [{ id: 'lot', label: 'Haus', main: true, polygon: square(-600, -600, 2300) }] },
    };
    const sample = gardenSurface(home, meshes, undefined, { nw: nw!, ne: ne!, se: se!, sw: sw! })(-20, -20, 40);
    expect(sample(1, 1, 0, false)).toBeUndefined();
    expect(sample(8, 2, 0, true)).toBeUndefined();
    expect(sample(-6, 1, 0, true)).toBeUndefined();
    expect(sample(-8, -8, 0, true)).toBeUndefined();
    expect(sample(-4, -4, 0, true)?.y).toBeCloseTo(-0.02);
    expect(sample(-9, 0, 0, true)?.y).toBeCloseTo(-0.03);
  });

  it('plants on rendered triangles on a slope with either kind of index', () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 1, -1, -1, 2, 1, 1, 4, 1], 3));
    geo.setIndex([0, 2, 1, 2, 3, 1]);
    for (const g of [geo, geo.toNonIndexed()]) {
      const sample = surfaceHeight(g);
      expect(sample(-0.5, -0.5)).toBeCloseTo(0.75);
      expect(sample(0.5, 0.5)).toBeCloseTo(2.75);
      expect(sample(0, 0)).toBeCloseTo(1.5);
      expect(sample(-3, 0)).toBeNaN();
    }
  });

  it('bakes nearby blades and stones into coloured meshes per patch in the photo snapshot', () => {
    const { project, meshes } = plot();
    const cover = new GardenCover();
    cover.configure(project, meshes, undefined, 'low');
    const scene = new THREE.Scene(),
      camera = new THREE.PerspectiveCamera();
    scene.add(cover.root);
    camera.position.set(1, 1.6, 1);
    cover.update(camera.position);
    const still = snapshot(scene, camera);
    expect(still.children.length).toBeLessThanOrEqual(cover.root.children.length);
    for (const name of ['garden-stones', 'garden-turf']) {
      const part = still.getObjectByName(name) as THREE.Mesh;
      expect(part).toBeInstanceOf(THREE.Mesh);
      expect(part).not.toBeInstanceOf(THREE.InstancedMesh);
      expect(part.geometry.getAttribute('position').count).toBeGreaterThan(30);
      expect(part.geometry.getAttribute('color').array.some((n) => n > 0)).toBe(true);
    }
    cover.dispose();
  });

  it('streams a bounded set of fixed patches without replanting on turns or leaking on departure', () => {
    const { project, meshes } = plot();
    const cover = new GardenCover();
    cover.configure(project, meshes, undefined, 'low');
    const eye = new THREE.Vector3(1, 1.6, 1);
    cover.update(eye);
    const first = cover.root.getObjectByName('garden-turf') as THREE.InstancedMesh;
    const stones = cover.root.getObjectByName('garden-stones') as THREE.InstancedMesh;
    expect(first.count).toBeGreaterThan(0);
    const coords = Array.from(stones.instanceMatrix.array);
    expect(coords.every(Number.isFinite)).toBe(true);
    const freed = vi.fn();
    first.addEventListener('dispose', freed);
    cover.update(eye.clone().addScalar(0.01));
    expect(cover.root.getObjectByName('garden-turf')).toBe(first);
    cover.update(new THREE.Vector3(26, 1.6, 21));
    expect(freed).toHaveBeenCalledOnce();
    expect(cover.root.children.length).toBeLessThan(40);
    cover.update(eye);
    const again = cover.root.getObjectByName('garden-stones') as THREE.InstancedMesh;
    expect(Array.from(again.instanceMatrix.array)).toEqual(coords);
    cover.update(new THREE.Vector3(0, 18, 0));
    expect(cover.root.children).toHaveLength(0);
    cover.dispose();
    cover.update(eye);
    expect(cover.root.children).toHaveLength(0);
  });
});
