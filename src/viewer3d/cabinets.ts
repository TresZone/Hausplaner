import { C, box, cyl, disc, rbox } from '../catalog/parts';
import type { Part } from '../catalog/types';
import { fittings } from './fittings';
import { pipe } from './profiles';
import type { ModelPart } from './seating';
import { facing, hoop } from './services';

/**
 * Corner units of the kitchen, wardrobes and the network cabinet in the realistic visit (cm). Cabinets are refined part
 * by part: a chosen front (frame, ribs …) replaces the doors before they get here, and worktops may come from a whole run.
 */

const sharp = { sharp: true } as const;
const plastic = { finish: 'plastic', zone: 'fixed' } as const;
const painted = { finish: 'paint', zone: 'fixed' } as const;
const steel = { finish: 'steel', zone: 'fixed' } as const;
const JOINT = '#3a342f';

/** Handles, sinks … keep the fittings they have on every other cabinet. */
const usual = (id: string, p: Part, fine: boolean): ModelPart[] => fittings(id, p, fine, 1) ?? [p];

// ------------------------------------------------------------ kitchen corners

const isLeaf = (p: Part): boolean => p.shape === 'box' && !p.zone && !p.role && !p.pull && p.h > 20 && Math.abs(Math.min(p.w, p.d) - 2) < 0.01;

/** Folding door of two leaves around the inner corner: joints all around both of them and a soft seal where they meet. */
function cornerUnit(id: string, parts: readonly Part[], fine: boolean): ModelPart[] {
  const leaves = parts.filter(isLeaf), side = leaves.find((p) => p.w < p.d), back = leaves.find((p) => p.w > p.d);
  return parts.flatMap((p): ModelPart[] => {
    if (isLeaf(p)) {
      const sideways = p === side, x = sideways ? p.x - 0.8 : p.x, y = sideways ? p.y : p.y - 0.8;
      return [
        { ...p, radius: 0.29 },
        box(x, y, p.z - 0.28, sideways ? 0.17 : p.w + 0.46, sideways ? p.d + 0.46 : 0.17, p.h + 0.56, JOINT, { ...painted, ...sharp }),
        // Soft seal where the two leaves meet
        ...(p === back && side ? [cyl(side.x + 1.15, p.y + 1.15, p.z + 0.3, 0.7, 0.7, p.h - 0.6, JOINT, plastic)] : []),
      ];
    }
    return usual(id, p, fine);
  });
}

// ------------------------------------------------------------ wardrobes

/** Doors with a routed panel between the side panels and the top board of the carcass. */
function wardrobe(parts: readonly Part[], fine: boolean): ModelPart[] {
  const body = parts.find((p) => p.d > 40 && !p.role)!, half = body.w / 2, top = body.z + body.h, back = body.y - body.d / 2, BOARD = 1.8;
  const frontEdge = back + body.d + 2.2, depth = frontEdge - back, middle = (frontEdge + back) / 2;
  return parts.flatMap((p): ModelPart[] => {
    if (p === body) return [
      { ...p, w: p.w - 1, h: p.h - 1 },
      ...[-1, 1].map((s) => ({ ...p, x: s * (half - BOARD / 2), y: middle, w: BOARD, d: depth, radius: 0.25 })),
      { ...p, y: middle, z: top - BOARD, w: p.w - BOARD * 2, d: depth, h: BOARD, radius: 0.25 },
    ];
    if (p.d !== 2 || p.pull) return usual('wardrobe', p, fine);
    const left = Math.max(p.x - p.w / 2, BOARD + 0.3 - half), right = Math.min(p.x + p.w / 2, half - BOARD - 0.3);
    const w = right - left, x = (left + right) / 2, z = p.z, h = Math.min(p.z + p.h, top - BOARD - 0.3) - z;
    const RAIL = 6, GROOVE = 0.8, face = p.y + 0.45, field = w - 2 * (RAIL + GROOVE), split = h * 0.42;
    const piece = (px: number, pz: number, pw: number, ph: number): Part => ({ ...p, x: px, y: face, z: z + pz, w: pw, d: 1.1, h: ph, radius: 0.16 });
    return [
      { ...p, x, w, h, y: p.y - 0.5, d: 1, radius: 0.1 },
      box(x, p.y - 0.8, z - 0.28, w + 0.7, 0.17, h + 0.56, JOINT, { ...painted, ...sharp }),
      ...[-1, 1].map((s) => piece(x + (s * (w - RAIL)) / 2, 0, RAIL, h)),
      ...[0, split, h - RAIL].map((at) => piece(x, at, w - 2 * RAIL, RAIL)),
      piece(x, RAIL + GROOVE, field, split - RAIL - GROOVE * 2), piece(x, split + RAIL + GROOVE, field, h - split - 2 * (RAIL + GROOVE)),
    ];
  });
}

/** Sliding doors in aluminium frames that run in a double track. */
function slidingWardrobe(parts: readonly Part[], fine: boolean): ModelPart[] {
  const look = { finish: 'steel', zone: 'trim' } as const;
  return parts.flatMap((p): ModelPart[] => {
    const front = p.y + p.d / 2;
    // Tracks at the floor and at the top: two grooves each
    if (p.h === 6 && p.d === 1) return [
      { ...p, zone: 'trim' }, rbox(0, 28.6, p.z ? p.z + 3.4 : 0, p.w, 5, p.z ? 2.6 : 1.6, p.color, 0.3, look),
      ...(p.z ? [] : [27.6, 29.9].map((y) => box(0, y, 1.56, p.w - 2, 0.7, 0.1, JOINT, { ...painted, ...sharp }))),
    ];
    const door = p.h === 218 && p.w === 110;
    if (!door) return usual('wardrobe-sliding', p, fine);
    const edge = p.color === C.oak ? 0.35 : 1.5;
    return [
      p,
      ...[-1, 1].map((s) => rbox(p.x + s * (p.w / 2 - 1), front + edge / 2 - 0.1, p.z + 0.3, 2, edge, p.h - 0.6, C.metal, 0.12, look)),
      ...[0.3, p.h - 2.3].map((at) => box(p.x, front + edge / 2 - 0.15, p.z + at, p.w - 4, edge - 0.1, 2, C.metal, { ...look, ...sharp })),
      // Bars that divide the wooden door into three panels
      ...(p.color === C.oak ? [1, 2].map((i) => box(p.x, front + 0.1, p.z + (p.h * i) / 3 - 0.6, p.w - 4, 0.3, 1.2, C.metal, { ...look, ...sharp })) : []),
    ];
  });
}

// ------------------------------------------------------------ network cabinet

const UNIT = 4.45;
const CORDS = ['#3f7fc0', '#d9a441', '#4f9a62', '#c8ccd0', '#b5483d'];

/** 19-inch cabinet with a glass door: patch panels, switch with patch cords, router, drives, sockets and a battery unit. */
function rack(fine: boolean): ModelPart[] {
  const K = C.blackMetal, G = C.darkGrey, FRONT = 17, PORTS = 24;
  const flat = (x: number, z: number, w: number, h: number, color: string, out = 0.06): Part => box(x, FRONT + out, z, w, 0.1, h, color, { ...plastic, ...sharp });
  /** Height of unit `n`, counted from the bottom like on the rails. */
  const at = (n: number) => 5.2 + (n - 1) * UNIT;
  const plate = (n: number, units: number, color: string, depth: number): Part[] => [
    rbox(0, FRONT - depth / 2, at(n) + 0.1, 44.4, depth, units * UNIT - 0.2, color, 0.2, { finish: 'paint', zone: 'body' }),
    box(0, FRONT - 0.3, at(n) + 0.1, 48.2, 0.5, units * UNIT - 0.2, color, { finish: 'paint', zone: 'body', ...sharp }),
    ...(fine ? [-1, 1].map((s) => disc(s * 23.2, FRONT + 0.05, at(n) + (units * UNIT) / 2, 0.7, 0.2, C.metal, steel)) : []),
  ];
  const portX = (i: number) => (i - (PORTS - 1) / 2) * 1.66 + (Math.floor(i / 6) - 1.5) * 0.5;
  const panel = (n: number): Part[] => [
    ...plate(n, 1, K, 6), flat(0, at(n) + 3.3, 41.5, 0.5, '#d7dadd'),
    ...Array.from({ length: PORTS }, (_, i) => flat(portX(i), at(n) + 1.2, 1.25, 1.3, '#07090b')), ...Array.from({ length: PORTS }, (_, i) => flat(portX(i), at(n) + 2.2, 0.7, 0.3, '#8d9297', 0.1)),
  ];
  // Every second port is patched, in the order of the sockets
  const cords = Array.from({ length: PORTS }, (_, i) => i).filter((i) => (fine ? i % 2 === 0 || i % 7 === 3 : i % 5 === 0)).map((i, nth): ModelPart => {
    const from = portX(i), to = portX(Math.min(PORTS - 1, i + (i % 3) - 1 < 0 ? 0 : i + (i % 3) - 1)), low = at(10) + 1.9, high = at(12) + 1.8, bow = 1.9 + (i % 4) * 0.35;
    return { ...cyl(from, FRONT, low, 0.5, 0.5, high - low, CORDS[nth % 5]!, plastic), mesh: () =>
      pipe([[from, FRONT, high], [from, FRONT + 1.4, high - 0.1], [from, FRONT + bow, high - 2], [(from + to) / 2, FRONT + bow + 0.5, (high + low) / 2], [to, FRONT + bow, low + 2], [to, FRONT + 1.4, low + 0.1], [to, FRONT, low]], 0.24, false) };
  });
  const slats = (count: number, part: (share: number) => Part): Part[] => Array.from({ length: count }, (_, i) => part((i + 0.5) / count - 0.5));
  const shell = { finish: 'paint', zone: 'body' } as const;
  return [
    // Housing open to the front, air slots in the sides, cable brush and fan in the top
    box(0, -29.4, 0, 60, 1.2, 64, K, shell), ...[-1, 1].map((s) => rbox(s * 29.2, -2, 0, 1.6, 56, 64, K, 0.3, shell)), ...[0, 62.4].map((z) => rbox(0, -2, z, 57.4, 56, 1.6, K, 0.3, shell)),
    ...[-1, 1].flatMap((s) => slats(fine ? 12 : 6, (t) => box(s * 30.02, -4 + t * 34, 48, 0.1, 1.3, 9, '#0b0c0e', { ...painted, ...sharp }))),
    ...[-1, 1].map((s) => box(s * 30, 16, 20, 0.5, 1.6, 16, '#2b2e32', { ...painted, ...sharp })),
    ...[11.6, 8.4, 5.2, 2].map((d, i) => cyl(0, -6, 64 + i * 0.06, d, d, 0.1, i % 2 ? '#0b0c0e' : G, painted)), box(0, -22, 63.95, 26, 4, 0.15, '#0b0c0e', { ...painted, ...sharp }),
    // Rails with their holes
    ...[-1, 1].flatMap((s) => [
      rbox(s * 25.4, FRONT - 1, 1.6, 4, 1.4, 60.8, C.metal, 0.2, { finish: 'steel', zone: 'trim' }),
      ...(fine ? slats(24, (t) => box(s * 26, FRONT - 0.28, 31.6 + t * 53, 0.8, 0.1, 0.8, '#15171a', { ...painted, ...sharp })) : []),
    ]),
    ...panel(12), ...panel(8),
    // Tray that guides the cords between panel and switch
    ...plate(11, 1, K, 3), ...(fine ? [-16, -5.4, 5.4, 16] : []).map((x) => hoop(x, FRONT, at(11) + 2.2, 3.8, 3.2, 0.9, G, painted)),
    // Switch with link lights
    ...plate(10, 1, '#6d747b', 26), ...Array.from({ length: PORTS }, (_, i) => flat(portX(i), at(10) + 1.2, 1.25, 1.3, '#07090b')),
    ...Array.from({ length: PORTS }, (_, i) => i).filter((i) => i % 3 !== 1).map((i) => box(portX(i), FRONT + 0.08, at(10) + 2.9, 0.5, 0.1, 0.35, '#63d183', { ...plastic, ...sharp })),
    ...cords,
    // Router with a small display
    ...plate(9, 1, '#d9dcde', 22), rbox(-14, FRONT + 0.1, at(9) + 0.9, 9, 0.4, 2.6, C.screen, 0.1, { finish: 'screen', zone: 'fixed' }), flat(-15, at(9) + 2, 5, 0.3, '#7cc4ff', 0.34),
    flat(-15.8, at(9) + 1.4, 3.4, 0.25, '#7cc4ff', 0.34), ...[4, 6.2, 8.4, 10.6].map((x) => flat(x, at(9) + 1.3, 1.5, 1.5, '#07090b')), disc(18, FRONT + 0.1, at(9) + 2.2, 0.9, 0.2, '#63d183', plastic),
    // Drives of the storage server, each with a latch and a light
    ...plate(6, 2, K, 34), ...[-16.2, -5.4, 5.4, 16.2].flatMap((x, i) => [
      rbox(x, FRONT + 0.3, at(6) + 0.7, 10.3, 0.9, 7.4, '#2a2e33', 0.25, painted), rbox(x, FRONT + 0.9, at(6) + 1.2, 1.2, 0.5, 4.6, C.metal, 0.2, steel),
      ...slats(fine ? 5 : 3, (t) => flat(x + 2.9 + t * 3.6, at(6) + 1.4, 0.35, 4.4, '#07090b', 0.78)), flat(x, at(6) + 6.8, 0.6, 0.4, i === 3 ? '#e0a458' : '#5fb6ff', 0.8),
    ]),
    // Socket strip
    ...plate(4, 1, G, 5), ...Array.from({ length: 7 }, (_, i) => -18 + i * 5.2).flatMap((x) => [
      fine ? facing(x, FRONT, at(4) + 2.2, 3.7, 0.25, '#1a1c1f', [[0, 0.3], [0.42, 0.3], [0.44, 1], [0.5, 1], [0.5, 0]], plastic) : disc(x, FRONT + 0.05, at(4) + 2.2, 3.7, 0.1, '#1a1c1f', plastic), ...[-0.6, 0.6].map((dx) => disc(x + dx, FRONT + 0.1, at(4) + 2.2, 0.45, 0.1, '#000', plastic)),
    ]), rbox(19.6, FRONT + 0.3, at(4) + 1.2, 2.4, 0.8, 1.9, '#b5342c', 0.3, plastic),
    // Battery unit
    ...plate(1, 2, K, 38), rbox(0, FRONT + 0.2, at(1) + 2, 12, 0.6, 5, C.screen, 0.2, { finish: 'screen', zone: 'fixed' }), flat(-1.5, at(1) + 4.9, 7, 0.9, '#8fd6a5', 0.54), flat(-2.8, at(1) + 3.4, 4.4, 0.4, '#8fd6a5', 0.54),
    ...[-1, 1].flatMap((s) => slats(fine ? 9 : 5, (t) => flat(s * 14.6 + t * 11, at(1) + 1.6, 0.5, 5.6, '#07090b'))),
    // Door: frame, glass, hinges and a lock with a swing handle
    ...[-1, 1].map((s) => rbox(s * 28, 27.6, 0.6, 3.6, 1.8, 62.8, K, 0.4, shell)), ...[0.6, 59.8].map((z) => rbox(0, 27.6, z, 52.8, 1.8, 3.6, K, 0.4, shell)),
    box(0, 27.5, 4, 53, 0.5, 56, C.darkGlass, { opacity: 0.16 }),
    ...[9, 51].map((z) => cyl(-29.4, 27.4, z, 1.5, 1.5, 4.6, C.metal, steel)),
    rbox(28, 28.6, 25, 2.4, 0.6, 13, C.metal, 0.25, steel), rbox(28, 29.2, 29, 1.5, 1, 8.4, G, 0.35, painted), disc(28, 28.95, 26.8, 1.3, 0.3, C.metal, steel), box(28, 29.12, 26.4, 0.25, 0.06, 0.8, JOINT, { ...painted, ...sharp }),
  ];
}

export function cabinetModel(id: string, parts: readonly Part[], fine: boolean): ModelPart[] | undefined {
  switch (id) {
    case 'kitchen-corner': case 'kitchen-corner-carousel': case 'wall-cabinet-corner': return cornerUnit(id, parts, fine);
    case 'wardrobe': return wardrobe(parts, fine);
    case 'wardrobe-sliding': return slidingWardrobe(parts, fine);
    case 'rack-19': return rack(fine);
  }
  return;
}
