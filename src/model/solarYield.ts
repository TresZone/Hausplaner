import { dot3, type Vec3 } from '../utils/vec3';
import { MODULE_LIFT, RACK_FOOT, faceAxes, faceHeight, facePoint, type SolarLayout } from './solar';
import { sunAt, type SunPlace } from './sun';

/**
 * Yearly yield of the solar modules from the real path of the sun, typical weather and the shade of everything
 * around them. Method (Duffie & Beckman, "Solar Engineering of Thermal Processes"): for a typical day of every
 * month the global radiation is spread over the day (Collares-Pereira & Rabl), split into direct and diffuse
 * light (Erbs) and turned onto the module (Hay & Davies). Direct light is followed from the module to the sun,
 * diffuse light to all parts of the sky.
 */

const toRad = (degrees: number) => (degrees * Math.PI) / 180;

/** Typical day of each month (its sun is the average of the month). */
const TYPICAL_DAYS = [17, 16, 16, 15, 15, 11, 17, 16, 15, 15, 14, 10];
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** Any year without 29 February: the sun hardly changes from year to year. */
const YEAR = 2026;
/**
 * Global radiation on level ground in the middle of Hessen (kWh/m² per month) and the share of the light that
 * ends up as electricity compared with the nameplate (heat, inverter, cables, dirt; 14 % system losses).
 * Both derived from PVGIS (© European Union, PVGIS-SARAH2, Fulda, 38° south), so that this method gives the same
 * monthly light on the module. In summer warm modules bring less.
 */
const GLOBAL_RADIATION = [23.1, 39.9, 80.4, 130, 153.8, 165.6, 171.4, 141.2, 99.1, 57.3, 27.4, 18.2];
const PERFORMANCE = [0.893, 0.887, 0.855, 0.831, 0.826, 0.808, 0.793, 0.802, 0.821, 0.846, 0.862, 0.875];
/** How much of their leaves deciduous trees carry in each month (0 … 1). */
const LEAVES = [0, 0, 0, 0.4, 1, 1, 1, 1, 1, 0.7, 0.2, 0];
/** Light above the atmosphere (kW/m²) and light thrown back by the ground. */
const SOLAR_CONSTANT = 1.367;
const GROUND_ALBEDO = 0.2;
/** The day is followed in steps of this length (hours). */
const STEP = 0.5;
/** Diffuse light that gets through the glass (it comes from all sides). */
const DIFFUSE_GLASS = 0.95;

/** Convex solid (inside of all planes: normal · p ≤ offset) or ellipsoid with a vertical axis, plan cm, z up. */
export interface ShadePart {
  readonly center: Vec3;
  /** Radius of the sphere around it, for a quick check. */
  readonly radius: number;
  readonly planes?: readonly { readonly normal: Vec3; readonly offset: number }[];
  readonly ellipsoid?: { readonly rx: number; readonly ry: number; readonly rz: number; readonly angle: number };
}

/** Something that can throw a shadow on the modules, e.g. a tree or a neighbouring house. */
export interface ShadeSource {
  readonly name: string;
  /** Share of the light that passes with all leaves and without leaves (0: solid). */
  readonly throughLeaves: number;
  readonly throughBare: number;
  readonly parts: readonly ShadePart[];
}

/** A module in space: middle of its glass, direction it looks to and its two axes (plan cm, z up from ±0). */
export interface ModulePlane {
  readonly faceIndex: number;
  readonly moduleIndex: number;
  readonly center: Vec3;
  readonly normal: Vec3;
  readonly along: Vec3;
  readonly up: Vec3;
  readonly sizeAlong: number;
  readonly sizeUp: number;
  readonly racked: boolean;
}

/** Thickness of a module (cm), as in the 3D view. */
const MODULE_THICKNESS = 4;

/** The modules of a roof in space; `elevation`: height of their floor above ±0. */
export function modulePlanes(layout: SolarLayout, elevation: number): ModulePlane[] {
  return layout.faces.flatMap(({ face, modules, rack, sizeAlong, sizeUp }, faceIndex) =>
    modules.map((module, moduleIndex): ModulePlane => {
      const spot = facePoint(face, module.along, module.up);
      const axis = rack ? faceAxes(face)[rack.axis] : face.downslope;
      const side = rack ? (module.facing ?? 1) : 1;
      // Horizontal direction the module slopes down to
      const down = { x: axis.x * side, y: axis.y * side };
      const tilt = toRad(rack?.tilt ?? face.tilt);
      const swapped = rack?.axis === 'along';
      const depth = swapped ? sizeAlong : sizeUp;
      const normal = { x: down.x * Math.sin(tilt), y: down.y * Math.sin(tilt), z: Math.cos(tilt) };
      const height = rack ? faceHeight(face, 0) + RACK_FOOT + (depth * Math.sin(tilt)) / 2 : faceHeight(face, module.up);
      const lift = MODULE_THICKNESS + (rack ? 0 : MODULE_LIFT);
      return {
        faceIndex,
        moduleIndex,
        center: { x: spot.x + normal.x * lift, y: spot.y + normal.y * lift, z: elevation + height + normal.z * lift },
        normal,
        along: { x: -down.y, y: down.x, z: 0 },
        up: { x: -down.x * Math.cos(tilt), y: -down.y * Math.cos(tilt), z: Math.sin(tilt) },
        sizeAlong: swapped ? sizeUp : sizeAlong,
        sizeUp: depth,
        racked: rack !== undefined,
      };
    }),
  );
}

// ------------------------------------------------------------ the light of a typical year

interface SunMoment {
  readonly direction: Vec3;
  /** Direct light on a surface that looks at the sun, with the bright sky around the sun (kWh/m² in this step, per month). */
  readonly direct: number;
}
interface MonthLight {
  readonly suns: readonly SunMoment[];
  /** Even light of the sky and all light on level ground (kWh/m² per month). */
  readonly sky: number;
  readonly global: number;
}

/** Light of a typical year at a place; directions are turned into the plan. */
export function yearLight(place: SunPlace): MonthLight[] {
  return GLOBAL_RADIATION.map((radiation, index) => {
    const days = DAYS_IN_MONTH[index]!;
    const date = { year: YEAR, month: index + 1, day: TYPICAL_DAYS[index]! };
    const steps = Array.from({ length: 24 / STEP }, (_, i) => sunAt(date, (i + 0.5) * STEP, place)).filter((sun) => sun.elevation > 0);
    if (steps.length === 0) return { suns: [], sky: 0, global: 0 };
    const dayNumber = DAYS_IN_MONTH.slice(0, index).reduce((sum, n) => sum + n, 0) + date.day;
    const outside = SOLAR_CONSTANT * (1 + 0.033 * Math.cos((2 * Math.PI * dayNumber) / 365)) * STEP;
    const heights = steps.map((sun) => Math.sin(toRad(sun.elevation)));
    const heightSum = heights.reduce((sum, h) => sum + h, 0);
    const daily = radiation / days;
    const clearness = daily / (outside * heightSum);
    const halfDay = (steps.length * STEP * 15) / 2;
    const [k0, k1, k2, k3] = halfDay <= 81.4 ? [1.391, 3.56, 4.189, 2.137] : [1.311, 3.022, 3.427, 1.821];
    const diffuse = daily * Math.min(1, k0! - k1! * clearness + k2! * clearness ** 2 - k3! * clearness ** 3);
    const a = 0.409 + 0.5016 * Math.sin(toRad(halfDay - 60));
    const b = 0.6609 - 0.4767 * Math.sin(toRad(halfDay - 60));
    const highest = heights.indexOf(Math.max(...heights));
    const shape = heights.map((h, i) => (a + b * Math.cos(toRad((i - highest) * STEP * 15))) * h);
    const shapeSum = shape.reduce((sum, s) => sum + s, 0);
    let sky = 0;
    const suns = steps.map((sun, i): SunMoment => {
      const all = (daily * shape[i]!) / shapeSum;
      const scattered = Math.min(all, (diffuse * heights[i]!) / heightSum);
      const beam = (all - scattered) / heights[i]!;
      // Part of the scattered light comes from right around the sun
      const around = Math.min(1, beam / outside);
      sky += scattered * (1 - around);
      const bearing = toRad(sun.azimuth + place.turn);
      const flat = Math.cos(toRad(sun.elevation));
      return {
        direction: { x: Math.sin(bearing) * flat, y: -Math.cos(bearing) * flat, z: heights[i]! },
        direct: (beam + (scattered * around) / heights[i]!) * days,
      };
    });
    return { suns, sky: sky * days, global: radiation };
  });
}

/** Light lost by reflection on the glass when it comes in at a flat angle (ASHRAE). */
const throughGlass = (cosine: number): number => Math.max(0, 1 - 0.05 * (1 / Math.max(cosine, 0.05) - 1));

/** Directions spread evenly over the sky (golden spiral). */
const SKY_DIRECTIONS: readonly Vec3[] = Array.from({ length: 160 }, (_, i) => {
  const z = (i + 0.5) / 160;
  const flat = Math.sqrt(1 - z * z);
  const angle = i * Math.PI * (3 - Math.sqrt(5));
  return { x: Math.cos(angle) * flat, y: Math.sin(angle) * flat, z };
});

// ------------------------------------------------------------ shade

/** Does the ray from `origin` hit the part? */
export function hitsPart(part: ShadePart, origin: Vec3, direction: Vec3): boolean {
  const cx = part.center.x - origin.x;
  const cy = part.center.y - origin.y;
  const cz = part.center.z - origin.z;
  const towards = cx * direction.x + cy * direction.y + cz * direction.z;
  if (towards < -part.radius) return false;
  if (cx * cx + cy * cy + cz * cz - towards * towards > part.radius * part.radius) return false;
  if (part.ellipsoid) {
    const { rx, ry, rz, angle } = part.ellipsoid;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // Into the ellipsoid's own axes, squeezed to a unit ball
    const ox = (-cx * cos - cy * sin) / rx;
    const oy = (cx * sin - cy * cos) / ry;
    const oz = -cz / rz;
    const dx = (direction.x * cos + direction.y * sin) / rx;
    const dy = (-direction.x * sin + direction.y * cos) / ry;
    const dz = direction.z / rz;
    const a = dx * dx + dy * dy + dz * dz;
    const b = ox * dx + oy * dy + oz * dz;
    const c = ox * ox + oy * oy + oz * oz - 1;
    const root = b * b - a * c;
    return root > 0 && -b + Math.sqrt(root) > 0;
  }
  let enter = 0;
  let leave = Infinity;
  for (const { normal, offset } of part.planes ?? []) {
    const speed = dot3(normal, direction);
    const room = offset - dot3(normal, origin);
    if (Math.abs(speed) < 1e-9) {
      if (room < 0) return false;
    } else if (speed > 0) leave = Math.min(leave, room / speed);
    else enter = Math.max(enter, room / speed);
    if (enter >= leave) return false;
  }
  return leave > 1e-6;
}

/** Convex solid from its corner points and planes. */
export function solidPart(corners: readonly Vec3[], planes: NonNullable<ShadePart['planes']>): ShadePart {
  const n = corners.length;
  const center = corners.reduce((sum, p) => ({ x: sum.x + p.x / n, y: sum.y + p.y / n, z: sum.z + p.z / n }), { x: 0, y: 0, z: 0 });
  const radius = Math.max(...corners.map((p) => Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z)));
  return { center, radius, planes };
}

const ROWS_NAME = 'Modulreihen untereinander';

/** Rows on racks shade each other when the sun is low. */
function rackSource(planes: readonly ModulePlane[]): { source: ShadeSource; own: ReadonlyMap<ModulePlane, ShadePart> } | null {
  const own = new Map<ModulePlane, ShadePart>();
  for (const plane of planes) {
    if (!plane.racked) continue;
    const { center, along, up, normal } = plane;
    const [a, u, t] = [plane.sizeAlong / 2, plane.sizeUp / 2, MODULE_THICKNESS / 2];
    // The solid lies just under the glass, so the light of the module itself starts outside
    const middle = { x: center.x - normal.x * t, y: center.y - normal.y * t, z: center.z - normal.z * t };
    const planesOf = ([[along, a], [up, u], [normal, t]] as const).flatMap(([axis, half]) => {
      const at = dot3(axis, middle);
      return [
        { normal: axis, offset: at + half },
        { normal: { x: -axis.x, y: -axis.y, z: -axis.z }, offset: half - at },
      ];
    });
    own.set(plane, { center: middle, radius: Math.hypot(a, u, t), planes: planesOf });
  }
  if (own.size === 0) return null;
  return { source: { name: ROWS_NAME, throughLeaves: 0, throughBare: 0, parts: [...own.values()] }, own };
}

// ------------------------------------------------------------ yield

export interface ModuleYield {
  readonly plane: ModulePlane;
  /** Yearly yield (kWh) with the shade and without any. */
  readonly kwh: number;
  readonly openKwh: number;
}

export interface SolarYield {
  readonly kwh: number;
  /** Yield without any shade. */
  readonly openKwh: number;
  /** Yield of each month, January first (kWh). */
  readonly months: readonly number[];
  readonly modules: readonly ModuleYield[];
  /** What the shade costs per year, the largest loss first. */
  readonly losses: ReadonlyArray<{ readonly name: string; readonly kwh: number }>;
}

/** Points on the module (shares of half its size) that are followed to the sun: shade often covers only a part. */
const SAMPLES = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as const;

/** Yearly yield of the modules of one roof (see solarYieldSteps) in one go. */
export function solarYield(layout: SolarLayout, elevation: number, sources: readonly ShadeSource[], place: SunPlace): SolarYield {
  const steps = solarYieldSteps(layout, elevation, sources, place);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** The calculation module by module, so the user interface can take breaks (phones need a moment for many modules). */
export function* solarYieldSteps(
  layout: SolarLayout,
  elevation: number,
  sources: readonly ShadeSource[],
  place: SunPlace,
): Generator<void, SolarYield, void> {
  const planes = modulePlanes(layout, elevation);
  const months = new Array<number>(12).fill(0);
  if (planes.length === 0) return { kwh: 0, openKwh: 0, months, modules: [], losses: [] };
  const kwp = layout.kwp / planes.length;
  const light = yearLight(place);
  const racks = rackSource(planes);
  const all = racks ? [...sources, racks.source] : sources;
  const lost = new Map<string, number>();
  const modules: ModuleYield[] = [];
  for (const plane of planes) {
    yield;
    const { center, normal, along, up } = plane;
    const own = racks?.own.get(plane);
    // Only what reaches higher than the module's lower edge can shade it
    const floor = center.z - (plane.sizeUp / 2) * up.z;
    const near = all
      .map((source) => ({ ...source, parts: source.parts.filter((part) => part !== own && part.center.z + part.radius > floor) }))
      .filter((source) => source.parts.length > 0);
    const starts = SAMPLES.map(([a, u]) => ({
      x: center.x + along.x * a * (plane.sizeAlong / 2) + up.x * u * (plane.sizeUp / 2),
      y: center.y + along.y * a * (plane.sizeAlong / 2) + up.y * u * (plane.sizeUp / 2),
      z: center.z + along.z * a * (plane.sizeAlong / 2) + up.z * u * (plane.sizeUp / 2),
    }));
    let kwh = 0;
    let openKwh = 0;
    /** Follows one ray; `energy` that is stopped is booked on what stops it. Returns what arrives. */
    const follow = (origin: Vec3, direction: Vec3, energy: number, leaves: number): number => {
      let rest = energy;
      for (const source of near) {
        if (!source.parts.some((part) => hitsPart(part, origin, direction))) continue;
        const passed = rest * (source.throughBare + (source.throughLeaves - source.throughBare) * leaves);
        lost.set(source.name, (lost.get(source.name) ?? 0) + rest - passed);
        rest = passed;
        if (rest === 0) break;
      }
      return rest;
    };
    // Which sources stand in the way of which part of the sky does not change over the year: follow it once per leaf state
    const skyParts = SKY_DIRECTIONS.map((direction) => ({ direction, weight: dot3(direction, normal) })).filter((part) => part.weight > 0);
    const skySum = skyParts.reduce((sum, part) => sum + part.weight, 0);
    // Per leaf state: energy of the whole year that comes from the sky
    const skyByLeaves = new Map<number, { energy: number; months: [number, number][] }>();
    light.forEach((month, index) => {
      const performance = PERFORMANCE[index]! * kwp;
      const leaves = LEAVES[index]!;
      let arrived = 0;
      for (const sun of month.suns) {
        const cosine = dot3(sun.direction, normal);
        if (cosine <= 0) continue;
        const energy = sun.direct * cosine * throughGlass(cosine) * performance;
        openKwh += energy;
        if (near.length === 0) arrived += energy;
        else for (const start of starts) arrived += follow(start, sun.direction, energy / starts.length, leaves);
      }
      const ground = month.global * GROUND_ALBEDO * ((1 - normal.z) / 2) * DIFFUSE_GLASS * performance;
      const sky = month.sky * ((1 + normal.z) / 2) * DIFFUSE_GLASS * performance;
      openKwh += ground + sky;
      const state = skyByLeaves.get(leaves) ?? { energy: 0, months: [] };
      state.energy += sky;
      state.months.push([index, sky]);
      skyByLeaves.set(leaves, state);
      months[index]! += arrived + ground;
      kwh += arrived + ground;
    });
    for (const [leaves, state] of skyByLeaves) {
      const seen =
        near.length === 0
          ? state.energy
          : skyParts.reduce((sum, part) => sum + follow(center, part.direction, (state.energy * part.weight) / skySum, leaves), 0);
      kwh += seen;
      for (const [index, sky] of state.months) months[index]! += (sky * seen) / state.energy;
    }
    modules.push({ plane, kwh, openKwh });
  }
  return {
    kwh: modules.reduce((sum, module) => sum + module.kwh, 0),
    openKwh: modules.reduce((sum, module) => sum + module.openKwh, 0),
    months,
    modules,
    losses: [...lost].map(([name, kwh]) => ({ name, kwh })).sort((a, b) => b.kwh - a.kwh),
  };
}
