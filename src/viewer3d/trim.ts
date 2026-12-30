import * as THREE from 'three';
import { DEFAULT_MATERIALS, findSurfaceMaterial } from '../catalog/materials';
import { panelAt, panelRange } from '../model/wallPanels';
import type { Floor, Opening, Wall } from '../model/types';
import { MeshBuilder } from './meshBuilder';
import { roofWall } from '../model/roofWall';
import { isPassage } from '../catalog/doors';
import { pointInPolygon } from '../utils/geometry';

/** The skirting stops at the casing of a door (5 cm beside the opening), at an open passage right at its edge. */
const gapBeside = (opening: Opening): number => (isPassage(opening) ? 0 : 5);

/** Tiles reach down to the floor: no skirting in front of them. */
const tiledFoot = (wall: Wall, side: 'left' | 'right', u: number): boolean => {
  const panel = panelAt(wall, side, u, 0.5);
  return !!panel && findSurfaceMaterial(panel.materialId, DEFAULT_MATERIALS.wall).group === 'tiles';
};

/** Thin skirting on interior sides only. Section each wall by jambs and T-junctions.
 * Interior window boards stop short of the frame. All strips share one draw call. */
export function trimGeometry(floor: Floor): THREE.BufferGeometry | undefined {
  const builder = new MeshBuilder();
  for (const wall of floor.walls) {
    const dx = wall.end.x - wall.start.x,
      dy = wall.end.y - wall.start.y;
    const length = Math.hypot(dx, dy);
    if (length < 1 || wall.height < 9 || roofWall(wall)) continue;
    const openings = floor.openings.filter((o) => o.wallId === wall.id);
    for (const side of [-1, 1]) {
      const point = (t: number, d: number) => ({
        x: wall.start.x + (dx * t - side * dy * d) / length,
        y: wall.start.y + (dy * t + side * dx * d) / length,
      });
      const half = wall.thickness / 2;
      const inside = (t: number) => floor.rooms.some((r) => pointInPolygon(point(t, half + 1), r.polygon));
      const prism = (a: number, b: number, back: number, front: number, z: number, height: number) => {
        if (b - a < 0.1) return;
        builder.addPrism([point(a, back), point(b, back), point(b, front), point(a, front)], z, z + height);
      };
      // Intersect a line just inside this face with the net room boundaries.
      const cuts = [0, length];
      for (const room of floor.rooms) {
        const points = room.polygon.map((p) => ({
          t: ((p.x - wall.start.x) * dx + (p.y - wall.start.y) * dy) / length,
          d: (side * ((p.y - wall.start.y) * dx - (p.x - wall.start.x) * dy)) / length - half - 1,
        }));
        points.forEach((a, i) => {
          const b = points[(i + 1) % points.length]!;
          if (a.d < 0 === b.d < 0) return;
          const t = a.t + ((b.t - a.t) * a.d) / (a.d - b.d);
          if (t > 0 && t < length) cuts.push(t);
        });
      }
      for (const panel of wall.panels ?? []) if (panel.bottom < 1) cuts.push(...panelRange(wall, panel));
      const gaps = openings.filter((o) => o.sillHeight < 8);
      for (const o of gaps) cuts.push(Math.max(0, o.offset - o.width / 2 - gapBeside(o)), Math.min(length, o.offset + o.width / 2 + gapBeside(o)));
      cuts.sort((a, b) => a - b);
      for (let i = 1; i < cuts.length; i++) {
        const a = cuts[i - 1]!,
          b = cuts[i]!,
          mid = (a + b) / 2;
        if (!inside(mid) || gaps.some((o) => Math.abs(mid - o.offset) < o.width / 2 + gapBeside(o))) continue;
        if (tiledFoot(wall, side > 0 ? 'left' : 'right', mid)) continue;
        prism(a, b, half - 0.1, half + 1.45, 0.5, 6.6);
        prism(a, b, half - 0.1, half + 1.1, 7.1, 0.42);
      }
      for (const o of openings)
        if (o.kind === 'window' && o.sillHeight > 10 && inside(o.offset)) {
          prism(o.offset - o.width / 2 - 2, o.offset + o.width / 2 + 2, half - 0.4, half + 3.6, o.sillHeight - 2.8, 2.8);
        }
    }
  }
  return builder.isEmpty ? undefined : builder.build();
}
