import { JOINT_TOLERANCE } from './queries';
import { createId } from './ids';
import type { Room, Vec2, Wall } from './types';
import {
  labelPoint,
  lineIntersection,
  pointInPolygon,
  polygonArea,
  projectOnSegment,
  segmentIntersection,
  signedArea,
} from '../utils/geometry';
import { cleanNumber } from '../utils/math';
import { add, angleOf, distance, nearlyEqual, normalize, perp, scale, sub } from '../utils/vec2';

/** Rooms smaller than this net area (cm²) are ignored (0.25 m²). */
const MIN_ROOM_AREA = 2500;

export interface DetectedRoom {
  /** Polygon along the inner wall faces (net area). */
  readonly polygon: readonly Vec2[];
}

interface Edge {
  readonly a: number;
  readonly b: number;
  readonly thickness: number;
}

/**
 * Finds all closed rooms enclosed by walls.
 *
 * How it works:
 * 1. Every wall is cut where other walls touch it (T-junctions) or cross it. The model itself is not changed.
 * 2. The resulting pieces form a graph. Dead ends (walls sticking into a room) are removed.
 * 3. Walking around the graph always taking the sharpest turn yields every enclosed face once.
 * 4. Each face is shrunk by half the wall thickness per side, giving the net floor area.
 */
export function detectRooms(walls: readonly Wall[]): DetectedRoom[] {
  return traceWallFaces(walls).rooms;
}

/**
 * Outer outlines of the house (plan cm): for every closed group of walls the polygon along the outer wall
 * faces, so it covers the rooms and the walls around them. Walls that do not enclose anything are ignored.
 * Used for flat roofs that follow the real shape of the house instead of the rectangle around it.
 */
export function detectOutlines(walls: readonly Wall[]): Vec2[][] {
  return traceWallFaces(walls).outlines;
}

function traceWallFaces(walls: readonly Wall[]): { rooms: DetectedRoom[]; outlines: Vec2[][] } {
  const vertices: Vec2[] = [];
  const vertexIndex = (p: Vec2): number => {
    const found = vertices.findIndex((q) => nearlyEqual(p, q, JOINT_TOLERANCE));
    if (found >= 0) return found;
    vertices.push(p);
    return vertices.length - 1;
  };

  // 1. Split walls at junctions and crossings
  const edgeMap = new Map<string, Edge>();
  for (const wall of walls) {
    if (distance(wall.start, wall.end) < 1) continue;
    const cuts: number[] = [0, 1];
    for (const other of walls) {
      if (other === wall) continue;
      for (const p of [other.start, other.end]) {
        const projection = projectOnSegment(p, wall.start, wall.end);
        if (projection.distance <= JOINT_TOLERANCE) cuts.push(projection.t);
      }
      const crossing = segmentIntersection(wall.start, wall.end, other.start, other.end);
      if (crossing) cuts.push(crossing.t);
    }
    cuts.sort((m, n) => m - n);
    let previous: number | null = null;
    for (const t of cuts) {
      const point = add(wall.start, scale(sub(wall.end, wall.start), t));
      const index = vertexIndex(point);
      if (previous !== null && previous !== index) {
        const key = previous < index ? `${previous}-${index}` : `${index}-${previous}`;
        const existing = edgeMap.get(key);
        if (!existing || existing.thickness < wall.thickness) {
          edgeMap.set(key, { a: previous, b: index, thickness: wall.thickness });
        }
      }
      previous = index;
    }
  }

  // 2. Remove dead ends repeatedly
  let edges = [...edgeMap.values()];
  for (;;) {
    const degree = new Map<number, number>();
    for (const edge of edges) {
      degree.set(edge.a, (degree.get(edge.a) ?? 0) + 1);
      degree.set(edge.b, (degree.get(edge.b) ?? 0) + 1);
    }
    const remaining = edges.filter((edge) => degree.get(edge.a)! > 1 && degree.get(edge.b)! > 1);
    if (remaining.length === edges.length) break;
    edges = remaining;
  }

  // 3. Trace faces over directed half-edges
  interface HalfEdge {
    readonly from: number;
    readonly to: number;
    readonly thickness: number;
    readonly angle: number;
  }
  const outgoing = new Map<number, HalfEdge[]>();
  const addHalf = (from: number, to: number, thickness: number) => {
    const angle = angleOf(sub(vertices[to]!, vertices[from]!));
    const list = outgoing.get(from) ?? [];
    list.push({ from, to, thickness, angle });
    outgoing.set(from, list);
  };
  for (const edge of edges) {
    addHalf(edge.a, edge.b, edge.thickness);
    addHalf(edge.b, edge.a, edge.thickness);
  }
  for (const list of outgoing.values()) list.sort((m, n) => m.angle - n.angle);

  const visited = new Set<HalfEdge>();
  const rooms: DetectedRoom[] = [];
  const outlines: Vec2[][] = [];
  for (const list of outgoing.values()) {
    for (const startEdge of list) {
      if (visited.has(startEdge)) continue;
      const face: HalfEdge[] = [];
      let current: HalfEdge | undefined = startEdge;
      while (current && !visited.has(current)) {
        visited.add(current);
        face.push(current);
        const atNext: HalfEdge[] = outgoing.get(current.to) ?? [];
        const from: number = current.from;
        const reverseIndex = atNext.findIndex((h) => h.to === from);
        // Next edge clockwise from the way back = sharpest left turn -> faces run counter-clockwise.
        current = atNext[(reverseIndex - 1 + atNext.length) % atNext.length];
      }
      if (current !== startEdge || face.length < 3) continue;
      const centerPolygon = face.map((h) => vertices[h.from]!);
      if (signedArea(centerPolygon) <= 0) {
        // Outer boundary of a group of walls: moved outwards to the outer wall faces
        const outer = insetPolygon(face.map((h) => ({ point: vertices[h.from]!, next: vertices[h.to]!, half: h.thickness / 2 })));
        if (outer && Math.abs(signedArea(outer)) >= MIN_ROOM_AREA) outlines.push(outer.map(cleanPoint).reverse());
        continue;
      }
      const net = insetPolygon(face.map((h) => ({ point: vertices[h.from]!, next: vertices[h.to]!, half: h.thickness / 2 })));
      if (net && signedArea(net) >= MIN_ROOM_AREA) rooms.push({ polygon: net.map(cleanPoint) });
    }
  }
  return { rooms, outlines };
}

const cleanPoint = (p: Vec2): Vec2 => ({ x: cleanNumber(p.x), y: cleanNumber(p.y) });

/** Moves every edge of a counter-clockwise polygon inwards by its own distance. */
function insetPolygon(edges: ReadonlyArray<{ point: Vec2; next: Vec2; half: number }>): Vec2[] | null {
  const lines = edges.map((edge) => {
    const direction = normalize(sub(edge.next, edge.point));
    return { origin: add(edge.point, scale(perp(direction), edge.half)), direction };
  });
  const result: Vec2[] = [];
  for (let i = 0; i < lines.length; i++) {
    const previous = lines[(i - 1 + lines.length) % lines.length]!;
    const current = lines[i]!;
    const corner = lineIntersection(previous.origin, previous.direction, current.origin, current.direction);
    if (corner) result.push(corner);
    else if (Math.abs(previous.direction.x - current.direction.x) + Math.abs(previous.direction.y - current.direction.y) < 1e-6) {
      continue; // collinear pieces of the same wall line -> no corner needed
    } else return null;
  }
  return result.length >= 3 ? result : null;
}

/** Net floor area in m². */
export const roomAreaSquareMeters = (room: Pick<Room, 'polygon'>): number => polygonArea(room.polygon) / 10000;

/**
 * Combines freshly detected rooms with the rooms stored before the change: a new room keeps the id,
 * name and materials of the old room it overlaps, otherwise it gets a new name "Raum N".
 */
export function reconcileRooms(previous: readonly Room[], detected: readonly DetectedRoom[]): Room[] {
  const used = new Set<string>();
  const result: Room[] = [];
  const sorted = [...detected].sort((a, b) => polygonArea(b.polygon) - polygonArea(a.polygon));
  const pending: DetectedRoom[] = [];
  for (const room of sorted) {
    const inner = labelPoint(room.polygon);
    const match = previous.find(
      (old) =>
        !used.has(old.id) &&
        (pointInPolygon(labelPoint(old.polygon), room.polygon) || pointInPolygon(inner, old.polygon)),
    );
    if (match) {
      used.add(match.id);
      result.push({ ...match, polygon: room.polygon });
    } else pending.push(room);
  }
  const names = new Set([...previous.map((room) => room.name), ...result.map((room) => room.name)]);
  let counter = 1;
  for (const room of pending) {
    while (names.has(`Raum ${counter}`)) counter++;
    const name = `Raum ${counter}`;
    names.add(name);
    result.push({ id: createId('room'), name, polygon: room.polygon });
  }
  // Stable order: top-left first, so lists in the UI do not jump around
  return result.sort((a, b) => {
    const pa = labelPoint(a.polygon);
    const pb = labelPoint(b.polygon);
    return Math.abs(pa.y - pb.y) > 50 ? pa.y - pb.y : pa.x - pb.x;
  });
}
