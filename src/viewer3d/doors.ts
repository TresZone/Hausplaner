import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  DOOR_GAP,
  DOOR_LINING,
  DOOR_OPEN_ANGLE,
  type DoorLayout,
  LIFT_SLIDE_FRAME,
  LIFT_SLIDE_PANE_OVERLAP,
  TERRACE_FRAME_DEPTH,
  TERRACE_FRAME_WIDTH,
  TERRACE_THRESHOLD,
  garageSectionCount,
  garageSectionPoses,
  slideTravel,
} from '../catalog/doors';
import { perp } from '../utils/vec2';
import { pose, type VertexRange } from './meshMotion';
import { CM } from './meshBuilder';

/**
 * 3D doors (built from the layout in catalog/doors.ts): a lining with casings around the wall opening
 * (static, merged for all doors) and a leaf that turns around its hinge. The leaf is a small group, so
 * opening and closing only changes one rotation – nothing has to be rebuilt.
 *
 * Leaf coordinates while building (cm): x from the hinge (0) to the latch edge, y up from the floor,
 * z across the leaf: 0 is the face on the side the door opens to, −thickness the other face.
 */

/** userData key of a leaf's pivot: `{ id, sign }`, turned by `sign * angle` around its y axis. */
export const DOOR_PIVOT = 'doorPivot';

/**
 * userData key of the holder of a door that moves without a hinge: `{ id, layout }`. Garage doors (their
 * sections follow the track), sliding doors and lift-and-slide doors (their leaf slides); see applyMovingDoor.
 */
export const GARAGE_DOOR = 'garageDoor';

export interface GarageDoorData {
  readonly id: string;
  readonly layout: DoorLayout;
}

export interface DoorPivotData {
  readonly id: string;
  /** Rotation of the pivot for an opening angle a is `sign * a` (depends on the leaf's mirror side). */
  readonly sign: 1 | -1;
  readonly press: (angle: number) => void;
  /** See DoorLayout.startsClosed. */
  readonly startsClosed?: boolean;
}

export interface DoorMaterials {
  /** Leaf (and for glass doors with frame colors: the frame on the inside). */
  readonly leaf: THREE.Material;
  readonly glass: THREE.Material;
  readonly handle: THREE.Material;
  /** Glass doors with frame colors: the frame on the outside of the house (default: `leaf`). */
  readonly outer?: THREE.Material;
}

/** Width of the casings (architraves) on the wall faces and how far they stand out (cm). */
const CASING_WIDTH = 7;
const CASING_DEPTH = 1.2;
/** Height of door handles above the floor (cm), as usual in Germany. */
const HANDLE_HEIGHT = 105;
const HANDLE_FROM_EDGE = 6.5;
function spindle(layout: DoorLayout) {
  return { x: layout.width - HANDLE_FROM_EDGE, y: Math.min(HANDLE_HEIGHT, layout.bottom + layout.height - 20) };
}

export interface Parts {
  leaf: THREE.BufferGeometry[];
  glass: THREE.BufferGeometry[];
  metal: THREE.BufferGeometry[];
  levers: THREE.BufferGeometry[];
  /** Frame parts on the outside of the house (glass doors with frame colors), in the outside color. */
  outer: THREE.BufferGeometry[];
}

const emptyParts = (): Parts => ({ leaf: [], glass: [], metal: [], levers: [], outer: [] });

/** Box between two corners (cm), with texture coordinates in meters and the wood grain running up. */
function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(Math.abs(x1 - x0) * CM, Math.abs(y1 - y0) * CM, Math.abs(z1 - z0) * CM);
  geometry.translate(((x0 + x1) / 2) * CM, ((y0 + y1) / 2) * CM, ((z0 + z1) / 2) * CM);
  return geometry;
}

/** Cylinder along an axis, centered at (x, y, z) cm. */
function cylinder(radius: number, length: number, axis: 'x' | 'y' | 'z', x: number, y: number, z: number): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(radius * CM, radius * CM, length * CM, 16);
  if (axis === 'x') geometry.rotateZ(Math.PI / 2);
  if (axis === 'z') geometry.rotateX(Math.PI / 2);
  geometry.translate(x * CM, y * CM, z * CM);
  return geometry;
}

/** World-size texture coordinates (meters) with the grain along the height on the large faces. */
export function doorUVs(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const nz = Math.abs(normal.getZ(i));
    if (ny >= nx && ny >= nz) {
      uv[i * 2] = position.getX(i);
      uv[i * 2 + 1] = position.getZ(i);
    } else if (nx >= nz) {
      uv[i * 2] = position.getZ(i);
      uv[i * 2 + 1] = position.getY(i);
    } else {
      uv[i * 2] = position.getX(i);
      uv[i * 2 + 1] = position.getY(i);
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

function merge(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geometries.length === 0) return null;
  const merged = mergeGeometries(geometries);
  for (const geometry of geometries) geometry.dispose();
  return merged;
}

// ---------------------------------------------------------------- leaf designs

/** Plain leaf. */
function flatLeaf(parts: Parts, w: number, b: number, h: number, t: number): void {
  parts.leaf.push(box(0, w, b, b + h, -t, 0));
}

/**
 * Frame of stiles and rails at full thickness around recessed fields; `fields` lists the field rectangles
 * [x0, x1, y0, y1]. Each field gets a raised center panel when `raised` is set.
 */
function framedLeaf(parts: Parts, w: number, b: number, h: number, t: number, fields: Array<[number, number, number, number]>, raised: boolean): void {
  // Thin core behind the fields: recessed by 1.2 cm on both faces
  parts.leaf.push(box(0, w, b, b + h, -t + 1.2, -1.2));
  // Solid frame: horizontal bands between the fields, vertical bands between fields in a row
  const ys = [...new Set(fields.flatMap(([, , y0, y1]) => [y0, y1]))].sort((p, q) => p - q);
  const bands: Array<[number, number]> = [];
  let cursor = b;
  for (const y of ys) {
    const inField = fields.some(([, , y0, y1]) => y > y0 + 1e-6 && y <= y1 + 1e-6 && cursor >= y0 - 1e-6);
    if (!inField && y - cursor > 1e-6) bands.push([cursor, y]);
    cursor = y;
  }
  if (b + h - cursor > 1e-6) bands.push([cursor, b + h]);
  for (const [y0, y1] of bands) parts.leaf.push(box(0, w, y0, y1, -t, 0));
  // Vertical parts of the frame next to each field
  for (const [x0, x1, y0, y1] of fields) {
    const left = fields.filter(([, fx1, fy0]) => fy0 === y0 && fx1 <= x0 + 1e-6).reduce((max, [, fx1]) => Math.max(max, fx1), 0);
    // Vertical parts reach a little into the bands above and below, so no light seams show
    if (x0 - left > 1e-6) parts.leaf.push(box(left, x0, y0 - 0.1, y1 + 0.1, -t, 0));
    const isLast = !fields.some(([fx0, , fy0]) => fy0 === y0 && fx0 >= x1 - 1e-6);
    if (isLast && w - x1 > 1e-6) parts.leaf.push(box(x1, w, y0 - 0.1, y1 + 0.1, -t, 0));
    if (raised) {
      const inset = Math.min(4, (x1 - x0) / 4, (y1 - y0) / 4);
      parts.leaf.push(box(x0 + inset, x1 - inset, y0 + inset, y1 - inset, -t + 0.6, -0.6));
    }
  }
}

/** Classic door with four raised fields (two narrow ones at the top). */
function panelLeaf(parts: Parts, w: number, b: number, h: number, t: number): void {
  const stile = Math.min(12, w / 6);
  const middle = (w - 2 * stile) / 2;
  const mullion = Math.min(10, middle / 3);
  const fieldWidth = middle - mullion / 2;
  const bottomRail = Math.min(22, h / 8);
  const topRail = Math.min(12, h / 12);
  const lock = b + Math.min(h * 0.55, HANDLE_HEIGHT + 10);
  const lockRail = 14;
  const columns: Array<[number, number]> = [
    [stile, stile + fieldWidth],
    [w - stile - fieldWidth, w - stile],
  ];
  const fields: Array<[number, number, number, number]> = [];
  for (const [x0, x1] of columns) {
    fields.push([x0, x1, b + bottomRail, lock - lockRail / 2]);
    fields.push([x0, x1, lock + lockRail / 2, b + h - topRail]);
  }
  framedLeaf(parts, w, b, h, t, fields, true);
}

/** Large frosted glass inset with glazing beads, solid at the bottom. */
function glassLeaf(parts: Parts, w: number, b: number, h: number, t: number): void {
  const stile = Math.min(13, w / 5);
  const x0 = stile;
  const x1 = w - stile;
  const y0 = b + Math.min(24, h / 7);
  const y1 = b + h - Math.min(13, h / 12);
  framedLeaf(parts, w, b, h, t, [[x0, x1, y0, y1]], false);
  // No core behind the glass: replace the framed leaf's core with core pieces around the glass
  const core = parts.leaf.shift();
  core?.dispose();
  parts.glass.push(box(x0, x1, y0, y1, -t / 2 - 0.4, -t / 2 + 0.4));
  // Glazing beads on both faces
  const bead = 1.6;
  for (const [z0, z1] of [[-1.6, -0.2], [-t + 0.2, -t + 1.6]] as const) {
    parts.leaf.push(box(x0, x1, y0, y0 + bead, z0, z1), box(x0, x1, y1 - bead, y1, z0, z1));
    parts.leaf.push(box(x0, x0 + bead, y0 + bead, y1 - bead, z0, z1), box(x1 - bead, x1, y0 + bead, y1 - bead, z0, z1));
  }
}

/** Country style: vertical boards with small gaps and two cross ledges on both faces. */
function countryLeaf(parts: Parts, w: number, b: number, h: number, t: number): void {
  parts.leaf.push(box(0, w, b, b + h, -t + 1, -1));
  const count = Math.max(3, Math.round(w / 12));
  const width = w / count;
  for (let i = 0; i < count; i++) parts.leaf.push(box(i * width + 0.3, (i + 1) * width - 0.3, b, b + h, -t, 0));
  const ledge = Math.min(12, h / 10);
  for (const y of [b + h * 0.12, b + h * 0.88 - ledge]) {
    parts.leaf.push(box(3, w - 3, y, y + ledge, 0, 1.2), box(3, w - 3, y, y + ledge, -t - 1.2, -t));
  }
}

/** Front door: thick leaf with a narrow vertical glass strip. */
function entranceLeaf(parts: Parts, w: number, b: number, h: number, t: number): void {
  const strip = Math.min(13, w / 6);
  const x0 = Math.max(10, w * 0.2);
  const x1 = x0 + strip;
  const y0 = b + Math.min(30, h / 6);
  const y1 = b + h - Math.min(30, h / 6);
  parts.leaf.push(box(0, x0, b, b + h, -t, 0), box(x1, w, b, b + h, -t, 0));
  // Pieces overlap a little, so no light seams show between them
  parts.leaf.push(box(x0 - 0.1, x1 + 0.1, b, y0, -t, 0), box(x0 - 0.1, x1 + 0.1, y1, b + h, -t, 0));
  parts.glass.push(box(x0, x1, y0, y1, -t / 2 - 0.5, -t / 2 + 0.5));
  // Three thin stainless steel inlays across the solid part, on both faces
  for (const y of [b + h * 0.35, b + h * 0.5, b + h * 0.65]) {
    parts.metal.push(box(x1 + 4, w - 4, y, y + 0.5, 0, 0.2), box(x1 + 4, w - 4, y, y + 0.5, -t - 0.2, -t));
  }
}

/**
 * Glass door with a window-like frame (terrace door, panes of a lift-and-slide door): profiles around a
 * large glass pane. Each profile is split in two halves across the leaf, so the side facing the outside of
 * the house gets its own color: `outerFace` is the z of that face (0 or −t), or null for one color only.
 */
function glazedLeaf(parts: Parts, x0: number, x1: number, b: number, h: number, z0: number, z1: number, outerFace: number | null): void {
  const side = Math.min(9, (x1 - x0) / 5);
  const bottomRail = Math.min(12, h / 8);
  const topRail = Math.min(9, h / 10);
  const middle = (z0 + z1) / 2;
  const profile = (px0: number, px1: number, py0: number, py1: number) => {
    if (outerFace === null) {
      parts.leaf.push(box(px0, px1, py0, py1, z0, z1));
      return;
    }
    const outerHalf: [number, number] = Math.abs(outerFace - z1) < Math.abs(outerFace - z0) ? [middle, z1] : [z0, middle];
    const innerHalf: [number, number] = outerHalf[0] === middle ? [z0, middle] : [middle, z1];
    parts.outer.push(box(px0, px1, py0, py1, outerHalf[0], outerHalf[1]));
    parts.leaf.push(box(px0, px1, py0, py1, innerHalf[0], innerHalf[1]));
  };
  profile(x0, x1, b, b + bottomRail);
  profile(x0, x1, b + h - topRail, b + h);
  profile(x0, x0 + side, b + bottomRail - 0.1, b + h - topRail + 0.1);
  profile(x1 - side, x1, b + bottomRail - 0.1, b + h - topRail + 0.1);
  parts.glass.push(box(x0 + side, x1 - side, b + bottomRail, b + h - topRail, middle - 0.6, middle + 0.6));
}

/** Terrace door: a glazed leaf with a slim frame, in the frame colors (inside and outside). */
function terraceLeaf(parts: Parts, layout: DoorLayout, w: number, b: number, h: number, t: number): void {
  const outerFace = layout.outside === 1 ? 0 : layout.outside === -1 ? -t : null;
  glazedLeaf(parts, 0, w, b, h, -t, 0, outerFace);
}

// ---------------------------------------------------------------- handles and hinges

/** Lever handle with round rose and key rose on one face; `out` = +1 for the z = 0 face, −1 for the other. */
function lever(parts: Parts, x: number, y: number, face: number, out: 1 | -1): void {
  const z = (d: number) => face + out * d;
  parts.metal.push(cylinder(2.6, 1, 'z', x, y, z(0.5)));
  parts.metal.push(cylinder(1, 5.2, 'z', x, y, z(3.4)));
  parts.levers.push(cylinder(1, 13, 'x', x - 6, y, z(5.6)));
  parts.metal.push(cylinder(2.2, 0.8, 'z', x, y - 8.5, z(0.4)));
}

/** Long vertical bar handle (front door, outside). */
function barHandle(parts: Parts, x: number, b: number, h: number, face: number, out: 1 | -1): void {
  const top = b + Math.min(h - 25, 170);
  const bottom = Math.max(b + 40, top - 110);
  parts.metal.push(cylinder(1.6, top - bottom, 'y', x, (top + bottom) / 2, face + out * 7));
  for (const y of [bottom + 12, top - 12]) parts.metal.push(cylinder(1.1, 7, 'z', x, y, face + out * 3.5));
  // Lock cylinder
  parts.metal.push(cylinder(1.8, 1, 'z', x + 2, HANDLE_HEIGHT - 2, face + out * 0.5));
}

function hinges(parts: Parts, b: number, h: number, count: number): void {
  const ys = count === 3 ? [b + 25, b + h / 2, b + h - 30] : [b + 25, b + h - 30];
  for (const y of ys) parts.metal.push(cylinder(0.8, 11, 'y', -0.2, y, 0.6));
}

/** All parts of a leaf in leaf coordinates (cm). */
export function leafParts(layout: DoorLayout): Parts {
  const parts = emptyParts();
  const { width: w, height: h, thickness: t, bottom: b } = layout;
  switch (layout.style) {
    case 'panels':
      panelLeaf(parts, w, b, h, t);
      break;
    case 'glass':
      glassLeaf(parts, w, b, h, t);
      break;
    case 'country':
      countryLeaf(parts, w, b, h, t);
      break;
    case 'entrance':
      entranceLeaf(parts, w, b, h, t);
      break;
    case 'terrace':
      terraceLeaf(parts, layout, w, b, h, t);
      break;
    default:
      flatLeaf(parts, w, b, h, t);
  }
  const { x: handleX, y: handleY } = spindle(layout);
  if (layout.style === 'entrance' && layout.outside !== 0) {
    // Bar outside, lever inside
    const outsideFront = layout.outside === 1;
    barHandle(parts, w - 9, b, h, outsideFront ? 0 : -t, outsideFront ? 1 : -1);
    lever(parts, handleX, handleY, outsideFront ? -t : 0, outsideFront ? -1 : 1);
  } else {
    lever(parts, handleX, handleY, 0, 1);
    lever(parts, handleX, handleY, -t, -1);
  }
  hinges(parts, b, h, layout.style === 'entrance' || layout.style === 'terrace' ? 3 : 2);
  return parts;
}

/** How far the stop behind a closed leaf reaches over its edges, how deep it is and its distance to the leaf (cm). */
const STOP_OVERLAP = 1.2;
const STOP_DEPTH = 1.8;
const STOP_GAP = 0.1;
/** How far the seal on the hinge side reaches into the leaf (cm): no line of light is left between them. */
const SEAL_OVERLAP = 0.05;

/**
 * What keeps one from looking through the gap around a hinged leaf, in floor coordinates (meters):
 * `stops`, the rebate behind the edges of the closed leaf, and `seal`, which fills the gap on the hinge side.
 * The leaf never reaches the hinge's side of the jamb while it turns, so the seal is not in its way, and
 * it also closes the gap one looks through standing behind the open door.
 */
export function doorSeals(layout: DoorLayout): { readonly stops: THREE.BufferGeometry[]; readonly seal: THREE.BufferGeometry } {
  const terrace = layout.style === 'terrace';
  const half = terrace ? Math.min(TERRACE_FRAME_DEPTH, layout.wallThickness) / 2 : layout.wallThickness / 2;
  const jamb = layout.openingWidth / 2 - Math.min(terrace ? TERRACE_FRAME_WIDTH : DOOR_LINING, layout.openingWidth / 6);
  const top = layout.bottom + layout.height + DOOR_GAP;
  const floor = terrace ? TERRACE_THRESHOLD : 0;
  // Across the wall, z counted towards the side the door opens to
  const normal = perp(layout.direction);
  const swingZ = normal.x * layout.swing.x + normal.y * layout.swing.y >= 0 ? 1 : -1;
  const place = (geometry: THREE.BufferGeometry) => {
    geometry.rotateY(Math.atan2(-layout.direction.y, layout.direction.x));
    return doorUVs(geometry.translate(layout.center.x * CM, 0, layout.center.y * CM));
  };
  const piece = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
    place(box(x0, x1, y0, y1, swingZ * z0, swingZ * z1));

  const front = half - layout.thickness - STOP_GAP;
  const back = Math.max(-half, front - STOP_DEPTH);
  const lip = DOOR_GAP + STOP_OVERLAP;
  const stops: THREE.BufferGeometry[] = [];
  if (front - back > 0.05) {
    stops.push(piece(-jamb, -jamb + lip, floor, top, back, front), piece(jamb - lip, jamb, floor, top, back, front));
    stops.push(piece(-jamb + lip, jamb - lip, top - lip, top, back, front));
    // Doors to the outside also close at the bottom, room doors keep the usual gap above the floor
    if (terrace || layout.style === 'entrance') stops.push(piece(-jamb + lip, jamb - lip, floor, layout.bottom + 0.8, back, front));
  }
  const hingeSide = layout.closed.x * layout.direction.x + layout.closed.y * layout.direction.y > 0 ? -1 : 1;
  const casing = !terrace && !(layout.style === 'entrance' && layout.outside === 1);
  const seal = piece(hingeSide * jamb, hingeSide * (jamb - DOOR_GAP - SEAL_OVERLAP), floor, top, half - layout.thickness, half + (casing ? CASING_DEPTH : 0));
  return { stops, seal };
}

/**
 * Lining (covers the sides and the top of the wall opening) and casings on both wall faces, in floor
 * coordinates (meters). Front doors get a casing only inside: outside the plaster runs into the reveal.
 */
export function doorFrameGeometry(layout: DoorLayout, wallHeight: number): THREE.BufferGeometry | null {
  // Garage doors hang behind the wall: the plaster runs into the reveal, no lining. Glass doors have a
  // window-like frame in their frame colors instead (see glassDoorFrame)
  if (layout.style === 'garage' || layout.style === 'terrace' || layout.style === 'lift-slide') return null;
  const w = layout.openingWidth;
  const h = Math.min(layout.openingHeight, wallHeight);
  const t = layout.wallThickness;
  const lining = Math.min(DOOR_LINING, w / 6);
  const lintel = h < wallHeight - 0.01;
  const pieces: THREE.BufferGeometry[] = [
    box(-w / 2, -w / 2 + lining, 0, h, -t / 2, t / 2),
    box(w / 2 - lining, w / 2, 0, h, -t / 2, t / 2),
  ];
  if (lintel) pieces.push(box(-w / 2 + lining, w / 2 - lining, h - lining, h, -t / 2, t / 2));
  const reach = w / 2 - lining + CASING_WIDTH;
  const casingTop = Math.min(h - lining + CASING_WIDTH, wallHeight);
  // Local z runs along perp(direction) (keeps the frame right-handed); the swing side is +z or −z
  const normal = perp(layout.direction);
  const swingZ = normal.x * layout.swing.x + normal.y * layout.swing.y >= 0 ? 1 : -1;
  for (const face of [1, -1] as const) {
    // Front doors get a casing only inside: outside, the plaster runs into the reveal
    if (layout.style === 'entrance' && layout.outside === face) continue;
    const side = face * swingZ;
    const z0 = Math.min(side * (t / 2), side * (t / 2 + CASING_DEPTH));
    const z1 = Math.max(side * (t / 2), side * (t / 2 + CASING_DEPTH));
    pieces.push(box(-reach, -w / 2 + lining, 0, casingTop, z0, z1));
    pieces.push(box(w / 2 - lining, reach, 0, casingTop, z0, z1));
    if (lintel) pieces.push(box(-w / 2 + lining, w / 2 - lining, h - lining, casingTop, z0, z1));
  }
  const geometry = merge(pieces);
  if (!geometry) return null;
  // Same placement as the window frames: rotate local x onto the wall, then move to the opening
  geometry.rotateY(Math.atan2(-layout.direction.y, layout.direction.x));
  geometry.translate(layout.center.x * CM, 0, layout.center.y * CM);
  // The leaf of a sliding door hangs in front of the wall: nothing to close against
  if (layout.style === 'sliding') return doorUVs(geometry);
  const { stops, seal } = doorSeals(layout);
  return merge([doorUVs(geometry), ...stops, seal]);
}

/**
 * The turning part of a door: an outer group at the hinge, aligned with the closed leaf, and inside it the
 * pivot (see DOOR_PIVOT) that holds the leaf, its glass and its fittings. Built opened by `angle`.
 */
export function buildDoorLeaf(layout: DoorLayout, materials: DoorMaterials, angle = DOOR_OPEN_ANGLE): THREE.Group {
  const holder = new THREE.Group();
  holder.name = `door-leaf:${layout.openingId}`;
  holder.position.set(layout.hinge.x * CM, 0, layout.hinge.y * CM);
  // Local x points along the closed leaf; local z is then perp(closed) in the plan
  holder.rotation.y = Math.atan2(-layout.closed.y, layout.closed.x);
  const localZ = perp(layout.closed);
  const sign: 1 | -1 = localZ.x * layout.swing.x + localZ.y * layout.swing.y >= 0 ? 1 : -1;

  const pivot = new THREE.Group();
  pivot.name = `door-pivot:${layout.openingId}`;
  const direction = sign === 1 ? -1 : 1;
  pivot.rotation.y = direction * angle;
  holder.add(pivot);

  const parts = leafParts(layout);
  // Leaf coordinates have the swing side at +z; mirror z when the swing side is local −z
  const place = (geometries: THREE.BufferGeometry[]) => {
    if (sign === -1) {
      for (const geometry of geometries) {
        geometry.scale(1, 1, -1);
        flipWinding(geometry);
      }
    }
    return merge(geometries);
  };
  const add = (geometries: THREE.BufferGeometry[], material: THREE.Material, name: string, castShadow: boolean) => {
    const geometry = place(geometries);
    if (!geometry) return;
    const mesh = new THREE.Mesh(name === 'door-panel' ? doorUVs(geometry) : geometry, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    pivot.add(mesh);
    return geometry;
  };
  add(parts.leaf, materials.leaf, 'door-panel', true);
  add(parts.outer, materials.outer ?? materials.leaf, 'door-panel-outside', true);
  add(parts.glass, materials.glass, 'door-glass', false);
  // Both lever arms share one spindle, including mirrored doors. The roses,
  // keyholes, hinge pins and outside pull of an entrance stay on the leaf.
  const metal = add([...parts.levers, ...parts.metal], materials.handle, 'door-handle', false)!;
  const count = parts.levers.reduce((n, g) => n + g.getAttribute('position').count, 0);
  const arms: VertexRange = { geometry: metal, start: 0, count };
  const center = spindle(layout);
  const x = center.x * CM, y = center.y * CM;
  const turn = new THREE.Matrix4();
  let current = 0;
  const data: DoorPivotData = {
    id: layout.openingId, sign: direction,
    press(angle) {
      if (current === angle) return;
      current = angle;
      const sin = Math.sin(angle), cos = Math.cos(angle);
      turn.makeRotationZ(angle).setPosition(x * (1 - cos) + y * sin, y * (1 - cos) - x * sin, 0);
      pose(arms, turn);
    },
  };
  pivot.userData[DOOR_PIVOT] = data;
  return holder;
}

/** Meshes of some parts, added to `group` (materials as for a leaf). */
function addParts(group: THREE.Object3D, parts: Parts, materials: DoorMaterials): void {
  for (const [geometries, material, name, castShadow] of [
    [parts.leaf, materials.leaf, 'door-panel', true],
    [parts.outer, materials.outer ?? materials.leaf, 'door-panel-outside', true],
    [parts.glass, materials.glass, 'door-glass', false],
    [parts.metal, materials.handle, 'door-handle', false],
  ] as const) {
    const geometry = merge(geometries);
    if (!geometry) continue;
    const mesh = new THREE.Mesh(name.startsWith('door-panel') ? doorUVs(geometry) : geometry, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

/** Name of the part of a sliding door that moves (see applyMovingDoor). */
const SLIDE_PART = 'door-slide';

/**
 * Sliding door or lift-and-slide door: a holder (see GARAGE_DOOR) with local x along `closed` (the way the
 * leaf slides open), z towards `swing` and the moving part in a child group. Built opened by `openness`.
 */
export function buildSlidingDoor(layout: DoorLayout, materials: DoorMaterials, openness = 0): THREE.Group {
  const holder = new THREE.Group();
  holder.name = `sliding-door:${layout.openingId}`;
  holder.position.set(layout.hinge.x * CM, 0, layout.hinge.y * CM);
  // Local x = closed; local z of a rotation θ is (sin θ, cos θ) = perp(closed) in the plan: mirror if needed
  holder.rotation.y = Math.atan2(-layout.closed.y, layout.closed.x);
  const localZ = perp(layout.closed);
  if (localZ.x * layout.swing.x + localZ.y * layout.swing.y < 0) holder.scale.z = -1;
  const data: GarageDoorData = { id: layout.openingId, layout };
  holder.userData[GARAGE_DOOR] = data;
  const fixed = emptyParts();
  const moving = emptyParts();
  if (layout.style === 'lift-slide') liftSlideParts(layout, fixed, moving);
  else slidingLeafParts(layout, fixed, moving);
  addParts(holder, fixed, materials);
  const slide = new THREE.Group();
  slide.name = SLIDE_PART;
  addParts(slide, moving, materials);
  holder.add(slide);
  applyMovingDoor(holder, layout, openness);
  return holder;
}

/**
 * Sliding door parts in holder coordinates (cm): x along the slide (0 = middle of the closed leaf), y up,
 * z from the wall-side face of the leaf (0) away from the wall. The rail above stays; the leaf moves.
 */
function slidingLeafParts(layout: DoorLayout, fixed: Parts, moving: Parts): void {
  const { width: w, height: h, thickness: t, bottom: b } = layout;
  const travel = slideTravel(layout);
  flatLeaf(moving, w, b, h, t);
  for (const geometry of moving.leaf) geometry.translate((-w / 2) * CM, 0, t * CM);
  // Recessed grips on both faces near the edge that leads when closing, plus a small pull at the other edge
  const grip = (x: number) => {
    moving.metal.push(box(x - 1.5, x + 1.5, b + 85, b + 125, t, t + 0.4));
    moving.metal.push(box(x - 1.5, x + 1.5, b + 85, b + 125, -0.4, 0));
  };
  grip(-w / 2 + 6);
  grip(w / 2 - 6);
  // Rail above the leaf, on the wall: as long as the leaf plus its way
  const top = b + h;
  fixed.metal.push(box(-w / 2, w / 2 + travel, top, top + 4, -SLIDING_RAIL_GAP, 3));
  // Rollers between rail and leaf
  for (const x of [-w / 2 + 12, w / 2 - 12]) moving.metal.push(box(x - 3, x + 3, top - 0.5, top + 1.5, 0.5, 3));
}
/** The rail of a sliding door touches the wall: from the leaf back to the wall face (cm). */
const SLIDING_RAIL_GAP = 1.5;

/**
 * Lift-and-slide door parts in holder coordinates (cm): x along the slide (0 = middle of the opening),
 * y up, z towards the inside (0 = middle of the wall). The frame and the fixed pane stay; the sliding
 * pane on the inner track moves.
 */
function liftSlideParts(layout: DoorLayout, fixed: Parts, moving: Parts): void {
  const { width: paneWidth, height: h, thickness: t, bottom: b } = layout;
  const w = layout.openingWidth;
  const top = layout.openingHeight;
  const f = LIFT_SLIDE_FRAME;
  const inner = w / 2 - f;
  // Outer frame in the opening: inside half in the inside color, outside half in the outside color
  const depth = Math.min(2 * t + 6, layout.wallThickness);
  const outsideKnown = layout.outside !== 0;
  const frameBox = (x0: number, x1: number, y0: number, y1: number) => {
    fixed.leaf.push(box(x0, x1, y0, y1, 0, depth / 2));
    (outsideKnown ? fixed.outer : fixed.leaf).push(box(x0, x1, y0, y1, -depth / 2, 0));
  };
  frameBox(-w / 2, w / 2, 0, f);
  frameBox(-w / 2, w / 2, top - f, top);
  frameBox(-w / 2, -w / 2 + f, f - 0.1, top - f + 0.1);
  frameBox(w / 2 - f, w / 2, f - 0.1, top - f + 0.1);
  // Fixed pane on the outer track at the far end of the slide, sliding pane on the inner track
  const outerFace = outsideKnown ? -t - 0.5 : null;
  glazedLeaf(fixed, inner - paneWidth, inner, b, h, -t - 0.5, -0.5, outerFace);
  glazedLeaf(moving, -inner, -inner + paneWidth, b, h, 0.5, t + 0.5, outsideKnown ? 0.5 : null);
  // Where the panes overlap a strip on each closes the gap between the two tracks
  const strip = LIFT_SLIDE_PANE_OVERLAP / 4;
  const edge = LIFT_SLIDE_PANE_OVERLAP / 2;
  fixed.leaf.push(box(-edge, -edge + strip, b, b + h, -0.6, 0.4));
  moving.leaf.push(box(edge - strip, edge, b, b + h, -0.4, 0.6));
  // Long handle on the inside face of the sliding pane, near its outer edge
  const x = -inner + 5;
  moving.metal.push(cylinder(1.3, 36, 'y', x, 105, t + 4));
  for (const y of [91, 119]) moving.metal.push(cylinder(0.9, 4, 'z', x, y, t + 2));
}

/**
 * Moves a door built by buildGarageDoor or buildSlidingDoor to `openness` (0 = closed, 1 = open): the
 * sections of a garage door follow their track, the leaf of a sliding door slides.
 */
export function applyMovingDoor(holder: THREE.Object3D, layout: DoorLayout, openness: number): void {
  if (layout.style === 'garage') {
    applyGarageDoor(holder, layout, openness);
    return;
  }
  const slide = holder.getObjectByName(SLIDE_PART);
  if (slide) slide.position.x = Math.max(0, Math.min(1, openness)) * slideTravel(layout) * CM;
}

/** Mirroring a geometry turns its faces inside out: swap two corners of every triangle and flip normals. */
function flipWinding(geometry: THREE.BufferGeometry): void {
  const index = geometry.getIndex();
  if (index) {
    const array = index.array;
    for (let i = 0; i + 2 < array.length; i += 3) {
      const swap = array[i + 1]!;
      array[i + 1] = array[i + 2]!;
      array[i + 2] = swap;
    }
    index.needsUpdate = true;
  }
  // scale(1, 1, −1) already mirrored the normals' z component correctly; nothing else to do
}

// ---------------------------------------------------------------- garage doors

/** Half the width of the visible recess between sections (cm). */
const SECTION_JOINT = 0.25;

/**
 * Parts of one garage door section (cm), in section coordinates: x across the door (centered), y up along
 * the section from its lower edge, z from the door's wall side (0) to its room side (thickness). Each
 * section has a groove in the middle; the lowest one gets a handle on both faces.
 */
export function garageSectionParts(layout: DoorLayout, sectionHeight: number, lowest: boolean): Parts {
  const parts = emptyParts();
  const w = layout.width / 2;
  const t = layout.thickness;
  const h = sectionHeight;
  const groove = Math.min(0.7, h / 20);
  parts.leaf.push(box(-w, w, SECTION_JOINT, h / 2 - groove, 0, t - .2));
  parts.leaf.push(box(-w, w, h / 2 + groove, h - SECTION_JOINT, 0, t - .2));
  // Recessed core behind both the centre groove and the joint. Its lip
  // overlaps the skin of the panel below by 1 mm, so even a grazing ray
  // cannot see through. The seal follows the panel around the bend.
  const lip = lowest ? 0 : -SECTION_JOINT - .1;
  parts.leaf.push(box(-w + .05, w - .05, lip, h - SECTION_JOINT - .2, .8, t - .16));
  // The inside sheet has bevelled edges instead of horizontal ledges
  // that catch a bright line of sun through the filtered shadow map.
  const sheet = box(-w, w, SECTION_JOINT, h - SECTION_JOINT, t - .2, t);
  const positions = sheet.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    if (positions.getZ(i) < (t - .1) * CM) continue;
    const y = positions.getY(i);
    positions.setY(i, y + (y < h * CM / 2 ? .5 : -.5) * CM);
  }
  sheet.computeVertexNormals();
  parts.leaf.push(sheet);
  // The sun shadow pass sees back faces. Give it a continuous inner
  // face just behind the outer skin, also under the recessed grooves.
  const liner = new THREE.PlaneGeometry((layout.width - .12) * CM, h * CM);
  parts.leaf.push(liner.translate(0, h * CM / 2, .85 * CM));
  if (lowest) {
    const y = Math.min(h - 8, 18);
    for (const [z0, z1] of [[-2.6, 0], [t, t + 2.6]] as const) {
      parts.metal.push(box(-12, 12, y, y + 2.4, z0 < 0 ? z0 : z1 - 0.8, z0 < 0 ? z0 + 0.8 : z1));
      parts.metal.push(box(-12, -10, y, y + 2.4, z0, z1), box(10, 12, y, y + 2.4, z0, z1));
    }
  }
  return parts;
}

/**
 * A garage door: a holder at the middle of the closed door's lower edge (local x along the wall, z towards
 * the side it runs to) with one group per section. Opening moves the sections along their track: nothing
 * has to be rebuilt. Built opened by `openness` (0 = closed, 1 = open).
 */
export function buildGarageDoor(layout: DoorLayout, materials: DoorMaterials, openness = 0): THREE.Group {
  const holder = new THREE.Group();
  holder.name = `garage-door:${layout.openingId}`;
  holder.position.set(layout.hinge.x * CM, 0, layout.hinge.y * CM);
  // Local z of a rotation by θ is (sin θ, cos θ) in the plan, i.e. perp(direction): turn round for the other side
  const normal = perp(layout.direction);
  const flipped = normal.x * layout.swing.x + normal.y * layout.swing.y < 0;
  holder.rotation.y = Math.atan2(-layout.direction.y, layout.direction.x) + (flipped ? Math.PI : 0);
  const data: GarageDoorData = { id: layout.openingId, layout };
  holder.userData[GARAGE_DOOR] = data;
  const count = garageSectionCount(layout);
  const sectionHeight = layout.height / count;
  for (let i = 0; i < count; i++) {
    const section = new THREE.Group();
    section.name = `garage-section:${i}`;
    const parts = garageSectionParts(layout, sectionHeight, i === 0);
    addParts(section, parts, materials);
    holder.add(section);
  }
  applyGarageDoor(holder, layout, openness);
  return holder;
}

/** Moves the sections of a garage door (built by buildGarageDoor) to `openness` (0 = closed, 1 = open). */
export function applyGarageDoor(holder: THREE.Object3D, layout: DoorLayout, openness: number): void {
  const poses = garageSectionPoses(layout, openness);
  holder.children.forEach((section, i) => {
    const pose = poses[i];
    if (!pose) return;
    section.position.set(0, pose.y * CM, pose.z * CM);
    // Turning around local x by +a lifts the section's top towards +z (the side it runs to)
    section.rotation.x = pose.tilt;
  });
}
