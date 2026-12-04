import type { BusyTracker } from '../utils/busy';
import { useStore } from '../utils/store';

/**
 * Thin animated line at the top of the drawing / 3D area while the app is working (3D scene, textures,
 * files, exports). It fades in after a short moment, so quick jobs do not make it flicker. The animation
 * runs on the graphics chip, so it keeps moving even while the page is blocked by a long job.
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
