import { readLibrary } from '../catalog/designLibrary';
import { readIndirect, readCove } from '../catalog/accents';
import { isUpper, readDesign } from '../catalog/design';
import { UNKNOWN_ITEM, findCatalogItem } from '../catalog/catalog';
import { hasLabel } from '../catalog/items/exterior';
import { isPlaceholderId } from '../catalog/items/placeholder';
import { isHexColor, objectItem } from '../catalog/objectItem';
import { CUSTOM_STAIR_ID, normalizeStairConfig, stairConfigWithScale } from '../catalog/stairs';
import { doorSides, isDoorFinish, isDoorStyle, isFrameColor } from '../catalog/doors';
import { createId } from '../model/ids';
import { DEFAULT_FLOOR_HEIGHT, createFloor } from '../model/factory';
import { detectRooms, reconcileRooms } from '../model/rooms';
import { refitRoofElements } from '../model/roofElements';
import { fitCornerWindows } from '../model/cornerWindows';
import { readControls } from '../model/switches';
import { reversedPanels } from '../model/wallPanels';
import { type NeighbourRoof, roofTop } from '../model/neighbourRoof';
import { DEFAULT_SOLAR } from '../model/solar';
import {
  GUTTER_COLORS,
  type GutterColor,
  MODEL_VERSION,
  STAIR_RAILING_STYLES,
  type StairConfig,
  type StairRailingStyle,
  type Floor,
  type GeoReference,
  type Opening,
  type OpenSides,
  type Parcel,
  type PlacedObject,
  type Project,
  type AnnexRoof,
  type Roof,
  type RoofSolar,
  type Room,
  type Site,
  type NeighbourHeightSource,
  type SiteArea,
  type SiteAreaKind,
  MAX_TERRAIN_CELLS,
  TERRAIN_HEIGHT_RANGE,
  type Terrain,
  type TerrainGrid,
  type Vec2,
  type Wall,
  type WallPanel,
  type WindowShade,
} from '../model/types';

/** JSON (de)serialization of the project including the format version. */
export function serializeProject(project: Project): string {
  return JSON.stringify({ format: 'hausplaner', ...project, version: MODEL_VERSION }, null, 2);
}

export class ProjectFormatError extends Error {}

/** A loaded project plus notes about things that had to be fixed or skipped (shown to the user). */
export interface ParsedProject {
  readonly project: Project;
  readonly warnings: readonly string[];
}

type Json = Record<string, unknown>;
type Migration = (data: Json) => Json;

/** migrations[n] upgrades a file from version n to n + 1. */
const migrations: Record<number, Migration> = {
  // Version 2 (Phase 7) adds the garden; floors, stairs and roofs need no conversion.
  1: (data) => ({ ...data, site: isObject(data.site) ? data.site : { areas: [] } }),
  // Version 3 adds door designs and finishes; doors without them are shown automatically as before.
  2: (data) => data,
  // Version 4 adds the railing of stairs; stairs without one keep their look (no railing).
  3: (data) => data,
  // Version 5 adds the garage door ("garage" door design); older doors keep their design.
  4: (data) => data,
  // Version 6 adds offline/online projects and the real plot (site.geo, site.parcels).
  // Older plans become offline projects, so they behave exactly as before.
  5: (data) => ({ ...data, mode: 'offline' }),
  // Version 7 adds mirrored furniture, placeholders (label, color), stairs made to measure (stair) and turned
  // roofs (roof.angle). All of them are optional, so older plans look exactly as before.
  6: (data) => data,
  // Version 8 adds terrace, sliding and lift-and-slide doors and frame colors inside and outside (frameInside,
  // frameOutside). Both are optional: older plans keep white frames and their door designs.
  7: (data) => data,
  // Version 9 adds the surroundings: streets, sidewalks and neighbouring houses as kinds of site areas, with an
  // optional height, label and cadastre mark. Older plans have none of them and look exactly as before.
  8: (data) => data,
  // Version 10 adds solar modules on roofs (roof.solar). Optional: older plans have none.
  9: (data) => data,
  // Version 11 adds to neighbouring houses from the land registry their storeys and how their height was
  // estimated (storeys, heightFrom). Optional: older plans show the height as before.
  10: (data) => data,
  // Version 12 adds the terrain (site.terrain: height points of a slope). Optional: older plans keep flat ground.
  11: (data) => data,
  // Version 13 adds an imported terrain model (site.terrain.grid, site.terrain.datum). Optional: older plans
  // keep their height points.
  12: (data) => data,
  // Version 14 adds racks for solar modules on flat roofs (roof.solar.mount). Optional: older plans keep their
  // modules lying flat.
  13: (data) => data,
  // Version 15 adds own roofs for single-storey parts next to a higher house (floor.annexRoofs). Optional:
  // older plans keep the plain flat roofs over those parts.
  14: (data) => data,
  // Version 16 adds open shelves without side panels (object.openSides). Optional: older plans keep both panels.
  15: (data) => data,
  // Version 17 stores whether a folding table is folded (object.folded). The folded table used to be an item
  // of its own ("wall-table-folded"): it becomes the one folding table, folded.
  16: (data) => ({
    ...data,
    floors: Array.isArray(data.floors)
      ? data.floors.map((floor: unknown) =>
          isObject(floor) && Array.isArray(floor.objects)
            ? {
                ...floor,
                objects: floor.objects.map((object: unknown) =>
                  isObject(object) && object.catalogId === 'wall-table-folded' ? { ...object, catalogId: 'wall-table', folded: true } : object,
                ),
              }
            : floor,
        )
      : data.floors,
  }),
  // Version 18 adds optional finishes to placed furniture.
  17: (data) => data,
  // The compact kitchen and separate wall cabinets both used body in v18.
  18: (data) => ({
    ...data,
    floors: Array.isArray(data.floors)
      ? data.floors.map((floor) => {
          if (!isObject(floor) || !Array.isArray(floor.objects)) return floor;
          const objects = floor.objects.map((o: unknown) => {
            if (!isObject(o) || typeof o.catalogId !== 'string' || !isObject(o.design) || !o.design.body || o.design.upper) return o;
            if (o.catalogId !== 'kitchen-row' && !isUpper(findCatalogItem(o.catalogId))) return o;
            return { ...o, design: { ...o.design, upper: o.design.body } };
          });
          return { ...floor, objects };
        })
      : data.floors,
  }),
  // Version 20 adds attic floors: the knee wall and open rooms of a pitched roof (roof.knee, roof.open), roof
  // windows and dormers (objects) and the attic ladder that folds (object.folded). Optional: older plans keep
  // their roof on top of full-height walls; an attic ladder in them stays unfolded, as it was drawn.
  19: (data) => data,
  // Version 21 adds the real roofs of neighbouring houses (roof, heightFrom "measured"). Optional: older plans
  // keep their plain blocks until the surroundings are loaded again.
  20: (data) => data,
  // Version 22 adds decoration by room (room.decor) and by piece of furniture (object.decor). Optional: older
  // plans are not decorated; until then it was a single switch of the browser (see ui/preferences.ts).
  21: (data) => data,
  // Version 23 adds what modern houses have: open passages (door design "passage"), panels on walls (wall.panels),
  // sun protection, corner windows and fixed lower panes (opening.shade, corner, fixedBelow), hip roofs and gutters
  // (roof.kind "hip", roof.gutter), balconies, roof terraces and voids (objects with a railing) and cellars (floors
  // below ±0). All of it is optional: older plans look as before.
  22: (data) => data,
  // Version 24 lets stairs have a design too: treads, risers with the sides, and steel. Optional: older plans keep
  // the original look; a design on a stair had no effect before and was dropped when a file was read.
  23: (data) => data,
  // Version 25 brings switches, sockets and controls as catalog items, and what the keys of a switch operate
  // (object.controls). Optional: older plans look as before.
  24: (data) => data,
};

/** Reads a project file. Throws ProjectFormatError with a German message if the file is unusable. */
export function parseProject(json: string): Project {
  return parseProjectWithReport(json).project;
}

/**
 * Reads a project file and reports what had to be repaired. Files written by hand or by an AI
 * (see docs/PLAN-FORMAT.md) are accepted as far as possible: missing ids are created, unusable entries
 * skipped with a note, and only a file without any usable floor is rejected.
 */
export function parseProjectWithReport(json: string): ParsedProject {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (error) {
    const detail = error instanceof Error ? ` (${error.message})` : '';
    throw new ProjectFormatError(`Die Datei ist kein gültiges JSON${detail}.`);
  }
  return readProjectData(data);
}

/** Like parseProjectWithReport, for data that is already parsed. */
export function readProjectData(data: unknown): ParsedProject {
  if (!isObject(data)) throw new ProjectFormatError('Unbekanntes Dateiformat: erwartet wird ein JSON-Objekt mit „floors“.');
  const warnings: string[] = [];

  let record = data;
  const rawVersion = typeof record.version === 'string' ? Number(record.version) : record.version;
  let version: number;
  if (typeof rawVersion === 'number' && Number.isInteger(rawVersion) && rawVersion >= 1) {
    version = rawVersion;
  } else {
    // Files written by hand often forget the version: read them as the current format
    version = MODEL_VERSION;
    warnings.push(`Keine Formatversion angegeben – gelesen als Version ${MODEL_VERSION}.`);
  }
  if (version > MODEL_VERSION) {
    throw new ProjectFormatError(`Die Datei stammt aus einer neueren Programmversion (Format ${version}). Bitte die App aktualisieren.`);
  }
  while (version < MODEL_VERSION) {
    const migrate = migrations[version];
    if (!migrate) throw new ProjectFormatError(`Dateiformat ${version} wird nicht unterstützt.`);
    record = migrate(record);
    version += 1;
  }
  if (!Array.isArray(record.floors) || record.floors.length === 0) {
    throw new ProjectFormatError('Die Datei enthält keine Stockwerke („floors“ fehlt oder ist leer).');
  }
  const ids = new Set<string>();
  const floors: Floor[] = [];
  record.floors.forEach((value, index) => {
    const below = floors[floors.length - 1];
    // A cellar without a height lies below the ground floor, not on the ground
    const cellar = index === 0 && isObject(value) && /^(keller|kellergeschoss|untergeschoss|kg|ug)$/i.test(str(value.name, '').trim()) && (record.floors as unknown[]).length > 1;
    const start = cellar ? -size(value.height, DEFAULT_FLOOR_HEIGHT) : 0;
    floors.push(readFloor(value, index, below ? below.elevation + below.height : start, ids, warnings));
  });
  const designs = readLibrary(record.designs);
  return {
    project: {
      ...(designs ? { designs } : {}),
      version: MODEL_VERSION,
      id: str(record.id, 'project_imported'),
      name: str(record.name, 'Projekt'),
      floors,
      materials: Array.isArray(record.materials) ? (record.materials as Project['materials']) : [],
      site: readSite(record.site, ids, warnings),
      mode: record.mode === 'online' ? 'online' : 'offline',
    },
    warnings,
  };
}

// ------------------------------------------------------------ validation helpers

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const num = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
/** Positive number or the fallback (sizes). */
const size = (value: unknown, fallback: number): number => {
  const n = num(value, fallback);
  return n > 0 ? n : fallback;
};
const str = (value: unknown, fallback: string): string => (typeof value === 'string' ? value : fallback);
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);

/** The stored id if it is a new one, otherwise a fresh id (ids must be unique in the whole project). */
function uniqueId(value: unknown, prefix: string, ids: Set<string>): string {
  const id = typeof value === 'string' && value.length > 0 && !ids.has(value) ? value : createId(prefix);
  ids.add(id);
  return id;
}

/** A point as {"x": …, "y": …} (also accepted: [x, y]). */
function point(value: unknown, where: string): Vec2 {
  if (Array.isArray(value) && value.length >= 2 && isFiniteNumber(value[0]) && isFiniteNumber(value[1])) {
    return { x: value[0], y: value[1] };
  }
  if (!isObject(value) || !isFiniteNumber(value.x) || !isFiniteNumber(value.y)) {
    throw new ProjectFormatError(`${where}: ungültiger Punkt (erwartet {"x": Zahl, "y": Zahl} in cm).`);
  }
  return { x: value.x, y: value.y };
}

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function readFloor(value: unknown, index: number, stackedElevation: number, ids: Set<string>, warnings: string[]): Floor {
  const where = `Stockwerk ${index + 1}`;
  if (!isObject(value)) throw new ProjectFormatError(`${where}: kein gültiges Stockwerk.`);
  const base = createFloor(`Geschoss ${index + 1}`);
  const height = size(value.height, base.height);

  // Walls: the ids as written in the file, so openings can refer to them even if an id had to be replaced
  const wallIdsInFile = new Map<string, string>();
  let shortWalls = 0;
  const writtenWalls: Wall[] = list(value.walls).flatMap((wall, i) => {
    const start = point(wall.start, `${where}, Wand ${i + 1}, start`);
    const end = point(wall.end, `${where}, Wand ${i + 1}, end`);
    if (Math.hypot(end.x - start.x, end.y - start.y) < 1) {
      shortWalls++;
      return [];
    }
    const id = uniqueId(wall.id, 'wall', ids);
    if (typeof wall.id === 'string' && !wallIdsInFile.has(wall.id)) wallIdsInFile.set(wall.id, id);
    return [
      {
        id,
        start,
        end,
        thickness: size(wall.thickness, 24),
        height: size(wall.height, 250),
        ...(typeof wall.materialLeftId === 'string' ? { materialLeftId: wall.materialLeftId } : {}),
        ...(typeof wall.materialRightId === 'string' ? { materialRightId: wall.materialRightId } : {}),
        ...wallPanels(wall.panels),
      },
    ];
  });
  if (shortWalls > 0) warnings.push(`${where}: ${shortWalls} Wand/Wände ohne Länge übersprungen.`);
  // A wall written twice (same two end points) is kept once: the copy's doors and windows move onto it
  const duplicates = duplicateWalls(writtenWalls);
  const redirects = new Map(duplicates.map((duplicate) => [duplicate.copy.id, duplicate]));
  const merged = new Map(duplicates.map((duplicate) => [duplicate.kept.id, duplicate]));
  const walls: Wall[] = writtenWalls.flatMap((wall) => {
    if (redirects.has(wall.id)) return [];
    const copies = duplicates.filter((duplicate) => duplicate.kept.id === wall.id);
    if (!merged.has(wall.id)) return [wall];
    // The thicker and higher of the two; materials of the copy fill in what the wall lacks
    let result: Wall = wall;
    for (const { copy, reversed } of copies) {
      const left = reversed ? copy.materialRightId : copy.materialLeftId;
      const right = reversed ? copy.materialLeftId : copy.materialRightId;
      result = {
        ...result,
        thickness: Math.max(result.thickness, copy.thickness),
        height: Math.max(result.height, copy.height),
        ...(result.materialLeftId === undefined && left !== undefined ? { materialLeftId: left } : {}),
        ...(result.materialRightId === undefined && right !== undefined ? { materialRightId: right } : {}),
        ...(!result.panels && copy.panels ? { panels: reversed ? reversedPanels(copy) : copy.panels } : {}),
      };
    }
    return [result];
  });
  // Ids as written, so an opening on a removed copy is measured along the copy's own direction
  const fileWallIds = new Map(wallIdsInFile);
  for (const [fileId, id] of wallIdsInFile) {
    const duplicate = redirects.get(id);
    if (duplicate) wallIdsInFile.set(fileId, duplicate.kept.id);
  }
  if (duplicates.length > 0) {
    warnings.push(
      `${where}: ${duplicates.length} doppelt eingetragene Wand/Wände zusammengefasst ` +
        `(${duplicates.slice(0, 3).map(({ kept, copy }) => `„${copy.id}“ in „${kept.id}“`).join(', ')}${duplicates.length > 3 ? ' …' : ''}).`,
    );
  }

  const wallById = new Map(walls.map((wall) => [wall.id, wall]));
  let orphans = 0;
  let moved = 0;
  const openings: Opening[] = list(value.openings).flatMap((opening) => {
    const wallId = typeof opening.wallId === 'string' ? wallIdsInFile.get(opening.wallId) : undefined;
    const wall = wallId ? wallById.get(wallId) : undefined;
    if (!wall) {
      orphans++;
      return [];
    }
    const window = opening.kind === 'window';
    const width = size(opening.width, window ? 126 : 88.5);
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    // On a copy that runs the other way: measured from the other end, and the door keeps its real side
    const writtenId = typeof opening.wallId === 'string' ? fileWallIds.get(opening.wallId) : undefined;
    const reversed = writtenId !== undefined && redirects.get(writtenId)?.reversed === true;
    const garage = opening.doorStyle === 'garage';
    const swingFlipped = (opening.swingFlipped === true) !== (reversed && !window && !garage);
    const hingeFlipped = (opening.hingeFlipped === true) !== (reversed && !window);
    let offset = num(opening.offset, length / 2);
    if (reversed && typeof opening.offset === 'number') offset = length - offset;
    // Center beyond the wall's ends: put it back onto the wall
    if (offset < 0 || offset > length) {
      offset = Math.min(Math.max(offset, Math.min(width / 2, length / 2)), Math.max(length - width / 2, length / 2));
      moved++;
    }
    return [
      {
        id: uniqueId(opening.id, window ? 'window' : 'door', ids),
        wallId: wall.id,
        kind: window ? 'window' : 'door',
        offset,
        width,
        height: size(opening.height, window ? 138.5 : 201),
        sillHeight: Math.max(0, num(opening.sillHeight, window ? 90 : 0)),
        ...(swingFlipped ? { swingFlipped: true } : {}),
        ...(hingeFlipped ? { hingeFlipped: true } : {}),
        ...(isDoorStyle(opening.doorStyle) ? { doorStyle: opening.doorStyle } : {}),
        ...(isDoorFinish(opening.doorFinish) ? { doorFinish: opening.doorFinish } : {}),
        ...(window && (opening.windowMode === 'fixed' || opening.windowMode === 'left' || opening.windowMode === 'right' || opening.windowMode === 'openable')
          ? { windowMode: opening.windowMode } : {}),
        ...(isFrameColor(opening.frameInside) ? { frameInside: opening.frameInside } : {}),
        ...(isFrameColor(opening.frameOutside) ? { frameOutside: opening.frameOutside } : {}),
        ...readShade(opening.shade),
        ...(window && (opening.corner === 'start' || opening.corner === 'end') ? { corner: opening.corner } : {}),
        ...(window && isFiniteNumber(opening.fixedBelow) && opening.fixedBelow > 0 ? { fixedBelow: opening.fixedBelow } : {}),
      },
    ];
  });
  if (orphans > 0) warnings.push(`${where}: ${orphans} Tür(en)/Fenster ohne passende Wand („wallId“) übersprungen.`);
  if (moved > 0) warnings.push(`${where}: ${moved} Tür(en)/Fenster lagen neben der Wand und wurden auf die Wand gesetzt.`);

  const storedRooms: Room[] = list(value.rooms).flatMap((room, i) => {
    const cove = readCove(room.cove);
    const polygon = Array.isArray(room.polygon) ? room.polygon.map((p, k) => point(p, `${where}, Raum ${i + 1}, Punkt ${k + 1}`)) : [];
    if (polygon.length < 3) return [];
    return [
      {
        id: uniqueId(room.id, 'room', ids),
        ...(cove ? { cove } : {}),
        name: str(room.name, `Raum ${i + 1}`),
        polygon,
        ...(typeof room.floorMaterialId === 'string' ? { floorMaterialId: room.floorMaterialId } : {}),
        ...(typeof room.ceilingMaterialId === 'string' ? { ceilingMaterialId: room.ceilingMaterialId } : {}),
        ...(room.decor === true ? { decor: true } : {}),
      },
    ];
  });

  const unknown = new Set<string>();
  const stretched: string[] = [];
  const objects = list(value.objects).flatMap((object, i) => readObject(object, i, height, ids, unknown, stretched));
  if (unknown.size > 0) {
    warnings.push(`${where}: unbekannte Möbel-IDs (${[...unknown].slice(0, 5).join(', ')}${unknown.size > 5 ? ' …' : ''}) werden als graue Kästen gezeigt.`);
  }

  if (stretched.length > 0) {
    warnings.push(
      `${where}: Treppe nach Maß ${stretched.map((id) => `„${id}“`).join(', ')} war über „scale“ gestreckt. ` +
        'Die Größe steht jetzt in den Treppenmaßen („stair“), „scale“ x und y sind wieder 1.',
    );
  }

  // Rooms are detected again so they always match the walls; names are kept.
  const rooms = reconcileRooms(storedRooms, detectRooms(walls));
  // A sectional door always runs up under the garage ceiling. One that would run out into the open
  // (swingFlipped on a wall with a room on one side only) is turned round: tools copy swingFlipped from
  // ordinary doors, where it means something else.
  const outwardGarageDoors = new Set(
    openings
      .filter((opening) => {
        if (opening.doorStyle !== 'garage' || !opening.swingFlipped) return false;
        const wall = wallById.get(opening.wallId);
        const sides = wall ? doorSides(wall, opening, rooms) : { left: false, right: false };
        return sides.left !== sides.right;
      })
      .map((opening) => opening.id),
  );
  if (outwardGarageDoors.size > 0) {
    warnings.push(
      `${where}: Garagentor ${[...outwardGarageDoors].map((id) => `„${id}“`).join(', ')} wäre nach außen gefahren ` +
        '(„swingFlipped“ war gesetzt) und fährt jetzt in die Garage.',
    );
  }
  const fixedOpenings = outwardGarageDoors.size === 0 ? openings : openings.map((opening) => {
    if (!outwardGarageDoors.has(opening.id)) return opening;
    const { swingFlipped: _outward, ...rest } = opening;
    return rest;
  });

  const floor: Floor = {
    id: uniqueId(value.id, 'floor', ids),
    name: str(value.name, base.name),
    elevation: num(value.elevation, stackedElevation),
    height,
    walls,
    openings: fitCornerWindows(walls, fixedOpenings),
    rooms,
    objects,
    ...(isObject(value.roof) ? { roof: readRoof(value.roof) } : {}),
    ...readAnnexRoofs(value.annexRoofs),
  };
  // Roof windows and dormers written by hand or by an assistant are moved to where they can be built
  return refitRoofElements(floor, floor);
}

/** A hip roof only covers the whole house. Own roofs of single-storey parts (format 15): a roof with a point inside its part; unusable ones are left out. */
function readAnnexRoofs(value: unknown): { annexRoofs?: AnnexRoof[] } {
  if (!Array.isArray(value)) return {};
  const roofs = value.flatMap((entry): AnnexRoof[] =>
    isObject(entry) && isPoint(entry.at) ? [{ ...withoutAttic(readRoof(entry)), ...(entry.kind === 'hip' ? { kind: 'gable' as const } : {}), at: toPoint(entry.at) }] : [],
  );
  return roofs.length > 0 ? { annexRoofs: roofs } : {};
}

/** Only the top floor's roof comes down into the rooms (format 20). */
function withoutAttic({ knee: _knee, open: _open, ...roof }: Roof): Roof {
  return roof;
}

/** End points closer than this (cm) count as the same point when looking for walls written twice. */
const DUPLICATE_TOLERANCE = 1;

interface DuplicateWall {
  readonly kept: Wall;
  readonly copy: Wall;
  /** The copy runs from the kept wall's end to its start. */
  readonly reversed: boolean;
}

/** Walls with the same two end points (written twice by mistake); the first one is kept. */
function duplicateWalls(walls: readonly Wall[]): DuplicateWall[] {
  const near = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y) <= DUPLICATE_TOLERANCE;
  const result: DuplicateWall[] = [];
  const copies = new Set<string>();
  walls.forEach((kept, i) => {
    if (copies.has(kept.id)) return;
    for (const copy of walls.slice(i + 1)) {
      if (copies.has(copy.id)) continue;
      const same = near(kept.start, copy.start) && near(kept.end, copy.end);
      const reversed = near(kept.start, copy.end) && near(kept.end, copy.start);
      if (!same && !reversed) continue;
      copies.add(copy.id);
      result.push({ kept, copy, reversed: !same });
    }
  });
  return result;
}

/** Highest knee wall (cm); more than the walls of the storey has no effect. */
const MAX_KNEE = 400;
const ROOF_KINDS: readonly Roof['kind'][] = ['gable', 'shed', 'flat', 'hip'];
const SITE_KINDS: readonly SiteAreaKind[] = ['lawn', 'terrace', 'paving', 'gravel', 'bed', 'water', 'road', 'sidewalk', 'neighbour'];
/** Height of a neighbouring house (cm): from a garden shed to a high-rise. */
const NEIGHBOUR_HEIGHT_RANGE = [100, 10000] as const;
const HEIGHT_SOURCES: readonly NeighbourHeightSource[] = ['storeys', 'guess', 'measured'];

/** Roller shutter or blind of a window (format 23). */
function readShade(value: unknown): { shade?: WindowShade } {
  if (!isObject(value) || (value.kind !== 'shutter' && value.kind !== 'raffstore')) return {};
  const closed = Math.round(Math.min(Math.max(num(value.closed, 0), 0), 100));
  return { shade: { kind: value.kind, closed, ...(isFrameColor(value.color) ? { color: value.color } : {}) } };
}

/** Panels of a wall (format 23); entries without a surface or without an area are left out. */
function wallPanels(value: unknown): { panels?: readonly WallPanel[] } {
  if (!Array.isArray(value)) return {};
  const panels = value.flatMap((entry): WallPanel[] => {
    const panel = (entry ?? {}) as Json;
    if (typeof panel.materialId !== 'string') return [];
    const [bottom, top] = [Math.max(0, num(panel.bottom, 0)), num(panel.top, 120)];
    const from = typeof panel.from === 'number' && Number.isFinite(panel.from) ? Math.max(0, panel.from) : undefined;
    const to = typeof panel.to === 'number' && Number.isFinite(panel.to) ? panel.to : undefined;
    if (top - bottom < 0.5 || (to !== undefined && to - (from ?? 0) < 0.5)) return [];
    return [{ side: panel.side === 'right' ? 'right' : 'left', materialId: panel.materialId, bottom, top, ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}) }];
  });
  return panels.length > 0 ? { panels } : {};
}

function readRoof(value: Json): Roof {
  const kind = ROOF_KINDS.includes(value.kind as Roof['kind']) ? (value.kind as Roof['kind']) : 'gable';
  // Only these roofs can come down into the rooms
  const sloped = kind === 'gable' || kind === 'shed';
  return {
    kind,
    pitch: Math.min(Math.max(num(value.pitch, 35), 0), 60),
    overhang: Math.min(Math.max(num(value.overhang, 40), 0), 150),
    ridge: value.ridge === 'y' ? 'y' : 'x',
    ...(value.flipped === true ? { flipped: true } : {}),
    ...(typeof value.materialId === 'string' ? { materialId: value.materialId } : {}),
    ...(isFiniteNumber(value.angle) && normalizeAngle(value.angle) !== 0 ? { angle: normalizeAngle(value.angle) } : {}),
    ...readSolar(value.solar),
    ...(kind !== 'flat' && GUTTER_COLORS.includes(value.gutter as GutterColor) ? { gutter: value.gutter as GutterColor } : {}),
    ...(sloped && isFiniteNumber(value.knee) ? { knee: Math.min(Math.max(value.knee, 0), MAX_KNEE) } : {}),
    ...(sloped && value.open === true ? { open: true } : {}),
  };
}

/** Solar modules on a roof (format 10); missing or unusable: none. */
function readSolar(value: unknown): { solar?: RoofSolar } {
  if (!isObject(value)) return {};
  const faces = Array.isArray(value.faces) ? (['a', 'b'] as const).filter((face) => (value.faces as unknown[]).includes(face)) : [];
  if (faces.length === 0) return {};
  const module = isObject(value.module) ? value.module : {};
  const clamp = (raw: unknown, fallback: number, min: number, max: number) => Math.min(Math.max(num(raw, fallback), min), max);
  return {
    solar: {
      faces,
      module: {
        length: clamp(module.length, DEFAULT_SOLAR.module.length, 50, 300),
        width: clamp(module.width, DEFAULT_SOLAR.module.width, 50, 200),
        watts: clamp(module.watts, DEFAULT_SOLAR.module.watts, 10, 1000),
      },
      portrait: value.portrait !== false,
      margin: clamp(value.margin, DEFAULT_SOLAR.margin, 0, 200),
      ...(value.mount === 'south' || value.mount === 'eastWest' ? { mount: value.mount } : {}),
    },
  };
}

/** Angle in degrees, 0 … < 360, rounded to 1/1000°. */
const normalizeAngle = (degrees: number): number => {
  const value = Math.round((((degrees % 360) + 360) % 360) * 1000) / 1000;
  return value >= 360 ? 0 : value;
};

/** Most faces of one neighbouring roof and corners of one face: far above any real building. */
const MAX_ROOF_FACES = 400;
const MAX_ROOF_CORNERS = 200;

/** The real roof of a neighbouring house (format 21); unusable faces are left out, none left: a plain block. */
function readNeighbourRoof(value: unknown): NeighbourRoof | undefined {
  if (!Array.isArray(value)) return undefined;
  const faces = value.slice(0, MAX_ROOF_FACES).flatMap((face: unknown) => {
    if (!Array.isArray(face) || face.length < 3 || face.length > MAX_ROOF_CORNERS) return [];
    const corners = face.flatMap((p: unknown) =>
      isObject(p) && isFiniteNumber(p.x) && isFiniteNumber(p.y) && isFiniteNumber(p.z)
        ? [{ x: p.x, y: p.y, z: Math.min(Math.max(p.z, 0), NEIGHBOUR_HEIGHT_RANGE[1]) }]
        : [],
    );
    return corners.length === face.length ? [corners] : [];
  });
  return faces.length > 0 ? faces : undefined;
}

function readSite(value: unknown, ids: Set<string>, warnings: string[]): Site {
  if (!isObject(value)) return { areas: [] };
  let skipped = 0;
  const areas: SiteArea[] = list(value.areas).flatMap((area) => {
    const polygon = Array.isArray(area.polygon) ? area.polygon.flatMap((p) => (isPoint(p) ? [toPoint(p)] : [])) : [];
    if (polygon.length < 3) {
      skipped++;
      return [];
    }
    const kind = SITE_KINDS.includes(area.kind as SiteAreaKind) ? (area.kind as SiteAreaKind) : 'lawn';
    const roof = kind === 'neighbour' ? readNeighbourRoof(area.roof) : undefined;
    // With a roof its ridge gives the height
    const rawHeight = roof ? roofTop(roof) : area.height;
    const height = isFiniteNumber(rawHeight) && kind === 'neighbour'
      ? Math.round(Math.min(Math.max(rawHeight, NEIGHBOUR_HEIGHT_RANGE[0]), NEIGHBOUR_HEIGHT_RANGE[1]))
      : undefined;
    const label = typeof area.label === 'string' && area.label.trim() ? area.label.trim().slice(0, 120) : undefined;
    const storeys = kind === 'neighbour' && Number.isInteger(area.storeys) && (area.storeys as number) > 0 && (area.storeys as number) < 60
      ? (area.storeys as number)
      : undefined;
    const heightFrom = kind === 'neighbour' ? HEIGHT_SOURCES.find((source) => source === area.heightFrom) : undefined;
    return [
      {
        id: uniqueId(area.id, 'site', ids),
        kind,
        polygon,
        ...(height !== undefined ? { height } : {}),
        ...(label ? { label } : {}),
        ...(area.cadastre === true ? { cadastre: true } : {}),
        ...(storeys !== undefined ? { storeys } : {}),
        ...(heightFrom ? { heightFrom } : {}),
        ...(roof ? { roof } : {}),
      },
    ];
  });
  if (skipped > 0) warnings.push(`Garten: ${skipped} Fläche(n) mit weniger als 3 Punkten übersprungen.`);
  const geo = readGeo(value.geo);
  const parcels = readParcels(value.parcels, ids, warnings);
  const terrain = readTerrain(value.terrain, ids, warnings);
  return { areas, ...(geo ? { geo } : {}), ...(parcels.length > 0 ? { parcels } : {}), ...(terrain ? { terrain } : {}) };
}

/** Height points of the ground (format 12); points without a usable position or height are skipped. */
function readTerrain(value: unknown, ids: Set<string>, warnings: string[]): Terrain | undefined {
  if (!isObject(value)) return undefined;
  let skipped = 0;
  const points = list(value.points).flatMap((entry) => {
    if (!isPoint(entry.position) || !isFiniteNumber(entry.height)) {
      skipped++;
      return [];
    }
    const height = Math.min(Math.max(entry.height, TERRAIN_HEIGHT_RANGE[0]), TERRAIN_HEIGHT_RANGE[1]);
    return [{ id: uniqueId(entry.id, 'height', ids), position: toPoint(entry.position), height }];
  });
  if (skipped > 0) warnings.push(`Gelände: ${skipped} Höhenpunkt(e) ohne gültige Lage oder Höhe übersprungen.`);
  const grid = readTerrainGrid(value.grid, warnings);
  const datum = isFiniteNumber(value.datum) && Math.abs(value.datum) < 1_000_000 ? Math.round(value.datum) : undefined;
  if (points.length === 0 && !grid) return undefined;
  return { points, ...(grid ? { grid } : {}), ...(datum !== undefined ? { datum } : {}) };
}

/** Raster of an imported terrain model (format 13); dropped with a warning when it doesn't fit together. */
function readTerrainGrid(value: unknown, warnings: string[]): TerrainGrid | undefined {
  if (value === undefined) return undefined;
  const fail = () => {
    warnings.push('Gelände: Das eingelesene Höhenmodell war beschädigt und wurde weggelassen.');
    return undefined;
  };
  if (!isObject(value) || !isPoint(value.origin) || !isFiniteNumber(value.step) || value.step < 1 || value.step > 10_000) return fail();
  const columns = value.columns;
  const rows = value.rows;
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || (columns as number) < 1 || (rows as number) < 1) return fail();
  const cells = (columns as number) * (rows as number);
  const heights = value.heights;
  if (cells > MAX_TERRAIN_CELLS || !Array.isArray(heights) || heights.length !== cells || !heights.every(isFiniteNumber)) return fail();
  const angle = num(value.angle, 0);
  return {
    origin: toPoint(value.origin),
    angle: ((angle % 360) + 360) % 360,
    step: value.step,
    columns: columns as number,
    rows: rows as number,
    heights: heights.map((h: number) => Math.min(Math.max(h, TERRAIN_HEIGHT_RANGE[0]), TERRAIN_HEIGHT_RANGE[1])),
  };
}

/** Plausible UTM 32N coordinates (m) for Germany and its neighbours. */
const isEasting = (value: unknown): value is number => isFiniteNumber(value) && value > 0 && value < 1_000_000;
const isNorthing = (value: unknown): value is number => isFiniteNumber(value) && value > 4_000_000 && value < 7_000_000;

function readGeo(value: unknown): GeoReference | undefined {
  if (!isObject(value) || !isEasting(value.easting) || !isNorthing(value.northing)) return undefined;
  const rotation = num(value.rotation, 0);
  return { crs: 'EPSG:25832', easting: value.easting, northing: value.northing, rotation: ((rotation % 360) + 360) % 360 };
}

/** Optional text of a parcel (district, flur, number), at most 80 characters. */
const shortText = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim().slice(0, 80) : undefined;

function readParcels(value: unknown, ids: Set<string>, warnings: string[]): Parcel[] {
  let skipped = 0;
  const parcels = list(value).flatMap((parcel): Parcel[] => {
    const polygon = Array.isArray(parcel.polygon) ? parcel.polygon.flatMap((p) => (isPoint(p) ? [toPoint(p)] : [])) : [];
    if (polygon.length < 3) {
      skipped++;
      return [];
    }
    const district = shortText(parcel.district);
    const flur = shortText(parcel.flur);
    const number = shortText(parcel.number);
    const area = num(parcel.officialArea, 0);
    return [
      {
        id: uniqueId(parcel.id, 'parcel', ids),
        main: parcel.main === true,
        label: shortText(parcel.label) ?? 'Flurstück',
        ...(district ? { district } : {}),
        ...(flur ? { flur } : {}),
        ...(number ? { number } : {}),
        ...(area > 0 ? { officialArea: area } : {}),
        polygon,
      },
    ];
  });
  if (skipped > 0) warnings.push(`Grundstück: ${skipped} Flurstück(e) mit weniger als 3 Punkten übersprungen.`);
  return parcels;
}

const isPoint = (value: unknown): boolean =>
  (Array.isArray(value) && isFiniteNumber(value[0]) && isFiniteNumber(value[1])) ||
  (isObject(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y));
const toPoint = (value: unknown): Vec2 => point(value, 'Garten');

const isRailingStyle = (value: unknown): value is StairRailingStyle =>
  typeof value === 'string' && (STAIR_RAILING_STYLES as readonly string[]).includes(value);

/** Furniture: invalid entries are skipped instead of rejecting the whole file. */
/** Highest lamp brightness (300 %). */
const MAX_BRIGHTNESS = 3;

function readObject(
  value: Json,
  index: number,
  floorHeight: number,
  ids: Set<string>,
  unknown: Set<string>,
  stretched: string[],
): PlacedObject[] {
  if (typeof value.catalogId !== 'string' || !isPoint(value.position)) return [];
  const position = point(value.position, `Möbel ${index + 1}`);
  if (findCatalogItem(value.catalogId) === UNKNOWN_ITEM) unknown.add(value.catalogId);
  const custom = value.catalogId === CUSTOM_STAIR_ID;
  const scaleValue = isObject(value.scale) ? value.scale : {};
  const factor = (v: unknown, fallback = 1) => size(v, fallback);
  const configured = custom ? normalizeStairConfig(isObject(value.stair) ? (value.stair as Partial<StairConfig>) : undefined) : undefined;
  // A stair made to measure gets its size from its config: a stretch in x/y moves into the dimensions
  const stair = configured ? stairConfigWithScale(configured, factor(scaleValue.x), factor(scaleValue.y)) : undefined;
  const stretchedStair = configured !== undefined && stair !== configured;
  const placeholder = isPlaceholderId(value.catalogId);
  const label = hasLabel(value.catalogId) && typeof value.label === 'string' && value.label.trim() ? value.label.trim().slice(0, 60) : undefined;
  const color = placeholder && isHexColor(value.color) ? value.color.toLowerCase() : undefined;
  const mirrored = value.mirrored === true;
  const item = objectItem({ catalogId: value.catalogId, mirrored, ...(stair ? { stair } : {}) });
  const design = readDesign(findCatalogItem(value.catalogId), value.design);
  const indirect = readIndirect(value.catalogId, value.indirect);
  const controls = readControls(item, value.controls);
  // Stairs reach the floor above: without a stored height factor they follow the floor height
  const stairZ = item.stair ? floorHeight / item.height : 1;
  // Roof windows and dormers lie in the roof: their height follows from it
  const inRoof = item.roofElement !== undefined;
  const id = uniqueId(value.id, 'object', ids);
  if (stretchedStair) stretched.push(id);
  return [
    {
      id,
      catalogId: value.catalogId,
      position,
      elevation: inRoof ? 0 : num(value.elevation, item.elevation ?? 0),
      rotation: num(value.rotation, 0),
      scale: custom
        ? { x: 1, y: 1, z: factor(scaleValue.z, stairZ) }
        : { x: factor(scaleValue.x), y: factor(scaleValue.y), z: inRoof ? 1 : factor(scaleValue.z, stairZ) },
      ...(typeof value.brightness === 'number' && value.brightness >= 0
        ? { brightness: Math.min(value.brightness, MAX_BRIGHTNESS) }
        : {}),
      ...((item.stair ? value.railing !== 'none' : item.platform && value.railing !== 'steel') && isRailingStyle(value.railing) ? { railing: value.railing } : {}),
      ...(mirrored ? { mirrored: true } : {}),
      ...(label ? { label } : {}),
      ...(color ? { color } : {}),
      ...(stair ? { stair } : {}),
      ...(item.openSides && isOpenSides(value.openSides) ? { openSides: value.openSides } : {}),
      ...(design ? { design } : {}),
      ...(indirect ? { indirect } : {}),
      ...(item.foldable && value.folded === true ? { folded: true } : {}),
      ...(typeof value.decor === 'boolean' ? { decor: value.decor } : {}),
      ...(controls ? { controls } : {}),
    },
  ];
}

const isOpenSides = (value: unknown): value is OpenSides => value === 'left' || value === 'right' || value === 'both';
