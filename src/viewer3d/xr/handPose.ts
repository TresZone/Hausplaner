import type { Vec2 } from '../../utils/vec2';
import type { Vec3 } from './locomotion';
import type { ThumbSpot } from './vrInput';

/**
 * Shape of the controller and of the hand holding it, without three.js. All in meters, in the grip space
 * of a RIGHT controller as WebXR defines it: the origin is the middle of the fist, the handle runs along
 * z (−z towards the thumb, i.e. up), +x points out of the back of the hand, −y forward (where the index
 * finger points). The left controller is the mirror image (x → −x).
 */

/** Where things are on the controller (right hand). Face spots are given on the untilted head, see onHead. */
export const CONTROLLER_LAYOUT = {
  /** The head with the face sits on top of the handle at `headPivot`, tilted back by `headTilt` (radians). */
  headPivot: { x: 0, y: -0.004, z: -0.045 },
  headTilt: 0.55,
  /** Height of the face with stick and buttons (along −z, before the tilt). */
  faceZ: -0.066,
  /**
   * Spots on the face (x, y) where the thumb rests. Like on the real Quest controller the stick sits on the
   * outer side (+x, the back of the hand) and A / B (X / Y) on the inner side, towards the other hand.
   */
  thumbSpots: {
    stick: { x: 0.011, y: -0.02 },
    primary: { x: -0.012, y: -0.004 },
    secondary: { x: -0.018, y: -0.022 },
    rest: { x: 0.012, y: 0.006 },
  } satisfies Record<ThumbSpot, Vec2>,
  /** Small menu / home button below the buttons. */
  menu: { x: -0.004, y: 0.011 },
  /** Trigger under the front of the head, sticking out in front of the handle (the index finger's place). */
  trigger: { x: 0, y: -0.044, z: -0.047 },
  /** How far the trigger moves back towards the handle when pulled all the way. */
  triggerTravel: 0.006,
  /** Radius of the trigger's rounded front. */
  triggerRadius: 0.0065,
  /** Grip button on the inner front of the handle (middle finger). */
  grip: { x: -0.015, y: -0.014, z: -0.006 },
  /** Radius of the handle. */
  handleRadius: 0.019,
} as const;

/**
 * A point of the head (face, buttons, stick) in grip space: on a Quest controller the face is not square to
 * the handle but tilted back towards the player, so it faces them while the handle leans forward.
 */
export function onHead(point: Vec3): Vec3 {
  const { headPivot: pivot, headTilt: tilt } = CONTROLLER_LAYOUT;
  const dy = point.y - pivot.y;
  const dz = point.z - pivot.z;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  return { x: point.x, y: pivot.y + dy * cos - dz * sin, z: pivot.z + dy * sin + dz * cos };
}

/** A finger wrapping around the handle: it lies in the plane z = `z`, starting at its knuckle. */
export interface FingerShape {
  readonly z: number;
  /** Knuckle position around the handle (radians in the x-y plane; 0 = +x, −π/2 = front). */
  readonly angle: number;
  /** Distance of the finger's middle line from the handle's axis when it wraps around it. */
  readonly radius: number;
  /** Lengths of the three bones from the knuckle to the tip. */
  readonly lengths: readonly number[];
  /** How much further out (radians) the first bone points when the finger is stretched. */
  readonly open: number;
  /** Thickness (radius) of the finger. */
  readonly thickness: number;
}

const wrap = 0.019 + 0.0095;

/** Index, middle, ring and little finger (right hand). The index finger sits at the trigger. */
export const FINGERS: readonly FingerShape[] = [
  { z: -0.046, angle: -0.6, radius: wrap, lengths: [0.027, 0.021, 0.019], open: 0.85, thickness: 0.0085 },
  { z: -0.018, angle: -0.6, radius: wrap, lengths: [0.029, 0.022, 0.02], open: 0.45, thickness: 0.0088 },
  { z: 0.004, angle: -0.6, radius: wrap, lengths: [0.027, 0.021, 0.019], open: 0.45, thickness: 0.0083 },
  { z: 0.024, angle: -0.65, radius: wrap - 0.001, lengths: [0.022, 0.017, 0.016], open: 0.45, thickness: 0.0074 },
];

/**
 * Joints of a finger in its plane (knuckle, two joints, tip) for a curl from 0 (stretched) to 1 (closed
 * around the handle). Closed, the bones are chords of the circle around the handle, so the finger lies on
 * it; less curled, every bend opens up and the finger moves outward, never into the handle.
 */
export function fingerJoints(finger: FingerShape, curl: number): Vec2[] {
  const c = Math.min(1, Math.max(0, curl));
  const { angle, radius, lengths } = finger;
  // Closed: the bone directions of the chords going around the handle (decreasing angle = towards the front)
  let theta = angle;
  const closed = lengths.map((length) => {
    const arc = length / radius;
    const direction = theta - Math.PI / 2 - arc / 2;
    theta -= arc;
    return { direction, chord: 2 * radius * Math.sin(arc / 2) };
  });
  const first = closed[0]!.direction;
  const start = first + finger.open * (1 - c);
  const points: Vec2[] = [{ x: radius * Math.cos(angle), y: radius * Math.sin(angle) }];
  lengths.forEach((length, i) => {
    const bone = closed[i]!;
    const direction = start + c * (bone.direction - first);
    const size = length + (bone.chord - length) * c;
    const last = points[points.length - 1]!;
    points.push({ x: last.x + Math.cos(direction) * size, y: last.y + Math.sin(direction) * size });
  });
  return points;
}

/** Joints of a finger from its knuckle: the first bone points along `start`, each next one bends by `bend` (radians, towards −angle). */
export function fingerChain(knuckle: Vec2, lengths: readonly number[], start: number, bend: number): Vec2[] {
  const points: Vec2[] = [knuckle];
  lengths.forEach((length, i) => {
    const direction = start - i * bend;
    const last = points[points.length - 1]!;
    points.push({ x: last.x + Math.cos(direction) * length, y: last.y + Math.sin(direction) * length });
  });
  return points;
}

/**
 * Start direction and even bend of a finger so that its TIP ends exactly at `target` (if it can reach it):
 * the more it bends, the shorter its reach, so the bend is found by halving the interval.
 */
export function reachWithTip(knuckle: Vec2, lengths: readonly number[], target: Vec2): { start: number; bend: number } {
  const reach = (bend: number) => {
    const tip = fingerChain({ x: 0, y: 0 }, lengths, 0, bend).at(-1)!;
    return { length: Math.hypot(tip.x, tip.y), angle: Math.atan2(tip.y, tip.x) };
  };
  const distance = Math.hypot(target.x - knuckle.x, target.y - knuckle.y);
  let low = 0;
  let high = 1.5;
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2;
    if (reach(middle).length > distance) low = middle;
    else high = middle;
  }
  const bend = (low + high) / 2;
  return { start: Math.atan2(target.y - knuckle.y, target.x - knuckle.x) - reach(bend).angle, bend };
}

/** Index finger pointing forward, nearly straight (while it is off the trigger). */
const INDEX_POINTING = { start: -1.45, bend: 0.12 };

/** Where the centre of the index fingertip rests on the trigger's front (`pull` 0 … 1 moves it back with the trigger). */
export function triggerFingertip(pull: number): Vec2 {
  const { trigger, triggerTravel, triggerRadius } = CONTROLLER_LAYOUT;
  return { x: trigger.x, y: trigger.y + triggerTravel * pull - triggerRadius - FINGERS[0]!.thickness };
}

/**
 * Joints of the index finger (in its plane): `onTrigger` 0 = pointing, 1 = resting on the trigger with the
 * fingertip on its front, `pull` 0 … 1 = how far the trigger is pulled (the tip follows it back).
 */
export function indexJoints(onTrigger: number, pull: number): Vec2[] {
  const index = FINGERS[0]!;
  const knuckle = { x: index.radius * Math.cos(index.angle), y: index.radius * Math.sin(index.angle) };
  const touching = reachWithTip(knuckle, index.lengths, triggerFingertip(pull));
  const t = Math.min(1, Math.max(0, onTrigger));
  return fingerChain(
    knuckle,
    index.lengths,
    INDEX_POINTING.start + (touching.start - INDEX_POINTING.start) * t,
    INDEX_POINTING.bend + (touching.bend - INDEX_POINTING.bend) * t,
  );
}

/** Curl of middle, ring and little finger: holding the handle loosely, closed when the grip is squeezed. */
export const gripCurl = (squeeze: number): number => 0.72 + 0.28 * squeeze;

/** Where the thumb's base joint is (right hand). */
export const THUMB_BASE: Vec3 = { x: 0.03, y: 0.012, z: -0.04 };

/** Where the thumb tip goes: on its spot (pressed a little deeper) or lifted above the face. */
export function thumbTarget(spot: ThumbSpot | null, pressed: boolean): Vec3 {
  if (!spot) return onHead({ x: 0.018, y: 0.014, z: CONTROLLER_LAYOUT.faceZ - 0.024 });
  const { x, y } = CONTROLLER_LAYOUT.thumbSpots[spot];
  return onHead({ x, y, z: CONTROLLER_LAYOUT.faceZ - (pressed ? 0.006 : 0.009) });
}

/** Middle joint of the thumb between its base and its tip: bulging outward and up like a real thumb. */
export function thumbMiddle(tip: Vec3): Vec3 {
  return {
    x: (THUMB_BASE.x + tip.x) / 2 + 0.012,
    y: (THUMB_BASE.y + tip.y) / 2 + 0.004,
    z: (THUMB_BASE.z + tip.z) / 2 - 0.008,
  };
}

/** Mirrors a point of the right hand to the left one. */
export const mirrorFor = (handedness: 'left' | 'right', point: Vec3): Vec3 => (handedness === 'left' ? { ...point, x: -point.x } : point);

// ---------------------------------------------------------------- left and right swapped

/** How far (m) the left controller must be right of the right one to count as swapped (not just crossed). */
const SWAP_MARGIN = 0.08;
/** Seconds the controllers must stay swapped before the hint shows (crossing the arms briefly is fine). */
const SWAP_SHOW_AFTER = 1.5;
/** Seconds they must be right again before the hint goes. */
const SWAP_HIDE_AFTER = 0.6;

/** Sideways position (m, + = right) of a point seen from the head, which looks along −z of `orientation`. */
export function sideOfHead(head: Vec3, orientation: { x: number; y: number; z: number; w: number }, point: Vec3): number {
  const v = { x: point.x - head.x, y: point.y - head.y, z: point.z - head.z };
  // Rotate v by the inverse (conjugate) of the head's rotation and keep x
  const { x, y, z, w } = orientation;
  const qx = -x;
  const qy = -y;
  const qz = -z;
  // t = 2 · (q × v)
  const tx = 2 * (qy * v.z - qz * v.y);
  const ty = 2 * (qz * v.x - qx * v.z);
  const tz = 2 * (qx * v.y - qy * v.x);
  return v.x + w * tx + (qy * tz - qz * ty);
}

/**
 * Notices when someone holds the left controller in the right hand and vice versa: the left one stays
 * clearly right of the right one for a moment.
 */
export class HandSwapDetector {
  private swappedFor = 0;
  private rightFor = 0;
  private shown = false;

  /** `leftX`, `rightX`: sideways positions of the two controllers seen from the head (null if missing). */
  update(dt: number, leftX: number | null, rightX: number | null): boolean {
    if (leftX === null || rightX === null) {
      this.swappedFor = 0;
      this.rightFor = 0;
      return this.shown;
    }
    if (leftX - rightX > SWAP_MARGIN) {
      this.swappedFor += dt;
      this.rightFor = 0;
    } else {
      this.rightFor += dt;
      this.swappedFor = 0;
    }
    if (!this.shown && this.swappedFor >= SWAP_SHOW_AFTER) this.shown = true;
    if (this.shown && this.rightFor >= SWAP_HIDE_AFTER) this.shown = false;
    return this.shown;
  }

  reset(): void {
    this.swappedFor = 0;
    this.rightFor = 0;
    this.shown = false;
  }
}
