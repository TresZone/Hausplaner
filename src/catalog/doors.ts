import type { DoorFinish, DoorStyle, FrameColor, Opening, Room, Wall } from '../model/types';
import { outerSide } from '../model/roofWall';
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
  { id: 'garage', name: 'Garagentor', description: 'Sektionaltor: fährt beim Öffnen nach oben unter die Decke', thickness: 4, defaultFinish: 'white' },
  { id: 'terrace', name: 'Terrassentür', description: 'Glastür mit schmalem Rahmen, wie ein bodentiefes Fenster', thickness: 7, defaultFinish: 'white' },
  { id: 'sliding', name: 'Schiebetür', description: 'Läuft vor der Wand zur Seite, braucht keinen Platz zum Aufschwenken', thickness: 4, defaultFinish: 'white' },
  {
    id: 'lift-slide',
    name: 'Hebeschiebetür',
    description: 'Große Glastür zur Terrasse: ein Flügel steht fest, der andere schiebt sich davor',
    thickness: 6,
    defaultFinish: 'white',
  },
  { id: 'passage', name: 'Durchgang', description: 'Offen, ohne Tür und Rahmen: die Wand hört hier einfach auf', thickness: 0, defaultFinish: 'white' },
];

/** Usual size of a new lift-and-slide door and terrace door (cm): much larger than a room door. */
export const LIFT_SLIDE_DOOR_SIZE = { width: 240, height: 215 } as const;
export const TERRACE_DOOR_SIZE = { width: 101, height: 215 } as const;

/** Doors that slide instead of swinging: the leaf moves along the wall. */
export const isSlidingStyle = (style: DoorStyle): boolean => style === 'sliding' || style === 'lift-slide';
/** An open doorway without leaf and frame (format 23): nothing to open, nothing in the way. */
export const isPassage = (opening: Pick<Opening, 'kind' | 'doorStyle'>): boolean => opening.kind === 'door' && opening.doorStyle === 'passage';
/** Glass doors with a window-like frame: their frame colors are chosen inside and outside, like windows. */
export const hasFrameColors = (style: DoorStyle): boolean => style === 'terrace' || style === 'lift-slide';
/** Doors that move like a garage door or a slide, not around a hinge (see viewer3d/doors.ts). */
export const isMovingHolderStyle = (style: DoorStyle): boolean => style === 'garage' || isSlidingStyle(style);
/**
 * How a door is when the house is shown: doors start open as drawn in the plan, but a garage door and a
 * lift-and-slide door (the house seen from outside) start closed.
 */
export const doorStartsOpen = (style: DoorStyle): boolean => style !== 'garage' && style !== 'lift-slide';
/** Motor-driven doors move slowly. */
export const doorMovesSlowly = (style: DoorStyle): boolean => style === 'garage';

// ---------------------------------------------------------------- frame colors (windows, glass doors)

export interface FrameColorInfo {
  readonly id: FrameColor;
  readonly name: string;
  readonly color: string;
  readonly roughness: number;
  readonly wood?: boolean;
}

export const FRAME_COLORS: readonly FrameColorInfo[] = [
  { id: 'white', name: 'Weiß', color: '#f6f5f1', roughness: 0.4 },
  { id: 'grey', name: 'Silbergrau', color: '#a9acaf', roughness: 0.35 },
  { id: 'anthracite', name: 'Anthrazit', color: '#383b40', roughness: 0.38 },
  { id: 'black', name: 'Schwarz', color: '#1d1e20', roughness: 0.4 },
  { id: 'oak', name: 'Eiche', color: '#b98d5f', roughness: 0.55, wood: true },
];

export const isFrameColor = (value: unknown): value is FrameColor => FRAME_COLORS.some((color) => color.id === value);
export const frameColorInfo = (color: FrameColor | undefined): FrameColorInfo =>
  FRAME_COLORS.find((info) => info.id === color) ?? FRAME_COLORS[0]!;

/**
 * Frame colors of a window or glass door on each side of the wall: `left` is the wall's left side (+normal).
 * The outside of the house is the side without a room; between two rooms (or with none) both sides get the
 * inside color.
 */
export function frameColorsBySide(
  wall: Wall,
  opening: Pick<Opening, 'offset' | 'frameInside' | 'frameOutside'>,
  rooms: readonly Room[],
): { left: FrameColor; right: FrameColor } {
  const inside = opening.frameInside ?? 'white';
  const outside = opening.frameOutside ?? 'white';
  const sides = doorSides(wall, opening, rooms);
  if (!isOuterDoor(sides)) return { left: inside, right: inside };
  return sides.left ? { left: inside, right: outside } : { left: outside, right: inside };
}

/** Usual size of a single garage door (cm): what a new garage door gets when the opening is smaller. */
export const GARAGE_DOOR_SIZE = { width: 250, height: 212.5 } as const;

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
  const outer = outerSide(wall);
  return { left: outer !== 'left' && inRoom(1), right: outer !== 'right' && inRoom(-1) };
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
/** Frame of a terrace door and of windows (cm): width of the profiles, depth across the wall, threshold. */
export const TERRACE_FRAME_WIDTH = 6;
export const TERRACE_FRAME_DEPTH = 8;
export const TERRACE_THRESHOLD = 2;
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
  readonly wallHeight: number;
  readonly openingWidth: number;
  readonly openingHeight: number;
  /** Shut until somebody opens it, as it is drawn in the plan (gates); other hinged doors start open. */
  readonly startsClosed?: boolean;
  /** What it is called on the buttons, if not "Tür". */
  readonly name?: string;
}

/** Leaf and frame of a door; null for windows and open passages. */
export function doorLayout(wall: Wall, opening: Opening, rooms: readonly Room[]): DoorLayout | null {
  if (opening.kind !== 'door' || isPassage(opening)) return null;
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
  if (length < 1e-6) return null;
  const direction = normalize(sub(wall.end, wall.start));
  const normal = perp(direction);
  const center = add(wall.start, scale(direction, opening.offset));
  const sides = doorSides(wall, opening, rooms);
  const style = resolveDoorStyle(opening, sides);
  const finish = resolveDoorFinish(opening, style);
  // Outside of a front door: the side without a room
  const outsideSide = isOuterDoor(sides) ? (sides.left ? -1 : 1) : 0;
  if (style === 'garage') return garageDoorLayout(wall, opening, center, direction, normal, sides, finish, outsideSide);
  if (style === 'sliding') return slidingDoorLayout(wall, opening, center, direction, normal, finish, outsideSide);
  if (style === 'lift-slide') return liftSlideLayout(wall, opening, center, direction, normal, finish, outsideSide);
  const side = opening.swingFlipped ? -1 : 1;
  const swing = scale(normal, side);
  const hingeSign = opening.hingeFlipped ? 1 : -1;
  // A terrace door hangs in a window-like frame in the middle of the wall, not at the wall face
  const terrace = style === 'terrace';
  const lining = Math.min(terrace ? TERRACE_FRAME_WIDTH : DOOR_LINING, opening.width / 6);
  const inner = opening.width / 2 - lining - DOOR_GAP;
  const face = terrace ? Math.min(TERRACE_FRAME_DEPTH, wall.thickness) / 2 : wall.thickness / 2;
  const hinge = add(add(center, scale(direction, hingeSign * inner)), scale(swing, face));
  const thickness = Math.max(1, Math.min(doorStyleInfo(style).thickness, wall.thickness - 1));
  const bottom = terrace ? TERRACE_THRESHOLD + DOOR_GAP : DOOR_FLOOR_GAP;
  const height = Math.max(10, opening.height - lining - DOOR_GAP - bottom);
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
    bottom,
    outside: outsideSide === 0 ? 0 : outsideSide === side ? 1 : -1,
    wallThickness: wall.thickness,
    wallHeight: wall.height,
    openingWidth: opening.width,
    openingHeight: opening.height,
  };
}

// ---------------------------------------------------------------- garage doors

/** How far a garage door reaches past the opening on the sides and at the top (cm): it hangs behind the wall. */
export const GARAGE_DOOR_OVERLAP = 4;
/** Gap between the wall face and a garage door (cm). */
const GARAGE_DOOR_WALL_GAP = 0.5;
/** Largest radius of the bend where the door's track turns from upright to level (cm). */
const GARAGE_TRACK_RADIUS = 30;

/**
 * Garage door (sectional door). It hangs on the room side of the wall, just in front of the wall face, and
 * runs into the room by default (`swingFlipped` sends it to the other side; without a room on either side it
 * runs to the wall's left side like other doors). `hinge` is the middle of the closed door's lower edge on
 * the wall face, `swing` points away from the wall into the side it runs to.
 */
function garageDoorLayout(
  wall: Wall,
  opening: Opening,
  center: Vec2,
  direction: Vec2,
  normal: Vec2,
  sides: DoorSides,
  finish: DoorFinish,
  outsideSide: number,
): DoorLayout {
  const roomSide = sides.left === sides.right ? 1 : sides.left ? 1 : -1;
  const side = opening.swingFlipped ? -roomSide : roomSide;
  const swing = scale(normal, side);
  const thickness = doorStyleInfo('garage').thickness;
  // The bottom seal sits on the floor when closed and rises with the first panel.
  const bottom = 0;
  return {
    openingId: opening.id,
    style: 'garage',
    finish,
    center,
    direction,
    hinge: add(center, scale(swing, wall.thickness / 2 + GARAGE_DOOR_WALL_GAP)),
    closed: direction,
    swing,
    width: opening.width + 2 * GARAGE_DOOR_OVERLAP,
    // Up to the wall top at most: there it would run into the ceiling
    height: Math.max(10, Math.min(opening.height + GARAGE_DOOR_OVERLAP, wall.height - 1) - bottom),
    thickness,
    bottom,
    outside: outsideSide === 0 ? 0 : outsideSide === side ? 1 : -1,
    wallThickness: wall.thickness,
    wallHeight: wall.height,
    openingWidth: opening.width,
    openingHeight: opening.height,
  };
}

// ---------------------------------------------------------------- sliding doors

/** How far a sliding door reaches past the opening on each side and at the top (cm). */
export const SLIDING_DOOR_OVERLAP = 5;
/** Gap between the wall face and a sliding door (cm): room for the rail's holder. */
export const SLIDING_DOOR_WALL_GAP = 1.5;
/** Width of the frame of a lift-and-slide door (cm). */
export const LIFT_SLIDE_FRAME = 7;
/** How far the two panes of a lift-and-slide door overlap in the middle when closed (cm). */
export const LIFT_SLIDE_PANE_OVERLAP = 4;

/**
 * Sliding door in front of the wall. It hangs on the wall face of the swing side (`swingFlipped` picks the
 * other face) and slides towards the hinge side (`hingeFlipped` picks the other way). `hinge` is the middle
 * of the closed leaf's lower edge on its wall-side face, `closed` the direction it slides to when opened,
 * `swing` points away from the wall.
 */
function slidingDoorLayout(
  wall: Wall,
  opening: Opening,
  center: Vec2,
  direction: Vec2,
  normal: Vec2,
  finish: DoorFinish,
  outsideSide: number,
): DoorLayout {
  const side = opening.swingFlipped ? -1 : 1;
  const swing = scale(normal, side);
  const slide = scale(direction, opening.hingeFlipped ? 1 : -1);
  const bottom = DOOR_FLOOR_GAP;
  const top = Math.min(opening.height + SLIDING_DOOR_OVERLAP, wall.height - 8);
  return {
    openingId: opening.id,
    style: 'sliding',
    finish,
    center,
    direction,
    hinge: add(center, scale(swing, wall.thickness / 2 + SLIDING_DOOR_WALL_GAP)),
    closed: slide,
    swing,
    width: opening.width + 2 * SLIDING_DOOR_OVERLAP,
    height: Math.max(10, top - bottom),
    thickness: doorStyleInfo('sliding').thickness,
    bottom,
    outside: outsideSide === 0 ? 0 : outsideSide === side ? 1 : -1,
    wallThickness: wall.thickness,
    wallHeight: wall.height,
    openingWidth: opening.width,
    openingHeight: opening.height,
  };
}

/**
 * Lift-and-slide door: a frame in the wall opening with two glass panes. The fixed pane stands on the
 * outer track, the sliding one on the inner track and slides in front of the fixed one. `hinge` is the
 * middle of the opening, `closed` the direction the sliding pane moves to (`hingeFlipped` picks the other
 * way), `swing` points to the inside of the house. `width` is the width of one pane.
 */
function liftSlideLayout(
  wall: Wall,
  opening: Opening,
  center: Vec2,
  direction: Vec2,
  normal: Vec2,
  finish: DoorFinish,
  outsideSide: number,
): DoorLayout {
  // Inside is the side with the room; with rooms on both sides (or none) the wall's left side
  const insideSign = outsideSide === 0 ? 1 : -outsideSide;
  const swing = scale(normal, insideSign);
  const inner = Math.max(20, opening.width - 2 * LIFT_SLIDE_FRAME);
  const height = Math.max(10, opening.height - 2 * LIFT_SLIDE_FRAME);
  return {
    openingId: opening.id,
    style: 'lift-slide',
    finish,
    center,
    direction,
    hinge: center,
    closed: scale(direction, opening.hingeFlipped ? 1 : -1),
    swing,
    width: inner / 2 + LIFT_SLIDE_PANE_OVERLAP / 2,
    height,
    thickness: doorStyleInfo('lift-slide').thickness,
    bottom: LIFT_SLIDE_FRAME,
    outside: outsideSide === 0 ? 0 : -1,
    wallThickness: wall.thickness,
    wallHeight: wall.height,
    openingWidth: opening.width,
    openingHeight: opening.height,
  };
}

/** How far a sliding leaf or pane moves when fully open (cm). */
export function slideTravel(layout: DoorLayout): number {
  if (layout.style === 'lift-slide') return layout.width - LIFT_SLIDE_PANE_OVERLAP;
  return layout.openingWidth;
}

/**
 * Footprint of a sliding door at `openness` (0 = closed, 1 = open), plan cm. A sliding door: its leaf in
 * front of the wall. A lift-and-slide door: the part of the doorway still closed by glass (from the fixed
 * pane's jamb to the sliding pane's edge), through the whole wall.
 */
export function slidingDoorFootprint(layout: DoorLayout, openness: number): [Vec2, Vec2, Vec2, Vec2] {
  const shift = scale(layout.closed, Math.max(0, Math.min(1, openness)) * slideTravel(layout));
  if (layout.style === 'lift-slide') {
    const half = layout.openingWidth / 2 - LIFT_SLIDE_FRAME;
    const fixedJamb = add(layout.center, scale(layout.closed, half));
    const movingEdge = add(add(layout.center, scale(layout.closed, -half)), shift);
    const across = scale(layout.swing, layout.wallThickness / 2);
    return [sub(fixedJamb, across), sub(movingEdge, across), add(movingEdge, across), add(fixedJamb, across)];
  }
  const middle = add(layout.hinge, shift);
  const half = scale(layout.closed, layout.width / 2);
  const depth = scale(layout.swing, layout.thickness);
  const a = sub(middle, half);
  const b = add(middle, half);
  return [a, b, add(b, depth), add(a, depth)];
}

/** One section of a garage door: lower edge on the track and how far it leans towards the room. */
export interface GarageSectionPose {
  /** Height of the section's lower edge above the floor (cm). */
  readonly y: number;
  /** Distance of the lower edge from the closed door's plane, towards the side the door runs to (cm). */
  readonly z: number;
  /** Lean from upright (0) to level under the ceiling (π/2), radians. */
  readonly tilt: number;
  /** Height of the section (cm). */
  readonly height: number;
}

/** Number of sections of a garage door: about 50 cm each, like real sectional doors. */
export function garageSectionCount(layout: DoorLayout): number {
  return Math.max(3, Math.min(8, Math.round(layout.height / 50)));
}

/**
 * Radius of the bend of the track above the opening (cm). It needs room between the door's top and the
 * ceiling; with little room the bend gets tighter.
 */
export function garageTrackRadius(layout: DoorLayout): number {
  const room = layout.wallHeight - (layout.bottom + layout.height) - 2;
  return Math.max(3, Math.min(GARAGE_TRACK_RADIUS, room));
}

/** Point of the track `s` cm along it from the closed door's lower edge: up, round the bend, then level. */
export function garageTrackPoint(layout: DoorLayout, s: number): { y: number; z: number } {
  const h = layout.height;
  const r = garageTrackRadius(layout);
  const bend = (Math.PI / 2) * r;
  if (s <= h) return { y: layout.bottom + s, z: 0 };
  if (s <= h + bend) {
    const angle = (s - h) / r;
    return { y: layout.bottom + h + r * Math.sin(angle), z: r * (1 - Math.cos(angle)) };
  }
  return { y: layout.bottom + h + r, z: r + (s - h - bend) };
}

/**
 * Where each section of a garage door is when it is `openness` open (0 = closed, 1 = open), from the
 * bottom section up. Fully open, the lowest section has just passed the bend, so the opening is free.
 */
export function garageSectionPoses(layout: DoorLayout, openness: number): GarageSectionPose[] {
  const count = garageSectionCount(layout);
  const height = layout.height / count;
  const travel = layout.height + (Math.PI / 2) * garageTrackRadius(layout);
  const shift = Math.max(0, Math.min(1, openness)) * travel;
  return Array.from({ length: count }, (_, i) => {
    const s = shift + i * height;
    const lower = garageTrackPoint(layout, s);
    const upper = garageTrackPoint(layout, s + height);
    return { y: lower.y, z: lower.z, tilt: Math.atan2(upper.z - lower.z, upper.y - lower.y), height };
  });
}

/** Height of a garage door's lower edge above the floor (cm) when it is `openness` open. */
export function garageDoorClearance(layout: DoorLayout, openness: number): number {
  return garageSectionPoses(layout, openness)[0]?.y ?? layout.bottom;
}

/** Footprint of the leaf opened by `angle` (radians, 0 = closed), in plan cm. Convex, four corners. */
export function doorLeafFootprint(layout: DoorLayout, angle: number): [Vec2, Vec2, Vec2, Vec2] {
  if (layout.style === 'garage') return garageDoorFootprint(layout);
  if (isSlidingStyle(layout.style)) return slidingDoorFootprint(layout, angle / DOOR_OPEN_ANGLE);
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

/**
 * What a garage door closes off in the plan (cm): the whole doorway through the wall up to the door's room
 * side. Its height range follows the door's lower edge (see garageDoorClearance).
 */
export function garageDoorFootprint(layout: DoorLayout): [Vec2, Vec2, Vec2, Vec2] {
  const half = layout.openingWidth / 2;
  const back = scale(layout.swing, -layout.wallThickness / 2);
  const front = sub(layout.hinge, layout.center);
  const toFront = add(front, scale(layout.swing, layout.thickness));
  const a = add(layout.center, scale(layout.direction, -half));
  const b = add(layout.center, scale(layout.direction, half));
  return [add(a, back), add(b, back), add(b, toFront), add(a, toFront)];
}
