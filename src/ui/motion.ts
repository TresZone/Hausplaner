import { useEffect, useState } from 'react';

/** How long a closing screen (welcome) fades out before it is removed, in ms. Matches styles.css. */
export const EXIT_MS = 200;
/** How long the welcome screen takes to be torn off and fly away, in ms. Matches "sheet-away" in styles.css. */
export const WELCOME_EXIT_MS = 720;
/** How long the start animation of the app runs, in ms (longest delay plus duration in styles.css). */
export const ENTRANCE_MS = 900;

/** True when the device asks for less motion (iOS/Android/Windows accessibility setting). */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/** Duration to wait for an animation: 0 when the device asks for less motion (the CSS then skips it too). */
export function motionDuration(ms: number): number {
  return prefersReducedMotion() ? 0 : ms;
}

/**
 * Keeps an element mounted for a short exit animation after `open` turns false.
 * `present`: render it; `leaving`: it is on its way out (add the CSS class, ignore taps).
 */
export function useExitTransition(open: boolean, ms = EXIT_MS): { present: boolean; leaving: boolean } {
  const [shown, setShown] = useState(open);
  // Adjusting state while rendering (React's pattern for "state derived from a prop change"):
  // reopening shows it again at once, without an extra frame.
  if (open && !shown) setShown(true);
  useEffect(() => {
    if (open || !shown) return;
    const timer = window.setTimeout(() => setShown(false), motionDuration(ms));
    return () => window.clearTimeout(timer);
  }, [open, shown, ms]);
  return { present: open || shown, leaving: !open && shown };
}

/** True for the first moments after mounting: the app plays its start animation once, not on every re-layout. */
export function useEntrance(ms = ENTRANCE_MS): boolean {
  const [entering, setEntering] = useState(() => !prefersReducedMotion());
  useEffect(() => {
    if (!entering) return;
    const timer = window.setTimeout(() => setEntering(false), ms);
    return () => window.clearTimeout(timer);
  }, [entering, ms]);
  return entering;
}
