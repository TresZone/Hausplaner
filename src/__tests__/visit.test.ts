import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { findCatalogItem } from '../catalog/catalog';
import { C, partFinish } from '../catalog/parts';
import { visitParts } from '../viewer3d/appliances';
import { EditorStore } from '../editor2d/editorState';
import { createEmptyProject, createWall, createOpening } from '../model/factory';
import { bakeLight, RoomLight } from '../viewer3d/roomLight';
import { applianceReflection, MirrorReflections } from '../viewer3d/mirrors';
import { trimGeometry } from '../viewer3d/trim';
import { TextureCache } from '../viewer3d/textureCache';
import { finishMap, finishUrl } from '../viewer3d/interior';
import { snapshot, lightInterior } from '../viewer3d/architecturePhoto';

const wall = createWall({ x: 0, y: 0 }, { x: 800, y: 0 }, { height: 270, thickness: 20 });
const windowA = createOpening('window', wall.id, 200, { width: 120, height: 150, sillHeight: 85 });
const room = (x: number) => ({
  id: String(x),
  name: 'Test',
  polygon: [
    { x, y: 10 },
    { x: x + 380, y: 10 },
    { x: x + 380, y: 390 },
    { x, y: 390 },
  ],
});
const floor = { ...createEmptyProject().floors[0]!, rooms: [room(10), room(410)], walls: [wall], openings: [windowA] };
const look = finishMap('fabric', '#123456')!;
describe('Hausbesichtigung', () => {
  it('uses opaque enamel and separate glazing only on the visit mesh', () => {
    for (const id of ['tall-oven', 'stove', 'kitchen-row']) {
      const item = findCatalogItem(id);
      const before = structuredClone(item.parts);
      const parts = visitParts(item);
      expect(parts.filter((p) => p.color === C.darkGlass)).toHaveLength(0);
      expect(parts.some((p) => partFinish(p) === 'screen' && p.w === 44)).toBe(true);
      expect(item.parts).toEqual(before);
      expect(item.parts.some((p) => p.color === C.darkGlass)).toBe(true);
    }
    const island = findCatalogItem('kitchen-island');
    expect(visitParts(island)).toBe(island.parts);
  });
  it('shares one reflection for stacked oven doors and skips the pass on mobile', () => {
    const oven = applianceReflection(findCatalogItem('tall-oven'))!;
    expect(oven.geometry.index?.count).toBe(12);
    expect(applianceReflection(findCatalogItem('kitchen-island'))).toBeUndefined();
    const scene = new THREE.Scene();
    scene.add(oven);
    const mirrors = new MirrorReflections();
    mirrors.collect(scene);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 1.4, 2);
    const settings = { count: 1, scale: 0.5, width: 800, height: 600 };
    mirrors.update(camera, { ...settings, appliances: true });
    expect(mirrors.active).toEqual([oven]);
    mirrors.update(camera, settings);
    expect(mirrors.active).toEqual([]);
    mirrors.release(scene);
    oven.geometry.dispose();
  });
  it('draws the reflection in an oven with the pixels of the picture, so a light strip has no steps', () => {
    const oven = applianceReflection(findCatalogItem('stove'))!, fridge = applianceReflection(findCatalogItem('fridge'))!;
    const sizes = [oven, fridge].map((surface) => {
      const mirrors = new MirrorReflections(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
      scene.add(surface);
      mirrors.collect(scene);
      camera.position.set(0, surface.position.y, 2);
      mirrors.update(camera, { count: 1, scale: 0.6, width: 1600, height: 900, appliances: true });
      return surface.getRenderTarget().width;
    });
    expect(sizes).toEqual([1600, 576]);
  });
  it('keeps the glow of a bulb without occluding its own light in the photo', () => {
    const source = new THREE.Scene();
    const material = new THREE.MeshStandardMaterial({ emissiveIntensity: 6 });
    material.userData.glow = true;
    source.add(new THREE.Mesh(new THREE.SphereGeometry(), material));
    const still = snapshot(source, new THREE.PerspectiveCamera());
    expect((still.children[0] as THREE.Mesh).material).toMatchObject({ castShadow: false, emissiveIntensity: 1.65 });
    expect(material.emissiveIntensity).toBe(6);
    expect(material).not.toHaveProperty('castShadow');
  });
  it('restores split view after a whole-house visit', () => {
    const editor = new EditorStore('eg', { renderMode: 'planning', renderQuality: 'medium' });
    editor.showView('3d');
    expect(editor.get()).toMatchObject({ wholeHouse: true, renderMode: 'realistic' });
    editor.set({ ultra: true, renderQuality: 'high' });
    editor.showView('split');
    expect(editor.get()).toMatchObject({
      wholeHouse: false,
      renderMode: 'planning',
      renderQuality: 'medium',
      ultra: false,
    });
  });
  it('uses the room beside each window and reuses an unchanged floor', () => {
    const field = bakeLight(floor, 64);
    const red = (x: number, y: number) =>
      field.pixels[
        4 * (64 * Math.floor((y - field.area.y) * field.area.w * 64) + Math.floor((x - field.area.x) * field.area.z * 64))
      ]!;
    const index = (x: number) => 4 * (32 * 64 + Math.floor((x - field.area.x) * field.area.z * 64));
    expect(field.direction[index(1)]).toBeGreaterThan(128);
    expect(field.direction[index(3)]).toBeLessThan(128);
    expect(field.direction[index(2) + 1]).toBeLessThan(128);
    expect(red(2, 0.35)).toBeGreaterThan(red(2, 3));
    expect(red(6, 0.35)).toBe(0);
    expect(bakeLight(floor, 64)).toBe(field);
    expect(bakeLight({ ...floor, openings: [] }, 64).pixels.every((v, i) => i % 4 !== 0 || v === 0)).toBe(true);
    expect(bakeLight(floor, 128).pixels.length).toBe(128 * 128 * 4);
  });
  it('restores the original shader when leaving realistic mode', () => {
    const light = new RoomLight();
    const m = new THREE.MeshStandardMaterial();
    const prior = m.onBeforeCompile;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), m);
    light.prepare([floor], 64);
    light.attach(mesh);
    const hook = m.onBeforeCompile;
    expect(hook).not.toBe(prior);
    light.attach(mesh);
    expect(m.onBeforeCompile).toBe(hook);
    light.dispose();
    expect(m.onBeforeCompile).toBe(prior);
  });
  it('leaves a gap between the skirting boards at the door', () => {
    const door = createOpening('door', wall.id, 200, { width: 100, height: 210, sillHeight: 0 });
    const geo = trimGeometry({ ...floor, openings: [door] })!.toNonIndexed();
    const p = geo.getAttribute('position');
    expect(p.count).toBeGreaterThan(0);
    for (let i = 0; i < p.count; i += 3) {
      const xs = [p.getX(i), p.getX(i + 1), p.getX(i + 2)];
      expect(Math.max(...xs) < 1.5 || Math.min(...xs) > 2.5).toBe(true);
    }
    expect(trimGeometry({ ...floor, rooms: [] })).toBeUndefined();
  });
  it('loads one shared map triplet and releases listeners after switching', async () => {
    const loader = vi.fn(async () => new THREE.Texture());
    const cache = new TextureCache(() => {}, loader);
    cache.photosEnabled = true;
    const a = vi.fn(),
      b = vi.fn();
    expect(loader).not.toHaveBeenCalled();
    cache.useFinish(look, 512, a, a, vi.fn());
    cache.useFinish(look, 512, b, b, vi.fn());
    cache.release(a);
    expect(cache.pending).toBe(1);
    await vi.waitFor(() => expect(cache.pending).toBe(0));
    expect(loader).toHaveBeenCalledTimes(3);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
    expect(b.mock.calls[1]![0].map.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(finishUrl(finishMap('leather', '#fff')!, 2048, 'color')).toContain('1024.webp');
    cache.dispose();
  });
  it('falls back after an incomplete triplet', async () => {
    const fallback = vi.fn();
    const cache = new TextureCache(
      () => {},
      async (url) => {
        if (url.includes('rough')) throw Error('offline');
        return new THREE.Texture();
      },
    );
    cache.photosEnabled = true;
    cache.useFinish(look, 512, {}, vi.fn(), fallback);
    await vi.waitFor(() => expect(cache.pending).toBe(0));
    expect(fallback).toHaveBeenCalledOnce();
    cache.dispose();
  });
  it('keeps the material of each grouped face in the photo snapshot', () => {
    const scene = new THREE.Scene();
    const materials = Array.from({ length: 6 }, () => new THREE.MeshStandardMaterial());
    const geometry = new THREE.BoxGeometry();
    scene.add(new THREE.Mesh(geometry, materials));
    const still = snapshot(scene, new THREE.PerspectiveCamera());
    expect(still.children.map((o) => (o as THREE.Mesh).material)).toEqual(materials);
    expect((still.children[0] as THREE.Mesh).geometry.index?.count).toBe(6);
    expect(geometry.index?.count).toBe(36);
  });
  it('copies visible instances in world coordinates and leaves the original intact', () => {
    const scene = new THREE.Scene();
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 2);
    m.position.x = 2;
    m.setMatrixAt(1, new THREE.Matrix4().makeTranslation(3, 0, 0));
    scene.add(m);
    const still = snapshot(scene, new THREE.PerspectiveCamera());
    expect(still.children.map((c) => c.matrix.elements[12])).toEqual([2, 5]);
    expect(scene.children).toEqual([m]);
    expect(lightInterior(still, new THREE.Vector3(2, 1.4, 2), [floor], 1)).toBeGreaterThan(1);
    expect(still.children).toHaveLength(3);
    expect(lightInterior(still, new THREE.Vector3(22, 1.4, 2), [floor], 1)).toBe(1);
  });
});
