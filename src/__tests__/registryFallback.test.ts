import { describe, expect, it, vi } from 'vitest';
import { addressPointsUrl, parseAddressPoints } from '../io/online/addressPoints';
import { canUseFallback, findParcels, loadPlotAt } from '../io/online/alkis';
import { GEOPORTAL_PARCELS, geoportalParcelsUrl, parseGeoportalParcels, splitCadastralReference } from '../io/online/geoportal';
import {
  INSPIRE_ADDRESS_WFS,
  INSPIRE_PARCEL_WFS,
  inspireAddressesUrl,
  inspireParcelId,
  loadInspireAddresses,
  parseInspireAddresses,
  parseInspireDistricts,
  parseInspireParcels,
} from '../io/online/inspire';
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

const INSPIRE_ROOT =
  `<wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
  `xmlns:ad="http://inspire.ec.europa.eu/schemas/ad/4.0" xmlns:gn="http://inspire.ec.europa.eu/schemas/gn/4.0" xmlns:cp="http://inspire.ec.europa.eu/schemas/cp/4.0">`;
const inspireAnswer = (members: string[]) =>
  `<?xml version="1.0"?>${INSPIRE_ROOT}${members.map((member) => `<wfs:member>${member}</wfs:member>`).join('')}</wfs:FeatureCollection>`;

/** Made-up INSPIRE addresses: as in the real answers the letter comes before the number. */
const inspireAddressAnswer = (...entries: { streetId: string; number: string; letter?: string; e: number; n: number }[]) => {
  const designator = (value: string, kind: string) =>
    `<ad:designator><ad:LocatorDesignator><ad:designator>${value}</ad:designator>` +
    `<ad:type xlink:href="http://inspire.ec.europa.eu/codelist/LocatorDesignatorTypeValue/${kind}"/></ad:LocatorDesignator></ad:designator>`;
  const component = (id: string) => `<ad:component xlink:href="https://inspire-hessen.de/ows/services/x_wfs?SERVICE=WFS&amp;ID=${id}#${id}"/>`;
  return inspireAnswer(
    entries.map(
      (entry, i) =>
        `<ad:Address gml:id="Address_${i}"><ad:position><ad:GeographicPosition><ad:geometry><gml:Point srsName="urn:ogc:def:crs:EPSG::25832">` +
        `<gml:pos>${entry.e} ${entry.n}</gml:pos></gml:Point></ad:geometry></ad:GeographicPosition></ad:position><ad:locator><ad:AddressLocator>` +
        (entry.letter ? designator(entry.letter, 'addressNumberExtension') : '') +
        designator(entry.number, 'addressNumber') +
        `</ad:AddressLocator></ad:locator>${component('AdminUnitName_06')}${component(entry.streetId)}</ad:Address>`,
    ),
  );
};

const inspireStreetAnswer = (names: Record<string, string>) =>
  inspireAnswer(
    Object.entries(names).map(
      ([id, name]) =>
        `<ad:ThoroughfareName gml:id="${id}"><ad:name><ad:ThoroughfareNameValue><ad:name><gn:GeographicalName><gn:spelling><gn:SpellingOfName>` +
        `<gn:text>${name}</gn:text></gn:SpellingOfName></gn:spelling></gn:GeographicalName></ad:name></ad:ThoroughfareNameValue></ad:name></ad:ThoroughfareName>`,
    ),
  );

/** The made-up parcel 27/4 (20 × 30 m) as INSPIRE GML. */
const inspireParcelAnswer = (e: number, n: number) =>
  inspireAnswer([
    `<cp:CadastralParcel gml:id="p"><cp:areaValue uom="m2">600.0</cp:areaValue><cp:geometry><gml:Surface srsName="urn:ogc:def:crs:EPSG::25832"><gml:patches>` +
      `<gml:PolygonPatch><gml:exterior><gml:LinearRing><gml:posList>${e} ${n} ${e + 20} ${n} ${e + 20} ${n + 30} ${e} ${n + 30} ${e} ${n}</gml:posList>` +
      `</gml:LinearRing></gml:exterior></gml:PolygonPatch></gml:patches></gml:Surface></cp:geometry><cp:label>27/4</cp:label>` +
      `<cp:nationalCadastralReference>060123004000270004__</cp:nationalCadastralReference></cp:CadastralParcel>`,
  ]);

/** A made-up Gemarkung and one of its Fluren; the real service has both in one list. */
const inspireDistrictAnswer = inspireAnswer(
  [
    ['060123', 'Musterhausen'],
    ['060123004', 'Flur 4'],
  ].map(
    ([key, name]) =>
      `<cp:CadastralZoning gml:id="CadastralZoning_${key}"><cp:name><gn:GeographicalName><gn:spelling><gn:SpellingOfName>` +
      `<gn:text>${name}</gn:text></gn:SpellingOfName></gn:spelling></gn:GeographicalName></cp:name></cp:CadastralZoning>`,
  ),
);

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

  it('finds a parcel by Gemarkung and number in the INSPIRE service when the land registry refuses', async () => {
    const asked: string[][] = [];
    const fetcher = vi.fn(async (input: string, _init: RequestInit) => {
      if (input.startsWith('https://www.gds.hessen.de/')) return refused();
      if (!input.startsWith(INSPIRE_PARCEL_WFS)) throw new Error(`unexpected ${input}`);
      const ids = new URL(input).searchParams.get('RESOURCEID')?.split(',');
      if (!ids) return new Response(inspireDistrictAnswer);
      asked.push(ids);
      return new Response(ids.includes('CadastralParcel_060123004000270004__') ? inspireParcelAnswer(E0, N0) : inspireAnswer([]));
    });
    const query = { district: 'Musterhausen', number: '27/4' };
    const [parcel] = await findParcels('online', { ...query, flur: '4' }, { fetcher, retryDelayMs: 0 });
    expect(parcel).toMatchObject({ district: 'Musterhausen', flur: '4', number: '27/4' });
    expect(asked).toEqual([['CadastralParcel_060123004000270004__']]);
    // Without a Flur all of them are looked up
    expect(await findParcels('online', query, { fetcher, retryDelayMs: 0 })).toHaveLength(1);
    expect(asked[1]!.length).toBeGreaterThan(100);
  });

  it('builds the official parcel ids and reads only Gemarkungen, not their Fluren', () => {
    expect(inspireParcelId('060123', 4, '27')).toBe('CadastralParcel_06012300400027______');
    expect(parseInspireDistricts(inspireDistrictAnswer)).toEqual([{ key: '060123', name: 'Musterhausen' }]);
  });

  it('tells both reasons when nobody answers the search by parcel number', async () => {
    const fetcher = vi.fn(async () => refused());
    await expect(findParcels('online', { district: 'Musterhausen', number: '27/4' }, { fetcher, retryDelayMs: 0 })).rejects.toThrow(
      /Kataster Hessen lehnt .* \(403\)\. Auch der Ersatz hat nicht geklappt: Der INSPIRE-Dienst Hessen lehnt/,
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

  // Reported from an iPhone: the map server refused (403) just like the land registry, so the second way failed as
  // well, and the message only named the first 403
  describe('when another server refuses or fails as well', () => {
    const osm = JSON.stringify([{ lat: '50.5938', lon: '8.6870', display_name: 'Musterweg, Gießen', address: { road: 'Musterweg' } }]);
    type Answer = (call: number) => Response;
    const busy: Answer = () => new Response('busy', { status: 503 });
    const dropped: Answer = () => {
      throw new TypeError('Load failed');
    };
    const inspireHouses: Answer = () =>
      new Response(
        inspireAddressAnswer(
          { streetId: 'ThoroughfareName_0600000000001', number: '7', letter: 'A', e: E0 - 60, n: N0 },
          { streetId: 'ThoroughfareName_0600000000002', number: '7', e: E0 + 90, n: N0 },
          { streetId: 'ThoroughfareName_0600000000001', number: '7', e: E0 + 10, n: N0 + 15 },
        ),
      );
    const mapServerHouses: Answer = () => new Response(hakoAnswer({ street: 'Musterweg', number: '7', e: E0 + 10, n: N0 + 15 }));
    const geoParcel: Answer = () => new Response(geoAnswer(geoFeature(E0, N0, '060123004000270004__', '27/4')));

    /** The land registry always refuses; the other servers answer as given (default: refused as well). */
    const servers = (answers: { inspireAddresses?: Answer; mapServer?: Answer; geoportal?: Answer; inspireParcels?: Answer }) => {
      const calls = { registry: 0, inspireAddresses: 0, mapServer: 0, geoportal: 0, inspireParcels: 0 };
      const answer = (name: keyof typeof answers) => (answers[name] ?? refused)(++calls[name]);
      const fetcher = vi.fn(async (input: string, _init: RequestInit) => {
        if (input.startsWith('https://nominatim.openstreetmap.org/')) return new Response(osm);
        if (input.startsWith('https://www.gds.hessen.de/')) {
          calls.registry++;
          return refused();
        }
        if (input.startsWith(INSPIRE_ADDRESS_WFS)) {
          return new URL(input).searchParams.has('RESOURCEID')
            ? new Response(inspireStreetAnswer({ ThoroughfareName_0600000000001: 'Musterweg', ThoroughfareName_0600000000002: 'Am Rain' }))
            : answer('inspireAddresses');
        }
        if (input.startsWith('https://www.gds-srv.hessen.de/')) return answer('mapServer');
        if (input.startsWith(GEOPORTAL_PARCELS)) return answer('geoportal');
        if (input.startsWith(INSPIRE_PARCEL_WFS)) return answer('inspireParcels');
        throw new Error(`unexpected ${input}`);
      });
      return { fetcher, calls };
    };
    const search = (fetcher: ReturnType<typeof servers>['fetcher']) =>
      searchPlotByAddress('online', 'Musterweg 7, Gießen', { fetcher, retryDelayMs: 0 });

    it('finds the house without the two servers that refuse the phone', async () => {
      const { fetcher, calls } = servers({ inspireAddresses: inspireHouses, geoportal: geoParcel });
      const result = await search(fetcher);
      expect(result.registryFailed).toBeUndefined();
      expect(result.parcels).toHaveLength(1);
      expect(result.parcels[0]).toMatchObject({ number: '27/4', address: 'Musterweg 7' });
      expect(calls).toMatchObject({ registry: 1, mapServer: 0 });
    });

    it('needs only the INSPIRE service when all others refuse', async () => {
      const { fetcher } = servers({ inspireAddresses: inspireHouses, inspireParcels: () => new Response(inspireParcelAnswer(E0, N0)) });
      expect((await search(fetcher)).parcels.map((parcel) => parcel.number)).toEqual(['27/4']);
    });

    it('takes the map server when the INSPIRE service does not answer', async () => {
      const { fetcher } = servers({ inspireAddresses: busy, mapServer: mapServerHouses, geoportal: geoParcel });
      expect((await search(fetcher)).parcels.map((parcel) => parcel.number)).toEqual(['27/4']);
    });

    it('asks all sources once more after a dropped connection or a busy server', async () => {
      const { fetcher, calls } = servers({
        inspireAddresses: (n) => (n === 1 ? dropped(n) : inspireHouses(n)),
        geoportal: (n) => (n === 1 ? busy(n) : geoParcel(n)),
      });
      expect((await search(fetcher)).parcels.map((parcel) => parcel.number)).toEqual(['27/4']);
      // Found at the street itself, without a wider search
      expect(calls.registry).toBe(1);
    });

    it('names every server that failed, and does not keep asking', async () => {
      const { fetcher, calls } = servers({ inspireAddresses: dropped });
      const result = await search(fetcher);
      expect(result.registryFailed).toBe(true);
      expect(result.registryError).toMatch(
        /Kataster Hessen lehnt .* \(403\)\. Auch der Ersatz hat nicht geklappt: Der INSPIRE-Dienst Hessen ist nicht erreichbar .*\. Der Kartenserver Hessen lehnt .* \(403\)$/,
      );
      expect(calls).toMatchObject({ registry: 1, inspireAddresses: 2, mapServer: 2 });
    });

    it('does not ask again after plain refusals', async () => {
      const { fetcher, calls } = servers({});
      expect((await search(fetcher)).registryFailed).toBe(true);
      expect(calls).toMatchObject({ registry: 1, inspireAddresses: 1, mapServer: 1 });
    });

    it('loads the plot at a point from the INSPIRE service when the Geoportal fails', async () => {
      const { fetcher } = servers({ geoportal: busy, inspireParcels: () => new Response(inspireParcelAnswer(E0, N0)) });
      const plot = await loadPlotAt('online', { easting: E0 + 10, northing: N0 + 15 }, { fetcher, retryDelayMs: 0 });
      expect(plot.main).toMatchObject({ number: '27/4', flur: '4' });
    });
  });
});

describe('INSPIRE addresses and parcels (inspire-hessen.de)', () => {
  it('asks for a map rectangle and the house number, not for the street', () => {
    const url = new URL(inspireAddressesUrl({ easting: E0, northing: N0 }, 600, '7'));
    expect(ALLOWED_ORIGINS).toContain(url.origin);
    const filter = url.searchParams.get('FILTER')!;
    expect(filter).toContain(`<gml:lowerCorner>${E0 - 600} ${N0 - 600}</gml:lowerCorner>`);
    expect(filter).toContain('<fes:Literal>7</fes:Literal>');
  });

  it('reads house number with letter, point and street', () => {
    const answer = inspireAddressAnswer({ streetId: 'ThoroughfareName_0600000000001', number: '7', letter: 'A', e: E0, n: N0 });
    expect(parseInspireAddresses(answer)).toEqual([{ streetId: 'ThoroughfareName_0600000000001', number: '7a', point: { easting: E0, northing: N0 } }]);
    expect(() => parseInspireAddresses('<html>')).toThrow(OnlineError);
  });

  it('never sends the street that was typed, and splits long lists of streets', async () => {
    const houses = Array.from({ length: 250 }, (_, i) => ({ streetId: `ThoroughfareName_${i}`, number: '7', e: E0 + i, n: N0 }));
    const asked: string[] = [];
    const fetcher = vi.fn(async (input: string, _init: RequestInit) => {
      asked.push(input);
      const ids = new URL(input).searchParams.get('RESOURCEID')?.split(',');
      return new Response(ids ? inspireStreetAnswer(Object.fromEntries(ids.map((id) => [id, `Weg ${id}`]))) : inspireAddressAnswer(...houses));
    });
    const found = await loadInspireAddresses('online', { easting: E0, northing: N0 }, 6000, '7', { fetcher });
    expect(found).toHaveLength(250);
    expect(asked).toHaveLength(4);
    expect(Math.max(...asked.map((url) => url.length))).toBeLessThan(6000);
  });

  it('reads parcels like the Geoportal does', () => {
    const [parcel] = parseInspireParcels(inspireParcelAnswer(E0, N0));
    expect(parcel).toMatchObject({ label: 'Flurstück 27/4', flur: '4', number: '27/4', officialArea: 600 });
    expect(parcel!.ring).toHaveLength(4);
  });
});
