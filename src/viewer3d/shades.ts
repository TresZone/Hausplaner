import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TERRACE_FRAME_DEPTH } from '../catalog/doors';
import { shadeOf } from '../catalog/shades';
import type { Opening, Wall } from '../model/types';
import { CM } from './meshBuilder';

/** Slats, guide rails and bottom bar of a roller shutter or external blind, inside the reveal in front of the window. */

/** Visible height of one shutter profile and distance of blind slats (cm). */
const PROFILE = 4.5;
const SLAT = { width: 8, distance: 7.2, thickness: 0.35 } as const;
const RAIL = 2.4;
/** Height of the raised blind's stack: what stays visible below the lintel (cm). */
const STACK = 5;
/** Wound up parts lie this far (cm) inside the lintel, where nobody sees them. */
const HIDDEN = 0.4;

/** Slats of a fully lowered blind are turned further shut on the last centimetres. */
const SLAT_TILT = { open: 0.6, shut: 1.15, from: 0.97 } as const;

/**
 * The moving part of a shutter or blind. All its vertices stay in the mesh shared by the whole floor; lowering it only
 * writes their positions, so driving a shutter needs no new geometry and no extra draw call.
 */
export class ShadeCurtain {
  private target: { readonly geometry: THREE.BufferGeometry; readonly start: number };
  /** Vertices at rest, fully lowered: x along the wall, y above the floor, z out of the house (cm). */
  private readonly rest: Float32Array;
  private readonly normals: Float32Array;
  private readonly turn: THREE.Matrix3;
  private shown = -1;
  private tilt = Number.NaN;

  constructor(
    readonly id: string,
    geometry: THREE.BufferGeometry,
    private readonly place: THREE.Matrix4,
    private readonly shape: { readonly top: number; readonly height: number; readonly depth: number; readonly width: number; readonly slats: boolean },
    /** Middle height of the slat each vertex belongs to (blinds only; the bottom bar: NaN). */
    private readonly slat: Float32Array,
  ) {
    this.target = { geometry, start: 0 };
    this.rest = (geometry.getAttribute('position').array as Float32Array).slice();
    this.normals = (geometry.getAttribute('normal').array as Float32Array).slice();
    this.turn = new THREE.Matrix3().setFromMatrix4(place);
  }

  /** Several geometries were joined into one: from now on this curtain writes there. */
  bind(geometry: THREE.BufferGeometry, start: number): void {
    this.target = { geometry, start };
    this.shown = -1;
    this.tilt = Number.NaN;
  }

  /** Lowers the curtain to `closed` (0 … 100). */
  apply(closed: number): void {
    const share = Math.min(Math.max(closed, 0), 100) / 100;
    if (share === this.shown) return;
    this.shown = share;
    const { top, height, depth, slats } = this.shape;
    const lift = height - Math.max(share * height, STACK);
    const t = Math.min(1, Math.max(0, (share - SLAT_TILT.from) / (1 - SLAT_TILT.from)));
    const tilt = SLAT_TILT.open + (SLAT_TILT.shut - SLAT_TILT.open) * t;
    const [sin, cos] = [Math.sin(tilt), Math.cos(tilt)];
    const position = this.target.geometry.getAttribute('position') as THREE.BufferAttribute;
    const count = this.rest.length / 3;
    for (let i = 0; i < count; i++) {
      let [y, z] = [this.rest[i * 3 + 1]!, this.rest[i * 3 + 2]!];
      const middle = slats ? this.slat[i]! : Number.NaN;
      if (!Number.isNaN(middle)) {
        const [dy, dz] = [y - middle, z];
        y = middle + dy * cos - dz * sin;
        z = dy * sin + dz * cos;
        // A slat that has not come out of the box yet
        if (middle + lift > top - 1) y = top + HIDDEN - lift;
      }
      // What is still wound up in the box is flattened just inside the lintel
      vector.set(this.rest[i * 3]!, Math.min(y + lift, top + HIDDEN), z + depth).multiplyScalar(CM).applyMatrix4(this.place);
      position.setXYZ(this.target.start + i, vector.x, vector.y, vector.z);
    }
    position.addUpdateRange(this.target.start * 3, count * 3);
    position.needsUpdate = true;
    if (tilt === this.tilt) return;
    this.tilt = tilt;
    const normal = this.target.geometry.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < count; i++) {
      let [y, z] = [this.normals[i * 3 + 1]!, this.normals[i * 3 + 2]!];
      if (slats && !Number.isNaN(this.slat[i]!)) [y, z] = [y * cos - z * sin, y * sin + z * cos];
      vector.set(this.normals[i * 3]!, y, z).applyMatrix3(this.turn);
      normal.setXYZ(this.target.start + i, vector.x, vector.y, vector.z);
    }
    normal.addUpdateRange(this.target.start * 3, count * 3);
    normal.needsUpdate = true;
  }

  /** The window opening the curtain moves in (m, relative to the floor's group). */
  bounds(target: THREE.Box3): THREE.Box3 {
    const { top, height, depth, width } = this.shape;
    target.makeEmpty();
    for (const x of [-width / 2, width / 2]) for (const y of [top - height, top]) {
      target.expandByPoint(vector.set(x, y, depth).multiplyScalar(CM).applyMatrix4(this.place));
    }
    return target.expandByScalar(0.06);
  }
}
const vector = new THREE.Vector3();

/** Curtains of the shutters in a floor's group, for the view that drives them. */
export const floorCurtains = new WeakMap<THREE.Object3D, readonly ShadeCurtain[]>();

/** Tells the curtains among `parts` where they ended up in the geometry the parts were joined to. */
export function bindCurtains(parts: readonly THREE.BufferGeometry[], counts: readonly number[], merged: THREE.BufferGeometry, curtains: ReadonlyMap<THREE.BufferGeometry, ShadeCurtain>): void {
  let start = 0;
  parts.forEach((part, i) => {
    curtains.get(part)?.bind(merged, start);
    start += counts[i]!;
  });
}

/**
 * Rails and curtain of the shutter or blind of an opening, as stored in the plan. `outside`: the side of the wall that
 * faces the garden (+1 = left/+normal, −1 = right). Geometries relative to the floor's group.
 */
export function shadeModel(wall: Wall, opening: Opening, outside: 1 | -1): { rails: THREE.BufferGeometry[]; moving: THREE.BufferGeometry; curtain: ShadeCurtain } | null {
  const shade = shadeOf(opening);
  if (!shade) return null;
  const { width, height, sillHeight } = opening;
  const top = sillHeight + height;
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) || 1;
  const direction = { x: (wall.end.x - wall.start.x) / length, y: (wall.end.y - wall.start.y) / length };
  const center = { x: wall.start.x + direction.x * opening.offset, y: wall.start.y + direction.y * opening.offset };
  // Local axes: x along the wall, y up, z out of the house. They must not be mirrored, or every part is built inside out
  const place = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(direction.x * outside, 0, direction.y * outside),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(-direction.y * outside, 0, direction.x * outside),
  ).setPosition(center.x * CM, 0, center.y * CM);
  const room = shade.kind === 'shutter' ? 2.5 : SLAT.width / 2 + 1;
  const depth = Math.max(TERRACE_FRAME_DEPTH / 2 + room, wall.thickness / 2 - room - 3);
  // At the corner of the house the slats of both halves meet in front of it
  const more = opening.corner ? depth : 0;
  const middle = (more / 2) * (opening.corner === 'end' ? outside : -outside);
  const inner = width - 2 * RAIL + more;
  const rails = [-1, 1].map((side) =>
    new THREE.BoxGeometry(RAIL * CM, height * CM, (shade.kind === 'shutter' ? 4 : 3) * CM)
      .translate((middle + side * ((width + more) / 2 - RAIL / 2)) * CM, (sillHeight + height / 2) * CM, depth * CM)
      .applyMatrix4(place));
  // The curtain at rest: all the way down, in cm, its slats flat
  const slats: number[] = [];
  const pieces: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, slat = Number.NaN) => {
    pieces.push(geometry);
    for (let i = geometry.getAttribute('position').count; i > 0; i--) slats.push(slat);
  };
  add(new THREE.BoxGeometry(inner, 4, shade.kind === 'shutter' ? 2.2 : SLAT.width).translate(middle, sillHeight + 2, 0));
  if (shade.kind === 'shutter') add(profiles(inner, sillHeight + 4, top).translate(middle, 0, 0));
  else for (let y = sillHeight + 4 + SLAT.distance / 2; y < top - 1; y += SLAT.distance) {
    add(new THREE.BoxGeometry(inner, SLAT.thickness, SLAT.width).translate(middle, y, 0), y);
  }
  const moving = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  const curtain = new ShadeCurtain(opening.id, moving, place, { top, height, depth, width: width + more, slats: shade.kind !== 'shutter' }, Float32Array.from(slats));
  curtain.apply(shade.closed);
  return { rails, moving, curtain };
}

/** Curtain of slightly rounded profiles, one closed surface with a groove between each two (cm). */
function profiles(width: number, bottom: number, top: number): THREE.BufferGeometry {
  const line: [number, number][] = [];
  for (let y = bottom; y < top - 0.1; y += PROFILE) {
    const next = Math.min(y + PROFILE, top);
    line.push([y, 0], [y + 0.5, 0.75], [y + (next - y) / 2, 1], [next - 0.4, 0.75], [next, 0]);
  }
  const positions: number[] = [];
  const quad = (a: [number, number], b: [number, number], side: 1 | -1) => {
    const [x0, x1] = [-width / 2, width / 2];
    const z = (d: number) => side * d;
    const p = [[x0, a[0], z(a[1])], [x1, a[0], z(a[1])], [x1, b[0], z(b[1])], [x0, b[0], z(b[1])]];
    const order = side === 1 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const i of order) positions.push(...p[i]!);
  };
  for (let i = 0; i + 1 < line.length; i++) {
    if (line[i + 1]![0] - line[i]![0] < 0.01) continue;
    quad(line[i]!, line[i + 1]!, 1);
    quad(line[i]!, line[i + 1]!, -1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  geometry.computeVertexNormals();
  // Boxes are indexed; only geometries of the same kind can be joined
  geometry.setIndex(Array.from({ length: positions.length / 3 }, (_, i) => i));
  return geometry;
}
