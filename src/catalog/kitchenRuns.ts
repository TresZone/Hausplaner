import type { Id, PlacedObject } from '../model/types';
import { type AxisRect, type UnionArea, unionOfRects } from '../utils/rectUnion';
import { type Vec2, rotate } from '../utils/vec2';
import { designPart } from './design';
import { objectItem } from './objectItem';
import { localToPlan } from './placement';
import type { CatalogItem, Part, PartRole } from './types';

/**
 * Kitchen units that stand directly next to each other become one kitchen "aus einem Guss":
 * their worktops are drawn as one continuous worktop without joints or edges between them (also around
 * corners and over a peninsula or island that stands directly against the run) and their plinths as one
 * continuous plinth. Nothing of this is stored: it is worked out from the placed objects whenever the
 * 3D scene is built, so moving a unit away splits the worktop again.
 */

/** Largest gap (cm) between two units that still counts as "directly next to each other". */
export const JOIN_GAP = 3;
/** Shortest shared edge (cm): units that only touch at a corner stay apart. */
const MIN_CONTACT = 10;
/** Worktops whose heights differ by at most this much (cm) are joined at the height of the wall run. */
export const JOIN_HEIGHT_TOLERANCE = 3;

/** One continuous worktop or plinth: areas in plan coordinates (cm), from `bottom` to `top` above the floor. */
export interface JoinedSurface {
  readonly role: PartRole;
  readonly color: string;
  readonly finish?: Part['finish'];
  readonly bottom: number;
  readonly top: number;
  readonly areas: readonly UnionArea[];
  /** The objects it belongs to (selecting the worktop in 3D selects the unit under the pointer). */
  readonly objectIds: readonly Id[];
}

export interface KitchenJoins {
  /** Items to draw instead of objectItem(object): without the parts the joined surfaces replace. */
  readonly items: ReadonlyMap<Id, CatalogItem>;
  readonly surfaces: readonly JoinedSurface[];
}

interface RolePieces {
  readonly rects: readonly (readonly Vec2[])[];
  readonly bottom: number;
  readonly top: number;
  readonly color: string;
  readonly finish?: Part['finish'];
  readonly area: number;
}

interface Unit {
  readonly object: PlacedObject;
  readonly item: CatalogItem;
  readonly pieces: Partial<Record<PartRole, RolePieces>>;
}

const ROLES: readonly PartRole[] = ['worktop', 'plinth'];

/** Worktops and plinths of a kitchen unit, in plan coordinates. */
function unitOf(object: PlacedObject): Unit | null {
  const item = objectItem(object);
  if (item.category !== 'kitchen') return null;
  const pieces: Partial<Record<PartRole, RolePieces>> = {};
  for (const role of ROLES) {
    const parts = item.parts.filter((part) => part.role === role && part.shape === 'box' && !part.rotation && !part.pitch);
    if (parts.length === 0) continue;
    const corners = (part: Part) =>
      [
        { x: part.x - part.w / 2, y: part.y - part.d / 2 },
        { x: part.x + part.w / 2, y: part.y - part.d / 2 },
        { x: part.x + part.w / 2, y: part.y + part.d / 2 },
        { x: part.x - part.w / 2, y: part.y + part.d / 2 },
      ].map((corner) => localToPlan(object, corner));
    const first = designPart(item, parts[0]!);
    pieces[role] = {
      rects: parts.map(corners),
      bottom: object.elevation + Math.min(...parts.map((part) => part.z)) * object.scale.z,
      top: object.elevation + Math.max(...parts.map((part) => part.z + part.h)) * object.scale.z,
      color: first.color,
      ...(first.finish ? { finish: first.finish } : {}),
      area: parts.reduce((sum, part) => sum + part.w * object.scale.x * part.d * object.scale.y, 0),
    };
  }
  return pieces.worktop || pieces.plinth ? { object, item, pieces } : null;
}

/** Rectangle in a frame turned by `angle` (radians): corners rotated back, then their bounds. */
function frameRect(corners: readonly Vec2[], angle: number): AxisRect {
  const local = corners.map((corner) => rotate(corner, -angle));
  const xs = local.map((p) => p.x);
  const ys = local.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Whether two rotations differ by a multiple of 90° (units at a right angle can share a worktop). */
function squareTo(a: number, b: number): boolean {
  const rest = (((a - b) % 90) + 90) % 90;
  return rest < 0.5 || rest > 89.5;
}

function touching(a: AxisRect, b: AxisRect): boolean {
  const gapX = Math.max(a.x0 - b.x1, b.x0 - a.x1);
  const gapY = Math.max(a.y0 - b.y1, b.y0 - a.y1);
  return gapX <= JOIN_GAP && gapY <= JOIN_GAP && Math.max(-gapX, -gapY) >= MIN_CONTACT;
}

function connected(a: Unit, b: Unit, role: PartRole): boolean {
  const pa = a.pieces[role];
  const pb = b.pieces[role];
  if (!pa || !pb || pa.color !== pb.color || pa.finish !== pb.finish || !squareTo(a.object.rotation, b.object.rotation)) return false;
  if (Math.abs(pa.top - pb.top) > JOIN_HEIGHT_TOLERANCE) return false;
  if (role === 'plinth' && Math.abs(pa.bottom - pb.bottom) > 1) return false;
  const angle = (a.object.rotation * Math.PI) / 180;
  return pa.rects.some((ra) => pb.rects.some((rb) => touching(frameRect(ra, angle), frameRect(rb, angle))));
}

/** Groups of units joined by `role` (only groups that need a joined surface). */
function groups(units: readonly Unit[], role: PartRole): Unit[][] {
  const members = units.filter((unit) => unit.pieces[role]);
  const parent = members.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      if (find(i) !== find(j) && connected(members[i]!, members[j]!, role)) parent[find(i)] = find(j);
    }
  }
  const byRoot = new Map<number, Unit[]>();
  members.forEach((unit, i) => byRoot.set(find(i), [...(byRoot.get(find(i)) ?? []), unit]));
  // A single unit only needs it when its worktop has several pieces (L-shaped corner unit, sink cut-out)
  return [...byRoot.values()].filter((group) => group.length > 1 || group[0]!.pieces[role]!.rects.length > 1);
}

/**
 * The unit whose height counts: units against the wall first (the run, not the island that joins it),
 * then the largest.
 */
function leader(group: readonly Unit[], role: PartRole): Unit {
  return [...group].sort(
    (a, b) => Number(!!b.item.againstWall) - Number(!!a.item.againstWall) || b.pieces[role]!.area - a.pieces[role]!.area,
  )[0]!;
}

function surfaceOf(group: readonly Unit[], role: PartRole, lead: Unit, bottom: number, top: number): JoinedSurface {
  const angle = (lead.object.rotation * Math.PI) / 180;
  const rects = group.flatMap((unit) => unit.pieces[role]!.rects.map((corners) => frameRect(corners, angle)));
  const toPlan = (p: Vec2) => rotate(p, angle);
  const areas = unionOfRects(rects, JOIN_GAP).map((area) => ({ outer: area.outer.map(toPlan), holes: area.holes.map((hole) => hole.map(toPlan)) }));
  const pieces = lead.pieces[role]!;
  return {
    role,
    color: pieces.color,
    ...(pieces.finish ? { finish: pieces.finish } : {}),
    bottom,
    top,
    areas,
    objectIds: group.map((unit) => unit.object.id),
  };
}

const joinedCache = new Map<string, CatalogItem>();
const JOINED_CACHE_LIMIT = 400;

/**
 * The item without the parts of the given roles, its height scaled by `heightFactor` (an island that is
 * 2 cm higher than the run it joins is drawn at the run's height). Cached, so equal units share one model.
 */
export function joinedVariant(item: CatalogItem, roles: ReadonlySet<PartRole>, heightFactor = 1): CatalogItem {
  const factor = Math.abs(heightFactor - 1) < 1e-4 ? 1 : heightFactor;
  const id = `${item.id}+join:${[...roles].sort().join(',')}${factor !== 1 ? `@${factor.toFixed(4)}` : ''}`;
  let result = joinedCache.get(id);
  if (!result) {
    const parts = item.parts
      .filter((part) => !part.role || !roles.has(part.role))
      .map((part) => (factor === 1 ? part : { ...part, z: part.z * factor, h: part.h * factor }));
    result = { ...item, id, parts };
    if (joinedCache.size >= JOINED_CACHE_LIMIT) joinedCache.clear();
    joinedCache.set(id, result);
  }
  return result;
}

/** Worktops and plinths of the kitchen units on one floor that join into continuous surfaces. */
export function kitchenJoins(objects: readonly PlacedObject[]): KitchenJoins {
  let units = objects.map(unitOf).filter((unit): unit is Unit => unit !== null);
  const roles = new Map<Id, Set<PartRole>>();
  const heightFactors = new Map<Id, number>();
  const surfaces: JoinedSurface[] = [];
  const drop = (unit: Unit, role: PartRole) => roles.set(unit.object.id, (roles.get(unit.object.id) ?? new Set()).add(role));

  for (const group of groups(units, 'worktop')) {
    const lead = leader(group, 'worktop');
    const { bottom, top } = lead.pieces.worktop!;
    for (const unit of group) {
      drop(unit, 'worktop');
      // Slightly higher or lower units (an island at 92 cm next to a run at 90 cm) take the run's height:
      // their body ends exactly under the joined worktop
      const own = unit.pieces.worktop!;
      const base = unit.object.elevation;
      if (Math.abs(own.top - top) > 0.01 && own.bottom - base > 1) heightFactors.set(unit.object.id, (bottom - base) / (own.bottom - base));
    }
    surfaces.push(surfaceOf(group, 'worktop', lead, bottom, top));
  }

  // Plinths of units drawn at another height move with them
  units = units.map((unit) => {
    const factor = heightFactors.get(unit.object.id);
    const plinth = unit.pieces.plinth;
    if (!factor || !plinth) return unit;
    const base = unit.object.elevation;
    return { ...unit, pieces: { ...unit.pieces, plinth: { ...plinth, bottom: base + (plinth.bottom - base) * factor, top: base + (plinth.top - base) * factor } } };
  });
  for (const group of groups(units, 'plinth')) {
    const lead = leader(group, 'plinth');
    for (const unit of group) drop(unit, 'plinth');
    surfaces.push(surfaceOf(group, 'plinth', lead, lead.pieces.plinth!.bottom, lead.pieces.plinth!.top));
  }

  const items = new Map<Id, CatalogItem>();
  for (const unit of units) {
    const dropped = roles.get(unit.object.id);
    if (dropped) items.set(unit.object.id, joinedVariant(unit.item, dropped, heightFactors.get(unit.object.id)));
  }
  return { items, surfaces };
}
