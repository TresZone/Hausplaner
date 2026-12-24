import type { ParcelData } from '../../model/parcels';
import { latLonToUtm32, type Utm } from '../../utils/utm';
import { childText, findAll, findFirst, parseXml, XmlError, type XmlElement } from './xml';

/**
 * Land parcels from GML: the answer of the ALKIS web feature service of Hessen ("ALKIS vereinfacht",
 * feature type Flurstueck) and GML files downloaded from the Geoportal. Also reads the INSPIRE variant
 * (CadastralParcel). Coordinates in UTM 32N (EPSG:25832) or latitude/longitude (EPSG:4258 / 4326).
 */

export class ParcelFormatError extends Error {}

const FEATURE_NAMES = ['Flurstueck', 'AX_Flurstueck', 'CadastralParcel'];

/** Reads all parcels of a GML document. Parcels without a usable outline are skipped. */
export function parseParcelsGml(text: string): ParcelData[] {
  const root = parseGmlRoot(text);
  const defaultSrs = root.attributes.srsName;
  const parcels: ParcelData[] = [];
  for (const name of FEATURE_NAMES) {
    for (const feature of findAll(root, name)) {
      const parcel = readFeature(feature, defaultSrs);
      if (parcel) parcels.push(parcel);
    }
  }
  return parcels;
}

/**
 * A feature of a GML document with the outer ring of its (largest) polygon in UTM 32N, and the holes of that
 * polygon (e.g. the building blocks inside a ring of streets).
 */
export interface GmlFeature {
  readonly element: XmlElement;
  readonly ring: Utm[];
  readonly holes: Utm[][];
}

/**
 * All features with one of the given names (e.g. "GebaeudeBauwerk") that have an outline of at least three
 * points. Throws ParcelFormatError for a broken document or an error report of the server.
 */
export function parseGmlFeatures(text: string, names: readonly string[]): GmlFeature[] {
  const root = parseGmlRoot(text);
  const defaultSrs = root.attributes.srsName;
  return names.flatMap((name) =>
    findAll(root, name).flatMap((element) => {
      const polygon = largestPolygon(element, defaultSrs);
      return polygon ? [{ element, ring: polygon.ring, holes: polygon.holes }] : [];
    }),
  );
}

export function parseGmlRoot(text: string): XmlElement {
  let root: XmlElement;
  try {
    root = parseXml(text);
  } catch (error) {
    throw new ParcelFormatError(error instanceof XmlError ? `Die Antwort ist kein gültiges GML: ${error.message}` : 'Die Antwort ist kein gültiges GML.');
  }
  if (root.local === 'ExceptionReport' || root.local === 'ServiceExceptionReport') {
    const message = findFirst(root, 'ExceptionText', 'ServiceException')?.text.trim();
    throw new ParcelFormatError(`Der Server meldet: ${message ? message.slice(0, 200) : 'unbekannter Fehler'}`);
  }
  return root;
}

function readFeature(feature: XmlElement, defaultSrs: string | undefined): ParcelData | null {
  const ring = outerRing(feature, defaultSrs);
  if (!ring || ring.length < 3) return null;
  const district = childText(feature, 'gemarkung', 'gemarkungsname', 'gemarkung_name');
  const flur = stripZeros(childText(feature, 'flur', 'flurnummer', 'flurnr'));
  const counter = stripZeros(childText(feature, 'flstnrzae', 'zaehler', 'flurstuecksnummer_zaehler'));
  const denominator = stripZeros(childText(feature, 'flstnrnen', 'nenner', 'flurstuecksnummer_nenner'));
  const inspireLabel = childText(feature, 'label');
  const number = counter ? (denominator ? `${counter}/${denominator}` : counter) : inspireLabel;
  const areaText = childText(feature, 'flaeche', 'amtlflsfl', 'amtlicheFlaeche', 'areaValue');
  const area = areaText ? Number(areaText.replace(',', '.')) : NaN;
  const address = childText(feature, 'lagebeztxt', 'lagebezeichnung');
  return {
    label: number ? `Flurstück ${number}` : 'Flurstück',
    ...(district ? { district: district.slice(0, 80) } : {}),
    ...(flur ? { flur: flur.slice(0, 20) } : {}),
    ...(number ? { number: number.slice(0, 30) } : {}),
    ...(Number.isFinite(area) && area > 0 ? { officialArea: area } : {}),
    ...(address ? { address: address.slice(0, 200) } : {}),
    ring,
  };
}

/** "003" → "3"; non-numbers stay as they are. */
function stripZeros(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return /^\d+$/.test(value) ? String(Number(value)) : value;
}

/** Outer ring of the parcel's (largest) polygon, converted to UTM 32N, without the closing point. */
function outerRing(feature: XmlElement, defaultSrs: string | undefined): Utm[] | null {
  return largestPolygon(feature, defaultSrs)?.ring ?? null;
}

/** The largest polygon of a feature: its outer ring and its holes (interior rings) of at least three points. */
function largestPolygon(feature: XmlElement, defaultSrs: string | undefined): { ring: Utm[]; holes: Utm[][] } | null {
  const polygons = findAll(feature, 'Polygon').concat(findAll(feature, 'PolygonPatch'));
  let best: { ring: Utm[]; holes: Utm[][] } | null = null;
  let bestArea = 0;
  for (const polygon of polygons) {
    const exterior = findFirst(polygon, 'exterior', 'outerBoundaryIs');
    if (!exterior) continue;
    const srs = srsOf(polygon, feature) ?? defaultSrs;
    const ring = ringPoints(exterior, srs);
    const area = Math.abs(ringArea(ring));
    if (ring.length >= 3 && area > bestArea) {
      const holes = polygon.children
        .filter((child) => child.local === 'interior' || child.local === 'innerBoundaryIs')
        .map((interior) => ringPoints(interior, srs))
        .filter((hole) => hole.length >= 3);
      best = { ring, holes };
      bestArea = area;
    }
  }
  return best;
}

function srsOf(polygon: XmlElement, feature: XmlElement): string | undefined {
  return polygon.attributes.srsName ?? findFirst(feature, 'MultiSurface', 'Surface', 'MultiPolygon')?.attributes.srsName;
}

/** Every coordinate list inside the exterior ring, in order (rings can be made of several curve pieces). */
function ringPoints(exterior: XmlElement, srs: string | undefined): Utm[] {
  const points: Utm[] = [];
  collect(exterior, srs, points);
  // Drop repeated points (curve pieces share their ends) and the closing point
  const unique = points.filter((p, i) => i === 0 || !samePoint(p, points[i - 1]!));
  if (unique.length > 1 && samePoint(unique[0]!, unique[unique.length - 1]!)) unique.pop();
  return unique;
}

function collect(element: XmlElement, srs: string | undefined, points: Utm[]): void {
  for (const child of element.children) {
    if (child.local === 'posList') {
      const dimension = Number(child.attributes.srsDimension ?? child.attributes.dimension ?? 2) === 3 ? 3 : 2;
      pushNumbers(numbers(child.text), dimension, srs, points);
    } else if (child.local === 'pos') {
      const values = numbers(child.text);
      pushNumbers(values.slice(0, 2), 2, srs, points);
    } else if (child.local === 'coordinates') {
      // Old GML 2: "x,y x,y …"
      const values = child.text.trim().split(/\s+/).flatMap((pair) => pair.split(',').slice(0, 2).map(Number));
      pushNumbers(values, 2, srs, points);
    } else {
      collect(child, srs, points);
    }
  }
}

const numbers = (text: string): number[] => text.trim().split(/\s+/).filter(Boolean).map(Number);

function pushNumbers(values: number[], dimension: number, srs: string | undefined, points: Utm[]): void {
  for (let i = 0; i + 1 < values.length; i += dimension) {
    const a = values[i]!;
    const b = values[i + 1]!;
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    points.push(toUtm(a, b, srs));
  }
}

/** Geographic coordinate systems: the URN forms list latitude first, "EPSG:4326" in GML often longitude first. */
function toUtm(a: number, b: number, srs: string | undefined): Utm {
  const code = srs?.match(/(\d{4,5})\s*$/)?.[1];
  if (code === '4326' || code === '4258') {
    const latFirst = srs!.includes('urn:') || srs!.includes('/def/crs/') ? true : Math.abs(a) > Math.abs(b);
    return latLonToUtm32(latFirst ? { lat: a, lon: b } : { lat: b, lon: a });
  }
  if (code && code !== '25832') {
    throw new ParcelFormatError(`Koordinatensystem EPSG:${code} wird nicht unterstützt (erwartet: EPSG:25832 oder 4326).`);
  }
  return { easting: a, northing: b };
}

const samePoint = (a: Utm, b: Utm) => Math.abs(a.easting - b.easting) < 0.001 && Math.abs(a.northing - b.northing) < 0.001;

export function ringArea(ring: readonly Utm[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    sum += a.easting * b.northing - b.easting * a.northing;
  }
  return sum / 2;
}
