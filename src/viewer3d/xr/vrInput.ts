import type { Vec2 } from '../../utils/vec2';

/**
 * Controller input in VR (Meta Quest Touch and other "xr-standard" controllers). Reads the gamepad of
 * each hand and turns it into actions: walk with the left stick, snap turn and teleport with the right
 * stick, open doors with a trigger, show the help with B / Y. Kept free of three.js and WebXR types so
 * it can be tested without a headset.
 */

/** Stick movement smaller than this is ignored (worn sticks never rest exactly in the middle). */
export const STICK_DEADZONE = 0.18;
/** Stick pushed this far sideways turns once; it must come back below RELEASE before the next turn. */
const TURN_PRESS = 0.7;
/** Stick pushed this far forward starts aiming a teleport. */
const AIM_PRESS = 0.7;
/** Below this the stick counts as let go (turn armed again, teleport released). */
const RELEASE = 0.3;

/** What one controller reports in a frame. Stick: x = right, y = forward (both −1 … 1). */
export interface ControllerState {
  readonly stick: Vec2;
  readonly trigger: boolean;
  readonly squeeze: boolean;
  readonly stickPressed: boolean;
  /** A (right) or X (left). */
  readonly primary: boolean;
  /** B (right) or Y (left). */
  readonly secondary: boolean;
}

/** The parts of the WebXR Gamepad this needs. */
export interface GamepadLike {
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value?: number; readonly touched?: boolean }[];
}

const pressed = (gamepad: GamepadLike, index: number, threshold = 0.5): boolean => {
  const button = gamepad.buttons[index];
  return !!button && (button.pressed || (button.value ?? 0) > threshold);
};

/**
 * Reads an "xr-standard" gamepad: buttons 0 trigger, 1 grip, 3 stick press, 4 A/X, 5 B/Y; the stick is
 * on axes 2 and 3 (0 and 1 on controllers that only have one pair). Forward on the stick is −y there.
 */
export function readController(gamepad: GamepadLike): ControllerState {
  const axes = gamepad.axes;
  const [x, y] = axes.length >= 4 ? [axes[2] ?? 0, axes[3] ?? 0] : [axes[0] ?? 0, axes[1] ?? 0];
  return {
    stick: applyDeadzone({ x, y: -y }),
    trigger: pressed(gamepad, 0),
    squeeze: pressed(gamepad, 1),
    stickPressed: pressed(gamepad, 3),
    primary: pressed(gamepad, 4),
    secondary: pressed(gamepad, 5),
  };
}

/** Round dead zone: small movements are 0, the rest is rescaled so movement starts smoothly at 0. */
export function applyDeadzone(stick: Vec2, deadzone = STICK_DEADZONE): Vec2 {
  const length = Math.hypot(stick.x, stick.y);
  if (length <= deadzone) return { x: 0, y: 0 };
  const scaled = Math.min(1, (length - deadzone) / (1 - deadzone));
  return { x: (stick.x / length) * scaled, y: (stick.y / length) * scaled };
}

/** What the player wants in this frame. */
export interface VRActions {
  /** Walking direction relative to where the player looks: x = right, y = forward (length ≤ 1). */
  readonly move: Vec2;
  readonly run: boolean;
  /** Snap turn this frame: +1 = to the right, −1 = to the left, 0 = none. */
  readonly turn: -1 | 0 | 1;
  /** Right stick held forward: show the teleport arc. */
  readonly aiming: boolean;
  /** The stick was let go after aiming: jump to the arc's end (if it is a valid place). */
  readonly teleport: boolean;
  /** A trigger or A / X was pressed this frame: open or close the door the player points at. */
  readonly door: boolean;
  /** B or Y was pressed this frame: show or hide the help on the left hand. */
  readonly toggleHelp: boolean;
}

/**
 * Turns the controller states of each frame into actions. Remembers what was held in the previous frame,
 * so a press counts once (snap turn, door, help) and a teleport happens when the stick is let go.
 */
export class VRControls {
  private turnArmed = true;
  private aiming = false;
  private doorHeld = false;
  private helpHeld = false;

  update(left: ControllerState | null, right: ControllerState | null): VRActions {
    const move = left?.stick ?? { x: 0, y: 0 };
    const run = left?.stickPressed ?? false;
    const stick = right?.stick ?? { x: 0, y: 0 };

    let teleport = false;
    let turn: VRActions['turn'] = 0;
    if (this.aiming) {
      // While aiming, the stick only aims: letting it go jumps
      if (Math.hypot(stick.x, stick.y) < RELEASE) {
        this.aiming = false;
        teleport = true;
      }
    } else if (stick.y > AIM_PRESS && Math.abs(stick.x) < stick.y) {
      this.aiming = true;
      this.turnArmed = false;
    } else if (this.turnArmed && Math.abs(stick.x) > TURN_PRESS) {
      turn = stick.x > 0 ? 1 : -1;
      this.turnArmed = false;
    }
    if (!this.aiming && Math.hypot(stick.x, stick.y) < RELEASE) this.turnArmed = true;

    const doorDown = !!(left?.trigger || right?.trigger || left?.primary || right?.primary);
    const door = doorDown && !this.doorHeld;
    this.doorHeld = doorDown;
    const helpDown = !!(left?.secondary || right?.secondary);
    const toggleHelp = helpDown && !this.helpHeld;
    this.helpHeld = helpDown;

    return { move, run, turn, aiming: this.aiming, teleport, door, toggleHelp };
  }

  /** Forget held buttons (session started or ended). */
  reset(): void {
    this.turnArmed = true;
    this.aiming = false;
    this.doorHeld = false;
    this.helpHeld = false;
  }
}

// ---------------------------------------------------------------- fingers

/** Where the thumb rests on the controller's face (from the touch sensors). */
export type ThumbSpot = 'stick' | 'primary' | 'secondary' | 'rest';

/**
 * What the fingers do on one controller: Quest Touch controllers sense a finger resting on the trigger,
 * the stick, A / B (X / Y) and the thumb rest even before anything is pressed. The grip has no sensor,
 * only how far it is squeezed.
 */
export interface FingerState {
  /** How far the trigger is pulled (0 … 1). */
  readonly trigger: number;
  /** The index finger lies on the trigger (else it points). */
  readonly triggerTouched: boolean;
  /** How far the grip is squeezed (0 … 1). */
  readonly squeeze: number;
  /** Where the thumb lies, or null if it is lifted. */
  readonly thumb: ThumbSpot | null;
  /** The thumb presses its button or the stick down. */
  readonly thumbPressed: boolean;
  /** Stick deflection without dead zone (x = right, y = forward), to tilt the stick of the model. */
  readonly stick: Vec2;
}

const buttonValue = (gamepad: GamepadLike, index: number): number => {
  const button = gamepad.buttons[index];
  if (!button) return 0;
  return Math.max(button.pressed ? 1 : 0, Math.min(1, Math.max(0, button.value ?? 0)));
};

/** A button counts as touched when its sensor says so, or when it is pressed (controllers without sensors). */
const touched = (gamepad: GamepadLike, index: number): boolean => {
  const button = gamepad.buttons[index];
  return !!button && (!!button.touched || button.pressed || (button.value ?? 0) > 0.05);
};

/**
 * Reads the fingers from an "xr-standard" gamepad: 0 trigger, 1 grip, 3 stick, 4 A / X, 5 B / Y and on
 * Quest controllers 6 the thumb rest. A pressed button wins over one only touched.
 */
export function readFingers(gamepad: GamepadLike): FingerState {
  const axes = gamepad.axes;
  const [x, y] = axes.length >= 4 ? [axes[2] ?? 0, axes[3] ?? 0] : [axes[0] ?? 0, axes[1] ?? 0];
  // B / Y before A / X: on a Quest controller a thumb on B / Y usually touches the sensor of A / X too
  // (it lies in between), while a thumb on A / X rarely reaches B / Y
  const spots: readonly [ThumbSpot, number][] = [
    ['stick', 3],
    ['secondary', 5],
    ['primary', 4],
    ['rest', 6],
  ];
  const pressedSpot = spots.find(([, index]) => pressed(gamepad, index));
  // Pushing the stick without its sensor reporting a touch still means the thumb is on it
  const stickMoved = Math.hypot(x, y) > STICK_DEADZONE;
  const touchedSpot = spots.find(([spot, index]) => touched(gamepad, index) || (spot === 'stick' && stickMoved));
  const spot = pressedSpot ?? touchedSpot;
  return {
    trigger: buttonValue(gamepad, 0),
    triggerTouched: touched(gamepad, 0),
    squeeze: buttonValue(gamepad, 1),
    thumb: spot ? spot[0] : null,
    thumbPressed: !!pressedSpot,
    stick: { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, -y)) },
  };
}
