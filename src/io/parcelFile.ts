import type { ParcelData } from '../model/parcels';
import { latLonToUtm32, type Utm } from '../utils/utm';
import { parseParcelsGml, ParcelFormatError, ringArea } from './online/gml';

/**
 * Plot files (works offline, no server involved): parcels downloaded from the Geoportal Hessen or exported from
 * a GIS program, as GeoJSON or GML. Coordinates in UTM 32N (EPSG:25832) or longitude/latitude (WGS84).
 */

export { ParcelFormatError };

/** Largest accepted plot file (bytes). */
export const MAX_PARCEL_FILE_BYTES = 20 * 1024 * 1024;

export function parseParcelFile(text: string): ParcelData[] {
  const trimmed = text.trimStart();
  const parcels = trimmed.startsWith('<') ? parseParcelsGml(trimmed) : parseParcelsGeoJson(trimmed);
  if (parcels.length === 0) throw new ParcelFormatError('In der Datei wurde kein Flurstück (keine Fläche) gefunden.');
  return parcels;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

export function parseParcelsGeoJson(text: string): ParcelData[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ParcelFormatError('Die Datei ist weder GeoJSON noch GML.');
  }
  if (!isObject(data)) throw new ParcelFormatError('Die Datei ist kein GeoJSON.');
  const crsName = isObject(data.crs) && isObject(data.crs.properties) ? String(data.crs.properties.name ?? '') : '';
  const code = crsName.match(/(\d{4,5})\s*$/)?.[1];
  if (code && code !== '25832' && code !== '4326' && code !== '4258' && code !== '84') {
    throw new ParcelFormatError(`Koordinatensystem EPSG:${code} wird nicht unterstützt (erwartet: EPSG:25832 oder WGS84).`);
  }
  const features = data.type === 'FeatureCollection' && Array.isArray(data.features) ? data.features : data.type === 'Feature' ? [data] : [];
  return features.slice(0, 2000).flatMap((feature): ParcelData[] => {
    if (!isObject(feature) || !isObject(feature.geometry)) return [];
    const ring = largestRing(feature.geometry);
    if (!ring) return [];
    const properties = isObject(feature.properties) ? feature.properties : {};
    return [describe(properties, ring)];
  });
}

/** Outer ring of a Polygon, or of the largest part of a MultiPolygon, in UTM. */
function largestRing(geometry: Json): Utm[] | null {
  const polygons: unknown[] =
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' && Array.isArray(geometry.coordinates) ? geometry.coordinates : [];
  let best: Utm[] | null = null;
  let bestArea = 0;
  for (const polygon of polygons) {
    if (!Array.isArray(polygon) || !Array.isArray(polygon[0])) continue;
    const ring = toRing(polygon[0] as unknown[]);
    const area = Math.abs(ringArea(ring));
    if (ring.length >= 3 && area > bestArea) {
      best = ring;
      bestArea = area;
    }
  }
  return best;
}

function toRing(positions: unknown[]): Utm[] {
  const points = positions.flatMap((position): Utm[] => {
    if (!Array.isArray(position)) return [];
    const [x, y] = position.map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
    // GeoJSON is longitude/latitude unless the numbers are clearly meters
    return [Math.abs(x!) <= 180 && Math.abs(y!) <= 90 ? latLonToUtm32({ lat: y!, lon: x! }) : { easting: x!, northing: y! }];
  });
  const last = points[points.length - 1];
  if (points.length > 1 && last && last.easting === points[0]!.easting && last.northing === points[0]!.northing) points.pop();
  return points;
}

const text = (properties: Json, ...keys: string[]): string | undefined => {
  for (const key of keys) {
    const value = properties[key];
    if ((typeof value === 'string' && value.trim()) || typeof value === 'number') return String(value).trim();
  }
  return undefined;
};

const stripZeros = (value: string | undefined) => (value && /^\d+$/.test(value) ? String(Number(value)) : value);

function describe(properties: Json, ring: Utm[]): ParcelData {
  const district = text(properties, 'gemarkung', 'Gemarkung', 'gemarkungsname');
  const flur = stripZeros(text(properties, 'flur', 'Flur', 'flurnummer'));
  const counter = stripZeros(text(properties, 'flstnrzae', 'zaehler', 'Zaehler'));
  const denominator = stripZeros(text(properties, 'flstnrnen', 'nenner', 'Nenner'));
  const number = counter ? (denominator ? `${counter}/${denominator}` : counter) : text(properties, 'flurstueck', 'Flurstueck', 'label');
  const area = Number(text(properties, 'flaeche', 'amtlflsfl', 'Flaeche', 'area')?.replace(',', '.'));
  return {
    label: number ? `Flurstück ${number.slice(0, 30)}` : 'Flurstück',
    ...(district ? { district: district.slice(0, 80) } : {}),
    ...(flur ? { flur: flur.slice(0, 20) } : {}),
    ...(number ? { number: number.slice(0, 30) } : {}),
    ...(Number.isFinite(area) && area > 0 ? { officialArea: area } : {}),
    ring,
  };
}

/** Lets the user pick a plot file. Resolves null when cancelled. */
export function pickParcelFile(): Promise<ParcelData[] | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.geojson,.json,.gml,.xml,application/geo+json,application/json,application/gml+xml,text/xml';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      if (file.size > MAX_PARCEL_FILE_BYTES) return reject(new ParcelFormatError('Die Datei ist zu groß (höchstens 20 MB).'));
      file
        .text()
        .then((content) => resolve(parseParcelFile(content)))
        .catch((error: unknown) => reject(error instanceof Error ? error : new ParcelFormatError('Die Datei konnte nicht gelesen werden.')));
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
