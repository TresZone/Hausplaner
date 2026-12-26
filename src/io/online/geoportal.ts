import type { ParcelData } from '../../model/parcels';
import { latLonToUtm32, type Utm, utm32ToLatLon } from '../../utils/utm';
import { type Fetcher, OnlineError, onlineFetchText } from './onlineFetch';

/**
 * Second source for the land parcels: the INSPIRE parcels of Hessen ("INSPIRE-WFS HE Flurstücke/Grundstücke
 * ALKIS", the same land registry data) as OGC API Features on the Geoportal Hessen. Used when the ALKIS service
 * of the HVBG refuses the browser (it answers 403 to some browsers while other programs get through).
 * It gives outline, number and area, but no Gemarkung name and no address. Sent: only a map rectangle
 * (latitude/longitude). Licence: free use of the Geobasisdaten (§ 24 HVGG), as for the ALKIS service.
 */

export const GEOPORTAL_PARCELS = 'https://www.geoportal.hessen.de/spatial-objects/710/collections/cp:CadastralParcel/items';

/** The server only accepts these page sizes. */
const PAGE_SIZE = 500;

/** Parcels touching the square around `center` (± radius m), as GeoJSON in latitude/longitude. */
export function geoportalParcelsUrl(center: Utm, radius: number): string {
  const corners = [
    utm32ToLatLon({ easting: center.easting - radius, northing: center.northing - radius }),
    utm32ToLatLon({ easting: center.easting + radius, northing: center.northing - radius }),
    utm32ToLatLon({ easting: center.easting - radius, northing: center.northing + radius }),
    utm32ToLatLon({ easting: center.easting + radius, northing: center.northing + radius }),
  ];
  const round = (value: number) => Math.round(value * 1e6) / 1e6;
  const box = [
    Math.min(...corners.map((c) => c.lon)),
    Math.min(...corners.map((c) => c.lat)),
    Math.max(...corners.map((c) => c.lon)),
    Math.max(...corners.map((c) => c.lat)),
  ].map(round);
  const params = new URLSearchParams({ f: 'json', limit: String(PAGE_SIZE), bbox: box.join(',') });
  return `${GEOPORTAL_PARCELS}?${params.toString()}`;
}

/**
 * Splits the national parcel number of the INSPIRE data ("Flurstückskennzeichen", e.g. "060123004000270004__":
 * land 06, Gemarkung 0123, Flur 004, number 27/4) into Flur and number.
 */
export function splitCadastralReference(reference: string): { flur: string; number: string } | null {
  const match = /^\d{2}\d{4}(\d{3})(\d{5})([\d_]{4})/.exec(reference);
  if (!match) return null;
  const counter = String(Number(match[2]));
  // "____" or "0000": no denominator
  const denominator = Number(match[3]!.replace(/_/g, '') || '0');
  return { flur: String(Number(match[1])), number: denominator > 0 ? `${counter}/${denominator}` : counter };
}

type Position = readonly number[];

/** The outer ring of the (largest) polygon of a GeoJSON geometry, in UTM; null for other geometries. */
function outerRing(geometry: unknown): Utm[] | null {
  if (!geometry || typeof geometry !== 'object') return null;
  const { type, coordinates } = geometry as { type?: unknown; coordinates?: unknown };
  const polygons: unknown[] = type === 'Polygon' ? [coordinates] : type === 'MultiPolygon' && Array.isArray(coordinates) ? coordinates : [];
  let best: Utm[] | null = null;
  let bestArea = 0;
  for (const polygon of polygons) {
    if (!Array.isArray(polygon) || !Array.isArray(polygon[0])) continue;
    const ring = (polygon[0] as unknown[])
      .filter((p): p is Position => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
      .map(([lon, lat]) => latLonToUtm32({ lat: lat!, lon: lon! }));
    if (ring.length > 3 && sameUtm(ring[0]!, ring.at(-1)!)) ring.pop();
    const area = Math.abs(ringArea(ring));
    if (ring.length >= 3 && area > bestArea) {
      best = ring;
      bestArea = area;
    }
  }
  return best;
}

const sameUtm = (a: Utm, b: Utm) => Math.abs(a.easting - b.easting) < 0.01 && Math.abs(a.northing - b.northing) < 0.01;

function ringArea(ring: readonly Utm[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    sum += a.easting * b.northing - b.easting * a.northing;
  }
  return sum / 2;
}

/** Reads the parcels of a GeoJSON answer of the Geoportal; parcels without an outline are skipped. */
export function parseGeoportalParcels(text: string): ParcelData[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new OnlineError('Das Geoportal Hessen hat keine lesbaren Flurstücke geschickt.', 'server');
  }
  const features = (data as { features?: unknown })?.features;
  if (!Array.isArray(features)) throw new OnlineError('Das Geoportal Hessen hat keine lesbaren Flurstücke geschickt.', 'server');
  return features.flatMap((feature): ParcelData[] => {
    const ring = outerRing((feature as { geometry?: unknown })?.geometry);
    if (!ring) return [];
    const properties = ((feature as { properties?: unknown })?.properties ?? {}) as Record<string, unknown>;
    return [inspireParcel(ring, properties.nationalCadastralReference, properties.label, properties.areaValue)];
  });
}

/** A parcel from the fields of the INSPIRE data (the same as GeoJSON from the Geoportal and as GML). */
export function inspireParcel(ring: readonly Utm[], nationalReference: unknown, labelText: unknown, areaValue: unknown): ParcelData {
  const reference = typeof nationalReference === 'string' ? splitCadastralReference(nationalReference) : null;
  const label = typeof labelText === 'string' ? labelText.trim().slice(0, 30) : '';
  const number = reference?.number ?? label;
  const area = Number(areaValue);
  return {
    label: number ? `Flurstück ${number}` : 'Flurstück',
    ...(reference ? { flur: reference.flur } : {}),
    ...(number ? { number } : {}),
    ...(Number.isFinite(area) && area > 0 ? { officialArea: area } : {}),
    ring,
  };
}

/** Loads the parcels around a point from the Geoportal. */
export async function loadGeoportalParcels(
  mode: 'offline' | 'online',
  center: Utm,
  radius: number,
  options: { signal?: AbortSignal; fetcher?: Fetcher } = {},
): Promise<ParcelData[]> {
  const text = await onlineFetchText(
    { mode, url: geoportalParcelsUrl(center, radius), accept: 'application/geo+json, application/json, */*', signal: options.signal },
    options.fetcher,
  );
  return parseGeoportalParcels(text);
}
