import { boundsOf, polygonArea, polygonCentroid, pointInPolygon } from '../utils/geometry';
import type { Utm, UtmBox } from '../utils/utm';
import { add, rotate, sub } from '../utils/vec2';
import type { Command } from './commands';
import { createId } from './ids';
import { ProjectEditCommand } from './projectCommands';
import type { GeoReference, Parcel, Project, ProjectMode, Site, Vec2 } from './types';

/**
 * The real plot ("Grundstück", format 6): land parcels from the land registry (or a file) placed in the plan,
 * and the link between plan and map coordinates (site.geo). The parcels are read-only data; the user can
 * only move and turn them as a whole to fit the house, or remove them.
 */

const toRad = (degrees: number) => (degrees * Math.PI) / 180;

/** UTM 32N coordinates (m) → plan (cm). The plan's y axis points south when the rotation is 0. */
export function utmToPlan(geo: GeoReference, point: Utm): Vec2 {
  const local = { x: (point.easting - geo.easting) * 100, y: -(point.northing - geo.northing) * 100 };
  return rotate(local, toRad(geo.rotation));
}

/** Plan (cm) → UTM 32N coordinates (m). */
export function planToUtm(geo: GeoReference, point: Vec2): Utm {
  const local = rotate(point, -toRad(geo.rotation));
  return { easting: geo.easting + local.x / 100, northing: geo.northing - local.y / 100 };
}

/** Corners of a north-up map rectangle in the plan (cm): where an aerial photo of it lies under the plan. */
export function boxCorners(geo: GeoReference, box: UtmBox): { readonly nw: Vec2; readonly ne: Vec2; readonly se: Vec2; readonly sw: Vec2 } {
  return {
    nw: utmToPlan(geo, { easting: box.west, northing: box.north }),
    ne: utmToPlan(geo, { easting: box.east, northing: box.north }),
    se: utmToPlan(geo, { easting: box.east, northing: box.south }),
    sw: utmToPlan(geo, { easting: box.west, northing: box.south }),
  };
}

/** A parcel as it comes from the land registry or a file: outline in UTM 32N meters. */
export interface ParcelData {
  readonly label: string;
  readonly district?: string;
  readonly flur?: string;
  readonly number?: string;
  /** Official area (m²) if the source gives one. */
  readonly officialArea?: number;
  /** Official address(es) of the parcel ("Lagebezeichnung"), e.g. "Musterweg 7, 7a", if the source gives them. */
  readonly address?: string;
  /** Outer ring in UTM 32N (m), without repeating the first point at the end. */
  readonly ring: readonly Utm[];
}

/** Area of a found parcel (m²): the official value, otherwise computed from the outline in UTM meters. */
export function foundParcelArea(parcel: Pick<ParcelData, 'officialArea' | 'ring'>): number {
  return parcel.officialArea ?? polygonArea(parcel.ring.map((p) => ({ x: p.easting, y: p.northing })));
}

/** Centroid of a ring in UTM meters. */
export function ringCentroid(ring: readonly Utm[]): Utm {
  const c = polygonCentroid(ring.map((p) => ({ x: p.easting, y: p.northing })));
  return { easting: c.x, northing: c.y };
}

export function ringContains(ring: readonly Utm[], point: Utm): boolean {
  return pointInPolygon({ x: point.easting, y: point.northing }, ring.map((p) => ({ x: p.easting, y: p.northing })));
}

/** Middle of everything that is built (walls of all floors); null for an empty plan. */
export function houseCenter(project: Project): Vec2 | null {
  const points = project.floors.flatMap((floor) => floor.walls.flatMap((wall) => [wall.start, wall.end]));
  const bounds = boundsOf(points);
  return bounds ? { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 } : null;
}

/**
 * Places loaded parcels in the plan: north up, the own plot's middle on the house's middle (or on the plan's
 * origin for an empty plan). Returns the new site; garden areas stay as they are.
 */
export function placeParcels(project: Project, main: ParcelData, neighbours: readonly ParcelData[]): Site {
  const target = houseCenter(project) ?? { x: 0, y: 0 };
  const center = ringCentroid(main.ring);
  const geo: GeoReference = {
    crs: 'EPSG:25832',
    easting: center.easting - target.x / 100,
    northing: center.northing + target.y / 100,
    rotation: 0,
  };
  const toParcel = (data: ParcelData, isMain: boolean): Parcel => ({
    id: createId('parcel'),
    main: isMain,
    label: data.label,
    ...(data.district ? { district: data.district } : {}),
    ...(data.flur ? { flur: data.flur } : {}),
    ...(data.number ? { number: data.number } : {}),
    ...(data.officialArea && data.officialArea > 0 ? { officialArea: data.officialArea } : {}),
    polygon: data.ring.map((point) => roundPoint(utmToPlan(geo, point))),
  });
  return {
    ...project.site,
    geo,
    parcels: [toParcel(main, true), ...neighbours.map((data) => toParcel(data, false))],
  };
}

/** Millimeters are plenty for a plot boundary and keep the saved file small. */
const roundPoint = (p: Vec2): Vec2 => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });

export function mainParcel(site: Site): Parcel | undefined {
  return site.parcels?.find((parcel) => parcel.main) ?? site.parcels?.[0];
}

/** Official area if known, otherwise the area of the polygon (m²). */
export function parcelArea(parcel: Parcel): number {
  return parcel.officialArea ?? polygonArea(parcel.polygon) / 10000;
}

/** Full name for the panel and the search results, e.g. "Gemarkung Musterhausen · Flur 3 · Flurstück 123/4". */
export function parcelTitle(parcel: Pick<Parcel, 'label' | 'district' | 'flur' | 'number'>): string {
  const parts = [
    parcel.district ? `Gemarkung ${parcel.district}` : null,
    parcel.flur ? `Flur ${parcel.flur}` : null,
    parcel.number ? `Flurstück ${parcel.number}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : parcel.label;
}

// ------------------------------------------------------------------ commands

function editSite(project: Project, label: string, site: Site): ProjectEditCommand {
  return new ProjectEditCommand(label, { floors: project.floors, site: project.site }, { floors: project.floors, site });
}

/** Takes loaded parcels into the plan (replaces a plot loaded before). */
export function setPlot(project: Project, site: Site, label = 'Grundstück laden'): ProjectEditCommand {
  return editSite(project, label, site);
}

/** Removes the plot (parcels and map link); garden areas stay. */
export function removePlot(project: Project): ProjectEditCommand {
  const { geo: _geo, parcels: _parcels, ...rest } = project.site;
  return editSite(project, 'Grundstück entfernen', rest);
}

/**
 * Moves the plot by `offset` (cm) and turns it by `degrees` (clockwise) around the middle of the own plot.
 * The map link moves along, so later data (aerial photo, terrain) still lands in the right place.
 */
export function movePlot(project: Project, offset: Vec2, degrees: number, label = 'Grundstück verschieben'): ProjectEditCommand {
  const site = project.site;
  const main = mainParcel(site);
  if (!main || !site.parcels) return editSite(project, label, site);
  const center = polygonCentroid(main.polygon);
  const turn = toRad(degrees);
  const move = (p: Vec2): Vec2 => roundPoint(add(add(rotate(sub(p, center), turn), center), offset));
  const parcels = site.parcels.map((parcel) => ({ ...parcel, polygon: parcel.polygon.map(move) }));
  // The ground belongs to the plot: its height points (format 12) and terrain model (format 13) move with it
  const terrain = site.terrain
    ? {
        ...site.terrain,
        points: site.terrain.points.map((point) => ({ ...point, position: move(point.position) })),
        ...(site.terrain.grid
          ? { grid: { ...site.terrain.grid, origin: move(site.terrain.grid.origin), angle: (((site.terrain.grid.angle + degrees) % 360) + 360) % 360 } }
          : {}),
      }
    : undefined;
  let geo = site.geo;
  if (geo) {
    const rotation = (((geo.rotation + degrees) % 360) + 360) % 360;
    // plan' = R(turn)·(plan − c) + c + offset  ⇒  the origin moves by R(−rotation')·t with t = c + offset − R(turn)·c
    const t = sub(add(center, offset), rotate(center, turn));
    const w = rotate(t, -toRad(rotation));
    geo = { ...geo, easting: geo.easting - w.x / 100, northing: geo.northing + w.y / 100, rotation };
  }
  return editSite(project, label, { ...site, parcels, ...(geo ? { geo } : {}), ...(terrain ? { terrain } : {}) });
}

/** Switches a project between offline and online (an undoable step like every change). */
export function setProjectMode(project: Project, mode: ProjectMode): Command {
  const previous = project.mode;
  return {
    label: mode === 'online' ? 'Online-Modus einschalten' : 'Offline-Modus einschalten',
    apply: (current) => ({ ...current, mode }),
    revert: (current) => ({ ...current, mode: previous }),
  };
}

/** Clockwise rotation (degrees) of the plan's up direction against north, for the north arrow. */
export function northRotation(site: Site): number | null {
  return site.geo ? site.geo.rotation : null;
}
