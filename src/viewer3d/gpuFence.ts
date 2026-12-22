/** Longest time (ms) one step may count: a hidden tab gets no frames, and its sleep must not use up a limit. */
const LONGEST_STEP = 1000;

/** Measures how long the page was really working; pauses in the background count as a single short step. */
export class AwakeTimer {
  elapsed = 0;
  private last: number;

  constructor(private readonly now: () => number = () => performance.now()) {
    this.last = now();
  }

  /** Call once per frame; returns the counted time so far (ms). */
  tick(): number {
    const time = this.now();
    this.elapsed += Math.min(time - this.last, LONGEST_STEP);
    this.last = time;
    return this.elapsed;
  }
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Limits the GPU queue depth. Counting only submitted frames can report 100 % while
 * a slow device is still rendering the very first samples and cannot cancel.
 */
export async function waitForGPU(
  gl: WebGL2RenderingContext,
  signal: AbortSignal,
  limit: number,
  { now, pause = nextFrame }: { now?: () => number; pause?: () => Promise<void> } = {},
): Promise<void> {
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) throw Error('GPU nicht verfügbar.');
  gl.flush();
  const timer = new AwakeTimer(now);
  try {
    while (true) {
      signal.throwIfAborted();
      const state = gl.clientWaitSync(sync, 0, 0);
      if (state === gl.WAIT_FAILED) throw Error('GPU nicht verfügbar.');
      // Look at the result first: a batch that finished meanwhile is fine, however long it took.
      if (state !== gl.TIMEOUT_EXPIRED) return;
      if (timer.tick() > limit) throw Error('GPU-Zeitlimit erreicht.');
      await pause();
    }
  } finally {
    gl.deleteSync(sync);
  }
}
