import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { contentSecurityPolicy } from '../../securityPolicyPlugin';
import indexHtml from '../../index.html?raw';
import { replaceProjectUndoable, type EditorServices } from '../editor2d/actions';
import { applyPlot, setMode } from '../editor2d/plotActions';
import { EditorStore } from '../editor2d/editorState';
import { worldToScreen } from '../editor2d/viewport';
import { hasContent } from '../io/autosave';
import { addressSearchUrl, parseAddressResults } from '../io/online/addressSearch';
import { ALKIS_WFS, parcelsByNumberUrl, parcelsInBoxUrl, plotAt, splitParcelNumber } from '../io/online/alkis';
import { parseParcelsGml } from '../io/online/gml';
import { ALLOWED_ORIGINS, checkOnlineRequest, OnlineError, onlineFetchText, RateLimiter } from '../io/online/onlineFetch';
import { parseXml, XmlError } from '../io/online/xml';
import { parseParcelFile } from '../io/parcelFile';
import { parseProject, parseProjectWithReport, serializeProject } from '../io/projectJson';
import { createEmptyProject, createWall } from '../model/factory';
import {
  houseCenter,
  mainParcel,
  movePlot,
  type ParcelData,
  parcelArea,
  placeParcels,
  planToUtm,
  removePlot,
  ringCentroid,
  setPlot,
  utmToPlan,
} from '../model/parcels';
import { ProjectStore } from '../model/projectStore';
import { createSampleProject } from '../model/sampleProject';
import { MODEL_VERSION, type Project } from '../model/types';
import { MODE_TEXTS } from '../ui/OnlineInfo';
import { applyTourStep, TOUR_STEPS } from '../ui/tourSteps';
import { isInHessen, latLonToUtm32, utm32ToLatLon } from '../utils/utm';
import { buildPlotBoundaries } from '../viewer3d/siteBuilder';

const services = (project: Project): EditorServices => ({ project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) });

/** A house 10 × 8 m with its corner at the plan origin. */
function houseProject(mode: Project['mode'] = 'online'): Project {
  const empty = createEmptyProject('Test', mode);
  const walls = [
    createWall({ x: 0, y: 0 }, { x: 1000, y: 0 }),
    createWall({ x: 1000, y: 0 }, { x: 1000, y: 800 }),
    createWall({ x: 1000, y: 800 }, { x: 0, y: 800 }),
    createWall({ x: 0, y: 800 }, { x: 0, y: 0 }),
  ];
  return { ...empty, floors: [{ ...empty.floors[0]!, walls }] };
}

/** A made-up parcel 20 × 30 m in UTM 32N near Gießen, and its neighbour to the east. */
const E0 = 477000;
const N0 = 5603000;
const rect = (e: number, n: number, w: number, h: number) => [
  { easting: e, northing: n },
  { easting: e + w, northing: n },
  { easting: e + w, northing: n + h },
  { easting: e, northing: n + h },
];
const MAIN: ParcelData = { label: 'Flurstück 12/3', district: 'Wieseck', flur: '4', number: '12/3', officialArea: 600, ring: rect(E0, N0, 20, 30) };
const EAST: ParcelData = { label: 'Flurstück 13', number: '13', ring: rect(E0 + 20, N0, 25, 30) };

describe('coordinates: latitude/longitude and UTM 32N', () => {
  it('matches the known value on the central meridian', () => {
    const utm = latLonToUtm32({ lat: 50, lon: 9 });
    expect(utm.easting).toBeCloseTo(500000, 3);
    expect(utm.northing).toBeCloseTo(5538630.70, 1);
  });

  it('converts back and forth to the millimeter', () => {
    for (const point of [{ lat: 50.5841, lon: 8.6784 }, { lat: 51.3127, lon: 9.4797 }, { lat: 49.8728, lon: 8.6512 }]) {
      const back = utm32ToLatLon(latLonToUtm32(point));
      expect(back.lat).toBeCloseTo(point.lat, 8);
      expect(back.lon).toBeCloseTo(point.lon, 8);
    }
  });

  it('knows roughly where Hessen is', () => {
    expect(isInHessen({ lat: 50.11, lon: 8.68 })).toBe(true); // Frankfurt
    expect(isInHessen({ lat: 52.52, lon: 13.4 })).toBe(false); // Berlin
  });
});

describe('format 6: mode and plot in the project file', () => {
  it('opens older files as offline projects without a plot', () => {
    const old = JSON.parse(serializeProject(houseProject())) as Record<string, unknown>;
    old.version = 5;
    delete old.mode;
    const project = parseProject(JSON.stringify(old));
    expect(project.version).toBe(MODEL_VERSION);
    expect(project.mode).toBe('offline');
    expect(project.site.parcels).toBeUndefined();
    expect(project.site.geo).toBeUndefined();
  });

  it('keeps mode, map link and parcels when saving and opening', () => {
    const base = houseProject('online');
    const project = { ...base, site: placeParcels(base, MAIN, [EAST]) };
    const loaded = parseProject(serializeProject(project));
    expect(loaded.mode).toBe('online');
    expect(loaded.site.geo).toEqual(project.site.geo);
    expect(loaded.site.parcels).toEqual(project.site.parcels);
  });

  it('skips broken parcels and ignores an implausible map link', () => {
    const data = JSON.parse(serializeProject(houseProject())) as { site: Record<string, unknown> };
    data.site.geo = { easting: 'x', northing: 5 };
    data.site.parcels = [{ id: 'a', polygon: [{ x: 0, y: 0 }] }, { id: 'b', main: true, polygon: [[0, 0], [100, 0], [100, 100]], label: 'X'.repeat(500) }];
    const { project, warnings } = parseProjectWithReport(JSON.stringify(data));
    expect(project.site.geo).toBeUndefined();
    expect(project.site.parcels).toHaveLength(1);
    expect(project.site.parcels![0]!.label.length).toBeLessThanOrEqual(80);
    expect(warnings.join(' ')).toContain('Grundstück');
  });

  it('counts a loaded plot as content worth continuing', () => {
    const base = createEmptyProject('Leer', 'online');
    expect(hasContent(base)).toBe(false);
    expect(hasContent({ ...base, site: placeParcels(base, MAIN, []) })).toBe(true);
  });
});

describe('placing the plot in the plan', () => {
  it('puts the middle of the own plot on the middle of the house, north up', () => {
    const project = houseProject();
    const site = placeParcels(project, MAIN, [EAST]);
    const main = mainParcel(site)!;
    expect(main.main).toBe(true);
    const xs = main.polygon.map((p) => p.x);
    const ys = main.polygon.map((p) => p.y);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(500, 0);
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(400, 0);
    // 20 m wide, 30 m deep; north (larger northing) is up (smaller plan y)
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2000, 0);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(3000, 0);
    expect(houseCenter(project)).toEqual({ x: 500, y: 400 });
    expect(parcelArea(main)).toBe(600);
    expect(site.parcels).toHaveLength(2);
  });

  it('converts plan and map coordinates both ways, also when turned', () => {
    const geo = { crs: 'EPSG:25832' as const, easting: E0, northing: N0, rotation: 30 };
    const point = { easting: E0 + 12.34, northing: N0 - 5.67 };
    const back = planToUtm(geo, utmToPlan(geo, point));
    expect(back.easting).toBeCloseTo(point.easting, 6);
    expect(back.northing).toBeCloseTo(point.northing, 6);
  });

  it('moves and turns the plot together with its map link', () => {
    const project = houseProject();
    const placed = setPlot(project, placeParcels(project, MAIN, [EAST])).apply(project);
    const moved = movePlot(placed, { x: 120, y: -50 }, 12).apply(placed);
    const geo = moved.site.geo!;
    expect(geo.rotation).toBeCloseTo(12, 6);
    // Every corner still lies on its real map position
    mainParcel(moved.site)!.polygon.forEach((corner, index) => {
      const utm = planToUtm(geo, corner);
      expect(utm.easting).toBeCloseTo(MAIN.ring[index]!.easting, 2);
      expect(utm.northing).toBeCloseTo(MAIN.ring[index]!.northing, 2);
    });
  });

  it('is undoable: loading, removing, switching the mode', () => {
    const s = services(houseProject('offline'));
    setMode(s, 'online');
    expect(s.project.project.mode).toBe('online');
    applyPlot(s, MAIN, [EAST]);
    expect(s.project.project.site.parcels).toHaveLength(2);
    s.project.execute(removePlot(s.project.project));
    expect(s.project.project.site.parcels).toBeUndefined();
    s.project.undo();
    expect(s.project.project.site.parcels).toHaveLength(2);
    s.project.undo();
    expect(s.project.project.site.parcels).toBeUndefined();
    s.project.undo();
    expect(s.project.project.mode).toBe('offline');
  });

  it('keeps the plot and the mode when a plan comes back from Claude', () => {
    const s = services(houseProject('online'));
    applyPlot(s, MAIN, []);
    const pasted = createEmptyProject('Von Claude', 'offline');
    replaceProjectUndoable(s, { ...pasted, mode: 'online' as const } as Project);
    expect(s.project.project.mode).toBe('online');
    expect(s.project.project.site.parcels).toHaveLength(1);
    // An offline project is never switched online by a pasted plan
    const offline = services(houseProject('offline'));
    replaceProjectUndoable(offline, { ...pasted, mode: 'online' });
    expect(offline.project.project.mode).toBe('offline');
  });
});

describe('online mode: safety rules for every request', () => {
  const ok = (body: string) => vi.fn(async (_input: string, _init: RequestInit) => new Response(body, { status: 200 }));

  it('never connects from an offline project', async () => {
    const fetcher = ok('[]');
    await expect(onlineFetchText({ mode: 'offline', url: `${ALKIS_WFS}?a=1` }, fetcher)).rejects.toMatchObject({ kind: 'blocked' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('only allows HTTPS to the fixed list of official servers', () => {
    expect(() => checkOnlineRequest('online', 'http://www.gds.hessen.de/x')).toThrow(OnlineError);
    expect(() => checkOnlineRequest('online', 'https://192.168.178.1/')).toThrow(/nicht auf der Liste/);
    expect(() => checkOnlineRequest('online', 'https://fritz.box/')).toThrow(OnlineError);
    expect(() => checkOnlineRequest('online', 'https://www.gds.hessen.de.example.com/')).toThrow(OnlineError);
    expect(() => checkOnlineRequest('online', 'https://user:pw@www.gds.hessen.de/')).toThrow(OnlineError);
    expect(checkOnlineRequest('online', `${ALKIS_WFS}?x=1`).host).toBe('www.gds.hessen.de');
    expect(ALLOWED_ORIGINS.every((origin) => origin.startsWith('https://'))).toBe(true);
  });

  it('sends no cookies, follows no redirects and passes only the request', async () => {
    const fetcher = ok('hallo');
    await expect(onlineFetchText({ mode: 'online', url: `${ALKIS_WFS}?x=1` }, fetcher)).resolves.toBe('hallo');
    const init = fetcher.mock.calls[0]![1];
    expect(init).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error', mode: 'cors' });
  });

  it('refuses answers that are too large and reports server errors', async () => {
    await expect(onlineFetchText({ mode: 'online', url: `${ALKIS_WFS}?x=1`, maxBytes: 10 }, ok('x'.repeat(100)))).rejects.toMatchObject({ kind: 'server' });
    const failing = vi.fn(async () => new Response('', { status: 503 }));
    await expect(onlineFetchText({ mode: 'online', url: `${ALKIS_WFS}?x=1` }, failing)).rejects.toThrow(/503/);
    const offlineNetwork = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(onlineFetchText({ mode: 'online', url: `${ALKIS_WFS}?x=1` }, offlineNetwork)).rejects.toMatchObject({ kind: 'network' });
  });

  it('spaces address searches by at least a second', () => {
    let now = 1000;
    const limiter = new RateLimiter(1100, () => now);
    expect(limiter.reserve()).toBe(0);
    expect(limiter.reserve()).toBe(1100);
    now += 5000;
    expect(limiter.reserve()).toBe(0);
  });

  it('lets the browser block every other server (Content Security Policy)', () => {
    const policy = contentSecurityPolicy(false);
    const connect = policy.split('; ').find((part) => part.startsWith('connect-src'))!;
    expect(connect.split(' ').filter((source) => source.startsWith('http'))).toEqual([...ALLOWED_ORIGINS]);
    expect(policy).toContain("script-src 'self';");
    expect(policy).toContain("object-src 'none'");
    expect(policy).not.toContain('*');
    expect(contentSecurityPolicy(true)).toContain("script-src 'self' 'unsafe-inline'");
  });

  it('keeps the search engines out and loads nothing from other servers in index.html', () => {
    expect(indexHtml).toMatch(/<meta name="robots" content="noindex/);
    expect(indexHtml).not.toMatch(/(src|href)="https?:/);
  });

  it('makes requests to the internet only in onlineFetch.ts', () => {
    // Every source file of the app (tests excluded)
    const sources = import.meta.glob(['../**/*.ts', '../**/*.tsx', '!../__tests__/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    const offenders = Object.entries(sources)
      .filter(([, source]) => /\bfetch\(|XMLHttpRequest|WebSocket\(|EventSource\(|sendBeacon/.test(source))
      .map(([file]) => file)
      .filter((file) => !file.endsWith('onlineFetch.ts') && !file.endsWith('deliverFile.ts') && file !== '../pwa/ownFiles.ts');
    expect(offenders).toEqual([]);
    // Reads only files of the app itself and refuses every other server (see channel.test.tsx)
    expect(sources['../pwa/ownFiles.ts']).toMatch(/url\.origin !== new URL\(page\)\.origin\) throw/);
    // The other one only reads a data URL that the app created itself (the photo)
    expect(sources['../ui/deliverFile.ts']).toMatch(/Data URL/);
  });
});

describe('address search (OpenStreetMap)', () => {
  it('asks only for places in Hessen, at most five', () => {
    const url = new URL(addressSearchUrl('Musterweg 3, Gießen'));
    expect(url.origin).toBe('https://nominatim.openstreetmap.org');
    expect(url.searchParams.get('q')).toBe('Musterweg 3, Gießen');
    expect(url.searchParams.get('bounded')).toBe('1');
    expect(url.searchParams.get('limit')).toBe('5');
  });

  it('reads valid places and ignores everything else', () => {
    const results = parseAddressResults(
      JSON.stringify([
        { lat: '50.58', lon: '8.68', display_name: '3, Musterweg, Gießen, Hessen, 35390, Deutschland' },
        { lat: 'x', lon: '8', display_name: 'kaputt' },
        { lat: '50', lon: '8' },
        '<script>alert(1)</script>',
      ]),
    );
    expect(results).toEqual([{ lat: 50.58, lon: 8.68, label: '3, Musterweg, Gießen, 35390' }]);
    expect(() => parseAddressResults('<html>')).toThrow(OnlineError);
  });
});

const GML = `<?xml version="1.0" encoding="UTF-8"?>
<wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:ave="http://repository.gdi-de.org/schemas/adv/produkt/alkis-vereinfacht/2.0">
  <wfs:member>
    <ave:Flurstueck gml:id="f1">
      <ave:gemarkung>Wieseck</ave:gemarkung>
      <ave:flur>004</ave:flur>
      <ave:flstnrzae>12</ave:flstnrzae>
      <ave:flstnrnen>3</ave:flstnrnen>
      <ave:flaeche>600</ave:flaeche>
      <ave:geometrie>
        <gml:MultiSurface srsName="urn:ogc:def:crs:EPSG::25832">
          <gml:surfaceMember><gml:Polygon><gml:exterior><gml:LinearRing>
            <gml:posList srsDimension="2">${E0} ${N0} ${E0 + 20} ${N0} ${E0 + 20} ${N0 + 30} ${E0} ${N0 + 30} ${E0} ${N0}</gml:posList>
          </gml:LinearRing></gml:exterior></gml:Polygon></gml:surfaceMember>
        </gml:MultiSurface>
      </ave:geometrie>
    </ave:Flurstueck>
  </wfs:member>
  <wfs:member>
    <ave:Flurstueck gml:id="f2">
      <ave:gemarkung>Wieseck &amp; Umgebung</ave:gemarkung>
      <ave:flur>4</ave:flur>
      <ave:flstnrzae>13</ave:flstnrzae>
      <ave:geometrie><gml:Polygon srsName="EPSG:25832"><gml:exterior><gml:Ring><gml:curveMember><gml:LineString>
        <gml:posList>${E0 + 20} ${N0} ${E0 + 45} ${N0} ${E0 + 45} ${N0 + 30}</gml:posList>
      </gml:LineString></gml:curveMember><gml:curveMember><gml:LineString>
        <gml:posList>${E0 + 45} ${N0 + 30} ${E0 + 20} ${N0 + 30} ${E0 + 20} ${N0}</gml:posList>
      </gml:LineString></gml:curveMember></gml:Ring></gml:exterior></gml:Polygon></ave:geometrie>
    </ave:Flurstueck>
  </wfs:member>
</wfs:FeatureCollection>`;

describe('land registry of Hessen (ALKIS)', () => {
  it('reads parcels with number, Gemarkung, Flur, area and outline', () => {
    const parcels = parseParcelsGml(GML);
    expect(parcels).toHaveLength(2);
    expect(parcels[0]).toMatchObject({ label: 'Flurstück 12/3', district: 'Wieseck', flur: '4', number: '12/3', officialArea: 600 });
    expect(parcels[0]!.ring).toHaveLength(4);
    // Rings made of several curve pieces are joined
    expect(parcels[1]!.ring).toHaveLength(4);
    expect(parcels[1]!.district).toBe('Wieseck & Umgebung');
  });

  it('picks the parcel under the address as the own plot', () => {
    const parcels = parseParcelsGml(GML);
    const plot = plotAt(parcels, { easting: E0 + 30, northing: N0 + 10 })!;
    expect(plot.main.number).toBe('13');
    expect(plot.neighbours.map((p) => p.number)).toEqual(['12/3']);
    expect(ringCentroid(plot.main.ring).easting).toBeCloseTo(E0 + 32.5, 6);
  });

  it('reports the error text of the server', () => {
    expect(() =>
      parseParcelsGml('<ows:ExceptionReport xmlns:ows="x"><ows:Exception><ows:ExceptionText>Ungültiger Filter</ows:ExceptionText></ows:Exception></ows:ExceptionReport>'),
    ).toThrow(/Ungültiger Filter/);
  });

  it('builds requests with a map rectangle or an escaped filter', () => {
    const box = new URL(parcelsInBoxUrl({ easting: E0, northing: N0 }, 60));
    expect(box.origin + box.pathname).toBe(ALKIS_WFS);
    expect(box.searchParams.get('TYPENAMES')).toBe('ave:Flurstueck');
    expect(box.searchParams.get('BBOX')).toBe(`${E0 - 60},${N0 - 60},${E0 + 60},${N0 + 60},urn:ogc:def:crs:EPSG::25832`);
    const filter = new URL(parcelsByNumberUrl({ district: 'Wieseck</fes:Literal><x>', number: '12/3' })).searchParams.get('FILTER')!;
    expect(filter).toContain('Wieseck&lt;/fes:Literal&gt;&lt;x&gt;');
    expect(filter).toContain('<fes:Literal>12</fes:Literal>');
    expect(filter).toContain('<fes:Literal>3</fes:Literal>');
    expect(splitParcelNumber('0123 / 04')).toEqual({ counter: '123', denominator: '4' });
    expect(splitParcelNumber('abc')).toBeNull();
  });
});

describe('XML reader', () => {
  it('refuses document type declarations (no entity tricks)', () => {
    expect(() => parseXml('<!DOCTYPE x [<!ENTITY a "aaaa">]><x>&a;</x>')).toThrow(XmlError);
  });

  it('decodes the basic entities and keeps everything as text', () => {
    const root = parseXml('<a x="1 &lt; 2"><b>&lt;script&gt;</b><![CDATA[<i>]]></a>');
    expect(root.attributes.x).toBe('1 < 2');
    expect(root.children[0]!.text).toBe('<script>');
    expect(root.text).toBe('<i>');
    expect(() => parseXml('<a><b></a>')).toThrow(XmlError);
  });
});

describe('plot files (offline)', () => {
  it('reads GeoJSON with longitude/latitude', () => {
    const corner = { lat: 50.58, lon: 8.68 };
    const d = 0.0003;
    const geojson = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { gemarkung: 'Wieseck', flur: '4', flstnrzae: '12', flstnrnen: '3' },
          geometry: { type: 'Polygon', coordinates: [[[corner.lon, corner.lat], [corner.lon + d, corner.lat], [corner.lon + d, corner.lat + d], [corner.lon, corner.lat + d], [corner.lon, corner.lat]]] },
        },
      ],
    });
    const [parcel] = parseParcelFile(geojson);
    expect(parcel).toMatchObject({ number: '12/3', district: 'Wieseck' });
    expect(parcel!.ring).toHaveLength(4);
    expect(parcel!.ring[0]!.easting).toBeCloseTo(latLonToUtm32(corner).easting, 3);
  });

  it('reads GeoJSON in UTM 32N and GML files', () => {
    const geojson = JSON.stringify({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [rect(E0, N0, 10, 10).map((p) => [p.easting, p.northing])] } });
    expect(parseParcelFile(geojson)[0]!.ring[0]).toEqual({ easting: E0, northing: N0 });
    expect(parseParcelFile(GML)).toHaveLength(2);
    expect(() => parseParcelFile('{"type":"FeatureCollection","features":[]}')).toThrow(/kein Flurstück/);
  });
});

describe('sample house, tour and welcome screen', () => {
  it('has a made-up plot without a map link', () => {
    const sample = createSampleProject();
    expect(sample.mode).toBe('offline');
    expect(sample.site.geo).toBeUndefined();
    expect(mainParcel(sample.site)?.number).toBe('123/4');
    expect(sample.site.parcels!.filter((p) => !p.main).length).toBeGreaterThan(0);
  });

  it('shows the online mode in the tour without going online', () => {
    const step = TOUR_STEPS.find((entry) => entry.id === 'plot')!;
    expect(step.targets).toContain('plot');
    expect(String(step.text)).toMatch(/Hessen/);
    const sample = createSampleProject();
    const s = services(sample);
    s.editor.set({ activeFloorId: sample.floors[1]!.id, selectedIds: ['x'] });
    applyTourStep(s, step, false);
    expect(s.editor.get().activeFloorId).toBe(sample.floors[0]!.id);
    expect(s.editor.get().selectedIds).toEqual([]);
    expect(s.project.project.mode).toBe('offline');
  });

  it('zooms the tour step out until the whole sample plot is in view (also on a phone)', () => {
    const sample = createSampleProject();
    const s = services(sample);
    s.editor.set({ viewportWidth: 390, viewportHeight: 560, view: { scale: 0.8, offsetX: 0, offsetY: 0 } });
    applyTourStep(s, TOUR_STEPS.find((entry) => entry.id === 'plot')!, true);
    const { view } = s.editor.get();
    for (const corner of mainParcel(sample.site)!.polygon) {
      const point = worldToScreen(view, corner);
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(390);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(560);
    }
  });

  it('says that the online mode works in Hessen only', () => {
    expect(MODE_TEXTS.online.text).toMatch(/Hessen/);
  });
});

describe('plot in 3D', () => {
  it('draws the boundary band facing up and one stone per corner', () => {
    const material = new THREE.MeshBasicMaterial();
    const parcels = placeParcels(houseProject(), MAIN, [EAST]).parcels!;
    const group = buildPlotBoundaries(parcels, { boundary: material, stone: material, neighbour: material });
    const band = group.getObjectByName('plot-boundary') as THREE.Mesh;
    const normals = band.geometry.getAttribute('normal');
    for (let i = 0; i < normals.count; i++) expect(normals.getY(i)).toBeGreaterThan(0.99);
    expect((group.getObjectByName('plot-stones') as THREE.InstancedMesh).count).toBe(4);
    expect(group.getObjectByName('plot-neighbours')).toBeDefined();
  });
});
