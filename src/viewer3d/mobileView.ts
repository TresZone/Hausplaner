import type { Camera } from 'three';
import { Vector3, Quaternion } from 'three';
import type { QualityLevel } from './renderSettings';

/**
 * How the picture is drawn, from the fewest pixels to the most: `moving` is where every motion begins. A phone
 * that keeps up gets smooth edges (`smooth`), more pixels (`fine`) and finally the same picture as at rest
 * (`sharp`); one that does not goes down to `limited` and `strained`. `still`: the view rests.
 */
export type MobilePhase = 'strained' | 'limited' | 'moving' | 'smooth' | 'fine' | 'sharp' | 'still';

// CSS pixels and internal shading resolution are separate on a Retina display.
// Limit landscape/tablet buffers as well as the ratio on portrait phones.
const scale: Record<QualityLevel, Record<'strained' | 'limited' | 'moving' | 'fine' | 'still', number>> = {
  low: { strained: 0.95, limited: 1.1, moving: 1.25, fine: 1.5, still: 1.75 },
  medium: { strained: 1, limited: 1.15, moving: 1.35, fine: 1.6, still: 1.9 },
  high: { strained: 1.05, limited: 1.2, moving: 1.5, fine: 1.75, still: 2 },
};
const mostPixels = { strained: 430_000, limited: 590_000, moving: 880_000, fine: 1_200_000, still: 1_550_000 };
export function mobileRatio(level: QualityLevel, phase: MobilePhase, dpr: number, width: number, height: number) {
  const area = Math.max(1, width * height);
  const size = phase === 'smooth' ? 'moving' : phase === 'sharp' ? 'still' : phase;
  return Math.min(dpr || 1, scale[level][size], Math.sqrt(mostPixels[size] / area));
}

/** Steps up while the pictures keep coming. */
const GAINS = ['moving', 'smooth', 'fine', 'sharp'] as const;
/** Time between two pictures (ms) that is quick enough to try a better one, and too long to keep it (60 Hz: 17). */
const QUICK_MS = 21;
const LATE_MS = 25;
/** Without motion for this long (ms) the view rests and gets its sharp picture. */
const SETTLE_MS = 185;
/**
 * The same while an attic ladder folds: the sharp picture takes longest, and at every short stop the ladder
 * would hesitate for it.
 */
const SETTLE_FOLDING_MS = 700;
/** Quick pictures before the next step up; doubles whenever that step turned out to be too much. */
const PATIENCE = 30;
const LONGEST_PATIENCE = 1920;

// Use actual camera changes, including touch rotation, stairs, jumping and
// orbit damping. Joystick state alone would miss most of these movements.
export class MobileFrames {
  private eye = new Vector3();
  private look = new Quaternion();
  private lastMotion = -Infinity;
  private started = false;
  private slow = 0;
  private fast = 0;
  private limited = false;
  private strained = false;
  /** Index in GAINS; kept while standing, so the next step starts with the picture that worked. */
  private gain = 0;
  private quick = 0;
  private late = 0;
  private patience = PATIENCE;
  private sinceGain = Infinity;
  phase: MobilePhase = 'still';

  reset() {
    this.started = false;
    this.lastMotion = -Infinity;
    this.phase = 'still';
    this.slow = this.fast = 0;
    this.limited = this.strained = false;
    this.gain = this.quick = this.late = 0;
    this.patience = PATIENCE;
    this.sinceGain = Infinity;
  }

  /**
   * Still too slow with fewer pixels: go down one more step until the motion has been smooth for a while.
   * Costs nothing to switch, unlike a simpler house, which would have to be built first.
   */
  strain() {
    if (!this.limited) return;
    this.strained = true;
    this.fast = 0;
  }

  /**
   * From outside every swipe starts with the usual picture again: a phone that was slow for a moment, or on the walk
   * before, would otherwise show a coarse house for good. On a walk the view rests at every stop, so it remembers.
   */
  forgive() {
    if (this.phase !== 'still') return;
    this.limited = this.strained = false;
    this.slow = this.fast = 0;
  }

  /** `folding`: something is moving slowly in front of the eye (an attic ladder). */
  update(camera: Camera, now: number, dirty: boolean, folding = false): boolean {
    const moved =
      this.started &&
      (camera.position.distanceToSquared(this.eye) > 1e-12 || 1 - Math.abs(camera.quaternion.dot(this.look)) > 1e-12);
    if (!this.started || moved) {
      this.eye.copy(camera.position);
      this.look.copy(camera.quaternion);
    }
    const first = !this.started;
    this.started = true;
    if (moved) {
      const dt = now - this.lastMotion;
      if (dt > 0 && dt < 220 && this.phase !== 'still') {
        if (!this.limited) this.judgeGain(dt);
        if (!this.gain) this.judgePressure(dt);
      }
      this.lastMotion = now;
      this.phase = this.strained ? 'strained' : this.limited ? 'limited' : GAINS[this.gain]!;
      return true;
    }
    // Render a single sharp frame on settling. Continue input/physics updates
    // while stationary, but do not keep redrawing the entire house.
    if (this.phase !== 'still' && now - this.lastMotion >= (folding ? SETTLE_FOLDING_MS : SETTLE_MS)) {
      this.phase = 'still';
      return true;
    }
    return first || dirty;
  }

  /** The browser never says how much the graphics chip has left: try the next step and take it back if pictures get lost. */
  private judgeGain(dt: number) {
    this.sinceGain++;
    this.quick = dt < QUICK_MS ? this.quick + 1 : Math.max(0, this.quick - 10);
    this.late = dt > LATE_MS ? this.late + (dt > 2 * LATE_MS ? 2 : 1) : Math.max(0, this.late - 0.2);
    if (this.gain && this.late >= 5) {
      if (this.sinceGain < this.patience) this.patience = Math.min(2 * this.patience, LONGEST_PATIENCE);
      this.gain--;
      this.quick = this.late = this.slow = 0;
    } else if (this.gain < GAINS.length - 1 && this.quick >= this.patience) {
      this.gain++;
      this.quick = this.late = this.slow = this.sinceGain = 0;
    }
  }

  private judgePressure(dt: number) {
    // Hysteresis keeps the render target stable during brief stalls.
    this.slow = dt > 36 ? this.slow + 1 : Math.max(0, this.slow - 1);
    this.fast = dt < 24 ? this.fast + 1 : 0;
    if (!this.limited && this.slow >= 9) {
      this.limited = true;
      this.fast = this.quick = 0;
    }
    if (this.limited && this.fast >= 54) {
      // Back up one step at a time
      if (this.strained) this.strained = false;
      else this.limited = false;
      this.slow = this.fast = 0;
    }
  }
}
