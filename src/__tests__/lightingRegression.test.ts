import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { createPlacedObject } from '../catalog/placement';
import { createEmptyProject, createWall, createOpening } from '../model/factory';
import { buildSite } from '../viewer3d/siteBuilder';
import type { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { bakeLight } from '../viewer3d/roomLight';
import { floorContact } from '../viewer3d/floorContact';
import { softSpotShadows } from '../viewer3d/softShadows';
import { createGradedOutputPass, protectBloom } from '../viewer3d/postProcessing';
import { MirrorReflections, createReflector } from '../viewer3d/mirrors';
import { windowReflections } from '../viewer3d/windowReflections';

const polygon = [
  { x: 0, y: 0 },
  { x: 500, y: 0 },
  { x: 500, y: 300 },
  { x: 400, y: 400 },
  { x: 0, y: 400 },
];
const floor = { ...createEmptyProject().floors[0]!, rooms: [{ id: 'a', name: 'test', polygon }] };
const fixture = (id: string) => createPlacedObject(findCatalogItem(id), { x: 250, y: 200 });
describe('rotation and shadow regressions', () => {
  it.each(['terrace', 'sidewalk'] as const)(
    'gives every %s side a non-collapsed tangent frame including diagonal and north/south edges',
    (kind) => {
      const m = new THREE.MeshStandardMaterial();
      const site = buildSite(
        { areas: [{ id: 'area', kind, polygon }] },
        { get: () => m } as unknown as SurfaceMaterials,
        { water: m, shore: m },
        new Set(),
        m,
      );
      const geo = (site.children[0] as THREE.Mesh).geometry;
      const pos = geo.getAttribute('position'),
        uv = geo.getAttribute('uv');
      for (let i = 0; i < pos.count; i += 3) {
        const u = (j: number) => new THREE.Vector2(uv.getX(i + j), uv.getY(i + j));
        const p = (j: number) => new THREE.Vector3().fromBufferAttribute(pos, i + j);
        const world = p(1)
          .sub(p(0))
          .cross(p(2).sub(p(0)))
          .length();
        const area = Math.abs(
          u(1)
            .sub(u(0))
            .cross(u(2).sub(u(0))),
        );
        expect(area).toBeCloseTo(world, 4);
      }
      geo.dispose();
      m.dispose();
    },
  );
  it('guards HDR values before the bloom pyramid and the final tone mapping', () => {
    const bloom = new UnrealBloomPass(new THREE.Vector2(32, 32), 0.2, 0.3, 4);
    protectBloom(bloom);
    const output = createGradedOutputPass();
    for (const source of [bloom.materialHighPassFilter.fragmentShader, output.material.fragmentShader]) {
      expect(source).toContain('finiteColor(texture2D( tDiffuse, vUv ))');
      expect(source).toContain('65504.');
    }
    expect(output.material.fragmentShader.indexOf('precision highp float;')).toBeLessThan(
      output.material.fragmentShader.indexOf('vec4 finiteColor'),
    );
    bloom.dispose();
    output.dispose();
  });
  it('keeps indirect light when shadow maps take over direct illumination, and rebakes on budget change', () => {
    const lamp = fixture('pendant-lamp');
    const f = { ...floor, objects: [lamp] };
    const base = bakeLight(f, 64);
    const shadow = bakeLight(f, 64, [lamp.id]);
    expect(base.direct[0]!.some((n, i) => i % 4 === 3 && n > 0)).toBe(true);
    expect(shadow.direct.every((p) => p.every((n, i) => i % 4 !== 3 || n === 0))).toBe(true);
    expect(shadow.pixels).toEqual(base.pixels);
    expect(shadow.direction).toEqual(base.direction);
    expect(bakeLight(f, 64, [lamp.id])).toBe(shadow);
    expect(bakeLight(f, 64).direct[0]).toEqual(base.direct[0]);
  });
  it('casts round, fading stool contact shadows without a rectangular footprint or floating imprint', () => {
    const stool = fixture('bar-stool');
    const area = new THREE.Vector4(0, 0, 0.2, 0.2);
    const f = { ...floor, objects: [stool] };
    const data = floorContact(f, area, 500);
    const at = (x: number, y: number) => data[(y + 200) * 500 + 250 + x]!;
    expect(at(0, 0)).toBeGreaterThan(165);
    expect(at(17, 0)).toBeGreaterThan(at(17, 17));
    expect(at(22, 0)).toBeGreaterThan(at(38, 0));
    expect(floorContact(f, area, 500)).toBe(data);
    expect(floorContact({ ...f, objects: [{ ...stool, elevation: 140 }] }, area, 500).some(Boolean)).toBe(false);
  });
  it('patches the actual Three spot comparison and preserves the sun shadow path', () => {
    const source = softSpotShadows(THREE.ShaderLib.standard.fragmentShader);
    expect(source).toContain('hpSpotShadow( spotShadowMap[');
    expect(source).toContain('getShadow( directionalShadowMap[');
  });
  it('shares each glazing pass across panes on a wall and keeps its budget apart from the mirrors', () => {
    const wall = createWall({ x: 0, y: 0 }, { x: 500, y: 0 });
    const openings = [120, 360].map((x) => createOpening('window', wall.id, x, { width: 120, height: 130, sillHeight: 90 }));
    const scene = windowReflections({ ...floor, walls: [wall], openings });
    const camera = new THREE.PerspectiveCamera(68, 1, 0.04, 100);
    camera.position.set(2.4, 1.55, 3);
    const mirrors = new MirrorReflections();
    const options = { width: 400, height: 400, count: 1, scale: 0.5, glazing: 1 };
    mirrors.collect(scene);
    mirrors.update(camera, options);
    expect(mirrors.active).toHaveLength(1);
    expect(mirrors.active[0]!.geometry.index?.count).toBe(12);
    const mirror = createReflector({ x: 240, y: 100, z: 155, h: 70, w: 70, shape: 'rect' });
    scene.add(mirror);
    mirrors.collect(scene);
    mirrors.update(camera, options);
    expect(mirrors.active).toHaveLength(2);
    expect(mirrors.active).toContain(mirror);
    const barrier = new THREE.Mesh(new THREE.BoxGeometry(6, 4, 0.2), new THREE.MeshBasicMaterial());
    barrier.name = 'walls';
    barrier.position.set(2.4, 1.5, 2);
    scene.add(barrier);
    mirrors.collect(scene);
    mirrors.update(camera, options);
    expect(mirrors.active).toHaveLength(0);
    mirrors.release(scene);
  });
});
