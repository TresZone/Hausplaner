import * as THREE from 'three';
import { C, ball, box, cyl, lathe, rbox } from '../catalog/parts';
import type { Part } from '../catalog/types';
import { CELLS, gardenRandom } from './gardenFoliage';
import { loft, sheet } from './profiles';
import type { ModelPart } from './seating';

/** Tree, planter and raised bed in the realistic visit: branches and twigs that share the leaves of the hedges (cm). */

type Point = readonly [x: number, y: number, z: number];
/** A rounded group of leaves: its middle and half its size. */
type Clump = readonly [x: number, y: number, z: number, rx: number, ry: number, rz: number];

const { abs, cos, sin, max, min, PI } = Math;
const V = THREE.Vector3;

/** Tapered branch along a curve through the points. */
export function limb(path: readonly Point[], from: number, to: number, fine: boolean, flare = 0): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new V(x * 0.01, z * 0.01, y * 0.01)));
  const steps = (path.length - 1) * (fine ? 5 : 2), sides = from > 5 ? (fine ? 14 : 8) : fine ? 7 : 5;
  const g = new THREE.TubeGeometry(curve, steps, 0.01, sides, false);
  const pos = g.getAttribute('position'), uv = g.getAttribute('uv'), p = new V(), middle = new V();
  for (let j = 0; j <= steps; j++) {
    const t = j / steps;
    curve.getPointAt(t, middle);
    for (let i = 0; i <= sides; i++) {
      const k = j * (sides + 1) + i, a = (i / sides) * PI * 2;
      // Roots spread in five directions right above the ground
      const root = flare * (1 - t) ** 14 * (1 + 0.45 * cos(5 * a));
      const r = (from + (to - from) * t) * (1 + 0.05 * sin(3 * a + t * 5)) + root;
      p.fromBufferAttribute(pos, k).sub(middle).multiplyScalar(r).add(middle);
      pos.setXYZ(k, p.x, p.y, p.z);
      uv.setXY(k, (i / sides) * from * 0.0628, t * curve.getLength());
    }
  }
  g.computeVertexNormals();
  return g;
}

interface Leafage {
  /** Length of one twig (cm) and how many there are. */
  readonly twig: number;
  readonly count: number;
  readonly seed: number;
  /** Size of the dark inside compared to the clump. */
  readonly core?: number;
  readonly light?: number;
}

/** Clumps of leaves: a dark uneven inside that casts the shadow, and twigs growing out of it. */
export function leafage(clumps: readonly Clump[], { twig, count, seed, core = 0.74, light = 1 }: Leafage, fine: boolean): ModelPart[] {
  const random = gardenRandom(seed);
  const floor = min(...clumps.map((c) => c[2] - c[5])), top = max(...clumps.map((c) => c[2] + c[5]));
  const box0 = box(0, 0, 0, 1, 1, 1, C.leafDark);
  const crown = (c: Clump, n: number): ModelPart => ({
    ...box0, leaves: 'crown', mesh: () => {
      const g = new THREE.SphereGeometry(1, fine ? 14 : 9, fine ? 10 : 6);
      const pos = g.getAttribute('position'), uv = g.getAttribute('uv'), tone = new Uint8Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const r = core * (1 + 0.13 * sin(5 * x + n * 2) * cos(4 * z + n) + 0.09 * sin(7 * y + n * 3));
        pos.setXYZ(i, (c[0] + x * r * c[3]) * 0.01, (c[2] + y * r * c[5]) * 0.01, (c[1] + z * r * c[4]) * 0.01);
        uv.setXY(i, (uv.getX(i) * 6 * c[3]) / (twig * 6), (uv.getY(i) * 3 * c[5]) / (twig * 6));
        tone.fill(255 * min(1, light * (0.42 + 0.3 * ((c[2] + y * c[5] - floor) / (top - floor)))), 3 * i, 3 * i + 3);
      }
      g.setAttribute('color', new THREE.Uint8BufferAttribute(tone, 3, true));
      g.computeVertexNormals();
      return g;
    },
  });
  const sprays = () => {
    const areas = clumps.map((c) => (c[3] * c[4] + c[3] * c[5] + c[4] * c[5]) as number);
    const total = areas.reduce((a, b) => a + b, 0);
    const points: number[] = [], normals: number[] = [], uv: number[] = [], colors: number[] = [], faces: number[] = [];
    const out = new V(), grow = new V(), across = new V(), base = new V(), q = new V(), n = new V();
    clumps.forEach((c, index) => {
      const amount = Math.round((count * areas[index]!) / total);
      for (let i = 0; i < amount; i++) {
        const v = 1 - (2 * (i + 0.5)) / amount, a = i * 2.39996 + random() * 0.7, r = Math.sqrt(1 - v * v);
        out.set(cos(a) * r, v, sin(a) * r);
        const depth = core + 0.02 + (0.9 - core) * random() ** 0.8;
        base.set(c[0] + out.x * c[3] * depth, c[2] + out.y * c[5] * depth, c[1] + out.z * c[4] * depth);
        // Nothing grows inside a neighbouring clump
        if (clumps.some((o, k) => k !== index && ((base.x - o[0]) / o[3]) ** 2 + ((base.z - o[1]) / o[4]) ** 2 + ((base.y - o[2]) / o[5]) ** 2 < core * core * 0.8)) continue;
        grow.set(random() - 0.5, random() - 0.35, random() - 0.5).multiplyScalar(1.5).addScaledVector(out, 0.75).normalize();
        across.crossVectors(grow, out);
        if (across.lengthSq() < 1e-4) across.set(1, 0, 0);
        across.normalize().applyAxisAngle(grow, (random() - 0.5) * 1.9);
        const length = twig * (0.75 + random() * 0.5), width = length * (0.78 + random() * 0.3);
        const cell = Math.floor(random() * CELLS * CELLS), cu = cell % CELLS, cv = Math.floor(cell / CELLS);
        const height = (base.y - floor) / (top - floor);
        const tone = light * (0.5 + 0.42 * height + 0.12 * out.y) * (0.76 + 0.45 * random());
        const k = points.length / 3;
        for (let step = 0; step <= 2; step++) {
          const t = step / 2, shade = tone * (0.55 + 0.7 * t);
          for (const side of [-0.5, 0.5]) {
            q.copy(base).addScaledVector(grow, length * (t - 0.25)).addScaledVector(across, width * side);
            // Twigs bend down with the weight of their leaves
            q.y -= length * 0.16 * t * t;
            points.push(q.x * 0.01, max(q.y, 0.5) * 0.01, q.z * 0.01);
            n.copy(out).addScaledVector(across, 0.6 * side);
            n.y += 0.3;
            n.normalize();
            normals.push(n.x, n.y, n.z);
            colors.push(min(255, 255 * shade), min(255, 250 * shade), min(255, 225 * shade));
            uv.push((cu + 0.5 + side * 0.98) / CELLS, (cv + 0.006 + t * 0.988) / CELLS);
          }
        }
        faces.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k + 2, k + 3, k + 4, k + 4, k + 3, k + 5);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Uint8BufferAttribute(colors, 3, true));
    g.setIndex(faces);
    return g;
  };
  return [...clumps.map(crown), { ...box0, leaves: 'spray', mesh: sprays }];
}

const bark = (mesh: () => THREE.BufferGeometry): ModelPart => ({ ...cyl(0, 0, 0, 1, 1, 1, '#76665a', { finish: 'wood' }), mesh });

function tree(fine: boolean): ModelPart[] {
  const parts: ModelPart[] = [bark(() => limb([[0, 0, -3], [2, 1, 70], [-3, 2, 150], [1, -2, 235], [6, 3, 330], [2, 0, 430]], 14, 3.2, fine, 9))];
  const clumps: Clump[] = [[4, 0, 446, 76, 74, 66], [-6, 8, 330, 88, 86, 70]];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.39996 + 0.5, low = i < 5;
    const reach = low ? 98 - (i % 3) * 6 : 66, z = low ? 280 + (i % 3) * 22 : 385 + (i % 2) * 18;
    const from = low ? 170 + i * 17 : 270 + i * 12;
    const x = cos(a) * reach, y = sin(a) * reach;
    parts.push(bark(() => limb([[0, 0, from], [x * 0.35, y * 0.35, from + 42], [x * 0.8, y * 0.8, z - 8], [x, y, z + 12]], low ? 6 - i * 0.4 : 3.4, 1.1, fine)));
    if (fine) for (const s of [-1, 1]) parts.push(bark(() => limb(
      [[x * 0.42, y * 0.42, from + 50], [x * 0.75 - s * y * 0.32, y * 0.75 + s * x * 0.32, z - 14], [x * 0.92 - s * y * 0.42, y * 0.92 + s * x * 0.42, z + 16]], 2, 0.8, fine)));
    const r = (low ? 56 : 58) + (i % 3) * 5;
    clumps.push([x * 0.95, y * 0.95, z + 14 + (i % 4) * 5, r, r, (low ? 50 : 54) - (i % 2) * 8]);
  }
  return [...parts, ...leafage(clumps, { twig: fine ? 40 : 52, count: fine ? 4400 : 1500, seed: 71, light: 1.3, core: 0.68 }, fine)];
}

/** Heap of soil with crumbs, its edge at height z. */
const soil = (x: number, y: number, z: number, w: number, d: number, round: boolean, fine: boolean): ModelPart => ({
  ...box(x, y, z, w, d, 2, C.soil, { finish: 'terracotta' }),
  mesh: () => loft([1, 0.9, 0.72, 0.5, 0.26, 0].map((r, i) => [w * 0.5 * r, d * 0.5 * r, i ? 1.4 : 0] as const), fine ? 40 : 20, round ? 1 : 0.12,
    (px, py, pz, k, a) => [px, py + (k ? 0.7 * sin(px * 0.6 + k * 2) * cos(pz * 0.7 + a) : 0), pz]).translate(x * 0.01, z * 0.01, y * 0.01),
});

function planter(fine: boolean): ModelPart[] {
  const shell: [number, number][] = [
    [0, 0], [0.36, 0], [0.375, 0.02], [0.4, 0.2], [0.44, 0.52], [0.472, 0.84], [0.474, 0.9], [0.494, 0.91], [0.5, 0.925], [0.5, 0.985], [0.494, 1], [0.455, 1], [0.445, 0.985], [0.435, 0.9], [0, 0.9],
  ];
  const stems = Array.from({ length: 5 }, (_, i) => {
    const a = i * 2.4;
    return bark(() => limb([[cos(a) * 3, sin(a) * 3, 48], [cos(a) * 7, sin(a) * 7, 64], [cos(a) * 12, sin(a) * 12, 84]], 0.9, 0.5, false));
  });
  return [
    lathe(0, 0, 0, 60, 60, 55, C.concrete, shell),
    soil(0, 0, 50.5, 53, 53, true, fine), ...stems,
    ...leafage([[0, 0, 86, 23, 23, 21], [-10, 5, 74, 17, 17, 14], [11, -4, 75, 17, 17, 14], [2, 11, 70, 17, 16, 12], [-2, -10, 72, 17, 17, 13]],
      { twig: 13, count: fine ? 950 : 420, seed: 12, light: 1.1 }, fine),
  ];
}

/** Lettuce: rings of wavy leaves around a closed heart. */
function lettuce(x: number, y: number, z: number, size: number, color: string, fine: boolean): ModelPart {
  return {
    ...box(x, y, z, size, size, size, color, { finish: 'plant' }),
    mesh: () => {
      const rings = 3, around = 9;
      const leaves = Array.from({ length: rings * around }, (_, i) => {
        const ring = Math.floor(i / around), a = i * 2.39996 + x, open = 1 - ring / rings;
        const length = size * (0.34 + 0.24 * open), w = size * (0.17 + 0.1 * open);
        return sheet(4, fine ? 4 : 3, (u, v) => {
          const s = (u - 0.5) * 2, wide = w * sin(PI * (0.12 + 0.8 * v)) ** 0.7;
          const r = size * 0.05 + length * v * (0.5 + 0.5 * open);
          const up = length * (1.15 - 0.72 * open) * sin(v * 1.9) + size * 0.045 * sin(u * 15 + a) * v * abs(s);
          const across = s * wide;
          return [x + cos(a) * r - sin(a) * across, y + sin(a) * r + cos(a) * across, z + up + 0.14 * w * s * s];
        }, [x, y, z + size * 3]);
      });
      return merge(leaves);
    },
  };
}

function merge(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  for (const g of geometries) {
    const start = pos.length / 3;
    pos.push(...g.getAttribute('position').array);
    normal.push(...g.getAttribute('normal').array);
    uv.push(...g.getAttribute('uv').array);
    for (const i of g.index!.array) index.push(i + start);
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(index);
  return out;
}

function raisedBed(fine: boolean): ModelPart[] {
  const parts: ModelPart[] = [];
  for (let i = 0; i < 5; i++) {
    const z = 1 + i * 15.4;
    for (const s of [-1, 1]) parts.push(box(0, s * 37.6, z, 119, 3.6, 14.5, C.oak, { sharp: true }), box(s * 57.4, 0, z, 3.6, 71.6, 14.5, C.oak, { sharp: true }));
  }
  for (const sx of [-1, 1]) {
    parts.push(rbox(sx * 57, 0, 78, 6, 80, 2.4, C.oak, 0.6));
    for (const sy of [-1, 1]) {
      // Corner posts with two bolts in every board
      parts.push(rbox(sx * 57, sy * 39.1, 0, 6, 1.7, 78, C.darkWood, 0.4));
      if (fine) for (let i = 0; i < 5; i++) parts.push({ ...cyl(sx * 57, sy * 40.1, 8 + i * 15.4, 1.3, 1.3, 0.5, C.metal, { pitch: 90, zone: 'fixed' }) });
    }
  }
  for (const s of [-1, 1]) parts.push(rbox(0, s * 37, 78, 108, 6, 2.4, C.oak, 0.6));
  parts.push(box(0, 0, 60, 111, 71, 11, C.black, { sharp: true, zone: 'fixed' }), soil(0, 0, 71.5, 110.5, 70.5, false, fine));
  // Lettuce in front, tomatoes tied to sticks at the back, herbs at the side
  ([[-42, 19, 19], [-20, 21, 17], [2, 19, 19], [-31, 1, 16], [-9, 2, 17]] as const).forEach(([x, y, size], i) =>
    parts.push(lettuce(x, y, 73, size, i % 2 ? '#8a4a4c' : '#8fb254', fine)));
  const clumps: Clump[] = [];
  for (const x of [-36, -8, 20]) {
    parts.push(cyl(x, -21, 72, 1.3, 1.3, 23, C.wood));
    clumps.push([x, -20, 82, 9, 8, 7], [x + 2, -21, 90, 8, 7, 5.5]);
    if (fine) for (let i = 0; i < 4; i++) parts.push({
      ...ball(x + 8.6 * cos(i * 2.1), -20 + 8 * abs(sin(i * 2.1 + 0.8)), 78 + i * 3.4, 3.3, 3.3, 3.1, '#c23a26', { finish: 'plastic', zone: 'fixed' }),
      mesh: () => new THREE.SphereGeometry(0.0165, 9, 7).translate((x + 8.6 * cos(i * 2.1)) * 0.01, 0.7955 + i * 0.034, (-20 + 8 * abs(sin(i * 2.1 + 0.8))) * 0.01),
    });
  }
  clumps.push([42, 14, 78, 10, 14, 7], [40, -14, 77, 11, 12, 6]);
  return [...parts, ...leafage(clumps, { twig: 7, count: fine ? 760 : 330, seed: 9, light: 1.25 }, fine)];
}

export function greenery(id: string, _parts: readonly Part[], fine: boolean): ModelPart[] | undefined {
  if (id === 'tree') return tree(fine);
  if (id === 'planter') return planter(fine);
  if (id === 'raised-bed') return raisedBed(fine);
  return;
}
