import { describe, expect, it, vi } from 'vitest';
import { loadSurroundings, parseBuildings, parseLandUse, surroundingsUrl, BUILDING_TYPE } from '../io/online/surroundings';
import { parseProject, serializeProject } from '../io/projectJson';
import { createEmptyProject } from '../model/factory';
import { bridgeEdges, bridgeHoles, buildingHeight, neighbourHeightText, removeSurroundings, setSurroundings, splitSidewalks, surroundingAreas } from '../model/surroundings';
import { MODEL_VERSION, NEIGHBOUR_HEIGHT, type Project, type SiteArea, type Vec2 } from '../model/types';
import { updateSiteAreas } from '../model/projectCommands';
import { pointInPolygon, polygonArea, signedArea } from '../utils/geometry';
import { convexPieces, moveWithCollisions, siteObstacles, worldGround, buildWorld } from '../viewer3d/walk/physics';

const E0 = 477000;
const N0 = 5603000;

/** One feature of the land registry answer with a rectangle (local meters around E0/N0). */
function feature(type: string, x0: number, y0: number, x1: number, y1: number, fields: Record<string, string | number>): string {
  const e = (x: number) => E0 + x;
  const n = (y: number) => N0 + y;
  const attributes = Object.entries(fields)
    .map(([key, value]) => `<ave:${key}>${value}</ave:${key}>`)
    .join('');
  return `<wfs:member><ave:${type} gml:id="${type}-${x0}-${y0}">${attributes}<ave:geometrie>
    <gml:MultiSurface srsName="urn:ogc:def:crs:EPSG::25832"><gml:surfaceMember><gml:Polygon><gml:exterior><gml:LinearRing>
    <gml:posList srsDimension="2">${e(x0)} ${n(y0)} ${e(x1)} ${n(y0)} ${e(x1)} ${n(y1)} ${e(x0)} ${n(y1)} ${e(x0)} ${n(y0)}</gml:posList>
    </gml:LinearRing></gml:exterior></gml:Polygon></gml:surfaceMember></gml:MultiSurface></ave:geometrie></ave:${type}></wfs:member>`;
}

const collection = (members: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:gml="http://www.opengis.net/gml/3.2" xmlns:ave="http://repository.gdi-de.org/schemas/adv/produkt/alkis-vereinfacht/2.0">${members.join('')}</wfs:FeatureCollection>`;

const BUILDINGS = collection([
  feature('GebaeudeBauwerk', 25, 5, 35, 15, { gebnutzbez: 'Gebäude', funktion: 'Wohnhaus', anzahlgs: 2, lagebeztxt: 'Musterweg 5' }),
  // The old shed on the own plot: left out, the new house stands there
  feature('GebaeudeBauwerk', 5, 5, 8, 8, { funktion: 'Schuppen' }),
  feature('GebaeudeBauwerk', 25, 20, 28, 26, { funktion: 'Garage' }),
]);

const LAND_USE = collection([
  // A 10 m wide street south of the plot, much longer than the loaded square
  feature('Nutzung', -100, -10, 100, 0, { nutzart: 'Straßenverkehr', name: 'Musterweg' }),
  feature('Nutzung', -5, 0, 0, 30, { nutzart: 'Weg' }),
  feature('Nutzung', 0, 0, 20, 30, { nutzart: 'Wohnbaufläche' }),
]);

/** Online project placed at E0/N0, north up, with the own plot 20 × 30 m north of the street. */
function projectWithPlot(): Project {
  const empty = createEmptyProject('Test', 'online');
  const plan = (x: number, y: number): Vec2 => ({ x: x * 100, y: -y * 100 });
  return {
    ...empty,
    site: {
      areas: [{ id: 'site_lawn', kind: 'lawn', polygon: [plan(1, 1), plan(10, 1), plan(10, 10)] }],
      geo: { crs: 'EPSG:25832', easting: E0, northing: N0, rotation: 0 },
      parcels: [{ id: 'parcel_1', main: true, label: 'Flurstück 1', polygon: [plan(0, 0), plan(20, 0), plan(20, 30), plan(0, 30)] }],
    },
  };
}

const CENTER = { easting: E0 + 10, northing: N0 + 15 };

describe('surroundings from the land registry', () => {
  it('reads buildings with function, storeys and address, and the land use', () => {
    const buildings = parseBuildings(BUILDINGS);
    expect(buildings).toHaveLength(3);
    expect(buildings[0]).toMatchObject({ function: 'Wohnhaus', storeys: 2, address: 'Musterweg 5' });
    expect(buildings[0]!.ring).toHaveLength(4);
    expect(parseLandUse(LAND_USE).map((use) => use.use)).toEqual(['Straßenverkehr', 'Weg', 'Wohnbaufläche']);
    expect(surroundingsUrl(BUILDING_TYPE, CENTER)).toContain('TYPENAMES=ave%3AGebaeudeBauwerk');
    expect(surroundingsUrl(BUILDING_TYPE, CENTER)).toContain('BBOX=476950%2C5602955%2C477070%2C5603075');
  });

  it('estimates the height of a block from its storeys, small for garages and sheds', () => {
    expect(buildingHeight({ storeys: 2 })).toBe(650);
    expect(buildingHeight({ storeys: 3 })).toBe(950);
    expect(buildingHeight({ function: 'Garage' })).toBe(280);
    expect(buildingHeight({ function: 'Wohnhaus' })).toBe(NEIGHBOUR_HEIGHT);
  });

  it('loads both from the official servers only, in online projects', async () => {
    const fetcher = vi.fn(async (input: string) => new Response(input.includes('Gebaeude') ? BUILDINGS : LAND_USE, { status: 200 }));
    const data = await loadSurroundings('online', CENTER, { fetcher });
    // Buildings and land use from the land registry, the roofs from the 3D building model
    expect(fetcher.mock.calls.map(([url]) => new URL(url).origin).sort()).toEqual([
      'https://inspire-hessen.de',
      'https://www.gds.hessen.de',
      'https://www.gds.hessen.de',
    ]);
    expect(data.buildings).toHaveLength(3);
    await expect(loadSurroundings('offline', CENTER, { fetcher })).rejects.toMatchObject({ kind: 'blocked' });
  });

  it('places neighbouring houses as blocks and the street with sidewalks on both sides', () => {
    const project = projectWithPlot();
    const areas = surroundingAreas(project, { buildings: parseBuildings(BUILDINGS), landUse: parseLandUse(LAND_USE) }, CENTER, 60);
    const houses = areas.filter((area) => area.kind === 'neighbour');
    expect(houses.map((house) => [house.height, house.label])).toEqual([
      [650, 'Wohnhaus · Musterweg 5'],
      [280, 'Garage'],
    ]);
    // Plan: x east, y south (cm)
    expect(houses[0]!.polygon).toEqual([
      { x: 2500, y: -500 },
      { x: 3500, y: -500 },
      { x: 3500, y: -1500 },
      { x: 2500, y: -1500 },
    ]);
    const road = areas.find((area) => area.kind === 'road')!;
    expect(road.label).toBe('Musterweg');
    // Cut to the loaded square (60 m around the plot's middle), lane between the sidewalks (2 m each)
    const ys = road.polygon.map((p) => p.y);
    const xs = road.polygon.map((p) => p.x);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([200, 800]);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([-5000, 7000]);
    const sidewalks = areas.filter((area) => area.kind === 'sidewalk');
    expect(sidewalks).toHaveLength(2);
    for (const sidewalk of sidewalks) expect(polygonArea(sidewalk.polygon) / 10000).toBeCloseTo(240, 0);
    expect(areas.filter((area) => area.kind === 'paving')).toHaveLength(1);
    expect(areas.every((area) => area.cadastre)).toBe(true);
    // Streets first (drawn below), houses last
    expect(areas[0]!.kind).toBe('road');
    expect(areas[areas.length - 1]!.kind).toBe('neighbour');
  });

  it('replaces surroundings loaded before and keeps areas drawn by hand', () => {
    const project = projectWithPlot();
    const loaded: SiteArea = { id: 'site_a', kind: 'neighbour', polygon: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], cadastre: true };
    const once = setSurroundings(project, [loaded]).apply(project);
    expect(once.site.areas.map((area) => area.id)).toEqual(['site_a', 'site_lawn']);
    const again = setSurroundings(once, [{ ...loaded, id: 'site_b' }]);
    expect(again.label).toBe('Umgebung neu laden');
    expect(again.apply(once).site.areas.map((area) => area.id)).toEqual(['site_b', 'site_lawn']);
    expect(removeSurroundings(once).apply(once).site.areas.map((area) => area.id)).toEqual(['site_lawn']);
  });
});

describe('sidewalks along a street', () => {
  const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];

  it('does not run across where the street goes on', () => {
    const split = splitSidewalks(rect(0, 0, 30, 10), [rect(30, 0, 60, 10)]);
    // Along the bottom, the dead end on the left and the top: one strip; the right edge continues the street
    expect(split.sidewalks).toHaveLength(1);
    const xs = split.road.map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(2);
    expect(Math.max(...xs)).toBeCloseTo(30);
    expect(split.sidewalks[0]!.every((p) => p.x <= 30 + 1e-9)).toBe(true);
  });

  it('leaves narrow lanes without a sidewalk', () => {
    const lane = rect(0, 0, 40, 4);
    expect(splitSidewalks(lane, [])).toEqual({ road: lane, sidewalks: [] });
  });

  it('follows an L-shaped street around the corner', () => {
    const street: Vec2[] = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 40 },
      { x: 30, y: 40 },
      { x: 30, y: 10 },
      { x: 0, y: 10 },
    ];
    const split = splitSidewalks(street, []);
    expect(split.sidewalks.length).toBeGreaterThan(0);
    const total = split.sidewalks.reduce((sum, walk) => sum + polygonArea(walk), 0) + polygonArea(split.road);
    expect(total).toBeCloseTo(polygonArea(street), 3);
  });
});

describe('walking in the surroundings', () => {
  it('stops at a neighbouring house, also an L-shaped one, and steps onto the sidewalk', () => {
    const l: Vec2[] = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 1000, y: 400 },
      { x: 400, y: 400 },
      { x: 400, y: 1000 },
      { x: 0, y: 1000 },
    ];
    expect(convexPieces(l.map((p) => ({ x: p.x / 100, y: p.y / 100 }))).length).toBe(4);
    const areas: SiteArea[] = [
      { id: 'a', kind: 'neighbour', polygon: l, height: 650 },
      { id: 'b', kind: 'sidewalk', polygon: [{ x: 0, y: 2000 }, { x: 1000, y: 2000 }, { x: 1000, y: 2200 }, { x: 0, y: 2200 }] },
    ];
    const obstacles = siteObstacles(areas);
    expect(obstacles.filter((o) => !o.walkable).every((o) => o.top === 6.5)).toBe(true);
    // Walking from the open corner of the L into the house stops at its wall
    const end = moveWithCollisions({ x: 7, y: 7 }, { x: -3, y: 0 }, 0, obstacles);
    expect(end.x).toBeGreaterThan(4);
    const project = { ...createEmptyProject(), site: { areas } };
    const ground = worldGround(buildWorld(project));
    expect(ground({ x: 5, y: 21 }, 0)).toBeCloseTo(0.12);
    expect(ground({ x: 5, y: 18 }, 0)).toBe(0);
  });
});

describe('file format 9', () => {
  it('keeps street, sidewalk and neighbouring houses with height, label and cadastre mark', () => {
    const project = projectWithPlot();
    const house: SiteArea = { id: 'site_h', kind: 'neighbour', polygon: [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 800 }], height: 720, label: 'Wohnhaus', cadastre: true };
    const withHouse = { ...project, site: { ...project.site, areas: [house, ...project.site.areas] } };
    const read = parseProject(serializeProject(withHouse));
    expect(read.site.areas[0]).toEqual(house);
  });

  it('opens files of format 8 unchanged and repairs odd values', () => {
    const project = projectWithPlot();
    const old = JSON.parse(serializeProject(project));
    old.version = 8;
    old.site.areas.push({ id: 'x', kind: 'neighbour', polygon: [[0, 0], [100, 0], [100, 100]], height: 999999 });
    old.site.areas.push({ id: 'y', kind: 'road', polygon: [[0, 0], [100, 0], [100, 100]], height: 500 });
    const read = parseProject(JSON.stringify(old));
    expect(read.version).toBe(MODEL_VERSION);
    expect(read.site.areas[0]).toEqual(project.site.areas[0]);
    expect(read.site.areas[1]!.height).toBe(10000);
    expect(read.site.areas[2]!.height).toBeUndefined();
  });
});

describe('height of neighbouring houses (format 11)', () => {
  it('says whether the height comes from the storeys in the registry or is only a guess', () => {
    const project = projectWithPlot();
    const areas = surroundingAreas(project, { buildings: parseBuildings(BUILDINGS), landUse: [] }, CENTER, 60);
    const [house, garage] = areas.filter((area) => area.kind === 'neighbour');
    // Two storeys known: 6,50 m, as before – but now the plan says where the number comes from
    expect(house).toMatchObject({ storeys: 2, heightFrom: 'storeys', height: 650 });
    expect(neighbourHeightText(house!)).toBe('2 Geschosse · ca. 6,5 m');
    // No storeys in the registry (Hessen leaves them out for many houses): a guess, and the plan says so
    expect(garage).toMatchObject({ heightFrom: 'guess', height: 280 });
    expect(garage!.storeys).toBeUndefined();
    expect(neighbourHeightText(garage!)).toBe('Höhe geschätzt · ca. 2,8 m');
    expect(neighbourHeightText({ height: 650, heightFrom: 'guess' })).toBe('Höhe geschätzt · ca. 6,5 m');
    expect(neighbourHeightText({ storeys: 1, heightFrom: 'storeys', height: 350 })).toBe('1 Geschoss · ca. 3,5 m');
  });

  it('treats a height entered by hand as exact', () => {
    const project = projectWithPlot();
    const house: SiteArea = { id: 'site_h', kind: 'neighbour', polygon: [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 800 }], height: 650, storeys: 2, heightFrom: 'storeys', cadastre: true };
    const withHouse = { ...project, site: { ...project.site, areas: [house] } };
    const command = updateSiteAreas(withHouse, new Map([[house.id, { height: 820, heightFrom: undefined }]]));
    const changed = command.apply(withHouse).site.areas[0]!;
    expect(changed.height).toBe(820);
    expect('heightFrom' in changed).toBe(false);
    expect(changed.storeys).toBe(2);
    expect(neighbourHeightText(changed)).toBe('Höhe 8,20 m');
    // Undo brings the estimate back
    expect(command.revert(command.apply(withHouse)).site.areas[0]).toEqual(house);
  });

  it('keeps storeys and height source in files, and opens files of format 10 unchanged', () => {
    const project = projectWithPlot();
    const house: SiteArea = { id: 'site_h', kind: 'neighbour', polygon: [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 800 }], height: 950, storeys: 3, heightFrom: 'storeys', cadastre: true };
    const withHouse = { ...project, site: { ...project.site, areas: [house] } };
    expect(parseProject(serializeProject(withHouse)).site.areas[0]).toEqual(house);
    const old = JSON.parse(serializeProject(withHouse));
    old.version = 10;
    delete old.site.areas[0].storeys;
    delete old.site.areas[0].heightFrom;
    old.site.areas.push({ id: 'odd', kind: 'road', polygon: [[0, 0], [100, 0], [100, 100]], storeys: 4, heightFrom: 'storeys' });
    old.site.areas.push({ id: 'odd2', kind: 'neighbour', polygon: [[0, 0], [100, 0], [100, 100]], storeys: 2.5, heightFrom: 'magic' });
    const read = parseProject(JSON.stringify(old));
    expect(read.version).toBe(MODEL_VERSION);
    expect(read.site.areas[0]).toEqual({ id: 'site_h', kind: 'neighbour', polygon: house.polygon, height: 950, cadastre: true });
    expect(neighbourHeightText(read.site.areas[0]!)).toBe('Höhe 9,50 m');
    expect(read.site.areas[1]!.storeys).toBeUndefined();
    expect(read.site.areas[1]!.heightFrom).toBeUndefined();
    expect(read.site.areas[2]!.storeys).toBeUndefined();
    expect(read.site.areas[2]!.heightFrom).toBeUndefined();
  });
});

/** A land use area with one hole: rectangles in local meters around E0/N0. */
function featureWithHole(x0: number, y0: number, x1: number, y1: number, hole: [number, number, number, number], fields: Record<string, string>): string {
  const ring = (a: number, b: number, c: number, d: number) =>
    `<gml:LinearRing><gml:posList srsDimension="2">${[[a, b], [c, b], [c, d], [a, d], [a, b]].map(([x, y]) => `${E0 + x!} ${N0 + y!}`).join(' ')}</gml:posList></gml:LinearRing>`;
  const attributes = Object.entries(fields).map(([key, value]) => `<ave:${key}>${value}</ave:${key}>`).join('');
  return `<wfs:member><ave:Nutzung gml:id="n-${x0}">${attributes}<ave:geometrie><gml:MultiSurface srsName="urn:ogc:def:crs:EPSG::25832"><gml:surfaceMember><gml:Polygon>
    <gml:exterior>${ring(x0, y0, x1, y1)}</gml:exterior><gml:interior>${ring(...hole)}</gml:interior>
    </gml:Polygon></gml:surfaceMember></gml:MultiSurface></ave:geometrie></ave:Nutzung></wfs:member>`;
}

describe('streets around a block (areas with holes)', () => {
  it('joins a hole to the outline by a cut there and back', () => {
    const outer: Vec2[] = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    const hole: Vec2[] = [{ x: 3, y: 3 }, { x: 7, y: 3 }, { x: 7, y: 7 }, { x: 3, y: 7 }];
    const ring = bridgeHoles(outer, [hole]);
    expect(ring).toHaveLength(10);
    // Filling the outline leaves the hole empty
    expect(signedArea(ring)).toBeCloseTo(100 - 16, 6);
    expect(pointInPolygon({ x: 5, y: 5 }, ring)).toBe(false);
    expect(pointInPolygon({ x: 1, y: 5 }, ring)).toBe(true);
    expect(bridgeEdges(ring).filter(Boolean)).toHaveLength(2);
    // Two holes: both cut out, the second cut does not cross the first hole
    const second: Vec2[] = [{ x: 8, y: 1 }, { x: 9, y: 1 }, { x: 9, y: 2 }, { x: 8, y: 2 }];
    expect(signedArea(bridgeHoles(outer, [hole, second]))).toBeCloseTo(100 - 16 - 1, 6);
  });

  it('keeps the block inside a ring of streets free and puts sidewalks along both sides', () => {
    // Street land 7 m wide around a block that reaches beyond the loaded square (like a new housing area)
    const landUse = parseLandUse(collection([featureWithHole(25, -10, 80, 45, [32, -3, 73, 38], { nutzart: 'Straßenverkehr' })]));
    expect(landUse[0]!.holes).toHaveLength(1);
    const areas = surroundingAreas(projectWithPlot(), { buildings: [], landUse }, CENTER, 60);
    const plan = (x: number, y: number): Vec2 => ({ x: x * 100, y: -y * 100 });
    const road = areas.find((area) => area.kind === 'road')!;
    const sidewalks = areas.filter((area) => area.kind === 'sidewalk');
    const street = [road, ...sidewalks];
    const covered = (x: number, y: number) => street.some((area) => pointInPolygon(plan(x, y), area.polygon));
    // The middle of the block is no street any more (it used to be filled in completely)
    expect(covered(50, 20)).toBe(false);
    expect(covered(45, 0)).toBe(false);
    // The street itself is there on all sides of the block
    expect(pointInPolygon(plan(28.5, 20), road.polygon)).toBe(true);
    expect(pointInPolygon(plan(50, -6.5), road.polygon)).toBe(true);
    expect(pointInPolygon(plan(50, 41.5), road.polygon)).toBe(true);
    // Sidewalks along the outer edge and along the block
    expect(sidewalks.some((area) => pointInPolygon(plan(25.5, 20), area.polygon))).toBe(true);
    expect(sidewalks.some((area) => pointInPolygon(plan(31.5, 20), area.polygon))).toBe(true);
    // Street and sidewalks together cover the street land in the square: 45 × 55 m minus the block 38 × 41 m
    const total = street.reduce((sum, area) => sum + polygonArea(area.polygon), 0) / 10000;
    expect(total).toBeCloseTo(45 * 55 - 38 * 41, -1);
  });
});
