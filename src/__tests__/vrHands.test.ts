import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../model/factory';
import { DoorStates } from '../viewer3d/walk/doors';
import { BUTTON_LETTERS, ControllerVisual, HAND_COLORS, controllerLabels } from '../viewer3d/xr/controllerModel';
import {
  CONTROLLER_LAYOUT,
  FINGERS,
  HandSwapDetector,
  fingerJoints,
  gripCurl,
  indexJoints,
  onHead,
  sideOfHead,
  thumbTarget,
} from '../viewer3d/xr/handPose';
import { type GamepadLike, readFingers } from '../viewer3d/xr/vrInput';
import { VRMode } from '../viewer3d/xr/VRMode';
import { SWAP_HINT_TEXT, VR_HELP_LINES } from '../viewer3d/xr/vrScenery';

/** A Quest gamepad: buttons 0 trigger, 1 grip, 3 stick, 4 A / X, 5 B / Y, 6 thumb rest. */
function gamepad(options: { touched?: number[]; pressed?: number[]; values?: Record<number, number>; stick?: [number, number] } = {}): GamepadLike {
  const buttons = Array.from({ length: 7 }, (_, index) => ({
    pressed: options.pressed?.includes(index) ?? false,
    touched: options.touched?.includes(index) ?? false,
    value: options.values?.[index] ?? (options.pressed?.includes(index) ? 1 : 0),
  }));
  const [x, y] = options.stick ?? [0, 0];
  return { axes: [0, 0, x, y], buttons };
}

describe('fingers from the touch sensors', () => {
  it('knows where the thumb and the index finger rest before anything is pressed', () => {
    expect(readFingers(gamepad()).thumb).toBeNull();
    expect(readFingers(gamepad()).triggerTouched).toBe(false);
    expect(readFingers(gamepad({ touched: [6] })).thumb).toBe('rest');
    expect(readFingers(gamepad({ touched: [4] })).thumb).toBe('primary');
    expect(readFingers(gamepad({ touched: [5] })).thumb).toBe('secondary');
    expect(readFingers(gamepad({ touched: [3] })).thumb).toBe('stick');
    const onTrigger = readFingers(gamepad({ touched: [0], values: { 0: 0.3 } }));
    expect(onTrigger.triggerTouched).toBe(true);
    expect(onTrigger.trigger).toBeCloseTo(0.3);
  });

  it('shows the thumb on B / Y even when the sensor of A / X reports a touch too (Quest test)', () => {
    expect(readFingers(gamepad({ touched: [4, 5] })).thumb).toBe('secondary');
    expect(readFingers(gamepad({ touched: [4] })).thumb).toBe('primary');
    // Pressed A wins over touched B
    expect(readFingers(gamepad({ touched: [4, 5], pressed: [4] })).thumb).toBe('primary');
  });

  it('prefers the pressed button and counts a pushed stick as touched', () => {
    const pressedA = readFingers(gamepad({ touched: [3, 4], pressed: [4] }));
    expect(pressedA.thumb).toBe('primary');
    expect(pressedA.thumbPressed).toBe(true);
    // Forward on the stick is −y on the gamepad, +y here
    const pushed = readFingers(gamepad({ stick: [0.2, -0.9] }));
    expect(pushed.thumb).toBe('stick');
    expect(pushed.stick.y).toBeCloseTo(0.9);
    expect(readFingers(gamepad({ pressed: [1] })).squeeze).toBe(1);
  });

  it('wraps closed fingers around the handle and opens them outward, never into it', () => {
    for (const finger of FINGERS) {
      const closed = fingerJoints(finger, 1);
      for (const point of closed) expect(Math.hypot(point.x, point.y)).toBeCloseTo(finger.radius, 6);
      for (const curl of [0, 0.25, 0.5, 0.75, 1]) {
        for (const point of fingerJoints(finger, curl)) {
          expect(Math.hypot(point.x, point.y)).toBeGreaterThan(CONTROLLER_LAYOUT.handleRadius + finger.thickness * 0.8);
        }
      }
      // Stretched, the tip is far from the handle
      const tip = fingerJoints(finger, 0).at(-1)!;
      expect(Math.hypot(tip.x, tip.y)).toBeGreaterThan(finger.radius * 1.8);
    }
  });

  it('rests the TIP of the index finger on the trigger, not the middle of the finger (Quest test)', () => {
    const { trigger, triggerRadius, triggerTravel, handleRadius } = CONTROLLER_LAYOUT;
    const index = FINGERS[0]!;
    const touching = index.thickness + triggerRadius;
    for (const pull of [0, 0.5, 1]) {
      const joints = indexJoints(1, pull);
      const center = { x: trigger.x, y: trigger.y + triggerTravel * pull };
      const distances = joints.map((p) => Math.hypot(p.x - center.x, p.y - center.y));
      // The tip lies on the trigger ...
      expect(distances.at(-1)!).toBeCloseTo(touching, 4);
      // ... and no other joint or bone comes that close: the finger reaches around, it does not lie on it
      for (const distance of distances.slice(0, -1)) expect(distance).toBeGreaterThan(touching + 0.004);
      for (let i = 0; i < joints.length - 2; i++) {
        const a = joints[i]!;
        const b = joints[i + 1]!;
        for (let t = 0; t <= 1; t += 0.1) {
          const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
          expect(Math.hypot(p.x - center.x, p.y - center.y)).toBeGreaterThan(touching - 1e-6);
          expect(Math.hypot(p.x, p.y)).toBeGreaterThan(handleRadius);
        }
      }
    }
    // Off the trigger the finger points forward, far in front of it
    const pointing = indexJoints(0, 0).at(-1)!;
    expect(pointing.y).toBeLessThan(trigger.y - 0.025);
    expect(Math.abs(pointing.x)).toBeLessThan(0.035);
  });

  it('closes the other fingers with the grip', () => {
    expect(gripCurl(1)).toBe(1);
    expect(gripCurl(0)).toBeLessThan(1);
  });

  it('puts the thumb on its button and lifts it above the face', () => {
    const face = (spot: 'primary' | 'stick') => onHead({ ...CONTROLLER_LAYOUT.thumbSpots[spot], z: CONTROLLER_LAYOUT.faceZ });
    for (const spot of ['primary', 'stick'] as const) {
      const tip = thumbTarget(spot, false);
      const target = face(spot);
      expect(Math.hypot(tip.x - target.x, tip.y - target.y, tip.z - target.z)).toBeLessThan(0.012);
      // Pressing goes deeper
      const pressed = thumbTarget(spot, true);
      expect(Math.hypot(pressed.x - target.x, pressed.y - target.y, pressed.z - target.z)).toBeLessThan(
        Math.hypot(tip.x - target.x, tip.y - target.y, tip.z - target.z),
      );
    }
    // Lifted: clearly higher above the (tilted) face than resting on it
    const tilt = CONTROLLER_LAYOUT.headTilt;
    const center = onHead({ x: 0, y: -0.01, z: CONTROLLER_LAYOUT.faceZ });
    const aboveFace = (p: { x: number; y: number; z: number }) => (p.y - center.y) * Math.sin(tilt) - (p.z - center.z) * Math.cos(tilt);
    expect(aboveFace(thumbTarget('rest', false))).toBeGreaterThan(0.005);
    expect(aboveFace(thumbTarget(null, false))).toBeGreaterThan(aboveFace(thumbTarget('rest', false)) + 0.01);
  });

  it('puts the stick on the outer side and A / B (X / Y) on the inner side, like the real Quest controller', () => {
    const { stick, primary, secondary } = CONTROLLER_LAYOUT.thumbSpots;
    // Right hand: +x points out of the back of the hand (outward); the left controller is mirrored
    expect(stick.x).toBeGreaterThan(0);
    expect(primary.x).toBeLessThan(0);
    expect(secondary.x).toBeLessThan(0);
    // B / Y above (in front of) A / X
    expect(secondary.y).toBeLessThan(primary.y);
  });

  it('tilts the face back towards the player', () => {
    const { faceZ } = CONTROLLER_LAYOUT;
    const front = onHead({ x: 0, y: -0.03, z: faceZ });
    const back = onHead({ x: 0, y: 0.01, z: faceZ });
    // The back edge of the face is lower (+z) than the front edge
    expect(back.z).toBeGreaterThan(front.z);
  });
});

describe('left and right', () => {
  it('measures sideways from the head, also when the head is turned', () => {
    const head = { x: 0, y: 1.6, z: 0 };
    expect(sideOfHead(head, { x: 0, y: 0, z: 0, w: 1 }, { x: 0.3, y: 1.2, z: -0.3 })).toBeCloseTo(0.3);
    // Turned around (180° about y): what lies at +x is now on the left
    expect(sideOfHead(head, { x: 0, y: 1, z: 0, w: 0 }, { x: 0.3, y: 1.2, z: -0.3 })).toBeCloseTo(-0.3);
    // Turned 90° to the left: a point straight ahead in the room (−z) is now on the right
    const left90 = { x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) };
    expect(sideOfHead(head, left90, { x: 0, y: 1.6, z: -0.5 })).toBeCloseTo(0.5);
  });

  it('shows the hint only while the controllers stay swapped for a moment', () => {
    const detector = new HandSwapDetector();
    // Crossing the arms briefly does not count
    for (let i = 0; i < 10; i++) expect(detector.update(0.1, 0.25, -0.25)).toBe(false);
    for (let i = 0; i < 10; i++) detector.update(0.1, -0.25, 0.25);
    let shown = false;
    for (let i = 0; i < 16; i++) shown = detector.update(0.1, 0.25, -0.25);
    expect(shown).toBe(true);
    // A missing controller keeps the hint as it is
    expect(detector.update(0.1, null, 0.2)).toBe(true);
    for (let i = 0; i < 7; i++) shown = detector.update(0.1, -0.25, 0.25);
    expect(shown).toBe(false);
  });

  it('explains which controller belongs in which hand', () => {
    expect(SWAP_HINT_TEXT).toMatch(/L.*linke/);
    expect(SWAP_HINT_TEXT).toMatch(/R.*rechte/);
    expect(VR_HELP_LINES.join(' ')).toMatch(/\(L\) links/);
  });
});

describe('controller model', () => {
  // Textures are drawn into canvases; tests run without a browser
  const original = (globalThis as { document?: unknown }).document;
  beforeAll(() => {
    (globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
  });
  afterAll(() => {
    (globalThis as { document?: unknown }).document = original;
  });

  const glowing = (visual: ControllerVisual) => {
    const lit: THREE.MeshStandardMaterial[] = [];
    visual.group.traverse((object) => {
      const material = (object as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (material && 'emissiveIntensity' in material && material.emissiveIntensity > 0.4 && !lit.includes(material)) lit.push(material);
    });
    return lit;
  };

  it('labels the buttons of a Quest controller: X / Y left, A / B right', () => {
    expect(BUTTON_LETTERS.left).toEqual({ primary: 'X', secondary: 'Y' });
    expect(BUTTON_LETTERS.right).toEqual({ primary: 'A', secondary: 'B' });
    const left = controllerLabels('left').map((label) => label.title);
    const right = controllerLabels('right').map((label) => label.title);
    expect(left).toEqual(expect.arrayContaining(['X', 'Y', 'Linker Stick', 'LINKS (L)']));
    expect(right).toEqual(expect.arrayContaining(['A', 'B', 'Rechter Stick', 'RECHTS (R)']));
    expect(HAND_COLORS.left).not.toBe(HAND_COLORS.right);
    // Mirror images: the left stick label is on the other side
    const stickLeft = controllerLabels('left').find((label) => label.title === 'Linker Stick')!;
    const stickRight = controllerLabels('right').find((label) => label.title === 'Rechter Stick')!;
    expect(stickLeft.at.x).toBeCloseTo(-stickRight.at.x);
  });

  it('lights the button a finger rests on, brighter when pressed, and hides the labels on request', () => {
    const visual = new ControllerVisual('right');
    // Ring only, nothing touched yet
    visual.update(readFingers(gamepad()), 1 / 72);
    const idle = glowing(visual).length;
    visual.update(readFingers(gamepad({ touched: [4] })), 1 / 72);
    const touched = glowing(visual);
    expect(touched.length).toBe(idle + 1);
    const touchedGlow = Math.max(...touched.map((material) => material.emissiveIntensity));
    visual.update(readFingers(gamepad({ touched: [4], pressed: [4] })), 1 / 72);
    expect(Math.max(...glowing(visual).map((material) => material.emissiveIntensity))).toBeGreaterThan(touchedGlow);

    expect(visual.labels.visible).toBe(true);
    visual.setLabelsVisible(false);
    expect(visual.labels.visible).toBe(false);
    visual.dispose();
  });

  it('VR: puts the right model on each grip, B / Y hides the labels, swapped controllers show a hint', () => {
    const controllers = [new THREE.Group(), new THREE.Group()];
    const grips = [new THREE.Group(), new THREE.Group()];
    const renderer = {
      xr: { getController: (i: number) => controllers[i], getControllerGrip: (i: number) => grips[i], getReferenceSpace: () => ({}) },
    } as unknown as THREE.WebGLRenderer;
    const vr = new VRMode(renderer, new THREE.Scene(), new THREE.PerspectiveCamera(), new DoorStates(), () => null);
    const project = createEmptyProject();
    vr.start(project, project.floors[0]!);

    const pad = (secondary: boolean): GamepadLike => gamepad({ pressed: secondary ? [5] : [] });
    controllers[0]!.dispatchEvent({ type: 'connected', data: { handedness: 'left', gamepad: pad(false) } } as never);
    controllers[1]!.dispatchEvent({ type: 'connected', data: { handedness: 'right', gamepad: pad(false) } } as never);
    expect(grips[0]!.getObjectByName('vr-controller-left')).toBeDefined();
    expect(grips[1]!.getObjectByName('vr-controller-right')).toBeDefined();

    /** One frame; the left controller held at `leftX`, the right one at `rightX` (m, sideways). */
    const frame = (leftX: number, rightX: number, helpPressed = false): XRFrame => {
      const leftGrip = { side: leftX };
      const rightGrip = { side: rightX };
      const identity = { x: 0, y: 0, z: 0, w: 1 };
      const sources = [
        { handedness: 'left', gamepad: pad(helpPressed), gripSpace: leftGrip, targetRaySpace: {} },
        { handedness: 'right', gamepad: pad(false), gripSpace: rightGrip, targetRaySpace: {} },
      ];
      return {
        getViewerPose: () => ({ transform: { position: { x: 0, y: 1.6, z: 0 }, orientation: identity } }),
        getPose: (space: { side?: number }) => ({
          transform: { position: { x: space.side ?? 0.2, y: 1.2, z: -0.3 }, orientation: identity },
        }),
        session: { inputSources: sources },
      } as unknown as XRFrame;
    };

    const hint = vr.rig.getObjectByName('vr-swap-hint')!;
    for (let i = 0; i < 72 * 3; i++) vr.update(1 / 72, frame(-0.25, 0.25));
    expect(hint.visible).toBe(false);
    // Left controller in the right hand and the other way round
    for (let i = 0; i < 72 * 2; i++) vr.update(1 / 72, frame(0.25, -0.25));
    expect(hint.visible).toBe(true);
    for (let i = 0; i < 72; i++) vr.update(1 / 72, frame(-0.25, 0.25));
    expect(hint.visible).toBe(false);

    expect(vr.isHelpVisible).toBe(true);
    const labels = grips[0]!.getObjectByName('vr-controller-labels')!;
    expect(labels.visible).toBe(true);
    vr.update(1 / 72, frame(-0.25, 0.25, true));
    expect(vr.isHelpVisible).toBe(false);
    expect(labels.visible).toBe(false);
    vr.dispose();
  });
});
