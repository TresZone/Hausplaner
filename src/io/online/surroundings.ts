import type { BuildingData, LandUseData, SurroundingsData } from '../../model/surroundings';
import type { Utm } from '../../utils/utm';
import { ALKIS_WFS, AVE_NAMESPACE } from './alkis';
import { loadBuildings3d } from './buildings3d';
import { ParcelFormatError, parseGmlFeatures } from './gml';
import { type Fetcher, OnlineError, onlineFetchText } from './onlineFetch';
import { childText } from './xml';

/**
 * The surroundings of the plot from the land registry of Hessen ("ALKIS vereinfacht", same service and licence
 * as the parcels): buildings (feature type GebaeudeBauwerk) and the actual land use (Nutzung), of which the
 * streets, paths and squares are used. Sent: only a map rectangle in UTM coordinates.
 */

export const BUILDING_TYPE = 'ave:GebaeudeBauwerk';
export const LAND_USE_TYPE = 'ave:Nutzung';
const SRS = 'urn:ogc:def:crs:EPSG::25832';

/** Half the width of the square around the plot whose surroundings are loaded (m). */
export const SURROUNDING_RADIUS = 60;
const MAX_FEATURES = 500;
/** Land use answers carry large fields and forests with many corners. */
const MAX_BYTES = 12 * 1024 * 1024;

/** Ids have 16 characters; this service appends the kind of the object ("BL"). */
const ID_LENGTH = 16;

export type { BuildingData, LandUseData, SurroundingsData };

/** Request for all features of one type touching the square around `center` (± radius m). */
export function surroundingsUrl(type: typeof BUILDING_TYPE | typeof LAND_USE_TYPE, center: Utm, radius = SURROUNDING_RADIUS): string {
  const round = (value: number) => Math.round(value * 100) / 100;
  const box = [center.easting - radius, center.northing - radius, center.easting + radius, center.northing + radius].map(round);
  const params = new URLSearchParams({
    SERVICE: 'WFS',
    VERSION: '2.0.0',
    REQUEST: 'GetFeature',
    TYPENAMES: type,
    NAMESPACES: `xmlns(ave,${AVE_NAMESPACE})`,
    SRSNAME: SRS,
    COUNT: String(MAX_FEATURES),
    BBOX: `${box.join(',')},${SRS}`,
  });
  return `${ALKIS_WFS}?${params.toString()}`;
}

export function parseBuildings(text: string): BuildingData[] {
  return parseGmlFeatures(text, ['GebaeudeBauwerk', 'AX_Gebaeude']).map(({ element, ring }) => {
    const purpose = childText(element, 'funktion', 'gebnutzbez', 'gebaeudefunktion');
    const storeysText = childText(element, 'anzahlgs', 'anzahlDerOberirdischenGeschosse');
    const storeys = storeysText ? Number(storeysText) : NaN;
    const address = childText(element, 'lagebeztxt', 'lagebezeichnung');
    const id = childText(element, 'oid')?.slice(0, ID_LENGTH);
    return {
      ring,
      ...(id ? { id } : {}),
      ...(purpose ? { function: purpose.slice(0, 60) } : {}),
      ...(Number.isInteger(storeys) && storeys > 0 && storeys < 60 ? { storeys } : {}),
      ...(address ? { address: address.slice(0, 80) } : {}),
    };
  });
}

export function parseLandUse(text: string): LandUseData[] {
  return parseGmlFeatures(text, ['Nutzung']).flatMap(({ element, ring, holes }) => {
    const use = childText(element, 'nutzart', 'bez');
    if (!use) return [];
    const name = childText(element, 'name');
    return [{ ring, ...(holes.length > 0 ? { holes } : {}), use: use.slice(0, 60), ...(name ? { name: name.slice(0, 80) } : {}) }];
  });
}

/**
 * Loads buildings with their roofs and the land use around a point (the middle of the own plot). The roofs come
 * from another server; without its answer the houses are plain blocks.
 */
export async function loadSurroundings(
  mode: 'offline' | 'online',
  center: Utm,
  options: { signal?: AbortSignal; fetcher?: Fetcher } = {},
): Promise<SurroundingsData> {
  const fetchText = (url: string) =>
    onlineFetchText({ mode, url, accept: 'application/gml+xml, text/xml, */*', signal: options.signal, maxBytes: MAX_BYTES }, options.fetcher);
  const loadingRoofs = loadBuildings3d(mode, center, SURROUNDING_RADIUS, options).catch(() => null);
  try {
    const buildings = parseBuildings(await fetchText(surroundingsUrl(BUILDING_TYPE, center)));
    const landUse = parseLandUse(await fetchText(surroundingsUrl(LAND_USE_TYPE, center)));
    const roofs = await loadingRoofs;
    if (options.signal?.aborted) throw new OnlineError('Abgebrochen.', 'aborted');
    if (!roofs) return { buildings, landUse, roofsMissing: true };
    const byId = new Map(roofs.map(({ id, roof }) => [id, roof]));
    return {
      buildings: buildings.map((building) => {
        const roof = building.id ? byId.get(building.id) : undefined;
        return roof ? { ...building, roof } : building;
      }),
      landUse,
    };
  } catch (error) {
    if (error instanceof ParcelFormatError) throw new OnlineError(error.message, 'server');
    throw error;
  }
}
