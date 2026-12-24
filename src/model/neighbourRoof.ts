import { signedArea } from '../utils/geometry';
import type { Vec2 } from '../utils/vec2';
import type { Vec3 } from '../utils/vec3';

/**
 * The real roof of a neighbouring house (format 21): its faces as flat polygons in plan cm, z = height above the
 * ground the house stands on. The walls are not stored: they stand under the outer edges of the roof.
 */
export type NeighbourRoof = readonly (readonly Vec3[])[];

/** Corners closer than this (cm) count as the same: the land survey rounds each building part on its own. */
const SAME = 15;

/** Height of the highest point (cm). */
export const roofTop = (roof: NeighbourRoof): number => roof.reduce((top, face) => face.reduce((max, p) => Math.max(max, p.z), top), 0);

export const moveRoof = (roof: NeighbourRoof, delta: Vec2): NeighbourRoof =>
  roof.map((face) => face.map((p) => ({ x: p.x + delta.x, y: p.y + delta.y, z: p.z })));

/** Stretches walls and roof evenly to a new height (cm); all faces stay flat. */
export function scaleRoof(roof: NeighbourRoof, height: number): NeighbourRoof {
  const top = roofTop(roof);
  if (top <= 0) return roof;
  return roof.map((face) => face.map((p) => ({ ...p, z: Math.round((p.z * height) / top) })));
}

/**
 * Edges of the roof with a wall below: all that do not continue in another face (ridges, valleys, hips). Each
 * edge runs so that its own face lies in the direction (-dy, dx) of it.
 */
export function openEdges(roof: NeighbourRoof): Array<readonly [Vec3, Vec3]> {
  const edges = roof.flatMap((face, index) => {
    const ring = signedArea(face) < 0 ? [...face].reverse() : face;
    return ring.map((a, i) => ({ index, a, b: ring[(i + 1) % ring.length]! }));
  });
  // Edges sorted into cells by their middle, so only close ones are compared
  const cell = (value: number) => Math.floor(value / SAME);
  const middle = ({ a, b }: { a: Vec3; b: Vec3 }) => [cell((a.x + b.x) / 2), cell((a.y + b.y) / 2)] as const;
  const cells = new Map<string, typeof edges>();
  for (const edge of edges) {
    const key = middle(edge).join();
    const list = cells.get(key);
    if (list) list.push(edge);
    else cells.set(key, [edge]);
  }
  const same = (p: Vec3, q: Vec3) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) <= SAME;
  const around = [-1, 0, 1];
  return edges
    .filter((edge) => {
      if (Math.hypot(edge.a.x - edge.b.x, edge.a.y - edge.b.y) < 1) return false;
      const [x, y] = middle(edge);
      return !around.some((dx) =>
        around.some((dy) =>
          cells.get(`${x + dx},${y + dy}`)?.some(
            (other) => other.index !== edge.index && ((same(edge.a, other.b) && same(edge.b, other.a)) || (same(edge.a, other.a) && same(edge.b, other.b))),
          ),
        ),
      );
    })
    .map(({ a, b }) => [a, b] as const);
}

/** Gable roof over a rectangle (four corners in order), the ridge along its longer side. */
export function gableRoof(rectangle: readonly Vec2[], eaves: number, ridge: number): NeighbourRoof {
  const [p, q, r, s] = rectangle as readonly [Vec2, Vec2, Vec2, Vec2];
  const [a, b, c, d] = Math.hypot(q.x - p.x, q.y - p.y) >= Math.hypot(r.x - q.x, r.y - q.y) ? [p, q, r, s] : [q, r, s, p];
  const at = (point: Vec2, z: number): Vec3 => ({ x: point.x, y: point.y, z });
  const between = (from: Vec2, to: Vec2): Vec3 => ({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, z: ridge });
  const start = between(a, d);
  const end = between(b, c);
  return [
    [at(a, eaves), at(b, eaves), end, start],
    [at(c, eaves), at(d, eaves), start, end],
  ];
}
