const EVENTS = ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart'] as const;

/** Knows how long the user has not touched mouse, keyboard or screen (for work that must not get in the way). */
export class QuietTime {
  private last: number;

  constructor(private readonly target: EventTarget, private readonly now: () => number = () => performance.now()) {
    this.last = now();
    for (const type of EVENTS) target.addEventListener(type, this.touch, { capture: true, passive: true });
  }

  readonly touch = (): void => {
    this.last = this.now();
  };

  /** Time since the last input (ms). */
  get elapsed(): number {
    return this.now() - this.last;
  }

  dispose(): void {
    for (const type of EVENTS) this.target.removeEventListener(type, this.touch, { capture: true });
  }
}
