import type { ParcelData } from '../../model/parcels';
import type { Utm } from '../../utils/utm';
import { type BackupOptions, backupParcels } from './alkis';
import { loadInspireBuildings } from './inspireSurroundings';

/**
 * A simple map for choosing the plot when the map server refuses the device: the outlines of the parcels and
 * houses, drawn by the app, from the services that stand in for the land registry (see alkis.ts). Sent: only a
 * map rectangle.
 */
export interface MapOutlines {
  readonly center: Utm;
  /** Half the width of the loaded square (m). */
  readonly radius: number;
  readonly parcels: readonly ParcelData[];
  readonly houses: ReadonlyArray<readonly Utm[]>;
}

/** Largest square that is loaded (half its width, m): about 300 parcels in a town. */
export const MAX_OUTLINE_RADIUS = 200;

/** True if the loaded outlines still cover the square around `center` (± radius m). */
export const coversView = (outlines: MapOutlines, center: Utm, radius: number): boolean =>
  Math.max(Math.abs(center.easting - outlines.center.easting), Math.abs(center.northing - outlines.center.northing)) + radius <= outlines.radius;

/** Loads parcels and houses around a point; without the houses the parcels are enough to choose one. */
export async function loadMapOutlines(mode: 'offline' | 'online', center: Utm, radius: number, options: BackupOptions = {}): Promise<MapOutlines> {
  const [parcels, houses] = await Promise.all([
    backupParcels(mode, center, radius, options),
    loadInspireBuildings(mode, center, radius, options).catch(() => []),
  ]);
  return { center, radius, parcels, houses: houses.map((house) => house.ring) };
}
