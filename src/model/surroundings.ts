import { clipToHalfPlane, lineIntersection, pointInPolygon, polygonCentroid, projectOnSegment, signedArea } from '../utils/geometry';
import { formatMeters, formatMetersRough } from '../utils/format';
import type { Utm } from '../utils/utm';
import { type Vec2, distance, length, normalize, perp, scale, add, sub } from '../utils/vec2';
import { createId } from './ids';
import { mainParcel, utmToPlan } from './parcels';
import { type NeighbourRoof, roofTop } from './neighbourRoof';
import { ProjectEditCommand } from './projectCommands';
import { NEIGHBOUR_HEIGHT, type Project, type SiteArea, type SiteAreaKind } from './types';

/**
 * The surroundings of the plot (format 9): neighbouring houses (with their real roofs where the 3D building model
 * has them, else as plain blocks) and the streets with their sidewalks, made from the land registry. They are ordinary site areas marked `cadastre`, so they can be
 * selected, changed and deleted like garden areas, and loading the surroundings again replaces them.
 */

/** A building from the land registry: outline (UTM 32N, m) and what is known about it. */
export interface BuildingData {
  /** Id of the building in the land registry; the 3D building model uses the same one. */
  readonly id?: string;
  readonly ring: readonly Utm[];
  /** Function, e.g. "Wohnhaus", "Garage". */
  readonly function?: string;
  /** Number of storeys above ground, if the registry knows it. */
  readonly storeys?: number;
  /** Address, e.g. "Musterweg 3". */
  readonly address?: string;
  /** Real roof faces, if the 3D building model has the building. */
  readonly roof?: BuildingRoof['roof'];
}

/** Corner of a roof: UTM 32N (m) and height above the ground of the building (m). */
export interface RoofPoint extends Utm {
  readonly height: number;
}

/** The roof of a building from the 3D building model. */
export interface BuildingRoof {
  readonly id: string;
  readonly roof: readonly (readonly RoofPoint[])[];
}

/** A piece of land use from the land registry, e.g. "Straßenverkehr" with the street's name. */
export interface LandUseData {
  readonly ring: readonly Utm[];
  /**
   * Holes in the area: a street network often is one area around the building blocks, which are cut out of
   * it as holes. Left out, the whole block would be street.
   */
  readonly holes?: readonly (readonly Utm[])[];
  /** Kind of use ("nutzart"), e.g. "Straßenverkehr", "Weg", "Platz", "Wohnbaufläche". */
  readonly use: string;
  readonly name?: string;
}

export interface SurroundingsData {
  readonly buildings: readonly BuildingData[];
  readonly landUse: readonly LandUseData[];
  /** The 3D building model did not answer: all houses are plain blocks. */
  readonly roofsMissing?: boolean;
  /** The buildings could not be loaded, only the streets. */
  readonly buildingsMissing?: boolean;
  /** The streets and paths could not be loaded, only the buildings. */
  readonly landUseMissing?: boolean;
}

/** Height of one storey of a neighbouring house, plus a bit for the base and the roof edge (cm). */
const STOREY_HEIGHT = 300;
const BASE_AND_EAVES = 50;
const SMALL_BUILDING = /garage|carport|schuppen|gartenhaus|nebengebäude|überdachung|gewächshaus|stall|hütte/i;
const SMALL_HEIGHT = 280;
/** Lowest height of a neighbouring house in the file format (cm). */
const MIN_HEIGHT = 100;

/** Height of a neighbouring house block (cm): from its storeys, else small for garages and sheds. */
export function buildingHeight(building: Pick<BuildingData, 'function' | 'storeys'>): number {
  if (building.storeys) return building.storeys * STOREY_HEIGHT + BASE_AND_EAVES;
  if (building.function && SMALL_BUILDING.test(building.function)) return SMALL_HEIGHT;
  return NEIGHBOUR_HEIGHT;
}

/**
 * How tall a neighbouring house is, for the plan: "2 Geschosse · ca. 6,5 m" when estimated from the registry's
 * storeys, "Höhe geschätzt · ca. 6,5 m" when the registry has no storeys, "Höhe 8,00 m" when entered by hand.
 */
export function neighbourHeightText(area: Pick<SiteArea, 'height' | 'storeys' | 'heightFrom'>): string {
  const height = area.height ?? NEIGHBOUR_HEIGHT;
  if (area.heightFrom === 'storeys' && area.storeys) {
    return `${area.storeys} ${area.storeys === 1 ? 'Geschoss' : 'Geschosse'} · ca. ${formatMetersRough(height)}`;
  }
  if (area.heightFrom === 'guess') return `Höhe geschätzt · ca. ${formatMetersRough(height)}`;
  return `Höhe ${formatMeters(height)}`;
}

/** Street land in the registry: drawn as asphalt with sidewalks. Paths and squares become paving. */
const STREET_USE = /straßenverkehr|strassenverkehr/i;
const PAVED_USE = /^(weg|platz)$/i;

/** Streets narrower than this (m, e.g. a lane) get no sidewalk. */
const MIN_STREET_WIDTH = 5;
/** Sidewalk width (m): a fifth of the street land on each side, within these limits. */
const SIDEWALK_RANGE = [1.2, 2] as const;

/**
 * Turns buildings and land use into site areas of the plan. Only what lies in the square around `center`
 * (± radius m) is used; streets are cut at its edge. Buildings on the own plot are left out (the new house
 * stands there).
 */
export function surroundingAreas(project: Project, data: SurroundingsData, center: Utm, radius: number): SiteArea[] {
  const geo = project.site.geo;
  if (!geo) return [];
  const own = mainParcel(project.site);
  // Local meters around the center: x east, y north (small numbers keep the geometry exact)
  const local = (p: Utm): Vec2 => ({ x: p.easting - center.easting, y: p.northing - center.northing });
  const toPlan = (p: Vec2): Vec2 => roundPoint(utmToPlan(geo, { easting: p.x + center.easting, northing: p.y + center.northing }));
  const areas: SiteArea[] = [];

  for (const building of data.buildings) {
    const ring = building.ring.map(local);
    const middle = polygonCentroid(ring);
    if (Math.abs(middle.x) > radius || Math.abs(middle.y) > radius) continue;
    const polygon = ring.map(toPlan);
    if (own && pointInPolygon(polygonCentroid(polygon), own.polygon)) continue;
    const label = [building.function, building.address].filter(Boolean).join(' · ');
    const roof: NeighbourRoof | undefined = building.roof?.map((face) =>
      face.map((p) => ({ ...toPlan(local(p)), z: Math.round(p.height * 100) })),
    );
    const top = roof ? roofTop(roof) : 0;
    areas.push({
      id: createId('site'),
      kind: 'neighbour',
      polygon,
      height: roof ? Math.max(top, MIN_HEIGHT) : buildingHeight(building),
      ...(label ? { label } : {}),
      cadastre: true,
      ...(building.storeys ? { storeys: building.storeys } : {}),
      heightFrom: roof ? 'measured' : building.storeys ? 'storeys' : 'guess',
      // Lower than any house, e.g. an underground garage: a flat block is enough
      ...(roof && top >= MIN_HEIGHT ? { roof } : {}),
    });
  }

  // Holes become part of the outline (see bridgeHoles), before cutting to the square around the plot
  const outline = (use: LandUseData) => {
    const holes = (use.holes ?? []).map((hole) => hole.map(local)).filter((hole) => touchesBox(hole, radius));
    return cleanRing(clipToBox(bridgeHoles(use.ring.map(local), holes), radius));
  };
  const streets = data.landUse
    .filter((use) => STREET_USE.test(use.use))
    .map((use) => ({ name: use.name, ring: outline(use) }))
    .filter((street) => street.ring.length >= 3 && Math.abs(signedArea(street.ring)) > 1);
  const push = (kind: SiteAreaKind, ring: readonly Vec2[], label?: string) =>
    areas.push({ id: createId('site'), kind, polygon: ring.map(toPlan), ...(label ? { label } : {}), cadastre: true });
  for (const street of streets) {
    const others = streets.filter((other) => other !== street).map((other) => other.ring);
    const split = splitSidewalks(street.ring, others, (a, b) => onBoxEdge(a, b, radius));
    push('road', split.road, street.name);
    for (const sidewalk of split.sidewalks) push('sidewalk', sidewalk);
  }
  for (const use of data.landUse) {
    if (!PAVED_USE.test(use.use)) continue;
    const ring = outline(use);
    if (ring.length >= 3 && Math.abs(signedArea(ring)) > 1) push('paving', ring, use.name ?? use.use);
  }
  // Streets first: areas drawn later lie on top (paths and drives reach onto the street)
  const order: Partial<Record<SiteAreaKind, number>> = { road: 0, sidewalk: 1, paving: 2, neighbour: 3 };
  return areas.sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9));
}

/** Whether a ring reaches into the square ± radius (m) around the origin (by its bounding box). */
function touchesBox(ring: readonly Vec2[], radius: number): boolean {
  const xs = ring.map((p) => p.x);
  const ys = ring.map((p) => p.y);
  return Math.min(...xs) < radius && Math.max(...xs) > -radius && Math.min(...ys) < radius && Math.max(...ys) > -radius;
}

/**
 * Turns an area with holes into one outline: each hole is joined to the outline by a narrow cut (a bridge
 * there and back along the same line), the shortest one that crosses no other edge. The result runs
 * counter-clockwise (x east, y north) around the area and clockwise around each hole, so filling it leaves the
 * holes empty. Holes that cannot be joined are left out (the area then covers them, as before).
 */
export function bridgeHoles(outer: readonly Vec2[], holes: readonly (readonly Vec2[])[]): Vec2[] {
  let ring = signedArea(outer) < 0 ? [...outer].reverse() : [...outer];
  const pending = holes.filter((hole) => hole.length >= 3).map((hole) => (signedArea(hole) > 0 ? [...hole].reverse() : [...hole]));
  while (pending.length > 0) {
    // All pairs of a hole corner and an outline corner, shortest first; the first that crosses nothing wins
    const pairs: Array<{ hole: number; at: number; to: number; length: number }> = [];
    pending.forEach((hole, h) =>
      hole.forEach((p, i) => ring.forEach((q, j) => pairs.push({ hole: h, at: i, to: j, length: distance(p, q) }))),
    );
    pairs.sort((a, b) => a.length - b.length);
    const edges = [ring, ...pending];
    const bridge = pairs.find((pair) => !crossesAnyEdge(pending[pair.hole]![pair.at]!, ring[pair.to]!, edges));
    if (!bridge) break;
    const hole = pending.splice(bridge.hole, 1)[0]!;
    const loop = [...hole.slice(bridge.at), ...hole.slice(0, bridge.at), hole[bridge.at]!];
    ring = [...ring.slice(0, bridge.to + 1), ...loop, ring[bridge.to]!, ...ring.slice(bridge.to + 1)];
  }
  return ring;
}

/** The segment a–b crosses an edge of one of the rings (touching at a corner does not count). */
function crossesAnyEdge(a: Vec2, b: Vec2, rings: readonly (readonly Vec2[])[]): boolean {
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!;
      const q = ring[(i + 1) % ring.length]!;
      if (orientation(p, q, a) * orientation(p, q, b) < 0 && orientation(a, b, p) * orientation(a, b, q) < 0) return true;
    }
  }
  return false;
}

/** Edges that a cut to a hole runs along twice, there and back (see bridgeHoles). */
export function bridgeEdges(ring: readonly Vec2[]): boolean[] {
  const key = (p: Vec2) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`;
  const n = ring.length;
  const edges = new Set(ring.map((a, i) => `${key(a)}>${key(ring[(i + 1) % n]!)}`));
  return ring.map((a, i) => edges.has(`${key(ring[(i + 1) % n]!)}>${key(a)}`));
}

/** Centimeters are plenty for the surroundings and keep the saved file small. */
const roundPoint = (p: Vec2): Vec2 => ({ x: Math.round(p.x), y: Math.round(p.y) });

/** Cuts a polygon to the square ± radius (m) around the origin. */
export function clipToBox(ring: readonly Vec2[], radius: number): Vec2[] {
  const r = radius;
  const corners = [
    { x: -r, y: -r },
    { x: r, y: -r },
    { x: r, y: r },
    { x: -r, y: r },
  ];
  let result: Vec2[] = [...ring];
  for (let i = 0; i < 4 && result.length > 0; i++) {
    result = clipToHalfPlane(result, corners[i]!, corners[(i + 1) % 4]!, true);
  }
  return result;
}

/** Drops repeated points and points on a straight line (left over from cutting). */
function cleanRing(ring: readonly Vec2[]): Vec2[] {
  let points = ring.filter((p, i) => distance(p, ring[(i + 1) % ring.length]!) > 0.01);
  let changed = true;
  while (changed && points.length > 3) {
    changed = false;
    for (let i = 0; i < points.length; i++) {
      const a = points[(i + points.length - 1) % points.length]!;
      const b = points[i]!;
      const c = points[(i + 1) % points.length]!;
      const twice = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
      if (twice < 0.002 * Math.max(distance(a, c), 0.01)) {
        points = points.filter((_, index) => index !== i);
        changed = true;
        break;
      }
    }
  }
  return points;
}

export interface StreetSplit {
  /** The driving lane (asphalt). */
  readonly road: Vec2[];
  /** Sidewalks along the street's outer edges. */
  readonly sidewalks: Vec2[][];
}

/**
 * Splits the land of a street (meters) into the driving lane and sidewalks. Sidewalks run along the edges
 * that border other land: not where the street goes on, i.e. an edge shared with another piece of street in
 * `others` or an edge for which `continues` says so (e.g. the edge of the loaded square). Narrow lanes and
 * shapes where the sidewalk would not fit stay one area without a sidewalk.
 */
export function splitSidewalks(
  street: readonly Vec2[],
  others: readonly (readonly Vec2[])[],
  continues: (a: Vec2, b: Vec2) => boolean = () => false,
): StreetSplit {
  const whole = { road: [...street], sidewalks: [] };
  // Counter-clockwise (x east, y north): the inside lies to the left of every edge
  const ring = signedArea(street) < 0 ? [...street].reverse() : [...street];
  const n = ring.length;
  const area = Math.abs(signedArea(ring));
  // Cuts to holes (bridgeHoles) are no real edges: no sidewalk there. Neither they nor the edges where the
  // street goes on (cut at the loaded square) count for the width: the street's sides alone give it.
  const bridge = bridgeEdges(ring);
  const ends = ring.map((a, i) => continues(a, ring[(i + 1) % n]!));
  const perimeter = ring.reduce((sum, a, i) => sum + (bridge[i] || ends[i] ? 0 : distance(a, ring[(i + 1) % n]!)), 0);
  const width = streetWidth(area, perimeter);
  if (n < 3 || width < MIN_STREET_WIDTH) return whole;
  const sidewalkWidth = Math.min(Math.max(width * 0.2, SIDEWALK_RANGE[0]), SIDEWALK_RANGE[1]);

  const outer = ring.map((a, i) => {
    const b = ring[(i + 1) % n]!;
    return !bridge[i] && !ends[i] && !others.some((other) => sharesEdge(a, b, other));
  });
  if (!outer.some(Boolean)) return whole;

  const direction = ring.map((a, i) => normalize(sub(ring[(i + 1) % n]!, a)));
  // Left normal = inside for a counter-clockwise ring
  const inward = direction.map((d) => perp(d));
  const offset = outer.map((isOuter) => (isOuter ? sidewalkWidth : 0));
  const inner = ring.map((p, i) => {
    const before = (i + n - 1) % n;
    const lineA = add(ring[before]!, scale(inward[before]!, offset[before]!));
    const lineB = add(p, scale(inward[i]!, offset[i]!));
    const crossing = Math.abs(direction[before]!.x * direction[i]!.y - direction[before]!.y * direction[i]!.x) > 0.05
      ? lineIntersection(lineA, direction[before]!, lineB, direction[i]!)
      : null;
    return crossing ?? add(p, scale(inward[i]!, Math.max(offset[before]!, offset[i]!)));
  });
  // Sharp corners push the inner corner far away: then the sidewalk does not fit
  if (inner.some((q, i) => distance(q, ring[i]!) > sidewalkWidth * 3 + 0.01)) return whole;
  const roadArea = signedArea(inner);
  if (roadArea <= area * 0.2 || selfIntersects(inner)) return whole;

  const sidewalks: Vec2[][] = [];
  for (const [first, last] of outerRuns(outer)) {
    const outerPoints: Vec2[] = [];
    const innerPoints: Vec2[] = [];
    for (let k = first; k <= last + 1; k++) {
      outerPoints.push(ring[k % n]!);
      innerPoints.push(inner[k % n]!);
    }
    const sidewalk = [...outerPoints, ...innerPoints.reverse()];
    if (Math.abs(signedArea(sidewalk)) > 0.5) sidewalks.push(sidewalk);
  }
  return { road: inner, sidewalks };
}

/**
 * Width of a street from its area and outline: the width of the rectangle with the same area and perimeter
 * (exact for a straight piece of street, a good guess for a bent one).
 */
export function streetWidth(area: number, perimeter: number): number {
  const discriminant = perimeter * perimeter - 16 * area;
  return discriminant >= 0 ? (perimeter - Math.sqrt(discriminant)) / 4 : (2 * area) / perimeter;
}

/** Runs of consecutive outer edges as [first, last] edge indices (last may pass n, meaning it wraps). */
function outerRuns(outer: readonly boolean[]): Array<[number, number]> {
  const n = outer.length;
  if (outer.every(Boolean)) {
    // All around (e.g. a turning circle): two halves, so each sidewalk is a simple strip
    const half = Math.floor(n / 2);
    return [
      [0, half - 1],
      [half, n - 1],
    ];
  }
  // Start right after an edge without sidewalk, so no run is cut in two
  const start = outer.findIndex((isOuter, i) => !isOuter && outer[(i + 1) % n]) + 1;
  const runs: Array<[number, number]> = [];
  let runStart: number | null = null;
  for (let k = start; k < start + n; k++) {
    if (outer[k % n]) {
      if (runStart === null) runStart = k;
    } else if (runStart !== null) {
      runs.push([runStart, k - 1]);
      runStart = null;
    }
  }
  if (runStart !== null) runs.push([runStart, start + n - 1]);
  return runs;
}

/** The edge lies on the border of the loaded square (the street goes on there). */
function onBoxEdge(a: Vec2, b: Vec2, radius: number): boolean {
  const near = (value: number, target: number) => Math.abs(value - target) < 0.01;
  return (
    (near(a.x, radius) && near(b.x, radius)) ||
    (near(a.x, -radius) && near(b.x, -radius)) ||
    (near(a.y, radius) && near(b.y, radius)) ||
    (near(a.y, -radius) && near(b.y, -radius))
  );
}

/** The edge a–b lies on the outline of `other` (two pieces of street meet there). */
function sharesEdge(a: Vec2, b: Vec2, other: readonly Vec2[]): boolean {
  if (length(sub(b, a)) < 0.05) return true;
  const middle = scale(add(a, b), 0.5);
  const tolerance = 0.3;
  const near = (p: Vec2) =>
    other.some((q, i) => projectOnSegment(p, q, other[(i + 1) % other.length]!).distance < tolerance);
  return near(middle) && near(a) && near(b);
}

function selfIntersects(ring: readonly Vec2[]): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a1 = ring[i]!;
    const a2 = ring[(i + 1) % n]!;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const b1 = ring[j]!;
      const b2 = ring[(j + 1) % n]!;
      const d1 = orientation(b1, b2, a1);
      const d2 = orientation(b1, b2, a2);
      const d3 = orientation(a1, a2, b1);
      const d4 = orientation(a1, a2, b2);
      if (d1 * d2 < 0 && d3 * d4 < 0) return true;
    }
  }
  return false;
}

/**
 * Side of c against the line a–b: 1 left, -1 right, 0 on it. Points within rounding noise of the line count as
 * on it: the cut to a hole runs there and back along one line, and its offset corners lie on that line.
 */
const orientation = (a: Vec2, b: Vec2, c: Vec2) => {
  const twice = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return Math.abs(twice) < 1e-6 ? 0 : Math.sign(twice);
};

// ------------------------------------------------------------------ commands

/** Replaces the surroundings loaded before (areas drawn by hand stay); new ones lie below the garden. */
export function setSurroundings(
  project: Project,
  areas: readonly SiteArea[],
  missing: Pick<SurroundingsData, 'buildingsMissing' | 'landUseMissing'> = {},
): ProjectEditCommand {
  // What could not be loaded this time stays as it was loaded before
  const stays = (area: SiteArea) => (area.kind === 'neighbour' ? missing.buildingsMissing : missing.landUseMissing) === true;
  const before = project.site.areas.filter((area) => area.cadastre && stays(area));
  const byHand = project.site.areas.filter((area) => !area.cadastre);
  // Streets lie below the houses, so they come first
  const loaded = missing.landUseMissing ? [...before, ...areas] : [...areas, ...before];
  const label = project.site.areas.some((area) => area.cadastre) ? 'Umgebung neu laden' : 'Umgebung laden';
  const site = { ...project.site, areas: [...loaded, ...byHand] };
  return new ProjectEditCommand(label, { floors: project.floors, site: project.site }, { floors: project.floors, site });
}

/** Removes the loaded surroundings; areas drawn by hand stay. */
export function removeSurroundings(project: Project): ProjectEditCommand {
  const site = { ...project.site, areas: project.site.areas.filter((area) => !area.cadastre) };
  return new ProjectEditCommand('Umgebung entfernen', { floors: project.floors, site: project.site }, { floors: project.floors, site });
}

