import type { Camera } from 'three';
import { Vector3, Quaternion } from 'three';
import type { QualityLevel } from './renderSettings';

/**
 * How the picture is drawn, from the fewest pixels to the most: `moving` is where every motion begins. A phone
 * that does not keep up goes down to `limited` and `strained`. In motion the pictures are put together to the full
 * size (temporal.ts), so all of these look alike, and trying out more pixels would only lose pictures now and then.
 * `still`: the view rests.
 */
export type MobilePhase = 'strained' | 'limited' | 'moving' | 'still';

// CSS pixels and internal shading resolution are separate on a Retina display.
// Limit landscape/tablet buffers as well as the ratio on portrait phones.
const scale: Record<QualityLevel, Record<MobilePhase, number>> = {
  low: { strained: 0.95, limited: 1.05, moving: 1.15, still: 1.75 },
  medium: { strained: 1, limited: 1.1, moving: 1.25, still: 1.9 },
  high: { strained: 1, limited: 1.15, moving: 1.35, still: 2 },
};
const mostPixels = { strained: 400_000, limited: 540_000, moving: 720_000, still: 1_550_000 };
export function mobileRatio(level: QualityLevel, phase: MobilePhase, dpr: number, width: number, height: number) {
  const area = Math.max(1, width * height);
  return Math.min(dpr || 1, scale[level][phase], Math.sqrt(mostPixels[phase] / area));
}

/** Time between two pictures (ms) that is too long to feel smooth, and short enough to go up again (60 Hz: 17). */
const LATE_MS = 27;
const QUICK_MS = 24;
/** Quick pictures before the next step up; doubles whenever that step turned out to be too much. */
const PATIENCE = 54;
const LONGEST_PATIENCE = 1728;
/** Without motion for this long (ms) the view rests and gets its sharp picture. */
const SETTLE_MS = 185;
/**
 * The same while an attic ladder folds: the sharp picture takes longest, and at every short stop the ladder
 * would hesitate for it.
 */
const SETTLE_FOLDING_MS = 700;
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
  private patience = PATIENCE;
  /** Went up again before: a second time down means that was too much. */
  private recovered = false;
  phase: MobilePhase = 'still';

  reset() {
    this.started = false;
    this.lastMotion = -Infinity;
    this.phase = 'still';
    this.slow = this.fast = 0;
    this.limited = this.strained = this.recovered = false;
    this.patience = PATIENCE;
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
      if (dt > 0 && dt < 220 && this.phase !== 'still') this.judgePressure(dt);
      this.lastMotion = now;
      this.phase = this.strained ? 'strained' : this.limited ? 'limited' : 'moving';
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

  private judgePressure(dt: number) {
    // Hysteresis keeps the render target stable during brief stalls.
    this.slow = dt > LATE_MS ? this.slow + 1 : Math.max(0, this.slow - 1);
    this.fast = dt < QUICK_MS ? this.fast + 1 : 0;
    if (!this.limited && this.slow >= 9) {
      this.limited = true;
      this.fast = 0;
      if (this.recovered) this.patience = Math.min(2 * this.patience, LONGEST_PATIENCE);
    }
    if (this.limited && this.fast >= this.patience) {
      // Back up one step at a time
      if (this.strained) this.strained = false;
      else {
        this.limited = false;
        this.recovered = true;
      }
      this.slow = this.fast = 0;
    }
  }
}
