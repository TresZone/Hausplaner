import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  VRLoadingScreen,
  VR_INFO_IDLE,
  pendingPrograms,
  sameVRInfo,
  vrLoadingText,
  vrPrepProgress,
} from '../viewer3d/xr/vrLoading';

describe('getting the house ready for VR', () => {
  it('moves the progress forward through the steps and ends at 100 %', () => {
    const steps = [
      vrPrepProgress('start'),
      vrPrepProgress('scene'),
      vrPrepProgress('textures'),
      vrPrepProgress('shaders', 0, 40),
      vrPrepProgress('shaders', 20, 40),
      vrPrepProgress('shaders', 40, 40),
    ];
    for (let i = 1; i < steps.length; i++) expect(steps[i]!).toBeGreaterThanOrEqual(steps[i - 1]!);
    expect(steps[0]).toBe(0);
    expect(steps[steps.length - 1]).toBe(1);
    // Compiling the shaders is most of the wait, so most of the bar
    expect(vrPrepProgress('shaders', 0, 40)).toBeLessThan(0.5);
  });

  it('waits only for shader programs the driver has not finished yet', () => {
    const ready = { isReady: () => true };
    let slowDone = false;
    const slow = { isReady: () => slowDone };
    const programs = new Map<string, { isReady(): boolean } | undefined>([
      ['wall', ready],
      ['sofa', slow],
      ['removed', undefined],
    ]);
    const pending = new Set(programs.keys());
    expect(pendingPrograms(pending, (material) => programs.get(material))).toBe(1);
    expect([...pending]).toEqual(['sofa']);
    slowDone = true;
    expect(pendingPrograms(pending, (material) => programs.get(material))).toBe(0);
  });

  it('shows the percentage on the panel', () => {
    expect(vrLoadingText(0.456).detail).toContain('46 %');
    expect(vrLoadingText(2).detail).toContain('100 %');
    expect(vrLoadingText(0).title).toContain('vorbereitet');
  });

  it('tells the PC card only about changes it can show', () => {
    expect(sameVRInfo(VR_INFO_IDLE, { ...VR_INFO_IDLE })).toBe(true);
    expect(sameVRInfo({ ...VR_INFO_IDLE, preparing: 0.501 }, { ...VR_INFO_IDLE, preparing: 0.503 })).toBe(true);
    expect(sameVRInfo({ ...VR_INFO_IDLE, preparing: 0.5 }, { ...VR_INFO_IDLE, preparing: 0.6 })).toBe(false);
    expect(sameVRInfo({ ...VR_INFO_IDLE, preparing: 0 }, VR_INFO_IDLE)).toBe(false);
    expect(sameVRInfo({ ...VR_INFO_IDLE, noTracking: true }, VR_INFO_IDLE)).toBe(false);
    expect(sameVRInfo({ ...VR_INFO_IDLE, error: 'x' }, VR_INFO_IDLE)).toBe(false);
  });
});

describe('VR loading screen', () => {
  // The panel draws into a canvas; tests run without a browser
  const original = (globalThis as { document?: unknown }).document;
  beforeAll(() => {
    (globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
  });
  afterAll(() => {
    (globalThis as { document?: unknown }).document = original;
  });

  it('uses only light materials (no lights, no shadows) so it shows at once', () => {
    const screen = new VRLoadingScreen();
    let lights = 0;
    screen.scene.traverse((object) => {
      if (object instanceof THREE.Light) lights += 1;
      if (object instanceof THREE.Mesh) expect(object.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    });
    expect(lights).toBe(0);
    screen.dispose();
  });

  it('keeps the panel in front of the eyes and the grid under the feet', () => {
    const screen = new VRLoadingScreen();
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(3, 1.7, 2);
    // Looking along +x
    camera.lookAt(10, 1.7, 2);
    camera.updateMatrixWorld(true);
    screen.follow(camera, 0.4);
    const panel = screen.scene.getObjectByName('vr-loading-panel')!;
    expect(panel.position.x).toBeGreaterThan(4);
    expect(panel.position.z).toBeCloseTo(2);
    expect(panel.position.y).toBeCloseTo(1.7);
    const grid = screen.scene.getObjectByName('vr-loading-grid')!;
    expect(grid.position.y).toBeCloseTo(0.4);
    screen.setProgress(0.5);
    expect(screen.percent).toBe(50);
    screen.dispose();
  });
});
