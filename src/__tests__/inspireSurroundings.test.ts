import { describe, expect, it, vi } from 'vitest';
import { loadTheSurroundings } from '../editor2d/plotActions';
import type { EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import {
  INSPIRE_BUILDING_WFS,
  INSPIRE_LAND_USE_WFS,
  inspireBuildingsUrl,
  parseInspireBuildings,
  parseInspireLandUse,
} from '../io/online/inspireSurroundings';
import { coversView, loadMapOutlines } from '../io/online/mapOutlines';
import { ALLOWED_ORIGINS, OnlineError } from '../io/online/onlineFetch';
import { loadSurroundings } from '../io/online/surroundings';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { setSurroundings } from '../model/surroundings';
import type { SiteArea } from '../model/types';

/**
 * Reported from an iPhone: the plot and its heights came, the neighbouring houses and the aerial photo did not,
 * because the land registry and the map server answer 403 there. All data here is made up.
 */

const E0 = 477000;
const N0 = 5603000;
const CENTER = { easting: E0, northing: N0 };

const surface = (x0: number, y0: number, x1: number, y1: number) => {
  const [w, s, e, n] = [E0 + x0, N0 + y0, E0 + x1, N0 + y1];
  return (
    `<gml:Surface srsName="urn:ogc:def:crs:EPSG::25832"><gml:patches><gml:PolygonPatch><gml:exterior><gml:LinearRing>` +
    `<gml:posList>${w} ${s} ${e} ${s} ${e} ${n} ${w} ${n} ${w} ${s}</gml:posList></gml:LinearRing></gml:exterior></gml:PolygonPatch></gml:patches></gml:Surface>`
  );
};
const answer = (...members: string[]) =>
  `<?xml version="1.0"?><wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:gml="http://www.opengis.net/gml/3.2" ` +
  `xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:bu-core2d="http://inspire.ec.europa.eu/schemas/bu-core2d/4.0" ` +
  `xmlns:bu-base="http://inspire.ec.europa.eu/schemas/bu-base/4.0" xmlns:elu="http://inspire.ec.europa.eu/schemas/elu/4.0">` +
  members.map((member) => `<wfs:member>${member}</wfs:member>`).join('') +
  `</wfs:FeatureCollection>`;

const house = (id: string, use: string, box: [number, number, number, number], floors = '') =>
  `<bu-core2d:Building gml:id="Building_${id}"><bu-base:currentUse><bu-base:CurrentUse>` +
  `<bu-base:currentUse xlink:href="http://inspire.ec.europa.eu/codelist/CurrentUseValue/${use}"/></bu-base:CurrentUse></bu-base:currentUse>` +
  `<bu-base:numberOfFloorsAboveGround>${floors}</bu-base:numberOfFloorsAboveGround>` +
  `<bu-core2d:geometry2D>${surface(...box)}</bu-core2d:geometry2D></bu-core2d:Building>`;
const land = (code: string, box: [number, number, number, number]) =>
  `<elu:ExistingLandUseObject gml:id="l"><elu:geometry>${surface(...box)}</elu:geometry>` +
  `<elu:hilucsLandUse xlink:href="http://inspire.ec.europa.eu/codelist/HILUCSValue/${code}"/></elu:ExistingLandUseObject>`;

const HOUSES = answer(house('DEHE000000000001', 'residential', [25, 5, 35, 15], '2'), house('DEHE000000000002', 'ancillary', [40, 5, 45, 10]));
const LAND = answer(land('4_1_1_RoadTransport', [-50, -20, 50, -10]), land('4_1_1_RoadTransport', [-50, 30, 50, 33]), land('5_1_PermanentResidentialUse', [0, 0, 50, 20]));

const refused = () => new Response('no', { status: 403 });
/** Both servers of the state's portal refuse; the INSPIRE services answer as given. */
const servers = (houses: () => Response, landUse: () => Response) =>
  vi.fn(async (input: string, _init: RequestInit) => {
    if (input.startsWith('https://www.gds')) return refused();
    if (input.startsWith(INSPIRE_BUILDING_WFS)) return houses();
    if (input.startsWith(INSPIRE_LAND_USE_WFS)) return landUse();
    return refused();
  });
const ok = (text: string) => () => new Response(text);

describe('neighbouring houses and streets from the INSPIRE services', () => {
  it('asks only for a map rectangle, at an allowed server', () => {
    const url = new URL(inspireBuildingsUrl(CENTER, 60));
    expect(ALLOWED_ORIGINS).toContain(url.origin);
    expect(url.searchParams.get('BBOX')).toBe(`${E0 - 60},${N0 - 60},${E0 + 60},${N0 + 60},urn:ogc:def:crs:EPSG::25832`);
  });

  it('reads outline, use, storeys and the id that finds the roof', () => {
    const [home, shed] = parseInspireBuildings(HOUSES);
    expect(home).toMatchObject({ id: 'DEHE000000000001', function: 'Wohngebäude', storeys: 2 });
    expect(home!.ring).toHaveLength(4);
    expect(shed).toMatchObject({ function: 'Nebengebäude' });
    expect(shed).not.toHaveProperty('storeys');
    expect(() => parseInspireBuildings('<html>')).toThrow(OnlineError);
  });

  it('takes narrow road land for a path and leaves out other land use', () => {
    expect(parseInspireLandUse(LAND).map((area) => area.use)).toEqual(['Straßenverkehr', 'Weg']);
  });

  it('stands in when the land registry refuses the browser', async () => {
    const data = await loadSurroundings('online', CENTER, { fetcher: servers(ok(HOUSES), ok(LAND)), retryDelayMs: 0 });
    expect(data.buildings).toHaveLength(2);
    expect(data.landUse).toHaveLength(2);
    // Only the roofs are missing: the houses are plain blocks
    expect(data).toMatchObject({ roofsMissing: true });
    expect(data.buildingsMissing).toBeUndefined();
  });

  it('keeps the houses when only the streets fail, and the other way round', async () => {
    const noStreets = await loadSurroundings('online', CENTER, { fetcher: servers(ok(HOUSES), refused), retryDelayMs: 0 });
    expect(noStreets).toMatchObject({ landUse: [], landUseMissing: true });
    expect(noStreets.buildings).toHaveLength(2);
    const noHouses = await loadSurroundings('online', CENTER, { fetcher: servers(refused, ok(LAND)), retryDelayMs: 0 });
    expect(noHouses).toMatchObject({ buildings: [], buildingsMissing: true });
    expect(noHouses.landUse).toHaveLength(2);
    await expect(loadSurroundings('online', CENTER, { fetcher: servers(refused, refused), retryDelayMs: 0 })).rejects.toThrow(
      /Auch der Ersatz hat nicht geklappt/,
    );
  });

  it('puts them into the plan and says what is missing', async () => {
    const empty = createEmptyProject('Test', 'online');
    const polygon = [{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 2000, y: -2000 }, { x: 0, y: -2000 }];
    const parcels = [{ id: 'parcel_1', main: true, label: 'Flurstück 1', polygon }];
    const geo = { crs: 'EPSG:25832' as const, easting: E0, northing: N0, rotation: 0 };
    const project = { ...empty, site: { ...empty.site, geo, parcels } };
    const services: EditorServices = { project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) };
    const fetcher = servers(ok(HOUSES), refused);
    vi.stubGlobal('fetch', fetcher);
    try {
      await loadTheSurroundings(services);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(services.project.project.site.areas.filter((area) => area.kind === 'neighbour')).toHaveLength(2);
    expect(services.editor.get().toast?.text).toMatch(/2 Gebäude\. Die Straßen waren gerade nicht erreichbar/);
  });

  it('keeps what was loaded before when it cannot be loaded again', () => {
    const area = (id: string, kind: SiteArea['kind']): SiteArea => ({ id, kind, polygon: [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 9 }], cadastre: true });
    const empty = createEmptyProject('Test', 'online');
    const project = { ...empty, site: { ...empty.site, areas: [area('road', 'road'), area('old', 'neighbour')] } };
    const ids = (missing: Parameters<typeof setSurroundings>[2], ...areas: SiteArea[]) =>
      setSurroundings(project, areas, missing).apply(project).site.areas.map(({ id }) => id);
    // Streets stay below the houses
    expect(ids({ landUseMissing: true }, area('new', 'neighbour'))).toEqual(['road', 'new']);
    expect(ids({ buildingsMissing: true }, area('lane', 'road'))).toEqual(['lane', 'old']);
  });
});

describe('drawn map when the map server refuses', () => {
  const parcels = () =>
    new Response(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { label: '27/4', nationalCadastralReference: '060123004000270004__', areaValue: 600 },
            geometry: { type: 'Polygon', coordinates: [[[8.67, 50.57], [8.671, 50.57], [8.671, 50.571], [8.67, 50.57]]] },
          },
        ],
      }),
    );

  it('loads parcels and houses; the parcels are enough', async () => {
    const withHouses = (houses: () => Response) =>
      vi.fn(async (input: string, _init: RequestInit) => (input.startsWith(INSPIRE_BUILDING_WFS) ? houses() : parcels()));
    const full = await loadMapOutlines('online', CENTER, 100, { fetcher: withHouses(ok(HOUSES)) });
    expect(full.parcels.map((parcel) => parcel.number)).toEqual(['27/4']);
    expect(full.houses).toHaveLength(2);
    expect((await loadMapOutlines('online', CENTER, 100, { fetcher: withHouses(refused) })).houses).toEqual([]);
  });

  it('asks again only when the map leaves the loaded square', () => {
    const outlines = { center: CENTER, radius: 100, parcels: [], houses: [] };
    expect(coversView(outlines, { easting: E0 + 30, northing: N0 }, 70)).toBe(true);
    expect(coversView(outlines, { easting: E0 + 31, northing: N0 }, 70)).toBe(false);
  });
});
