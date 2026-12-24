import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { buildings3dUrl, parseBuildings3d } from '../io/online/buildings3d';
import { ALLOWED_ORIGINS } from '../io/online/onlineFetch';
import { loadSurroundings } from '../io/online/surroundings';
import { projectFileV17 } from '../io/projectFile';
import { parseProject, serializeProject } from '../io/projectJson';
import { createEmptyProject } from '../model/factory';
import { gableRoof, moveRoof, openEdges, roofTop, scaleRoof } from '../model/neighbourRoof';
import { rotatePlan, updateSiteAreas } from '../model/projectCommands';
import { createSampleProject } from '../model/sampleProject';
import { neighbourHeightText, surroundingAreas } from '../model/surroundings';
import { MODEL_VERSION, type Project, type SiteArea, type Vec2 } from '../model/types';
import { hitsPart } from '../model/solarYield';
import { utm32ToLatLon } from '../utils/utm';
import { buildSite } from '../viewer3d/siteBuilder';
import { shadeSources } from '../viewer3d/solarObstacles';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';

const E0 = 477000;
const N0 = 5603000;
const CENTER = { easting: E0 + 10, northing: N0 + 15 };
const plan = (x: number, y: number): Vec2 => ({ x: x * 100, y: -y * 100 });

/** Online project placed at E0/N0, north up, with the own plot 20 × 30 m. */
function projectWithPlot(areas: SiteArea[] = []): Project {
  return {
    ...createEmptyProject('Test', 'online'),
    site: {
      areas,
      geo: { crs: 'EPSG:25832', easting: E0, northing: N0, rotation: 0 },
      parcels: [{ id: 'parcel_1', main: true, label: 'Flurstück 1', polygon: [plan(0, 0), plan(20, 0), plan(20, 30), plan(0, 30)] }],
    },
  };
}

type P3 = [x: number, y: number, height: number];

/** A building of the 3D service: polygons in local meters around E0/N0, written as latitude, longitude, height. */
function building3d(id: string, polygons: P3[][]): string {
  const list = (ring: P3[]) =>
    [...ring, ring[0]!]
      .map(([x, y, h]) => {
        const { lat, lon } = utm32ToLatLon({ easting: E0 + x, northing: N0 + y });
        return `${lat.toFixed(8)} ${lon.toFixed(8)} ${h}`;
      })
      .join(' ');
  const members = polygons
    .map((ring) => `<gml:surfaceMember><gml:Polygon srsName="http://www.opengis.net/def/crs/EPSG/0/7423"><gml:exterior><gml:LinearRing><gml:posList>${list(ring)}</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon></gml:surfaceMember>`)
    .join('');
  return `<wfs:member><bu-core3d:Building gml:id="Building_${id}"><bu-base:parts><bu-core3d:BuildingPart><bu-core3d:geometryMultiSurface><gml:MultiSurface>${members}</gml:MultiSurface></bu-core3d:geometryMultiSurface>
    <bu-core3d:terrainIntersection><gml:MultiCurve><gml:curveMember><gml:LineString><gml:posList>${list([[0, 0, 1]])}</gml:posList></gml:LineString></gml:curveMember></gml:MultiCurve></bu-core3d:terrainIntersection></bu-core3d:BuildingPart></bu-base:parts></bu-core3d:Building></wfs:member>`;
}
const collection3d = (members: string[]) =>
  `<?xml version="1.0"?><wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:bu-core3d="c" xmlns:bu-base="b">${members.join('')}</wfs:FeatureCollection>`;

const ID = 'DEHE06210000AbCd';
/** 10 × 10 m house at 25/5, ground 200 m above sea level, eaves 6 m, ridge 10 m running east-west. */
const HOUSE_3D = building3d(ID, [
  [[25, 5, 200], [25, 15, 200], [35, 15, 200], [35, 5, 200]],
  [[25, 5, 200], [35, 5, 200], [35, 5, 206], [25, 5, 206]],
  [[25, 5, 206], [35, 5, 206], [35, 10, 210], [25, 10, 210]],
  [[35, 15, 206], [25, 15, 206], [25, 10, 210], [35, 10, 210]],
]);

const registry = (type: string, id: string, x0: number, y0: number, x1: number, y1: number, extra: string) =>
  `<wfs:member><ave:${type}><ave:oid>${id}</ave:oid>${extra}<ave:geometrie><gml:Polygon srsName="urn:ogc:def:crs:EPSG::25832"><gml:exterior><gml:LinearRing><gml:posList>${E0 + x0} ${N0 + y0} ${E0 + x1} ${N0 + y0} ${E0 + x1} ${N0 + y1} ${E0 + x0} ${N0 + y1}</gml:posList></gml:LinearRing></gml:exterior></gml:Polygon></ave:geometrie></ave:${type}></wfs:member>`;
const registryCollection = (members: string[]) =>
  `<wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:ave="a">${members.join('')}</wfs:FeatureCollection>`;
const BUILDINGS = registryCollection([
  // The registry appends two letters to the id of the building
  registry('GebaeudeBauwerk', `${ID}BL`, 25, 5, 35, 15, '<ave:funktion>Wohngebäude</ave:funktion>'),
  registry('GebaeudeBauwerk', 'DEHE06210000XxXxBL', 25, 20, 28, 26, '<ave:funktion>Wohngebäude</ave:funktion>'),
]);
const answers = (threeD: () => Response) =>
  vi.fn(async (url: string) =>
    url.includes('inspire-hessen.de') ? threeD() : new Response(url.includes('Gebaeude') ? BUILDINGS : registryCollection([]), { status: 200 }),
  );

const SQUARE = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }, { x: 0, y: 800 }];
const GABLE = gableRoof(SQUARE, 600, 1000);
const HOUSE: SiteArea = { id: 'site_h', kind: 'neighbour', polygon: SQUARE, height: 1000, heightFrom: 'measured', roof: GABLE, cadastre: true };

describe('3D buildings of the state of Hessen', () => {
  it('asks only the listed server, for a map rectangle with heights', () => {
    const url = new URL(buildings3dUrl(CENTER, 60));
    expect(ALLOWED_ORIGINS).toContain(url.origin);
    // Without this system the server leaves the heights out
    expect(url.searchParams.get('SRSNAME')).toContain('7423');
    const [south, west, north, east] = url.searchParams.get('BBOX')!.split(',').map(Number);
    const middle = utm32ToLatLon(CENTER);
    expect(south!).toBeLessThan(middle.lat);
    expect(north!).toBeGreaterThan(middle.lat);
    expect(west!).toBeLessThan(middle.lon);
    expect(east!).toBeGreaterThan(middle.lon);
  });

  it('reads the roof faces of a building in meters above its ground', () => {
    const [house] = parseBuildings3d(collection3d([HOUSE_3D]));
    expect(house!.id).toBe(ID);
    // The ground and the walls are no roof faces
    expect(house!.roof).toHaveLength(2);
    expect(Math.max(...house!.roof.flat().map((p) => p.height))).toBeCloseTo(10, 3);
    expect(Math.min(...house!.roof.flat().map((p) => p.height))).toBeCloseTo(6, 3);
    expect(house!.roof[0]![0]!.easting).toBeCloseTo(E0 + 25, 2);
    expect(house!.roof[0]![0]!.northing).toBeCloseTo(N0 + 5, 2);
  });

  it('keeps a roof face that is drawn the wrong way round, but not the underside of a roof', () => {
    const wrongWay = building3d(ID, [
      [[0, 0, 100], [0, 9, 100], [9, 9, 100], [9, 0, 100]],
      [[0, 0, 103], [0, 9, 106], [9, 9, 106], [9, 0, 103]],
    ]);
    expect(parseBuildings3d(collection3d([wrongWay]))[0]!.roof).toHaveLength(1);
    const underside = building3d(ID, [
      [[0, 0, 100], [0, 9, 100], [9, 9, 100], [9, 0, 100]],
      [[0, 0, 103], [9, 0, 103], [9, 9, 106], [0, 9, 106]],
      [[0, 0, 102.8], [0, 9, 105.8], [9, 9, 105.8], [9, 0, 102.8]],
    ]);
    expect(parseBuildings3d(collection3d([underside]))[0]!.roof).toHaveLength(1);
  });

  it('gives the house its real roof and height, and leaves the block where the 3D data is missing', async () => {
    const fetcher = answers(() => new Response(collection3d([HOUSE_3D]), { status: 200 }));
    const data = await loadSurroundings('online', CENTER, { fetcher });
    expect(data.roofsMissing).toBeUndefined();
    const [house, other] = surroundingAreas(projectWithPlot(), data, CENTER, 60);
    expect(house).toMatchObject({ height: 1000, heightFrom: 'measured' });
    expect(neighbourHeightText(house!)).toBe('Höhe 10,00 m');
    expect(house!.roof).toHaveLength(2);
    expect(house!.roof![0]![0]).toEqual({ x: 2500, y: -500, z: 600 });
    expect(other!.roof).toBeUndefined();
    expect(other!.heightFrom).toBe('guess');
  });

  it('still loads the blocks when the 3D service does not answer', async () => {
    const fetcher = answers(() => new Response('', { status: 503 }));
    const data = await loadSurroundings('online', CENTER, { fetcher });
    expect(data.buildings).toHaveLength(2);
    expect(data.roofsMissing).toBe(true);
  });

  it('stops when the user cancels, instead of going on without roofs', async () => {
    const abort = new AbortController();
    const fetcher = answers(() => {
      abort.abort();
      throw new DOMException('aborted', 'AbortError');
    });
    await expect(loadSurroundings('online', CENTER, { fetcher, signal: abort.signal })).rejects.toMatchObject({ kind: 'aborted' });
  });
});

describe('roof of a neighbouring house', () => {
  it('has walls only along its outer edges, not under the ridge', () => {
    const edges = openEdges(GABLE);
    // Two eaves and two gable ends of two edges each
    expect(edges).toHaveLength(6);
    expect(edges.every(([a, b]) => !(a.z === 1000 && b.z === 1000))).toBe(true);
  });

  it('has a wall where a lower part meets a higher one', () => {
    const flat = (x: number, z: number) => [{ x, y: 0, z }, { x: x + 100, y: 0, z }, { x: x + 100, y: 100, z }, { x, y: 100, z }];
    expect(openEdges([flat(0, 300), flat(100, 600)])).toHaveLength(8);
    expect(openEdges([flat(0, 300), flat(100, 300)])).toHaveLength(6);
  });

  it('moves with the house and stretches to a height entered by hand', () => {
    expect(moveRoof(GABLE, { x: 50, y: -20 })[0]![0]).toEqual({ x: GABLE[0]![0]!.x + 50, y: GABLE[0]![0]!.y - 20, z: GABLE[0]![0]!.z });
    const taller = scaleRoof(GABLE, 1200);
    expect(roofTop(taller)).toBe(1200);
    expect(Math.min(...taller.flat().map((p) => p.z))).toBe(720);
  });

  it('turns with the plan', () => {
    const project = projectWithPlot([HOUSE]);
    const turned = rotatePlan(project, 90, { x: 0, y: 0 }).apply(project).site.areas[0]!;
    const before = GABLE[0]![0]!;
    expect(turned.roof![0]![0]!.x).toBeCloseTo(-before.y, 6);
    expect(turned.roof![0]![0]!.y).toBeCloseTo(before.x, 6);
    expect(turned.roof![0]![0]!.z).toBe(before.z);
  });

  it('can be taken off again', () => {
    const project = projectWithPlot([HOUSE]);
    const plain = updateSiteAreas(project, new Map([[HOUSE.id, { roof: undefined }]])).apply(project).site.areas[0]!;
    expect('roof' in plain).toBe(false);
  });
});

describe('file format 21', () => {
  it('keeps roof and height source', () => {
    const project = projectWithPlot([HOUSE]);
    expect(parseProject(serializeProject(project)).site.areas[0]).toEqual(HOUSE);
  });

  it('opens files of format 20 unchanged', () => {
    const { roof: _roof, ...block } = HOUSE;
    const old = JSON.parse(serializeProject(projectWithPlot([{ ...block, heightFrom: 'guess' }])));
    old.version = 20;
    const read = parseProject(JSON.stringify(old));
    expect(MODEL_VERSION).toBeGreaterThanOrEqual(21);
    expect(read.version).toBe(MODEL_VERSION);
    expect(read.site.areas[0]).toEqual({ ...block, heightFrom: 'guess' });
  });

  it('repairs odd roofs instead of failing', () => {
    const file = JSON.parse(serializeProject(projectWithPlot([HOUSE])));
    const [first] = GABLE;
    file.site.areas = [
      { ...HOUSE, id: 'a', roof: [[{ x: 0, y: 0, z: 1 }], 'x', first, [{ x: 0, y: 0, z: -5 }, { x: 1, y: 0, z: 1e9 }, { x: 1, y: 1, z: 300 }]] },
      { ...HOUSE, id: 'b', roof: 'none' },
      { ...HOUSE, id: 'c', kind: 'lawn' },
      { id: 'd', kind: 'neighbour', polygon: SQUARE, roof: [...GABLE] },
    ];
    const [a, b, c, d] = parseProject(JSON.stringify(file)).site.areas;
    expect(a!.roof).toHaveLength(2);
    expect(a!.roof![1]!.map((p) => p.z)).toEqual([0, 10000, 300]);
    expect(b!.roof).toBeUndefined();
    expect(c!.roof).toBeUndefined();
    // A roof without a height: the ridge gives it
    expect(d!.height).toBe(1000);
  });

  it('leaves the roof out of the copy for the main version', async () => {
    const copy = JSON.parse(await projectFileV17(projectWithPlot([HOUSE])).blob.text());
    expect(copy.site.areas[0].roof).toBeUndefined();
    expect(copy.site.areas[0].heightFrom).toBeUndefined();
    expect(copy.site.areas[0].height).toBe(1000);
  });
});

describe('neighbouring house with a roof in 3D', () => {
  const surfaces = new SurfaceMaterials(new TextureCache(() => undefined));
  const blank = new THREE.MeshBasicMaterial();
  const meshOf = (area: SiteArea, ground?: Parameters<typeof buildSite>[6]) =>
    buildSite({ areas: [area] }, surfaces, { water: blank, shore: blank }, new Set(), blank, undefined, ground).getObjectByName(`site:${area.id}`) as THREE.Mesh;

  it('stands on the ground, reaches up to the ridge and looks outwards', () => {
    const mesh = meshOf(HOUSE);
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox!;
    expect(box.max.y).toBeCloseTo(10, 1);
    expect(box.min.y).toBeLessThanOrEqual(0);
    expect(mesh.castShadow).toBe(true);
    const hit = (origin: THREE.Vector3, direction: THREE.Vector3) => new THREE.Raycaster(origin, direction.normalize()).intersectObject(mesh)[0];
    // Materials are one-sided, so a hit means the face looks towards the viewer
    expect(hit(new THREE.Vector3(5, 30, 2), new THREE.Vector3(0, -1, 0))!.point.y).toBeCloseTo(8, 1);
    expect(hit(new THREE.Vector3(5, 30, 6), new THREE.Vector3(0, -1, 0))!.point.y).toBeCloseTo(8, 1);
    expect(hit(new THREE.Vector3(5, 3, -20), new THREE.Vector3(0, 0, 1))!.point.z).toBeCloseTo(0, 2);
    expect(hit(new THREE.Vector3(5, 3, 30), new THREE.Vector3(0, 0, -1))!.point.z).toBeCloseTo(8, 2);
    expect(hit(new THREE.Vector3(-20, 7, 4), new THREE.Vector3(1, 0, 0))!.point.x).toBeCloseTo(0, 2);
    // Above the eaves next to the ridge there is only air
    expect(hit(new THREE.Vector3(-20, 9, 0.5), new THREE.Vector3(1, 0, 0))).toBeUndefined();
  });

  it('gives pitched roofs tiles and flat roofs a plain cover', () => {
    const names = (area: SiteArea) => ([] as THREE.Material[]).concat(meshOf(area).material).map((material) => material.name);
    expect(names(HOUSE).some((name) => name.includes('roof-tiles'))).toBe(true);
    const garage: SiteArea = { ...HOUSE, id: 'g', height: 280, roof: [SQUARE.map((p) => ({ ...p, z: 280 }))] };
    expect(names(garage).some((name) => name.includes('roof-tiles'))).toBe(false);
  });
});

describe('shade of a neighbouring house with a roof', () => {
  const sourcesOf = (area: SiteArea) => shadeSources({ ...createEmptyProject(), site: { areas: [area] } }, { x: 500, y: 3000 }, 0, 0);
  const shaded = (area: SiteArea, y: number, z: number) =>
    sourcesOf(area).some((source) => source.parts.some((part) => hitsPart(part, { x: -5000, y, z }, { x: 1, y: 0, z: 0 })));

  it('blocks the sun below its slopes and lets it pass beside the ridge', () => {
    expect(shaded(HOUSE, 400, 950)).toBe(true);
    expect(shaded(HOUSE, 50, 500)).toBe(true);
    expect(shaded(HOUSE, 50, 950)).toBe(false);
    // The plain block of the same height shades there
    const { roof: _roof, ...block } = HOUSE;
    expect(shaded(block, 50, 950)).toBe(true);
  });
});

describe('example house', () => {
  it('has neighbours with real roofs', () => {
    const houses = createSampleProject().site.areas.filter((area) => area.kind === 'neighbour');
    expect(houses.filter((house) => house.roof).length).toBeGreaterThanOrEqual(2);
    for (const house of houses) if (house.roof) expect(house.height).toBe(roofTop(house.roof));
  });
});
