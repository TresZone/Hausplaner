/**
 * Conversion between geographic coordinates (latitude/longitude in degrees, ETRS89 ≈ WGS84) and
 * UTM zone 32N (EPSG:25832, meters), the official grid of the land survey offices in Hessen.
 *
 * Uses the Krüger series of the transverse Mercator projection (as in Karney 2011), accurate to well
 * below a millimeter inside the zone. GRS80 and WGS84 differ by less than 0.1 mm here.
 */

export interface LatLon {
  /** Degrees north. */
  readonly lat: number;
  /** Degrees east. */
  readonly lon: number;
}

export interface Utm {
  /** Meters east (with the false easting of 500 000 m). */
  readonly easting: number;
  /** Meters north of the equator. */
  readonly northing: number;
}

/** A north-up rectangle in UTM 32N (m). */
export interface UtmBox {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

const A = 6378137; // GRS80 semi-major axis (m)
const F = 1 / 298.257222101; // GRS80 flattening
const K0 = 0.9996;
const FALSE_EASTING = 500000;
/** Central meridian of zone 32 (degrees east). */
const ZONE32_MERIDIAN = 9;

const N = F / (2 - F);
const N2 = N * N;
const N3 = N2 * N;
const N4 = N3 * N;
/** Rectifying radius times the scale factor. */
const AK = ((K0 * A) / (1 + N)) * (1 + N2 / 4 + N4 / 64);
const E = Math.sqrt(F * (2 - F));

const ALPHA = [
  N / 2 - (2 / 3) * N2 + (5 / 16) * N3 + (41 / 180) * N4,
  (13 / 48) * N2 - (3 / 5) * N3 + (557 / 1440) * N4,
  (61 / 240) * N3 - (103 / 140) * N4,
  (49561 / 161280) * N4,
];
const BETA = [
  N / 2 - (2 / 3) * N2 + (37 / 96) * N3 - (1 / 360) * N4,
  (1 / 48) * N2 + (1 / 15) * N3 - (437 / 1440) * N4,
  (17 / 480) * N3 - (37 / 840) * N4,
  (4397 / 161280) * N4,
];

const toRad = (degrees: number) => (degrees * Math.PI) / 180;
const toDeg = (radians: number) => (radians * 180) / Math.PI;

/** Latitude/longitude → UTM zone 32N. */
export function latLonToUtm32({ lat, lon }: LatLon): Utm {
  const phi = toRad(lat);
  const lambda = toRad(lon - ZONE32_MERIDIAN);
  // Conformal latitude
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - E * Math.atanh(E * Math.sin(phi)));
  const xi0 = Math.atan2(t, Math.cos(lambda));
  const eta0 = Math.atanh(Math.sin(lambda) / Math.sqrt(1 + t * t));
  let xi = xi0;
  let eta = eta0;
  ALPHA.forEach((alpha, index) => {
    const j = 2 * (index + 1);
    xi += alpha * Math.sin(j * xi0) * Math.cosh(j * eta0);
    eta += alpha * Math.cos(j * xi0) * Math.sinh(j * eta0);
  });
  return { easting: FALSE_EASTING + AK * eta, northing: AK * xi };
}

/** UTM zone 32N → latitude/longitude. */
export function utm32ToLatLon({ easting, northing }: Utm): LatLon {
  const xi0 = northing / AK;
  const eta0 = (easting - FALSE_EASTING) / AK;
  let xi = xi0;
  let eta = eta0;
  BETA.forEach((beta, index) => {
    const j = 2 * (index + 1);
    xi -= beta * Math.sin(j * xi0) * Math.cosh(j * eta0);
    eta -= beta * Math.cos(j * xi0) * Math.sinh(j * eta0);
  });
  const chi = Math.asin(Math.sin(xi) / Math.cosh(eta));
  // Conformal latitude → geodetic latitude (Newton iteration on tan φ)
  const tauPrime = Math.tan(chi);
  let tau = tauPrime;
  for (let i = 0; i < 6; i++) {
    const sigma = Math.sinh(E * Math.atanh((E * tau) / Math.sqrt(1 + tau * tau)));
    const tauI = tau * Math.sqrt(1 + sigma * sigma) - sigma * Math.sqrt(1 + tau * tau);
    const delta =
      ((tauPrime - tauI) / Math.sqrt(1 + tauI * tauI)) *
      ((1 + (1 - E * E) * tau * tau) / ((1 - E * E) * Math.sqrt(1 + tau * tau)));
    tau += delta;
    if (Math.abs(delta) < 1e-12) break;
  }
  return { lat: toDeg(Math.atan(tau)), lon: ZONE32_MERIDIAN + toDeg(Math.atan2(Math.sinh(eta), Math.cos(xi))) };
}

/** Rough bounding box of Hessen (lat/lon degrees, with a margin). The online search only works there. */
export const HESSEN_BOUNDS = { south: 49.35, north: 51.7, west: 7.7, east: 10.3 } as const;

export function isInHessen({ lat, lon }: LatLon): boolean {
  return lat >= HESSEN_BOUNDS.south && lat <= HESSEN_BOUNDS.north && lon >= HESSEN_BOUNDS.west && lon <= HESSEN_BOUNDS.east;
}
