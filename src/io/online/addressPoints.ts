import type { Utm } from '../../utils/utm';
import { type Fetcher, OnlineError, onlineFetchText } from './onlineFetch';
import { childText, findAll, findFirst, parseXml, XmlError } from './xml';

/**
 * The official house addresses of Hessen ("Hauskoordinaten", feature type hako) from the search service of the
 * HVBG on the map server www.gds-srv.hessen.de. Used together with the parcels of the Geoportal when the ALKIS
 * service refuses the browser: it turns a street and house number into a point. Sent: only a map rectangle;
 * the street and the number are compared in the app.
 */

export const ADDRESS_WFS = 'https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-data.ows';
const SRS = 'urn:ogc:def:crs:EPSG::25832';
/** At most this many addresses per request (a village is a few thousand). */
export const MAX_ADDRESS_POINTS = 5000;
/** Only the point, street and house number: about half the answer. */
const PROPERTIES = ['ms:msGeometry', 'ms:HA_STR', 'ms:HA_HAUSNR', 'ms:HA_HAUSNRZU'];
/** A whole municipality can be several megabytes. */
const MAX_BYTES = 12 * 1024 * 1024;
const TIMEOUT_MS = 45_000;

export interface AddressPoint {
  readonly street: string;
  /** House number with its letter, e.g. "7a". */
  readonly number: string;
  readonly point: Utm;
}

/** All official addresses in the square around `center` (± radius m). */
export function addressPointsUrl(center: Utm, radius: number): string {
  const round = (value: number) => Math.round(value * 100) / 100;
  const box = [center.easting - radius, center.northing - radius, center.easting + radius, center.northing + radius].map(round);
  const params = new URLSearchParams({
    SERVICE: 'WFS',
    VERSION: '2.0.0',
    REQUEST: 'GetFeature',
    TYPENAMES: 'ms:hako',
    SRSNAME: SRS,
    COUNT: String(MAX_ADDRESS_POINTS),
    PROPERTYNAME: PROPERTIES.join(','),
    BBOX: `${box.join(',')},${SRS}`,
  });
  return `${ADDRESS_WFS}?${params.toString()}`;
}

/** Reads the address points of an answer; entries without a point or street are skipped. */
export function parseAddressPoints(text: string): AddressPoint[] {
  let root;
  try {
    root = parseXml(text);
  } catch (error) {
    throw new OnlineError(error instanceof XmlError ? `Die Adressen sind kein gültiges GML: ${error.message}` : 'Die Adressen sind kein gültiges GML.', 'server');
  }
  if (root.local === 'ExceptionReport') {
    const reason = childText(findFirst(root, 'Exception') ?? root, 'ExceptionText') ?? 'unbekannter Fehler';
    throw new OnlineError(`Der Adressdienst meldet einen Fehler: ${reason.slice(0, 200)}`, 'server');
  }
  return findAll(root, 'hako').flatMap((feature): AddressPoint[] => {
    const street = childText(feature, 'HA_STR');
    const digits = childText(feature, 'HA_HAUSNR');
    const position = findFirst(feature, 'pos')?.text.trim().split(/\s+/).map(Number);
    if (!street || !digits || !position || position.length < 2 || !position.every(Number.isFinite)) return [];
    const letter = childText(feature, 'HA_HAUSNRZU') ?? '';
    return [{ street: street.slice(0, 80), number: `${digits}${letter}`.replace(/\s+/g, '').toLowerCase(), point: { easting: position[0]!, northing: position[1]! } }];
  });
}

/** Loads the official addresses around a point. */
export async function loadAddressPoints(
  mode: 'offline' | 'online',
  center: Utm,
  radius: number,
  options: { signal?: AbortSignal; fetcher?: Fetcher } = {},
): Promise<AddressPoint[]> {
  const text = await onlineFetchText(
    { mode, url: addressPointsUrl(center, radius), accept: 'application/gml+xml, text/xml, */*', signal: options.signal, maxBytes: MAX_BYTES, timeoutMs: TIMEOUT_MS },
    options.fetcher,
  );
  return parseAddressPoints(text);
}
