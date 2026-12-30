import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { createPlacedObject } from '../catalog/placement';
import { createEmptyProject } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import { fixedShadows, floorLamps } from '../viewer3d/lampChoice';
import { FurnitureLibrary, lampPositions } from '../viewer3d/furniture';
import { mirrorFaces, mirrorPlanes, MirrorReflections } from '../viewer3d/mirrors';
import { bakeLight } from '../viewer3d/roomLight';
import { snapshot } from '../viewer3d/architecturePhoto';

const room = (x: number) => ({
  id: String(x),
  name: 'Room',
  polygon: [
    { x, y: 0 },
    { x: x + 400, y: 0 },
    { x: x + 400, y: 400 },
    { x, y: 400 },
  ],
});
const floor = { ...createEmptyProject().floors[0]!, height: 270, rooms: [room(0), room(420)] };
const lamp = (x: number, id = 'pendant-lamp') => createPlacedObject(findCatalogItem(id), { x, y: 200 });
const at = (data: ReturnType<typeof bakeLight>, x: number, level: number, y = 2) => {
  const size = Math.sqrt(data.pixels.length / 4);
  const u = Math.floor((x - data.area.x) * data.area.z * size);
  const v = Math.floor((y - data.area.y) * data.area.w * size);
  return data.direct[level]![(v * size + u) * 4 + 3]!;
};

describe('whole-house lighting', () => {
  it.each([64, 128, 192])('keeps individual pendants illuminated and respects room boundaries at %i', (size) => {
    const objects = [lamp(100), lamp(180), lamp(320)];
    const field = bakeLight({ ...floor, objects }, size);
    expect(floorLamps([{ ...floor, objects }], false)).toHaveLength(3);
    for (const x of [1, 1.8, 3.2]) {
      expect(at(field, x, 2)).toBeGreaterThan(120);
      expect(at(field, x, 2)).toBeGreaterThan(at(field, x, 0));
      expect(at(field, x, 5)).toBe(0);
    }
    expect(at(field, 4.4, 0)).toBe(0);
    const off = bakeLight({ ...floor, objects: objects.map((o) => ({ ...o, brightness: 0 })) }, size);
    expect(at(off, 1, 2)).toBe(0);
  });

  it('prevents a direct beam cutting across the corner of an L-shaped room', () => {
    const polygon = [
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { x: 400, y: 100 },
      { x: 100, y: 100 },
      { x: 100, y: 400 },
      { x: 0, y: 400 },
    ];
    const field = bakeLight({ ...floor, rooms: [{ ...room(0), polygon }], objects: [lamp(50, 'floor-lamp')] }, 64);
    expect(at(field, 2, 2, 0.5)).toBe(0);
    expect(at(field, 0.5, 2, 0.5)).toBeGreaterThan(0);
  });

  it('distributes linear light over the rotated fixture, preserving power and direction', () => {
    const cove = { ...lamp(200, 'led-cove'), rotation: 90 };
    const emitters = lampPositions([cove], true);
    expect(emitters).toHaveLength(4);
    expect(emitters.reduce((n, l) => n + l.intensity, 0)).toBeCloseTo(62);
    expect(Math.abs(emitters[0]!.position.z - emitters[3]!.position.z)).toBeGreaterThan(0.8);
    const field = bakeLight({ ...floor, objects: [cove] }, 128);
    expect(at(field, 2, 6)).toBeGreaterThan(100);
    expect(at(field, 2, 0)).toBe(0);
    const task = bakeLight({ ...floor, objects: [lamp(200, 'led-task')] }, 128);
    expect(at(task, 2, 2)).toBeGreaterThan(80);
    expect(at(task, 2, 6)).toBe(0);
  });

  it('retains the sample house fixtures even with fewer spot and shadow slots', () => {
    const fixtures = floorLamps(createSampleProject().floors, false);
    const chosen = fixedShadows(fixtures, { lamps: 4, spots: 2 });
    expect(chosen).toHaveLength(4);
    // The lit entrance and the pendants inside share the slots
    expect(chosen.filter((e) => e.lamp.beam === 55)).toHaveLength(1);
    expect(chosen.filter((e) => e.outside)).toHaveLength(2);
    expect(fixedShadows(fixtures, { lamps: 0, spots: 0 })).toEqual([]);
    const source = new THREE.Scene();
    const placeholder = new THREE.PointLight();
    placeholder.name = 'lamp:temporary';
    source.add(placeholder);
    const photo = snapshot(source, new THREE.PerspectiveCamera(), fixtures);
    expect(photo.children.filter((x) => x instanceof THREE.Light)).toHaveLength(fixtures.length);
    expect(photo.getObjectByName(placeholder.name)).toBeUndefined();
    expect(fixtures.length).toBeGreaterThan(20);
    const upstairs = fixtures.find((e) => e.elevation > 0)!;
    expect(photo.getObjectByName('lamp:' + upstairs.lamp.objectId)?.position.y).toBeCloseTo(
      upstairs.lamp.position.y + upstairs.elevation,
    );
  });

  it('aims broad diffusers at the room and cove lighting at the ceiling in path-traced photos', () => {
    const fixtures = floorLamps([{ ...floor, objects: [lamp(80, 'ceiling-lamp'), lamp(210, 'led-cove')] }], false);
    const photo = snapshot(new THREE.Scene(), new THREE.PerspectiveCamera(), fixtures);
    const lights = photo.children.filter((o): o is THREE.SpotLight => o instanceof THREE.SpotLight);
    expect(lights).toHaveLength(2);
    expect(lights[0]!.target.position.y).toBeLessThan(lights[0]!.position.y);
    expect(lights[1]!.target.position.y).toBeGreaterThan(lights[1]!.position.y);
    expect(lights[0]!.penumbra).toBeLessThan(lights[1]!.penumbra);
  });

  it('keeps a zero-brightness bulb dark even next to an identical glowing bulb', () => {
    const library = new FurnitureLibrary();
    library.configure({ mode: 'realistic', textureSize: 64, finishSize: 512, detailed: false });
    const group = library.build([lamp(100), { ...lamp(180), brightness: 0 }], new Set());
    library.setGlow(4);
    const powers = new Set<number>();
    group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material.userData.glow) powers.add(o.material.emissiveIntensity);
    });
    expect(powers).toEqual(new Set([4, 0]));
    library.dispose();
  });

  it('uses one reflection for both cabinet doors, including at a one-plane budget', () => {
    const faces = mirrorFaces(findCatalogItem('mirror-cabinet'));
    const planes = mirrorPlanes(faces);
    expect(planes).toHaveLength(1);
    const mirror = planes[0]!;
    expect(mirror.geometry.index?.count).toBe(12);
    const position = mirror.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) expect(Math.abs(position.getX(i))).toBeGreaterThan(0.001);
    const scene = new THREE.Scene();
    scene.add(mirror);
    const mirrors = new MirrorReflections();
    mirrors.collect(scene);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 30);
    for (const x of [-0.6, 0, 0.6]) {
      camera.position.set(x, mirror.position.y, 1);
      camera.lookAt(mirror.position);
      camera.updateMatrixWorld();
      mirrors.update(camera, { count: 1, width: 400, height: 400, scale: 0.5 });
      expect(mirrors.active).toEqual([mirror]);
    }
    mirrors.release(scene);
  });
});
