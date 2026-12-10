import { describe, expect, it, vi } from 'vitest';
import { addressSearchUrl, parseAddressResults, wantedHouseNumber } from '../io/online/addressSearch';
import { ALKIS_WFS, STREET_RADIUS, TOWN_RADIUS, addressMatches, findParcelsByAddress, parcelsByStreetUrl, streetKey } from '../io/online/alkis';
import { parseParcelsGml } from '../io/online/gml';
import { ALLOWED_ORIGINS, errorReason, isTemporary, OnlineError, statusMessage } from '../io/online/onlineFetch';
import { searchPlotByAddress, splitAddress } from '../io/online/plotSearch';

/**
 * OpenStreetMap does not know every house number (new houses, house numbers on split parcels like 7/1). Then the
 * address search only finds the street, and the app looks the number up in the official addresses of the parcels
 * (ALKIS "Lagebezeichnung") instead of loading whatever parcel lies under the street's point.
 */

const E0 = 477836;
const N0 = 5604685;
const ring = (e: number, n: number) => `${e} ${n} ${e + 20} ${n} ${e + 20} ${n + 30} ${e} ${n + 30} ${e} ${n}`;
const member = (id: string, number: string, address: string, e: number, n: number) =>
  `<wfs:member><ave:Flurstueck gml:id="${id}"><ave:gemarkung>Wieseck</ave:gemarkung><ave:flur>4</ave:flur>` +
  `<ave:flstnrzae>${number}</ave:flstnrzae><ave:lagebeztxt>${address}</ave:lagebeztxt><ave:geometrie>` +
  `<gml:Polygon srsName="urn:ogc:def:crs:EPSG::25832"><gml:exterior><gml:LinearRing><gml:posList>${ring(e, n)}</gml:posList>` +
  `</gml:LinearRing></gml:exterior></gml:Polygon></ave:geometrie></ave:Flurstueck></wfs:member>`;
const collection = (...members: string[]) =>
  `<?xml version="1.0"?><wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:gml="http://www.opengis.net/gml/3.2" ` +
  `xmlns:ave="http://repository.gdi-de.org/schemas/adv/produkt/alkis-vereinfacht/2.0">${members.join('')}</wfs:FeatureCollection>`;

describe('house number missing in OpenStreetMap', () => {
  it('reads the house number of a typed address (not the postcode)', () => {
    expect(wantedHouseNumber('Musterweg 7, Gießen')).toBe('7');
    expect(wantedHouseNumber('Musterweg 7a, 35390 Gießen')).toBe('7a');
    expect(wantedHouseNumber('Musterweg 7 A Gießen')).toBe('7a');
    expect(wantedHouseNumber('Musterweg, 35390 Gießen')).toBeUndefined();
  });

  it('asks OpenStreetMap for the address details and marks hits that are only the street', () => {
    expect(new URL(addressSearchUrl('Musterweg 7')).searchParams.get('addressdetails')).toBe('1');
    const answer = JSON.stringify([
      { lat: '50.58', lon: '8.68', display_name: 'Musterweg, Gießen, Hessen, Deutschland', address: { road: 'Musterweg' } },
      { lat: '50.59', lon: '8.69', display_name: '7, Musterweg, Gießen', address: { road: 'Musterweg', house_number: '7' } },
    ]);
    const [street, house] = parseAddressResults(answer, 'Musterweg 7, Gießen');
    expect(street).toMatchObject({ street: 'Musterweg', missingNumber: '7' });
    expect(house).toMatchObject({ street: 'Musterweg', houseNumber: '7' });
    expect(house!.missingNumber).toBeUndefined();
    // Without a number in the query nothing is missing
    expect(parseAddressResults(answer, 'Musterweg Gießen')[0]!.missingNumber).toBeUndefined();
  });

  it('compares street names written differently', () => {
    expect(streetKey('Musterstraße')).toBe(streetKey('Musterstr.'));
    expect(streetKey('Muster-Straße')).toBe(streetKey('Musterstrasse'));
    expect(streetKey('Straßburger Weg')).not.toBe(streetKey('Weg'));
  });

  it('finds a house number in the official address text', () => {
    expect(addressMatches('Musterweg 7', 'Musterweg', '7')).toBe(true);
    expect(addressMatches('Musterweg 5, 7a', 'Musterweg', '7a')).toBe(true);
    expect(addressMatches('Musterweg 5, 7a', 'Musterweg', '7')).toBe(false);
    expect(addressMatches('Musterweg 17', 'Musterweg', '7')).toBe(false);
    expect(addressMatches('Musterstr. 7', 'Musterstraße', '7')).toBe(true);
    expect(addressMatches('Musterweg 3 - 9', 'Musterweg', '7')).toBe(true);
    expect(addressMatches('Am Rain 7; Musterweg 2', 'Musterweg', '7')).toBe(false);
    expect(addressMatches('Musterweg', 'Musterweg', '7')).toBe(false);
  });

  it('asks the land registry only for the street name in a map rectangle, safely escaped', () => {
    const url = new URL(parcelsByStreetUrl({ easting: E0, northing: N0 }, 'Muster<&>straße'));
    expect(`${url.origin}${url.pathname}`).toBe(ALKIS_WFS);
    expect(ALLOWED_ORIGINS).toContain(url.origin);
    const filter = url.searchParams.get('FILTER')!;
    expect(filter).toContain('<fes:ValueReference>ave:lagebeztxt</fes:ValueReference>');
    expect(filter).toContain('<fes:Literal>*Muster&lt;&amp;&gt;*</fes:Literal>');
    expect(filter).toContain('<fes:BBOX>');
    expect(filter).not.toMatch(/\b7\b/);
  });

  it('reads the official address of a parcel', () => {
    const [parcel] = parseParcelsGml(collection(member('a', '7', 'Musterweg 7', E0, N0)));
    expect(parcel!.address).toBe('Musterweg 7');
  });

  it('picks the parcels with that address, nearest first, from an answer with the whole street', async () => {
    const answer = collection(
      member('a', '5', 'Musterweg 5', E0 - 40, N0),
      member('b', '7', 'Musterweg 7', E0 + 200, N0),
      member('c', '9', 'Musterweg 9', E0 + 40, N0),
      member('d', '30', 'Musterweg 7', E0 + 20, N0),
      member('e', '31', 'Am Musterweg 7', E0, N0),
    );
    const fetcher = vi.fn(async (_input: string, _init: RequestInit) => new Response(answer, { status: 200 }));
    const found = await findParcelsByAddress('online', { easting: E0, northing: N0 }, 'Musterweg', '7', { fetcher });
    expect(found.map((parcel) => parcel.number)).toEqual(['30', '7']);
    expect(fetcher).toHaveBeenCalledTimes(1);
    // Offline projects never ask
    await expect(findParcelsByAddress('offline', { easting: E0, northing: N0 }, 'Musterweg', '7', { fetcher })).rejects.toMatchObject({
      kind: 'blocked',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('points to the search by parcel number when the land registry cannot search by address', async () => {
    const refusal = '<?xml version="1.0"?><ows:ExceptionReport xmlns:ows="http://www.opengis.net/ows/1.1"><ows:Exception><ows:ExceptionText>unknown property</ows:ExceptionText></ows:Exception></ows:ExceptionReport>';
    const fetcher = vi.fn(async (_input: string, _init: RequestInit) => new Response(refusal, { status: 200 }));
    await expect(findParcelsByAddress('online', { easting: E0, northing: N0 }, 'Musterweg', '7', { fetcher })).rejects.toThrow(/Gemarkung und Flurstück/);
  });

  it('searches the land registry right away when OpenStreetMap only knows the street, and offers the parcels', async () => {
    const osm = JSON.stringify([
      { lat: '50.5938', lon: '8.6870', display_name: 'Musterweg, Wieseck, Gießen', address: { road: 'Musterweg' } },
      { lat: '50.60', lon: '8.70', display_name: '3, Amselweg, Gießen', address: { road: 'Amselweg', house_number: '3' } },
    ]);
    const e = 477836;
    const n = 5604685;
    const registry = collection(member('a', '7', 'Musterweg 7', e, n), member('b', '9', 'Musterweg 9', e + 20, n));
    const urls: string[] = [];
    const fetcher = vi.fn(async (input: string, _init: RequestInit) => {
      urls.push(input);
      return new Response(input.startsWith('https://nominatim.openstreetmap.org/') ? osm : registry, { status: 200 });
    });
    const steps: string[] = [];
    const result = await searchPlotByAddress('online', 'Musterweg 7 35396 Gießen', { fetcher, onRegistrySearch: () => steps.push('registry') });
    expect(result.missing).toEqual({ street: 'Musterweg', number: '7' });
    expect(result.parcels.map((parcel) => parcel.number)).toEqual(['7']);
    // The street alone is no longer offered: it would load the parcel under the street's point
    expect(result.places.map((place) => place.street)).toEqual(['Amselweg']);
    expect(steps).toEqual(['registry']);
    expect(urls.filter((url) => url.startsWith(ALKIS_WFS))).toHaveLength(1);
  });

  it('keeps the address hits when the land registry cannot be searched', async () => {
    const osm = JSON.stringify([{ lat: '50.5938', lon: '8.6870', display_name: 'Musterweg, Gießen', address: { road: 'Musterweg' } }]);
    const fetcher = vi.fn(async (input: string, _init: RequestInit) =>
      input.startsWith('https://nominatim.openstreetmap.org/') ? new Response(osm, { status: 200 }) : new Response('kaputt', { status: 500 }),
    );
    const result = await searchPlotByAddress('online', 'Musterweg 7, Gießen', { fetcher, retryDelayMs: 0 });
    expect(result.registryFailed).toBe(true);
    expect(result.parcels).toEqual([]);
    expect(result.missing?.number).toBe('7');
    // The reason is shown, not only "could not be searched"
    expect(result.registryError).toBe('Das Kataster Hessen ist gerade gestört (500)');
    // Tried twice, then no further searches against a server that is down
    expect(fetcher.mock.calls.filter(([url]) => url.startsWith(ALKIS_WFS))).toHaveLength(2);
  }, 15_000);

  it('tries the land registry once more when it is busy for a moment', async () => {
    const osm = JSON.stringify([{ lat: '50.5938', lon: '8.6870', display_name: 'Musterweg, Gießen', address: { road: 'Musterweg' } }]);
    const registry = collection(member('a', '7', 'Musterweg 7', E0, N0));
    let registryCalls = 0;
    const fetcher = vi.fn(async (input: string, _init: RequestInit) => {
      if (input.startsWith('https://nominatim.openstreetmap.org/')) return new Response(osm, { status: 200 });
      registryCalls += 1;
      return registryCalls === 1 ? new Response('busy', { status: 503 }) : new Response(registry, { status: 200 });
    });
    const result = await searchPlotByAddress('online', 'Musterweg 7, Gießen', { fetcher, retryDelayMs: 0 });
    expect(result.parcels.map((parcel) => parcel.number)).toEqual(['7']);
    expect(result.registryFailed).toBeUndefined();
    expect(registryCalls).toBe(2);
  });

  it('does not repeat requests refused for good (e.g. a wrong query)', async () => {
    const osm = JSON.stringify([{ lat: '50.5938', lon: '8.6870', display_name: 'Musterweg, Gießen', address: { road: 'Musterweg' } }]);
    let registryCalls = 0;
    const fetcher = vi.fn(async (input: string, _init: RequestInit) => {
      if (input.startsWith('https://nominatim.openstreetmap.org/')) return new Response(osm, { status: 200 });
      registryCalls += 1;
      return new Response('bad', { status: 400 });
    });
    const result = await searchPlotByAddress('online', 'Musterweg 7', { fetcher, retryDelayMs: 0 });
    expect(result.registryError).toBe('Das Kataster Hessen meldet einen Fehler (400)');
    // The street search and the search around the street, each once
    expect(registryCalls).toBe(2);
  });

  it('explains refused requests in plain words', () => {
    expect(statusMessage(429)).toMatch(/zu viele Anfragen/);
    expect(statusMessage(503)).toMatch(/gestört \(503\)/);
    // Reported from an iPhone on mobile data: say which server refused, and what may help
    expect(statusMessage(403, 'https://www.gds.hessen.de')).toBe(
      'Das Kataster Hessen lehnt Anfragen aus deinem Netz gerade ab (403). Versuch es in einem anderen Netz (z. B. WLAN statt Mobilfunk) oder später noch einmal.',
    );
    expect(statusMessage(429, 'https://nominatim.openstreetmap.org')).toMatch(/^Die Adresssuche von OpenStreetMap meldet zu viele/);
    expect(isTemporary(new OnlineError('x', 'server', 429))).toBe(true);
    expect(isTemporary(new OnlineError('x', 'server', 404))).toBe(false);
    expect(isTemporary(new OnlineError('x', 'network'))).toBe(false);
    const wrapped = new OnlineError('Das Kataster konnte nicht durchsucht werden.', 'server', 503, new OnlineError('Der Server ist gerade gestört (503).', 'server', 503));
    expect(errorReason(wrapped)).toBe('Der Server ist gerade gestört (503)');
  });

  it('splits a typed address into street, house number and town', () => {
    expect(splitAddress('Musterweg 7 35396 Gießen')).toEqual({ street: 'Musterweg', number: '7', place: '35396 Gießen' });
    expect(splitAddress('Am Rain 12a, Gießen')).toEqual({ street: 'Am Rain', number: '12a', place: 'Gießen' });
    expect(splitAddress('Musterstraße 7 A, 35396 Gießen')).toEqual({ street: 'Musterstraße', number: '7a', place: '35396 Gießen' });
    expect(splitAddress('Gießen, Musterweg 7')).toEqual({ street: 'Musterweg', number: '7', place: 'Gießen' });
    expect(splitAddress('Musterweg 7 , 35396 Gießen')).toEqual({ street: 'Musterweg', number: '7', place: '35396 Gießen' });
    expect(splitAddress('Musterweg 7')).toEqual({ street: 'Musterweg', number: '7', place: '' });
    expect(splitAddress('Musterweg, Gießen')).toBeNull();
    expect(splitAddress('35396 Gießen')).toBeNull();
  });

  it('narrows a search of a whole municipality to the house number on the server', () => {
    const near = new URL(parcelsByStreetUrl({ easting: E0, northing: N0 }, 'Musterweg', STREET_RADIUS)).searchParams.get('FILTER')!;
    const wide = new URL(parcelsByStreetUrl({ easting: E0, northing: N0 }, 'Musterweg', TOWN_RADIUS, '7a')).searchParams.get('FILTER')!;
    expect(near).toContain('<fes:Literal>*Musterweg*</fes:Literal>');
    expect(wide).toContain('<fes:Literal>*Musterweg*7*</fes:Literal>');
    expect(wide).toContain(`${E0 - TOWN_RADIUS} ${N0 - TOWN_RADIUS}`);
  });

  /** A fake OpenStreetMap that answers per query, and a land registry that has the house in a village of the town. */
  const fakeServers = (answers: Record<string, unknown[]>) => {
    const registry = collection(member('a', '7', 'Musterweg 7', E0 + 3000, N0 + 2000), member('b', '9', 'Musterweg 9', E0 + 3020, N0 + 2000));
    const requests: string[] = [];
    const fetcher = vi.fn(async (input: string, _init: RequestInit) => {
      requests.push(input);
      // The street search near a point OpenStreetMap gives finds nothing here; only the wide search with the number does
      if (!input.startsWith('https://nominatim.openstreetmap.org/')) {
        return new Response(new URL(input).searchParams.get('FILTER')!.includes('*Musterweg*7*') ? registry : collection(), { status: 200 });
      }
      const query = new URL(input).searchParams.get('q')!;
      return new Response(JSON.stringify(answers[query] ?? []), { status: 200 });
    });
    return { fetcher, requests };
  };
  const town = { lat: '50.5938', lon: '8.6870', display_name: 'Gießen, Hessen, 35396, Deutschland', address: { town: 'Gießen' } };

  it('searches the land registry around the town when OpenStreetMap does not find the address at all', async () => {
    const { fetcher, requests } = fakeServers({ '35396 Gießen': [town] });
    // (OpenStreetMap knows nothing at all for the full address here)
    const steps: string[] = [];
    const result = await searchPlotByAddress('online', 'Musterweg 7 35396 Gießen', { fetcher, onRegistrySearch: () => steps.push('registry') });
    expect(result.parcels.map((parcel) => parcel.number)).toEqual(['7']);
    expect(result.missing).toEqual({ street: 'Musterweg', number: '7' });
    expect(steps).toEqual(['registry']);
    // Second address search: only the town; then one wide registry search with the house number in the filter
    expect(requests.filter((url) => url.startsWith('https://nominatim.openstreetmap.org/')).map((url) => new URL(url).searchParams.get('q'))).toEqual([
      'Musterweg 7 35396 Gießen',
      '35396 Gießen',
    ]);
    const registry = requests.filter((url) => url.startsWith(ALKIS_WFS));
    expect(registry).toHaveLength(1);
    expect(new URL(registry[0]!).searchParams.get('FILTER')).toContain('*Musterweg*7*');
  }, 10_000);

  it('searches around the town when the street OpenStreetMap knows has no such house (same name elsewhere)', async () => {
    const elsewhere = { lat: '50.70', lon: '8.90', display_name: 'Musterweg, Anderswo', address: { road: 'Musterweg' } };
    const { fetcher, requests } = fakeServers({ 'Musterweg 7, Gießen': [elsewhere], 'Gießen': [town] });
    const result = await searchPlotByAddress('online', 'Musterweg 7, Gießen', { fetcher });
    expect(result.parcels.map((parcel) => parcel.number)).toEqual(['7']);
    // First the street OpenStreetMap knows (nothing there, it is far away), then the town
    expect(requests.filter((url) => url.startsWith(ALKIS_WFS))).toHaveLength(2);
  }, 10_000);

  it('searches around a place of the first answer without asking the address search again', async () => {
    const { fetcher, requests } = fakeServers({ 'Musterweg 7 , 35396 Gießen': [town] });
    const result = await searchPlotByAddress('online', 'Musterweg 7 , 35396 Gießen', { fetcher });
    expect(result.parcels.map((parcel) => parcel.number)).toEqual(['7']);
    expect(requests.filter((url) => url.startsWith('https://nominatim.openstreetmap.org/'))).toHaveLength(1);
  });

  it('does not search the land registry when OpenStreetMap knows the house', async () => {
    const house = { lat: '50.5938', lon: '8.6870', display_name: '7, Musterweg, Gießen', address: { road: 'Musterweg', house_number: '7' } };
    const { fetcher, requests } = fakeServers({ 'Musterweg 7, Gießen': [house] });
    const result = await searchPlotByAddress('online', 'Musterweg 7, Gießen', { fetcher });
    expect(result.places).toHaveLength(1);
    expect(result.parcels).toEqual([]);
    expect(requests).toHaveLength(1);
  });
});
