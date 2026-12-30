import { pointInPolygon, polygonArea } from '../utils/geometry';
import { type Vec2, cross, dot, rotate } from '../utils/vec2';
import { intersectConvex } from './attic';
import { floorRoofSite, sideOverhangs, type RoofSite } from './buildingParts';
import { FLAT_THICKNESS, PARAPET_WIDTH, ROOF_THICKNESS, ridgeDirection, roofTurn } from './roofShape';
import type { Floor, Roof, RoofFaceId, RoofSolar, SolarModule, SolarMount } from './types';

/**
 * Solar modules on the roof (format 10): which roof faces there are, how many modules fit on each in a regular
 * grid, their peak power and an estimate of the yearly yield from the direction and slope of each face.
 */

/** Usual module types (size in cm, peak power in watts). */
export const MODULE_TYPES: ReadonlyArray<{ readonly id: string; readonly name: string; readonly module: SolarModule }> = [
  { id: 'standard', name: 'Standard · 430 Wp · 1,72 × 1,13 m', module: { length: 172, width: 113, watts: 430 } },
  { id: 'large', name: 'Groß · 500 Wp · 1,96 × 1,13 m', module: { length: 196, width: 113, watts: 500 } },
  { id: 'compact', name: 'Kompakt · 400 Wp · 1,72 × 1,03 m', module: { length: 172, width: 103, watts: 400 } },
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
  /** Roof windows and dormers: modules leave them out (plan cm). */
  readonly keepOut?: readonly (readonly Vec2[])[];
}

/**
 * The faces of the roof that modules can lie on. `site`: what the roof covers, by default the whole floor;
 * a part of it for the roofs of single-storey parts (Floor.annexRoofs, format 15).
 */
export function roofFaces(floor: Floor, roof: Roof, site: RoofSite | null = floorRoofSite(floor, roof)): RoofFace[] {
  if (!site) return [];
  const { bounds, base } = site;
  const alongX = ridgeDirection(roof, bounds) === 'x';
  const turn = roofTurn(roof);
  const overhangs = sideOverhangs(roof, site);
  const oA0 = alongX ? overhangs.minY : overhangs.minX;
  const oA1 = alongX ? overhangs.maxY : overhangs.maxX;
  const l0 = (alongX ? bounds.minX : bounds.minY) - (alongX ? overhangs.minX : overhangs.minY);
  const l1 = (alongX ? bounds.maxX : bounds.maxY) + (alongX ? overhangs.maxX : overhangs.maxY);
  const a0 = alongX ? bounds.minY : bounds.minX;
  const a1 = alongX ? bounds.maxY : bounds.maxX;
  // Direction "across" (towards larger across coordinates) in the plan
  const acrossPlan = rotate(alongX ? { x: 0, y: 1 } : { x: 1, y: 0 }, turn);
  const flip = (v: Vec2): Vec2 => ({ x: -v.x, y: -v.y });
  const common = { alongX, turn, l0, l1, ...(site.keepOut ? { keepOut: site.keepOut } : {}) };

  if (roof.kind === 'flat') {
    const { outlines } = site;
    return [
      {
        ...common,
        id: 'a',
        cLow: a0 - oA0,
        cHigh: a1 + oA1,
        hLow: base + FLAT_THICKNESS,
        tilt: 0,
        slopeLength: a1 - a0 + oA0 + oA1,
        downslope: flip(acrossPlan),
        border: Math.max(roof.overhang, 0) < 5 ? PARAPET_WIDTH : 0,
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
  if (roof.kind === 'gable') {
    const mid = (a0 + a1) / 2;
    return [face('a', a0 - oA0, mid, base - oA0 * slope, flip(acrossPlan)), face('b', a1 + oA1, mid, base - oA1 * slope, acrossPlan)];
  }
  if (roof.kind === 'hip') {
    // The two long faces are trapezoids: from the full eave up to the shorter ridge
    const mid = (a0 + a1) / 2;
    const trapezoid = (whole: RoofFace): RoofFace => {
      const run = Math.abs(whole.cHigh - whole.cLow);
      const corner = (along: number, across: number) => rotate(alongX ? { x: along, y: across } : { x: across, y: along }, turn);
      return { ...whole, outlines: [[corner(l0, whole.cLow), corner(l1, whole.cLow), corner(l1 - run, whole.cHigh), corner(l0 + run, whole.cHigh)]] };
    };
    return [
      trapezoid(face('a', a0 - oA0, mid, base - oA0 * slope, flip(acrossPlan))),
      trapezoid(face('b', a1 + oA1, mid, base - oA1 * slope, acrossPlan)),
    ];
  }
  // Shed: high side at the smaller across coordinate unless flipped
  return roof.flipped
    ? [face('a', a0 - oA0, a1 + oA1, base - oA0 * slope, flip(acrossPlan))]
    : [face('a', a1 + oA1, a0 - oA0, base - oA1 * slope, acrossPlan)];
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
  /**
   * Modules on racks (flat roofs): the side the module looks to, along the rack axis of the face (+1 or -1).
   * Its low edge is on that side.
   */
  readonly facing?: 1 | -1;
}

/** Racks of a flat roof (format 14): slope of the modules and the axis of the face they slope along. */
export interface RackLayout {
  readonly tilt: number;
  readonly axis: 'along' | 'up';
}

export interface FaceLayout {
  readonly face: RoofFace;
  readonly modules: readonly PlacedModule[];
  /**
   * Size of one module along the ridge and up the slope (cm). On racks the size along the rack axis is the
   * module's own (sloped) length; it takes less room on the roof (cos of the rack tilt).
   */
  readonly sizeAlong: number;
  readonly sizeUp: number;
  /** Modules on racks (flat roofs with mount "south" or "eastWest"). */
  readonly rack?: RackLayout;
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

/** Slope of modules on racks (degrees): south-facing rows 15°, east-west pairs 10° (usual values). */
export const RACK_TILT: Record<Exclude<SolarMount, 'flat'>, number> = { south: 15, eastWest: 10 };
/** Free space between rows facing south: 3 × the height of the raised edge (rule of thumb against winter shade). */
export const ROW_GAP_FACTOR = 3;
/** Walkway between east-west pairs (cm). */
export const PAIR_GAP = 30;
/** Height of the rack foot under the low edge of a module on a flat roof (cm). */
export const RACK_FOOT = 10;

/** Plan direction of the "along" and "up" axes of a face. */
export function faceAxes(face: RoofFace): { along: Vec2; up: Vec2 } {
  const along = rotate(face.alongX ? { x: 1, y: 0 } : { x: 0, y: 1 }, face.turn);
  const across = rotate(face.alongX ? { x: 0, y: 1 } : { x: 1, y: 0 }, face.turn);
  const sign = Math.sign(face.cHigh - face.cLow) || 1;
  return { along, up: { x: across.x * sign, y: across.y * sign } };
}

/** Turn away from a compass direction (0 … 180°). */
const awayFrom = (azimuth: number, target: number) => Math.abs(((azimuth - target + 540) % 360) - 180);

/**
 * Racks on a flat roof: which axis of the face the modules slope along. South rows look to the side closest to
 * south; east-west pairs use the axis closest to east and west. `facing` +1/-1 for the south side.
 */
export function rackAxis(face: RoofFace, mount: Exclude<SolarMount, 'flat'>, north: number): { axis: 'along' | 'up'; facing: 1 | -1 } {
  const axes = faceAxes(face);
  let best = { axis: 'up' as 'along' | 'up', facing: 1 as 1 | -1, score: Infinity };
  for (const axis of ['along', 'up'] as const) {
    for (const facing of [1, -1] as const) {
      const dir = axes[axis];
      const azimuth = compassAzimuth({ x: dir.x * facing, y: dir.y * facing }, north);
      const score = mount === 'south' ? awayFrom(azimuth, 180) : Math.min(awayFrom(azimuth, 90), awayFrom(azimuth, 270));
      if (score < best.score - 1e-6) best = { axis, facing, score };
    }
  }
  return { axis: best.axis, facing: best.facing };
}

/** Modules on racks on a flat roof: rows facing south or east-west pairs, as many as fit. */
function layoutRacks(face: RoofFace, solar: RoofSolar, north: number, mount: Exclude<SolarMount, 'flat'>): FaceLayout {
  const tilt = RACK_TILT[mount];
  const { axis, facing } = rackAxis(face, mount, north);
  const rad = (tilt * Math.PI) / 180;
  // "depth": the module's side that slopes; "row": its side along the row
  const depth = solar.portrait ? solar.module.length : solar.module.width;
  const rowSize = solar.portrait ? solar.module.width : solar.module.length;
  const footprint = depth * Math.cos(rad);
  const raised = depth * Math.sin(rad);
  const margin = Math.max(solar.margin, 0) + face.border;
  const rowRoom = axis === 'up' ? face.l1 - face.l0 : face.slopeLength;
  const depthRoom = axis === 'up' ? face.slopeLength : face.l1 - face.l0;
  const columns = Math.max(0, Math.floor((rowRoom - 2 * margin + MODULE_GAP) / (rowSize + MODULE_GAP)));
  const gap = mount === 'south' ? Math.max(ROW_GAP_FACTOR * raised, 30) : PAIR_GAP;
  const unit = mount === 'south' ? footprint : 2 * footprint;
  const rows = Math.max(0, Math.floor((depthRoom - 2 * margin + gap) / (unit + gap)));
  const rowMiddle = axis === 'up' ? (face.l0 + face.l1) / 2 : face.slopeLength / 2;
  const depthMiddle = axis === 'up' ? face.slopeLength / 2 : (face.l0 + face.l1) / 2;
  const firstColumn = rowMiddle - ((columns - 1) * (rowSize + MODULE_GAP)) / 2;
  const used = rows * unit + Math.max(0, rows - 1) * gap;
  const depthStart = depthMiddle - used / 2;
  // Module middles along the rack axis, with the side each one looks to
  const slots: { at: number; facing: 1 | -1 }[] = [];
  for (let row = 0; row < rows; row++) {
    const start = depthStart + row * (unit + gap);
    if (mount === 'south') slots.push({ at: start + footprint / 2, facing });
    else {
      slots.push({ at: start + footprint / 2, facing: -1 });
      slots.push({ at: start + footprint * 1.5, facing: 1 });
    }
  }
  const sizeAlong = axis === 'up' ? rowSize : depth;
  const sizeUp = axis === 'up' ? depth : rowSize;
  const plainAlong = axis === 'up' ? rowSize : footprint;
  const plainUp = axis === 'up' ? footprint : rowSize;
  const modules: PlacedModule[] = [];
  const axes = faceAxes(face);
  let yearlyKwh = 0;
  for (const slot of slots) {
    const dir = axes[axis];
    const azimuth = compassAzimuth({ x: dir.x * slot.facing, y: dir.y * slot.facing }, north);
    const factor = yieldFactor(tilt, azimuth);
    for (let column = 0; column < columns; column++) {
      const c = firstColumn + column * (rowSize + MODULE_GAP);
      const module = axis === 'up' ? { along: c, up: slot.at, facing: slot.facing } : { along: slot.at, up: c, facing: slot.facing };
      if (face.outlines && !insideOutlines(face, module, plainAlong, plainUp, margin)) continue;
      if (face.keepOut && hitsRoofElement(face, module, plainAlong, plainUp)) continue;
      modules.push(module);
      yearlyKwh += (solar.module.watts / 1000) * BASE_YIELD * factor;
    }
  }
  const southDir = axes[axis];
  const azimuth = compassAzimuth({ x: southDir.x * facing, y: southDir.y * facing }, north);
  const kwp = (modules.length * solar.module.watts) / 1000;
  return { face, modules, sizeAlong, sizeUp, rack: { tilt, axis }, kwp, azimuth, yearlyKwh };
}

/** As many modules as fit on a face, in a grid centered on it, `margin` away from every edge. */
export function layoutFace(face: RoofFace, solar: RoofSolar, north: number): FaceLayout {
  if (face.tilt === 0 && solar.mount && solar.mount !== 'flat') return layoutRacks(face, solar, north, solar.mount);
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
      if (face.keepOut && hitsRoofElement(face, module, sizeAlong, sizeUp)) continue;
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

/** Room left around roof windows and dormers (their overhang and flashing, cm). */
const KEEP_OUT_GAP = 22;

/** The module would lie on a roof window, a dormer or the chimney. */
function hitsRoofElement(face: RoofFace, module: PlacedModule, sizeAlong: number, sizeUp: number): boolean {
  const halfAlong = sizeAlong / 2 + KEEP_OUT_GAP;
  const halfUp = sizeUp / 2 + KEEP_OUT_GAP;
  const corners = [
    facePoint(face, module.along - halfAlong, module.up - halfUp),
    facePoint(face, module.along + halfAlong, module.up - halfUp),
    facePoint(face, module.along + halfAlong, module.up + halfUp),
    facePoint(face, module.along - halfAlong, module.up + halfUp),
  ];
  return face.keepOut!.some((footprint) => polygonArea(intersectConvex(corners, footprint)) > 1);
}

/** All modules of a roof with power and yearly yield; `north` = turn of the plan against north (0 = up). */
export function solarLayout(floor: Floor, roof: Roof, north = 0, site: RoofSite | null = floorRoofSite(floor, roof)): SolarLayout {
  const solar = roof.solar;
  if (!solar) return { faces: [], count: 0, kwp: 0, yearlyKwh: 0 };
  const faces = roofFaces(floor, roof, site)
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
export function goodFaces(floor: Floor, roof: Roof, north = 0, site: RoofSite | null = floorRoofSite(floor, roof)): RoofFaceId[] {
  const faces = roofFaces(floor, roof, site);
  const good = faces.filter((face) => {
    if (face.tilt === 0) return true;
    const azimuth = compassAzimuth(face.downslope, north);
    return Math.abs(((azimuth - 180 + 540) % 360) - 180) <= 100;
  });
  return (good.length > 0 ? good : faces).map((face) => face.id);
}

/** "Automatisch belegen" leaves a face free below this share of the best yield (e.g. the north side of a steep roof). */
export const MIN_FACE_YIELD = 0.7;
/** Distance from the roof edges used by "Automatisch belegen" (cm): usual 30–50 cm, more on flat roofs (wind). */
export const AUTO_MARGIN = { pitched: 30, flat: 50 } as const;

export interface AutoSolar {
  readonly solar: RoofSolar;
  /** Faces left free, with their share of the best yield (for the message). */
  readonly skipped: ReadonlyArray<{ readonly name: string; readonly share: number }>;
}

/**
 * Lays modules out the way that brings the most: faces looking south, east or west with at least 70 % of the
 * best yield, upright or lying (whichever gives more), and on flat roofs racks facing south or east-west pairs.
 * Shade from trees, dormers or neighbours is not known to the app. Null: the roof has no faces.
 */
export function autoSolar(
  floor: Floor,
  roof: Roof,
  north = 0,
  module: SolarModule = roof.solar?.module ?? DEFAULT_SOLAR.module,
  site: RoofSite | null = floorRoofSite(floor, roof),
): AutoSolar | null {
  const faces = roofFaces(floor, roof, site);
  if (faces.length === 0) return null;
  const flat = faces.every((face) => face.tilt === 0);
  const share = (face: RoofFace) => yieldFactor(face.tilt, compassAzimuth(face.downslope, north));
  let chosen = flat ? faces : faces.filter((face) => share(face) >= MIN_FACE_YIELD);
  if (chosen.length === 0) chosen = [[...faces].sort((a, b) => share(b) - share(a))[0]!];
  const skipped = faces
    .filter((face) => !chosen.includes(face))
    .map((face) => ({ name: `${compassName(compassAzimuth(face.downslope, north))}seite`, share: share(face) }));
  const base = { faces: chosen.map((face) => face.id), module, margin: flat ? AUTO_MARGIN.flat : AUTO_MARGIN.pitched };
  const options: RoofSolar[] = [];
  for (const portrait of [true, false]) {
    if (!flat) options.push({ ...base, portrait });
    else for (const mount of ['south', 'eastWest'] as const) options.push({ ...base, portrait, mount });
  }
  const yieldOf = (solar: RoofSolar) => solarLayout(floor, { ...roof, solar }, north, site).yearlyKwh;
  const best = options.reduce((a, b) => (yieldOf(b) > yieldOf(a) + 1e-6 ? b : a));
  return { solar: best, skipped };
}
