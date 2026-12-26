import type { ParcelData } from '../../model/parcels';
import type { Utm } from '../../utils/utm';
import type { AddressPoint } from './addressPoints';
import { inspireParcel } from './geoportal';
import { ParcelFormatError, parseGmlFeatures, parseGmlRoot } from './gml';
import { type Fetcher, OnlineError, onlineFetchText } from './onlineFetch';
import { childText, escapeXml, findAll, findFirst, type XmlElement } from './xml';

/**
 * Official house addresses and parcels from the INSPIRE services of the HVBG on inspire-hessen.de (the server the
 * 3D buildings come from). They stand in when the servers of the land registry refuse the device: a phone was
 * refused (403) by both www.gds.hessen.de and www.gds-srv.hessen.de.
 *
 * An address there has its house number and a reference to its street; the street name is a feature of its own.
 * So an address search takes two steps: all houses with this number in a map rectangle, then the names of their
 * streets. Sent: a map rectangle, the house number, and the official ids of the streets found – not the street
 * that was typed, it is compared in the app. Free use of the Geobasisdaten (§ 24 HVGG).
 */

export const INSPIRE_ADDRESS_WFS = 'https://inspire-hessen.de/ows/services/org.2.ab734c1b-93f1-47a0-bd0c-9516968ee246_wfs';
export const INSPIRE_PARCEL_WFS = 'https://inspire-hessen.de/ows/services/org.2.34c7654f-af36-4f43-9eeb-43c60c396fbd_wfs';

const SRS = 'urn:ogc:def:crs:EPSG::25832';
const AD_NAMESPACE = 'http://inspire.ec.europa.eu/schemas/ad/4.0';
const CP_NAMESPACE = 'http://inspire.ec.europa.eu/schemas/cp/4.0';
const GN_NAMESPACE = 'http://inspire.ec.europa.eu/schemas/gn/4.0';
/** Houses with the same number: about 160 around a village, 900 in the middle of a city. */
const MAX_ADDRESSES = 2000;
const MAX_PARCELS = 300;
/** Street ids per request: keeps the address of the request below 6 KB. */
const STREETS_PER_REQUEST = 120;
/** The houses with one number in a whole city are a few megabytes. */
const MAX_BYTES = 12 * 1024 * 1024;
const TIMEOUT_MS = 30_000;

export interface InspireOptions {
  readonly signal?: AbortSignal;
  readonly fetcher?: Fetcher;
}

/** Parameters of a request for features of one type. */
export function featureParams(type: string, namespace: string, count: number): URLSearchParams {
  return new URLSearchParams({
    SERVICE: 'WFS',
    VERSION: '2.0.0',
    REQUEST: 'GetFeature',
    TYPENAMES: type,
    NAMESPACES: `xmlns(${type.split(':')[0]},${namespace})`,
    SRSNAME: SRS,
    COUNT: String(count),
  });
}

/** Loads the text of an answer from the INSPIRE services. */
export const loadInspireText = (mode: 'offline' | 'online', url: string, options: InspireOptions, timeoutMs = TIMEOUT_MS): Promise<string> =>
  onlineFetchText(
    { mode, url, accept: 'application/gml+xml, text/xml, */*', signal: options.signal, maxBytes: MAX_BYTES, timeoutMs },
    options.fetcher,
  );

const round = (value: number) => Math.round(value * 100) / 100;

/** All addresses with the digits of a house number ("7" also finds "7a") in the square around `center` (± radius m). */
export function inspireAddressesUrl(center: Utm, radius: number, digits: string): string {
  const [west, south, east, north] = [center.easting - radius, center.northing - radius, center.easting + radius, center.northing + radius].map(round);
  const params = featureParams('ad:Address', AD_NAMESPACE, MAX_ADDRESSES);
  params.set(
    'FILTER',
    `<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:ad="${AD_NAMESPACE}" xmlns:gml="http://www.opengis.net/gml/3.2"><fes:And>` +
      `<fes:BBOX><fes:ValueReference>ad:position/ad:GeographicPosition/ad:geometry</fes:ValueReference><gml:Envelope srsName="${SRS}">` +
      `<gml:lowerCorner>${west} ${south}</gml:lowerCorner><gml:upperCorner>${east} ${north}</gml:upperCorner></gml:Envelope></fes:BBOX>` +
      `<fes:PropertyIsEqualTo><fes:ValueReference>ad:locator/ad:AddressLocator/ad:designator/ad:LocatorDesignator/ad:designator</fes:ValueReference>` +
      `<fes:Literal>${escapeXml(digits)}</fes:Literal></fes:PropertyIsEqualTo></fes:And></fes:Filter>`,
  );
  return `${INSPIRE_ADDRESS_WFS}?${params.toString()}`;
}

/** The names of the streets with these ids ("ThoroughfareName_…"). */
export function inspireStreetsUrl(ids: readonly string[]): string {
  const params = featureParams('ad:ThoroughfareName', AD_NAMESPACE, ids.length);
  params.set('RESOURCEID', ids.join(','));
  return `${INSPIRE_ADDRESS_WFS}?${params.toString()}`;
}

/** An address before its street name is known. */
export interface InspireAddress {
  readonly streetId: string;
  /** House number with its letter, e.g. "7a". */
  readonly number: string;
  readonly point: Utm;
}

/** Runs a GML reader; a broken document or an error report of the server becomes an OnlineError. */
export function readGml<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof ParcelFormatError) throw new OnlineError(error.message, 'server');
    throw error;
  }
}

/** The part of a house number of this kind: "addressNumber" (7) or "addressNumberExtension" (a). */
function designator(address: XmlElement, kind: string): string {
  const entry = findAll(address, 'LocatorDesignator').find((element) => findFirst(element, 'type')?.attributes['xlink:href']?.endsWith(`/${kind}`));
  return (entry && childText(entry, 'designator')) ?? '';
}

/** Reads the addresses of an answer; entries without a point, number or street are skipped. */
export function parseInspireAddresses(text: string): InspireAddress[] {
  const root = readGml(() => parseGmlRoot(text));
  return findAll(root, 'Address').flatMap((address): InspireAddress[] => {
    const digits = designator(address, 'addressNumber');
    const position = findFirst(address, 'pos')?.text.trim().split(/\s+/).map(Number);
    const streetId = findAll(address, 'component')
      .map((component) => /ThoroughfareName_\w+/.exec(component.attributes['xlink:href'] ?? '')?.[0])
      .find((id) => id !== undefined);
    if (!digits || !streetId || !position || position.length < 2 || !position.every(Number.isFinite)) return [];
    const number = `${digits}${designator(address, 'addressNumberExtension')}`.replace(/\s+/g, '').toLowerCase();
    return [{ streetId, number, point: { easting: position[0]!, northing: position[1]! } }];
  });
}

/** Reads the street names of an answer: id → name. */
export function parseInspireStreets(text: string): Map<string, string> {
  const root = readGml(() => parseGmlRoot(text));
  const names = new Map<string, string>();
  for (const street of findAll(root, 'ThoroughfareName')) {
    const id = street.attributes['gml:id'];
    const spelling = findFirst(street, 'SpellingOfName');
    const name = spelling && childText(spelling, 'text');
    if (id && name) names.set(id, name.slice(0, 80));
  }
  return names;
}

/** Loads the official addresses with this house number around a point. */
export async function loadInspireAddresses(
  mode: 'offline' | 'online',
  center: Utm,
  radius: number,
  number: string,
  options: InspireOptions = {},
): Promise<AddressPoint[]> {
  const load = (url: string) => loadInspireText(mode, url, options);
  const digits = /^\d+/.exec(number.trim())?.[0];
  if (!digits) return [];
  const wanted = number.replace(/\s+/g, '').toLowerCase();
  const addresses = parseInspireAddresses(await load(inspireAddressesUrl(center, radius, digits))).filter((entry) => entry.number === wanted);
  const ids = [...new Set(addresses.map((entry) => entry.streetId))];
  const requests: Promise<Map<string, string>>[] = [];
  for (let i = 0; i < ids.length; i += STREETS_PER_REQUEST) {
    requests.push(load(inspireStreetsUrl(ids.slice(i, i + STREETS_PER_REQUEST))).then(parseInspireStreets));
  }
  const names = new Map((await Promise.all(requests)).flatMap((part) => [...part]));
  return addresses.flatMap(({ streetId, number: found, point }) => {
    const street = names.get(streetId);
    return street ? [{ street, number: found, point }] : [];
  });
}

/** Parcels touching the square around `center` (± radius m). */
export function inspireParcelsUrl(center: Utm, radius: number): string {
  const box = [center.easting - radius, center.northing - radius, center.easting + radius, center.northing + radius].map(round);
  const params = featureParams('cp:CadastralParcel', CP_NAMESPACE, MAX_PARCELS);
  params.set('BBOX', `${box.join(',')},${SRS}`);
  return `${INSPIRE_PARCEL_WFS}?${params.toString()}`;
}

/** Reads the parcels of an answer; parcels without an outline are skipped. */
export function parseInspireParcels(text: string): ParcelData[] {
  return readGml(() => parseGmlFeatures(text, ['CadastralParcel'])).map(({ element, ring }) =>
    inspireParcel(ring, childText(element, 'nationalCadastralReference'), childText(element, 'label'), childText(element, 'areaValue')),
  );
}

/** Loads the parcels around a point from the INSPIRE service itself. */
export async function loadInspireParcels(
  mode: 'offline' | 'online',
  center: Utm,
  radius: number,
  options: InspireOptions = {},
): Promise<ParcelData[]> {
  return parseInspireParcels(await loadInspireText(mode, inspireParcelsUrl(center, radius), options));
}

// ------------------------------------------------------------------ parcels by Gemarkung and number

/** Finding a Gemarkung by its name takes the server about 20 s: it reads its whole list. */
const DISTRICT_TIMEOUT_MS = 60_000;
const MAX_DISTRICTS = 20;
/** Without a Flur the parcel is looked up in all Fluren up to this number. */
const MAX_FLUR = 120;

/** The Gemarkungen with this name (upper and lower case do not matter). */
export function inspireDistrictsUrl(name: string): string {
  const literal = name.trim().slice(0, 80).replace(/[\\*?]/g, (char) => `\\${char}`);
  const params = featureParams('cp:CadastralZoning', CP_NAMESPACE, MAX_DISTRICTS);
  params.set('NAMESPACES', `xmlns(cp,${CP_NAMESPACE}),xmlns(gn,${GN_NAMESPACE})`);
  params.set(
    'FILTER',
    `<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:cp="${CP_NAMESPACE}" xmlns:gn="${GN_NAMESPACE}">` +
      `<fes:PropertyIsLike wildCard="*" singleChar="?" escapeChar="\\" matchCase="false">` +
      `<fes:ValueReference>cp:name/gn:GeographicalName/gn:spelling/gn:SpellingOfName/gn:text</fes:ValueReference>` +
      `<fes:Literal>${escapeXml(literal)}</fes:Literal></fes:PropertyIsLike></fes:Filter>`,
  );
  return `${INSPIRE_PARCEL_WFS}?${params.toString()}`;
}

/** The official keys (land and Gemarkung, six digits) and names of the Gemarkungen in an answer. */
export function parseInspireDistricts(text: string): { key: string; name: string }[] {
  const root = readGml(() => parseGmlRoot(text));
  return findAll(root, 'CadastralZoning').flatMap((zoning) => {
    // Fluren are in the same list, with longer keys
    const key = /^CadastralZoning_(\d{6})$/.exec(zoning.attributes['gml:id'] ?? '')?.[1];
    const spelling = findFirst(zoning, 'SpellingOfName');
    const name = spelling && childText(spelling, 'text');
    return key && name ? [{ key, name: name.slice(0, 80) }] : [];
  });
}

/** Id of a parcel: key of the Gemarkung, Flur (3 digits), number (5) and denominator (4, "_" without one), "__". */
export function inspireParcelId(districtKey: string, flur: number, counter: string, denominator?: string): string {
  const below = denominator ? denominator.padStart(4, '0') : '____';
  return `CadastralParcel_${districtKey}${String(flur).padStart(3, '0')}${counter.padStart(5, '0')}${below}__`;
}

/** The parcels with this Gemarkung, number and (if given) Flur. */
export async function findInspireParcels(
  mode: 'offline' | 'online',
  query: { readonly district: string; readonly flur?: string; readonly counter: string; readonly denominator?: string },
  options: InspireOptions = {},
): Promise<ParcelData[]> {
  const districts = parseInspireDistricts(await loadInspireText(mode, inspireDistrictsUrl(query.district), options, DISTRICT_TIMEOUT_MS));
  const flur = query.flur?.trim() ? Number(query.flur.trim()) : null;
  const fluren = flur === null ? Array.from({ length: MAX_FLUR }, (_, i) => i) : [flur];
  const found = await Promise.all(
    districts.map(async ({ key, name }) => {
      const params = featureParams('cp:CadastralParcel', CP_NAMESPACE, fluren.length);
      params.set('RESOURCEID', fluren.map((entry) => inspireParcelId(key, entry, query.counter, query.denominator)).join(','));
      const parcels = parseInspireParcels(await loadInspireText(mode, `${INSPIRE_PARCEL_WFS}?${params.toString()}`, options));
      return parcels.map((parcel) => ({ ...parcel, district: name }));
    }),
  );
  return found.flat();
}
