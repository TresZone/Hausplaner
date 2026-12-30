import { describe, expect, it } from 'vitest';
import { findCatalogItem, UNKNOWN_ITEM } from '../catalog/catalog';
import { doorLayout } from '../catalog/doors';
import { objectItem } from '../catalog/objectItem';
import { localToPlan } from '../catalog/placement';
import { parseProject, serializeProject } from '../io/projectJson';
import { atticShape, isRoofElement, roofAt } from '../model/attic';
import { tooHighForSlope } from '../model/atticPlan';
import { buildingProject, isLoft } from '../model/building';
import { annexParts, annexRoofOf } from '../model/buildingParts';
import { lightWells } from '../model/cellar';
import { mainParcel } from '../model/parcels';
import { overlappingRoofElements } from '../model/roofElements';
import { SAMPLE_STAIR_CENTER, createSampleProject } from '../model/sampleProject';
import { floorsBottomUp, stairSideRailings, stairwellRailings } from '../model/stairs';
import { SURROUNDING_KINDS, type Floor, type PlacedObject, type Vec2 } from '../model/types';
import { commonStrip, facadeSpans } from '../model/wallPanels';
import { pointInPolygon, polygonCentroid, signedArea } from '../utils/geometry';
import { FoldStates, foldableObstacles, LADDER_SECONDS } from '../viewer3d/walk/folding';
import { hatchGround, openLadders, walkStep } from '../viewer3d/walk/ladder';
import { buildWorld, type BodyState, worldGround } from '../viewer3d/walk/physics';

const sample = createSampleProject();
const [cellar, ground, upper] = floorsBottomUp(sample) as [Floor, Floor, Floor];
const floors = [cellar, ground, upper];

/** Corners of an object's footprint, pulled in by `inset` cm so that touching a wall does not count. */
function corners(object: PlacedObject, inset = 1): Vec2[] {
  const item = objectItem(object);
  const w = Math.max(0, item.width / 2 - inset);
  const d = Math.max(0, item.depth / 2 - inset);
  return [
    { x: -w, y: -d },
    { x: w, y: -d },
    { x: w, y: d },
    { x: -w, y: d },
  ].map((point) => localToPlan(object, point));
}

/** Furniture inside the house (0 … 1500 × 0 … 1000), its annex (-330 … 0 × 0 … 300) or the garden room (1500 … 1860 × 0 … 420). */
const insideHouse = (object: PlacedObject, floor: Floor) => {
  const { x, y } = object.position;
  if (isRoofElement(object) || y <= -18) return false;
  if (x > -18 && x < 1518 && y < 1018) return true;
  return floor === ground && ((x > -348 && x <= -18 && y < 318) || (x >= 1518 && x < 1878 && y < 438));
};

const area = (floor: Floor) => floor.rooms.reduce((sum, room) => sum + Math.abs(signedArea(room.polygon)), 0) / 10000;

describe('sample house', () => {
  it('is a bigger family house with an attic floor, many rooms and pieces of furniture', () => {
    expect(sample.floors).toHaveLength(3);
    expect(area(ground) + area(upper)).toBeGreaterThan(250);
    expect(floors.flatMap((floor) => floor.rooms).length).toBeGreaterThanOrEqual(19);
    expect(floors.flatMap((floor) => floor.objects).length).toBeGreaterThan(150);
    for (const room of floors.flatMap((floor) => floor.rooms)) expect(room.name).not.toMatch(/^Raum/);
    expect(upper.roof).toBeDefined();
  });

  it('uses only catalog items that exist', () => {
    for (const object of floors.flatMap((floor) => floor.objects)) {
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
    const stair = ground.objects.find((object) => objectItem(object).stair)!;
    expect(stair.position).toEqual(SAMPLE_STAIR_CENTER);
    expect(stair.railing).toBe('glass');
    expect(stairSideRailings(ground).some((side) => side.kind === 'railing')).toBe(true);
    const around = stairwellRailings(ground, upper);
    expect(around.length).toBeGreaterThan(0);
    expect(around.every((railing) => railing.style === 'glass')).toBe(true);
  });

  it('has room to step onto the stair below and to step off it upstairs', () => {
    const stair = ground.objects.find((object) => objectItem(object).stair)!;
    const depth = objectItem(stair).depth;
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
    for (const floor of floors) {
      for (const object of floor.objects.filter((object) => insideHouse(object, floor))) {
        const points = corners(object);
        const room = floor.rooms.find((candidate) => points.every((point) => pointInPolygon(point, candidate.polygon)));
        expect(room, `${floor.name}: ${object.catalogId} at ${object.position.x}/${object.position.y}`).toBeDefined();
      }
    }
  });

  it('leaves room for every door to open', () => {
    for (const floor of floors) {
      const standing = floor.objects.filter((object) => {
        const item = findCatalogItem(object.catalogId);
        return object.elevation < 100 && item.height > 5 && insideHouse(object, floor);
      });
      for (const opening of floor.openings) {
        const wall = floor.walls.find((candidate) => candidate.id === opening.wallId)!;
        const layout = doorLayout(wall, opening, floor.rooms);
        if (!layout || layout.style === 'garage') continue;
        if (layout.style === 'sliding' || layout.style === 'lift-slide') {
          // The leaf runs along the wall: nothing stands within 10 cm of it, one door width to each side
          const dx = (wall.end.x - wall.start.x) / Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
          const dy = (wall.end.y - wall.start.y) / Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
          const inPath = (point: Vec2) => {
            const along = (point.x - wall.start.x) * dx + (point.y - wall.start.y) * dy - opening.offset;
            const left = -(point.x - wall.start.x) * dy + (point.y - wall.start.y) * dx;
            // A sliding leaf hangs on one side of the wall, a lift-and-slide door needs both sides free
            const across = (layout.style === 'lift-slide' ? Math.abs(left) : opening.swingFlipped ? -left : left) - wall.thickness / 2;
            const travel = layout.style === 'sliding' ? 1.5 : 0.5;
            return along > -travel * opening.width + 2 && along < 0.5 * opening.width - 2 && across > -2 && across < 10;
          };
          for (const object of standing) {
            expect([...corners(object), object.position].some(inPath), `${floor.name}: ${layout.style} door blocked by ${object.catalogId}`).toBe(false);
          }
          continue;
        }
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
    for (const floor of floors) {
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

describe('sample house shows what the app can do', () => {
  const house = buildingProject(sample);
  const attic = atticShape(upper)!;
  const objects = floors.flatMap((floor) => floor.objects);
  const has = (catalogId: string) => objects.some((object) => object.catalogId === catalogId);

  it('has an attic floor with every kind of dormer, roof windows and solar modules between them', () => {
    expect(upper.name).toBe('Dachgeschoss');
    expect(upper.roof!.knee).toBeGreaterThan(100);
    expect(new Set(attic.dormers.map((dormer) => dormer.kind))).toEqual(new Set(['gable', 'shed', 'flat']));
    expect(attic.dormers.every((dormer) => dormer.window)).toBe(true);
    expect(attic.windows.length).toBeGreaterThanOrEqual(5);
    expect(overlappingRoofElements(upper)).toEqual([]);
    expect(upper.roof!.solar).toBeDefined();
  });

  it('has furniture, doors and windows that fit under the slopes', () => {
    for (const object of upper.objects) expect(tooHighForSlope(upper, object), `${object.catalogId} at ${object.position.x}/${object.position.y}`).toBeNull();
    const built = house.floors.find((floor) => floor.id === upper.id)!;
    for (const opening of upper.openings) {
      expect(built.openings.find((entry) => entry.id === opening.id)?.height, `${opening.kind} at ${opening.offset}`).toBe(opening.height);
    }
    // Upright where one steps off the stair, thanks to the dormer above it
    for (const x of [600, 641, 680]) for (const y of [890, 930, 970]) expect(roofAt(attic, { x, y })).toBeGreaterThan(210);
  });

  it('has light from outside in every room of the attic floor', () => {
    const lights = [...attic.windows.map((window) => polygonCentroid(window.corners)), ...attic.dormers.map((dormer) => polygonCentroid(dormer.outline))];
    for (const room of upper.rooms) expect(lights.some((point) => pointInPolygon(point, room.polygon)), room.name).toBe(true);
  });

  /** Walks through the house from a plan point (m) on a floor; `to` says where one must get to. */
  const walker = (x: number, y: number, feet: number) => {
    const world = buildWorld(house);
    const states = new FoldStates();
    const ladders = world.ladders ?? [];
    expect(ladders).toHaveLength(1);
    states.sync(upper.objects.find((object) => object.catalogId === 'attic-ladder')!.id, false, LADDER_SECONDS);
    const floorHeight = hatchGround(worldGround(world), ladders, states);
    let body: BodyState = { position: { x, y }, feet, velocityY: 0, onGround: true };
    const go = (x: number, y: number) => {
      for (let i = 0; i < 900 && Math.hypot(x - body.position.x, y - body.position.y) > 0.08; i++) {
        const length = Math.hypot(x - body.position.x, y - body.position.y);
        const direction = { x: (x - body.position.x) / length, y: (y - body.position.y) / length };
        const obstacles = [...world.obstacles, ...foldableObstacles(world.foldables ?? [], states)];
        body = walkStep(body, { direction, run: false, jump: false }, obstacles, 1 / 60, floorHeight, openLadders(ladders, states));
      }
      return Math.hypot(x - body.position.x, y - body.position.y);
    };
    return { go, to: (x: number, y: number) => expect(go(x, y), `reaches ${x}/${y}`).toBeLessThan(0.1), feet: () => body.feet };
  };
  const upstairs = upper.elevation / 100;

  it('can be walked from the hallway up the stair, over the attic floor and up the ladder into the loft', () => {
    const loft = house.floors.find(isLoft)!;
    const walk = walker(6.41, 4.4, 0);
    walk.to(6.41, 9.3);
    expect(walk.feet()).toBeCloseTo(upstairs, 2);
    // Around the stairwell, past the ladder and up from its foot
    for (const [x, y] of [[4.9, 9.3], [4.9, 4.75], [9.6, 4.62], [9.6, 5.36], [7.2, 5.36]] as const) walk.to(x, y);
    expect(walk.feet()).toBeCloseTo(loft.elevation / 100, 2);
  });

  it('has a cellar one can walk down to, below the stair in the hallway and into every room', () => {
    const down = cellar.elevation / 100;
    const walk = walker(4.9, 9.3, 0);
    walk.to(6.41, 9.35);
    walk.to(6.41, 4.62);
    expect(walk.feet()).toBeCloseTo(down, 2);
    // Hobby room, guest room and back, bathroom
    for (const [x, y] of [[8.2, 4.7], [8.5, 4.8], [8.5, 3.2], [8.5, 5.2], [9.1, 5.7], [11.8, 5.7], [11.8, 3]] as const) walk.to(x, y);
    // Wine cellar
    const wine = walker(5, 4.6, down);
    wine.to(4.8, 4.6);
    wine.to(4.8, 3);
    expect(walk.feet()).toBeCloseTo(down, 2);
    // Every window lies below the ground: each has its light well
    expect(lightWells(sample)).toHaveLength(cellar.openings.filter((opening) => opening.kind === 'window').length);
  });

  it('has a garden room below the roof terrace of the parents, and a balcony at the study', () => {
    const inside = walker(12.7, 6, 0);
    for (const [x, y] of [[14.2, 3.2], [14.2, 2.1], [16.2, 1.6]] as const) inside.to(x, y);
    // Out through the terrace door onto the deck, up to its railing and not beyond
    const terrace = walker(13.4, 3, upstairs);
    terrace.to(16.5, 3);
    expect(terrace.feet()).toBeCloseTo(upstairs + 0.08, 2);
    expect(terrace.go(20, 1.5)).toBeGreaterThan(1);
    const balcony = walker(2.4, 7.6, upstairs);
    balcony.to(-0.9, 7.6);
    expect(balcony.feet()).toBeGreaterThan(upstairs - 0.1);
    expect(balcony.go(-3, 7.6)).toBeGreaterThan(1);
    expect(balcony.feet()).toBeGreaterThan(upstairs - 0.1);
  });

  it('has a gallery with a railing around the opening to the living area', () => {
    const opening = upper.objects.find((object) => object.catalogId === 'open-void')!;
    const gallery = upper.rooms.find((room) => room.name === 'Galerie')!;
    const living = ground.rooms.find((room) => room.name === 'Wohnen / Essen / Kochen')!;
    for (const point of corners(opening)) for (const room of [gallery, living]) expect(pointInPolygon(point, room.polygon)).toBe(true);
    // Lamps of the living area do not hang where its ceiling is open
    for (const object of ground.objects.filter((entry) => entry.catalogId === 'ceiling-lamp')) expect(pointInPolygon(object.position, corners(opening, 0))).toBe(false);
    const walk = walker(7.77, 6, upstairs);
    walk.to(7.77, 7.5);
    expect(walk.go(9.7, 7.6)).toBeGreaterThan(1);
    expect(walk.feet()).toBeCloseTo(upstairs, 2);
    walk.to(7.9, 8.3);
  });

  it('has a single-storey annex with its own roof for the technical equipment', () => {
    const parts = annexParts(ground, upper);
    // The other one is the garden room with its flat roof
    expect(parts).toHaveLength(2);
    expect(parts.map((part) => annexRoofOf(ground, part)?.kind).sort()).toEqual(['shed', undefined]);
    const room = ground.rooms.find((entry) => entry.name === 'Technik')!;
    for (const id of ['heat-pump-indoor', 'hot-water-tank', 'home-battery', 'inverter', 'meter-cabinet', 'ventilation-unit']) {
      expect(ground.objects.some((object) => object.catalogId === id && pointInPolygon(object.position, room.polygon)), id).toBe(true);
    }
  });

  it('shows the special kinds of doors, windows and objects', () => {
    const openings = floors.flatMap((floor) => floor.openings);
    for (const style of ['garage', 'glass', 'sliding', 'lift-slide', 'entrance', 'passage', 'terrace', 'panels', 'country']) expect(openings.some((opening) => opening.doorStyle === style), style).toBe(true);
    expect(openings.filter((opening) => opening.kind === 'window').every((opening) => opening.frameOutside === 'anthracite')).toBe(true);
    expect(openings.some((opening) => opening.windowMode === 'fixed')).toBe(true);
    expect(objects.some((object) => object.openSides)).toBe(true);
    expect(objects.some((object) => object.folded && objectItem(object).foldable)).toBe(true);
    expect(objects.some((object) => object.label)).toBe(true);
    expect(has('heat-pump') && has('pergola-slat') && has('e-bike')).toBe(true);
    // What came with format 23
    const added = ['canopy-flat', 'house-number', 'mailbox-wall', 'outdoor-light', 'downlight-row', 'juliet-balcony', 'chimney', 'awning', 'balcony', 'roof-terrace', 'open-void', 'fireplace-corner', 'garden-gate', 'fence-boards', 'fence-mesh'];
    for (const id of added) expect(has(id), id).toBe(true);
    for (const kind of ['shutter', 'raffstore']) expect(openings.some((opening) => opening.shade?.kind === kind), kind).toBe(true);
    for (const corner of ['start', 'end']) expect(openings.filter((opening) => opening.corner === corner)).toHaveLength(1);
    expect(openings.some((opening) => opening.fixedBelow)).toBe(true);
    expect(new Set(objects.flatMap((object) => object.stair?.construction ?? []))).toEqual(new Set(['open', 'storage']));
    expect(objects.some((object) => object.stair && object.design?.body)).toBe(true);
    expect(commonStrip(facadeSpans(ground))).toEqual({ materialId: 'plaster-grey', height: 30 });
    expect(ground.walls.some((wall) => wall.panels?.some((panel) => panel.materialId === 'larch-cladding'))).toBe(true);
    expect(ground.walls.some((wall) => wall.panels?.some((panel) => panel.top === 120))).toBe(true);
    expect(upper.roof!.gutter).toBeDefined();
    expect(sample.designs).toHaveLength(1);
    expect(sample.site.terrain!.points.some((point) => point.height > 0)).toBe(true);
  });
});
