import * as THREE from 'three';
import { C, box, cyl, disc, lathe, prism, rbox } from '../catalog/parts';
import { hollowRings, prismCorners, roundedOutline } from '../catalog/shapes';
import type { Corner, Part } from '../catalog/types';
import { pipe, sheet } from './profiles';
import type { ModelPart } from './seating';
import { hoop } from './services';

/** Bathtubs, mirrors, screens and spots in the realistic visit (cm). */

const sharp = { sharp: true } as const;
const plastic = { finish: 'plastic', zone: 'fixed' } as const;
const glassy = { finish: 'screen', zone: 'fixed' } as const;
const JOINT = '#33363a';
const lit = { glow: true } as const;
type Point = [x: number, y: number, z: number];

const rod = (path: readonly Point[], radius: number, color: string, fine: boolean): ModelPart => ({ ...cyl(0, 0, 0, 2, 2, 2, color), mesh: () => pipe(path, radius, fine) });

// ------------------------------------------------------------ bathtubs

/**
 * Tub from one skin: apron, lip that hangs over it, soft edge and the hollow. The outline is far rounder than the one
 * of a catalog prism, because a bathtub is looked at from close up.
 */
function tub(shell: Part, fine: boolean): ModelPart {
  return { ...shell, mesh: () => {
    const { w, d, h, hollow } = shell, corners = prismCorners(shell), rim = hollow!.rim;
    const profile = [
      { inset: 2.2, z: 0 }, { inset: 1.7, z: h - 4.4 }, { inset: 1.7, z: h - 4.4 }, { inset: 0.4, z: h - 4.4 }, { inset: 0, z: h - 4 }, { inset: 0, z: h - 0.9 },
      { inset: 0.25, z: h - 0.25 }, { inset: 0.9, z: h }, { inset: rim - 1.4, z: h }, { inset: rim - 0.4, z: h - 0.3 }, ...hollowRings(shell),
    ];
    const outlines = profile.map(({ inset }, k) => roundedOutline(corners, w, d, inset, fine ? 18 : 8, k > 7 ? hollow!.radius ?? 0 : 0));
    const count = outlines[0]!.length, last = outlines.length - 1;
    const at = (k: number, j: number) => { const p = outlines[k]![j % count]!; return [p.x, p.y, profile[k]!.z - h / 2] as const; };
    const position: number[] = [], index: number[] = [];
    for (let k = 0; k <= last; k++) for (let j = 0; j < count; j++) { const [x, y, z] = at(k, j); position.push((shell.x + x) * 0.01, (shell.z + h / 2 + z) * 0.01, (shell.y + y) * 0.01); }
    for (let k = 0; k < last; k++) for (let j = 0; j < count; j++) {
      const a = k * count + j, b = k * count + ((j + 1) % count);
      index.push(a, a + count, b, b, a + count, b + count);
    }
    // Floor of the tub, flat like the ring around it
    position.push(shell.x * 0.01, (shell.z + profile[last]!.z) * 0.01, shell.y * 0.01);
    for (let j = 0; j < count; j++) index.push(last * count + j, (last + 1) * count, last * count + ((j + 1) % count));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(position.flatMap((_, i) => (i % 3 ? [] : [position[i]!, position[i + 2]!])), 2));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  } };
}

const drain = (x: number, y: number, z: number): Part[] => [
  lathe(x, y, z, 7, 7, 0.6, C.chrome, [[0.3, 0.3], [0.36, 0.9], [0.44, 1], [0.5, 0.4], [0.5, 0]]), cyl(x, y, z, 5.2, 5.2, 0.15, JOINT, plastic),
  lathe(x, y, z, 4.2, 4.2, 1, C.chrome, [[0, 0], [0.5, 0], [0.5, 0.6], [0.4, 0.95], [0, 1]]),
];

/** Spout, two handles and a pull-out hand shower on the rim at the wall. */
function tubTaps(x: number, y: number, z: number, fine: boolean): ModelPart[] {
  const rosette = (at: number, d: number) => lathe(at, y, z, d, d, 0.9, C.chrome, [[0, 0], [0.5, 0], [0.5, 0.5], [0.44, 1], [0, 1]]);
  return [
    rosette(x, 5.4), rod([[x, y, z], [x, y, z + 7], [x, y + 2.4, z + 10.2], [x, y + 8, z + 10.8], [x, y + 13, z + 9.6], [x, y + 14.4, z + 7.6]], 1.35, C.chrome, fine),
    cyl(x, y + 14.4, z + 6.9, 3.1, 3.1, 1.2, C.chrome), cyl(x, y + 14.4, z + 6.8, 2.2, 2.2, 0.15, JOINT, plastic),
    ...[-9, 9].flatMap((dx) => [
      rosette(x + dx, 4.8), lathe(x + dx, y, z + 0.8, 3.8, 3.8, 3.4, C.chrome, [[0, 0], [0.42, 0], [0.42, 0.3], [0.5, 0.36], [0.5, 0.86], [0.42, 1], [0, 1]]),
      rbox(x + dx, y + 2.4, z + 3, 1, 5.4, 0.9, C.chrome, 0.35),
    ]),
    rosette(x - 19, 4.6), cyl(x - 19, y, z + 0.8, 2.9, 2.9, 2, C.chrome), cyl(x - 19, y, z + 2.6, 2.2, 2.2, 8.4, C.chrome), rbox(x - 19, y + 0.6, z + 10.4, 3, 4.4, 2.6, C.chrome, 1.1),
    disc(x - 19, y + 2.84, z + 11.7, 2.2, 0.1, JOINT, plastic),
  ];
}

/** Tub with a lip over its apron, a shadow gap at the floor, overflow, drain and a soft headrest. */
const bathtub = (fine: boolean): ModelPart[] => {
  return [
    box(0, 0, 0, 162, 67, 4.4, JOINT, { ...plastic, ...sharp }),
    tub(prism(0, 0, 4, 170, 75, 54, C.ceramic, { radius: 6, hollow: { rim: 9, depth: 44, radius: 24, taper: 4, bottomRadius: 10 } }), fine),
    ...drain(-58, 0, 14), disc(-75.4, 0, 46, 6.4, 1, C.chrome, { rotation: 90 }), disc(-74.8, 0, 46, 5, 1, C.chrome, { rotation: 90 }), disc(-74.6, 0, 44.2, 2.4, 0.8, JOINT, { ...plastic, rotation: 90 }),
    rbox(74.2, 0, 47.6, 32, 3.6, 10.6, '#4a4e53', 1.7, { ...plastic, rotation: 90, pitch: -9 }),
    ...tubTaps(0, -32.6, 58, fine),
  ];
};

const cornerTub = (fine: boolean): ModelPart[] => {
  const corners = (r: number, big: number): Corner[] => [{ x: -0.5, y: -0.5, r }, { x: 0.5, y: -0.5, r }, { x: 0.5, y: 0.5, r: big }, { x: -0.5, y: 0.5, r }];
  return [
    prism(-1, -1, 0, 131, 131, 4.4, JOINT, { ...plastic, corners: corners(4, 86) }),
    tub(prism(0, 0, 4, 140, 140, 54, C.ceramic, { corners: corners(5, 90), hollow: { rim: 12, depth: 42, radius: 22, taper: 4, bottomRadius: 10 } }), fine),
    ...drain(-30, -30, 16), disc(-56.6, -20, 46, 6.4, 1, C.chrome, { rotation: 90 }), disc(-56, -20, 46, 5, 1, C.chrome, { rotation: 90 }),
    rbox(-55.6, 22, 47.6, 30, 3.6, 10.6, '#4a4e53', 1.7, { ...plastic, rotation: -90, pitch: -9 }),
    ...tubTaps(-12, -63.4, 58, fine),
  ];
};

// ------------------------------------------------------------ mirrors

/** Mirror doors in slim frames with light bands, the carcass behind them stays a little back. */
const mirrorCabinet = (parts: readonly Part[]): Part[] => {
  const doors = parts.filter((p) => p.color === C.mirror);
  return [
    ...parts.filter((p) => p.glow), ...doors,
    rbox(0, -1.2, 1, 79.4, 12.6, 68.6, C.white, 0.5),
    ...doors.flatMap(({ x, y, z, w, h }) => [
      ...[-1, 1].map((s) => rbox(x + s * (w / 2 - 0.35), y + 0.1, z, 0.9, 1.8, h, C.metal, 0.25)), ...[z, z + h - 0.9].map((at) => rbox(x, y + 0.1, at, w, 1.8, 0.9, C.metal, 0.25)),
      box(x + Math.sign(x) * (w / 2 - 5), y + 0.78, z + 5, 1.8, 0.1, h - 10, C.shade, { ...lit, ...sharp }),
      // Finger pull below the inner edge
      rbox(x - Math.sign(x) * (w / 2 - 5), y + 0.9, z - 0.6, 7, 1, 1, C.metal, 0.3),
    ]),
    // Socket in the side
    disc(39.8, -1.4, 12, 5, 0.6, C.white, { finish: 'lacquer', zone: 'fixed', rotation: 90 }), disc(40.06, -1.4, 12, 3.8, 0.2, '#d5d8da', { ...plastic, rotation: 90 }),
    ...[-1, 1].map((s) => disc(40.14, -1.4 + s * 0.95, 12, 0.6, 0.14, JOINT, { ...plastic, rotation: 90 })),
  ];
};

/** Solid frame around the mirror: stiles, rails and a fine bead instead of a board behind the glass. */
const framedMirror = (parts: readonly Part[]): Part[] => {
  const frame = parts.find((p) => p.color !== C.mirror)!, { w, h, color } = frame;
  return [
    ...parts.filter((p) => p !== frame),
    box(0, -1.4, 1, w - 2, 1.2, h - 2, C.darkWood, sharp),
    ...[-1, 1].map((s) => rbox(s * (w / 2 - 2.2), 0, 0, 4.4, 4, h, color, 0.8)), ...[0, h - 4.4].map((z) => rbox(0, 0, z, w - 8.4, 3.9, 4.4, color, 0.8)),
    ...[-1, 1].map((s) => box(s * (w / 2 - 4.6), 1.8, 4.2, 0.5, 0.7, h - 8.4, C.brass, sharp)), ...[4.2, h - 4.7].map((z) => box(0, 1.8, z, w - 8.8, 0.7, 0.5, C.brass, sharp)),
  ];
};

// ------------------------------------------------------------ screens

/** Flat screen with its middle at `y`: slim metal rim, black border, chin with sensor and a thicker housing behind. */
export function flatScreen(y: number, z: number, w: number, h: number): Part[] {
  const front = y + 1.2;
  return [
    rbox(0, y, z, w, 2.2, h, C.blackMetal, 0.5, { finish: 'steel' }),
    rbox(0, y - 1.5, z + h * 0.08, w * 0.72, 1.8, h * 0.5, C.black, 0.8),
    box(0, front, z + 1.5, w - 0.7, 0.24, h - 1.9, '#07080a', { ...glassy, ...sharp }), box(0, front + 0.1, z + 2.4, w - 2.2, 0.12, h - 3.6, C.screen, sharp),
    rbox(0, front, z + 0.1, w - 0.4, 0.7, 1.3, '#5b5f64', 0.25, { finish: 'steel', zone: 'fixed' }),
    rbox(0, front + 0.1, z - 0.5, 5.4, 0.9, 1.1, C.black, 0.3), box(1.7, front + 0.58, z - 0.1, 0.35, 0.06, 0.35, '#d1473a', { ...plastic, ...sharp }),
  ];
}

const wallTelevision = (): Part[] => [
  ...flatScreen(0.9, 0, 145, 84),
  // Wall bracket
  ...[-1, 1].map((s) => box(s * 20, -1.4, 14, 3, 1.6, 48, JOINT, { ...plastic, ...sharp })), ...[24, 48].map((z) => box(0, -2.1, z, 60, 0.8, 4, JOINT, { ...plastic, ...sharp })),
];

/** Office screen on a height-adjustable stand, with a desktop on it. */
function monitor(fine: boolean): ModelPart[] {
  const flat = (x: number, z: number, w: number, h: number, off: number, color: string): Part => box(x, 1.05 + off, z, w, 0.04, h, color, { ...glassy, ...sharp });
  const steps = fine ? 48 : 18;
  const hill = (color: string, base: number, height: number, turn: number, off: number): ModelPart => ({ ...flat(0, 14, 59.8, 12, off, color), mesh: () =>
    sheet(steps, 1, (u, v) => [(u - 0.5) * 59.8, 1.05 + off, 13.6 + v * (base + height * Math.sin(u * 5.2 + turn) + height * 0.35 * Math.sin(u * 13 + turn))], [0, -100, 20]) });
  return [
    rbox(0, 2.4, 0, 24, 17, 1, C.blackMetal, 0.45), cyl(0, -3.6, 0.8, 7, 7, 1, C.blackMetal), rbox(0, -4, 1.4, 5, 1.8, 32, C.blackMetal, 0.7), hoop(0, -3.2, 8, 3.4, 2.4, 0.3, C.metal, { finish: 'steel', zone: 'fixed' }),
    rbox(0, -2.4, 21, 14, 2.4, 13, C.black, 0.8), rbox(0, -1.4, 14, 42, 2, 26, C.black, 0.9),
    rbox(0, 0, 10, 62, 1.8, 36, C.black, 0.45), box(0, 0.92, 10.9, 61, 0.2, 34.6, '#07080a', { ...glassy, ...sharp }),
    // Evening sky in bands, hills in front of it, task bar
    ...['#d9b99a', '#cdb7a4', '#b8b3ae', '#a3afb8', '#8fabbf', '#7fa6c2'].map((color, i) => flat(0, 20 + i * 4.15, 59.8, 4.15, 0, color)),
    hill('#8fa58c', 9.5, 2.4, 0.4, 0.06), hill('#3f6a5c', 5.4, 1.8, 2.6, 0.1), flat(0, 12, 59.8, 1.7, 0.13, '#1c242b'), ...[-6, -3.6, -1.2, 1.2, 3.6, 6].map((x) => flat(x, 12.35, 1.1, 1, 0.17, x === 1.2 ? '#e0a458' : C.offWhite)),
    // Open window with a text
    flat(-13, 19, 27, 20, 0.13, '#f4f4f1'), flat(-13, 37.4, 27, 1.6, 0.17, '#4d6a80'), ...Array.from({ length: fine ? 8 : 5 }, (_, i) => { const w = 23 - ((i * 5) % 9); return flat(-13 - (23 - w) / 2, 34.6 - i * (fine ? 1.9 : 3), w, 0.6, 0.17, i ? '#a9adb0' : '#5a6067'); }),
    box(27, 1, 10.3, 1.2, 0.2, 0.35, '#4fae68', { ...plastic, ...sharp }),
  ];
}

// ------------------------------------------------------------ spots

/** Recessed spot: rim, dark cone against glare and the lens behind it. */
const recessed = (parts: readonly Part[]): Part[] => parts.filter((p) => !p.glow).flatMap(({ x, y, z, w, d, h, color }) => [
  lathe(x, y, z, w, d, h, color, [[0.375, 0.5], [0.385, 0.06], [0.41, 0], [0.47, 0.06], [0.5, 0.35], [0.5, 1], [0.375, 1]]),
  lathe(x, y, z, w, d, h, '#1d1f22', [[0.25, 0.86], [0.31, 0.6], [0.38, 0.2]], plastic),
  lathe(x, y, z, w, d, h, C.metal, [[0.245, 0.84], [0.25, 0.7], [0.275, 0.76]], { finish: 'steel', zone: 'fixed' }),
  lathe(x, y, z, w, d, h, C.shade, [[0, 0.74], [0.2, 0.78], [0.25, 0.86]], lit),
]);

/** Track with contact lines and four heads with cooling fins, each held by an adapter. */
const spotRail = (parts: readonly Part[], fine: boolean): Part[] => {
  const heads = parts.filter((p) => p.pitch && !p.glow), K = C.blackMetal;
  return [
    rbox(0, 0, 18.4, 120, 4, 3.6, K, 0.3), ...[-1, 1].map((s) => box(0, s * 1.4, 17.8, 119.4, 1.2, 0.8, K, sharp)), box(0, 0, 18.3, 119, 1.6, 0.2, '#0f1012', { ...plastic, ...sharp }),
    ...[-1, 1].map((s) => box(0, s * 0.72, 18, 119, 0.12, 0.35, C.brass, sharp)), ...[-1, 1].map((s) => rbox(s * 59.6, 0, 17.7, 0.9, 4.3, 4.3, K, 0.3)),
    rbox(0, 0, 16.9, 9, 3.4, 1.4, K, 0.4),
    ...heads.flatMap(({ x, y, z, w, d, h, pitch }) => {
      const turned = (color: string, profile: [number, number][], extra: Partial<Part> = {}) => lathe(x, y, z, w, d, h, color, profile, { pitch, ...extra });
      return [
        rbox(x, 0, 16.5, 8.4, 2.8, 1.8, K, 0.4), cyl(x, 0, 13.2, 1.7, 1.7, 3.6, K), rbox(x, 0, 11.8, 2.6, 2.6, 2.2, K, 0.6),
        turned(K, fine
          ? [[0.42, 0.12], [0.45, 0], [0.49, 0], [0.5, 0.03], [0.5, 0.6], [0.45, 0.62], [0.45, 0.66], [0.5, 0.68], [0.5, 0.72], [0.45, 0.74], [0.45, 0.78], [0.5, 0.8], [0.5, 0.88], [0.4, 1], [0, 1]]
          : [[0.43, 0.1], [0.45, 0], [0.5, 0], [0.5, 0.88], [0.4, 1], [0, 1]]),
        turned(C.chrome, [[0.33, 0.14], [0.38, 0.09], [0.43, 0.03]]), turned(C.shade, [[0, 0.06], [0.26, 0.08], [0.34, 0.14]], lit),
      ];
    }),
  ];
};

export function fixture(id: string, parts: readonly Part[], fine: boolean): ModelPart[] | undefined {
  switch (id) {
    case 'bathtub': return bathtub(fine);
    case 'bathtub-corner': return cornerTub(fine);
    case 'mirror-cabinet': return mirrorCabinet(parts);
    case 'mirror': return framedMirror(parts);
    case 'tv-wall': return wallTelevision();
    case 'monitor': return monitor(fine);
    case 'downlight': case 'downlight-row': return recessed(parts);
    case 'spot-rail': return spotRail(parts, fine);
  }
  return;
}
