import type { Camera } from 'three';
import { Vector3, Quaternion } from 'three';
import type { QualityLevel } from './renderSettings';

export type MobilePhase = 'moving' | 'limited' | 'strained' | 'still';

// CSS pixels and internal shading resolution are separate on a Retina display.
// Limit landscape/tablet buffers as well as the ratio on portrait phones.
const scale = {
  low: { moving: 1.25, limited: 1.1, strained: 0.95, still: 1.75 },
  medium: { moving: 1.35, limited: 1.15, strained: 1, still: 1.9 },
  high: { moving: 1.5, limited: 1.2, strained: 1.05, still: 2 },
};
export function mobileRatio(level: QualityLevel, phase: MobilePhase, dpr: number, width: number, height: number) {
  const area = Math.max(1, width * height);
  const maxPixels = phase === 'still' ? 1_550_000 : phase === 'limited' ? 590_000 : phase === 'strained' ? 430_000 : 880_000;
  return Math.min(dpr || 1, scale[level][phase], Math.sqrt(maxPixels / area));
}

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
  phase: MobilePhase = 'still';

  reset() {
    this.started = false;
    this.lastMotion = -Infinity;
    this.phase = 'still';
    this.slow = this.fast = 0;
    this.limited = this.strained = false;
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

  /** `animating`: something large moves for seconds in front of a resting camera. It needs every frame, like walking. */
  update(camera: Camera, now: number, dirty: boolean, animating = false): boolean {
    const moved =
      this.started &&
      (animating || camera.position.distanceToSquared(this.eye) > 1e-12 || 1 - Math.abs(camera.quaternion.dot(this.look)) > 1e-12);
    if (!this.started || moved) {
      this.eye.copy(camera.position);
      this.look.copy(camera.quaternion);
    }
    const first = !this.started;
    this.started = true;
    if (moved) {
      const dt = now - this.lastMotion;
      if (dt > 0 && dt < 220 && this.phase !== 'still') {
        // Hysteresis keeps the render target stable during brief stalls.
        this.slow = dt > 36 ? this.slow + 1 : Math.max(0, this.slow - 1);
        this.fast = dt < 24 ? this.fast + 1 : 0;
        if (!this.limited && this.slow >= 9) {
          this.limited = true;
          this.fast = 0;
        }
        if (this.limited && this.fast >= 54) {
          // Back up one step at a time
          if (this.strained) this.strained = false;
          else this.limited = false;
          this.slow = this.fast = 0;
        }
      }
      this.lastMotion = now;
      this.phase = this.strained ? 'strained' : this.limited ? 'limited' : 'moving';
      return true;
    }
    // Render a single sharp frame on settling. Continue input/physics updates
    // while stationary, but do not keep redrawing the entire house.
    if (this.phase !== 'still' && now - this.lastMotion >= 185) {
      this.phase = 'still';
      return true;
    }
    return first || dirty;
  }
}
