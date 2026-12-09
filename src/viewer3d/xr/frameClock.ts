/**
 * Time steps for VR that match the headset's display.
 *
 * The headset shows a new picture at a fixed rhythm (72, 90 or 120 times per second) and turns the head
 * itself between frames, but not the walking: how far the player moved is baked into each picture. When the
 * step per frame varies ("this frame 9 ms, the next 13 ms" – how long the browser took, not how far apart
 * the pictures are shown), walking with the stick looks jerky although every frame arrives in time. That is
 * the judder that only shows while moving, never while looking around.
 *
 * So the step is taken from the headset's own frame times, and snapped to whole display intervals: a frame
 * shown one interval after the last moves the player by exactly one interval, a dropped frame by two.
 */

/** Longest step (s): after a pause (headset asleep) the player must not jump. */
export const MAX_XR_STEP = 0.1;

/** Display intervals (ms) the clock recognises: 60, 72, 80, 90, 120 and 144 frames per second. */
const KNOWN_INTERVALS_MS = [1000 / 144, 1000 / 120, 1000 / 90, 1000 / 80, 1000 / 72, 1000 / 60];

/** The known display interval nearest to `ms`, if it is close to one (within 12 %). */
export function nearestDisplayInterval(ms: number): number | null {
  let best: number | null = null;
  for (const interval of KNOWN_INTERVALS_MS) {
    if (Math.abs(ms - interval) / interval > 0.12) continue;
    if (best === null || Math.abs(ms - interval) < Math.abs(ms - best)) best = interval;
  }
  return best;
}

/** The average follows about this many recent frames. */
const AVERAGE_FRAMES = 30;
/** A found rhythm stays while the average is within this share of it. */
const KEEP_INTERVAL_TOLERANCE = 0.05;

export class XRFrameClock {
  private last: number | null = null;
  /** Smoothed time between frames (ms), once a few frames were seen. */
  private average: number | null = null;
  /** Frames that went into the average (it is a plain mean for the first ones, so it settles quickly). */
  private samples = 0;
  /** The display interval (ms) the frames come at, once recognised. */
  private interval: number | null = null;

  /** Forgets the past frames (VR started again). */
  reset(): void {
    this.last = null;
    this.average = null;
    this.samples = 0;
    this.interval = null;
  }

  /** The display interval in ms, if recognised (for tests and diagnostics). */
  get displayInterval(): number | null {
    return this.interval;
  }

  /** Seconds to advance for a frame with the headset's time stamp `time` (ms). */
  step(time: number): number {
    const last = this.last;
    this.last = time;
    if (last === null || !Number.isFinite(time)) return 0;
    const delta = time - last;
    if (delta <= 0) return 0;
    // Learn the rhythm from frames that arrived in time (not the dropped ones)
    if (this.interval === null || delta < this.interval * 1.5) {
      this.samples += 1;
      this.average = this.average === null ? delta : this.average + (delta - this.average) / Math.min(this.samples, AVERAGE_FRAMES);
    }
    // Keep a rhythm once found, unless the frames clearly come at another one (the headset changed its rate)
    const average = this.average ?? delta;
    if (this.interval === null || Math.abs(average - this.interval) / this.interval > KEEP_INTERVAL_TOLERANCE) {
      this.interval = nearestDisplayInterval(average) ?? this.interval;
    }
    if (this.interval === null) return Math.min(delta / 1000, MAX_XR_STEP);
    const frames = Math.max(1, Math.round(delta / this.interval));
    return Math.min((frames * this.interval) / 1000, MAX_XR_STEP);
  }
}
