import * as THREE from 'three';
import { localToPlan } from '../catalog/placement';
import type { Part } from '../catalog/types';
import type { PlacedObject, Vec2 } from '../model/types';
import { degToRad } from '../utils/math';
import { unionOfRects, type AxisRect } from '../utils/rectUnion';
import { CM } from './meshBuilder';

interface Run {
  angle: number;
  face: number;
  offset: number;
  depth: number;
  part: Part;
  pieces: (AxisRect & { id: string })[];
}

/** One continuous stone cut, including the bevel, sink cutout and exposed
 * edges. Project through the slab on a slant so a vein never restarts when
 * the surface normal turns a corner. Coordinates are in metres. */
export function marbleUVs(g: THREE.BufferGeometry, vertical = false, run?: Run) {
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const p = g.getAttribute('position'), uv = g.getAttribute('uv');
  // Unfold the worktop and its backsplash along their shared back edge.
  const c = Math.cos(run?.angle ?? 0), s = Math.sin(run?.angle ?? 0);
  const xEnd = run ? Math.max(...run.pieces.map(p => p.x1)) * CM : max.x;
  const edge = run ? (run.offset + run.face * run.depth / 2) * CM : min.z;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = p.getZ(i);
    const x = (vertical ? u : u * c + v * s) - xEnd;
    const y = vertical ? p.getY(i) - min.y : (v * c - u * s - edge) * (run ? -run.face : 1);
    const depth = vertical ? v - (run?.face === -1 ? min.z : max.z) : p.getY(i) - max.y;
    uv.setXY(i, 2.10 + .67 * x - .14 * y + .42 * depth, .72 + .14 * x + .67 * y + .78 * depth);
  }
}

/** Collect the already clipped spans in the plane of the wall, independent
 * of unit width, mirroring or the direction of a corner return. */
export class MarbleBacks {
  private runs: Run[] = [];

  add(o: PlacedObject, part: Part, side: boolean) {
    const angle = degToRad(((o.rotation + (side ? 90 : 0)) % 180 + 180) % 180);
    const c = Math.cos(angle), s = Math.sin(angle);
    const p = localToPlan(o, part);
    const x = p.x * c + p.y * s, offset = p.y * c - p.x * s;
    const length = side ? part.d * o.scale.y : part.w * o.scale.x;
    const depth = side ? part.w * o.scale.x : part.d * o.scale.y;
    const y0 = o.elevation + part.z * o.scale.z;
    const intoRoom = localToPlan(o, side ? { x: o.mirrored ? -1 : 1, y: 0 } : { x: 0, y: 1 });
    const face = Math.sign((intoRoom.y - o.position.y) * c - (intoRoom.x - o.position.x) * s);
    let run = this.runs.find(r => r.face === face && Math.abs(r.angle - angle) < 1e-6 &&
      Math.abs(r.offset - offset) < .15 && Math.abs(r.depth - depth) < .12);
    if (!run) {
      run = { angle, offset, depth, face, part, pieces: [] };
      this.runs.push(run);
    }
    run.pieces.push({ x0: x - length / 2, x1: x + length / 2, y0, y1: y0 + part.h * o.scale.z, id: o.id });
  }

  worktop(g: THREE.BufferGeometry, ids: readonly string[]) {
    // At a corner keep the cut continuous across the entire horizontal
    // surface, matching the longer wall of the two.
    let best: Run | undefined;
    let length = 0;
    for (const run of this.runs) {
      let overlap = 0;
      for (const p of run.pieces) if (ids.includes(p.id)) overlap += p.x1 - p.x0;
      if (overlap > length) { best = run; length = overlap; }
    }
    marbleUVs(g, false, best);
  }

  *slabs() {
    const path = (points: Vec2[]) => points.map(p => new THREE.Vector2(p.x * CM, p.y * CM));
    for (const run of this.runs) {
      const { angle, offset, depth, part, pieces } = run;
      // Only weld sub-millimetre gaps. Never bridge a missing cabinet or a door.
      for (const area of unionOfRects(pieces, .08)) {
        const shape = new THREE.Shape(path(area.outer));
        shape.holes = area.holes.map(hole => new THREE.Path(path(hole)));
        const bevel = Math.min(.08, depth / 4) * CM;
        const g = new THREE.ExtrudeGeometry(shape, {
          depth: depth * CM - 2 * bevel, bevelThickness: bevel, bevelSize: bevel,
          bevelOffset: -bevel, bevelSegments: 2, curveSegments: 1,
        });
        g.clearGroups();
        marbleUVs(g, true, run);
        const box = g.boundingBox!;
        const ids = new Set(pieces.filter(p => p.x1 * CM > box.min.x && p.x0 * CM < box.max.x &&
          p.y1 * CM > box.min.y && p.y0 * CM < box.max.y).map(p => p.id));
        g.translate(0, 0, (offset - depth / 2) * CM + bevel).rotateY(-angle);
        yield { geometry: g, part, ids: [...ids] };
      }
    }
  }
}
