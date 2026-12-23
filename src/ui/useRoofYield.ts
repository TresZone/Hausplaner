import { useEffect, useRef, useState } from 'react';
import type { RoofSite } from '../model/buildingParts';
import type { SolarYield } from '../model/solarYield';
import type { Floor, Project, Roof } from '../model/types';
import { roofYieldSteps } from '../viewer3d/roofYield';

/** Wait this long after a change (ms), so dragging a tree does not start the calculation over and over. */
const PAUSE = 250;
/** Calculate at most this long at a stretch (ms), so the page keeps reacting on phones. */
const SLICE = 12;

/**
 * Yearly yield of the modules on a roof with the shade around it, calculated in the background. `current` is
 * false while the shown result belongs to an earlier state of the plan.
 */
export function useRoofYield(project: Project, floor: Floor, roof: Roof, site?: RoofSite | null): { result: SolarYield | null; current: boolean } {
  const [state, setState] = useState<{ result: SolarYield | null; project: Project | null }>({ result: null, project: null });
  // The site is derived from the project; a new object with every render must not start over
  const latest = useRef({ floor, roof, site });
  latest.current = { floor, roof, site };
  useEffect(() => {
    let steps: ReturnType<typeof roofYieldSteps> | null = null;
    let timer = window.setTimeout(run, PAUSE);
    function run() {
      const { floor, roof, site } = latest.current;
      steps ??= roofYieldSteps(project, floor, roof, site);
      const end = performance.now() + SLICE;
      do {
        const step = steps.next();
        if (step.done) {
          setState({ result: step.value, project });
          return;
        }
      } while (performance.now() < end);
      timer = window.setTimeout(run, 0);
    }
    return () => window.clearTimeout(timer);
  }, [project]);
  return { result: state.result, current: state.project === project };
}
