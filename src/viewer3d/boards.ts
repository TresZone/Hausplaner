import * as THREE from 'three';

/** Rows of real boards and small screws as one mesh each: far lighter than a rounded box per piece (cm). */

type Vec = [x: number, y: number, z: number];

/** A board: its middle in the plan, lower edge, and size along x, y and up. */
export interface Board { readonly x: number; readonly y: number; readonly z: number; readonly w: number; readonly d: number; readonly h: number }

/** Collects flat faces in plan coordinates [x, depth, height] and turns each of them to its normal. */
class Flat {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];

  polygon(points: readonly Vec[], normal: Vec, texture: (p: Vec) => readonly [number, number]): void {
    const [a, b, c] = points as [Vec, Vec, Vec];
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const facing = (e[1] * f[2] - e[2] * f[1]) * normal[0] + (e[2] * f[0] - e[0] * f[2]) * normal[1] + (e[0] * f[1] - e[1] * f[0]) * normal[2];
    // Plan depth becomes world z, which mirrors the turning direction
    const ring = facing > 0 ? [...points].reverse() : points;
    const length = Math.hypot(...normal);
    for (let i = 1; i + 1 < ring.length; i++) for (const p of [ring[0]!, ring[i]!, ring[i + 1]!]) {
      this.pos.push(p[0] * 0.01, p[2] * 0.01, p[1] * 0.01);
      this.nor.push(normal[0] / length, normal[2] / length, normal[1] / length);
      const [u, v] = texture(p);
      this.uv.push(u * 0.01, v * 0.01);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}

/** Every board shows another section of the grain, the same one in every rebuild. */
const section = (i: number): number => ((i * 0.61803) % 1) * 150;

/** Boards with chamfered edges; the grain runs along x, or upwards with `upright`. */
export function boards(list: readonly Board[], chamfer: number, upright = false): THREE.BufferGeometry {
  const faces = new Flat();
  const signs = [-1, 1] as const;
  list.forEach(({ x, y, z, w, d, h }, i) => {
    const middle: Vec = [x, y, z + h / 2], half: Vec = [w / 2, d / 2, h / 2];
    const c = Math.min(chamfer, ...half.map((side) => side * 0.45));
    /** Corner of the board where it lies in the face across `axis`. */
    const corner = (axis: number, s: Vec): Vec => half.map((side, k) => middle[k]! + s[k]! * (k === axis ? side : side - c)) as Vec;
    const along = upright ? 2 : 0, shift = section(i + 1);
    const texture = (normal: Vec) => {
      const others = [0, 1, 2].filter((k) => k !== along);
      const across = Math.abs(normal[others[0]!]!) > Math.abs(normal[others[1]!]!) ? others[1]! : others[0]!;
      return (p: Vec) => [p[along]! + shift, p[across]! + shift * 0.37] as const;
    };
    const add = (points: Vec[], normal: Vec) => faces.polygon(points, normal, texture(normal));
    for (let axis = 0; axis < 3; axis++) {
      const [b, e] = [(axis + 1) % 3, (axis + 2) % 3];
      const at = (s: number, sb: number, se: number): Vec => { const v: Vec = [0, 0, 0]; v[axis] = s; v[b] = sb; v[e] = se; return v; };
      for (const s of signs) {
        add([at(s, -1, -1), at(s, 1, -1), at(s, 1, 1), at(s, -1, 1)].map((v) => corner(axis, v)), at(s, 0, 0));
        // The bevel towards the next axis
        for (const t of signs) add([corner(axis, at(s, t, -1)), corner(axis, at(s, t, 1)), corner(b, at(s, t, 1)), corner(b, at(s, t, -1))], at(s, t, 0));
      }
    }
    for (const sx of signs) for (const sy of signs) for (const sz of signs) {
      const s: Vec = [sx, sy, sz];
      add([corner(0, s), corner(1, s), corner(2, s)], s);
    }
  });
  return faces.geometry();
}

/** Upright laths that end in a point of `point` cm. */
export function pickets(list: readonly Board[], point: number): THREE.BufferGeometry {
  const faces = new Flat();
  list.forEach(({ x, y, z, w, d, h }, i) => {
    const shift = section(i + 1);
    const outline = [[-w / 2, 0], [w / 2, 0], [w / 2, h - point], [0, h], [-w / 2, h - point]] as const;
    const at = ([across, up]: readonly [number, number], side: number): Vec => [x + across, y + (side * d) / 2, z + up];
    const texture = (p: Vec) => [p[2] + shift, p[0] + p[1] + shift * 0.37] as const;
    for (const side of [-1, 1]) faces.polygon(outline.map((p) => at(p, side)), [0, side, 0], texture);
    outline.forEach((p, k) => {
      const q = outline[(k + 1) % outline.length]!;
      faces.polygon([at(p, -1), at(p, 1), at(q, 1), at(q, -1)], [q[1] - p[1], 0, p[0] - q[0]], texture);
    });
  });
  return faces.geometry();
}

/** Flat round heads of screws, holes of a loudspeaker …: six-sided, seen from above or (`front`) from the front. */
export function dots(points: readonly Vec[], diameter: number, front = false): THREE.BufferGeometry {
  const faces = new Flat();
  for (const [x, y, z] of points) {
    const ring = Array.from({ length: 6 }, (_, i): Vec => {
      const a = (i * Math.PI) / 3, c = (Math.cos(a) * diameter) / 2, s = (Math.sin(a) * diameter) / 2;
      return front ? [x + c, y, z + s] : [x + c, y + s, z];
    });
    faces.polygon(ring, front ? [0, 1, 0] : [0, 0, 1], (p) => [p[0], p[1]]);
  }
  return faces.geometry();
}
