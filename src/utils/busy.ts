import { Store } from './store';

/**
 * Tells the user that the app is working (thin animated line below the bars, see ui/BusyBar.tsx).
 *
 * Any slow job announces itself with `begin()` (and calls the returned function when done) or runs through
 * `run()`. Several jobs may overlap; the line shows while at least one is running. A job that blocks the page
 * must start only after the line has been painted (`run()` and the 3D view wait for that).
 */
export class BusyTracker extends Store<{ readonly jobs: number }> {
  constructor() {
    super({ jobs: 0 });
  }

  get active(): boolean {
    return this.get().jobs > 0;
  }

  /** Starts a job. Returns the function that ends it (calling it more than once does nothing). */
  begin(): () => void {
    this.set((state) => ({ jobs: state.jobs + 1 }));
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.set((state) => ({ jobs: Math.max(0, state.jobs - 1) }));
    };
  }

  /**
   * Runs a job with the busy line showing. The job starts only after the line could be drawn, so it appears
   * even when the job blocks the page for a while (e.g. building a large 3D scene).
   */
  async run<T>(job: () => T | Promise<T>): Promise<T> {
    const end = this.begin();
    try {
      await nextPaint();
      return await job();
    } finally {
      end();
    }
  }
}

/** Animation frames to wait so a change of the page is surely on screen (Safari on iPhones needs more than one). */
export const PAINT_FRAMES = 3;

/** Resolves after the browser has drawn the current state of the page. */
export function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      setTimeout(resolve, 0);
      return;
    }
    let left = PAINT_FRAMES;
    const tick = () => {
      left -= 1;
      if (left <= 0) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
