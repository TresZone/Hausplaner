import type { BuildingData, LandUseData } from '../../model/surroundings';
import type { Utm } from '../../utils/utm';
import { type GmlFeature, parseGmlFeatures, ringArea } from './gml';
import { featureParams, type InspireOptions, loadInspireText, readGml } from './inspire';
import { findAll, findFirst, type XmlElement } from './xml';

/**
 * Buildings and streets around the plot from the INSPIRE services of the HVBG (inspire-hessen.de): the same land
 * registry objects with the same ids as "ALKIS vereinfacht", for devices that service refuses (see alkis.ts).
 * They say less: no house address, no street name, and streets and paths are one kind ("RoadTransport"), so
 * narrow ones are taken for paths. Sent: only a map rectangle. Free use of the Geobasisdaten (§ 24 HVGG).
 */

export const INSPIRE_BUILDING_WFS = 'https://inspire-hessen.de/ows/services/org.2.1f07430b-f7b0-4c4e-a698-fb6c60384f59_wfs';
export const INSPIRE_LAND_USE_WFS = 'https://inspire-hessen.de/ows/services/org.2.5112b27b-55b7-47df-89f0-b169add4a471_wfs';
const SRS = 'urn:ogc:def:crs:EPSG::25832';
const MAX_FEATURES = 500;

function boxUrl(service: string, type: string, namespace: string, center: Utm, radius: number): string {
  const round = (value: number) => Math.round(value * 100) / 100;
  const box = [center.easting - radius, center.northing - radius, center.easting + radius, center.northing + radius].map(round);
  const params = featureParams(type, namespace, MAX_FEATURES);
  params.set('BBOX', `${box.join(',')},${SRS}`);
  return `${service}?${params.toString()}`;
}

export const inspireBuildingsUrl = (center: Utm, radius: number) =>
  boxUrl(INSPIRE_BUILDING_WFS, 'bu-core2d:Building', 'http://inspire.ec.europa.eu/schemas/bu-core2d/4.0', center, radius);
export const inspireLandUseUrl = (center: Utm, radius: number) =>
  boxUrl(INSPIRE_LAND_USE_WFS, 'elu:ExistingLandUseObject', 'http://inspire.ec.europa.eu/schemas/elu/4.0', center, radius);

/** Last part of the code list addresses of all elements with this name, e.g. "…/CurrentUseValue/residential". */
const codes = (element: XmlElement, name: string): string[] =>
  findAll(element, name).flatMap((entry) => entry.attributes['xlink:href']?.split('/').pop() ?? []);

/** INSPIRE codes in the words of the land registry. */
const NATURES: Readonly<Record<string, string>> = { canopy: 'Überdachung', church: 'Kirche', hochhaus: 'Hochhaus' };
const USES: Readonly<Record<string, string>> = {
  residential: 'Wohngebäude',
  ancillary: 'Nebengebäude',
  publicServices: 'Gebäude für öffentliche Zwecke',
  commerceAndServices: 'Gebäude für Wirtschaft oder Gewerbe',
  industrial: 'Gebäude für Wirtschaft oder Gewerbe',
  verkehr: 'Gebäude zum Parken',
};

export function parseInspireBuildings(text: string): BuildingData[] {
  return readGml(() => parseGmlFeatures(text, ['Building'])).map(({ element, ring }) => {
    const id = /^Building_(\w+)$/.exec(element.attributes['gml:id'] ?? '')?.[1];
    const purpose =
      codes(element, 'buildingNature').map((code) => NATURES[code]).find(Boolean) ?? codes(element, 'currentUse').map((code) => USES[code]).find(Boolean);
    const storeys = Number(findFirst(element, 'numberOfFloorsAboveGround')?.text.trim() || NaN);
    return {
      ring,
      ...(id ? { id } : {}),
      ...(purpose ? { function: purpose } : {}),
      ...(Number.isInteger(storeys) && storeys > 0 && storeys < 60 ? { storeys } : {}),
    };
  });
}

/** Road land narrower than this (m) is a path. In samples from six places it told 9 of 10 apart. */
const PATH_WIDTH = 5;

/** Mean width (m) of a long, thin area such as a street: its area shared out along half its edges. */
function meanWidth({ ring, holes }: Pick<GmlFeature, 'ring' | 'holes'>): number {
  const edges = (points: readonly Utm[]) =>
    points.reduce((sum, p, i) => {
      const q = points[(i + 1) % points.length]!;
      return sum + Math.hypot(p.easting - q.easting, p.northing - q.northing);
    }, 0);
  const area = Math.abs(ringArea(ring)) - holes.reduce((sum, hole) => sum + Math.abs(ringArea(hole)), 0);
  return (2 * area) / (edges(ring) + holes.reduce((sum, hole) => sum + edges(hole), 0));
}

/** Streets, paths and car parks; other land use is not needed. */
export function parseInspireLandUse(text: string): LandUseData[] {
  return readGml(() => parseGmlFeatures(text, ['ExistingLandUseObject'])).flatMap(({ element, ring, holes }): LandUseData[] => {
    const code = codes(element, 'hilucsLandUse')[0] ?? '';
    const use = code.startsWith('4_1_1_') ? (meanWidth({ ring, holes }) < PATH_WIDTH ? 'Weg' : 'Straßenverkehr') : code.startsWith('4_2_') ? 'Platz' : null;
    return use ? [{ ring, ...(holes.length > 0 ? { holes } : {}), use }] : [];
  });
}

export const loadInspireBuildings = async (mode: 'offline' | 'online', center: Utm, radius: number, options: InspireOptions = {}): Promise<BuildingData[]> =>
  parseInspireBuildings(await loadInspireText(mode, inspireBuildingsUrl(center, radius), options));

export const loadInspireLandUse = async (mode: 'offline' | 'online', center: Utm, radius: number, options: InspireOptions = {}): Promise<LandUseData[]> =>
  parseInspireLandUse(await loadInspireText(mode, inspireLandUseUrl(center, radius), options));
