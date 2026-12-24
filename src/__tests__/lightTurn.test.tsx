import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ClockLoading, clockRest } from '../viewer3d/ClockLoading';
import { ledMeshes, switchLeds } from '../viewer3d/ledMeshes';
import { lightTurn, programBatches, type VisitProgress } from '../viewer3d/lightTurn';
import { createSampleProject } from '../model/sampleProject';
import { Viewer3D } from '../viewer3d/Viewer3D';
import viewerSource from '../viewer3d/Viewer3D.ts?raw';

describe('changing the time of day', () => {
  it('knows whether the day begins or ends, or only the lamps are switched', () => {
    expect([lightTurn(40, -10, true), lightTurn(-10, 1, true), lightTurn(20, 20, true), lightTurn(20, 20, false)]).toEqual(['night', 'day', 'lampsOn', 'lampsOff']);
  });

  it('does not build the house again for the lamps', () => {
    const key = (name: string) => new RegExp(`const ${name} = \`([^\`]*)\``).exec(viewerSource)![1];
    expect(key('buildKey')).not.toContain('lampsOn');
    expect(key('sceneKey')).not.toContain('lampsOn');
    expect(key('programKey')).toContain('lampsOn');
  });

  it('switches the light strips of the finished house', () => {
    const house = new THREE.Group();
    for (const floor of createSampleProject().floors) house.add(...ledMeshes(floor, false));
    const strips = house.children as THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
    expect(strips.length).toBeGreaterThan(0);
    expect(strips.every((strip) => strip.material.emissiveIntensity === 0 && !strip.userData.ledLines)).toBe(true);
    switchLeds(house, true);
    expect(strips.every((strip) => strip.material.emissiveIntensity > 0 && strip.userData.ledLines)).toBe(true);
    switchLeds(house, false);
    expect(strips.every((strip) => strip.material.emissiveIntensity === 0 && !strip.userData.ledLines)).toBe(true);
  });

  it('prepares every shader once, a few objects at a time, and leaves the scene as it is', () => {
    const scene = new THREE.Scene();
    const shared = new THREE.MeshStandardMaterial();
    const box = new THREE.BoxGeometry();
    for (let i = 0; i < 30; i++) scene.add(new THREE.Mesh(box, i % 2 ? shared : new THREE.MeshStandardMaterial()));
    const row = new THREE.InstancedMesh(box, shared, 2);
    scene.add(row, new THREE.PointLight());
    const batches = programBatches(scene, 6);
    const listed = batches.flatMap((batch) => batch.children);
    expect(listed).toHaveLength(17); // 15 own materials, the shared one, and the shared one for instances
    expect(listed).toContain(row);
    expect(Math.max(...batches.map((batch) => batch.children.length))).toBe(6);
    expect(scene.children.every((child) => child.parent === scene)).toBe(true);
  });

  it('tells what happens, and stays away when the change is quick', () => {
    const html = renderToStaticMarkup(<ClockLoading turn="night" percent={40} onClosed={() => {}} />);
    expect(html).toContain('Es wird an der Uhr gedreht');
    expect(html).toContain('Es wird Nacht');
    expect(html).toContain('aria-valuenow="40"');
    expect(renderToStaticMarkup(<ClockLoading turn="lampsOn" percent={5} onClosed={() => {}} />)).toContain('Die Lampen gehen an');
    expect([clockRest(60, false), clockRest(500, false), clockRest(5000, false), clockRest(500, true)]).toEqual([0, 850, 0, 0]);
  });

  it.each(['night', undefined] as const)('keeps its own loading screen up to the last report (%s)', (turn) => {
    const reports: (VisitProgress | null)[] = [];
    const viewer = Object.assign(Object.create(Viewer3D.prototype) as object, {
      loading: { percent: 95, turn }, shown: true, cover: { showAll: () => {} },
      onProgress: (progress: VisitProgress | null) => reports.push(progress),
    }) as unknown as { finishVisit(): void; loading: unknown };
    viewer.finishVisit();
    expect(viewer.loading).toBeNull();
    // Without the turn the view would switch to the sketch of the house, which then draws itself from the start
    expect(reports).toEqual([expect.objectContaining({ percent: 100, turn })]);
  });
});
