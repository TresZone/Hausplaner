import * as THREE from 'three';
import { isSash, type WindowMotion } from '../windowMotion';
import type { Floor, Project } from '../../model/types';
import type { Vec2 } from '../../utils/vec2';
import { type DoorStates, ensureDoorStart, nearbyDoorObstacles, targetDoor } from '../walk/doors';
import { FoldStates, foldableObstacles, targetFoldable } from '../walk/folding';
import { type WalkLadder, climb, hatchGround, ladderUnder, openLadders, standsOnHatch, walkStep } from '../walk/ladder';
import {
  type BodyState,
  type GroundHeight,
  type Obstacle,
  PLAYER,
  type RoofHeight,
  type WalkDoor,
  type WalkFoldable,
  type WalkShade,
  buildWorld,
  eyeHeight,
  flatGround,
  isFree,
  moveWithCollisions,
  pushOut,
  shadeObstacles,
  worldGround,
} from '../walk/physics';
import { SEATED_EYE_HEIGHT, type WalkSeat, buildSeats, sameSeat, seatOfObject } from '../walk/seats';
import { type KeyAction, type WalkKey, buildKeys, keyActions, keyAt } from '../walk/switches';
import { physicsSteps, walkStartPoint } from '../walk/WalkMode';
import { LampStates, ShadeStates } from '../switchStates';
import {
  type RigPose,
  type Vec3,
  SNAP_TURN,
  findTeleportTarget,
  headHeading,
  moveDirection,
  placeHeadAt,
  rigDirectionToWorld,
  rigToWorld,
  seatedRig,
  teleportArc,
  turnAroundHead,
} from './locomotion';
import { ControllerVisual, type Handedness } from './controllerModel';
import { HandSwapDetector, sideOfHead } from './handPose';
import { type ControllerState, type VRActions, VRControls, readController, readFingers } from './vrInput';
import { ActionHint, TeleportVisual, type TriggerHint, createPointerRay, createSwapHint, disposeTree } from './vrScenery';

/** A physical step larger than this (m) in one frame is a jump of the tracking (recentering), not walking. */
const TRACKING_JUMP = 1.2;
/** How far (m) a door can be pointed at with a controller. */
const DOOR_POINT_REACH = 3;
/** How far (m) a switch can be pointed at: like with a remote control, but not through half the house. */
const KEY_POINT_REACH = 3;
/** How far (m) a chair, sofa or bed can be pointed at to sit down on it. */
const SEAT_POINT_REACH = 3;
/** Sitting: the head moved this far (m) away from the seat for real, so the player got up and walks. */
const SEAT_LEAVE_DISTANCE = 0.8;
/** Seconds between two looks at what the trigger would do (pointing rays cost a little each time). */
const HINT_INTERVAL = 0.1;
/** Stick walking and sprinting speed in VR (m/s). */
export const VR_SPEEDS = { walk: PLAYER.vrWalkSpeed, run: PLAYER.vrRunSpeed } as const;

/** Finds the door (garage door included) a controller ray points at; returns its id. */
export type DoorPicker = (origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number) => string | null;

/** Finds the piece of furniture a controller ray hits: its object id and where the ray hit it (world m). */
export type FurniturePicker = (
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  maxDistance: number,
) => { readonly objectId: string; readonly point: THREE.Vector3 } | null;

/** What the trigger (or A / X) does right now, and with which hand's ray it was found. */
type TriggerAction =
  | { readonly kind: 'key'; readonly key: WalkKey; readonly action: KeyAction; readonly hand: XRHandedness }
  | { readonly kind: 'door'; readonly id: string; readonly hand: XRHandedness | null }
  | { readonly kind: 'table'; readonly id: string; readonly hand: XRHandedness | null }
  | { readonly kind: 'stand' }
  | { readonly kind: 'sit'; readonly seat: WalkSeat; readonly hand: XRHandedness };

interface Hand {
  readonly ray: THREE.XRTargetRaySpace;
  readonly grip: THREE.XRGripSpace;
  handedness: XRHandedness | null;
}

/**
 * Walking through the house with a VR headset (WebXR, e.g. Meta Quest in its browser or through Quest Link
 * on a PC). The camera sits in a "rig" that stands for the play area: the headset moves the camera inside
 * it, while walking with the stick, snap turns and teleports move the rig. The walking physics (collision,
 * stairs, gravity) is the same as in the walk on the screen; walking for real in the room collides too.
 * Pointing at a chair, sofa or bed and pulling the trigger sits the player down on it: the play area is
 * lowered to seated eye height, so nobody has to crouch for real (crouching still works on top of it).
 */
export class VRMode {
  readonly rig = new THREE.Group();
  private pose: RigPose = { x: 0, y: 0, z: 0, yaw: 0 };
  private body: BodyState = { position: { x: 0, y: 0 }, feet: 0, velocityY: 0, onGround: true };
  private obstacles: readonly Obstacle[] = [];
  private doors: readonly WalkDoor[] = [];
  private foldables: readonly WalkFoldable[] = [];
  private ladders: readonly WalkLadder[] = [];
  private roof: RoofHeight | undefined;
  private ground: GroundHeight = flatGround;
  private seats: readonly WalkSeat[] = [];
  private keysOfHouse: readonly WalkKey[] = [];
  /** The light switch pointed at (see keysInReach). */
  private pointedKey: WalkKey | null = null;
  private shades: readonly WalkShade[] = [];
  /** Sitting: the seat and where the player stood before (they get up there again). */
  private sitting: { readonly seat: WalkSeat; readonly standing: BodyState } | null = null;
  /** Head in the play area in the last frame (m): getting up puts it back above the standing place. */
  private lastHead: Vec3 = { x: 0, y: PLAYER.eyeHeight, z: 0 };
  private readonly controls = new VRControls();
  private readonly hands: Hand[] = [];
  private readonly teleport = new TeleportVisual(70);
  /** Controller models with hands and button labels, one per side; each rides on the grip that reports that side. */
  private readonly visuals: Record<Handedness, ControllerVisual> = { left: new ControllerVisual('left'), right: new ControllerVisual('right') };
  /** Labels on the buttons (B / Y switches them); on at the start, so newcomers see what is where. */
  private helpVisible = true;
  private readonly swapHint = createSwapHint();
  private readonly swapDetector = new HandSwapDetector();
  /** Small hint low in the view: what the trigger would do now. */
  private readonly actionHint = new ActionHint();
  /** Seconds until the hint is looked at again. */
  private hintCountdown = 0;
  private active = false;
  /** The headset reported where the head is at least once in this session. */
  private tracked = false;
  /** Start point waits for the first head pose: the head is then put there. */
  private pendingStart: { position: Vec2; yaw: number } | null = null;
  private savedCamera: { parent: THREE.Object3D | null; position: THREE.Vector3; quaternion: THREE.Quaternion; fov: number } | null = null;
  private readonly cleanups: Array<() => void> = [];

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly doorStates: DoorStates,
    private readonly pickDoor: DoorPicker,
    private readonly pickFurniture: FurniturePicker = () => null,
    private readonly foldStates: FoldStates = new FoldStates(),
    /** Finds the folding table a controller ray points at (its object id). */
    private readonly pickTable: DoorPicker = () => null,
    private readonly windows?: WindowMotion,
    private readonly lampStates: LampStates = new LampStates(),
    private readonly shadeStates: ShadeStates = new ShadeStates(),
  ) {
    this.rig.name = 'vr-rig';
    for (let i = 0; i < 2; i++) {
      const ray = renderer.xr.getController(i);
      const grip = renderer.xr.getControllerGrip(i);
      const hand: Hand = { ray, grip, handedness: null };
      ray.add(createPointerRay());
      const onConnected = (event: { data?: XRInputSource }) => {
        const handedness = event.data?.handedness ?? null;
        hand.handedness = handedness;
        // Hand tracking (no gamepad) shows no controller
        if (!event.data?.gamepad) return;
        const side: Handedness = handedness === 'left' ? 'left' : 'right';
        grip.add(this.visuals[side].group);
      };
      const onDisconnected = () => {
        hand.handedness = null;
        for (const visual of Object.values(this.visuals)) grip.remove(visual.group);
      };
      ray.addEventListener('connected', onConnected);
      ray.addEventListener('disconnected', onDisconnected);
      this.cleanups.push(() => {
        ray.removeEventListener('connected', onConnected);
        ray.removeEventListener('disconnected', onDisconnected);
      });
      this.hands.push(hand);
    }
  }

  get isActive(): boolean {
    return this.active;
  }

  /** True once the headset has sent a head position (until then it shows nothing of the house). */
  get hasTracking(): boolean {
    return this.tracked;
  }

  /** The light switch a controller points at: its light can be worked out ahead (see liveField.ts). */
  get keysInReach(): readonly WalkKey[] {
    return this.pointedKey ? [this.pointedKey] : [];
  }

  /** True while the player sits on a chair, sofa or bed. */
  get isSitting(): boolean {
    return this.sitting !== null;
  }

  /** Where the player's eyes are in the world (m): their place in the house at standing (or seated) eye height. */
  viewerPosition(target = new THREE.Vector3()): THREE.Vector3 {
    if (this.sitting) {
      const { position, height } = this.sitting.seat;
      return target.set(position.x, height + SEATED_EYE_HEIGHT, position.y);
    }
    return target.set(this.body.position.x, this.body.feet + eyeHeight(this.roof, this.body.position, this.body.feet), this.body.position.y);
  }

  /** Height of the floor under the player (m, world). */
  get floorHeight(): number {
    return this.body.feet;
  }

  /** Puts the player on the given floor (like the walk on the screen: in its largest room). */
  start(project: Project, floor: Floor): void {
    this.updateWorld(project);
    const feet = floor.elevation / 100;
    const start = walkStartPoint(floor, feet, this.obstacles, this.ground);
    this.body = { position: start.position, feet: start.outside ? 0 : feet, velocityY: 0, onGround: true };
    this.pendingStart = { position: start.position, yaw: start.yaw };
    this.pose = { x: start.position.x, y: this.body.feet, z: start.position.y, yaw: start.yaw };
    this.savedCamera = {
      parent: this.camera.parent,
      position: this.camera.position.clone(),
      quaternion: this.camera.quaternion.clone(),
      fov: this.camera.fov,
    };
    this.controls.reset();
    this.sitting = null;
    this.tracked = false;
    this.rig.add(this.camera);
    for (const hand of this.hands) this.rig.add(hand.ray, hand.grip);
    this.scene.add(this.rig, this.teleport.group);
    this.setHelpVisible(true);
    this.swapDetector.reset();
    this.swapHint.visible = false;
    this.rig.add(this.swapHint, this.actionHint.mesh);
    this.actionHint.show(null);
    this.hintCountdown = 0;
    this.applyPose();
    this.active = true;
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.pendingStart = null;
    this.sitting = null;
    this.teleport.hide();
    this.scene.remove(this.rig, this.teleport.group);
    for (const hand of this.hands) this.rig.remove(hand.ray, hand.grip);
    this.rig.remove(this.camera);
    if (this.savedCamera) {
      this.savedCamera.parent?.add(this.camera);
      this.camera.position.copy(this.savedCamera.position);
      this.camera.quaternion.copy(this.savedCamera.quaternion);
      this.camera.scale.set(1, 1, 1);
      this.camera.fov = this.savedCamera.fov;
      this.camera.zoom = 1;
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld(true);
    }
  }

  /** The model changed while in VR (e.g. edited on the PC): collision shapes of all floors again. */
  updateWorld(project: Project): void {
    const world = buildWorld(project);
    this.obstacles = world.obstacles;
    this.doors = world.doors;
    this.foldables = world.foldables ?? [];
    this.ladders = world.ladders ?? [];
    this.roof = world.roof;
    for (const door of this.doors) ensureDoorStart(this.doorStates, door.layout);
    this.ground = hatchGround(worldGround(world), this.ladders, this.foldStates);
    this.seats = buildSeats(project);
    this.keysOfHouse = buildKeys(project);
    this.shades = world.shades ?? [];
    // The seat was moved or removed while sitting (e.g. in the plan on the PC): get up
    if (this.sitting && !this.seats.some((seat) => sameSeat(seat, this.sitting!.seat))) this.standUp(this.lastHead);
    if (this.active && !this.onLadder()) this.body = { ...this.body, position: pushOut(this.body.position, PLAYER.radius, this.blocking()) };
  }

  /** One frame: read the controllers and the headset, move the player, aim and teleport, open doors. */
  update(dt: number, frame: XRFrame | undefined): void {
    if (!this.active || !frame) return;
    const space = this.renderer.xr.getReferenceSpace();
    const viewer = space ? frame.getViewerPose(space) : undefined;
    if (!space || !viewer) return;
    this.tracked = true;
    const { position, orientation } = viewer.transform;
    const head: Vec3 = { x: position.x, y: position.y, z: position.z };

    if (this.pendingStart) {
      // First frame with tracking: the head goes to the start point, looking along the chosen direction
      const heading = headHeading({ ...this.pose, yaw: 0 }, orientation);
      this.pose = placeHeadAt({ ...this.pose, yaw: this.pendingStart.yaw - heading }, head, this.pendingStart.position);
      this.pendingStart = null;
    }

    const actions = this.controls.update(...this.controllerStates(frame));
    if (actions.toggleHelp) this.setHelpVisible(!this.helpVisible);
    this.updateHands(frame, dt, head, orientation);
    if (actions.turn !== 0) this.pose = turnAroundHead(this.pose, head, -actions.turn * SNAP_TURN);

    // Sitting: walking with the stick or for real gets up again (back where the player stood)
    if (this.sitting) {
      const seat = this.sitting.seat.position;
      const headWorld = rigToWorld(this.pose, head);
      const walkedAway = Math.hypot(headWorld.x - seat.x, headWorld.z - seat.y) > SEAT_LEAVE_DISTANCE;
      if (walkedAway || actions.move.x !== 0 || actions.move.y !== 0) this.standUp(head);
    }

    if (!this.sitting) this.walk(dt, head, orientation, actions);
    this.aimTeleport(frame, actions);

    // The play area follows: the head stands above the body, the floor under the feet. Sitting, it stays
    // where sitting down put it, so the head moves freely (leaning, looking around, crouching).
    if (!this.sitting) this.pose = { ...placeHeadAt(this.pose, head, this.body.position), y: this.floorUnder(head) };
    this.applyPose();
    this.lastHead = head;

    if (actions.door) {
      this.interact(frame, head, orientation);
      this.applyPose();
      // The door's state or the seat changed: show the new hint right away
      this.hintCountdown = 0;
    }
    this.updateActionHint(frame, dt, head, orientation);
  }

  /** The hint currently shown low in the view (null: none). */
  get triggerHint(): TriggerHint | null {
    return this.actionHint.current;
  }

  /**
   * Shows what the trigger would do now (open or close a door, sit down, get up) low in the view, and
   * colours the pointing ray that found it. Looked at ten times a second; follows the head every frame.
   */
  private updateActionHint(frame: XRFrame, dt: number, head: Vec3, orientation: DOMPointReadOnly): void {
    this.hintCountdown -= dt;
    if (this.hintCountdown <= 0) {
      this.hintCountdown = HINT_INTERVAL;
      const action = this.triggerAction(frame, orientation);
      const hint: TriggerHint | null = !action
        ? null
        : action.kind === 'key'
        ? `switch:${action.action.label}`
        : action.kind === 'door'
          ? isSash(action.id)
            ? this.doorStates.isOpen(action.id) ? 'closeWindow' : 'openWindow'
            : this.doors.some(({ layout }) => layout.openingId === action.id && layout.name)
              ? this.doorStates.isOpen(action.id) ? 'closeGate' : 'openGate'
              : this.doorStates.isOpen(action.id) ? 'close' : 'open'
          : action.kind === 'table'
            ? this.foldables.some((table) => table.id === action.id && table.kind === 'ladder')
              ? this.foldStates.isFolded(action.id) ? 'unfoldLadder' : 'foldLadder'
              : this.foldStates.isFolded(action.id) ? 'unfold' : 'fold'
            : action.kind;
      this.actionHint.show(hint);
      this.pointedKey = action?.kind === 'key' ? action.key : null;
      const pointing = action && action.kind !== 'stand' ? action.hand : null;
      for (const hand of this.hands) {
        const ray = hand.ray.getObjectByName('vr-pointer') as THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial> | undefined;
        if (!ray) continue;
        const active = pointing !== null && hand.handedness === pointing;
        ray.material.color.set(active ? '#4fa3ff' : '#ffffff');
        ray.material.opacity = active ? 0.9 : 0.35;
      }
    }
    if (this.actionHint.current) {
      // 65 cm ahead and a little low in the view, facing the eyes, small enough to not be in the way
      const turn = new THREE.Quaternion(orientation.x, orientation.y, orientation.z, orientation.w);
      const offset = new THREE.Vector3(0, -0.2, -0.65).applyQuaternion(turn);
      this.actionHint.mesh.position.set(head.x + offset.x, head.y + offset.y, head.z + offset.z);
      this.actionHint.mesh.quaternion.copy(turn);
    }
  }

    dispose(): void {
    this.stop();
    for (const cleanup of this.cleanups) cleanup();
    for (const hand of this.hands) {
      disposeTree(hand.ray);
      disposeTree(hand.grip);
    }
    for (const visual of Object.values(this.visuals)) visual.dispose();
    disposeTree(this.swapHint);
    this.actionHint.dispose();
    this.teleport.dispose();
  }

  /** True while the labels next to the controller buttons are shown. */
  get isHelpVisible(): boolean {
    return this.helpVisible;
  }

  private setHelpVisible(visible: boolean): void {
    this.helpVisible = visible;
    for (const visual of Object.values(this.visuals)) visual.setLabelsVisible(visible);
  }

  /**
   * Fingers and lit buttons of both controllers from their touch sensors, and the hint in front of the
   * eyes while the left controller is held in the right hand (or the other way round).
   */
  private updateHands(frame: XRFrame, dt: number, head: Vec3, orientation: DOMPointReadOnly): void {
    const space = this.renderer.xr.getReferenceSpace();
    const side: Record<Handedness, number | null> = { left: null, right: null };
    for (const source of frame.session.inputSources) {
      if (!source.gamepad || (source.handedness !== 'left' && source.handedness !== 'right')) continue;
      this.visuals[source.handedness].update(readFingers(source.gamepad), dt);
      const pose = space && source.gripSpace ? frame.getPose(source.gripSpace, space) : undefined;
      if (pose) side[source.handedness] = sideOfHead(head, orientation, pose.transform.position);
    }
    const swapped = this.swapDetector.update(dt, side.left, side.right);
    this.swapHint.visible = swapped;
    if (swapped) {
      // 70 cm in front of the eyes, a little below, facing them (in the play area, like the head)
      const turn = new THREE.Quaternion(orientation.x, orientation.y, orientation.z, orientation.w);
      const offset = new THREE.Vector3(0, -0.12, -0.7).applyQuaternion(turn);
      this.swapHint.position.set(head.x + offset.x, head.y + offset.y, head.z + offset.z);
      this.swapHint.quaternion.copy(turn);
    }
  }

  /** Walking for real in the room and with the stick, with collisions, gravity and stairs. */
  private walk(dt: number, head: Vec3, orientation: DOMPointReadOnly, actions: VRActions): void {
    const obstacles = this.currentObstacles();
    const ladders = openLadders(this.ladders, this.foldStates);

    // Walking for real in the room: the body follows the head, but not through walls
    const headWorld = rigToWorld(this.pose, head);
    const step = { x: headWorld.x - this.body.position.x, y: headWorld.z - this.body.position.y };
    if (Math.hypot(step.x, step.y) > TRACKING_JUMP) {
      // Tracking jumped (recentered): take the new place if one can stand there
      this.body = { ...this.body, position: pushOut({ x: headWorld.x, y: headWorld.z }, PLAYER.radius, this.blocking()) };
    } else {
      const length = Math.hypot(step.x, step.y);
      const climbed = length > 1e-5 && ladders.length > 0
        ? climb(ladders, this.body, { x: step.x / length, y: step.y / length }, () => length, (p, feet) => isFree(p, obstacles, feet))
        : null;
      this.body = climbed ?? { ...this.body, position: moveWithCollisions(this.body.position, step, this.body.feet, obstacles) };
    }

    // Walking with the stick, gravity and stairs
    const direction = moveDirection(actions.move, headHeading(this.pose, orientation));
    for (const physicsStep of physicsSteps(dt)) {
      this.body = walkStep(this.body, { direction, run: actions.run, jump: false, speeds: VR_SPEEDS }, obstacles, physicsStep, this.ground, ladders);
    }
  }

  private onLadder(): boolean {
    return ladderUnder(openLadders(this.ladders, this.foldStates), this.body.position, this.body.feet) !== null;
  }

  /** Whether folding this one would move the ground under the player (an attic ladder or hatch they stand on). */
  private standsOn(id: string): boolean {
    const { position, feet } = this.body;
    const own = this.ladders.filter((ladder) => ladder.id === id);
    return ladderUnder(openLadders(own, this.foldStates), position, feet) !== null || own.some((ladder) => standsOnHatch(ladder, position, feet));
  }

  /** Height of the play area: under a sloped roof it sinks, so the head stays below the roof without crouching. */
  private floorUnder(head: Vec3): number {
    const { position, feet } = this.body;
    return feet + Math.min(0, eyeHeight(this.roof, position, feet, head.y) - head.y);
  }

  /** Teleport with the right stick: shows the arc while aiming, jumps when the stick is let go (also from a seat). */
  private aimTeleport(frame: XRFrame, actions: VRActions): void {
    const aimHand = this.handPose(frame, 'right') ?? this.handPose(frame, 'left');
    if (!(actions.aiming || actions.teleport) || !aimHand) {
      this.teleport.hide();
      return;
    }
    const target = findTeleportTarget(teleportArc(aimHand.origin, aimHand.direction), this.ground, this.obstacles, this.body.position);
    if (!actions.teleport) {
      this.teleport.show(target.path, target.landing, target.valid);
      return;
    }
    this.teleport.hide();
    if (target.valid && target.landing) {
      this.sitting = null;
      this.body = { position: { x: target.landing.x, y: target.landing.z }, feet: target.landing.y, velocityY: 0, onGround: true };
    }
  }

  /**
   * What the trigger or A / X does now: the switch a controller points at is pressed, the door opens or closes. Else, sitting,
   * the player gets up; standing, they sit down on the chair, sofa or bed they point at, or open the door
   * in front of them. The hint in the view uses the same answer, so it always tells the truth.
   */
  private triggerAction(frame: XRFrame, orientation: DOMPointReadOnly): TriggerAction | null {
    const rays = (['right', 'left'] as const).flatMap((handedness) => {
      const hand = this.handPose(frame, handedness);
      if (!hand) return [];
      const origin = new THREE.Vector3(hand.origin.x, hand.origin.y, hand.origin.z);
      const direction = new THREE.Vector3(hand.direction.x, hand.direction.y, hand.direction.z).normalize();
      return [{ handedness, origin, direction }];
    });
    // A switch is small: whoever hits one means it, even with an open door behind it
    for (const { handedness, origin, direction } of rays) {
      const hit = keyAt(this.keysOfHouse, { origin, direction }, KEY_POINT_REACH, this.currentObstacles());
      const action = hit && keyActions(hit.key, this.lampStates, this.shadeStates, hit.upper)[0];
      if (action) return { kind: 'key', key: hit.key, action, hand: handedness };
    }
    for (const { handedness, origin, direction } of rays) {
      const id = this.pickDoor(origin, direction, DOOR_POINT_REACH);
      if (id) return { kind: 'door', id, hand: handedness };
    }
    if (!this.sitting) {
      for (const { handedness, origin, direction } of rays) {
        const id = this.pickTable(origin, direction, DOOR_POINT_REACH);
        if (id && !this.standsOn(id)) return { kind: 'table', id, hand: handedness };
      }
    }
    if (this.sitting) return { kind: 'stand' };
    for (const { handedness, origin, direction } of rays) {
      const hit = this.pickFurniture(origin, direction, SEAT_POINT_REACH);
      const seat = hit ? seatOfObject(this.seats, hit.objectId, { x: hit.point.x, y: hit.point.z }, this.body.feet) : null;
      if (seat) return { kind: 'sit', seat, hand: handedness };
    }
    const heading = headHeading(this.pose, orientation);
    const door = targetDoor(this.doors, this.doorStates, this.body.position, this.body.feet, heading);
    if (door) return { kind: 'door', id: door.layout.openingId, hand: null };
    const table = targetFoldable(this.foldables, this.foldStates, this.body.position, this.body.feet, heading);
    return table && !this.standsOn(table.id) ? { kind: 'table', id: table.id, hand: null } : null;
  }

  /** Trigger or A / X pressed: does what triggerAction says. */
  private interact(frame: XRFrame, head: Vec3, orientation: DOMPointReadOnly): void {
    const action = this.triggerAction(frame, orientation);
    if (!action) return;
    if (action.kind === 'key') action.action.run();
    else if (action.kind === 'door') this.doorStates.toggle(action.id);
    else if (action.kind === 'table') this.foldStates.toggle(action.id);
    else if (action.kind === 'stand') this.standUp(head);
    else this.sitDown(action.seat, head, orientation);
  }

  /** Sits down: head above the seat, looking the seat's way, the play area lowered to seated eye height. */
  private sitDown(seat: WalkSeat, head: Vec3, orientation: DOMPointReadOnly): void {
    this.sitting = { seat, standing: { ...this.body, velocityY: 0, onGround: true } };
    this.teleport.hide();
    this.pose = seatedRig(this.pose, head, orientation, {
      position: seat.position,
      yaw: seat.yaw,
      eyeHeight: seat.height + SEATED_EYE_HEIGHT,
    });
  }

  /** Gets up where the player stood before sitting down; the floor of the play area is under the feet again. */
  private standUp(head: Vec3): void {
    if (!this.sitting) return;
    this.body = this.sitting.standing;
    this.sitting = null;
    // Something may have been put there meanwhile
    this.body = { ...this.body, position: pushOut(this.body.position, PLAYER.radius, this.blocking()) };
    this.pose = { ...placeHeadAt(this.pose, head, this.body.position), y: this.body.feet };
  }

  /** Gamepad state of the left and the right controller (null if missing). */
  private controllerStates(frame: XRFrame): [ControllerState | null, ControllerState | null] {
    let left: ControllerState | null = null;
    let right: ControllerState | null = null;
    for (const source of frame.session.inputSources) {
      if (!source.gamepad) continue;
      const state = readController(source.gamepad);
      if (source.handedness === 'left') left = state;
      else if (source.handedness === 'right' || !right) right = state;
    }
    return [left, right];
  }

  /** Pointing ray of a controller in the world. */
  private handPose(frame: XRFrame, handedness: XRHandedness): { origin: Vec3; direction: Vec3 } | null {
    const space = this.renderer.xr.getReferenceSpace();
    if (!space) return null;
    for (const source of frame.session.inputSources) {
      if (source.handedness !== handedness) continue;
      const pose = frame.getPose(source.targetRaySpace, space);
      if (!pose) return null;
      const { position, orientation } = pose.transform;
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(
        new THREE.Quaternion(orientation.x, orientation.y, orientation.z, orientation.w),
      );
      return {
        origin: rigToWorld(this.pose, { x: position.x, y: position.y, z: position.z }),
        direction: rigDirectionToWorld(this.pose, { x: forward.x, y: forward.y, z: forward.z }),
      };
    }
    return null;
  }

  /** Obstacles right now: walls and furniture, the door leaves near the player, the folding tables. */
  private currentObstacles(): readonly Obstacle[] {
    const glass = this.windows?.obstacles() ?? [];
    if (!glass.length && !this.doors.length && !this.foldables.length) return this.obstacles;
    return [
      ...this.obstacles, ...glass,
      ...nearbyDoorObstacles(this.doors, this.doorStates, this.body.position),
      ...foldableObstacles(this.foldables, this.foldStates),
      ...shadeObstacles(this.shades, (shade) => this.shadeStates.position(shade.openingId) ?? shade.stored),
    ];
  }

  private blocking(): Obstacle[] {
    const feet = this.body.feet;
    return this.currentObstacles().filter((o) => o.top > feet + PLAYER.stepHeight && o.bottom < feet + PLAYER.height);
  }

  private applyPose(): void {
    this.rig.position.set(this.pose.x, this.pose.y, this.pose.z);
    this.rig.rotation.set(0, this.pose.yaw, 0);
    this.rig.updateMatrixWorld(true);
  }
}
