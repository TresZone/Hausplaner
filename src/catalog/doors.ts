import type { DoorFinish, DoorStyle, Opening, Room, Wall } from '../model/types';
import { pointInPolygon } from '../utils/geometry';
import { type Vec2, add, normalize, perp, scale, sub } from '../utils/vec2';

/**
 * Door designs and finishes (format version 3) plus the layout of a door in the plan:
 * where the hinge is, which way the leaf swings and how big it is. The 3D view (viewer3d/doors.ts)
 * and the walking physics (viewer3d/walk/physics.ts) both use this layout, so what you see and
 * what you bump into always match.
 */

export interface DoorStyleInfo {
  readonly id: DoorStyle;
  readonly name: string;
  readonly description: string;
  /** Thickness of the leaf (cm). */
  readonly thickness: number;
  readonly defaultFinish: DoorFinish;
}

export const DOOR_STYLES: readonly DoorStyleInfo[] = [
  { id: 'flat', name: 'Glatt', description: 'Schlichtes, glattes Türblatt', thickness: 4, defaultFinish: 'white' },
  { id: 'panels', name: 'Kassette', description: 'Vier erhabene Felder, klassisch', thickness: 4, defaultFinish: 'white' },
  { id: 'country', name: 'Landhaus', description: 'Senkrechte Bretter mit Querleisten', thickness: 4, defaultFinish: 'oak' },
  { id: 'glass', name: 'Glas', description: 'Großer Ausschnitt mit satiniertem Glas', thickness: 4, defaultFinish: 'white' },
  { id: 'entrance', name: 'Haustür', description: 'Dicke Haustür mit Glasstreifen und Stoßgriff', thickness: 7, defaultFinish: 'anthracite' },
];

export interface DoorFinishInfo {
  readonly id: DoorFinish;
  readonly name: string;
  /** CSS hex color (for wood: the tint of the generated wood grain). */
  readonly color: string;
  readonly roughness: number;
  /** Wood grain in the realistic view instead of smooth lacquer. */
  readonly wood?: boolean;
}

export const DOOR_FINISHES: readonly DoorFinishInfo[] = [
  { id: 'white', name: 'Weiß', color: '#f4f2ec', roughness: 0.42 },
  { id: 'grey', name: 'Hellgrau', color: '#c4c3be', roughness: 0.42 },
  { id: 'oak', name: 'Eiche', color: '#c49d70', roughness: 0.55, wood: true },
  { id: 'walnut', name: 'Nussbaum', color: '#6e4b33', roughness: 0.5, wood: true },
  { id: 'anthracite', name: 'Anthrazit', color: '#3b3e43', roughness: 0.38 },
];

export const isDoorStyle = (value: unknown): value is DoorStyle => DOOR_STYLES.some((style) => style.id === value);
export const isDoorFinish = (value: unknown): value is DoorFinish => DOOR_FINISHES.some((finish) => finish.id === value);

export const doorStyleInfo = (style: DoorStyle): DoorStyleInfo => DOOR_STYLES.find((info) => info.id === style) ?? DOOR_STYLES[0]!;
export const doorFinishInfo = (finish: DoorFinish): DoorFinishInfo =>
  DOOR_FINISHES.find((info) => info.id === finish) ?? DOOR_FINISHES[0]!;

/** Which side of the wall at the door has a room: +1 = wall's left side (+normal), −1 = right side. */
export interface DoorSides {
  readonly left: boolean;
  readonly right: boolean;
}

/** Looks for rooms right in front of and behind the door (not somewhere else along the wall). */
export function doorSides(wall: Wall, opening: Pick<Opening, 'offset'>, rooms: readonly Room[]): DoorSides {
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
  if (length < 1e-6) return { left: false, right: false };
  const direction = normalize(sub(wall.end, wall.start));
  const center = add(wall.start, scale(direction, opening.offset));
  const reach = wall.thickness / 2 + 4;
  const inRoom = (side: 1 | -1) => {
    const point = add(center, scale(perp(direction), side * reach));
    return rooms.some((room) => pointInPolygon(point, room.polygon));
  };
  return { left: inRoom(1), right: inRoom(-1) };
}

/** A door with a room on one side only leads outside. */
export const isOuterDoor = (sides: DoorSides): boolean => sides.left !== sides.right;

/** Design in use: the chosen one, or automatically a front door in outer walls and a plain door inside. */
export function resolveDoorStyle(opening: Pick<Opening, 'doorStyle'>, sides: DoorSides): DoorStyle {
  return opening.doorStyle ?? (isOuterDoor(sides) ? 'entrance' : 'flat');
}

export function resolveDoorFinish(opening: Pick<Opening, 'doorFinish'>, style: DoorStyle): DoorFinish {
  return opening.doorFinish ?? doorStyleInfo(style).defaultFinish;
}

/** Thickness of the door lining (the boards covering the sides of the wall opening, cm). */
export const DOOR_LINING = 2.5;
/** Gap around the leaf (cm). */
export const DOOR_GAP = 0.3;
/** Gap between leaf and floor (cm). */
export const DOOR_FLOOR_GAP = 1;
/** Angle of an open door (radians): opened by 90°, like the symbol in the plan. */
export const DOOR_OPEN_ANGLE = Math.PI / 2;

/**
 * A door in the plan (cm). The leaf turns around `hinge`, a point on the wall face of the side it opens to.
 * Closed, it reaches from the hinge along `closed` (towards the other jamb) and is `thickness` deep, back
 * into the wall (−`swing`). Opened by an angle a, its direction is cos(a)·closed + sin(a)·swing.
 */
export interface DoorLayout {
  readonly openingId: string;
  readonly style: DoorStyle;
  readonly finish: DoorFinish;
  /** Center of the opening on the wall's center line. */
  readonly center: Vec2;
  /** Unit vector along the wall (start → end). */
  readonly direction: Vec2;
  readonly hinge: Vec2;
  /** Unit vector from the hinge towards the other jamb. */
  readonly closed: Vec2;
  /** Unit vector across the wall towards the side the door opens to. */
  readonly swing: Vec2;
  /** Leaf size (cm). */
  readonly width: number;
  readonly height: number;
  readonly thickness: number;
  /** Lower edge of the leaf above the floor (cm). */
  readonly bottom: number;
  /** Which side the house's outside is on, for front doors: +1 = swing side, −1 = the other side, 0 = none. */
  readonly outside: 1 | -1 | 0;
  readonly wallThickness: number;
  readonly openingWidth: number;
  readonly openingHeight: number;
}

export function doorLayout(wall: Wall, opening: Opening, rooms: readonly Room[]): DoorLayout | null {
  if (opening.kind !== 'door') return null;
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
  if (length < 1e-6) return null;
  const direction = normalize(sub(wall.end, wall.start));
  const normal = perp(direction);
  const center = add(wall.start, scale(direction, opening.offset));
  const sides = doorSides(wall, opening, rooms);
  const style = resolveDoorStyle(opening, sides);
  const finish = resolveDoorFinish(opening, style);
  const side = opening.swingFlipped ? -1 : 1;
  const swing = scale(normal, side);
  const hingeSign = opening.hingeFlipped ? 1 : -1;
  const lining = Math.min(DOOR_LINING, opening.width / 6);
  const inner = opening.width / 2 - lining - DOOR_GAP;
  const hinge = add(add(center, scale(direction, hingeSign * inner)), scale(swing, wall.thickness / 2));
  const thickness = Math.max(1, Math.min(doorStyleInfo(style).thickness, wall.thickness - 1));
  const height = Math.max(10, opening.height - lining - DOOR_GAP - DOOR_FLOOR_GAP);
  // Outside of a front door: the side without a room
  const outsideSide = isOuterDoor(sides) ? (sides.left ? -1 : 1) : 0;
  return {
    openingId: opening.id,
    style,
    finish,
    center,
    direction,
    hinge,
    closed: scale(direction, -hingeSign),
    swing,
    width: Math.max(10, 2 * inner),
    height,
    thickness,
    bottom: DOOR_FLOOR_GAP,
    outside: outsideSide === 0 ? 0 : outsideSide === side ? 1 : -1,
    wallThickness: wall.thickness,
    openingWidth: opening.width,
    openingHeight: opening.height,
  };
}

/** Footprint of the leaf opened by `angle` (radians, 0 = closed), in plan cm. Convex, four corners. */
export function doorLeafFootprint(layout: DoorLayout, angle: number): [Vec2, Vec2, Vec2, Vec2] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const along = add(scale(layout.closed, cos), scale(layout.swing, sin));
  // Thickness points back into the wall when closed and turns with the leaf
  const depth = add(scale(layout.swing, -cos), scale(layout.closed, sin));
  const tip = add(layout.hinge, scale(along, layout.width));
  return [
    layout.hinge,
    tip,
    add(tip, scale(depth, layout.thickness)),
    add(layout.hinge, scale(depth, layout.thickness)),
  ];
}
