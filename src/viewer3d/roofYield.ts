import { floorRoofSite, siteCorners, type RoofSite } from '../model/buildingParts';
import { northRotation } from '../model/parcels';
import { solarLayout } from '../model/solar';
import { modulePlanes, solarYieldSteps, type SolarYield } from '../model/solarYield';
import { sunPlace } from '../model/sun';
import type { Floor, Project, Roof } from '../model/types';
import { shadeSources } from './solarObstacles';

/** Yearly yield of the modules on one roof with the shade of its surroundings, module by module; null without modules. */
export function* roofYieldSteps(
  project: Project,
  floor: Floor,
  roof: Roof,
  site: RoofSite | null = floorRoofSite(floor, roof),
): Generator<void, SolarYield | null, void> {
  const north = northRotation(project.site) ?? 0;
  const layout = solarLayout(floor, roof, north, site);
  if (!site || layout.count === 0) return null;
  const planes = modulePlanes(layout, floor.elevation);
  const corners = siteCorners(site, roof);
  const middle = { x: (corners[0]!.x + corners[2]!.x) / 2, y: (corners[0]!.y + corners[2]!.y) / 2 };
  const lowest = Math.min(...planes.map((plane) => plane.center.z - (plane.sizeUp / 2) * plane.up.z));
  yield;
  const sources = shadeSources(project, middle, lowest, north);
  return yield* solarYieldSteps(layout, floor.elevation, sources, sunPlace(project.site));
}

export function roofYield(project: Project, floor: Floor, roof: Roof, site?: RoofSite | null): SolarYield | null {
  const steps = roofYieldSteps(project, floor, roof, site);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
