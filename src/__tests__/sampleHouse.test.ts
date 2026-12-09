import { describe, expect, it } from 'vitest';
import { findCatalogItem, UNKNOWN_ITEM } from '../catalog/catalog';
import { doorLayout } from '../catalog/doors';
import { localToPlan } from '../catalog/placement';
import { parseProject, serializeProject } from '../io/projectJson';
import { mainParcel } from '../model/parcels';
import { SAMPLE_STAIR_CENTER, createSampleProject } from '../model/sampleProject';
import { floorsBottomUp, stairSideRailings, stairwellRailings } from '../model/stairs';
import { SURROUNDING_KINDS, type Floor, type PlacedObject, type Vec2 } from '../model/types';
import { pointInPolygon, polygonCentroid, signedArea } from '../utils/geometry';

const sample = createSampleProject();
const [ground, upper] = floorsBottomUp(sample) as [Floor, Floor];

/** Corners of an object's footprint, pulled in by `inset` cm so that touching a wall does not count. */
function corners(object: PlacedObject, inset = 1): Vec2[] {
  const item = findCatalogItem(object.catalogId);
  const w = Math.max(0, item.width / 2 - inset);
  const d = Math.max(0, item.depth / 2 - inset);
  return [
    { x: -w, y: -d },
    { x: w, y: -d },
    { x: w, y: d },
    { x: -w, y: d },
  ].map((point) => localToPlan(object, point));
}

/** Objects inside the house (the house covers 0 … 1500 × 0 … 1000 plus the outer walls). */
const insideHouse = (object: PlacedObject) =>
  object.position.x > -18 && object.position.x < 1518 && object.position.y > -18 && object.position.y < 1018;

const area = (floor: Floor) => floor.rooms.reduce((sum, room) => sum + Math.abs(signedArea(room.polygon)), 0) / 10000;

describe('sample house', () => {
  it('is a bigger family house on two floors with many rooms and pieces of furniture', () => {
    expect(sample.floors).toHaveLength(2);
    expect(area(ground) + area(upper)).toBeGreaterThan(250);
    expect(ground.rooms.length + upper.rooms.length).toBeGreaterThanOrEqual(13);
    expect(ground.objects.length + upper.objects.length).toBeGreaterThan(100);
    for (const room of [...ground.rooms, ...upper.rooms]) expect(room.name).not.toMatch(/^Raum/);
    expect(upper.roof).toBeDefined();
  });

  it('uses only catalog items that exist', () => {
    for (const object of [...ground.objects, ...upper.objects]) {
      expect(findCatalogItem(object.catalogId), object.catalogId).not.toBe(UNKNOWN_ITEM);
    }
  });

  it('has a garage with a sectional door and a car inside, and a second car on the driveway', () => {
    const garage = ground.rooms.find((room) => room.name === 'Garage')!;
    expect(garage).toBeDefined();
    const garageDoor = ground.openings.find((opening) => opening.doorStyle === 'garage')!;
    const wall = ground.walls.find((candidate) => candidate.id === garageDoor.wallId)!;
    expect(doorLayout(wall, garageDoor, ground.rooms)!.style).toBe('garage');
    const cars = ground.objects.filter((object) => object.catalogId.startsWith('car-'));
    expect(cars).toHaveLength(2);
    const inGarage = cars.filter((car) => corners(car).every((point) => pointInPolygon(point, garage.polygon)));
    expect(inGarage).toHaveLength(1);
    expect(ground.objects.some((object) => object.catalogId === 'wallbox')).toBe(true);
  });

  it('has a stair with a glass railing, also around the stairwell upstairs', () => {
    const stair = ground.objects.find((object) => findCatalogItem(object.catalogId).stair)!;
    expect(stair.position).toEqual(SAMPLE_STAIR_CENTER);
    expect(stair.railing).toBe('glass');
    expect(stairSideRailings(ground).some((side) => side.kind === 'railing')).toBe(true);
    const around = stairwellRailings(ground, upper);
    expect(around.length).toBeGreaterThan(0);
    expect(around.every((railing) => railing.style === 'glass')).toBe(true);
  });

  it('has room to step onto the stair below and to step off it upstairs', () => {
    const stair = ground.objects.find((object) => findCatalogItem(object.catalogId).stair)!;
    const depth = findCatalogItem(stair.catalogId).depth;
    const hall = ground.rooms.find((room) => room.name === 'Diele')!;
    const landing = upper.rooms.find((room) => room.name === 'Flur')!;
    // The bottom step is at the stair's front (local +y), the top at its back
    for (const x of [-40, 0, 40]) {
      expect(pointInPolygon(localToPlan(stair, { x, y: depth / 2 + 95 }), hall.polygon)).toBe(true);
      expect(pointInPolygon(localToPlan(stair, { x, y: -depth / 2 - 90 }), landing.polygon)).toBe(true);
    }
    // Nothing stands in front of the bottom step
    const front = [-40, 0, 40].flatMap((x) => [20, 50, 80].map((y) => localToPlan(stair, { x, y: depth / 2 + y })));
    for (const object of ground.objects.filter((candidate) => candidate !== stair && candidate.elevation < 100)) {
      const footprint = corners(object, 0);
      const xs = footprint.map((point) => point.x);
      const ys = footprint.map((point) => point.y);
      const blocked = front.some((point) => point.x > Math.min(...xs) && point.x < Math.max(...xs) && point.y > Math.min(...ys) && point.y < Math.max(...ys));
      expect(blocked, object.catalogId).toBe(false);
    }
  });

  it('keeps every piece of furniture inside its room (nothing sticks into a wall)', () => {
    for (const floor of [ground, upper]) {
      for (const object of floor.objects.filter(insideHouse)) {
        const points = corners(object);
        const room = floor.rooms.find((candidate) => points.every((point) => pointInPolygon(point, candidate.polygon)));
        expect(room, `${floor.name}: ${object.catalogId} at ${object.position.x}/${object.position.y}`).toBeDefined();
      }
    }
  });

  it('leaves room for every door to open', () => {
    for (const floor of [ground, upper]) {
      const standing = floor.objects.filter((object) => {
        const item = findCatalogItem(object.catalogId);
        return object.elevation < 100 && item.height > 5 && insideHouse(object);
      });
      for (const opening of floor.openings) {
        const wall = floor.walls.find((candidate) => candidate.id === opening.wallId)!;
        const layout = doorLayout(wall, opening, floor.rooms);
        if (!layout || layout.style === 'garage') continue;
        // The square the leaf sweeps through (a little smaller, so neighbours of the door may touch it)
        const reach = layout.width - 4;
        const inSweep = (point: Vec2) => {
          const dx = point.x - layout.hinge.x;
          const dy = point.y - layout.hinge.y;
          const along = dx * layout.closed.x + dy * layout.closed.y;
          const out = dx * layout.swing.x + dy * layout.swing.y;
          return along > 2 && along < reach && out > 2 && out < reach;
        };
        for (const object of standing) {
          const blocked = [...corners(object), object.position].some(inSweep);
          expect(blocked, `${floor.name}: door ${opening.id} blocked by ${object.catalogId}`).toBe(false);
        }
      }
    }
  });

  it('lies on its made-up plot', () => {
    const plot = mainParcel(sample.site)!;
    for (const corner of [{ x: -18, y: -18 }, { x: 1518, y: -18 }, { x: 1518, y: 1018 }, { x: -18, y: 1018 }]) {
      expect(pointInPolygon(corner, plot.polygon)).toBe(true);
    }
    // The garden lies on the plot; the street and the neighbours' houses around it
    for (const area of sample.site.areas.filter((item) => !SURROUNDING_KINDS.includes(item.kind))) {
      for (const point of area.polygon) expect(pointInPolygon(point, plot.polygon)).toBe(true);
    }
    for (const area of sample.site.areas.filter((item) => SURROUNDING_KINDS.includes(item.kind))) {
      expect(pointInPolygon(polygonCentroid(area.polygon), plot.polygon)).toBe(false);
    }
    expect(sample.site.areas.filter((area) => area.kind === 'sidewalk')).toHaveLength(2);
    expect(sample.site.areas.filter((area) => area.kind === 'neighbour')).toHaveLength(4);
  });

  it('survives saving and loading unchanged', () => {
    expect(parseProject(serializeProject(sample))).toEqual(sample);
  });
});

describe('sample house walls', () => {
  it('paints a wall side only where one room runs all along it (no bathroom tiles in the bedroom)', () => {
    for (const floor of [ground, upper]) {
      for (const wall of floor.walls) {
        const dx = wall.end.x - wall.start.x;
        const dy = wall.end.y - wall.start.y;
        const length = Math.hypot(dx, dy);
        for (const [side, material] of [
          [1, wall.materialLeftId],
          [-1, wall.materialRightId],
        ] as const) {
          if (!material) continue;
          const offset = wall.thickness / 2 + 4;
          const names = new Set<string>();
          for (let t = 0.05; t < 1; t += 0.1) {
            const point = { x: wall.start.x + dx * t - (dy / length) * side * offset, y: wall.start.y + dy * t + (dx / length) * side * offset };
            const room = floor.rooms.find((candidate) => pointInPolygon(point, candidate.polygon));
            if (room) names.add(room.name);
          }
          expect([...names], `${floor.name}: ${material} on wall ${wall.start.x}/${wall.start.y}`).toHaveLength(1);
        }
      }
    }
    // The bathroom still gets its tiles where it has a wall of its own
    expect(upper.walls.some((wall) => wall.materialLeftId === 'tiles-white' || wall.materialRightId === 'tiles-white')).toBe(true);
  });
});
