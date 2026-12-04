import type { BusyTracker } from '../utils/busy';
import { useStore } from '../utils/store';

/**
 * Thin animated line at the top of the drawing / 3D area while the app is working (3D scene, textures,
 * photo, exports). It appears at once; slow jobs start only after it is on screen, so it is visible while
 * the page is blocked (where the browser allows, its runner keeps moving then, too).
 */
export function BusyBar({ busy }: { busy: BusyTracker }) {
  const active = useStore(busy, (state) => state.jobs > 0);
  if (!active) return null;
  return (
    <div className="busy-bar" role="progressbar" aria-label="Lädt …" aria-busy="true">
      <span className="busy-bar-runner" />
    </div>
  );
}
