import { describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { createPlacedObject, snapObject } from '../catalog/placement';
import { hedgeObjects } from '../editor2d/actions';
import { snapPoint } from '../editor2d/snapping';
import { createEmptyProject, createWall } from '../model/factory';
import { autoPlaceHouse, axisTurn, houseFit, isHouseObject, mainAxis, placeHouse, polygonEdges, turnPlanAndPlot } from '../model/housePlacement';
import { mainParcel } from '../model/parcels';
import { detectRooms, reconcileRooms } from '../model/rooms';
import type { Floor, Parcel, Project, Vec2 } from '../model/types';
import { polygonCentroid } from '../utils/geometry';

/** A plot 20 × 30 m turned by 10°, a house 10 × 8 m at the origin with a sofa inside and a tree in the garden. */
function houseOnPlot(): Project {
  const empty = createEmptyProject('Test', 'online');
  const corners: Vec2[] = [
    { x: 0, y: 0 },
    { x: 1000, y: 0 },
    { x: 1000, y: 800 },
    { x: 0, y: 800 },
  ];
  const walls = corners.map((p, i) => createWall(p, corners[(i + 1) % 4]!));
  const rooms = reconcileRooms([], detectRooms(walls));
  const sofa = createPlacedObject(findCatalogItem('sofa-3'), { x: 500, y: 400 });
  const tree = createPlacedObject(findCatalogItem('tree'), { x: 1500, y: 400 });
  const ground: Floor = { ...empty.floors[0]!, walls, rooms, objects: [sofa, tree] };
  const turn = (p: Vec2): Vec2 => {
    const a = (10 * Math.PI) / 180;
    return { x: 300 + p.x * Math.cos(a) - p.y * Math.sin(a), y: -400 + p.x * Math.sin(a) + p.y * Math.cos(a) };
  };
  const plot: Parcel = {
    id: 'parcel_1',
    main: true,
    label: 'Flurstück 1',
    polygon: [
      { x: 0, y: 0 },
      { x: 2000, y: 0 },
      { x: 2000, y: 3000 },
      { x: 0, y: 3000 },
    ].map(turn),
  };
  return {
    ...empty,
    floors: [ground],
    site: { ...empty.site, parcels: [plot], areas: [{ id: 'area_1', kind: 'lawn', polygon: [{ x: 1200, y: 0 }, { x: 1400, y: 0 }, { x: 1400, y: 200 }] }] },
  };
}

describe('placing the house on the plot', () => {
  it('knows what belongs to the house and what stays in the garden', () => {
    const project = houseOnPlot();
    const floor = project.floors[0]!;
    const [sofa, tree] = floor.objects;
    expect(isHouseObject(floor, sofa!)).toBe(true);
    expect(isHouseObject(floor, tree!)).toBe(false);
  });

  it('moves and turns the house while the plot, the garden and the tree stay', () => {
    const project = houseOnPlot();
    const command = placeHouse(project, { x: 100, y: 50 }, 90, { x: 500, y: 400 });
    const result = command.apply(project);
    const floor = result.floors[0]!;
    // The wall from (0,0) to (1000,0) turned by 90° around the middle, then moved
    expect(floor.walls[0]!.start).toEqual({ x: 1000, y: -50 });
    expect(floor.walls[0]!.end).toEqual({ x: 1000, y: 950 });
    expect(floor.objects[0]!.rotation).toBe(90);
    expect(floor.objects[0]!.position).toEqual({ x: 600, y: 450 });
    expect(floor.objects[1]).toEqual(project.floors[0]!.objects[1]);
    expect(result.site).toBe(project.site);
    expect(command.revert(result)).toEqual(project);
  });

  it('finds the main direction of walls and boundary and the smallest turn between them', () => {
    const project = houseOnPlot();
    const plot = mainParcel(project.site)!;
    expect(mainAxis(polygonEdges(plot.polygon))).toBeCloseTo(10);
    expect(mainAxis(project.floors[0]!.walls.map((wall) => [wall.start, wall.end] as [Vec2, Vec2]))).toBe(0);
    expect(axisTurn(0, 10)).toBe(10);
    expect(axisTurn(0, 80)).toBe(-10);
    expect(axisTurn(85, 5)).toBe(10);
  });

  it('places the house automatically parallel to the boundary in the middle of the plot', () => {
    const project = houseOnPlot();
    const result = autoPlaceHouse(project)!.apply(project);
    const wall = result.floors[0]!.walls[0]!;
    expect((Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x) * 180) / Math.PI).toBeCloseTo(10);
    const middle = polygonCentroid(result.floors[0]!.rooms[0]!.polygon);
    const target = polygonCentroid(mainParcel(project.site)!.polygon);
    expect(middle.x).toBeCloseTo(target.x, 0);
    expect(middle.y).toBeCloseTo(target.y, 0);
    const fit = houseFit(result)!;
    expect(fit.inside).toBe(true);
    // 20 m wide plot, 10 m wide house in the middle: 5 m on each side (minus nothing, walls on the corners)
    expect(fit.clearance).toBeCloseTo(500, -1);
  });

  it('turns plot and house together against north and keeps the house in its place on the plot', () => {
    const project = { ...houseOnPlot() };
    const withGeo = { ...project, site: { ...project.site, geo: { crs: 'EPSG:25832' as const, easting: 500000, northing: 5500000, rotation: 0 } } };
    const placed = autoPlaceHouse(withGeo)!.apply(withGeo);
    const before = houseFit(placed)!;
    const turned = turnPlanAndPlot(placed, -10)!.apply(placed);
    expect(turned.site.geo!.rotation).toBeCloseTo(350);
    const wall = turned.floors[0]!.walls[0]!;
    expect(wall.end.y - wall.start.y).toBeCloseTo(0, 3);
    const after = houseFit(turned)!;
    expect(after.clearance).toBeCloseTo(before.clearance, 0);
  });
});

describe('snapping to the plot boundary', () => {
  const boundary: [Vec2, Vec2][] = [
    [{ x: 0, y: 0 }, { x: 1000, y: 0 }],
    [{ x: 1000, y: 0 }, { x: 1000, y: 1000 }],
  ];
  const options = { enabled: true, gridSize: 10, angleStep: 15, tolerance: 20, walls: [], guides: boundary };

  it('catches corners and lines of the boundary when drawing garden areas', () => {
    expect(snapPoint({ x: 993, y: 8 }, options)).toEqual({ point: { x: 1000, y: 0 }, kind: 'boundary' });
    expect(snapPoint({ x: 437, y: 12 }, options)).toEqual({ point: { x: 437, y: 0 }, kind: 'boundary' });
    expect(snapPoint({ x: 437, y: 60 }, options).kind).toBe('grid');
  });

  it('lines a hedge up along the boundary on the inner side', () => {
    const hedge = createPlacedObject(findCatalogItem('hedge'), { x: 500, y: 40 });
    const placement = snapObject(hedge, { x: 500, y: 40 }, { enabled: true, gridSize: 10, wallTolerance: 30, walls: [], boundary });
    // Back against the boundary, the 60 cm deep hedge stands from y = 0 to y = 60
    expect(placement.position.y).toBeCloseTo(30);
    expect(placement.rotation).toBe(0);
    // A sofa does not care about the boundary
    const sofa = createPlacedObject(findCatalogItem('sofa-3'), { x: 500, y: 50 });
    expect(snapObject(sofa, { x: 503, y: 52 }, { enabled: true, gridSize: 10, wallTolerance: 30, walls: [], boundary }).position).toEqual({ x: 500, y: 50 });
  });

  it('moves a hedge drawn on the boundary onto the own plot', () => {
    const plot = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 1000, y: 1000 },
      { x: 0, y: 1000 },
    ];
    const [hedge] = hedgeObjects([{ x: 0, y: 0 }, { x: 1000, y: 0 }], false, 'hedge', plot);
    expect(hedge!.position.y).toBeCloseTo(30);
    const [free] = hedgeObjects([{ x: 0, y: 500 }, { x: 1000, y: 500 }], false, 'hedge', plot);
    expect(free!.position.y).toBeCloseTo(500);
  });
});
