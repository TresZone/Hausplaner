import { type ParcelData, ringCentroid, ringContains } from '../../model/parcels';
import type { Utm } from '../../utils/utm';
import { loadAddressPoints } from './addressPoints';
import { loadGeoportalParcels } from './geoportal';
import { parseParcelsGml, ParcelFormatError } from './gml';
import { findInspireParcels, loadInspireAddresses, loadInspireParcels } from './inspire';
import { type Fetcher, isTemporary, OnlineError, onlineFetchText, RETRY_DELAY_MS, wait } from './onlineFetch';
import { escapeXml } from './xml';

/**
 * Land parcels ("Flurstücke") from the official land registry of Hessen (ALKIS), web feature service
 * "ALKIS vereinfacht" of the HVBG. Open data under "Datenlizenz Deutschland – Zero – 2.0" (§ 18 HVGG).
 * Sent: a map rectangle in UTM coordinates, or Gemarkung, Flur and Flurstück number.
 *
 * When this service refuses the browser (its front server answers 403 to some browsers, whatever the network),
 * the same official data comes from other services of the state: the parcels from the Geoportal Hessen
 * (geoportal.ts) or inspire-hessen.de (inspire.ts), the addresses from inspire-hessen.de or the map server
 * (addressPoints.ts). The map server can refuse a device just like the land registry.
 */

export const ALKIS_WFS = 'https://www.gds.hessen.de/wfs2/aaa-suite/cgi-bin/alkis/vereinf/wfs';
/** Feature type and namespace of the AdV product "ALKIS-WFS vereinfacht" (version 2.0). */
export const PARCEL_TYPE = 'ave:Flurstueck';
export const AVE_NAMESPACE = 'http://repository.gdi-de.org/schemas/adv/produkt/alkis-vereinfacht/2.0';
const SRS = 'urn:ogc:def:crs:EPSG::25832';

/** Search radius around a point (m): the plot plus its neighbours. */
export const NEIGHBOUR_RADIUS = 60;
const MAX_PARCELS = 300;

function baseParams(): URLSearchParams {
  return new URLSearchParams({
    SERVICE: 'WFS',
    VERSION: '2.0.0',
    REQUEST: 'GetFeature',
    TYPENAMES: PARCEL_TYPE,
    NAMESPACES: `xmlns(ave,${AVE_NAMESPACE})`,
    SRSNAME: SRS,
    COUNT: String(MAX_PARCELS),
  });
}

const round = (value: number) => Math.round(value * 100) / 100;

/** All parcels touching the rectangle around `center` (± radius m). */
export function parcelsInBoxUrl(center: Utm, radius: number): string {
  const params = baseParams();
  const box = [center.easting - radius, center.northing - radius, center.easting + radius, center.northing + radius].map(round);
  params.set('BBOX', `${box.join(',')},${SRS}`);
  return `${ALKIS_WFS}?${params.toString()}`;
}

export interface ParcelQuery {
  /** Gemarkung, e.g. "Musterhausen". */
  readonly district: string;
  /** Flur number (optional: narrows the search). */
  readonly flur?: string;
  /** Flurstück number, e.g. "123" or "123/4". */
  readonly number: string;
}

/** Splits "123/4" into counter and denominator; null if it is not a parcel number. */
export function splitParcelNumber(number: string): { counter: string; denominator?: string } | null {
  const match = number.trim().match(/^(\d{1,6})(?:\s*\/\s*(\d{1,4}))?$/);
  if (!match) return null;
  return { counter: String(Number(match[1])), ...(match[2] ? { denominator: String(Number(match[2])) } : {}) };
}

/** Parcels with this Gemarkung and number (filter encoding 2.0). The Flur is checked on the answer. */
export function parcelsByNumberUrl(query: ParcelQuery): string {
  const split = splitParcelNumber(query.number);
  if (!split) throw new OnlineError('Bitte eine Flurstücksnummer wie „123“ oder „123/4“ eingeben.', 'blocked');
  const equal = (property: string, value: string) =>
    `<fes:PropertyIsEqualTo><fes:ValueReference>ave:${property}</fes:ValueReference><fes:Literal>${escapeXml(value)}</fes:Literal></fes:PropertyIsEqualTo>`;
  const conditions = [equal('gemarkung', query.district.trim().slice(0, 80)), equal('flstnrzae', split.counter)];
  if (split.denominator) conditions.push(equal('flstnrnen', split.denominator));
  const filter =
    `<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:ave="${AVE_NAMESPACE}">` +
    `<fes:And>${conditions.join('')}</fes:And></fes:Filter>`;
  const params = baseParams();
  params.set('COUNT', '50');
  params.set('FILTER', filter);
  return `${ALKIS_WFS}?${params.toString()}`;
}

// ------------------------------------------------------------------ official address ("Lagebezeichnung")

/** Search radius (m) around the point OpenStreetMap gives for a street: long streets reach far. */
export const STREET_RADIUS = 600;

/** "Musterstraße" / "Musterstr." / "Muster-Straße" → "musterstr": compares street names written differently. */
export function streetKey(street: string): string {
  return street
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/strasse\b|str\.?(?=$|\s|-)/g, 'str')
    .replace(/[\s.\-]/g, '');
}

/** Part of the street name for the server-side filter: without "straße" and the like, at most 40 characters. */
function streetStem(street: string): string {
  const stem = street.replace(/(stra(ß|ss)e|str\.?)$/i, '').trim();
  return (stem.length >= 3 ? stem : street.trim()).slice(0, 40);
}

const houseNumberKey = (value: string) => value.replace(/\s+/g, '').toLowerCase();

/** True if one of the addresses in a Lagebezeichnung like "Musterweg 5, 7a; Am Rain 2" is `street` `number`. */
export function addressMatches(lagebezeichnung: string, street: string, number: string): boolean {
  const wantedStreet = streetKey(street);
  const wanted = houseNumberKey(number);
  const wantedValue = Number.parseInt(wanted, 10);
  let currentStreet = '';
  for (const part of lagebezeichnung.split(/[,;]/)) {
    const match = /^(.*?)\s*(\d{1,4}\s*[a-z]?(?:\s*-\s*\d{1,4}\s*[a-z]?)?)\s*$/i.exec(part.trim());
    if (!match) {
      if (part.trim()) currentStreet = streetKey(part);
      continue;
    }
    if (match[1]!.trim()) currentStreet = streetKey(match[1]!);
    if (currentStreet !== wantedStreet) continue;
    const numbers = houseNumberKey(match[2]!);
    if (numbers === wanted) return true;
    const range = /^(\d+)[a-z]?-(\d+)[a-z]?$/.exec(numbers);
    if (range && /^\d+$/.test(wanted) && wantedValue >= Number(range[1]) && wantedValue <= Number(range[2])) return true;
  }
  return false;
}

/**
 * Search radius (m) around a town or postcode when OpenStreetMap does not know the street at all (or only one of
 * the same name elsewhere): wide enough for the villages of a municipality.
 */
export const TOWN_RADIUS = 6000;

/** The digits a house number starts with ("7a" → "7"), for the server-side filter; empty if there are none. */
const houseNumberDigits = (number: string) => /^\d+/.exec(number.trim())?.[0] ?? '';

/**
 * Parcels near a point whose official address contains the street name (filter on "lagebeztxt", the address
 * text of the ALKIS product). Used when OpenStreetMap knows the street but not the house number. With `number`
 * the text must also contain the digits of the house number after the street, which keeps the answer small when
 * a whole municipality is searched.
 */
export function parcelsByStreetUrl(center: Utm, street: string, radius = STREET_RADIUS, number?: string): string {
  const escape = (text: string) => text.replace(/[\\*?]/g, (char) => `\\${char}`);
  const digits = number ? houseNumberDigits(number) : '';
  const like = escape(streetStem(street)) + (digits ? `*${digits}` : '');
  const box = [center.easting - radius, center.northing - radius, center.easting + radius, center.northing + radius].map(round);
  const filter =
    `<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:ave="${AVE_NAMESPACE}" xmlns:gml="http://www.opengis.net/gml/3.2">` +
    `<fes:And>` +
    `<fes:BBOX><fes:ValueReference>ave:geometrie</fes:ValueReference><gml:Envelope srsName="${SRS}">` +
    `<gml:lowerCorner>${box[0]} ${box[1]}</gml:lowerCorner><gml:upperCorner>${box[2]} ${box[3]}</gml:upperCorner></gml:Envelope></fes:BBOX>` +
    `<fes:PropertyIsLike wildCard="*" singleChar="?" escapeChar="\\" matchCase="false">` +
    `<fes:ValueReference>ave:lagebeztxt</fes:ValueReference><fes:Literal>*${escapeXml(like)}*</fes:Literal></fes:PropertyIsLike>` +
    `</fes:And></fes:Filter>`;
  const params = baseParams();
  params.set('FILTER', filter);
  return `${ALKIS_WFS}?${params.toString()}`;
}

/**
 * Finds the parcels with the official address `street` `number` near `center` (the street as OpenStreetMap
 * knows it). Several parcels can share an address, e.g. house and garden; nearest first.
 */
export async function findParcelsByAddress(
  mode: 'offline' | 'online',
  center: Utm,
  street: string,
  number: string,
  options: BackupOptions & { radius?: number } = {},
): Promise<ParcelData[]> {
  const radius = options.radius ?? STREET_RADIUS;
  // A wide search (a whole municipality) also filters by the house number on the server
  const url = parcelsByStreetUrl(center, street, radius, radius > STREET_RADIUS ? number : undefined);
  let parcels: ParcelData[];
  try {
    parcels = await fetchParcels(mode, url, options.signal, options.fetcher);
  } catch (error) {
    if (canUseFallback(error)) {
      try {
        return await findParcelsByAddressPoints(mode, center, street, number, radius, options);
      } catch (second) {
        throw backupFailed(error, second);
      }
    }
    // E.g. a server that does not offer the address text: say what still works
    if (error instanceof OnlineError && error.kind === 'server') {
      throw new OnlineError(
        `OpenStreetMap kennt die Hausnummer ${number} nicht, und das Kataster konnte nicht nach der Adresse durchsucht werden ` +
          `(${error.message.replace(/\.$/, '')}). Suche bitte über Gemarkung und Flurstück.`,
        'server',
        error.status,
        error,
      );
    }
    throw error;
  }
  return parcels
    .filter((parcel) => parcel.address !== undefined && addressMatches(parcel.address, street, number))
    .sort((a, b) => distanceSquared(ringCentroid(a.ring), center) - distanceSquared(ringCentroid(b.ring), center));
}

/**
 * True for a refusal of the ALKIS service that the second source can stand in for: 403 (its front server refuses
 * some browsers) or no answer at all (a refusal without CORS headers looks like that to the browser). A server
 * busy for a moment (429, 5xx) is asked again instead (see plotSearch.ts).
 */
export function canUseFallback(error: unknown): boolean {
  if (!(error instanceof OnlineError)) return false;
  return error.kind === 'network' || (error.kind === 'server' && error.status === 403);
}

export interface BackupOptions {
  readonly signal?: AbortSignal;
  readonly fetcher?: Fetcher;
  /** Pause before the other sources are tried once more (ms). */
  readonly retryDelayMs?: number;
}

/** The land registry refused and all other sources failed too (tried again already): asking again is no use now. */
export class BackupFailedError extends OnlineError {}

/** One error for both failures; an abort by the user stays an abort. */
function backupFailed(first: unknown, second: unknown): OnlineError {
  if (second instanceof OnlineError && second.kind === 'aborted') return second;
  return new BackupFailedError(`${errorText(first)}. Auch der Ersatz hat nicht geklappt: ${errorText(second)}.`, 'server');
}

/**
 * Asks the other sources one after the other until one answers. If none does, but one was only busy or the
 * connection dropped (common on a phone), all are asked once more after a pause. The error names every reason.
 */
async function askBackups<T>(sources: readonly (() => Promise<T>)[], options: BackupOptions): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const reasons: string[] = [];
    let passing = false;
    for (const source of sources) {
      try {
        return await source();
      } catch (error) {
        if (!(error instanceof OnlineError) || error.kind === 'aborted') throw error;
        reasons.push(errorText(error));
        passing ||= isTemporary(error) || error.kind === 'network';
      }
    }
    if (!passing || attempt === 2) throw new OnlineError(reasons.join('. '), 'server');
    await wait(options.retryDelayMs ?? RETRY_DELAY_MS);
    if (options.signal?.aborted) throw new OnlineError('Abgebrochen.', 'aborted');
  }
}

/** Asks the land registry; if it refuses the browser, the other sources. */
export async function withBackups<T>(registry: () => Promise<T>, sources: readonly (() => Promise<T>)[], options: BackupOptions): Promise<T> {
  try {
    return await registry();
  } catch (error) {
    if (!canUseFallback(error)) throw error;
    try {
      return await askBackups(sources, options);
    } catch (second) {
      throw backupFailed(error, second);
    }
  }
}

/** The parcels around a point from the two services with the INSPIRE data. */
export const backupParcels = (mode: 'offline' | 'online', center: Utm, radius: number, options: BackupOptions): Promise<ParcelData[]> =>
  askBackups([() => loadGeoportalParcels(mode, center, radius, options), () => loadInspireParcels(mode, center, radius, options)], options);

/** Parcels around a point: from the ALKIS service, or from the INSPIRE data when the ALKIS service refuses. */
export async function parcelsAround(
  mode: 'offline' | 'online',
  center: Utm,
  radius: number,
  options: BackupOptions = {},
): Promise<ParcelData[]> {
  return withBackups(
    () => fetchParcels(mode, parcelsInBoxUrl(center, radius), options.signal, options.fetcher),
    [() => loadGeoportalParcels(mode, center, radius, options), () => loadInspireParcels(mode, center, radius, options)],
    options,
  );
}

const errorText = (error: unknown) => (error instanceof Error ? error.message.replace(/\.$/, '') : 'unbekannter Fehler');

/** How far around an official address point the parcels are loaded to find the one under it (m). */
const ADDRESS_PARCEL_RADIUS = 25;
/** At most this many houses with the same address are looked up (e.g. the same street in two villages). */
const MAX_ADDRESS_HITS = 3;

/**
 * The second way to `findParcelsByAddress`: the official house coordinates around `center` give the point of the
 * address, the INSPIRE data the parcel under it.
 */
async function findParcelsByAddressPoints(
  mode: 'offline' | 'online',
  center: Utm,
  street: string,
  number: string,
  radius: number,
  options: BackupOptions,
): Promise<ParcelData[]> {
  const wantedStreet = streetKey(street);
  const wanted = houseNumberKey(number);
  // The INSPIRE service first: its answer is smaller, and in a city the map server stops at its limit
  const points = await askBackups(
    [() => loadInspireAddresses(mode, center, radius, number, options), () => loadAddressPoints(mode, center, radius, options)],
    options,
  );
  const hits = points
    .filter((entry) => streetKey(entry.street) === wantedStreet && entry.number === wanted)
    .sort((a, b) => distanceSquared(a.point, center) - distanceSquared(b.point, center))
    .slice(0, MAX_ADDRESS_HITS);
  const found: ParcelData[] = [];
  for (const hit of hits) {
    const plot = plotAt(await backupParcels(mode, hit.point, ADDRESS_PARCEL_RADIUS, options), hit.point);
    if (plot) found.push({ ...plot.main, address: `${hit.street} ${number}` });
  }
  return found;
}

async function fetchParcels(mode: 'offline' | 'online', url: string, signal?: AbortSignal, fetcher?: Fetcher): Promise<ParcelData[]> {
  const text = await onlineFetchText({ mode, url, accept: 'application/gml+xml, text/xml, */*', signal }, fetcher);
  try {
    return parseParcelsGml(text);
  } catch (error) {
    if (error instanceof ParcelFormatError) throw new OnlineError(error.message, 'server');
    throw error;
  }
}

/** The plot: the parcel under the point (or the nearest one) and its neighbours. */
export interface PlotResult {
  readonly main: ParcelData;
  readonly neighbours: readonly ParcelData[];
}

const distanceSquared = (a: Utm, b: Utm) => (a.easting - b.easting) ** 2 + (a.northing - b.northing) ** 2;

/** Picks the parcel containing the point, otherwise the one whose middle is nearest. */
export function plotAt(parcels: readonly ParcelData[], point: Utm): PlotResult | null {
  if (parcels.length === 0) return null;
  const main =
    parcels.find((parcel) => ringContains(parcel.ring, point)) ??
    [...parcels].sort((a, b) => distanceSquared(ringCentroid(a.ring), point) - distanceSquared(ringCentroid(b.ring), point))[0]!;
  return { main, neighbours: parcels.filter((parcel) => parcel !== main) };
}

/** Loads the parcel at a point (e.g. a found address) and its neighbours. */
export async function loadPlotAt(
  mode: 'offline' | 'online',
  point: Utm,
  options: BackupOptions = {},
): Promise<PlotResult> {
  const parcels = await parcelsAround(mode, point, NEIGHBOUR_RADIUS, options);
  const plot = plotAt(parcels, point);
  if (!plot) throw new OnlineError('An dieser Stelle wurde kein Flurstück gefunden. Liegt sie in Hessen?', 'server');
  return plot;
}

/** Finds parcels by Gemarkung, Flur and number (several Gemarkungen in Hessen share a name). */
export async function findParcels(
  mode: 'offline' | 'online',
  query: ParcelQuery,
  options: BackupOptions = {},
): Promise<ParcelData[]> {
  if (query.district.trim().length < 2) throw new OnlineError('Bitte die Gemarkung eingeben.', 'blocked');
  const url = parcelsByNumberUrl(query);
  const split = splitParcelNumber(query.number)!;
  const parcels = await withBackups(
    () => fetchParcels(mode, url, options.signal, options.fetcher),
    [() => findInspireParcels(mode, { district: query.district, flur: query.flur, ...split }, options)],
    options,
  );
  const flur = query.flur?.trim() ? String(Number(query.flur.trim())) : null;
  return flur ? parcels.filter((parcel) => !parcel.flur || parcel.flur === flur) : parcels;
}

/** Loads the neighbours of a parcel found by its number. */
export async function loadPlotFor(
  mode: 'offline' | 'online',
  main: ParcelData,
  options: BackupOptions = {},
): Promise<PlotResult> {
  const center = ringCentroid(main.ring);
  const parcels = await parcelsAround(mode, center, NEIGHBOUR_RADIUS, options);
  const isSame = (parcel: ParcelData) => distanceSquared(ringCentroid(parcel.ring), center) < 0.25;
  return { main, neighbours: parcels.filter((parcel) => !isSame(parcel)) };
}
