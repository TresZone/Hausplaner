import { type ParcelData, ringCentroid, ringContains } from '../../model/parcels';
import type { Utm } from '../../utils/utm';
import { parseParcelsGml, ParcelFormatError } from './gml';
import { type Fetcher, OnlineError, onlineFetchText } from './onlineFetch';
import { escapeXml } from './xml';

/**
 * Land parcels ("Flurstücke") from the official land registry of Hessen (ALKIS), web feature service
 * "ALKIS vereinfacht" of the HVBG. Open data under "Datenlizenz Deutschland – Zero – 2.0" (§ 18 HVGG).
 * Sent: a map rectangle in UTM coordinates, or Gemarkung, Flur and Flurstück number.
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
  options: { signal?: AbortSignal; fetcher?: Fetcher } = {},
): Promise<PlotResult> {
  const parcels = await fetchParcels(mode, parcelsInBoxUrl(point, NEIGHBOUR_RADIUS), options.signal, options.fetcher);
  const plot = plotAt(parcels, point);
  if (!plot) throw new OnlineError('An dieser Stelle wurde kein Flurstück gefunden. Liegt sie in Hessen?', 'server');
  return plot;
}

/** Finds parcels by Gemarkung, Flur and number (several Gemarkungen in Hessen share a name). */
export async function findParcels(
  mode: 'offline' | 'online',
  query: ParcelQuery,
  options: { signal?: AbortSignal; fetcher?: Fetcher } = {},
): Promise<ParcelData[]> {
  if (query.district.trim().length < 2) throw new OnlineError('Bitte die Gemarkung eingeben.', 'blocked');
  const parcels = await fetchParcels(mode, parcelsByNumberUrl(query), options.signal, options.fetcher);
  const flur = query.flur?.trim() ? String(Number(query.flur.trim())) : null;
  return flur ? parcels.filter((parcel) => !parcel.flur || parcel.flur === flur) : parcels;
}

/** Loads the neighbours of a parcel found by its number. */
export async function loadPlotFor(
  mode: 'offline' | 'online',
  main: ParcelData,
  options: { signal?: AbortSignal; fetcher?: Fetcher } = {},
): Promise<PlotResult> {
  const center = ringCentroid(main.ring);
  const parcels = await fetchParcels(mode, parcelsInBoxUrl(center, NEIGHBOUR_RADIUS), options.signal, options.fetcher);
  const isSame = (parcel: ParcelData) => distanceSquared(ringCentroid(parcel.ring), center) < 0.25;
  return { main, neighbours: parcels.filter((parcel) => !isSame(parcel)) };
}
