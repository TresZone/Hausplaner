import { HESSEN_BOUNDS, type LatLon } from '../../utils/utm';
import { type Fetcher, OnlineError, onlineFetchText, RateLimiter, wait } from './onlineFetch';

/**
 * Address → coordinates with the free address search of OpenStreetMap (Nominatim).
 * Sent: only the typed address text (and, as with every web request, the device's IP address).
 * Usage policy: at most one request per second, no search-as-you-type – the app searches on a button press.
 * Data © OpenStreetMap contributors, ODbL.
 */

export const NOMINATIM_SEARCH = 'https://nominatim.openstreetmap.org/search';

export interface AddressResult extends LatLon {
  /** Readable address, e.g. "Musterweg 3, 35390 Gießen". */
  readonly label: string;
}

const limiter = new RateLimiter(1100);

/** Request URL: results limited to Hessen, German names, at most 5 hits. */
export function addressSearchUrl(query: string): string {
  const params = new URLSearchParams({
    q: query.trim().slice(0, 200),
    format: 'jsonv2',
    limit: '5',
    countrycodes: 'de',
    'accept-language': 'de',
    viewbox: `${HESSEN_BOUNDS.west},${HESSEN_BOUNDS.north},${HESSEN_BOUNDS.east},${HESSEN_BOUNDS.south}`,
    bounded: '1',
  });
  return `${NOMINATIM_SEARCH}?${params.toString()}`;
}

/** Reads the answer; anything that is not a list of places with valid coordinates is ignored. */
export function parseAddressResults(text: string): AddressResult[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new OnlineError('Die Adresssuche hat keine gültige Antwort geschickt.', 'server');
  }
  if (!Array.isArray(data)) throw new OnlineError('Die Adresssuche hat keine gültige Antwort geschickt.', 'server');
  return data.slice(0, 10).flatMap((entry): AddressResult[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const record = entry as Record<string, unknown>;
    const lat = Number(record.lat);
    const lon = Number(record.lon);
    const label = typeof record.display_name === 'string' ? record.display_name.slice(0, 200) : '';
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !label) return [];
    return [{ lat, lon, label: shortenLabel(label) }];
  });
}

/** "3, Musterweg, Altstadt, Gießen, Landkreis Gießen, Hessen, 35390, Deutschland" → without state and country. */
function shortenLabel(label: string): string {
  return label
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part && part !== 'Deutschland' && part !== 'Hessen')
    .join(', ');
}

export async function searchAddress(
  mode: 'offline' | 'online',
  query: string,
  options: { signal?: AbortSignal; fetcher?: Fetcher } = {},
): Promise<AddressResult[]> {
  if (query.trim().length < 3) throw new OnlineError('Bitte eine Adresse eingeben, z. B. „Musterweg 3, Gießen“.', 'blocked');
  const delay = limiter.reserve();
  if (delay > 0) await wait(delay);
  const text = await onlineFetchText(
    { mode, url: addressSearchUrl(query), accept: 'application/json', maxBytes: 512 * 1024, signal: options.signal },
    options.fetcher,
  );
  return parseAddressResults(text);
}
