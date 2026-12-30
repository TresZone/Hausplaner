import * as THREE from 'three';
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

/** `outside`: the side of the wall that faces the garden (+1 = left/+normal, −1 = right). Geometries relative to the floor's group. */
export function shadeGeometries(wall: Wall, opening: Opening, outside: 1 | -1): THREE.BufferGeometry[] {
  const shade = shadeOf(opening);
  if (!shade) return [];
  const { width, height, sillHeight } = opening;
  const closed = Math.min(Math.max(shade.closed, 0), 100) / 100;
  const top = sillHeight + height;
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) || 1;
  const direction = { x: (wall.end.x - wall.start.x) / length, y: (wall.end.y - wall.start.y) / length };
  const center = { x: wall.start.x + direction.x * opening.offset, y: wall.start.y + direction.y * opening.offset };
  // Local axes: x along the wall, y up, z out of the house
  const place = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(direction.x * -outside, 0, direction.y * -outside),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(-direction.y * outside, 0, direction.x * outside),
  ).setPosition(center.x * CM, 0, center.y * CM);
  const room = shade.kind === 'shutter' ? 2.5 : SLAT.width / 2 + 1;
  const depth = Math.max(TERRACE_FRAME_DEPTH / 2 + room, wall.thickness / 2 - room - 3);
  const pieces: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0) => {
    const geometry = new THREE.BoxGeometry(w * CM, h * CM, d * CM);
    if (tilt) geometry.rotateX(tilt);
    pieces.push(geometry.translate(x * CM, y * CM, z * CM).applyMatrix4(place));
  };
  // At the corner of the house the slats of both halves meet in front of it
  const more = opening.corner ? depth : 0;
  const middle = (more / 2) * (opening.corner === 'end' ? -outside : outside);
  const inner = width - 2 * RAIL + more;
  for (const side of [-1, 1]) box(RAIL, height, shade.kind === 'shutter' ? 4 : 3, middle + side * ((width + more) / 2 - RAIL / 2), sillHeight + height / 2, depth);
  const lowered = Math.max(closed * height, STACK);
  const edge = top - lowered;
  box(inner, 4, shade.kind === 'shutter' ? 2.2 : SLAT.width, middle, edge + 2, depth);
  if (shade.kind === 'shutter') {
    if (closed > 0.01) pieces.push(profiles(inner, edge + 4, top, depth).translate(middle * CM, 0, 0).applyMatrix4(place));
  } else {
    // Fully lowered blinds are turned further shut
    const tilt = closed >= 0.995 ? 1.15 : 0.6;
    if (closed > 0.01) for (let y = edge + 4 + SLAT.distance / 2; y < top - 1; y += SLAT.distance) box(inner, SLAT.thickness, SLAT.width, middle, y, depth, tilt);
  }
  return pieces;
}

/** Curtain of slightly rounded profiles, one closed surface with a groove between each two. */
function profiles(width: number, bottom: number, top: number, depth: number): THREE.BufferGeometry {
  const line: [number, number][] = [];
  for (let y = bottom; y < top - 0.1; y += PROFILE) {
    const next = Math.min(y + PROFILE, top);
    line.push([y, 0], [y + 0.5, 0.75], [y + (next - y) / 2, 1], [next - 0.4, 0.75], [next, 0]);
  }
  const positions: number[] = [];
  const quad = (a: [number, number], b: [number, number], side: 1 | -1) => {
    const [x0, x1] = [-width / 2, width / 2];
    const z = (d: number) => (depth + side * d) * CM;
    const p = [[x0 * CM, a[0] * CM, z(a[1])], [x1 * CM, a[0] * CM, z(a[1])], [x1 * CM, b[0] * CM, z(b[1])], [x0 * CM, b[0] * CM, z(b[1])]];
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
