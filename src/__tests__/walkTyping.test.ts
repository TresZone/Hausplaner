import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSampleProject } from '../model/sampleProject';
import { isTypingTarget } from '../utils/typing';
import { DoorStates } from '../viewer3d/walk/doors';
import { WalkMode } from '../viewer3d/walk/WalkMode';

type Listener = (event: unknown) => void;

/** Just enough of a DOM for the walk mode; the window keeps its listeners so the test can press keys. */
function fakeElement(): HTMLElement {
  const events = { addEventListener: () => undefined, removeEventListener: () => undefined };
  return { ...events, ownerDocument: { ...events, pointerLockElement: null }, requestPointerLock: () => undefined } as unknown as HTMLElement;
}

function keyEvent(code: string, target: unknown) {
  return { code, key: code === 'Space' ? ' ' : code, repeat: false, target, preventDefault: vi.fn() };
}

describe('typing while walking (bug: spaces in the address field vanished after a walk)', () => {
  let listeners: Map<string, Listener[]>;

  beforeEach(() => {
    listeners = new Map();
    vi.stubGlobal('window', {
      addEventListener: (type: string, listener: Listener) => listeners.set(type, [...(listeners.get(type) ?? []), listener]),
      removeEventListener: (type: string, listener: Listener) =>
        listeners.set(type, (listeners.get(type) ?? []).filter((entry) => entry !== listener)),
    });
    const events = { addEventListener: () => undefined, removeEventListener: () => undefined };
    vi.stubGlobal('document', { ...events, visibilityState: 'visible' });
  });
  afterEach(() => vi.unstubAllGlobals());

  const press = (event: ReturnType<typeof keyEvent>) => (listeners.get('keydown') ?? []).forEach((listener) => listener(event));

  function startWalk(camera = new THREE.PerspectiveCamera(60, 1.5, 0.05, 500)): WalkMode {
    const project = createSampleProject();
    const walk = new WalkMode(camera, fakeElement(), () => undefined, new DoorStates());
    walk.start(project, project.floors[0]!, true);
    return walk;
  }

  it('leaves the space bar and the arrow keys to a text field opened during the walk', () => {
    const camera = new THREE.PerspectiveCamera(60, 1.5, 0.05, 500);
    const walk = startWalk(camera);
    for (let t = 0; t < 0.5; t += 1 / 60) walk.update(1 / 60); // settle on the floor first
    const before = camera.position.clone();
    const input = { tagName: 'INPUT', isContentEditable: false };
    for (const code of ['Space', 'ArrowLeft', 'KeyW']) {
      const event = keyEvent(code, input);
      press(event);
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
    // The typed W did not start walking forward either
    for (let t = 0; t < 0.5; t += 1 / 60) walk.update(1 / 60);
    expect(camera.position.distanceTo(before)).toBeLessThan(0.01);
    walk.stop();
  });

  it('still jumps with the space bar on the 3D view itself', () => {
    startWalk();
    const event = keyEvent('Space', { tagName: 'CANVAS', isContentEditable: false });
    press(event);
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('recognises text fields, text areas, selects and editable text', () => {
    expect(isTypingTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: 'textarea' } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: 'BUTTON', isContentEditable: false } as unknown as EventTarget)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
