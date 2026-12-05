import * as THREE from 'three';
import type { Floor, Project } from '../../model/types';
import type { Vec2 } from '../../utils/vec2';
import { type DoorStates, nearbyDoorObstacles, targetDoor } from '../walk/doors';
import {
  type BodyState,
  type GroundHeight,
  type Obstacle,
  PLAYER,
  type WalkDoor,
  buildWorld,
  flatGround,
  moveWithCollisions,
  pushOut,
  stepBody,
  worldGround,
} from '../walk/physics';
import { physicsSteps, walkStartPoint } from '../walk/WalkMode';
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
  teleportArc,
  turnAroundHead,
} from './locomotion';
import { type ControllerState, VRControls, readController } from './vrInput';
import { TeleportVisual, createControllerModel, createHelpCard, createPointerRay, disposeTree } from './vrScenery';

/** A physical step larger than this (m) in one frame is a jump of the tracking (recentering), not walking. */
const TRACKING_JUMP = 1.2;
/** How far (m) a door can be pointed at with a controller. */
const DOOR_POINT_REACH = 3;
/** Stick walking and sprinting speed in VR (m/s). */
export const VR_SPEEDS = { walk: PLAYER.vrWalkSpeed, run: PLAYER.vrRunSpeed } as const;

/** Finds the door (garage door included) a controller ray points at; returns its id. */
export type DoorPicker = (origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number) => string | null;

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
 */
export class VRMode {
  readonly rig = new THREE.Group();
  private pose: RigPose = { x: 0, y: 0, z: 0, yaw: 0 };
  private body: BodyState = { position: { x: 0, y: 0 }, feet: 0, velocityY: 0, onGround: true };
  private obstacles: readonly Obstacle[] = [];
  private doors: readonly WalkDoor[] = [];
  private ground: GroundHeight = flatGround;
  private readonly controls = new VRControls();
  private readonly hands: Hand[] = [];
  private readonly teleport = new TeleportVisual(70);
  private readonly helpCard = createHelpCard();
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
  ) {
    this.rig.name = 'vr-rig';
    for (let i = 0; i < 2; i++) {
      const ray = renderer.xr.getController(i);
      const grip = renderer.xr.getControllerGrip(i);
      const hand: Hand = { ray, grip, handedness: null };
      ray.add(createPointerRay());
      grip.add(createControllerModel());
      const onConnected = (event: { data?: XRInputSource }) => {
        hand.handedness = event.data?.handedness ?? null;
        // The help card rides on the left hand
        if (hand.handedness === 'left') grip.add(this.helpCard);
      };
      const onDisconnected = () => {
        hand.handedness = null;
        grip.remove(this.helpCard);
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

  /** Where the player's eyes are in the world (m): their place in the house at standing eye height. */
  viewerPosition(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(this.body.position.x, this.body.feet + PLAYER.eyeHeight, this.body.position.y);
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
    this.tracked = false;
    this.rig.add(this.camera);
    for (const hand of this.hands) this.rig.add(hand.ray, hand.grip);
    this.scene.add(this.rig, this.teleport.group);
    this.helpCard.visible = true;
    this.applyPose();
    this.active = true;
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.pendingStart = null;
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
    for (const door of this.doors) if (door.layout.style === 'garage') this.doorStates.ensure(door.layout.openingId, false, true);
    this.ground = worldGround(world);
    if (this.active) this.body = { ...this.body, position: pushOut(this.body.position, PLAYER.radius, this.blocking()) };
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
    if (actions.toggleHelp) this.helpCard.visible = !this.helpCard.visible;
    if (actions.turn !== 0) this.pose = turnAroundHead(this.pose, head, -actions.turn * SNAP_TURN);

    const obstacles = this.doors.length > 0 ? [...this.obstacles, ...nearbyDoorObstacles(this.doors, this.doorStates, this.body.position)] : this.obstacles;

    // Walking for real in the room: the body follows the head, but not through walls
    const headWorld = rigToWorld(this.pose, head);
    const step = { x: headWorld.x - this.body.position.x, y: headWorld.z - this.body.position.y };
    if (Math.hypot(step.x, step.y) > TRACKING_JUMP) {
      // Tracking jumped (recentered): take the new place if one can stand there
      this.body = { ...this.body, position: pushOut({ x: headWorld.x, y: headWorld.z }, PLAYER.radius, this.blocking()) };
    } else {
      this.body = { ...this.body, position: moveWithCollisions(this.body.position, step, this.body.feet, obstacles) };
    }

    // Walking with the stick, gravity and stairs
    const direction = moveDirection(actions.move, headHeading(this.pose, orientation));
    for (const physicsStep of physicsSteps(dt)) {
      this.body = stepBody(this.body, { direction, run: actions.run, jump: false, speeds: VR_SPEEDS }, obstacles, physicsStep, this.ground);
    }

    // Teleport with the right stick
    const aimHand = this.handPose(frame, 'right') ?? this.handPose(frame, 'left');
    if ((actions.aiming || actions.teleport) && aimHand) {
      const target = findTeleportTarget(teleportArc(aimHand.origin, aimHand.direction), this.ground, this.obstacles, this.body.position);
      if (actions.teleport) {
        this.teleport.hide();
        if (target.valid && target.landing) {
          this.body = { position: { x: target.landing.x, y: target.landing.z }, feet: target.landing.y, velocityY: 0, onGround: true };
        }
      } else this.teleport.show(target.path, target.landing, target.valid);
    } else this.teleport.hide();

    // The play area follows: the head stands above the body, the floor under the feet
    this.pose = { ...placeHeadAt(this.pose, head, this.body.position), y: this.body.feet };
    this.applyPose();

    if (actions.door) this.toggleDoor(frame, orientation);
  }

  dispose(): void {
    this.stop();
    for (const cleanup of this.cleanups) cleanup();
    for (const hand of this.hands) {
      disposeTree(hand.ray);
      disposeTree(hand.grip);
    }
    disposeTree(this.helpCard);
    this.teleport.dispose();
  }

  /** Door the player points at with a controller, or else the one in front of them, opens or closes. */
  private toggleDoor(frame: XRFrame, orientation: DOMPointReadOnly): void {
    for (const handedness of ['right', 'left'] as const) {
      const hand = this.handPose(frame, handedness);
      if (!hand) continue;
      const origin = new THREE.Vector3(hand.origin.x, hand.origin.y, hand.origin.z);
      const direction = new THREE.Vector3(hand.direction.x, hand.direction.y, hand.direction.z).normalize();
      const id = this.pickDoor(origin, direction, DOOR_POINT_REACH);
      if (id) {
        this.doorStates.toggle(id);
        return;
      }
    }
    const door = targetDoor(this.doors, this.doorStates, this.body.position, this.body.feet, headHeading(this.pose, orientation));
    if (door) this.doorStates.toggle(door.layout.openingId);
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

  private blocking(): Obstacle[] {
    const feet = this.body.feet;
    return this.obstacles.filter((o) => o.top > feet + PLAYER.stepHeight && o.bottom < feet + PLAYER.height);
  }

  private applyPose(): void {
    this.rig.position.set(this.pose.x, this.pose.y, this.pose.z);
    this.rig.rotation.set(0, this.pose.yaw, 0);
    this.rig.updateMatrixWorld(true);
  }
}
