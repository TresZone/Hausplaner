import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorStore } from '../editor2d/editorState';
import { createEmptyProject, createOpening, createWall } from '../model/factory';
import { dropFailedUltra, loadViewPreferences, markUltraLoading, saveViewPreferences } from '../ui/preferences';
import { isHandheldDevice } from '../utils/device';
import { waitForGPU } from '../viewer3d/gpuFence';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { createMaterials } from '../viewer3d/materials';
import { buildFloor, disposeGroup } from '../viewer3d/sceneBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { DoorStates, doorAhead } from '../viewer3d/walk/doors';
import { buildWorld } from '../viewer3d/walk/physics';
import { WalkMode } from '../viewer3d/walk/WalkMode';
import { WindowMotion, sashId } from '../viewer3d/windowMotion';

function fakeElement(): HTMLElement {
  const events = { addEventListener: () => undefined, removeEventListener: () => undefined };
  return { ...events, ownerDocument: { ...events, pointerLockElement: null }, requestPointerLock: () => undefined } as unknown as HTMLElement;
}

/** A room with a window in its north wall (y = 0) and a door in the partition at `doorY` (cm). */
function hall(doorY: number) {
  const outer = createWall({ x: 0, y: 0 }, { x: 400, y: 0 }, { thickness: 24 });
  const partition = createWall({ x: 0, y: doorY }, { x: 400, y: doorY }, { thickness: 12 });
  const window = createOpening('window', outer.id, 200, { width: 100, height: 130, sillHeight: 90 });
  const door = createOpening('door', partition.id, 200, { width: 90, height: 205, sillHeight: 0 });
  const empty = createEmptyProject();
  const floor = { ...empty.floors[0]!, elevation: 0, walls: [outer, partition], openings: [window, door] };
  return { project: { ...empty, floors: [floor] }, floor, window, door };
}

describe('door in front of a window', () => {
  beforeEach(() => {
    const events = { addEventListener: () => undefined, removeEventListener: () => undefined };
    vi.stubGlobal('window', events);
    vi.stubGlobal('document', { ...events, visibilityState: 'visible' });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function stand(doorY: number, y: number, doorOpen: boolean, yaw = 0) {
    const { project, floor, window, door } = hall(doorY);
    const materials = createMaterials(), surfaces = new SurfaceMaterials(new TextureCache()), furniture = new FurnitureLibrary();
    vi.spyOn(surfaces, 'visiting', 'get').mockReturnValue(true);
    const group = buildFloor(floor, new Set(), { materials, surfaces, furniture, mode: 'realistic', maxLamps: 0, lampsOn: false });
    const states = new DoorStates(), motion = new WindowMotion();
    motion.collect(group, states);
    const sashes = (['left', 'right', 'single'] as const).map((side) => sashId(window.id, side));
    for (const id of sashes) states.ensure(id, false);
    const camera = new THREE.PerspectiveCamera(60, 1.5, 0.05, 500);
    const walk = new WalkMode(camera, fakeElement(), () => undefined, states, undefined, motion);
    states.set(door.id, doorOpen);
    states.step(5);
    walk.start(project, floor, true, { projectId: project.id, position: { x: 2.2, y }, feet: 0, yaw, pitch: 0, floorId: floor.id });
    walk.update(1 / 60);
    walk.toggleDoor();
    states.step(5);
    disposeGroup(group);
    furniture.dispose();
return { doorOpen: states.isOpen(door.id), windowOpen: sashes.some((id) => states.isOpen(id)) };
  }

  it('opens the closed door in front of the player, not the window behind it', () => {
    expect(stand(100, 1.9, false)).toEqual({ doorOpen: true, windowOpen: false });
  });

  it('still opens the window once nothing stands in between', () => {
    expect(stand(500, 1.4, true)).toEqual({ doorOpen: true, windowOpen: true });
  });

  it('measures the way to the nearest doorway along the view and ignores other floors', () => {
    const { project, door } = hall(100);
    const states = new DoorStates();
    const { doors } = buildWorld(project);
    states.set(door.id, false);
    states.step(5);
    const ray = new THREE.Ray(new THREE.Vector3(2.2, 1.65, 1.9), new THREE.Vector3(0, 0, -1));
    expect(doorAhead(doors, states, ray)).toBeCloseTo(0.84, 2);
    ray.direction.set(0, 0, 1);
    expect(doorAhead(doors, states, ray)).toBe(Infinity);
    ray.direction.set(0, 0, -1);
    ray.origin.y = 4.4;
    expect(doorAhead(doors, states, ray)).toBe(Infinity);
  });
});

describe('settings of the visit', () => {
  it('keeps the quality chosen in the visit for the next one without touching the planner', () => {
    const editor = new EditorStore('eg', { viewMode: 'split', renderMode: 'planning', renderQuality: 'medium' });
    editor.showView('3d');
    expect(editor.get().renderQuality).toBe('medium');
    editor.set({ renderQuality: 'high', ultra: true });
    editor.showView('split');
    expect(editor.get()).toMatchObject({ renderQuality: 'medium', ultra: false, renderMode: 'planning' });
    editor.showView('3d');
    expect(editor.get()).toMatchObject({ renderQuality: 'high', ultra: true, renderMode: 'realistic' });
  });

  it('follows the planner as long as nothing was chosen in the visit', () => {
    const editor = new EditorStore('eg', { viewMode: 'split', renderQuality: 'medium' });
    editor.showView('3d');
    editor.showView('split');
    editor.set({ renderQuality: 'low' });
    editor.showView('3d');
    expect(editor.get().renderQuality).toBe('low');
  });

  it('saves time and lamps changed in the visit together with the look of the planner', () => {
    const memory = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v) });
    const editor = new EditorStore('eg', { viewMode: 'split', renderMode: 'planning', renderQuality: 'medium' });
    editor.showView('3d');
    editor.set({ timeOfDay: 21, lampMode: 'on', renderQuality: 'high', ultra: true });
    saveViewPreferences(editor.viewPreferences);
    expect(loadViewPreferences()).toEqual({
      renderMode: 'planning',
      renderQuality: 'medium',
      visitQuality: 'high',
      visitUltra: true,
      timeOfDay: 21,
      sunDay: null,
      lampMode: 'on',
      showAerial: true,
    });
    const next = new EditorStore('eg', { viewMode: 'split', ...loadViewPreferences() });
    expect(next.get()).toMatchObject({ renderQuality: 'medium', renderMode: 'planning', timeOfDay: 21, lampMode: 'on' });
    next.showView('3d');
    expect(next.get()).toMatchObject({ renderQuality: 'high', ultra: true });
    // The plan beside it never gets it, and choosing less in the visit is remembered as well
    next.showView('split');
    expect(next.get()).toMatchObject({ renderQuality: 'medium', ultra: false });
    next.showView('3d');
    next.set({ renderQuality: 'auto', ultra: false });
    saveViewPreferences(next.viewPreferences);
    expect(loadViewPreferences()).toMatchObject({ visitQuality: 'auto' });
    expect(loadViewPreferences()).not.toHaveProperty('visitUltra');
    vi.unstubAllGlobals();
  });

  it('remembers Ultra when the app opens with the visit right away', () => {
    const editor = new EditorStore('eg', { viewMode: '3d', renderMode: 'realistic', renderQuality: 'auto' });
    expect(editor.viewPreferences).not.toHaveProperty('visitQuality');
    editor.set({ renderQuality: 'high', ultra: true });
    const next = new EditorStore('eg', { viewMode: '3d', ...editor.viewPreferences });
    expect(next.get()).toMatchObject({ renderQuality: 'high', ultra: true });
    next.set({ ultra: false });
    expect(next.viewPreferences).not.toHaveProperty('visitUltra');
  });

  it('does not start with the Ultra that version 0.2.118 saved, because a PC froze with it', () => {
    const saved = JSON.stringify({ visitQuality: 'high', visitUltra: true });
    vi.stubGlobal('localStorage', { getItem: (k: string) => (k.endsWith('view3d') ? saved : null), setItem: () => undefined });
    expect(loadViewPreferences()).toMatchObject({ visitQuality: 'high' });
    expect(loadViewPreferences().visitUltra).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it('starts with "Hoch" once Ultra did not finish loading, so a PC it overloads does not fail every time', () => {
    const memory = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v) });
    const editor = new EditorStore('eg', { viewMode: 'split', renderQuality: 'auto' });
    editor.showView('3d');
    editor.set({ renderQuality: 'high', ultra: true });
    saveViewPreferences(editor.viewPreferences);
    // Loaded to the end: nothing changes
    markUltraLoading(true);
    markUltraLoading(false);
    expect(dropFailedUltra()).toBe(false);
    expect(loadViewPreferences().visitUltra).toBe(true);
    // The browser gave up in between
    markUltraLoading(true);
    expect(dropFailedUltra()).toBe(true);
    expect(loadViewPreferences()).toMatchObject({ renderQuality: 'auto', visitQuality: 'high' });
    expect(loadViewPreferences().visitUltra).toBeUndefined();
    expect(dropFailedUltra()).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe('device detection', () => {
  const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';
  it('treats a PC with a touch screen as a PC', () => {
    expect(isHandheldDevice({ userAgent: windows, platform: 'Win32', maxTouchPoints: 10 }, false)).toBe(false);
  });
  it('recognises phones, tablets and headsets, also with a mouse', () => {
    for (const device of [
      { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 },
      { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 },
      { userAgent: 'Mozilla/5.0 (Linux; Android 15; SM-X910)', maxTouchPoints: 5 },
      { userAgent: 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) OculusBrowser/35.0' },
    ])
      expect(isHandheldDevice(device, false)).toBe(true);
    expect(isHandheldDevice({ userAgent: windows, maxTouchPoints: 10 }, true)).toBe(true);
    expect(isHandheldDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 }, false)).toBe(false);
  });
});

describe('waiting for the graphics card while a photo is traced', () => {
  const setup = (states: number[]) => {
    const gl = {
      SYNC_GPU_COMMANDS_COMPLETE: 1, WAIT_FAILED: 2, TIMEOUT_EXPIRED: 3, CONDITION_SATISFIED: 4,
      fenceSync: () => ({}), flush: () => undefined, deleteSync: vi.fn(),
      clientWaitSync: () => (states.length > 1 ? states.shift()! : states[0]!),
    };
    return gl as unknown as WebGL2RenderingContext & { deleteSync: ReturnType<typeof vi.fn> };
  };
  const signal = new AbortController().signal;

  it('accepts a finished batch even when the tab slept past the limit', async () => {
    let now = 0;
    const gl = setup([3, 4]);
    await expect(waitForGPU(gl, signal, 1000, { now: () => now, pause: async () => void (now += 600000) })).resolves.toBeUndefined();
    expect(gl.deleteSync).toHaveBeenCalledOnce();
  });
  it('counts a sleeping tab only as a single step, but gives up on a device that hangs', async () => {
    let now = 0, polls = 0;
    const gl = setup([3]);
    const pause = async () => { polls++; now += polls === 1 ? 600000 : 16; };
    await expect(waitForGPU(gl, signal, 2000, { now: () => now, pause })).rejects.toThrow('GPU-Zeitlimit');
    expect(polls).toBeGreaterThan(40);
  });
});
