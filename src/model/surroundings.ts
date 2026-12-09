import { clipToHalfPlane, lineIntersection, pointInPolygon, polygonCentroid, polygonPerimeter, projectOnSegment, signedArea } from '../utils/geometry';
import { formatMeters, formatMetersRough } from '../utils/format';
import type { Utm } from '../utils/utm';
import { type Vec2, distance, length, normalize, perp, scale, add, sub } from '../utils/vec2';
import { createId } from './ids';
import { mainParcel, utmToPlan } from './parcels';
import { ProjectEditCommand } from './projectCommands';
import { NEIGHBOUR_HEIGHT, type Project, type SiteArea, type SiteAreaKind } from './types';

/**
 * The surroundings of the plot (format 9): neighbouring houses as plain blocks and the streets with their
 * sidewalks, made from the land registry. They are ordinary site areas marked `cadastre`, so they can be
 * selected, changed and deleted like garden areas, and loading the surroundings again replaces them.
 */

/** A building from the land registry: outline (UTM 32N, m) and what is known about it. */
export interface BuildingData {
  readonly ring: readonly Utm[];
  /** Function, e.g. "Wohnhaus", "Garage". */
  readonly function?: string;
  /** Number of storeys above ground, if the registry knows it. */
  readonly storeys?: number;
  /** Address, e.g. "Musterweg 3". */
  readonly address?: string;
}

/** A piece of land use from the land registry, e.g. "Straßenverkehr" with the street's name. */
export interface LandUseData {
  readonly ring: readonly Utm[];
  /** Kind of use ("nutzart"), e.g. "Straßenverkehr", "Weg", "Platz", "Wohnbaufläche". */
  readonly use: string;
  readonly name?: string;
}

export interface SurroundingsData {
  readonly buildings: readonly BuildingData[];
  readonly landUse: readonly LandUseData[];
}

/** Height of one storey of a neighbouring house, plus a bit for the base and the roof edge (cm). */
const STOREY_HEIGHT = 300;
const BASE_AND_EAVES = 50;
const SMALL_BUILDING = /garage|carport|schuppen|gartenhaus|nebengebäude|überdachung|gewächshaus|stall|hütte/i;
const SMALL_HEIGHT = 280;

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
    areas.push({
      id: createId('site'),
      kind: 'neighbour',
      polygon,
      height: buildingHeight(building),
      ...(label ? { label } : {}),
      cadastre: true,
      ...(building.storeys ? { storeys: building.storeys } : {}),
      heightFrom: building.storeys ? 'storeys' : 'guess',
    });
  }

  const streets = data.landUse
    .filter((use) => STREET_USE.test(use.use))
    .map((use) => ({ name: use.name, ring: cleanRing(clipToBox(use.ring.map(local), radius)) }))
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
    const ring = cleanRing(clipToBox(use.ring.map(local), radius));
    if (ring.length >= 3 && Math.abs(signedArea(ring)) > 1) push('paving', ring, use.name ?? use.use);
  }
  // Streets first: areas drawn later lie on top (paths and drives reach onto the street)
  const order: Partial<Record<SiteAreaKind, number>> = { road: 0, sidewalk: 1, paving: 2, neighbour: 3 };
  return areas.sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9));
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
  const width = streetWidth(area, polygonPerimeter(ring));
  if (n < 3 || width < MIN_STREET_WIDTH) return whole;
  const sidewalkWidth = Math.min(Math.max(width * 0.2, SIDEWALK_RANGE[0]), SIDEWALK_RANGE[1]);

  const outer = ring.map((a, i) => {
    const b = ring[(i + 1) % n]!;
    return !continues(a, b) && !others.some((other) => sharesEdge(a, b, other));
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

const orientation = (a: Vec2, b: Vec2, c: Vec2) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));

// ------------------------------------------------------------------ commands

/** Replaces the surroundings loaded before (areas drawn by hand stay); new ones lie below the garden. */
export function setSurroundings(project: Project, areas: readonly SiteArea[]): ProjectEditCommand {
  const kept = project.site.areas.filter((area) => !area.cadastre);
  const label = project.site.areas.some((area) => area.cadastre) ? 'Umgebung neu laden' : 'Umgebung laden';
  const site = { ...project.site, areas: [...areas, ...kept] };
  return new ProjectEditCommand(label, { floors: project.floors, site: project.site }, { floors: project.floors, site });
}

/** Removes the loaded surroundings; areas drawn by hand stay. */
export function removeSurroundings(project: Project): ProjectEditCommand {
  const site = { ...project.site, areas: project.site.areas.filter((area) => !area.cadastre) };
  return new ProjectEditCommand('Umgebung entfernen', { floors: project.floors, site: project.site }, { floors: project.floors, site });
}
