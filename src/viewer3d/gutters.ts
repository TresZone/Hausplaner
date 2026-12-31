import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { annexParts, annexRoofSite, floorRoofSite, partAt, type RoofSite, sideOverhangs } from '../model/buildingParts';
import { detectOutlines } from '../model/rooms';
import { ridgeDirection, ROOF_THICKNESS, roofTan, roofTurn } from '../model/roofShape';
import type { Floor, GutterColor, Roof } from '../model/types';
import { pointInPolygon } from '../utils/geometry';
import { rotate, type Vec2 } from '../utils/vec2';
import { CM } from './meshBuilder';

/** Gutters along the eaves of a roof and downpipes at the corners of the house (Roof.gutter, format 23). */

/** Half-round gutter and round pipe (cm). */
const GUTTER = 6.5;
const PIPE = 4;
/** A pipe runs this far in front of the wall, and this far from the corner of the house (cm). */
const PIPE_GAP = 3;
const FROM_CORNER = 22;
/** Air between a pipe and the edge of the roof it passes below (cm). */
const UNDER_EDGE = 2;
/** Real bends: a pipe led back to the wall falls this much per cm. */
const FALL = 0.6;
/** Longer eaves have a pipe at both ends (cm). */
const TWO_PIPES = 1000;
/** Pipes end below the ground, however it slopes there (cm). */
const UNDER_GROUND = -150;

const METAL: Readonly<Record<GutterColor, THREE.MeshStandardMaterialParameters>> = {
  zinc: { color: '#a9b0b5', roughness: 0.42, metalness: 0.75 },
  anthracite: { color: '#3b4046', roughness: 0.5, metalness: 0.35 },
  white: { color: '#eceae5', roughness: 0.5, metalness: 0.05 },
  copper: { color: '#a5653f', roughness: 0.4, metalness: 0.8 },
};

export type GutterMaterials = Readonly<Record<`gutter-${GutterColor}`, THREE.MeshStandardMaterial>>;
export const gutterMaterials = (): GutterMaterials =>
  Object.fromEntries(Object.entries(METAL).map(([id, values]) => [`gutter-${id}`, new THREE.MeshStandardMaterial({ ...values, side: THREE.DoubleSide })])) as unknown as GutterMaterials;

/** A low edge of a roof with its wall, in plan cm; heights above the floor. */
export interface Eave {
  readonly from: Vec2;
  readonly to: Vec2;
  /** Unit vector away from the house. */
  readonly out: Vec2;
  /** Distance of the edge from the outer wall face. */
  readonly overhang: number;
  /** Corners of the house below the ends: distances along the edge. */
  readonly wall: readonly [number, number];
  /** Upper edge of the gutter. */
  readonly height: number;
  /** Lower edge of the roof above it: pipes to the wall pass below. */
  readonly under: number;
}

/** The edges of a roof where the rain runs off. */
export function roofEaves(roof: Roof, site: RoofSite): Eave[] {
  if (roof.kind === 'flat') return [];
  const { bounds, base } = site;
  const over = sideOverhangs(roof, site);
  const turn = roofTurn(roof);
  const tan = roofTan(roof);
  const thickness = ROOF_THICKNESS * Math.hypot(1, tan);
  const alongX = ridgeDirection(roof, bounds) === 'x';
  const sides = {
    minX: { a: { x: bounds.minX - over.minX, y: bounds.minY - over.minY }, b: { x: bounds.minX - over.minX, y: bounds.maxY + over.maxY }, out: { x: -1, y: 0 }, ends: [over.minY, over.maxY] },
    maxX: { a: { x: bounds.maxX + over.maxX, y: bounds.minY - over.minY }, b: { x: bounds.maxX + over.maxX, y: bounds.maxY + over.maxY }, out: { x: 1, y: 0 }, ends: [over.minY, over.maxY] },
    minY: { a: { x: bounds.minX - over.minX, y: bounds.minY - over.minY }, b: { x: bounds.maxX + over.maxX, y: bounds.minY - over.minY }, out: { x: 0, y: -1 }, ends: [over.minX, over.maxX] },
    maxY: { a: { x: bounds.minX - over.minX, y: bounds.maxY + over.maxY }, b: { x: bounds.maxX + over.maxX, y: bounds.maxY + over.maxY }, out: { x: 0, y: 1 }, ends: [over.minX, over.maxX] },
  } as const;
  type Side = keyof typeof sides;
  const across: [Side, Side] = alongX ? ['minY', 'maxY'] : ['minX', 'maxX'];
  const low: Side[] = roof.kind === 'hip' ? ['minY', 'maxY', 'minX', 'maxX'] : roof.kind === 'gable' ? across : [roof.flipped ? across[0] : across[1]];
  return low.filter((side) => !site.attached.includes(side)).map((side) => {
    const { a, b, out, ends } = sides[side];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    return {
      from: rotate(a, turn),
      to: rotate(b, turn),
      out: rotate(out, turn),
      overhang: over[side],
      wall: [ends[0], length - ends[1]] as const,
      // A little below the edge of the covering
      height: base - over[side] * tan + thickness - 3,
      under: base - over[side] * tan,
    };
  });
}

/** Everything that leads the rain away from the roofs of a floor, relative to the floor's group. */
export function buildGutters(floor: Floor, above: Floor | undefined, lower: readonly Floor[], materials: GutterMaterials): THREE.Group | null {
  const roofs: { roof: Roof; site: RoofSite }[] = [];
  if (above) {
    if (floor.annexRoofs?.some((roof) => roof.gutter)) {
      const parts = annexParts(floor, above);
      for (const roof of floor.annexRoofs) {
        const part = partAt(parts, roof.at);
        const site = part ? annexRoofSite(floor, above, part, roof) : null;
        if (site) roofs.push({ roof, site });
      }
    }
  } else if (floor.roof) {
    const site = floorRoofSite(floor, floor.roof);
    if (site) roofs.push({ roof: floor.roof, site });
  }
  const group = new THREE.Group();
  group.name = 'gutters';
  // A pipe ends on the roof of whatever reaches out further below
  const storeys = lower.map((storey) => ({ outlines: detectOutlines(storey.walls), top: storey.elevation + storey.height - floor.elevation }));
  const bottomAt = (p: Vec2) => storeys.reduce(
    (bottom, storey) => (storey.outlines.some((outline) => pointInPolygon(p, outline)) ? Math.max(bottom, storey.top) : bottom),
    Math.min(UNDER_GROUND - floor.elevation, 0),
  );
  for (const { roof, site } of roofs) {
    if (!roof.gutter) continue;
    const pieces: THREE.BufferGeometry[] = [];
    roofEaves(roof, site).forEach((eave, index) => {
      pieces.push(...gutterPieces(eave));
      const [start, end] = eave.wall;
      const first = start + FROM_CORNER;
      const last = end - FROM_CORNER;
      // Hip roofs: the gutters of the short sides run into those of the long ones
      const corner = index >= 2;
      const spots = corner || last - first < 40 ? [] : last - first > TWO_PIPES || roof.kind === 'shed' ? [first, last] : [index % 2 === 0 ? first : last];
      for (const spot of spots) pieces.push(...pipePieces(eave, spot, bottomAt));
    });
    if (pieces.length === 0) continue;
    const mesh = new THREE.Mesh(mergeGeometries(pieces.map((piece) => (piece.index ? piece.toNonIndexed() : piece))), materials[`gutter-${roof.gutter}`]);
    mesh.name = 'gutter';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group.children.length > 0 ? group : null;
}

const world = (p: Vec2, height: number) => new THREE.Vector3(p.x * CM, height * CM, p.y * CM);
const on = (eave: Eave, along: number, out: number): Vec2 => {
  const length = Math.hypot(eave.to.x - eave.from.x, eave.to.y - eave.from.y) || 1;
  const t = along / length;
  return {
    x: eave.from.x + (eave.to.x - eave.from.x) * t + eave.out.x * out,
    y: eave.from.y + (eave.to.y - eave.from.y) * t + eave.out.y * out,
  };
};

/** The open half pipe with its rolled front edge and the two ends. */
function gutterPieces(eave: Eave): THREE.BufferGeometry[] {
  const length = Math.hypot(eave.to.x - eave.from.x, eave.to.y - eave.from.y);
  const a = world(on(eave, 0, GUTTER + 0.5), eave.height);
  const b = world(on(eave, length, GUTTER + 0.5), eave.height);
  const out = new THREE.Vector3(eave.out.x, 0, eave.out.y);
  const up = new THREE.Vector3(0, 1, 0);
  const radius = GUTTER * CM;
  const ring = Array.from({ length: 11 }, (_, i) => {
    const angle = (Math.PI * i) / 10;
    // From the edge at the roof down and round to the front
    return out.clone().multiplyScalar(-Math.cos(angle) * radius).addScaledVector(up, -Math.sin(angle) * radius);
  });
  const positions: number[] = [];
  const normals: number[] = [];
  const push = (p: THREE.Vector3, n: THREE.Vector3) => {
    positions.push(p.x, p.y, p.z);
    normals.push(n.x, n.y, n.z);
  };
  for (let i = 0; i < ring.length - 1; i++) {
    const [p, q] = [ring[i]!, ring[i + 1]!];
    const [np, nq] = [p.clone().normalize(), q.clone().normalize()];
    for (const [offset, normal, end] of [[p, np, a], [q, nq, a], [q, nq, b], [p, np, a], [q, nq, b], [p, np, b]] as const) push(end.clone().add(offset), normal);
  }
  for (const [end, sign] of [[a, -1], [b, 1]] as const) {
    const normal = b.clone().sub(a).normalize().multiplyScalar(sign);
    for (let i = 0; i < ring.length - 1; i++) for (const p of [new THREE.Vector3(), ring[i]!, ring[i + 1]!]) push(end.clone().add(p), normal);
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  shell.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  shell.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  const bead = out.clone().multiplyScalar(radius);
  return [shell, tube(a.clone().add(bead), b.clone().add(bead), 0.9 * CM)];
}

/** From the gutter back to the wall, then straight down. */
function pipePieces(eave: Eave, along: number, bottomAt: (p: Vec2) => number): THREE.BufferGeometry[] {
  const wallOut = -eave.overhang + PIPE + PIPE_GAP;
  const outlet = on(eave, along, GUTTER + 0.5);
  const foot = on(eave, along, Math.min(wallOut, GUTTER + 0.5));
  const top = eave.height - GUTTER + 1;
  // Straight down first until the slanted piece passes clear below the edge of the roof
  const back = Math.hypot(outlet.x - foot.x, outlet.y - foot.y);
  const clear = eave.under - (PIPE + UNDER_EDGE) * Math.hypot(1, FALL) + (GUTTER + 0.5) * FALL;
  const bend = back > 1 ? Math.min(top - 10, clear) : top - 10;
  const low = bend - Math.max(back * FALL, 1);
  const bottom = bottomAt(foot);
  if (low - bottom < 20) return [];
  const points = [world(outlet, top), world(outlet, bend), world(foot, low), world(foot, bottom)];
  const pieces = points.slice(1).map((point, i) => tube(points[i]!, point, PIPE * CM));
  for (const joint of points.slice(1, 3)) pieces.push(new THREE.SphereGeometry(PIPE * CM * 1.02, 14, 8).translate(joint.x, joint.y, joint.z));
  // Clamps on the wall
  for (let h = low - 25; h > bottom + 20; h -= 180) pieces.push(tube(world(foot, h), world(foot, h - 2.5), (PIPE + 0.6) * CM));
  return pieces;
}

function tube(a: THREE.Vector3, b: THREE.Vector3, radius: number): THREE.BufferGeometry {
  const direction = b.clone().sub(a);
  const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), 14, 1);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()));
  return geometry.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
