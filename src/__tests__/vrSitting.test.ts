import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { createPlacedObject } from '../catalog/placement';
import { createEmptyProject, createWall } from '../model/factory';
import { detectRooms, reconcileRooms } from '../model/rooms';
import type { PlacedObject, Project } from '../model/types';
import { DoorStates } from '../viewer3d/walk/doors';
import { FoldStates } from '../viewer3d/walk/folding';
import { PLAYER } from '../viewer3d/walk/physics';
import { SEATED_EYE_HEIGHT, buildSeats, seatOfObject } from '../viewer3d/walk/seats';
import { rigToWorld, seatedRig } from '../viewer3d/xr/locomotion';
import { type FurniturePicker, VRMode } from '../viewer3d/xr/VRMode';
import { TRIGGER_HINT_TEXT, VR_HELP_LINES } from '../viewer3d/xr/vrScenery';

/** A room of 6 × 6 m (walls 24 cm, plan 0…600 cm) with the given furniture. */
function roomWith(objects: PlacedObject[]): Project {
  const corners = [
    { x: 0, y: 0 },
    { x: 600, y: 0 },
    { x: 600, y: 600 },
    { x: 0, y: 600 },
  ];
  const walls = corners.map((corner, i) => createWall(corner, corners[(i + 1) % 4]!, { thickness: 24, height: 250 }));
  const project = createEmptyProject();
  const floor = { ...project.floors[0]!, walls, rooms: reconcileRooms([], detectRooms(walls)), objects };
  return { ...project, floors: [floor] };
}

interface FakeInput {
  handedness: 'left' | 'right';
  axes: number[];
  buttons: { pressed: boolean }[];
}

const identity = { x: 0, y: 0, z: 0, w: 1 };

/** The parts of an XRFrame and its session that VRMode uses. */
function fakeFrame(head: { x: number; y: number; z: number }, inputs: FakeInput[]): XRFrame {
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

const trigger: FakeInput = { handedness: 'right', axes: [0, 0, 0, 0], buttons: [{ pressed: true }] };
const idleRight: FakeInput = { handedness: 'right', axes: [0, 0, 0, 0], buttons: [{ pressed: false }] };
const walkStick: FakeInput = { handedness: 'left', axes: [0, 0, 0, -1], buttons: [] };
const standingHead = { x: 0, y: 1.7, z: 0 };

describe('sitting down in VR without crouching', () => {
  // The help card draws into a canvas; tests run without a browser
  const original = (globalThis as { document?: unknown }).document;
  beforeAll(() => {
    (globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
  });
  afterAll(() => {
    (globalThis as { document?: unknown }).document = original;
  });

  const chair = createPlacedObject(findCatalogItem('chair'), { x: 450, y: 150 });
  const table = createPlacedObject(findCatalogItem('coffee-table'), { x: 150, y: 450 });

  /** VR in the room; the controller points at `aimed` (or at nothing). */
  const start = (aimed: () => PlacedObject | null) => {
    const project = roomWith([chair, table]);
    const seats = buildSeats(project);
    const pick: FurniturePicker = () => {
      const object = aimed();
      if (!object) return null;
      // Hits the object near its middle, at seat height
      return { objectId: object.id, point: new THREE.Vector3(object.position.x / 100, 0.5, object.position.y / 100) };
    };
    const vr = new VRMode(fakeRenderer(), new THREE.Scene(), new THREE.PerspectiveCamera(), new DoorStates(), () => null, pick);
    vr.start(project, project.floors[0]!);
    vr.update(1 / 72, fakeFrame(standingHead, [idleRight]));
    return { vr, project, seat: seats.find((seat) => seat.objectId === chair.id)! };
  };
  const headWorld = (vr: VRMode, head: { x: number; y: number; z: number }) => new THREE.Vector3(head.x, head.y, head.z).applyMatrix4(vr.rig.matrixWorld);
  const press = (vr: VRMode, head = standingHead) => {
    vr.update(1 / 72, fakeFrame(head, [trigger]));
    vr.update(1 / 72, fakeFrame(head, [idleRight]));
  };

  it('sits down on the chair the controller points at: head above the seat at seated eye height', () => {
    const { vr, seat } = start(() => chair);
    press(vr);
    expect(vr.isSitting).toBe(true);
    const eyes = headWorld(vr, standingHead);
    // The player still stands for real (head 1.7 m above their floor), yet sees from the chair
    expect(eyes.y).toBeCloseTo(seat.height + SEATED_EYE_HEIGHT, 5);
    expect(eyes.x).toBeCloseTo(seat.position.x, 5);
    expect(eyes.z).toBeCloseTo(seat.position.y, 5);
    expect(vr.viewerPosition().y).toBeCloseTo(seat.height + SEATED_EYE_HEIGHT, 5);
    // Looking the way the chair faces
    const ahead = headWorld(vr, { x: 0, y: 1.7, z: -1 }).sub(eyes);
    expect(ahead.x).toBeCloseTo(-Math.sin(seat.yaw), 5);
    expect(ahead.z).toBeCloseTo(-Math.cos(seat.yaw), 5);
  });

  it('still crouches and leans for real while sitting', () => {
    const { vr, seat } = start(() => chair);
    press(vr);
    const lower = { x: 0.1, y: 1.2, z: 0.05 };
    vr.update(1 / 72, fakeFrame(lower, [idleRight]));
    expect(vr.isSitting).toBe(true);
    const eyes = headWorld(vr, lower);
    expect(eyes.y).toBeCloseTo(seat.height + SEATED_EYE_HEIGHT - 0.5, 5);
    // Leaning moves the head, the seat stays put
    expect(Math.hypot(eyes.x - seat.position.x, eyes.z - seat.position.y)).toBeCloseTo(Math.hypot(0.1, 0.05), 5);
  });

  it('gets up with the trigger again, back where the player stood, at full height', () => {
    const { vr } = start(() => chair);
    const before = headWorld(vr, standingHead);
    press(vr);
    press(vr);
    expect(vr.isSitting).toBe(false);
    const after = headWorld(vr, standingHead);
    expect(after.distanceTo(before)).toBeLessThan(1e-6);
    expect(after.y).toBeCloseTo(1.7, 5);
  });

  it('gets up when walking with the stick', () => {
    const { vr } = start(() => chair);
    press(vr);
    vr.update(1 / 72, fakeFrame(standingHead, [walkStick, idleRight]));
    expect(vr.isSitting).toBe(false);
    expect(headWorld(vr, standingHead).y).toBeCloseTo(1.7, 5);
  });

  it('gets up when walking away from the seat for real', () => {
    const { vr } = start(() => chair);
    press(vr);
    vr.update(1 / 72, fakeFrame({ x: 0.3, y: 1.7, z: 0 }, [idleRight]));
    expect(vr.isSitting).toBe(true);
    vr.update(1 / 72, fakeFrame({ x: 1.2, y: 1.7, z: 0 }, [idleRight]));
    expect(vr.isSitting).toBe(false);
  });

  it('does not sit on furniture without seats (a table) or on nothing', () => {
    for (const aimed of [table, null]) {
      const { vr } = start(() => aimed);
      press(vr);
      expect(vr.isSitting).toBe(false);
      expect(headWorld(vr, standingHead).y).toBeCloseTo(1.7, 5);
    }
  });

  it('gets up when the chair is removed in the plan meanwhile', () => {
    const { vr, project } = start(() => chair);
    press(vr);
    vr.updateWorld({ ...project, floors: [{ ...project.floors[0]!, objects: [table] }] });
    expect(vr.isSitting).toBe(false);
    vr.update(1 / 72, fakeFrame(standingHead, [idleRight]));
    expect(headWorld(vr, standingHead).y).toBeCloseTo(1.7, 5);
  });

  it('leaving VR forgets the seat', () => {
    const { vr, project } = start(() => chair);
    press(vr);
    vr.stop();
    vr.start(project, project.floors[0]!);
    expect(vr.isSitting).toBe(false);
    expect(vr.viewerPosition().y).toBeCloseTo(PLAYER.eyeHeight, 5);
  });

  it('tells in a small hint what the trigger would do before it is pressed', () => {
    let aimed: PlacedObject | null = null;
    const { vr } = start(() => aimed);
    const idleFrames = (count = 10) => {
      for (let i = 0; i < count; i++) vr.update(1 / 72, fakeFrame(standingHead, [idleRight]));
    };
    idleFrames();
    expect(vr.triggerHint).toBeNull();
    aimed = chair;
    idleFrames();
    expect(vr.triggerHint).toBe('sit');
    // Pointing at a table: nothing to do
    aimed = table;
    idleFrames();
    expect(vr.triggerHint).toBeNull();
    aimed = chair;
    idleFrames();
    press(vr);
    idleFrames(2);
    expect(vr.isSitting).toBe(true);
    expect(vr.triggerHint).toBe('stand');
    // The hint stays low in the view, in front of the eyes
    const hint = vr.rig.getObjectByName('vr-action-hint')!;
    expect(hint.visible).toBe(true);
    expect(hint.position.y).toBeLessThan(standingHead.y);
    expect(hint.position.z).toBeLessThan(standingHead.z - 0.3);
  });

  it('says whether the door pointed at opens or closes, and changes right after pressing', () => {
    const project = roomWith([]);
    const doors = new DoorStates();
    const vr = new VRMode(fakeRenderer(), new THREE.Scene(), new THREE.PerspectiveCamera(), doors, () => 'door-1', () => null);
    vr.start(project, project.floors[0]!);
    for (let i = 0; i < 10; i++) vr.update(1 / 72, fakeFrame(standingHead, [idleRight]));
    // Doors start open, as drawn in the plan
    expect(vr.triggerHint).toBe('close');
    vr.update(1 / 72, fakeFrame(standingHead, [trigger]));
    expect(doors.isOpen('door-1')).toBe(false);
    expect(vr.triggerHint).toBe('open');
  });

  it('folds the table pointed at with the trigger, saying whether it folds up or down', () => {
    const table = { ...createPlacedObject(findCatalogItem('wall-table'), { x: 300, y: 42 }), id: 'table-1' };
    const project = roomWith([table]);
    const folds = new FoldStates();
    folds.sync('table-1', false);
    const vr = new VRMode(fakeRenderer(), new THREE.Scene(), new THREE.PerspectiveCamera(), new DoorStates(), () => null, () => null, folds, () => 'table-1');
    vr.start(project, project.floors[0]!);
    for (let i = 0; i < 10; i++) vr.update(1 / 72, fakeFrame(standingHead, [idleRight]));
    expect(vr.triggerHint).toBe('fold');
    vr.update(1 / 72, fakeFrame(standingHead, [trigger]));
    expect(folds.isFolded('table-1')).toBe(true);
    expect(vr.triggerHint).toBe('unfold');
  });

  it('explains sitting on the help card', () => {
    expect(VR_HELP_LINES.join(' ')).toMatch(/hinsetzen/);
    expect(VR_HELP_LINES.join(' ')).toMatch(/aufstehen/);
    expect(Object.values(TRIGGER_HINT_TEXT)).toEqual([
      'Trigger: Tür öffnen',
      'Trigger: Tür schließen',
      'Trigger: Gartentor öffnen',
      'Trigger: Gartentor schließen',
      'Trigger: Fenster öffnen',
      'Trigger: Fenster schließen',
      'Trigger: Tisch zuklappen',
      'Trigger: Tisch aufklappen',
      'Trigger: Dachbodentreppe zuklappen',
      'Trigger: Dachbodentreppe ausklappen',
      'Trigger: hinsetzen',
      'Trigger: aufstehen',
    ]);
  });
});

describe('seated play area', () => {
  const seat = { position: { x: 2, y: 3 }, yaw: Math.PI / 2, eyeHeight: 0.47 + SEATED_EYE_HEIGHT };

  it('lowers the play area so the real head height becomes the seated eye height', () => {
    const head = { x: 0.3, y: 1.8, z: -0.4 };
    const rig = seatedRig({ x: 5, y: 0, z: 5, yaw: 1 }, head, identity, seat);
    const eyes = rigToWorld(rig, head);
    expect(eyes.x).toBeCloseTo(2, 6);
    expect(eyes.z).toBeCloseTo(3, 6);
    expect(eyes.y).toBeCloseTo(seat.eyeHeight, 6);
    // Someone sitting on a real chair (head lower) lands at the same view height
    const seatedForReal = { ...head, y: 1.25 };
    expect(rigToWorld(seatedRig({ x: 0, y: 0, z: 0, yaw: 0 }, seatedForReal, identity, seat), seatedForReal).y).toBeCloseTo(seat.eyeHeight, 6);
  });

  it('does not float above the seat after sitting down while crouching', () => {
    const crouched = { x: 0, y: 0.6, z: 0 };
    const rig = seatedRig({ x: 0, y: 0, z: 0, yaw: 0 }, crouched, identity, seat);
    // Standing up straight for real afterwards: at most about a normal seated view higher
    expect(rigToWorld(rig, { x: 0, y: 1.7, z: 0 }).y - seat.eyeHeight).toBeLessThan(0.9);
  });
});

describe('places to sit on furniture', () => {
  it('picks the seat of the sofa cushion the controller points at', () => {
    const sofa = createPlacedObject(findCatalogItem('sofa-3'), { x: 300, y: 300 });
    const seats = buildSeats(roomWith([sofa]));
    const left = seatOfObject(seats, sofa.id, { x: 2.3, y: 3 }, 0);
    const right = seatOfObject(seats, sofa.id, { x: 3.7, y: 3 }, 0);
    expect(left!.position.x).toBeLessThan(3);
    expect(right!.position.x).toBeGreaterThan(3);
    // Not from the floor above
    expect(seatOfObject(seats, sofa.id, { x: 3, y: 3 }, 2.8)).toBeNull();
    expect(seatOfObject(seats, 'other', { x: 3, y: 3 }, 0)).toBeNull();
  });

  it('lets the player sit on the edge of beds, looking out of the bed', () => {
    for (const id of ['double-bed', 'single-bed', 'boxspring-bed']) {
      const item = findCatalogItem(id);
      expect(item.seats?.length, id).toBe(3);
      for (const place of item.seats!) {
        // On the mattress, inside the footprint
        expect(Math.abs(place.x), id).toBeLessThan(item.width / 2);
        expect(Math.abs(place.y), id).toBeLessThan(item.depth / 2);
        expect(place.z, id).toBeGreaterThan(45);
        expect(place.z, id).toBeLessThan(75);
      }
    }
    const bed = createPlacedObject(findCatalogItem('double-bed'), { x: 300, y: 300 });
    const seats = buildSeats(roomWith([bed]));
    const leftEdge = seats.find((seat) => seat.position.x < 2.5)!;
    const rightEdge = seats.find((seat) => seat.position.x > 3.5)!;
    // yaw π/2 looks towards −x, −π/2 towards +x: out of the bed on each side
    expect(leftEdge.yaw).toBeCloseTo(Math.PI / 2, 6);
    expect(rightEdge.yaw).toBeCloseTo(-Math.PI / 2, 6);
  });
});
