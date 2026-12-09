import * as THREE from 'three';
// three.js's own code that picks the picture layer for VR
import xrManagerSource from 'three/src/renderers/webxr/WebXRManager.js?raw';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEmptyProject, createWall } from '../model/factory';
import { reconcileRooms, detectRooms } from '../model/rooms';
import type { Project } from '../model/types';
import { DoorStates } from '../viewer3d/walk/doors';
import { type Obstacle, PLAYER, flatGround } from '../viewer3d/walk/physics';
import {
  SNAP_TURN,
  findTeleportTarget,
  headHeading,
  moveDirection,
  placeHeadAt,
  rigToWorld,
  teleportArc,
  turnAroundHead,
} from '../viewer3d/xr/locomotion';
import { VRControls, applyDeadzone, readController, type ControllerState } from '../viewer3d/xr/vrInput';
import {
  VR_MAX_LAMPS_PC,
  VR_MAX_LAMPS_STANDALONE,
  isStandaloneHeadset,
  useProjectionLayer,
  vrRenderPlan,
  withClassicLayer,
} from '../viewer3d/xr/vrSupport';
import { VRMode } from '../viewer3d/xr/VRMode';

const idle: ControllerState = { stick: { x: 0, y: 0 }, trigger: false, squeeze: false, stickPressed: false, primary: false, secondary: false };
const withStick = (x: number, y: number): ControllerState => ({ ...idle, stick: { x, y } });

describe('VR controller input', () => {
  it('reads the stick of an xr-standard gamepad (forward = up) with a dead zone', () => {
    const state = readController({ axes: [0, 0, 0.05, -1], buttons: [{ pressed: true }, { pressed: false }, { pressed: false }, { pressed: false }, { pressed: true }] });
    expect(state.stick.x).toBeCloseTo(0, 1);
    expect(state.stick.y).toBeGreaterThan(0.9);
    expect(state.trigger).toBe(true);
    expect(state.primary).toBe(true);
    expect(state.secondary).toBe(false);
    expect(applyDeadzone({ x: 0.1, y: 0.1 })).toEqual({ x: 0, y: 0 });
  });

  it('turns once per push of the right stick', () => {
    const controls = new VRControls();
    expect(controls.update(idle, withStick(0.9, 0)).turn).toBe(1);
    expect(controls.update(idle, withStick(0.9, 0)).turn).toBe(0);
    expect(controls.update(idle, withStick(0, 0)).turn).toBe(0);
    expect(controls.update(idle, withStick(-0.9, 0)).turn).toBe(-1);
  });

  it('aims while the right stick is held forward and teleports when it is let go', () => {
    const controls = new VRControls();
    expect(controls.update(idle, withStick(0, 0.9)).aiming).toBe(true);
    const held = controls.update(idle, withStick(0.2, 0.8));
    expect(held.aiming).toBe(true);
    expect(held.teleport).toBe(false);
    const released = controls.update(idle, withStick(0, 0));
    expect(released.teleport).toBe(true);
    expect(released.aiming).toBe(false);
    // Letting go does not turn
    expect(released.turn).toBe(0);
  });

  it('counts a trigger press once (door) and walks with the left stick', () => {
    const controls = new VRControls();
    const pressed = { ...idle, trigger: true };
    expect(controls.update(pressed, null).door).toBe(true);
    expect(controls.update(pressed, null).door).toBe(false);
    expect(controls.update(withStick(0, 1), null).move).toEqual({ x: 0, y: 1 });
  });
});

describe('VR locomotion', () => {
  it('turns the play area around the head, so the head does not move', () => {
    const rig = { x: 2, y: 0, z: 3, yaw: 0.3 };
    const head = { x: 0.4, y: 1.7, z: -0.5 };
    const before = rigToWorld(rig, head);
    const turned = turnAroundHead(rig, head, SNAP_TURN);
    const after = rigToWorld(turned, head);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.z).toBeCloseTo(before.z);
    expect(turned.yaw).toBeCloseTo(0.3 + SNAP_TURN);
  });

  it('moves the play area so that the head stands at a target', () => {
    const head = { x: -0.7, y: 1.6, z: 0.2 };
    const rig = placeHeadAt({ x: 0, y: 0, z: 0, yaw: 1.1 }, head, { x: 5, y: -2 });
    const world = rigToWorld(rig, head);
    expect(world.x).toBeCloseTo(5);
    expect(world.z).toBeCloseTo(-2);
  });

  it('walks where the head looks', () => {
    // Head turned 90° to the left (around the up axis) in a play area that is not turned
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    const heading = headHeading({ x: 0, y: 0, z: 0, yaw: 0 }, q);
    expect(heading).toBeCloseTo(Math.PI / 2);
    const direction = moveDirection({ x: 0, y: 1 }, heading);
    // Looking left = towards −x
    expect(direction.x).toBeCloseTo(-1);
    expect(direction.y).toBeCloseTo(0);
    // Looking down does not change the heading
    const down = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.8, 0, 0, 'YXZ'));
    expect(headHeading({ x: 0, y: 0, z: 0, yaw: 0.5 }, down)).toBeCloseTo(0.5);
  });

  it('lands the teleport arc on the floor in front of the player', () => {
    const arc = teleportArc({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 0.5, z: -1 });
    const target = findTeleportTarget(arc, flatGround, [], { x: 0, y: 0 });
    expect(target.valid).toBe(true);
    expect(target.landing!.y).toBe(0);
    expect(target.landing!.z).toBeLessThan(-2);
  });

  it('does not teleport through a wall', () => {
    const wall: Obstacle = { polygon: [{ x: -5, y: -1.1 }, { x: 5, y: -1.1 }, { x: 5, y: -0.9 }, { x: -5, y: -0.9 }], bottom: 0, top: 2.5 };
    const arc = teleportArc({ x: 0, y: 1.2, z: 0 }, { x: 0, y: 0.3, z: -1 });
    const target = findTeleportTarget(arc, flatGround, [wall], { x: 0, y: 0 });
    expect(target.valid).toBe(false);
    expect(target.landing).toBeNull();
  });
});

describe('VR quality', () => {
  const questBrowser = 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/35.0 Chrome/126.0 VR Safari/537.36';
  const windowsChrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

  it('keeps the quality on a PC and lowers it on the headset itself', () => {
    expect(isStandaloneHeadset(questBrowser)).toBe(true);
    expect(isStandaloneHeadset(windowsChrome)).toBe(false);
    expect(vrRenderPlan(windowsChrome, 'auto', 'high')).toEqual({ quality: 'high', framebufferScale: 1, foveation: 0, maxLamps: VR_MAX_LAMPS_PC });
    expect(vrRenderPlan(questBrowser, 'auto', 'high').quality).toBe('low');
    expect(vrRenderPlan(questBrowser, 'high', 'high').quality).toBe('medium');
    expect(vrRenderPlan(questBrowser, 'low', 'low').foveation).toBe(1);
  });

  it('gives far fewer lamps light in VR than "Hoch" on the screen (up to 20)', () => {
    expect(VR_MAX_LAMPS_PC).toBeLessThanOrEqual(8);
    expect(vrRenderPlan(windowsChrome, 'high', 'high').maxLamps).toBe(VR_MAX_LAMPS_PC);
    // "Niedrig" keeps its own, smaller number
    expect(vrRenderPlan(windowsChrome, 'low', 'low').maxLamps).toBe(3);
    expect(vrRenderPlan(questBrowser, 'high', 'high').maxLamps).toBeLessThanOrEqual(VR_MAX_LAMPS_STANDALONE);
  });

  it('draws at the headset\'s own resolution on a PC (no extra pixels on top)', () => {
    for (const level of ['low', 'medium', 'high'] as const) expect(vrRenderPlan(windowsChrome, level, level).framebufferScale).toBe(1);
  });
});

describe('VR picture layer (Chrome on Windows)', () => {
  const questBrowser = 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/35.0 Chrome/126.0 VR Safari/537.36';
  const windowsChrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0 Safari/537.36';

  it('uses the classic layer on a PC whose session has no "layers" (the headset stayed black there)', () => {
    expect(useProjectionLayer(['viewer', 'local', 'local-floor'], windowsChrome)).toBe(false);
    expect(useProjectionLayer(undefined, windowsChrome)).toBe(false);
    expect(useProjectionLayer(['local-floor', 'layers'], windowsChrome)).toBe(true);
    // The headset's own browser keeps the projection layer (and its foveation)
    expect(useProjectionLayer(['local-floor'], questBrowser)).toBe(true);
  });

  /** Stand-in for XRWebGLBinding: the method lives on the prototype, like in a browser. */
  class FakeBinding {
    createProjectionLayer(): string {
      return 'projection layer';
    }
  }

  it('hides createProjectionLayer while the session starts, so three.js picks the classic layer', async () => {
    const prototype = FakeBinding.prototype as { createProjectionLayer?: unknown };
    let seenWhileStarting: boolean | null = null;
    const result = await withClassicLayer(prototype, async () => {
      // This is the check three.js makes in setSession
      seenWhileStarting = 'createProjectionLayer' in prototype;
      return 'started';
    });
    expect(result).toBe('started');
    expect(seenWhileStarting).toBe(false);
    // Back afterwards, and still works
    expect('createProjectionLayer' in prototype).toBe(true);
    expect(new FakeBinding().createProjectionLayer()).toBe('projection layer');
  });

  it('puts the method back even when starting fails', async () => {
    const prototype = FakeBinding.prototype as { createProjectionLayer?: unknown };
    await expect(
      withClassicLayer(prototype, async () => {
        throw new Error('no headset');
      }),
    ).rejects.toThrow('no headset');
    expect(new FakeBinding().createProjectionLayer()).toBe('projection layer');
  });

  it('simply starts when the browser has no XRWebGLBinding', async () => {
    expect(await withClassicLayer(undefined, async () => 42)).toBe(42);
  });

  it('three.js still decides by looking for createProjectionLayer on XRWebGLBinding.prototype', () => {
    // If a three.js update changes how it picks the layer, the workaround above must be checked again
    expect(xrManagerSource).toContain("'createProjectionLayer' in XRWebGLBinding.prototype");
  });
});

// ---------------------------------------------------------------- VR mode with a simulated headset

/** A square room of 4 × 4 m (walls 24 cm, plan 0…400 cm). */
function roomProject(): Project {
  const walls = [
    createWall({ x: 0, y: 0 }, { x: 400, y: 0 }, { thickness: 24, height: 250 }),
    createWall({ x: 400, y: 0 }, { x: 400, y: 400 }, { thickness: 24, height: 250 }),
    createWall({ x: 400, y: 400 }, { x: 0, y: 400 }, { thickness: 24, height: 250 }),
    createWall({ x: 0, y: 400 }, { x: 0, y: 0 }, { thickness: 24, height: 250 }),
  ];
  const project = createEmptyProject();
  const floor = { ...project.floors[0]!, walls, rooms: reconcileRooms([], detectRooms(walls)) };
  return { ...project, floors: [floor] };
}

interface FakeInput {
  handedness: 'left' | 'right';
  axes: number[];
  buttons: { pressed: boolean }[];
}

/** The parts of an XRFrame and its session that VRMode uses. */
function fakeFrame(head: { x: number; y: number; z: number }, inputs: FakeInput[]): XRFrame {
  const identity = { x: 0, y: 0, z: 0, w: 1 };
  return {
    getViewerPose: () => ({ transform: { position: head, orientation: identity } }),
    getPose: () => ({ transform: { position: { x: 0.2, y: 1.2, z: -0.2 }, orientation: identity } }),
    session: { inputSources: inputs.map((input) => ({ ...input, gamepad: { axes: input.axes, buttons: input.buttons }, targetRaySpace: {} })) },
  } as unknown as XRFrame;
}

function fakeRenderer(): THREE.WebGLRenderer {
  const controllers = [new THREE.Group(), new THREE.Group()];
  const grips = [new THREE.Group(), new THREE.Group()];
  return {
    xr: {
      getController: (i: number) => controllers[i],
      getControllerGrip: (i: number) => grips[i],
      getReferenceSpace: () => ({}),
    },
  } as unknown as THREE.WebGLRenderer;
}

describe('VR mode (simulated headset)', () => {
  // The help card draws into a canvas; tests run without a browser
  const original = (globalThis as { document?: unknown }).document;
  beforeAll(() => {
    (globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
  });
  afterAll(() => {
    (globalThis as { document?: unknown }).document = original;
  });

  const start = () => {
    const project = roomProject();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const vr = new VRMode(fakeRenderer(), scene, camera, new DoorStates(), () => null);
    vr.start(project, project.floors[0]!);
    return { vr, scene, camera };
  };
  const headWorld = (vr: VRMode, head: { x: number; y: number; z: number }) => new THREE.Vector3(head.x, head.y, head.z).applyMatrix4(vr.rig.matrixWorld);

  it('puts the head in the room and the camera into the play area', () => {
    const { vr, camera } = start();
    const head = { x: 0, y: 1.7, z: 0 };
    vr.update(1 / 72, fakeFrame(head, []));
    expect(camera.parent).toBe(vr.rig);
    const world = headWorld(vr, head);
    expect(world.x).toBeGreaterThan(0.2);
    expect(world.x).toBeLessThan(3.8);
    expect(world.z).toBeGreaterThan(0.2);
    expect(world.z).toBeLessThan(3.8);
    // Feet on the floor: the real head height is kept
    expect(world.y).toBeCloseTo(1.7);
    vr.stop();
    expect(camera.parent).toBeNull();
  });

  it('knows the player\'s place before the headset reports (lamps near the start get the lights)', () => {
    const { vr } = start();
    expect(vr.hasTracking).toBe(false);
    const eyes = vr.viewerPosition();
    // In the room at eye height, not at the origin where the headset camera waits for its first pose
    expect(eyes.x).toBeGreaterThan(0.2);
    expect(eyes.x).toBeLessThan(3.8);
    expect(eyes.z).toBeGreaterThan(0.2);
    expect(eyes.z).toBeLessThan(3.8);
    expect(eyes.y).toBeCloseTo(PLAYER.eyeHeight);
    vr.update(1 / 72, fakeFrame({ x: 0, y: 1.7, z: 0 }, []));
    expect(vr.hasTracking).toBe(true);
  });

  it('walks with the left stick and stops at the wall', () => {
    const { vr } = start();
    const head = { x: 0, y: 1.7, z: 0 };
    const stick: FakeInput = { handedness: 'left', axes: [0, 0, 0, -1], buttons: [] };
    vr.update(1 / 72, fakeFrame(head, []));
    const before = headWorld(vr, head);
    for (let i = 0; i < 72 * 6; i++) vr.update(1 / 72, fakeFrame(head, [stick]));
    const after = headWorld(vr, head);
    expect(after.distanceTo(before)).toBeGreaterThan(0.5);
    // Never through a wall: still inside the room (inner faces at 0.12 and 3.88 m)
    for (const value of [after.x, after.z]) {
      expect(value).toBeGreaterThan(0.12 + PLAYER.radius - 0.01);
      expect(value).toBeLessThan(3.88 - PLAYER.radius + 0.01);
    }
  });

  it('walking for real into a wall pushes the play area back', () => {
    const { vr } = start();
    vr.update(1 / 72, fakeFrame({ x: 0, y: 1.7, z: 0 }, []));
    // The player steps 10 cm at a time in the same direction (in the play area), 8 m in total
    let head = { x: 0, y: 1.7, z: 0 };
    for (let i = 0; i < 80; i++) {
      head = { ...head, z: head.z - 0.1 };
      vr.update(1 / 72, fakeFrame(head, []));
    }
    const world = headWorld(vr, head);
    for (const value of [world.x, world.z]) {
      expect(value).toBeGreaterThan(0.12 + PLAYER.radius - 0.01);
      expect(value).toBeLessThan(3.88 - PLAYER.radius + 0.01);
    }
  });
});
