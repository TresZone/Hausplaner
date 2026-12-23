import * as THREE from 'three';
import type { PaneSide } from '../../catalog/windows';
import type { WindowMotion } from '../windowMotion';
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';
import type { Floor, Project } from '../../model/types';
import { labelPoint, pointInPolygon, polygonArea } from '../../utils/geometry';
import type { Vec2 } from '../../utils/vec2';
import { DoorStates, doorAhead, ensureDoorStart, nearbyDoorObstacles, targetDoor } from './doors';
import { FoldStates, foldableObstacles, targetFoldable } from './folding';
import {
  type BodyState,
  type GroundHeight,
  type Obstacle,
  PLAYER,
  type RoofHeight,
  type WalkDoor,
  type WalkFoldable,
  buildWorld,
  eyeHeight,
  flatGround,
  isFree,
  pushOut,
  worldGround,
} from './physics';
import { type WalkLadder, hatchGround, ladderUnder, openLadders, standsOnHatch, walkStep } from './ladder';
import { SEATED_EYE_HEIGHT, type WalkSeat, buildSeats, sameSeat, targetSeat } from './seats';
import { isTypingTarget } from '../../utils/typing';

/** What the UI needs to know to show the right overlay. */
export interface WalkStatus {
  readonly active: boolean;
  /** Desktop: mouse captured (pointer lock). Until then the overlay asks for a click. */
  readonly locked: boolean;
  /** Touch device: show joystick and buttons instead of keyboard help. */
  readonly touch: boolean;
  /** A door is within reach in front of the player: is it open (so the action closes it) or closed? */
  readonly door?: 'open' | 'closed' | null;
  readonly windowSide?: PaneSide | null;
  /** A folding table is within reach in front of the player (when no door is): open or folded? */
  readonly table?: 'open' | 'folded' | null;
  /** What `table` is: a folding table or an attic ladder. */
  readonly foldable?: 'table' | 'ladder';
  /** A seat within reach ('free': the action sits down) or the player sits ('sitting': the action gets up). */
  readonly seat?: 'free' | 'sitting' | null;
}

const LOOK_SPEED_TOUCH = 0.005; // radians per pixel
/** Mouse / touchpad look speed of three.js' PointerLockControls at sensitivity 1. */
const POINTER_SPEED = 0.8;
/** Turning with the arrow keys or Q / E (radians per second): walking without touchpad or mouse. */
const KEY_TURN_SPEED = 1.9;
/**
 * Physics runs in steps of at most this many seconds. On a slow computer (few frames per second) several
 * steps run per frame, so walking keeps its real speed instead of slowing down to a crawl.
 */
const MAX_PHYSICS_STEP = 1 / 30;
/** Longest time (s) caught up in one frame, e.g. after the tab was in the background. */
const MAX_FRAME_TIME = 0.25;
const MAX_PITCH = Math.PI / 2 - 0.05;
/**
 * Field of view while walking. A fixed vertical angle (as before: 70°) gave a slit of 38° on a phone held
 * upright and a fisheye of 120° on a phone held sideways. Instead aim for a natural horizontal view of 75°
 * (like a camera with a 24 mm lens) and keep the vertical angle within sensible limits.
 */
const WALK_HFOV = 75;
const WALK_VFOV_MIN = 45;
const WALK_VFOV_MAX = 85;

/** Vertical FOV (degrees, as three.js expects) for a viewport with the given width / height. */
export function walkFov(aspect: number): number {
  const half = THREE.MathUtils.degToRad(WALK_HFOV / 2);
  const vertical = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(half) / Math.max(aspect, 0.1)));
  return Math.min(WALK_VFOV_MAX, Math.max(WALK_VFOV_MIN, vertical));
}
/** A jump pressed shortly before landing still counts (seconds). */
const JUMP_BUFFER = 0.15;

/**
 * First-person walking: WASD + mouse (pointer lock) on desktop, joystick + swipe on touch screens.
 * Moves the camera; the physics lives in physics.ts.
 */
/** Where a walk ended: the next walk on the same floor of the same project continues there. */
export interface WalkSpot {
  readonly projectId: string;
  /** The floor the walk was started on (the player may have walked up the stairs since). */
  readonly floorId: string;
  /** Player position in walk coordinates (m). */
  readonly position: Vec2;
  /** Height of the feet (m). */
  readonly feet: number;
  readonly yaw: number;
  readonly pitch: number;
}

/**
 * True if the walk may continue at `spot`: same project and floor, and the spot is still free and on the
 * ground (a wall or a cupboard may have been put there in the plan meanwhile).
 */
export function canResumeAt(
  spot: WalkSpot,
  projectId: string,
  floorId: string,
  obstacles: readonly Obstacle[],
  ground: GroundHeight,
): boolean {
  if (spot.projectId !== projectId || spot.floorId !== floorId) return false;
  if (!isFree(spot.position, obstacles, spot.feet)) return false;
  return Math.abs(ground(spot.position, spot.feet) - spot.feet) < 0.05;
}

export class WalkMode {
  private readonly lockControls: PointerLockControls;
  private readonly keys = new Set<string>();
  private readonly cleanups: Array<() => void> = [];
  private body: BodyState = { position: { x: 0, y: 0 }, feet: 0, velocityY: 0, onGround: true };
  private obstacles: readonly Obstacle[] = [];
  private doors: readonly WalkDoor[] = [];
  /** Door within reach in front of the player (shown in the UI, opened with F, a click or the button). */
  private targetedDoor: string | null = null;
  private windowSide: PaneSide | null = null;
  private doorStatus: WalkStatus['door'] = null;
  private foldables: readonly WalkFoldable[] = [];
  /** Folding table within reach in front of the player (when no door is). */
  private targetedTable: WalkFoldable | null = null;
  private tableStatus: WalkStatus['table'] = null;
  private tableKind: NonNullable<WalkStatus['foldable']> = 'table';
  private seats: readonly WalkSeat[] = [];
  /** Seat within reach in front of the player (when no door is). */
  private targetedSeat: WalkSeat | null = null;
  /** Sitting: the seat and where the player stood before (they get up there again). */
  private sitting: { readonly seat: WalkSeat; readonly standing: BodyState } | null = null;
  private seatStatus: WalkStatus['seat'] = null;
  private ladders: readonly WalkLadder[] = [];
  private roof: RoofHeight | undefined;
  private ground: GroundHeight = flatGround;
  private active = false;
  private touch = false;
  /** Joystick input from the UI, x = right, y = forward, each −1..1. */
  private stick: Vec2 = { x: 0, y: 0 };
  /** Seconds a jump press stays valid (see JUMP_BUFFER). */
  private jumpBuffer = 0;
  /** Jump button held on touch screens: keeps jumping on every landing, like holding Space. */
  private jumpHeld = false;
  private lookPointer: { id: number; last: Vec2 } | null = null;
  private lookSensitivity = 1;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private savedCamera: { position: THREE.Vector3; quaternion: THREE.Quaternion; fov: number } | null = null;
  /** Project and floor of the current walk (stored with the spot where it ends). */
  private started: { projectId: string; floorId: string } | null = null;
  private endSpot: WalkSpot | null = null;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    element: HTMLElement,
    private readonly onStatus: (status: WalkStatus) => void,
    private readonly doorStates: DoorStates = new DoorStates(),
    private readonly foldStates: FoldStates = new FoldStates(),
    private readonly windows?: WindowMotion,
  ) {
    this.lockControls = new PointerLockControls(camera, element);
    this.lockControls.pointerSpeed = POINTER_SPEED;
    // Note: three.js fires 'lock'/'unlock' before it updates isLocked, so pass the state explicitly
    const onLock = () => this.emit(true);
    // ESC releases the pointer lock -> leave walk mode
    const onUnlock = () => {
      // Keys held while the lock was lost never send their keyup here: forget them
      this.keys.clear();
      if (this.active && !this.touch) this.stop();
      else this.emit(false);
    };
    this.lockControls.addEventListener('lock', onLock);
    this.lockControls.addEventListener('unlock', onUnlock);
    this.cleanups.push(() => {
      this.lockControls.removeEventListener('lock', onLock);
      this.lockControls.removeEventListener('unlock', onUnlock);
      this.lockControls.dispose();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (!this.active) return;
      // Typing in a dialog opened during the walk (e.g. an address): no moving, jumping or eaten spaces
      if (isTypingTarget(event.target)) return;
      this.keys.add(event.code);
      // Arrow keys would otherwise scroll a panel or move the focus to another button
      if (event.code.startsWith('Arrow')) event.preventDefault();
      if (event.code === 'Space') {
        if (!event.repeat) this.jumpBuffer = JUMP_BUFFER;
        event.preventDefault();
      }
      if (event.code === 'Escape') this.stop();
      // F opens and closes doors, folds tables, sits down and gets up (E already turns right, see walkInput)
      if (event.code === 'KeyF' && !event.repeat) this.interact();
    };
    const onKeyUp = (event: KeyboardEvent) => this.keys.delete(event.code);
    // Window or tab lost the focus (Alt+Tab, notification …): no keyup arrives, so forget all keys
    const onBlur = () => this.keys.clear();
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') this.keys.clear();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    this.cleanups.push(() => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    });

    // Touch / pen: swipe on the 3D view to look around
    const onPointerDown = (event: PointerEvent) => {
      if (!this.active || event.pointerType === 'mouse' || this.lookPointer) return;
      this.lookPointer = { id: event.pointerId, last: { x: event.clientX, y: event.clientY } };
      element.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!this.lookPointer || event.pointerId !== this.lookPointer.id) return;
      const dx = event.clientX - this.lookPointer.last.x;
      const dy = event.clientY - this.lookPointer.last.y;
      this.lookPointer.last = { x: event.clientX, y: event.clientY };
      const speed = LOOK_SPEED_TOUCH * this.lookSensitivity;
      this.look(dx * speed, dy * speed);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (this.lookPointer?.id === event.pointerId) this.lookPointer = null;
    };
    // Desktop: a click on the view captures the mouse; once captured, a click opens or closes a door
    const onClick = () => {
      if (!this.active || this.touch) return;
      if (!this.lockControls.isLocked) this.lockControls.lock();
      else this.interact();
    };
    element.addEventListener('pointerdown', onPointerDown);
    element.addEventListener('pointermove', onPointerMove);
    element.addEventListener('pointerup', onPointerUp);
    element.addEventListener('pointercancel', onPointerUp);
    element.addEventListener('click', onClick);
    this.cleanups.push(() => {
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', onPointerUp);
      element.removeEventListener('pointercancel', onPointerUp);
      element.removeEventListener('click', onClick);
    });
  }

  dispose(): void {
    if (this.active) this.stop();
    for (const cleanup of this.cleanups) cleanup();
  }

  get isActive(): boolean {
    return this.active;
  }

  /**
   * Starts walking on the given floor of the project. `touch` selects joystick/swipe instead of mouse/keyboard.
   * With `resume` (where the last walk ended) the walk continues there if that spot is on the same floor and
   * still free; otherwise it starts in the largest room.
   */
  start(project: Project, floor: Floor, touch: boolean, resume: WalkSpot | null = null): void {
    this.touch = touch;
    this.savedCamera = {
      position: this.camera.position.clone(),
      quaternion: this.camera.quaternion.clone(),
      fov: this.camera.fov,
    };
    this.started = { projectId: project.id, floorId: floor.id };
    this.endSpot = null;
    this.updateWorld(project);
    if (resume && canResumeAt(resume, project.id, floor.id, this.obstacles, this.ground)) {
      this.body = { position: { ...resume.position }, feet: resume.feet, velocityY: 0, onGround: true };
      this.euler.set(resume.pitch, resume.yaw, 0);
    } else {
      const feet = floor.elevation / 100;
      const start = walkStartPoint(floor, feet, this.obstacles, this.ground);
      this.body = { position: start.position, feet: start.outside ? 0 : feet, velocityY: 0, onGround: true };
      this.euler.set(-0.05, start.yaw, 0);
    }
    this.camera.quaternion.setFromEuler(this.euler);
    this.active = true;
    this.fitFov();
    this.placeCamera();
    this.keys.clear();
    if (!touch) this.lockControls.lock();
    this.emit();
  }

  /** Where the last walk ended (null before the first walk ended). */
  get lastSpot(): WalkSpot | null {
    return this.endSpot;
  }

  stop(): void {
    if (!this.active) return;
    // Remember the spot before anything is reset; someone sitting gets up there
    const body = this.sitting ? this.sitting.standing : this.body;
    const look = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ');
    if (this.started) {
      this.endSpot = {
        ...this.started,
        position: { ...body.position },
        feet: body.feet,
        yaw: look.y,
        pitch: this.sitting ? -0.05 : look.x,
      };
    }
    this.active = false;
    this.stick = { x: 0, y: 0 };
    this.jumpHeld = false;
    this.lookPointer = null;
    this.targetedDoor = null;
    this.windowSide = null;
    this.doorStatus = null;
    this.targetedTable = null;
    this.tableStatus = null;
    this.targetedSeat = null;
    this.sitting = null;
    this.seatStatus = null;
    if (this.lockControls.isLocked) this.lockControls.unlock();
    if (this.savedCamera) {
      this.camera.position.copy(this.savedCamera.position);
      this.camera.quaternion.copy(this.savedCamera.quaternion);
      this.camera.fov = this.savedCamera.fov;
      this.camera.updateProjectionMatrix();
    }
    this.emit();
  }

  /** Adapts the field of view to the current camera aspect (call after every resize while walking). */
  fitFov(): void {
    if (!this.active) return;
    this.camera.fov = walkFov(this.camera.aspect);
    this.camera.updateProjectionMatrix();
  }

  /** Captures the mouse again (e.g. after the browser released it). */
  lock(): void {
    if (this.active && !this.touch) this.lockControls.lock();
  }

  /** Called when the model changed while walking: all floors, stairs included. */
  updateWorld(project: Project): void {
    const world = buildWorld(project);
    this.obstacles = world.obstacles;
    this.doors = world.doors;
    this.foldables = world.foldables ?? [];
    this.ladders = world.ladders ?? [];
    this.roof = world.roof;
    // Garage doors start closed and move slowly
    for (const door of this.doors) ensureDoorStart(this.doorStates, door.layout);
    this.seats = buildSeats(project);
    // The seat was moved or removed while sitting: get up
    if (this.sitting && !this.seats.some((seat) => sameSeat(seat, this.sitting!.seat))) this.standUp();
    this.ground = hatchGround(worldGround(world), this.ladders, this.foldStates);
    if (this.active && !this.onLadder()) this.body = { ...this.body, position: pushOut(this.body.position, PLAYER.radius, this.blocking()) };
  }

  /** Look speed for mouse, touchpad and swiping (1 = normal), from the settings. */
  setLookSensitivity(sensitivity: number): void {
    this.lookSensitivity = sensitivity;
    this.lockControls.pointerSpeed = POINTER_SPEED * sensitivity;
  }

  /** Opens or closes the door in front of the player (key F, a click, or the door button on touch screens). */
  toggleDoor(): boolean {
    if (!this.active || !this.targetedDoor || this.sitting) return false;
    this.doorStates.toggle(this.targetedDoor);
    this.updateDoorStatus();
    return true;
  }

  /** Folds the table in front of the player up or down (key F, a click, or the table button on touch screens). */
  toggleTable(): boolean {
    if (!this.active || !this.targetedTable || this.sitting) return false;
    this.foldStates.toggle(this.targetedTable.id);
    this.updateDoorStatus();
    return true;
  }

  /** Sits down on the seat in front of the player, or gets up again (seat button on touch screens). */
  toggleSeat(): boolean {
    if (!this.active) return false;
    if (this.sitting) {
      this.standUp();
      return true;
    }
    if (!this.targetedSeat) return false;
    this.sitDown(this.targetedSeat);
    return true;
  }

  /**
   * Key F or a click: get up, else open or close the door in front, else fold the table in front, else sit
   * down on the seat in front.
   */
  interact(): boolean {
    if (!this.sitting && this.targetedDoor) return this.toggleDoor();
    if (!this.sitting && this.targetedTable) return this.toggleTable();
    return this.toggleSeat();
  }

  get isSitting(): boolean {
    return this.sitting !== null;
  }

  private sitDown(seat: WalkSeat): void {
    this.sitting = { seat, standing: { ...this.body, velocityY: 0, onGround: true } };
    this.targetedDoor = null;
    this.windowSide = null;
    this.doorStatus = null;
    this.targetedTable = null;
    this.tableStatus = null;
    this.euler.set(-0.08, seat.yaw, 0);
    this.camera.quaternion.setFromEuler(this.euler);
    this.placeCamera();
    this.updateDoorStatus();
  }

  private standUp(): void {
    if (!this.sitting) return;
    this.body = this.sitting.standing;
    this.sitting = null;
    this.jumpBuffer = 0;
    this.placeCamera();
    this.updateDoorStatus();
  }

  /** Obstacles of the door leaves near the player, at their current angle. */
  private doorObstacles(): Obstacle[] {
    return nearbyDoorObstacles(this.doors, this.doorStates, this.body.position);
  }

  /** Obstacles of the walk right now: walls and furniture, the door leaves near the player, the folding tables. */
  private currentObstacles(): readonly Obstacle[] {
    const glass = this.windows?.obstacles() ?? [];
    if (!glass.length && !this.doors.length && !this.foldables.length) return this.obstacles;
    return [...this.obstacles, ...glass, ...this.doorObstacles(), ...foldableObstacles(this.foldables, this.foldStates)];
  }

  private onLadder(): boolean {
    return ladderUnder(openLadders(this.ladders, this.foldStates), this.body.position, this.body.feet) !== null;
  }

  /** The folding table or attic ladder in front of the player; a ladder one stands on is left as it is. */
  private foldableAhead(yaw: number): WalkFoldable | null {
    const { position, feet } = this.body;
    if (this.onLadder() || this.ladders.some((ladder) => standsOnHatch(ladder, position, feet))) return null;
    return targetFoldable(this.foldables, this.foldStates, position, feet, yaw);
  }

  /** What the action (F, click, buttons) would do now: door in front, table in front, seat in front, or getting up. */
  private updateDoorStatus(): void {
    const yaw = this.euler.setFromQuaternion(this.camera.quaternion, 'YXZ').y;
    const { position, feet } = this.body;
    const pane = this.sitting ? null : this.windows?.target(this.camera, (ray) => doorAhead(this.doors, this.doorStates, ray));
    const side = pane?.side ?? null;
    this.targetedDoor = this.sitting ? null : pane?.id ?? targetDoor(this.doors, this.doorStates, position, feet, yaw)?.layout.openingId ?? null;
    this.targetedTable = this.sitting || this.targetedDoor ? null : this.foldableAhead(yaw);
    this.targetedSeat = this.sitting || this.targetedDoor || this.targetedTable ? null : targetSeat(this.seats, position, feet, yaw);
    const status = this.targetedDoor ? (this.doorStates.isOpen(this.targetedDoor) ? 'open' : 'closed') : null;
    const table = this.targetedTable ? (this.foldStates.isFolded(this.targetedTable.id) ? 'folded' : 'open') : null;
    const seat = this.sitting ? 'sitting' : this.targetedSeat ? 'free' : null;
    const kind = this.targetedTable?.kind ?? 'table';
    if (side !== this.windowSide || status !== this.doorStatus || table !== this.tableStatus || kind !== this.tableKind || seat !== this.seatStatus) {
      this.windowSide = side;
      this.doorStatus = status;
      this.tableStatus = table;
      this.tableKind = kind;
      this.seatStatus = seat;
      this.emit();
    }
  }

  setStick(stick: Vec2): void {
    this.stick = stick;
  }

  /** Jump button: `held` true on press, false on release. Works while the other thumb is on the joystick. */
  setJump(held: boolean): void {
    if (held && !this.jumpHeld) this.jumpBuffer = JUMP_BUFFER;
    this.jumpHeld = held;
  }

  /** Advances physics and camera by dt seconds. */
  update(dt: number): void {
    if (!this.active) return;
    const input = walkInput(this.keys, this.stick);
    // Turning with the keyboard (arrow keys left/right, Q/E)
    if (input.turn !== 0) this.look(input.turn * KEY_TURN_SPEED * Math.min(dt, MAX_FRAME_TIME), 0);
    if (this.sitting) {
      // Sitting: look around freely; walking or jumping gets up again
      const moving = Math.abs(input.forward) > 0.2 || Math.abs(input.right) > 0.2 || this.jumpBuffer > 0 || this.jumpHeld || this.keys.has('Space');
      if (!moving) {
        this.placeCamera();
        return;
      }
      this.standUp();
    }
    // Camera heading on the ground plane (plan x = world x, plan y = world z)
    const yaw = this.euler.setFromQuaternion(this.camera.quaternion, 'YXZ').y;
    const forward = { x: -Math.sin(yaw), y: -Math.cos(yaw) };
    const right = { x: Math.cos(yaw), y: -Math.sin(yaw) };
    let direction = {
      x: forward.x * input.forward + right.x * input.right,
      y: forward.y * input.forward + right.y * input.right,
    };
    const length = Math.hypot(direction.x, direction.y);
    if (length > 1) direction = { x: direction.x / length, y: direction.y / length };

    const stickRun = Math.hypot(this.stick.x, this.stick.y) > 0.95;
    const run = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || stickRun;
    // Door leaves near the player block the way at their current angle, folding tables open or folded
    const obstacles = this.currentObstacles();
    const ladders = openLadders(this.ladders, this.foldStates);
    for (const step of physicsSteps(dt)) {
      const jump = this.jumpBuffer > 0 || this.jumpHeld || this.keys.has('Space');
      const wasOnGround = this.body.onGround;
      this.body = walkStep(this.body, { direction, run, jump }, obstacles, step, this.ground, ladders);
      // A jump that started is used up; otherwise the press waits a moment for the landing
      this.jumpBuffer = jump && wasOnGround && this.body.velocityY > 0 ? 0 : Math.max(0, this.jumpBuffer - step);
    }
    this.placeCamera();
    this.updateDoorStatus();
  }

  private look(dYaw: number, dPitch: number): void {
    this.euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
    this.euler.y -= dYaw;
    this.euler.x = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.euler.x - dPitch));
    this.camera.quaternion.setFromEuler(this.euler);
  }

  private placeCamera(): void {
    if (this.sitting) {
      const { position, height } = this.sitting.seat;
      this.camera.position.set(position.x, height + SEATED_EYE_HEIGHT, position.y);
      return;
    }
    const { position, feet } = this.body;
    this.camera.position.set(position.x, feet + eyeHeight(this.roof, position, feet), position.y);
  }

  private blocking(): Obstacle[] {
    const feet = this.body.feet;
    return this.currentObstacles().filter((o) => o.top > feet + PLAYER.stepHeight && o.bottom < feet + PLAYER.height);
  }

  private emit(locked = this.lockControls.isLocked): void {
    this.onStatus({
      active: this.active,
      locked: locked && this.active,
      touch: this.touch,
      door: this.active ? this.doorStatus : null,
      windowSide: this.active ? this.windowSide : null,
      table: this.active ? this.tableStatus : null,
      foldable: this.tableKind,
      seat: this.active ? this.seatStatus : null,
    });
  }
}

/**
 * Start in the largest room: from its middle, look in the direction with the longest free view and
 * step back towards the opposite wall, so the room is seen across its depth (like entering it).
 * Without rooms: 3 m in front of the house, looking at it.
 */
export function walkStartPoint(
  floor: Floor,
  feet: number,
  obstacles: readonly Obstacle[],
  ground: GroundHeight,
): { position: Vec2; yaw: number; outside?: boolean } {
  const rooms = [...floor.rooms].sort((a, b) => polygonArea(b.polygon) - polygonArea(a.polygon));
  for (const room of rooms) {
    const p = labelPoint(room.polygon);
    const inside = room.polygon.map((q) => ({ x: q.x / 100, y: q.y / 100 }));
    const standable = (q: Vec2) =>
      pointInPolygon(q, inside) && isFree(q, obstacles, feet) && Math.abs(ground(q, feet) - feet) < 1e-6;
    // The middle of the room is often taken by a table: look for the nearest free spot around it
    const center = nearestFree({ x: p.x / 100, y: p.y / 100 }, standable);
    if (!center) continue;
    // Try 24 directions, each from a spot stepped back towards the wall behind; keep the widest view
    let choice = { position: center, yaw: Math.PI, score: -1 };
    for (let i = 0; i < 24; i++) {
      const yaw = (i / 24) * Math.PI * 2;
      const back = { x: Math.sin(yaw), y: Math.cos(yaw) };
      const behind = viewDistance(center, yaw + Math.PI, feet, obstacles, inside);
      let position = center;
      for (let step = Math.min(behind - 0.6, 2.5); step > 0; step -= 0.25) {
        const candidate = { x: center.x + back.x * step, y: center.y + back.y * step };
        if (standable(candidate)) {
          position = candidate;
          break;
        }
      }
      const score = viewScore(position, yaw, feet, obstacles, inside);
      if (score > choice.score + 0.05) choice = { position, yaw, score };
    }
    return { position: choice.position, yaw: choice.yaw };
  }
  const points = floor.walls.flatMap((wall) => [wall.start, wall.end]);
  if (points.length === 0) return { position: { x: 0, y: 3 }, yaw: 0, outside: true };
  const minX = Math.min(...points.map((p) => p.x)) / 100;
  const maxX = Math.max(...points.map((p) => p.x)) / 100;
  const maxY = Math.max(...points.map((p) => p.y)) / 100;
  // yaw 0 looks towards −z, i.e. towards smaller plan y = into the house
  return { position: { x: (minX + maxX) / 2, y: maxY + 3 }, yaw: 0, outside: true };
}

/** Movement and turning from the held keys and the joystick (each about −1 … 1). */
export function walkInput(keys: ReadonlySet<string>, stick: Vec2 = { x: 0, y: 0 }): { forward: number; right: number; turn: number } {
  const held = (...codes: string[]) => (codes.some((code) => keys.has(code)) ? 1 : 0);
  return {
    // W / S and arrow up / down: forwards and backwards
    forward: held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown') + stick.y,
    // A / D: step sideways
    right: held('KeyD') - held('KeyA') + stick.x,
    // Arrow left / right and Q / E: turn (positive = to the right), so a touchpad is not needed at all
    turn: held('ArrowRight', 'KeyE') - held('ArrowLeft', 'KeyQ'),
  };
}

/** Splits the time of one frame into physics steps of at most MAX_PHYSICS_STEP (capped at MAX_FRAME_TIME). */
export function physicsSteps(dt: number): number[] {
  const total = Math.min(Math.max(dt, 0), MAX_FRAME_TIME);
  if (total === 0) return [];
  const count = Math.ceil(total / MAX_PHYSICS_STEP - 1e-9);
  return Array.from({ length: count }, () => total / count);
}

/**
 * How far (m, at most 12) one sees from `from` in direction `yaw` at eye height before a wall or tall
 * furniture, staying inside `within` (the room) if given.
 */
export function viewDistance(
  from: Vec2,
  yaw: number,
  feet: number,
  obstacles: readonly Obstacle[],
  within?: readonly Vec2[],
): number {
  const eye = feet + PLAYER.eyeHeight;
  const blocking = obstacles.filter((o) => o.bottom < eye && o.top > eye);
  const direction = { x: -Math.sin(yaw), y: -Math.cos(yaw) };
  for (let distance = 0.1; distance < 12; distance += 0.1) {
    const p = { x: from.x + direction.x * distance, y: from.y + direction.y * distance };
    if (within && !pointInPolygon(p, within)) return distance;
    if (blocking.some((o) => pointInPolygon(p, o.polygon))) return distance;
  }
  return 12;
}

/** Average free view (m) over the central part of the field of view: high when looking along a room. */
export function viewScore(
  from: Vec2,
  yaw: number,
  feet: number,
  obstacles: readonly Obstacle[],
  within?: readonly Vec2[],
): number {
  let sum = 0;
  const rays = 9;
  for (let i = 0; i < rays; i++) {
    const offset = ((i / (rays - 1)) * 2 - 1) * THREE.MathUtils.degToRad(WALK_HFOV / 2);
    sum += viewDistance(from, yaw + offset, feet, obstacles, within);
  }
  return sum / rays;
}

/** The given point if `ok`, otherwise the closest point on rings around it (up to 2.4 m) that is. */
function nearestFree(center: Vec2, ok: (p: Vec2) => boolean): Vec2 | null {
  if (ok(center)) return center;
  for (let radius = 0.3; radius <= 2.4; radius += 0.3) {
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2;
      const p = { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius };
      if (ok(p)) return p;
    }
  }
  return null;
}
