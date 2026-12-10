import type { UtmBox } from '../../utils/utm';

/**
 * Real ground heights of Hessen straight from the land survey office (HVBG): the INSPIRE download service (WCS)
 * of the terrain model DGM1 cuts out exactly the square around the plot and delivers it as a small GeoTIFF
 * (1 m raster, ETRS89 / UTM 32N, heights in m above sea level). Free use under the Datenlizenz Deutschland –
 * Zero – 2.0.
 *
 * The service refuses requests from other websites (it answers 403 to every foreign Origin), so the app can't
 * fetch it itself. Instead it offers the address as a plain link: the browser downloads the file like any
 * download, and the user opens it with "Höhen aus Datei". The app itself sends nothing.
 */

/** WCS 2.0 of the terrain model DGM1 of Hessen. */
export const DGM_WCS = 'https://inspire-hessen.de/raster/dgm1/ows';
/** Coverage with the full 1 m raster. */
export const DGM_COVERAGE = 'he_dgm1';
/** Extra meters on each side, so the heights at the edge of the square can be interpolated. */
const MARGIN = 2;

/** Address of the heights for a box (WCS 2.0.1 GetCoverage; axes E and N of EPSG:25832, whole meters). */
export function dgmCutoutUrl(box: UtmBox): string {
  const west = Math.floor(box.west) - MARGIN;
  const east = Math.ceil(box.east) + MARGIN;
  const south = Math.floor(box.south) - MARGIN;
  const north = Math.ceil(box.north) + MARGIN;
  const params = new URLSearchParams({
    SERVICE: 'WCS',
    VERSION: '2.0.1',
    REQUEST: 'GetCoverage',
    COVERAGEID: DGM_COVERAGE,
    FORMAT: 'image/tiff',
  });
  // SUBSET is given twice, once per axis
  params.append('SUBSET', `E(${west},${east})`);
  params.append('SUBSET', `N(${south},${north})`);
  return `${DGM_WCS}?${params.toString()}`;
}
