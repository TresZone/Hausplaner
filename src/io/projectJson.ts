import { isDoorFinish, isDoorStyle } from '../catalog/doors';
import { createFloor } from '../model/factory';
import { detectRooms, reconcileRooms } from '../model/rooms';
import {
  MODEL_VERSION,
  type Floor,
  type Opening,
  type PlacedObject,
  type Project,
  type Roof,
  type Room,
  type Site,
  type SiteArea,
  type SiteAreaKind,
  type Vec2,
  type Wall,
} from '../model/types';

/** JSON (de)serialization of the project including the format version. */
export function serializeProject(project: Project): string {
  return JSON.stringify({ format: 'hausplaner', ...project, version: MODEL_VERSION }, null, 2);
}

export class ProjectFormatError extends Error {}

type Json = Record<string, unknown>;
type Migration = (data: Json) => Json;

/** migrations[n] upgrades a file from version n to n + 1. */
const migrations: Record<number, Migration> = {
  // Version 2 (Phase 7) adds the garden; floors, stairs and roofs need no conversion.
  1: (data) => ({ ...data, site: { areas: [] } }),
  // Version 3 adds door designs and finishes; doors without them are shown automatically as before.
  2: (data) => data,
};

/** Reads a project file. Throws ProjectFormatError with a German message if the file is unusable. */
export function parseProject(json: string): Project {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new ProjectFormatError('Die Datei ist kein gültiges JSON.');
  }
  if (!isObject(data)) throw new ProjectFormatError('Unbekanntes Dateiformat.');

  let record = data;
  let version = typeof record.version === 'number' ? record.version : 0;
  if (version > MODEL_VERSION) {
    throw new ProjectFormatError(`Die Datei stammt aus einer neueren Programmversion (Format ${version}).`);
  }
  while (version < MODEL_VERSION) {
    const migrate = migrations[version];
    if (!migrate) throw new ProjectFormatError(`Dateiformat ${version} wird nicht unterstützt.`);
    record = migrate(record);
    version += 1;
  }
  if (!Array.isArray(record.floors) || record.floors.length === 0) {
    throw new ProjectFormatError('Die Datei enthält keine Stockwerke.');
  }
  return {
    version: MODEL_VERSION,
    id: str(record.id, 'project_imported'),
    name: str(record.name, 'Projekt'),
    floors: record.floors.map(readFloor),
    materials: Array.isArray(record.materials) ? (record.materials as Project['materials']) : [],
    site: readSite(record.site),
  };
}

// ------------------------------------------------------------ validation helpers

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const num = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const str = (value: unknown, fallback: string): string => (typeof value === 'string' ? value : fallback);
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);

function point(value: unknown): Vec2 {
  if (!isObject(value) || typeof value.x !== 'number' || typeof value.y !== 'number') {
    throw new ProjectFormatError('Ungültiger Punkt in der Datei.');
  }
  return { x: value.x, y: value.y };
}

function readFloor(value: unknown, index: number): Floor {
  if (!isObject(value)) throw new ProjectFormatError('Ungültiges Stockwerk in der Datei.');
  const base = createFloor(`Geschoss ${index + 1}`);
  const walls: Wall[] = list(value.walls).map((wall, i) => ({
    id: str(wall.id, `wall_imported_${i}`),
    start: point(wall.start),
    end: point(wall.end),
    thickness: num(wall.thickness, 24),
    height: num(wall.height, 250),
    ...(typeof wall.materialLeftId === 'string' ? { materialLeftId: wall.materialLeftId } : {}),
    ...(typeof wall.materialRightId === 'string' ? { materialRightId: wall.materialRightId } : {}),
  }));
  const wallIds = new Set(walls.map((wall) => wall.id));
  const openings: Opening[] = list(value.openings)
    .filter((opening) => typeof opening.wallId === 'string' && wallIds.has(opening.wallId))
    .map((opening, i) => ({
      id: str(opening.id, `opening_imported_${i}`),
      wallId: opening.wallId as string,
      kind: opening.kind === 'window' ? 'window' : 'door',
      offset: num(opening.offset, 0),
      width: num(opening.width, 90),
      height: num(opening.height, 210),
      sillHeight: num(opening.sillHeight, 0),
      ...(opening.swingFlipped === true ? { swingFlipped: true } : {}),
      ...(opening.hingeFlipped === true ? { hingeFlipped: true } : {}),
      ...(isDoorStyle(opening.doorStyle) ? { doorStyle: opening.doorStyle } : {}),
      ...(isDoorFinish(opening.doorFinish) ? { doorFinish: opening.doorFinish } : {}),
    }));
  const storedRooms: Room[] = list(value.rooms).map((room, i) => ({
    id: str(room.id, `room_imported_${i}`),
    name: str(room.name, `Raum ${i + 1}`),
    polygon: Array.isArray(room.polygon) ? room.polygon.map(point) : [],
    ...(typeof room.floorMaterialId === 'string' ? { floorMaterialId: room.floorMaterialId } : {}),
    ...(typeof room.ceilingMaterialId === 'string' ? { ceilingMaterialId: room.ceilingMaterialId } : {}),
  }));
  return {
    id: str(value.id, base.id),
    name: str(value.name, base.name),
    elevation: num(value.elevation, base.elevation),
    height: num(value.height, base.height),
    walls,
    openings,
    // Rooms are detected again so they always match the walls; names are kept.
    rooms: reconcileRooms(storedRooms, detectRooms(walls)),
    objects: list(value.objects).flatMap(readObject),
    ...(isObject(value.roof) ? { roof: readRoof(value.roof) } : {}),
  };
}

const ROOF_KINDS: readonly Roof['kind'][] = ['gable', 'shed', 'flat'];
const SITE_KINDS: readonly SiteAreaKind[] = ['lawn', 'terrace', 'paving', 'gravel', 'bed', 'water'];

function readRoof(value: Json): Roof {
  const kind = ROOF_KINDS.includes(value.kind as Roof['kind']) ? (value.kind as Roof['kind']) : 'gable';
  return {
    kind,
    pitch: Math.min(Math.max(num(value.pitch, 35), 0), 60),
    overhang: Math.min(Math.max(num(value.overhang, 40), 0), 150),
    ridge: value.ridge === 'y' ? 'y' : 'x',
    ...(value.flipped === true ? { flipped: true } : {}),
    ...(typeof value.materialId === 'string' ? { materialId: value.materialId } : {}),
  };
}

function readSite(value: unknown): Site {
  if (!isObject(value)) return { areas: [] };
  const areas: SiteArea[] = list(value.areas).flatMap((area, i) => {
    if (!Array.isArray(area.polygon)) return [];
    const polygon = area.polygon.map(point);
    if (polygon.length < 3) return [];
    const kind = SITE_KINDS.includes(area.kind as SiteAreaKind) ? (area.kind as SiteAreaKind) : 'lawn';
    return [{ id: str(area.id, `site_imported_${i}`), kind, polygon }];
  });
  return { areas };
}

/** Furniture: invalid entries are skipped instead of rejecting the whole file. */
/** Highest lamp brightness (300 %). */
const MAX_BRIGHTNESS = 3;

function readObject(value: Json, index: number): PlacedObject[] {
  if (typeof value.catalogId !== 'string' || !isObject(value.position)) return [];
  const position = value.position;
  if (typeof position.x !== 'number' || typeof position.y !== 'number') return [];
  const scaleValue = isObject(value.scale) ? value.scale : {};
  const factor = (v: unknown) => {
    const n = num(v, 1);
    return n > 0 ? n : 1;
  };
  return [
    {
      id: str(value.id, `object_imported_${index}`),
      catalogId: value.catalogId,
      position: { x: position.x, y: position.y },
      elevation: num(value.elevation, 0),
      rotation: num(value.rotation, 0),
      scale: { x: factor(scaleValue.x), y: factor(scaleValue.y), z: factor(scaleValue.z) },
      ...(typeof value.brightness === 'number' && value.brightness >= 0
        ? { brightness: Math.min(value.brightness, MAX_BRIGHTNESS) }
        : {}),
    },
  ];
}
