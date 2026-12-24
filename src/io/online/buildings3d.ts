import type { BuildingRoof, RoofPoint } from '../../model/surroundings';
import { pointInPolygon, polygonCentroid } from '../../utils/geometry';
import { latLonToUtm32, type Utm, utm32ToLatLon } from '../../utils/utm';
import { parseGmlRoot } from './gml';
import { type Fetcher, onlineFetchText } from './onlineFetch';
import { findAll, findFirst, type XmlElement } from './xml';

/**
 * Real roof shapes of the buildings around the plot: the 3D building model of Hessen ("LoD2": walls and
 * simplified roofs, heights to about 1 m) from the INSPIRE download service of the HVBG. Free use under the
 * Datenlizenz Deutschland – Zero – 2.0. Sent: only a map rectangle (latitude/longitude).
 *
 * Unlike the terrain model on the same server (see heights.ts) this service answers requests from other websites.
 */

export const BUILDINGS_3D_WFS = 'https://inspire-hessen.de/ows/services/org.2.ef07833e-78a6-4c2c-a895-e31de788aac3_wfs';
/** Latitude, longitude and height. Without asking for it the server answers in 2D, without any heights. */
const SRS_3D = 'http://www.opengis.net/def/crs/EPSG/0/7423';
const MAX_FEATURES = 500;
/** A dense old town needs about 3 MB for the loaded square. */
const MAX_BYTES = 12 * 1024 * 1024;

/** Request for the 3D buildings touching the square around `center` (± radius m). */
export function buildings3dUrl(center: Utm, radius: number): string {
  const corners = [-radius, radius].flatMap((dx) =>
    [-radius, radius].map((dy) => utm32ToLatLon({ easting: center.easting + dx, northing: center.northing + dy })),
  );
  const lats = corners.map((c) => c.lat);
  const lons = corners.map((c) => c.lon);
  const box = [Math.min(...lats), Math.min(...lons), Math.max(...lats), Math.max(...lons)].map((value) => value.toFixed(6));
  const params = new URLSearchParams({
    SERVICE: 'WFS',
    VERSION: '2.0.0',
    REQUEST: 'GetFeature',
    TYPENAMES: 'bu-core3d:Building',
    NAMESPACES: 'xmlns(bu-core3d,http://inspire.ec.europa.eu/schemas/bu-core3d/4.0)',
    SRSNAME: SRS_3D,
    COUNT: String(MAX_FEATURES),
    BBOX: `${box.join(',')},urn:ogc:def:crs:EPSG::4258`,
  });
  return `${BUILDINGS_3D_WFS}?${params.toString()}`;
}

/** Faces steeper than this (vertical share of the normal, about 84°) are walls. */
const WALL = 0.1;
/** Faces this close to the lowest point (m) are the ground. */
const GROUND = 0.3;
/** Smaller faces are leftovers of the automatic modelling (m²). */
const MIN_AREA = 0.1;

/** Reads the roof faces of each building; buildings without a roof are left out. */
export function parseBuildings3d(text: string): BuildingRoof[] {
  return findAll(parseGmlRoot(text), 'Building').flatMap((building) => {
    const id = Object.entries(building.attributes).find(([name]) => name.endsWith('id'))?.[1]?.replace(/^Building_/, '');
    const faces = findAll(building, 'Polygon').flatMap((polygon) => {
      const ring = readRing(polygon);
      return ring ? [ring] : [];
    });
    if (!id || faces.length === 0) return [];
    const ground = Math.min(...faces.flat().map((p) => p.height));
    const roof = roofFaces(faces, ground);
    return roof.length > 0 ? [{ id, roof: roof.map((face) => face.map((p) => ({ ...p, height: p.height - ground }))) }] : [];
  });
}

/** Outer ring of a polygon in UTM with heights, without repeated points and the closing one. */
function readRing(polygon: XmlElement): RoofPoint[] | null {
  const exterior = findFirst(polygon, 'exterior');
  const list = exterior && findFirst(exterior, 'posList');
  if (!list) return null;
  const values = list.text.trim().split(/\s+/).map(Number);
  if (values.length % 3 !== 0 || !values.every(Number.isFinite)) return null;
  const points: RoofPoint[] = [];
  for (let i = 0; i < values.length; i += 3) {
    points.push({ ...latLonToUtm32({ lat: values[i]!, lon: values[i + 1]! }), height: values[i + 2]! });
  }
  const ring = points.filter((p, i) => {
    const q = points[(i + 1) % points.length]!;
    return Math.hypot(p.easting - q.easting, p.northing - q.northing, p.height - q.height) > 0.01;
  });
  return ring.length >= 3 ? ring : null;
}

/** Of all faces of a building those that look up. */
function roofFaces(faces: readonly RoofPoint[][], ground: number): RoofPoint[][] {
  const slopes = faces.flatMap((face) => {
    const { up, size } = facing(face);
    const isGround = Math.max(...face.map((p) => p.height)) < ground + GROUND;
    return size < MIN_AREA || Math.abs(up) < WALL * size || isGround ? [] : [{ face, up, plan: flat(face) }];
  });
  const roof = slopes.filter(({ up }) => up > 0);
  // Some roof faces are drawn the wrong way round. A real underside has its roof above it
  const turned = slopes.filter(({ up, plan }) => up < 0 && !roof.some((other) => pointInPolygon(polygonCentroid(plan), other.plan)));
  return [...roof, ...turned].map(({ face }) => face);
}

/** Any fixed point in Hessen: small numbers keep the geometry exact. */
const ORIGIN: Utm = { easting: 500_000, northing: 5_600_000 };
/** The face from above in meters, x east, y north. */
const flat = (face: readonly RoofPoint[]) => face.map((p) => ({ x: p.easting - ORIGIN.easting, y: p.northing - ORIGIN.northing }));

/** Area of a face (m²) and how much of it looks up (positive) or down. */
function facing(face: readonly RoofPoint[]): { up: number; size: number } {
  const [x0, y0, z0] = [face[0]!.easting, face[0]!.northing, face[0]!.height];
  let [x, y, z] = [0, 0, 0];
  face.forEach((p, i) => {
    const q = face[(i + 1) % face.length]!;
    const [ax, ay, az] = [p.easting - x0, p.northing - y0, p.height - z0];
    const [bx, by, bz] = [q.easting - x0, q.northing - y0, q.height - z0];
    x += (ay * bz - az * by) / 2;
    y += (az * bx - ax * bz) / 2;
    z += (ax * by - ay * bx) / 2;
  });
  return { up: z, size: Math.hypot(x, y, z) };
}

/** Loads the roofs around a point (the middle of the own plot). */
export async function loadBuildings3d(
  mode: 'offline' | 'online',
  center: Utm,
  radius: number,
  options: { signal?: AbortSignal; fetcher?: Fetcher } = {},
): Promise<BuildingRoof[]> {
  const text = await onlineFetchText(
    { mode, url: buildings3dUrl(center, radius), accept: 'application/gml+xml, text/xml, */*', signal: options.signal, maxBytes: MAX_BYTES },
    options.fetcher,
  );
  return parseBuildings3d(text);
}
