import type { ParcelData } from '../../model/parcels';
import { isInHessen, latLonToUtm32 } from '../../utils/utm';
import { type AddressResult, searchAddress, wantedHouseNumber } from './addressSearch';
import { findParcelsByAddress, TOWN_RADIUS } from './alkis';
import { errorReason, type Fetcher, isTemporary, OnlineError, wait } from './onlineFetch';

/**
 * The address search of the plot dialog in one step: OpenStreetMap turns the address into a place. Where it only
 * knows the street and not the house number (common for newer houses), the official addresses of the parcels in
 * the land registry of Hessen are searched right away, and the parcels found there are offered directly.
 * Where OpenStreetMap does not find the address at all (or only a street of the same name somewhere else), the
 * town or postcode of the address is looked up instead and the land registry is searched around it.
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
  /** Why it could not be searched, e.g. "Das Kataster Hessen ist gerade gestört (503)". */
  readonly registryError?: string;
}

/** At most this many streets of the same name are looked up in the land registry (e.g. in several villages). */
const MAX_STREETS = 3;

/** A request refused for the moment (too many requests, server busy) is tried once more after this pause (ms). */
export const RETRY_DELAY_MS = 2000;

/** Runs a request; if it fails for a reason that often passes by itself, waits a moment and tries once more. */
async function withRetry<T>(job: () => Promise<T>, signal?: AbortSignal, delay = RETRY_DELAY_MS): Promise<T> {
  try {
    return await job();
  } catch (error) {
    if (!isTemporary(error) || signal?.aborted) throw error;
    await wait(delay);
    if (signal?.aborted) throw new OnlineError('Abgebrochen.', 'aborted');
    return job();
  }
}

/** An address split into street, house number and town: "Musterweg 7, 35390 Gießen". */
export interface AddressParts {
  readonly street: string;
  readonly number: string;
  /** Town and/or postcode; empty if the address has none. */
  readonly place: string;
}

/**
 * Splits a typed address at its house number: "Musterweg 7 35390 Gießen", "Musterweg 7a, Gießen" or
 * "Gießen, Musterweg 7". Null without a street or house number.
 */
export function splitAddress(query: string): AddressParts | null {
  const text = query.trim().replace(/\s+/g, ' ');
  const match = /^(.*?)[\s,]+(\d{1,4}(?:\s?[a-zA-Z])?)(?=$|[\s,])[\s,]*(.*)$/.exec(text);
  if (!match) return null;
  let street = match[1]!.trim();
  let place = match[3]!.trim();
  const number = match[2]!.replace(/\s+/g, '').toLowerCase();
  // "Gießen, Musterweg 7": the town comes first
  if (!place && street.includes(',')) {
    const comma = street.lastIndexOf(',');
    place = street.slice(0, comma).trim();
    street = street.slice(comma + 1).trim();
  }
  street = street.replace(/,+$/, '').trim();
  if (street.length < 3 || /^\d/.test(street)) return null;
  return { street, number, place: place.replace(/^,+|,+$/g, '').trim() };
}

/** True if a hit of OpenStreetMap is the house that was asked for (same house number). */
const isWantedHouse = (hit: AddressResult, wanted: string | undefined) =>
  wanted !== undefined && hit.houseNumber !== undefined && hit.houseNumber.replace(/\s+/g, '').toLowerCase() === wanted;

export async function searchPlotByAddress(
  mode: 'offline' | 'online',
  query: string,
  options: { signal?: AbortSignal; fetcher?: Fetcher; onRegistrySearch?: () => void; retryDelayMs?: number } = {},
): Promise<PlotAddressSearch> {
  const hits = (await searchAddress(mode, query, options)).filter(isInHessen);
  const streetsOnly = hits.filter((hit) => hit.missingNumber && hit.street).slice(0, MAX_STREETS);
  const places = hits.filter((hit) => !(hit.missingNumber && hit.street));
  const wanted = wantedHouseNumber(query);
  const parts = splitAddress(query);
  // OpenStreetMap found the house itself, or no house number was asked for: nothing more to search
  if (!wanted || places.some((hit) => isWantedHouse(hit, wanted))) return { places, parcels: [] };
  const first = streetsOnly[0];
  if (!first && !parts) return { places, parcels: [] };

  options.onRegistrySearch?.();
  const missing = first ? { street: first.street!, number: first.missingNumber! } : { street: parts!.street, number: parts!.number };
  const parcels: ParcelData[] = [];
  let registryError: string | undefined;
  // A server still busy after the second try: the next searches would only fail the same way
  let serverDown = false;
  const searchRegistry = async (job: () => Promise<readonly ParcelData[]>) => {
    if (serverDown) return;
    try {
      parcels.push(...(await withRetry(job, options.signal, options.retryDelayMs)));
    } catch (error) {
      if (!(error instanceof OnlineError && error.kind === 'server')) throw error;
      registryError = errorReason(error);
      serverDown = isTemporary(error);
    }
  };
  for (const hit of streetsOnly) {
    await searchRegistry(() => findParcelsByAddress(mode, latLonToUtm32(hit), hit.street!, hit.missingNumber!, options));
  }
  // Nothing at the street OpenStreetMap knows (or it knows none): search the whole municipality instead. First
  // around a place of the first answer (the street, the town or the postcode area), so no second request goes to
  // the address search; if that finds nothing either, the town or postcode of the typed address is looked up.
  const searchAround = (center: AddressResult) =>
    findParcelsByAddress(mode, latLonToUtm32(center), parts!.street, parts!.number, { ...options, radius: TOWN_RADIUS });
  const known = [...streetsOnly, ...places][0];
  if (parcels.length === 0 && parts && known) await searchRegistry(() => searchAround(known));
  if (parcels.length === 0 && parts?.place) {
    await searchRegistry(async () => {
      const town = (await searchAddress(mode, parts.place, options)).filter(isInHessen)[0];
      return town ? searchAround(town) : [];
    });
  }
  const failed = parcels.length === 0 && registryError !== undefined;
  return { places, parcels: uniqueParcels(parcels), missing, ...(failed ? { registryFailed: true, registryError } : {}) };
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
