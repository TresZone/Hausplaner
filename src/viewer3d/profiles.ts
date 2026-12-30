import * as THREE from 'three';
import type { Part } from '../catalog/types';

// Local coordinates in cm. A profile starts at the underside, climbs around
// the outer edge, then turns back towards the centre (including hollow bowls).
type Ring = readonly [radiusX: number, radiusZ: number, height: number, tone?: number];
type Vertex = [x: number, y: number, z: number];
export function loft(
  rings: readonly Ring[],
  sides: number,
  exponent: number,
  deform?: (x: number, y: number, z: number, r: number, a: number) => Vertex,
) {
  const pos: number[] = [],
    uv: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const power = (v: number) => (Math.abs(v) < 1e-10 ? 0 : Math.sign(v) * Math.abs(v) ** exponent);
  const shaded = rings.some((r) => r[3] !== undefined);
  for (const [k, [rx, rz, y, tone = 1]] of rings.entries()) {
    const pole = rx === 0 && rz === 0;
    const start = pos.length / 3;
    for (let i = 0; i < (pole ? 1 : sides); i++) {
      const a = (i * Math.PI * 2) / sides;
      const x = rx * power(Math.cos(a)),
        z = rz * power(Math.sin(a));
      const [px, py, pz] = deform ? deform(x, y, z, k, a) : [x, y, z];
      pos.push(px * 0.01, py * 0.01, pz * 0.01);
      uv.push(0.01 * (px + py * 0.48), 0.01 * (pz + py * 0.82));
      if (shaded) colors.push(...Array(3).fill(Math.round(255 * tone)));
    }
    if (!k) continue;
    const prevPole = rings[k - 1]![0] === 0;
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const a = start - sides + i,
        b = start - sides + j,
        c = start + i,
        d = start + j;
      if (prevPole) indices.push(start - 1, c, d);
      else if (pole) indices.push(a, start, b);
      else indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (shaded) geo.setAttribute('color', new THREE.Uint8BufferAttribute(colors, 3, true));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function place(g: THREE.BufferGeometry, p: Part) {
  if (p.pitch) g.rotateX((-p.pitch * Math.PI) / 180);
  if (p.rotation) g.rotateY((-p.rotation * Math.PI) / 180);
  return g.translate(p.x * 0.01, (p.z + p.h / 2) * 0.01, p.y * 0.01);
}

// Sculpted boxing, recessed stitching and a rolled cord at both lips.
// Distance from the edge is specified in cm, independent of cushion length.
export function seatPad(
  p: Part,
  back: boolean,
  fine: boolean,
  tufts: boolean,
  form?: import('../model/types').FurnitureDesign['padding'],
) {
  const w = p.w / 2,
    l = (back ? p.h : p.d) / 2,
    t = (back ? p.d : p.h) / 2;
  const r = Math.min(t * (form === 'box' ? 0.24 : form === 'cloud' ? 0.9 : 0.66), w * 0.25, l * 0.25);
  const rows: Ring[] = [
    [0, 0, -t, 0.65],
    [w - r, l - r, -t, 0.69],
    [w - 0.45 * r, l - 0.45 * r, -0.9 * t, 0.78],
    [w - 0.12 * r, l - 0.12 * r, -0.7 * t, 0.83],
  ];
  const cord = (s: number) => {
    for (const i of [-2, -1, 0, 1, 2]) {
      const f = 1 - Math.abs(i) / 2;
      rows.push([
        w - 0.32 + f * 0.32,
        l - 0.32 + f * 0.32,
        t * s * 0.55 + Math.min(0.145, t * 0.055) * i,
        i === 0 ? 1 : Math.abs(i) === 1 ? 0.83 : 0.51,
      ]);
    }
  };
  if (fine) cord(-1);
  rows.push([w - 0.24, l - 0.24, 0, 0.91]);
  if (fine) cord(1);
  rows.push(
    [w - 0.13 * r, l - 0.13 * r, t * 0.69, 0.94],
    [w - 0.48 * r, l - 0.48 * r, t * 0.87, 1],
    [w - r, l - r, t * 0.96, 1],
  );
  const n = form === 'tuft' ? (fine ? 28 : 16) : fine ? 15 : 6;
  for (let i = 1; i <= n; i++) {
    const f = 1 - i / n;
    rows.push([
      (w - r) * f,
      (l - r) * f,
      t * (0.96 + (form === 'cloud' ? 0.29 : form === 'box' ? 0.055 : 0.12) * (1 - f * f)),
      1,
    ]);
  }
  const seed = p.x * 0.13 + p.y * 0.23;
  const g = loft(
    rows,
    form === 'tuft' ? (fine ? 96 : 64) : fine ? 64 : 32,
    form === 'cloud' ? 0.62 : form === 'box' ? 0.16 : back ? 0.45 : 0.31,
    (x, y, z, _k, a) => {
      const u = x / w,
        v = z / l,
        edge = Math.max(Math.abs(u), Math.abs(v));
      const top = Math.max(y / t, 0);
      const wrinkle = 0.31 * Math.sin(13 * a + seed + u * 5) + 0.19 * Math.sin(21 * a + v * 5 - seed);
      const fold = wrinkle * Math.exp(-((edge - 0.81) ** 2) * 42);
      let dent = 0;
      if (tufts) for (const cx of [-0.46, 0.46]) dent += Math.exp(-((u - cx) ** 2 * 45 + (v + 0.06) ** 2 * 28)) * 1.8;
      if (form === 'tuft') {
        const rows = Math.max(2, Math.round(l / 13));
        const cols = Math.max(2, Math.round(w / 14));
        const sx = Math.sin((Math.PI * (u + 1) * cols) / 2),
          sy = Math.sin((Math.PI * (v + 1) * rows) / 2);
        dent =
          (1.62 * Math.exp(-7 * (sx * sx + sy * sy)) +
            0.42 * Math.exp(-14 * Math.min(sx * sx, sy * sy)) -
            0.5 * Math.abs(sx * sy)) *
          (1 - edge ** 6);
      }
      const sink = back ? 0 : 0.85 * Math.exp(-4 * (u * u + v * v));
      return [
        x * (back ? 1 - 0.055 * v ** 4 : 1),
        y + top * (fold - dent - sink),
        z + (back ? 0.5 * Math.sin(5 * u + seed) * v ** 4 : 0),
      ];
    },
  );
  if (back) g.rotateX(Math.PI / 2);
  return place(g, p);
}

export function tableEdge(p: Part, fine: boolean, oval: boolean) {
  const w = p.w / 2,
    l = p.d / 2,
    t = p.h / 2,
    b = Math.min(t * 0.32, 0.55);
  const g = loft(
    [
      [0, 0, -t],
      [w - 2.8, l - 2.8, -t],
      [w - 2.2, l - 2.2, -t + 0.1],
      [w - b, l - b, -t * 0.04],
      [w - 0.09, l - 0.09, t * 0.16],
      [w, l, t * 0.26],
      [w, l, t - b],
      [w - b * 0.32, l - b * 0.32, t - 0.06],
      [w - b, l - b, t],
      [0, 0, t],
    ],
    fine ? 80 : 40,
    oval ? 1 : 0.21,
  );
  return place(g, p);
}

export function bathShell(p: Part, fine: boolean) {
  const w = p.w / 2,
    d = p.d / 2,
    t = p.h / 2;
  return place(
    loft(
      [
        [0, 0, -t],
        [w - 13, d - 9, -t],
        [w - 11, d - 8, -t + 0.45],
        [w - 9, d - 6.8, -t + 2],
        [w - 7, d - 5, -t + 6],
        [w - 3, d - 2.2, 0],
        [w - 0.35, d - 0.2, t - 7],
        [w, d, t - 1],
        [w - 0.12, d - 0.12, t - 0.4],
        [w - 0.55, d - 0.55, t],
        [w - 2, d - 2, t],
        [w - 2.7, d - 2.7, t - 0.6],
        [w - 3, d - 3, t - 2],
        [w - 4, d - 3.8, t - 8],
        [w - 9, d - 6, 0],
        [w - 15, d - 9, -t + 16],
        [w - 19, d - 12, -t + 12],
        [w - 24, d - 16, -t + 10.2],
        [w - 26, d - 18, -t + 10],
        [0, 0, -t + 10],
      ],
      fine ? 80 : 40,
      0.75,
    ),
    p,
  );
}

// Sweep along a curved path in plan coordinates [x, depth, height].
export function pipe(path: readonly (readonly [number, number, number])[], radius: number, fine: boolean) {
  const curve = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new THREE.Vector3(x * 0.01, z * 0.01, y * 0.01)));
  const g = new THREE.TubeGeometry(curve, (path.length - 1) * (fine ? 5 : 3), radius * 0.01, fine ? 12 : 7, false);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * curve.getLength(), uv.getY(i) * radius * 0.06283);
  return g;
}

/**
 * Curved surface from a formula: `f` gives the point in plan cm [x, depth, height] for u, v = 0 … 1. The faces
 * turn away from `inside`, so mirrored halves need no second formula. Texture distances are in meters.
 */
export function sheet(nu: number, nv: number, f: (u: number, v: number) => readonly [number, number, number], inside: readonly [number, number, number]) {
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  const at = (i: number, j: number) => j * (nu + 1) + i;
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const [x, y, z] = f(i / nu, j / nv);
      pos.push(x * 0.01, z * 0.01, y * 0.01);
      let along = 0, across = 0;
      if (i) along = uv[2 * at(i - 1, j)]! + distance(pos, at(i, j), at(i - 1, j));
      if (j) across = uv[2 * at(i, j - 1) + 1]! + distance(pos, at(i, j), at(i, j - 1));
      uv.push(along, across);
      if (i && j) index.push(at(i - 1, j - 1), at(i - 1, j), at(i, j - 1), at(i, j - 1), at(i - 1, j), at(i, j));
    }
  // Sum of (face normal · direction from the inside): negative means the faces look inwards
  let outward = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const middle = new THREE.Vector3(inside[0] * 0.01, inside[2] * 0.01, inside[1] * 0.01);
  for (let i = 0; i < index.length; i += 3) {
    a.fromArray(pos, 3 * index[i]!);
    b.fromArray(pos, 3 * index[i + 1]!).sub(a);
    c.fromArray(pos, 3 * index[i + 2]!).sub(a);
    outward += b.cross(c).dot(a.sub(middle));
  }
  if (outward < 0) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2]!, index[i + 1]!];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const distance = (pos: readonly number[], a: number, b: number) =>
  Math.hypot(pos[3 * a]! - pos[3 * b]!, pos[3 * a + 1]! - pos[3 * b + 1]!, pos[3 * a + 2]! - pos[3 * b + 2]!);
