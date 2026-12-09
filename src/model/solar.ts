import { pointInPolygon } from '../utils/geometry';
import { type Vec2, cross, dot, rotate } from '../utils/vec2';
import { FLAT_THICKNESS, PARAPET_WIDTH, ROOF_THICKNESS, roofBase, roofBounds, roofTurn } from './roofShape';
import { detectOutlines } from './rooms';
import type { Floor, Roof, RoofFaceId, RoofSolar, SolarModule } from './types';

/**
 * Solar modules on the roof (format 10): which roof faces there are, how many modules fit on each in a regular
 * grid, their peak power and an estimate of the yearly yield from the direction and slope of each face.
 */

/** Usual module types (size in cm, peak power in watts). */
export const MODULE_TYPES: ReadonlyArray<{ readonly id: string; readonly name: string; readonly module: SolarModule }> = [
  { id: 'standard', name: 'Standard · 1,72 × 1,13 m · 430 Wp', module: { length: 172, width: 113, watts: 430 } },
  { id: 'large', name: 'Groß · 1,96 × 1,13 m · 500 Wp', module: { length: 196, width: 113, watts: 500 } },
  { id: 'compact', name: 'Kompakt · 1,72 × 1,03 m · 400 Wp', module: { length: 172, width: 103, watts: 400 } },
];

export const DEFAULT_SOLAR: RoofSolar = { faces: ['a', 'b'], module: MODULE_TYPES[0]!.module, portrait: true, margin: 30 };

/** Gap between neighbouring modules (cm). */
export const MODULE_GAP = 2;
/** Modules lie this far above the covering (cm): rails and hooks. */
export const MODULE_LIFT = 8;
/** Yearly yield of 1 kWp facing south at about 30–35° in Hessen (kWh). */
export const BASE_YIELD = 950;

/** A face of the roof in the roof's own frame (see buildRoof): a rectangle that rises from a low to a high edge. */
export interface RoofFace {
  readonly id: RoofFaceId;
  /** Ridge along x (frame coordinates "along" = plan x) or along y. */
  readonly alongX: boolean;
  /** Turn of the roof in the plan (radians, clockwise). */
  readonly turn: number;
  /** Extent along the ridge (frame cm, overhang included). */
  readonly l0: number;
  readonly l1: number;
  /** Across the ridge: the low edge (eave) and the high edge (ridge or high side), frame cm. */
  readonly cLow: number;
  readonly cHigh: number;
  /** Height of the top of the covering at the low edge, relative to the floor (cm). */
  readonly hLow: number;
  /** Slope in degrees (0 for a flat roof). */
  readonly tilt: number;
  /** Length of the face up the slope (cm). */
  readonly slopeLength: number;
  /** Direction down the slope in the plan (unit vector); for flat roofs the direction towards the low edge. */
  readonly downslope: Vec2;
  /** Extra distance to keep from the edges (cm): the parapet of a flat roof. */
  readonly border: number;
  /** Flat roofs follow the outline of the house: modules must lie inside it (plan cm). */
  readonly outlines?: readonly (readonly Vec2[])[];
}

/** The faces of the roof that modules can lie on. */
export function roofFaces(floor: Floor, roof: Roof): RoofFace[] {
  const bounds = roofBounds(floor, roof);
  if (!bounds) return [];
  const base = roofBase(floor);
  const alongX = roof.ridge === 'x';
  const turn = roofTurn(roof);
  const o = Math.max(roof.overhang, 0);
  const l0 = (alongX ? bounds.minX : bounds.minY) - o;
  const l1 = (alongX ? bounds.maxX : bounds.maxY) + o;
  const a0 = alongX ? bounds.minY : bounds.minX;
  const a1 = alongX ? bounds.maxY : bounds.maxX;
  // Direction "across" (towards larger across coordinates) in the plan
  const acrossPlan = rotate(alongX ? { x: 0, y: 1 } : { x: 1, y: 0 }, turn);
  const flip = (v: Vec2): Vec2 => ({ x: -v.x, y: -v.y });
  const common = { alongX, turn, l0, l1 };

  if (roof.kind === 'flat') {
    const outlines = detectOutlines(floor.walls);
    return [
      {
        ...common,
        id: 'a',
        cLow: a0 - o,
        cHigh: a1 + o,
        hLow: base + (outlines.length > 0 ? FLAT_THICKNESS : ROOF_THICKNESS),
        tilt: 0,
        slopeLength: a1 - a0 + 2 * o,
        downslope: flip(acrossPlan),
        border: o < 5 ? PARAPET_WIDTH : 0,
        ...(outlines.length > 0 ? { outlines } : {}),
      },
    ];
  }
  const tilt = Math.min(Math.max(roof.pitch, 0), 60);
  const slope = Math.tan((tilt * Math.PI) / 180);
  const cos = Math.cos((tilt * Math.PI) / 180);
  const thickness = ROOF_THICKNESS / cos;
  const face = (id: RoofFaceId, cLow: number, cHigh: number, hUnderLow: number, downslope: Vec2): RoofFace => ({
    ...common,
    id,
    cLow,
    cHigh,
    hLow: hUnderLow + thickness,
    tilt,
    slopeLength: Math.abs(cHigh - cLow) / cos,
    downslope,
    border: 0,
  });
  const eave = base - o * slope;
  if (roof.kind === 'gable') {
    const mid = (a0 + a1) / 2;
    return [face('a', a0 - o, mid, eave, flip(acrossPlan)), face('b', a1 + o, mid, eave, acrossPlan)];
  }
  // Shed: high side at the smaller across coordinate unless flipped
  return roof.flipped ? [face('a', a0 - o, a1 + o, eave, flip(acrossPlan))] : [face('a', a1 + o, a0 - o, eave, acrossPlan)];
}

/** Compass direction (degrees clockwise from north) of a plan direction; `north` is the plan's turn against north. */
export function compassAzimuth(direction: Vec2, north: number): number {
  const northInPlan = rotate({ x: 0, y: -1 }, (north * Math.PI) / 180);
  const degrees = (Math.atan2(cross(northInPlan, direction), dot(northInPlan, direction)) * 180) / Math.PI;
  return ((degrees % 360) + 360) % 360;
}

const COMPASS = ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'];
export const compassName = (azimuth: number): string => COMPASS[Math.round(azimuth / 45) % 8]!;

/** Share of the best yield by slope (rows: 0°, 15°, 30°, 45°, 60°, 90°) and turn away from south (0°, 45°, …, 180°). */
const TILTS = [0, 15, 30, 45, 60, 90];
const TURNS = [0, 45, 90, 135, 180];
const YIELD_TABLE = [
  [0.87, 0.87, 0.87, 0.87, 0.87],
  [0.95, 0.93, 0.87, 0.8, 0.77],
  [1, 0.95, 0.83, 0.68, 0.62],
  [0.98, 0.92, 0.78, 0.6, 0.52],
  [0.92, 0.86, 0.7, 0.48, 0.4],
  [0.7, 0.66, 0.55, 0.38, 0.3],
];

/** Share of the best possible yield (south, about 30°) for a face with this slope and compass direction. */
export function yieldFactor(tilt: number, azimuth: number): number {
  const away = Math.abs(((azimuth - 180 + 540) % 360) - 180);
  const lookup = (values: readonly number[], at: number, axis: readonly number[]) => {
    const clamped = Math.min(Math.max(at, axis[0]!), axis[axis.length - 1]!);
    let i = 0;
    while (i < axis.length - 2 && clamped > axis[i + 1]!) i++;
    const t = (clamped - axis[i]!) / (axis[i + 1]! - axis[i]!);
    return values[i]! + (values[i + 1]! - values[i]!) * t;
  };
  const byTilt = YIELD_TABLE.map((row) => lookup(row, away, TURNS));
  return lookup(byTilt, tilt, TILTS);
}

export interface PlacedModule {
  /** Middle along the ridge (frame cm) and distance up the slope from the low edge (cm). */
  readonly along: number;
  readonly up: number;
}

export interface FaceLayout {
  readonly face: RoofFace;
  readonly modules: readonly PlacedModule[];
  /** Size of one module along the ridge and up the slope (cm). */
  readonly sizeAlong: number;
  readonly sizeUp: number;
  readonly kwp: number;
  /** Compass direction the face looks to (degrees from north). */
  readonly azimuth: number;
  readonly yearlyKwh: number;
}

export interface SolarLayout {
  readonly faces: readonly FaceLayout[];
  readonly count: number;
  readonly kwp: number;
  readonly yearlyKwh: number;
}

/** Point on a face in the plan (cm): `along` the ridge and `up` the slope from the low edge. */
export function facePoint(face: RoofFace, along: number, up: number): Vec2 {
  const across = face.cLow + Math.sign(face.cHigh - face.cLow) * up * Math.cos((face.tilt * Math.PI) / 180);
  return rotate(face.alongX ? { x: along, y: across } : { x: across, y: along }, face.turn);
}

/** Height of a point `up` the slope (top of the covering, relative to the floor, cm). */
export const faceHeight = (face: RoofFace, up: number): number => face.hLow + up * Math.sin((face.tilt * Math.PI) / 180);

/** As many modules as fit on a face, in a grid centered on it, `margin` away from every edge. */
export function layoutFace(face: RoofFace, solar: RoofSolar, north: number): FaceLayout {
  const sizeAlong = solar.portrait ? solar.module.width : solar.module.length;
  const sizeUp = solar.portrait ? solar.module.length : solar.module.width;
  const margin = Math.max(solar.margin, 0) + face.border;
  const fit = (room: number, size: number) => Math.max(0, Math.floor((room - 2 * margin + MODULE_GAP) / (size + MODULE_GAP)));
  const columns = fit(face.l1 - face.l0, sizeAlong);
  const rows = fit(face.slopeLength, sizeUp);
  const startAlong = (face.l0 + face.l1) / 2 - ((columns - 1) * (sizeAlong + MODULE_GAP)) / 2;
  const startUp = face.slopeLength / 2 - ((rows - 1) * (sizeUp + MODULE_GAP)) / 2;
  const modules: PlacedModule[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const module = { along: startAlong + column * (sizeAlong + MODULE_GAP), up: startUp + row * (sizeUp + MODULE_GAP) };
      if (face.outlines && !insideOutlines(face, module, sizeAlong, sizeUp, margin)) continue;
      modules.push(module);
    }
  }
  const azimuth = compassAzimuth(face.downslope, north);
  const kwp = (modules.length * solar.module.watts) / 1000;
  return { face, modules, sizeAlong, sizeUp, kwp, azimuth, yearlyKwh: kwp * BASE_YIELD * yieldFactor(face.tilt, azimuth) };
}

/** Flat roof on an L-shaped house: all corners of the module (plus the margin) lie on the roof. */
function insideOutlines(face: RoofFace, module: PlacedModule, sizeAlong: number, sizeUp: number, margin: number): boolean {
  const halfAlong = sizeAlong / 2 + margin;
  const halfUp = sizeUp / 2 + margin;
  const corners = [
    facePoint(face, module.along - halfAlong, module.up - halfUp),
    facePoint(face, module.along + halfAlong, module.up - halfUp),
    facePoint(face, module.along + halfAlong, module.up + halfUp),
    facePoint(face, module.along - halfAlong, module.up + halfUp),
  ];
  return face.outlines!.some((outline) => corners.every((corner) => pointInPolygon(corner, outline)));
}

/** All modules of a roof with power and yearly yield; `north` = turn of the plan against north (0 = up). */
export function solarLayout(floor: Floor, roof: Roof, north = 0): SolarLayout {
  const solar = roof.solar;
  if (!solar) return { faces: [], count: 0, kwp: 0, yearlyKwh: 0 };
  const faces = roofFaces(floor, roof)
    .filter((face) => solar.faces.includes(face.id))
    .map((face) => layoutFace(face, solar, north));
  return {
    faces,
    count: faces.reduce((sum, face) => sum + face.modules.length, 0),
    kwp: faces.reduce((sum, face) => sum + face.kwp, 0),
    yearlyKwh: faces.reduce((sum, face) => sum + face.yearlyKwh, 0),
  };
}

/**
 * Faces worth covering when modules are switched on: those looking south, east or west (up to 100° away
 * from south). If none does (a roof facing north), all faces.
 */
export function goodFaces(floor: Floor, roof: Roof, north = 0): RoofFaceId[] {
  const faces = roofFaces(floor, roof);
  const good = faces.filter((face) => {
    if (face.tilt === 0) return true;
    const azimuth = compassAzimuth(face.downslope, north);
    return Math.abs(((azimuth - 180 + 540) % 360) - 180) <= 100;
  });
  return (good.length > 0 ? good : faces).map((face) => face.id);
}
