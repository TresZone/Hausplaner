import { describe, expect, it, vi } from 'vitest';
import { addressPointsUrl, parseAddressPoints } from '../io/online/addressPoints';
import { canUseFallback, findParcels, loadPlotAt } from '../io/online/alkis';
import { GEOPORTAL_PARCELS, geoportalParcelsUrl, parseGeoportalParcels, splitCadastralReference } from '../io/online/geoportal';
import { ALLOWED_ORIGINS, OnlineError } from '../io/online/onlineFetch';
import { searchPlotByAddress } from '../io/online/plotSearch';
import { ringContains } from '../model/parcels';
import { type Utm, utm32ToLatLon } from '../utils/utm';

/**
 * Reported from an iPhone, on mobile data and in the WLAN alike: the ALKIS service of Hessen answers 403 to the
 * browser, while the same request from other programs gets through. The parcels then come from the INSPIRE
 * service of the Geoportal Hessen, the addresses from the official house coordinates. All data here is made up.
 */

const E0 = 477836;
const N0 = 5604685;

/** A made-up parcel of 20 × 30 m as the Geoportal sends it (GeoJSON, longitude/latitude). */
function geoFeature(e: number, n: number, reference: string, label: string, area = 600) {
  const corners: Utm[] = [
    { easting: e, northing: n },
    { easting: e + 20, northing: n },
    { easting: e + 20, northing: n + 30 },
    { easting: e, northing: n + 30 },
    { easting: e, northing: n },
  ];
  return {
    type: 'Feature',
    properties: { label, nationalCadastralReference: reference, areaValue: area, areaValue_uom: 'm2' },
    geometry: { type: 'Polygon', coordinates: [corners.map((c) => utm32ToLatLon(c)).map(({ lat, lon }) => [lon, lat])] },
  };
}
const geoAnswer = (...features: unknown[]) => JSON.stringify({ type: 'FeatureCollection', features });

/** Made-up official addresses ("Hauskoordinaten") as the search service sends them. */
const hakoAnswer = (...entries: { street: string; number: string; letter?: string; e: number; n: number }[]) =>
  `<?xml version="1.0"?><wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:gml="http://www.opengis.net/gml/3.2" ` +
  `xmlns:ms="http://mapserver.gis.umn.edu/mapserver">` +
  entries
    .map(
      (entry, i) =>
        `<wfs:member><ms:hako gml:id="hako.${i}"><ms:msGeometry><gml:Point srsName="urn:ogc:def:crs:EPSG::25832"><gml:pos>${entry.e} ${entry.n}</gml:pos>` +
        `</gml:Point></ms:msGeometry><ms:HA_HAUSNR>${entry.number}</ms:HA_HAUSNR><ms:HA_HAUSNRZU>${entry.letter ?? ''}</ms:HA_HAUSNRZU>` +
        `<ms:HA_STR>${entry.street}</ms:HA_STR></ms:hako></wfs:member>`,
    )
    .join('') +
  `</wfs:FeatureCollection>`;

const refused = () => new Response('<html>Falsche oder unbekannte url</html>', { status: 403 });

describe('second source for the parcels (Geoportal Hessen)', () => {
  it('splits the national parcel number into Flur and number', () => {
    expect(splitCadastralReference('060123004000270004__')).toEqual({ flur: '4', number: '27/4' });
    expect(splitCadastralReference('06012300400027______')).toEqual({ flur: '4', number: '27' });
    expect(splitCadastralReference('Flurstück')).toBeNull();
  });

  it('asks only for a map rectangle, at an allowed server', () => {
    const url = new URL(geoportalParcelsUrl({ easting: E0, northing: N0 }, 60));
    expect(`${url.origin}${url.pathname}`).toBe(GEOPORTAL_PARCELS);
    expect(ALLOWED_ORIGINS).toContain(url.origin);
    const [west, south, east, north] = url.searchParams.get('bbox')!.split(',').map(Number);
    const center = utm32ToLatLon({ easting: E0, northing: N0 });
    expect(west! < center.lon && center.lon < east!).toBe(true);
    expect(south! < center.lat && center.lat < north!).toBe(true);
    // The server only takes some page sizes
    expect(url.searchParams.get('limit')).toBe('500');
  });

  it('reads outline, Flur, number and area', () => {
    const [parcel] = parseGeoportalParcels(geoAnswer(geoFeature(E0, N0, '060123004000270004__', '27/4', 612)));
    expect(parcel).toMatchObject({ label: 'Flurstück 27/4', flur: '4', number: '27/4', officialArea: 612 });
    expect(parcel!.ring).toHaveLength(4);
    expect(parcel!.ring[0]!.easting).toBeCloseTo(E0, 1);
    expect(parcel!.ring[2]!.northing).toBeCloseTo(N0 + 30, 1);
    expect(() => parseGeoportalParcels('<html>')).toThrow(OnlineError);
  });

  it('only stands in for a refusal, not for a server busy for a moment', () => {
    expect(canUseFallback(new OnlineError('x', 'server', 403))).toBe(true);
    expect(canUseFallback(new OnlineError('x', 'network'))).toBe(true);
    expect(canUseFallback(new OnlineError('x', 'server', 503))).toBe(false);
    expect(canUseFallback(new OnlineError('x', 'blocked'))).toBe(false);
    expect(canUseFallback(new OnlineError('x', 'aborted'))).toBe(false);
  });

  it('loads the plot from the Geoportal when the land registry refuses the browser', async () => {
    const point = { easting: E0 + 10, northing: N0 + 15 };
    const fetcher = vi.fn(async (input: string, _init: RequestInit) => {
      if (input.startsWith('https://www.gds.hessen.de/')) return refused();
      if (input.startsWith(GEOPORTAL_PARCELS)) {
        return new Response(geoAnswer(geoFeature(E0, N0, '060123004000270004__', '27/4'), geoFeature(E0 + 20, N0, '060123004000280000__', '28')));
      }
      throw new Error(`unexpected ${input}`);
    });
    const plot = await loadPlotAt('online', point, { fetcher });
    expect(plot.main.number).toBe('27/4');
    expect(ringContains(plot.main.ring, point)).toBe(true);
    expect(plot.neighbours.map((parcel) => parcel.number)).toEqual(['28']);
  });

  it('tells both reasons when the Geoportal does not answer either', async () => {
    const fetcher = vi.fn(async (input: string, _init: RequestInit) =>
      input.startsWith('https://www.gds.hessen.de/') ? refused() : new Response('down', { status: 503 }),
    );
    await expect(loadPlotAt('online', { easting: E0, northing: N0 }, { fetcher, retryDelayMs: 0 })).rejects.toThrow(
      /Kataster Hessen lehnt .* \(403\)\. Auch der Ersatz hat nicht geklappt: Das Geoportal Hessen ist gerade gestört \(503\)/,
    );
  });

  it('says which ways still work when the search by parcel number is refused', async () => {
    const fetcher = vi.fn(async () => refused());
    await expect(findParcels('online', { district: 'Musterhausen', number: '27/4' }, { fetcher })).rejects.toThrow(
      /Such über die Adresse oder tippe das Grundstück auf der Karte an/,
    );
  });
});

describe('official addresses when the land registry refuses the browser', () => {
  it('asks for the addresses in a map rectangle at the map server, with only the fields it needs', () => {
    const url = new URL(addressPointsUrl({ easting: E0, northing: N0 }, 600));
    expect(url.origin).toBe('https://www.gds-srv.hessen.de');
    expect(url.searchParams.get('TYPENAMES')).toBe('ms:hako');
    expect(url.searchParams.get('BBOX')).toBe(`${E0 - 600},${N0 - 600},${E0 + 600},${N0 + 600},urn:ogc:def:crs:EPSG::25832`);
    expect(url.searchParams.get('PROPERTYNAME')).toContain('ms:HA_STR');
    // Street and number are compared in the app, so the request carries no filter
    expect(url.searchParams.has('FILTER')).toBe(false);
  });

  it('reads street, house number with letter and point', () => {
    expect(parseAddressPoints(hakoAnswer({ street: 'Musterweg', number: '7', letter: 'a', e: E0, n: N0 }))).toEqual([
      { street: 'Musterweg', number: '7a', point: { easting: E0, northing: N0 } },
    ]);
    const report =
      '<ows:ExceptionReport xmlns:ows="http://www.opengis.net/ows/1.1"><ows:Exception><ows:ExceptionText>kaputt</ows:ExceptionText></ows:Exception></ows:ExceptionReport>';
    expect(() => parseAddressPoints(report)).toThrow(/kaputt/);
  });

  it('finds the parcel of a house number OpenStreetMap does not know', async () => {
    const osm = JSON.stringify([{ lat: '50.5938', lon: '8.6870', display_name: 'Musterweg, Gießen', address: { road: 'Musterweg' } }]);
    const fetcher = vi.fn(async (input: string, _init: RequestInit) => {
      if (input.startsWith('https://nominatim.openstreetmap.org/')) return new Response(osm);
      if (input.startsWith('https://www.gds.hessen.de/')) return refused();
      if (input.startsWith('https://www.gds-srv.hessen.de/')) {
        return new Response(
          hakoAnswer(
            { street: 'Musterweg', number: '5', e: E0 - 40, n: N0 },
            { street: 'Musterweg', number: '7', e: E0 + 10, n: N0 + 15 },
            { street: 'Am Rain', number: '7', e: E0 + 90, n: N0 },
          ),
        );
      }
      if (input.startsWith(GEOPORTAL_PARCELS)) return new Response(geoAnswer(geoFeature(E0, N0, '060123004000270004__', '27/4')));
      throw new Error(`unexpected ${input}`);
    });
    const result = await searchPlotByAddress('online', 'Musterweg 7, Gießen', { fetcher, retryDelayMs: 0 });
    expect(result.registryFailed).toBeUndefined();
    expect(result.parcels).toHaveLength(1);
    expect(result.parcels[0]).toMatchObject({ number: '27/4', address: 'Musterweg 7' });
  });

  // Reported from an iPhone: the second way was refused or interrupted too, but the message only named the 403 of
  // the land registry, and the second way was never tried again
  describe('when the second way fails as well', () => {
    const osm = JSON.stringify([{ lat: '50.5938', lon: '8.6870', display_name: 'Musterweg, Gießen', address: { road: 'Musterweg' } }]);
    /** Servers of the search; `addresses` and `parcels` answer the n-th request (from 1) to the second sources. */
    const servers = (addresses: (n: number) => Response, parcels: (n: number) => Response) => {
      let addressCalls = 0;
      let parcelCalls = 0;
      return vi.fn(async (input: string, _init: RequestInit) => {
        if (input.startsWith('https://nominatim.openstreetmap.org/')) return new Response(osm);
        if (input.startsWith('https://www.gds.hessen.de/')) return refused();
        if (input.startsWith('https://www.gds-srv.hessen.de/')) return addresses(++addressCalls);
        if (input.startsWith(GEOPORTAL_PARCELS)) return parcels(++parcelCalls);
        throw new Error(`unexpected ${input}`);
      });
    };
    const house = () => new Response(hakoAnswer({ street: 'Musterweg', number: '7', e: E0 + 10, n: N0 + 15 }));
    const parcel = () => new Response(geoAnswer(geoFeature(E0, N0, '060123004000270004__', '27/4')));
    const dropped = (): never => {
      throw new TypeError('Load failed');
    };
    const calls = (fetcher: ReturnType<typeof servers>, origin: string) => fetcher.mock.calls.filter(([url]) => url.startsWith(origin)).length;

    it('tries both sources once more after a dropped connection or a busy server', async () => {
      const fetcher = servers(
        (n) => (n === 1 ? dropped() : house()),
        (n) => (n === 1 ? new Response('busy', { status: 503 }) : parcel()),
      );
      const result = await searchPlotByAddress('online', 'Musterweg 7, Gießen', { fetcher, retryDelayMs: 0 });
      expect(result.registryFailed).toBeUndefined();
      expect(result.parcels.map((entry) => entry.number)).toEqual(['27/4']);
      // Found at the street itself, without a wider search
      expect(calls(fetcher, 'https://www.gds.hessen.de/')).toBe(1);
    });

    it('names the source that failed, not only the 403, and does not keep asking', async () => {
      const fetcher = servers(dropped, parcel);
      const result = await searchPlotByAddress('online', 'Musterweg 7, Gießen', { fetcher, retryDelayMs: 0 });
      expect(result.registryFailed).toBe(true);
      expect(result.registryError).toMatch(/Kataster Hessen lehnt .* \(403\)\. Auch der Ersatz hat nicht geklappt: Der Kartenserver Hessen ist nicht erreichbar/);
      expect(calls(fetcher, 'https://www.gds-srv.hessen.de/')).toBe(2);
    });

    it('names the Geoportal when only the parcel could not be loaded', async () => {
      const result = await searchPlotByAddress('online', 'Musterweg 7, Gießen', {
        fetcher: servers(house, () => new Response('down', { status: 503 })),
        retryDelayMs: 0,
      });
      expect(result.registryError).toMatch(/Auch der Ersatz hat nicht geklappt: Das Geoportal Hessen ist gerade gestört \(503\)$/);
    });

    it('also tries again when the plot is loaded at a point', async () => {
      const fetcher = servers(house, (n) => (n === 1 ? dropped() : parcel()));
      const plot = await loadPlotAt('online', { easting: E0 + 10, northing: N0 + 15 }, { fetcher, retryDelayMs: 0 });
      expect(plot.main.number).toBe('27/4');
    });
  });
});
