import type { ParcelData } from '../../model/parcels';
import { isInHessen, latLonToUtm32 } from '../../utils/utm';
import { type AddressResult, searchAddress } from './addressSearch';
import { findParcelsByAddress } from './alkis';
import { type Fetcher, OnlineError } from './onlineFetch';

/**
 * The address search of the plot dialog in one step: OpenStreetMap turns the address into a place. Where it only
 * knows the street and not the house number (common for newer houses), the official addresses of the parcels in
 * the land registry of Hessen are searched right away, and the parcels found there are offered directly.
 */

export interface PlotAddressSearch {
  /** Places with the house number (or without one asked for): the parcel under the place is loaded. */
  readonly places: readonly AddressResult[];
  /** Parcels with the address found in the land registry, nearest first. */
  readonly parcels: readonly ParcelData[];
  /** The street and number that OpenStreetMap does not know and the land registry was searched for. */
  readonly missing?: { readonly street: string; readonly number: string };
  /** The land registry could not be searched (e.g. server error); the other results are still there. */
  readonly registryFailed?: boolean;
}

/** At most this many streets of the same name are looked up in the land registry (e.g. in several villages). */
const MAX_STREETS = 3;

export async function searchPlotByAddress(
  mode: 'offline' | 'online',
  query: string,
  options: { signal?: AbortSignal; fetcher?: Fetcher; onRegistrySearch?: () => void } = {},
): Promise<PlotAddressSearch> {
  const hits = (await searchAddress(mode, query, options)).filter(isInHessen);
  const streetsOnly = hits.filter((hit) => hit.missingNumber && hit.street).slice(0, MAX_STREETS);
  const places = hits.filter((hit) => !(hit.missingNumber && hit.street));
  const first = streetsOnly[0];
  if (!first) return { places, parcels: [] };

  options.onRegistrySearch?.();
  const missing = { street: first.street!, number: first.missingNumber! };
  const parcels: ParcelData[] = [];
  let registryFailed = false;
  for (const hit of streetsOnly) {
    try {
      const found = await findParcelsByAddress(mode, latLonToUtm32(hit), hit.street!, hit.missingNumber!, options);
      parcels.push(...found);
    } catch (error) {
      if (error instanceof OnlineError && error.kind === 'server') registryFailed = true;
      else throw error;
    }
  }
  return { places, parcels: uniqueParcels(parcels), missing, ...(registryFailed ? { registryFailed } : {}) };
}

/** The same parcel can be found from two street points: keep it once. */
function uniqueParcels(parcels: readonly ParcelData[]): ParcelData[] {
  const seen = new Set<string>();
  return parcels.filter((parcel) => {
    const first = parcel.ring[0];
    const key = `${parcel.district ?? ''}|${parcel.flur ?? ''}|${parcel.number ?? ''}|${first ? `${first.easting.toFixed(1)},${first.northing.toFixed(1)}` : ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
