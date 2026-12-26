import type { Utm, UtmBox } from '../../utils/utm';
import { type Fetcher, onlineFetchImage } from './onlineFetch';

/**
 * Aerial photos and maps of Hessen (HVBG, free use under § 18 HVGG / Datenlizenz Deutschland – Zero – 2.0)
 * from the official map servers (WMS). Sent: only a map rectangle in UTM 32N coordinates and the image size.
 *
 * - The aerial photo under the plan and in 3D (DOP20: 20 cm per pixel).
 * - The map for choosing the plot: aerial photo with the parcel boundaries and numbers, or the topographic map.
 */

/** Aerial photos (DOP) of Hessen. */
export const AERIAL_WMS = 'https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows';
/** Maps of Hessen (cadastral map, topographic maps). */
export const MAPS_WMS = 'https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-maps.ows';

export type { UtmBox };

/** Image size the map servers accept at most (pixels per side). */
export const WMS_MAX_SIZE = 3000;
/** Largest image the app asks for (pixels per side): enough for every screen, small enough for phones. */
export const MAX_IMAGE_SIZE = 2048;

/** Address of one map image (WMS 1.3.0 GetMap; for EPSG:25832 the box is easting, northing). */
export function wmsMapUrl(
  service: string,
  layers: string,
  box: UtmBox,
  width: number,
  height: number,
  format: 'image/jpeg' | 'image/png' = 'image/jpeg',
): string {
  const round = (value: number) => Math.round(value * 100) / 100;
  const size = (value: number) => Math.max(1, Math.min(WMS_MAX_SIZE, Math.round(value)));
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetMap',
    LAYERS: layers,
    STYLES: '',
    CRS: 'EPSG:25832',
    BBOX: [box.west, box.south, box.east, box.north].map(round).join(','),
    WIDTH: String(size(width)),
    HEIGHT: String(size(height)),
    FORMAT: format,
  });
  return `${service}?${params.toString()}`;
}

/** Map scale 1 : n of a map with this many meters per pixel (WMS counts 0.28 mm per pixel). */
export const scaleDenominator = (metersPerPixel: number) => metersPerPixel / 0.00028;

export type MapStyle = 'photo' | 'map';

/**
 * What the plot map shows at a zoom level. Aerial photo: with the parcel boundaries and numbers once they can
 * be read (up to 1 : 80 000), otherwise the plain photo. Map: the cadastral map up close, otherwise the
 * topographic map, and the overview map for the whole state.
 */
export function mapLayers(style: MapStyle, metersPerPixel: number): { service: string; layers: string; format: 'image/jpeg' | 'image/png' } {
  const scale = scaleDenominator(metersPerPixel);
  if (style === 'photo') return { service: AERIAL_WMS, layers: scale <= 80_000 ? 'he_dop_alk_t' : 'he_dop_rgb', format: 'image/jpeg' };
  if (scale <= 10_000) return { service: MAPS_WMS, layers: 'he_alk', format: 'image/png' };
  return { service: MAPS_WMS, layers: scale <= 100_000 ? 'he_dtk' : 'he_uek', format: 'image/png' };
}

/** Half the width of the aerial photo around the plot (m): a little more than the loaded surroundings. */
export const AERIAL_RADIUS = 90;
/** Meters per pixel of the aerial photo: the resolution of the official photos (DOP20). */
export const AERIAL_PIXEL = 0.2;
/** The middle of the photo snaps to this grid (m), so small changes of the plot do not load it again. */
const AERIAL_GRID = 10;

/** Square around a point (the middle of the own plot) that the aerial photo covers. */
export function aerialBox(center: Utm, radius = AERIAL_RADIUS): UtmBox {
  const east = Math.round(center.easting / AERIAL_GRID) * AERIAL_GRID;
  const north = Math.round(center.northing / AERIAL_GRID) * AERIAL_GRID;
  return { west: east - radius, south: north - radius, east: east + radius, north: north + radius };
}

/** Pixel size of the aerial photo for a box (at most MAX_IMAGE_SIZE per side). */
export function aerialImageSize(box: UtmBox): { width: number; height: number } {
  const width = (box.east - box.west) / AERIAL_PIXEL;
  const height = (box.north - box.south) / AERIAL_PIXEL;
  const shrink = Math.min(1, MAX_IMAGE_SIZE / Math.max(width, height));
  return { width: Math.round(width * shrink), height: Math.round(height * shrink) };
}

/** Address of the plain aerial photo (no lines: the app draws the parcels itself). */
export function aerialUrl(box: UtmBox): string {
  const { width, height } = aerialImageSize(box);
  return wmsMapUrl(AERIAL_WMS, 'he_dop20_rgb', box, width, height, 'image/jpeg');
}

/** The same photos on the INSPIRE server (WCS), as a download (see aerialDownloadUrl). */
export const AERIAL_WCS = 'https://inspire-hessen.de/raster/dop20/ows';

/**
 * Address of the plain aerial photo as a JPEG file, for devices the map server refuses. This service refuses
 * requests from other websites (as the terrain model does, see heights.ts), so it is a link for the user: the
 * browser downloads the picture and the user opens it in the app. One picture point per 20 cm, as in the source.
 */
export function aerialCutoutUrl(box: UtmBox): string {
  const params = new URLSearchParams({
    SERVICE: 'WCS',
    VERSION: '2.0.1',
    REQUEST: 'GetCoverage',
    COVERAGEID: 'he_dop20',
    FORMAT: 'image/jpeg',
    // The source has infrared as a fourth channel, which would spoil the colors
    RANGESUBSET: 'Red,Green,Blue',
  });
  // SUBSET is given twice, once per axis
  params.append('SUBSET', `E(${box.west},${box.east})`);
  params.append('SUBSET', `N(${box.south},${box.north})`);
  return `${AERIAL_WCS}?${params.toString()}`;
}

/** A loaded map or aerial image with the rectangle it shows. */
export interface MapImage<T = ImageBitmap> {
  /** Changes whenever another image is loaded. */
  readonly key: string;
  readonly box: UtmBox;
  readonly image: T;
  readonly width: number;
  readonly height: number;
}

export const boxKey = (box: UtmBox) => [box.west, box.south, box.east, box.north].map((value) => value.toFixed(1)).join(',');

/** Loads a map image (online projects only, see onlineFetch.ts). */
export function loadMapImage(
  mode: 'offline' | 'online',
  url: string,
  options: { signal?: AbortSignal; fetcher?: Fetcher } = {},
): Promise<Blob> {
  return onlineFetchImage({ mode, url, accept: 'image/jpeg, image/png', maxBytes: 12 * 1024 * 1024, timeoutMs: 30_000, signal: options.signal }, options.fetcher);
}
