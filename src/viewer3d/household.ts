import * as THREE from 'three';
import { C, box, cyl, disc, lathe, rbox } from '../catalog/parts';
import type { Part } from '../catalog/types';
import { leaves } from './botanicals';
import { limb } from './crowns';
import { pleatedDrum } from './fittings';
import { pipe, sheet } from './profiles';
import type { ModelPart } from './seating';
import { facing, hoop } from './services';

/** Living room, kitchen, lamps and small plants in the realistic visit (cm). */

const sharp = { sharp: true } as const;
const plastic = { finish: 'plastic', zone: 'fixed' } as const;
const fixed = { zone: 'fixed' } as const;
const { sin, cos, abs, min, PI } = Math;
type Point = [x: number, y: number, z: number];
type Profile = [r: number, h: number][];

const solid = (part: Part, mesh: () => THREE.BufferGeometry): ModelPart => ({ ...part, mesh });
const rod = (path: readonly Point[], radius: number, color: string, fine: boolean, extra: Partial<Part> = {}): ModelPart =>
  ({ ...cyl(0, 0, 0, 2, 2, 2, color), ...extra, mesh: () => pipe(path, radius, fine) });

// ------------------------------------------------------------ living room

function stove(parts: readonly Part[], fine: boolean): ModelPart[] {
  const body = C.blackMetal, brick = '#b7a58c';
  const out: ModelPart[] = [
    ...parts.filter((p) => p.color === C.ember || p.color === C.fire),
    // Open log store below the firebox
    rbox(0, 0, 0, 51, 41, 3, body, 0.6), rbox(0, -1, 3, 55, 43, 2.4, body, 0.8), rbox(0, -21, 5, 54, 2, 20, body, 0.4),
    ...[-1, 1].map((s) => rbox(s * 26.3, -0.4, 4, 2.4, 43.4, 86, body, 0.8)),
    rbox(0, 0, 23.6, 53, 44, 4.6, body, 0.8),
    // Firebox lined with bricks, grate with ash lip
    rbox(0, -20.6, 27, 54, 2.4, 63, body, 0.4),
    ...[-1, 1].map((s) => box(s * 23.6, -1, 28, 3, 38, 38, brick, { ...sharp, finish: 'stone' })), box(0, -18, 28, 45, 3, 38, brick, { ...sharp, finish: 'stone' }),
    ...[-1, 1].map((s) => box(s * 7.6, -16.4, 28, 0.6, 0.3, 38, '#4b362b', { ...sharp, ...fixed, finish: 'paint' })), box(0, -16.4, 47, 45, 0.3, 0.6, '#4b362b', { ...sharp, ...fixed, finish: 'paint' }),
    box(0, 0, 65.6, 52, 41, 1.4, brick, { ...sharp, finish: 'stone' }),
    rbox(0, 17.6, 28, 44, 1.6, 4, C.metal, 0.5),
    // Upper part with warm air slots, curved top plate
    rbox(0, 0.4, 67, 51, 42.8, 21, body, 0.8),
    ...Array.from({ length: fine ? 5 : 3 }, (_, i) => rbox(0, 21.7, 80 + i * (fine ? 1.6 : 2.6), 40, 0.5, 0.7, '#0f1012', 0.2, plastic)),
    lathe(0, 0, 87.8, 55, 45, 2.6, body, [[0, 0], [0.5, 0], [0.5, 0.7], [0.485, 1], [0, 1]]),
    rbox(0, 0, 87.8, 55, 45, 2.4, body, 1),
    // Flue with collar and rosette
    cyl(0, -6, 90, 15, 15, 20, body), ...[90, 101.4].map((z) => lathe(0, -6, z, 18, 18, 1.8, body, [[0, 0], [0.5, 0], [0.5, 0.6], [0.43, 1], [0, 1]])),
    // Glass door: frame, gasket, long handle, air slider
    ...[-1, 1].map((s) => rbox(s * 22.7, 21.4, 27.6, 5, 2.2, 39, body, 0.6)), ...[27.6, 62.4].map((z) => rbox(0, 21.4, z, 50, 2.2, 4.4, body, 0.6)),
    box(0, 21, 31, 41, 0.5, 32, C.darkGlass, { opacity: 0.26 }),
    ...[37, 57].map((z) => disc(22.6, 23, z, 1.3, 1.6, C.metal)), cyl(22.6, 23.9, 34.6, 1.7, 1.7, 25, C.metal),
    ...[34, 60].map((z) => cyl(-25.4, 22, z, 1.7, 1.7, 4.4, body)),
    rbox(0, 22.4, 24.8, 5, 1, 1.6, C.metal, 0.4),
  ];
  // Stacked logs with pale cut ends
  const logs: [number, number, number][] = [[-18, 5.6, 8], [-9.4, 5.4, 7.4], [-1, 5.6, 8.4], [8.2, 5.4, 7.6], [17, 5.6, 8.2], [-13.6, 12.8, 7.6], [-4.8, 13, 8], [4, 12.8, 7.8], [12.8, 12.8, 7.4]];
  for (const [x, z, d] of logs) out.push(disc(x, -1, z + d / 2, d, 36, C.bark, { finish: 'wood' }), disc(x, 17.1, z + d / 2, d * 0.88, 0.4, C.lightWood, fixed), disc(x, 17.32, z + d / 2, d * 0.2, 0.1, C.wood, fixed));
  return out;
}

function piano(fine: boolean): ModelPart[] {
  const black = { finish: 'lacquer' } as const, K = C.black;
  const panel = (z: number, h: number, w: number): Part[] => [
    rbox(0, 5.8, z, w, 1.6, h, K, 0.5, black), rbox(0, 6.6, z + 4, w - 9, 0.9, h - 8, K, 0.4, black),
  ];
  const out: ModelPart[] = [
    // Case, plinth, sides with a stepped arm, overhanging lid
    rbox(0, -14, 3, 144, 34, 118, K, 0.8, black), rbox(0, -10, 0, 142, 32, 10, K, 0.6, black),
    ...[-1, 1].flatMap((s) => [
      rbox(s * 73, -12, 0, 4, 37, 121, K, 0.9, black), rbox(s * 73, 16, 56, 4, 27, 17, K, 1.2, black),
      lathe(s * 71, 22, 5, 7, 7, 52, K, [[0, 0], [0.34, 0], [0.36, 0.05], [0.3, 0.09], [0.42, 0.45], [0.5, 0.84], [0.4, 0.88], [0.5, 0.92], [0.5, 1], [0, 1]], black),
      rbox(s * 71, 10, 0, 7, 34, 5, K, 1.2, black),
      ...[-1, 1].map((e) => cyl(s * 71, 10 + e * 12, -0.0, 3, 3, 1, C.brass)),
      rbox(s * 67, 17, 69.4, 7, 21, 4, K, 1, black),
    ]),
    rbox(0, -11.6, 121, 150, 41, 1.6, K, 0.7, black), rbox(0, -11.6, 122.6, 148, 39, 2.2, K, 0.9, black),
    ...panel(12, 46, 138), ...panel(88, 32, 138),
    // Key bed with slip, open fallboard with a gold line
    rbox(0, 15, 60, 142, 27, 7, K, 0.8, black), rbox(0, 28, 66, 134, 1.8, 5.4, K, 0.5, black),
    rbox(0, 6.4, 71, 127, 2, 14, K, 0.8, { ...black, pitch: 14 }), rbox(0, 5, 85, 138, 3.4, 2, K, 0.8, black),
    box(0, 8, 83.2, 126, 0.3, 0.35, C.brass, { ...sharp, pitch: 14 }), rbox(0, 9.6, 71, 126, 1.6, 1.2, '#8c2f35', 0.4, { finish: 'fabric', zone: 'fixed' }),
    // Music desk on small feet, sheet music on it
    rbox(0, 9.6, 92, 76, 1.2, 24, K, 0.5, { ...black, pitch: 14 }), rbox(0, 13, 91, 74, 4, 1.4, K, 0.6, black),
    ...[-1, 1].map((s) => box(s * 11.2, 10.7 + 0.2, 93, 22, 0.3, 22, C.pillow, { ...sharp, ...fixed, finish: 'paint', pitch: 14 })),
  ];
  // Staves on the sheets
  if (fine) for (const s of [-1, 1]) for (let i = 0; i < 6; i++) out.push(box(s * 11.2, 11.2 - (i - 2.5) * 0.72, 95.6 + i * 3, 17, 0.12, 0.9, '#8d8f92', { ...sharp, ...plastic, ...fixed, pitch: 14 }));
  const white = 122.6 / 52;
  for (let i = 0; i < 52; i++) out.push(box(-61.3 + (i + 0.5) * white, 18.7, 69.6, white - 0.14, 15.4, 2.2, C.ceramic, { ...sharp, ...fixed }));
  for (let i = 0; i < 36; i++) {
    const position = Math.floor(i / 5) * 7 + [0.7, 1.7, 3.7, 4.7, 5.7][i % 5]!;
    out.push(rbox(-61.3 + (position + 0.3) * white, 15.6, 71.4, 1.15, 9.4, 1.5, '#17181a', 0.25, { ...black, ...fixed, ...(fine ? {} : sharp) }));
  }
  for (const x of [-7, 0, 7]) out.push(rod([[x, 4, 7], [x, 13, 6.4], [x, 19, 4.4]], 0.9, C.brass, fine), rbox(x, 20.4, 3.4, 3.6, 5.4, 1.3, C.brass, 0.6));
  out.push(rbox(0, 6.8, 2.6, 26, 0.6, 8, C.brass, 0.3));
  return out;
}

function rug(fine: boolean): ModelPart[] {
  const count = fine ? 96 : 60;
  const fringe = (s: number) => () => {
    const pos: number[] = [], uv: number[] = [], index: number[] = [];
    for (let i = 0; i < count; i++) {
      const y = ((i + 0.5) / count - 0.5) * 138, w = (138 / count) * 0.36, bend = sin(i * 2.7) * 0.9, tip = 99.6 - 0.8 * abs(sin(i * 1.9));
      const k = pos.length / 3;
      for (const [x, dy, z] of [[96.4, -w, 0.7], [96.4, w, 0.7], [98.2, bend * 0.4 - w, 0.55], [98.2, bend * 0.4 + w, 0.55], [tip, bend, 0.12]] as const) {
        pos.push(s * x * 0.01, z * 0.01, (y + dy) * 0.01);
        uv.push(x * 0.01, (y + dy) * 0.01);
      }
      const faces = [k, k + 1, k + 2, k + 2, k + 1, k + 3, k + 2, k + 3, k + 4];
      // Always facing up
      index.push(...(s > 0 ? faces : faces.reverse()));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index.reverse());
    g.computeVertexNormals();
    return g;
  };
  return [
    rbox(0, 0, 0, 193, 140, 0.85, C.rugEdge, 0.35),
    rbox(0, 0, 0, 181, 128, 1, C.rug, 0.35),
    // Two woven lines run along the border
    ...[-1, 1].flatMap((s) => [
      box(0, s * 57, 0.9, 167, 1.4, 0.16, C.rugEdge, sharp), box(s * 82.8, 0, 0.9, 1.4, 115.4, 0.16, C.rugEdge, sharp),
      box(0, s * 54, 0.9, 161, 0.7, 0.16, C.rugEdge, sharp), box(s * 80, 0, 0.9, 0.7, 108.7, 0.16, C.rugEdge, sharp),
      solid(box(s * 98, 0, 0, 4, 138, 0.6, C.rugEdge), fringe(s)),
    ]),
  ];
}

/** Round rug sewn from one long braid: every turn is a soft ridge. */
function braidedRug(fine: boolean): ModelPart[] {
  const ring = (from: number, to: number, turns: number, color: string): ModelPart => solid(cyl(0, 0, 0, 160, 160, 1, color), () => {
    const rows = turns * (fine ? 3 : 2), around = fine ? 72 : 48;
    return sheet(around, rows, (u, v) => {
      const r = from + (to - from) * v, a = u * PI * 2, ridge = abs(sin(v * turns * PI)) ** 0.7;
      const strand = fine ? 0.05 * sin(a * 48 + Math.floor(v * turns) * 2) : 0;
      return [cos(a) * r, sin(a) * r, (to > 79 && v === 1 ? 0 : 0.42) + ridge * (0.54 + strand)];
    }, [0, 0, -100]);
  });
  return [ring(0.01, 47, 11, C.rugBlue), ring(47, 55, 2, C.rugEdge), ring(55, 70, 4, C.rugBlue), ring(70, 80, 3, C.rugEdge)];
}

function bathMat(fine: boolean): ModelPart[] {
  const rows = 26;
  return [
    rbox(0, 0, 0, 80, 50, 0.7, C.towelBlue, 0.3),
    // Tufted loops in rows, ending before the hem
    solid(box(0, 0, 0.5, 74, 44, 1, C.towelBlue), () => sheet(rows * (fine ? 4 : 2), fine ? 26 : 10, (u, v) => {
      const edge = min(1, 9 * min(u, 1 - u, v, 1 - v));
      return [(u - 0.5) * 75, (v - 0.5) * 45, 0.55 + edge * (0.3 + 0.62 * abs(sin(u * rows * PI)) ** 0.6 + (fine ? 0.07 * sin(v * 61 + u * 40) : 0))];
    }, [0, 0, -100])),
  ];
}

const bench = (fine: boolean): ModelPart[] => [
  // Solid top with a waney edge, trestles tied by a stretcher with wedges
  rbox(0, 0, 41.8, 140, 40, 4.2, C.oak, 1.6),
  ...[-1, 1].flatMap((s) => [
    ...[-1, 1].map((e) => solid(box(s * 56, e * 13, 0, 5, 8, 42, C.oak), () => sheet(fine ? 20 : 12, 2, (u, v) => {
      const a = u * PI * 2, power = (n: number) => Math.sign(n) * abs(n) ** 0.35;
      return [s * (58 - v * 3) + power(cos(a)) * (1.8 + v * 0.5), e * (15.6 - v * 4) + power(sin(a)) * (2.4 + v * 1.4), v * 42];
    }, [s * 56, e * 13, 21]))),
    rbox(s * 55.4, 0, 36.6, 5.4, 33, 5.4, C.oak, 0.8), rbox(s * 56.6, 0, 10, 3.6, 27, 4.4, C.oak, 0.8), rbox(s * 60.4, 0, 11.2, 5, 2, 2.2, C.darkWood, 0.5),
  ]),
  rbox(0, 0, 10.4, 122, 3, 3.8, C.oak, 0.8),
];

// ------------------------------------------------------------ decoration

function clock(fine: boolean): ModelPart[] {
  const z = 17.5, face = 0.7;
  const hand = (angle: number, length: number, width: number, y: number, color: string, extra: Partial<Part> = {}): Part => {
    const a = (angle * PI) / 180, middle = length * 0.5 - length * 0.12;
    return { ...box(sin(a) * middle, y, z + cos(a) * middle - length / 2, width, 0.14, length, color, { ...sharp, ...fixed, finish: 'plastic' }), ...extra };
  };
  // Boxes only turn around the vertical axis: hands and marks away from it are thin bars built as meshes
  const bar = (part: Part, angle: number): ModelPart => solid(part, () => {
    const g = new THREE.BoxGeometry(part.w * 0.01, part.h * 0.01, part.d * 0.01);
    return g.rotateZ((-angle * PI) / 180).translate(part.x * 0.01, (part.z + part.h / 2) * 0.01, part.y * 0.01);
  });
  const out: ModelPart[] = [
    solid(disc(0, 0, z, 35, 4, C.blackMetal), () => new THREE.TorusGeometry(0.1665, 0.0085, fine ? 12 : 8, fine ? 72 : 44).translate(0, z * 0.01, 0.008)),
    solid(disc(0, -1, z, 34, 2, C.blackMetal), () => new THREE.CylinderGeometry(0.17, 0.165, 0.022, fine ? 64 : 40).rotateX(PI / 2).translate(0, z * 0.01, -0.0088)),
    solid(disc(0, face - 0.2, z, 32.4, 0.4, C.white, fixed), () => new THREE.CylinderGeometry(0.163, 0.163, 0.005, fine ? 64 : 40).rotateX(PI / 2).translate(0, z * 0.01, 0.0042)),
  ];
  for (let i = 0; i < 60; i += fine ? 1 : 5) {
    const hour = i % 5 === 0, a = (i * PI) / 30, length = hour ? (i % 15 ? 2.2 : 3) : 0.8, r = 15 - length / 2;
    out.push(bar(box(sin(a) * r, face + 0.05, z + cos(a) * r - length / 2, hour ? 0.7 : 0.18, 0.08, length, C.black, fixed), i * 6));
  }
  // Ten past ten
  out.push(bar(hand(-55, 10, 0.95, 1.1, C.black), -55), bar(hand(60, 15.4, 0.7, 1.36, C.black), 60), bar(hand(185, 16, 0.22, 1.6, '#c43b30'), 185),
    disc(0, 1.4, z, 1.9, 1, C.black, fixed));
  return out;
}

const roundMirror = (parts: readonly Part[], fine: boolean): ModelPart[] => [
  ...parts.filter((p) => p.color === C.mirror),
  solid(disc(0, 0.5, 35, 70, 3, C.brass), () => new THREE.TorusGeometry(0.336, 0.0135, fine ? 14 : 8, fine ? 96 : 56).translate(0, 0.35, 0.006)),
  solid(disc(0, -1.2, 35, 67, 1, C.brass), () => new THREE.CylinderGeometry(0.335, 0.335, 0.012, fine ? 72 : 40).rotateX(PI / 2).translate(0, 0.35, -0.013)),
];

function fruitBowl(fine: boolean): ModelPart[] {
  const apple: Profile = [[0, 0.07], [0.12, 0.02], [0.24, 0], [0.38, 0.1], [0.47, 0.32], [0.5, 0.56], [0.46, 0.78], [0.35, 0.94], [0.22, 0.99], [0.1, 0.93], [0, 0.84]];
  const round: Profile = Array.from({ length: 13 }, (_, i) => [0.5 * sin((i * PI) / 12), 0.5 - 0.5 * cos((i * PI) / 12)]);
  const pear: Profile = [[0, 0.03], [0.2, 0], [0.4, 0.1], [0.5, 0.28], [0.46, 0.46], [0.32, 0.64], [0.23, 0.8], [0.17, 0.94], [0.08, 1], [0, 0.98]];
  const fruit = (x: number, y: number, z: number, d: number, h: number, color: string, shape: Profile, pitch = 0, rotation = 0): Part[] => [
    lathe(x, y, z, d, d, h, color, shape, { finish: 'paint', zone: 'fixed', pitch, rotation }),
    ...(pitch ? [] : [cyl(x, y, z + h * 0.84, 0.5, 0.5, 1.9, C.bark, { pitch: 9, rotation })]),
  ];
  return [
    // Thin turned bowl on a foot, its rim rounded
    lathe(0, 0, 0, 30, 30, 8, C.ceramic, [[0, 0], [0.2, 0], [0.21, 0.04], [0.19, 0.1], [0.3, 0.2], [0.41, 0.45], [0.475, 0.75], [0.5, 0.96], [0.496, 1], [0.484, 0.99], [0.455, 0.76], [0.39, 0.5], [0.28, 0.29], [0.14, 0.2], [0, 0.18]]),
    ...fruit(-6.4, -3.6, 2.8, 8, 7.4, '#b3322a', apple), ...fruit(5.6, -5.4, 2.8, 7.8, 7.4, '#d9862c', round, 20), ...fruit(-1, 6.4, 2.8, 7.8, 7.2, '#8fae48', apple, 0, 80),
    ...fruit(-0.4, -1.6, 5.4, 7.6, 7.2, '#b3322a', apple, 24, 40), ...fruit(6.6, 3.6, 3, 7, 9.6, '#b5b04a', pear, 34, 150),
    ...[0, 1].map((i) => solid(box(0, 0, 6, 4, 14, 4, '#e0b83c', { finish: 'paint', zone: 'fixed' }), () =>
      limb([[-9.6 + i * 3, 6.6 - i, 7.4], [-9 + i * 3.4, 2, 9.4 + i], [-6.6 + i * 3.4, -3.4, 10.2 + i], [-2.4 + i * 3, -8, 9 + i]], 1.75, 1, fine))),
  ];
}

/** Terracotta pot with a rolled rim on a saucer, filled with soil. */
const pot = (d: number, h: number): Part[] => [
  lathe(0, 0, 0, d + 4, d + 4, 2.2, C.pot, [[0, 0], [0.42, 0], [0.5, 0.8], [0.49, 1], [0.45, 0.9], [0.41, 0.35], [0, 0.35]]),
  lathe(0, 0, 0.8, d, d, h, C.pot, [[0, 0], [0.33, 0], [0.35, 0.02], [0.43, 0.7], [0.44, 0.74], [0.49, 0.75], [0.5, 0.78], [0.5, 0.96], [0.49, 1], [0.45, 1], [0.44, 0.97], [0.43, 0.85], [0, 0.85]]),
  lathe(0, 0, h * 0.8, d * 0.87, d * 0.87, h * 0.12, C.soil, [[0, 0], [0.5, 0], [0.5, 0.5], [0.3, 0.86], [0.1, 1], [0, 0.94]]),
];

function smallPlant(fine: boolean): ModelPart[] {
  // Arching stems with paired leaves
  const stems = Array.from({ length: fine ? 13 : 10 }, (_, k): Point[] => {
    const a = k * 2.39996, reach = 5 + (k % 5) * 1.7, top = 55 - (k % 4) * 5 - reach * 0.7;
    return [[cos(a) * 1.6, sin(a) * 1.6, 17], [cos(a) * reach * 0.55, sin(a) * reach * 0.55, 19 + (top - 19) * 0.55], [cos(a) * reach, sin(a) * reach, top]];
  });
  return [...pot(20, 19), ...stems.map((path) => rod(path, 0.4, '#6c8a4a', false, { finish: 'plant' })),
    solid(box(0, 0, 20, 30, 30, 36, '#6f9354', { finish: 'plant' }), () => leaves(stems, fine, false))];
}

function branches(fine: boolean): ModelPart[] {
  const vase: Profile = [[0, 0], [0.24, 0], [0.27, 0.015], [0.4, 0.12], [0.485, 0.26], [0.5, 0.4], [0.455, 0.56], [0.34, 0.71], [0.22, 0.82], [0.17, 0.9], [0.18, 0.96], [0.23, 1], [0.21, 1], [0.155, 0.95], [0.15, 0.88], [0, 0.86]];
  const twigs: Point[][] = [];
  for (let k = 0; k < 6; k++) {
    const a = k * 2.39996 + 0.4, reach = 9 + (k % 3) * 3.6, top = 116 - (k % 4) * 8;
    const main: Point[] = [[cos(a) * 1.2, sin(a) * 1.2, 40], [cos(a) * reach * 0.36, sin(a) * reach * 0.36, 68], [cos(a + 0.3) * reach * 0.75, sin(a + 0.3) * reach * 0.75, 92], [cos(a) * reach, sin(a) * reach, top]];
    twigs.push(main);
    const [x, y, z] = main[1]!, b = a + (k % 2 ? 1 : -1);
    twigs.push([[x, y, z], [x + cos(b) * 5, y + sin(b) * 5, z + 11], [x + cos(b) * 8, y + sin(b) * 8, z + 24]]);
  }
  return [
    lathe(0, 0, 0, 24, 24, 50, C.ceramic, vase),
    ...twigs.map((path, i) => solid(cyl(0, 0, 0, 1, 1, 1, C.bark), () => limb(path, i % 2 ? 0.3 : 0.5, 0.16, false))),
    solid(box(0, 0, 60, 34, 34, 56, '#8fa374', { finish: 'plant' }), () => leaves(twigs, fine, false)),
  ];
}

function cactus(fine: boolean): ModelPart[] {
  const ribs = 11, green = '#5d8550';
  /** Ribbed column along a curve, closed by a rounded tip; returns the areoles on its ribs, too. */
  const column = (path: readonly Point[], radius: number, n: number) => {
    const curve = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const length = curve.getLength(), up = new THREE.Vector3(), side = new THREE.Vector3(), front = new THREE.Vector3(), p = new THREE.Vector3();
    const at = (u: number, v: number, lift = 0): Point => {
      curve.getPointAt(min(1, v), p);
      curve.getTangentAt(min(1, v), up);
      side.crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize();
      front.crossVectors(side, up).normalize();
      const left = length * (1 - v), round = left < radius * 1.1 ? Math.sqrt(Math.max(0, 1 - (1 - left / (radius * 1.1)) ** 2)) : 1;
      const a = u * PI * 2, r = (radius * (0.86 + 0.14 * cos(a * n)) + lift) * round * (0.93 + 0.07 * sin(v * 9));
      p.addScaledVector(side, cos(a) * r).addScaledVector(front, sin(a) * r);
      return [p.x, p.y, p.z];
    };
    return at;
  };
  const columns = [
    { at: column([[0, 0, 19], [0.5, 0, 45], [-0.4, 0.4, 70], [0, 0, 90]], 7.4, ribs), n: ribs, inside: [0, 0, 50] as Point, rows: 15 },
    { at: column([[5, 0, 44], [9.4, 0, 45.6], [11.4, 0, 51], [11, 0, 60], [11.2, 0, 71]], 3.3, 8), n: 8, inside: [10.6, 0, 55] as Point, rows: 7 },
    { at: column([[-5, 0, 55], [-9, 0, 56.4], [-11, 0, 61], [-10.8, 0, 68], [-11, 0, 77]], 3, 8), n: 8, inside: [-10.4, 0, 64] as Point, rows: 6 },
  ];
  const out: ModelPart[] = [...pot(26, 21)];
  // Pebbles on the soil
  for (let i = 0; i < 14; i++) out.push(lathe(cos(i * 2.4) * (8.4 + (i % 3)), sin(i * 2.4) * (8.4 + (i % 3)), 18, 2.4, 2, 1.4, C.stone, [[0, 0], [0.4, 0.1], [0.5, 0.5], [0.36, 0.9], [0, 1]], fixed));
  for (const { at, n, inside } of columns) out.push(solid(cyl(0, 0, 20, 14, 14, 60, green, { finish: 'plant' }), () => {
    const g = sheet(n * (fine ? 6 : 4), fine ? 24 : 12, (u, v) => at(u, v), inside);
    // Shade the grooves; an even spot of the leaf picture keeps the skin smooth
    const uv = g.getAttribute('uv'), tone = new Uint8Array(uv.count * 3), across = n * (fine ? 6 : 4) + 1;
    for (let i = 0; i < uv.count; i++) {
      const v = 170 + 80 * cos(((i % across) / (across - 1)) * PI * 2 * n);
      tone.set([v, min(255, v + 6), v * 0.92], 3 * i);
      uv.setXY(i, 0.02, 0.02);
    }
    g.setAttribute('color', new THREE.Uint8BufferAttribute(tone, 3, true));
    return g;
  }));
  out.push(solid(cyl(0, 0, 20, 16, 16, 60, '#e9e1c4', { finish: 'paint', zone: 'fixed' }), () => {
    const pos: number[] = [], uv: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), w = new THREE.Vector3();
    for (const { at, n, rows } of columns) for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
      const u = i / n, v = 0.05 + (0.93 * (j + 0.5 * (i % 2))) / rows;
      for (let k = 0; k < (fine ? 4 : 2); k++) {
        const turn = ((k - 1.5) * 0.3) / n;
        a.set(...at(u, v, -0.1));
        b.set(...at(u + turn, v + (k % 2 ? 0.014 : -0.008), fine ? 1.4 : 1.7));
        w.set(a.y - b.y, b.x - a.x, 0.4).normalize().multiplyScalar(0.07);
        for (const p of [a.clone().add(w), a.clone().sub(w), b]) {
          pos.push(p.x * 0.01, p.z * 0.01, p.y * 0.01);
          uv.push(0, 0);
        }
        // Second side, so that the thorns never vanish
        for (const p of [a.clone().sub(w), a.clone().add(w), b]) {
          pos.push(p.x * 0.01, p.z * 0.01, p.y * 0.01);
          uv.push(0, 0);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  }));
  return out;
}

// ------------------------------------------------------------ kitchen

const TUMBLER: Profile = [[0, 0], [0.38, 0], [0.4, 0.02], [0.5, 1], [0.465, 1], [0.375, 0.07], [0, 0.06]];
const glass = { opacity: 0.32 } as const;
const wineGlass = (x: number, y: number, z: number, h: number): Part => lathe(x, y, z, 7.6, 7.6, h, C.glass,
  [[0, 0], [0.42, 0], [0.42, 0.012], [0.07, 0.04], [0.05, 0.4], [0.12, 0.46], [0.42, 0.62], [0.5, 0.75], [0.43, 1], [0.41, 1], [0.47, 0.75], [0.38, 0.63], [0, 0.48]], glass);

function glassCabinet(parts: readonly Part[], fine: boolean): ModelPart[] {
  const carcass = parts.find((p) => p.w === 60 && p.d === 30)!, shelf = parts.find((p) => p.w === 56)!;
  const { x, y, z, w, d, h, color } = carcass;
  const plate: Profile = [[0, 0], [0.28, 0], [0.42, 0.45], [0.5, 1], [0.48, 1], [0.4, 0.6], [0, 0.3]];
  const plates = (px: number, pz: number, size: number, count: number) => Array.from({ length: count }, (_, i) => lathe(px, y - 1, pz + i * 1.05, size, size, 1.7, C.ceramic, plate));
  const bowls = (px: number, pz: number, count: number) => Array.from({ length: count }, (_, i) =>
    lathe(px, y, pz + i * 2.3, 14, 14, 6.4, i % 2 ? '#9fb0ad' : C.ceramic, [[0, 0], [0.24, 0], [0.42, 0.4], [0.5, 1], [0.47, 1], [0.38, 0.42], [0, 0.12]], { finish: 'ceramic' }));
  return [
    ...parts.filter((p) => p !== carcass && p !== shelf && p.color !== C.glass),
    // Open carcass: the shelves and the dishes show through the glass
    ...[-1, 1].map((s) => box(x + s * (w / 2 - 0.9), y, z, 1.8, d, h, color)),
    ...[z, z + h - 1.8].map((at) => box(x, y, at, w - 3.6, d, 1.8, color)), box(x, y - d / 2 + 0.5, z + 1.8, w - 3.6, 1, h - 3.6, color),
    ...[z + 23, z + 46].map((at) => box(x, y - 0.6, at, w - 3.8, d - 3, 0.8, C.glass, { opacity: 0.4, ...sharp })),
    box(x, 13.5, z + 3.2, 53.8, 0.5, 63.6, C.glass, { opacity: 0.14, ...sharp }),
    ...plates(-14, z + 1.8, 24, fine ? 7 : 4), ...plates(13, z + 1.8, 20, fine ? 6 : 4),
    ...bowls(-18, z + 23.8, 3), ...bowls(0, z + 23.8, 2), ...[14, 22].map((px) => lathe(px, y + 3, z + 23.8, 8, 8, 9, '#c98f6b', TUMBLER, { finish: 'ceramic' })),
    ...[-20, -10.6, -1].map((px) => wineGlass(px, y + 2, z + 46.8, 18)), ...[10, 18.6].flatMap((px) => [-3, 6].map((dy) => lathe(px, y + dy, z + 46.8, 7.4, 7.4, 10, C.glass, TUMBLER, glass))),
  ];
}

function kitchenShelf(fine: boolean): ModelPart[] {
  const jar = (x: number, d: number, h: number, fill: string, level: number): Part[] => [
    lathe(x, 0, 9.4, d * 0.88, d * 0.88, h * level, fill, [[0, 0], [0.46, 0], [0.5, 0.05], [0.5, 0.96], [0.3, 1], [0, 0.98]], { finish: 'paint', ...fixed }),
    lathe(x, 0, 9, d, d, h, C.glass, [[0, 0], [0.46, 0], [0.5, 0.04], [0.5, 0.84], [0.44, 0.94], [0.44, 1], [0.41, 1], [0.47, 0.82], [0.47, 0.05], [0, 0.03]], glass),
    lathe(x, 0, 9 + h - 0.6, d * 0.92, d * 0.92, 2, C.lightWood, [[0, 0], [0.48, 0], [0.5, 0.15], [0.5, 0.85], [0.47, 1], [0, 1]], fixed),
  ];
  const mug = (x: number, color: string, turn: number): ModelPart[] => {
    const c = cos(turn), s = sin(turn), at = (r: number, z: number): Point => [x + c * r, 1 + s * r, z];
    return [lathe(x, 1, 9, 8, 8, 9, color, [[0, 0], [0.42, 0], [0.46, 0.04], [0.5, 0.2], [0.5, 0.97], [0.485, 1], [0.455, 0.98], [0.45, 0.1], [0, 0.08]], { finish: 'ceramic', ...fixed }),
      rod([at(3.8, 16), at(6, 15.8), at(6.7, 13.4), at(5.8, 11.4), at(3.8, 11)], 0.55, color, fine, { finish: 'ceramic', ...fixed })];
  };
  return [
    rbox(0, 0, 6, 80, 25, 3, C.oak, 0.7),
    // Forged brackets with a brace and screws
    ...[-30, 30].flatMap((x) => [
      rbox(x, -11.9, -0.0, 3, 0.8, 6, C.blackMetal, 0.25), rbox(x, -2, 5.2, 3, 20, 0.8, C.blackMetal, 0.25),
      rod([[x, -11.6, 0.6], [x, -8, 1.4], [x, -2, 4], [x, 5, 5.3]], 0.6, C.blackMetal, fine), disc(x, -11.3, 3.6, 1.1, 0.5, C.metal),
    ]),
    ...[-34, -25.4, -16.8].map((x, i) => lathe(x, i % 2 ? 2 : -2, 9, 7.8, 7.8, 12, C.glass, TUMBLER, glass)),
    ...mug(-6, C.ceramic, 0.8), ...mug(5, '#8fa39b', 0.5),
    ...jar(15, 9, 14, '#d9b36a', 0.72), ...jar(25, 9, 16.6, '#5a3a26', 0.6), ...jar(34.4, 8.6, 12, '#e8ddc8', 0.7),
  ];
}

// ------------------------------------------------------------ lamps, wardrobe

const ceilingLamp = (): ModelPart[] => [
  // Opal glass dome held by a slim metal ring under a white canopy
  lathe(0, 0, 0, 42, 42, 8.4, C.shade, [[0, 0], [0.12, 0.012], [0.24, 0.06], [0.34, 0.15], [0.42, 0.29], [0.47, 0.47], [0.495, 0.7], [0.5, 0.9], [0.49, 1], [0, 1]], { glow: true }),
  lathe(0, 0, 7.4, 45, 45, 2.6, C.metal, [[0.44, 0], [0.485, 0], [0.5, 0.16], [0.5, 0.84], [0.485, 1], [0, 1]]),
  lathe(0, 0, 10, 38, 38, 2, C.white, [[0, 0], [0.5, 0], [0.5, 1], [0, 1]]),
];

function wallLamp(fine: boolean): ModelPart[] {
  const shade = lathe(0, 1.2, 0, 17.6, 13.2, 22, C.shade, [[0, 0], [0.5, 0], [0.44, 1], [0, 1]], { glow: true });
  return [
    { ...shade, mesh: () => pleatedDrum(shade, false) },
    { shape: 'sphere', x: 0, y: 1.2, z: 9, w: 5, d: 5, h: 7, color: C.shade, glow: true },
    // Turned rosette, swan neck and socket
    facing(0, -8, 8, 9.4, 1.8, C.brass, [[0, 0], [0.5, 0], [0.5, 0.35], [0.42, 0.7], [0.2, 1], [0, 1]], {}),
    rod([[0, -6.6, 8], [0, -4.6, 6.2], [0, -1.6, 4.6], [0, 1, 5], [0, 1.2, 8]], 0.65, C.brass, fine),
    lathe(0, 1.2, 6.4, 3.8, 3.8, 3.6, C.brass, [[0, 0], [0.3, 0], [0.5, 0.35], [0.5, 1], [0, 1]]), hoop(0, -6.4, 8, 3, 1.6, 0.6, C.brass, {}),
  ];
}

/** Sliding wardrobe: slim aluminium tracks and frames instead of the plain grey rails. */
function slidingWardrobe(parts: readonly Part[]): ModelPart[] {
  const rails = parts.filter((p) => p.color === C.metal && p.w > 200);
  return [
    ...parts.filter((p) => !rails.includes(p)),
    rbox(0, 28.4, 0, 220, 7, 2.6, C.metal, 0.4), ...[27, 30].map((y) => box(0, y, 2.6, 220, 0.5, 1.6, C.metal, sharp)), box(0, 27, 0.4, 219, 1, 5.4, '#3a3d40', { ...plastic, ...sharp }),
    rbox(0, 28.4, 225, 220, 7.4, 5, C.white, 0.5), box(0, 27, 223.6, 219, 1, 1.6, '#3a3d40', { ...plastic, ...sharp }),
    // Frames of both doors, soft-close stop in the middle
    ...[-109, -0.6].map((x) => rbox(x, 30.2, 5, 1.4, 1.8, 219.4, C.metal, 0.4)), ...[1, 109].map((x) => rbox(x, 28.1, 5, 1.4, 1.4, 219.4, C.metal, 0.4)),
  ];
}

export function household(id: string, parts: readonly Part[], fine: boolean): ModelPart[] | undefined {
  switch (id) {
    case 'fireplace-stove': return stove(parts, fine);
    case 'piano': return piano(fine);
    case 'rug': return rug(fine);
    case 'rug-round': return braidedRug(fine);
    case 'bath-mat': return bathMat(fine);
    case 'bench': return bench(fine);
    case 'wall-clock': return clock(fine);
    case 'mirror-round': return roundMirror(parts, fine);
    case 'fruit-bowl': return fruitBowl(fine);
    case 'plant-small': return smallPlant(fine);
    case 'vase-branches': return branches(fine);
    case 'cactus': return cactus(fine);
    case 'wall-cabinet-glass': return glassCabinet(parts, fine);
    case 'wall-shelf-kitchen': return kitchenShelf(fine);
    case 'ceiling-lamp': return ceilingLamp();
    case 'wall-lamp': return wallLamp(fine);
    case 'wardrobe-sliding': return slidingWardrobe(parts);
  }
  return;
}
