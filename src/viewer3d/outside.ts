import * as THREE from 'three';
import { C, box, cyl, disc, lathe, rbox } from '../catalog/parts';
import type { CatalogItem, Part } from '../catalog/types';
import { type Board, boards, dots, pickets } from './boards';
import { plank } from './interior';
import type { ModelPart } from './seating';
import { facing, hoop } from './services';

/**
 * Around the house in the realistic visit: decks and fences of single boards, garden wall with coping stones, canopy,
 * lights, mailboxes, doorbell, and the small devices on walls and ceilings (cm). Many of them take over their real
 * size, so the models are built on the parts of the catalog item instead of fixed measurements.
 */

const ANTHRACITE = '#3b3f45';
const JOINT = '#26282b';
const SCREW = '#8f9396';
const sharp = { sharp: true } as const;
const painted = { finish: 'paint', zone: 'body' } as const;
const steel = { finish: 'steel', zone: 'trim' } as const;
const fixed = { finish: 'paint', zone: 'fixed' } as const;
const plastic = { finish: 'plastic', zone: 'fixed' } as const;
const screw = { finish: 'steel', zone: 'fixed' } as const;
const lit = { glow: true } as const;

const solid = (part: Part, mesh: () => THREE.BufferGeometry): ModelPart => ({ ...part, mesh });
const middles = (count: number, length: number): number[] => Array.from({ length: count }, (_, i) => length * ((i + 0.5) / count - 0.5));

// ------------------------------------------------------------ decks, fences, walls

/** Boards of a terrace deck: laid in staggered lengths on joists and screwed to them. */
function deck(parts: readonly Part[], fine: boolean): ModelPart[] {
  const rows = parts.filter((p) => p.tread), slab = parts.find((p) => !p.tread)!, first = rows[0]!;
  const joists = Math.max(2, Math.round(first.w / 50)), step = first.w / joists;
  const laid: Board[] = [];
  const screws: [number, number, number][] = [];
  rows.forEach((row, i) => {
    // Boards come in lengths of up to 3 m: longer rows are cut above a joist, never side by side
    const cuts = [0];
    for (let at = joists * step > 300 ? 2 + ((i * 2) % 5) : joists; at < joists; at += 6) if (joists - at > 0) cuts.push(at);
    cuts.push(joists);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const from = cuts[k]! * step + (k ? 0.15 : 0), to = cuts[k + 1]! * step - (k + 2 < cuts.length ? 0.15 : 0);
      laid.push({ ...row, d: row.d - 0.5, x: row.x - row.w / 2 + (from + to) / 2, w: to - from });
    }
    if (fine) for (let j = 0; j <= joists; j++) for (const side of [-1, 1])
      screws.push([Math.max(-row.w / 2 + 2, Math.min(row.w / 2 - 2, row.x - row.w / 2 + j * step + (cuts.includes(j) && j % joists ? 1.6 * side : 0))), row.y + side * row.d * 0.3, row.z + row.h + 0.02]);
  });
  const top = first.z + first.h, balcony = slab.w > first.w;
  const color = first.color === C.wood ? plank : first.color;
  return [
    slab,
    // The gaps are dark right below the surface: light does not reach down between real boards either
    box(0, 0, first.z - 0.01, first.w - 0.4, slab.d - 4.4, first.h - 0.24, JOINT, { ...fixed, ...sharp }),
    solid({ ...first, y: 0, d: slab.d, color, finish: 'wood', zone: 'top' }, () => boards(laid, 0.15)),
    ...(screws.length ? [solid(box(0, 0, top, first.w, slab.d, 0.1, SCREW, screw), () => dots(screws, 0.75))] : []),
    // Metal edge around the slab that keeps the rain off its sides
    ...(balcony ? [
      ...[-1, 1].map((s) => rbox(0, s * (slab.d / 2 - 0.7), first.z - 1.6, slab.w + 0.6, 2, first.h + 1.2, ANTHRACITE, 0.3, fixed)),
      ...[-1, 1].map((s) => rbox(s * (slab.w / 2 - 0.7), 0, first.z - 1.6, 2, slab.d - 2, first.h + 1.2, ANTHRACITE, 0.3, fixed)),
    ] : []),
  ];
}

/** Lying boards, one length per field, in posts with a base plate and a cap. */
function boardFence(parts: readonly Part[]): ModelPart[] {
  const posts = parts.filter((p) => p.zone === 'trim'), rows = parts.filter((p) => p.zone === 'body');
  const first = rows[0]!, last = rows[rows.length - 1]!;
  const list = posts.slice(1).flatMap((post, i) => rows.map((row): Board => {
    const before = posts[i]!;
    return { ...row, x: (before.x + post.x) / 2, w: post.x - before.x - 2 };
  }));
  return [
    ...posts.flatMap((p) => [
      { ...p, h: p.h - 1.1 }, rbox(p.x, 0, p.h - 1.1, 9, 9, 1.1, p.color, 0.4, { finish: 'paint', zone: 'trim' }),
      rbox(p.x, 0, 0, 12, 12, 0.8, p.color, 0.3, { finish: 'paint', zone: 'trim' }),
    ]),
    solid({ ...first, color: first.color === C.wood ? plank : first.color }, () => boards(list, 0.6)),
    // Slim bar behind the boards that keeps them in line
    ...posts.slice(1).map((post, i) => box((posts[i]!.x + post.x) / 2, -1.7, first.z + 1, 4, 0.8, last.z + last.h - first.z - 2, post.color, { finish: 'paint', zone: 'trim', ...sharp })),
  ];
}

/** Laths with a point, screwed to two rails. */
function picketFence(parts: readonly Part[], fine: boolean): ModelPart[] {
  const laths = parts.filter((p) => p.d === 2), rest = parts.filter((p) => p.d !== 2), rails = rest.filter((p) => p.z > 0), first = laths[0]!;
  const front = first.y + first.d / 2 + 0.02;
  return [
    ...rest,
    solid(first, () => pickets(laths, Math.min(5.5, first.h * 0.1))),
    ...(fine ? [solid(box(0, front, first.z, 10, 0.1, first.h, SCREW, screw), () =>
      dots(laths.flatMap((p) => rails.flatMap((rail) => [-1, 1].map((s): [number, number, number] => [p.x + s * 1.6, front, rail.z + rail.h / 2 + s * 1.6]))), 0.8, true))] : []),
  ];
}

/** Rendered wall on a plinth, single coping stones with joints. */
function gardenWall(parts: readonly Part[]): Part[] {
  const [wall, cap] = parts as [Part, Part];
  const stones = Math.max(1, Math.round(cap.w / 58)), size = cap.w / stones;
  return [
    wall,
    box(0, 0, 0, wall.w - 0.2, wall.d + 1.4, Math.min(14, wall.h * 0.2), C.concrete, { finish: 'stone', zone: 'fixed', ...sharp }),
    box(0, 0, cap.z - 0.01, cap.w - 0.6, cap.d - 1, cap.h - 0.7, '#77736c', { ...fixed, ...sharp }),
    // Drip groove below the overhang
    ...middles(stones, cap.w).map((x) => ({ ...cap, x, w: size - 0.7, radius: 0.5 })),
  ];
}

/** Canopy with a fascia in two bands, a roof that slopes behind its edge, and spots with a rim. */
function flatCanopy(parts: readonly Part[]): Part[] {
  const [slab, ceiling, ...spots] = parts as [Part, Part, ...Part[]];
  const { w, d, z, h, color } = slab, top = z + h, band = h * 0.62, upper = top - z - band - 0.7;
  const panels = Math.max(2, Math.round(w / 42));
  return [
    rbox(0, 0, z, w, d, band, color, 0.5, painted),
    box(0, -0.4, z + band - 0.1, w - 1.6, d - 0.8, 0.9, JOINT, { ...fixed, ...sharp }),
    box(0, 0, z + band + 0.7, w - 9, d - 9, upper * 0.45, '#55585b', { ...fixed, ...sharp }),
    ...[-1, 1].map((s) => rbox(0, s * (d / 2 - 2.5), z + band + 0.7, w, 5, upper, color, 0.5, painted)),
    ...[-1, 1].map((s) => rbox(s * (w / 2 - 2.5), 0, z + band + 0.7, 5, d - 9.6, upper, color, 0.5, painted)),
    // Flashing at the wall, spout for the rain
    rbox(0, -d / 2 + 0.5, top - 1, w - 1, 1, 3.4, C.metal, 0.3, steel),
    disc(w / 2 - 12, d / 2 + 0.7, z + band + 1.8, 3, 4.4, C.metal, steel), disc(w / 2 - 12, d / 2 + 2.96, z + band + 1.8, 2.3, 0.1, JOINT, fixed),
    ceiling,
    ...Array.from({ length: panels - 1 }, (_, i) => box(ceiling.w * ((i + 1) / panels - 0.5), 0, ceiling.z - 0.03, 0.5, ceiling.d, 0.1, '#a9aaa8', { ...fixed, ...sharp })),
    ...spots.flatMap((p) => [
      lathe(p.x, p.y, -0.3, 9.4, 9.4, 0.8, C.metal, [[0.36, 0.6], [0.4, 0], [0.47, 0], [0.5, 0.4], [0.5, 1], [0.36, 1]], screw), { ...p, z: 0.02 },
    ]),
  ];
}

// ------------------------------------------------------------ lights

const wallLight = (): Part[] => {
  const end = (z: number): Part[] => [
    ...[-1, 1].map((s) => rbox(0, 1 + s * 4.9, z, 11, 1.2, 1.5, ANTHRACITE, 0.35, painted)), ...[-1, 1].map((s) => rbox(s * 4.9, 1, z, 1.2, 8.7, 1.5, ANTHRACITE, 0.35, painted)),
  ];
  return [
    rbox(0, -5.5, 5, 9, 2, 12, ANTHRACITE, 0.6, painted),
    // Housing in two parts with a shadow gap; the lenses sit back behind a rim
    rbox(0, 1, 1.5, 11, 11, 12.4, ANTHRACITE, 0.5, painted), rbox(0, 1, 14.3, 11, 11, 6.2, ANTHRACITE, 0.5, painted),
    box(0, 1, 13.6, 10.2, 10.2, 1, JOINT, { ...fixed, ...sharp }),
    ...end(0.2), ...end(20.4),
    ...[0.9, 20.5].map((z) => box(0, 1, z, 8.6, 8.6, 0.6, C.shade, lit)),
    ...[-1, 1].map((s) => disc(s * 5.55, 1, 17.4, 1, 0.2, SCREW, { ...screw, rotation: 90 })),
  ];
};

const pathLight = (): Part[] => [
  rbox(0, 0, 0, 16, 16, 1.5, ANTHRACITE, 0.4, painted),
  ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => cyl(sx * 6.3, sy * 6.3, 1.4, 1.7, 1.7, 0.8, SCREW, screw))),
  rbox(0, 0, 1.4, 11.4, 11.4, 1.6, ANTHRACITE, 0.5, painted), rbox(0, 0, 2.6, 10, 10, 49, ANTHRACITE, 0.8, painted),
  box(0, 0, 51.4, 9.2, 9.2, 0.7, JOINT, { ...fixed, ...sharp }), rbox(0, 0, 52, 10.6, 10.6, 1.6, ANTHRACITE, 0.4, painted),
  // Opal glass behind slim louvres that keep the light out of the eyes
  rbox(0, 0, 53.4, 8.2, 8.2, 7.8, C.shade, 1.6, lit),
  ...[0, 1].map((i) => rbox(0, 0, 55.6 + i * 2.6, 10, 10, 0.6, ANTHRACITE, 0.2, painted)),
  ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => box(sx * 4.3, sy * 4.3, 53.4, 0.9, 0.9, 7.8, ANTHRACITE, { ...painted, ...sharp }))),
  rbox(0, 0, 61, 12, 12, 2.6, ANTHRACITE, 0.6, painted), rbox(0, 0, 63.4, 10.4, 10.4, 1.6, ANTHRACITE, 0.7, painted),
];

// ------------------------------------------------------------ mailboxes and doorbell

/** Mailbox 37 × 36 cm with its middle at `y`: door with a joint, letter flap, name plate behind a frame and lock. */
function mailbox(y: number, z: number, depth: number): Part[] {
  const front = y + depth / 2;
  return [
    rbox(0, y - 0.4, z, 36.6, depth - 0.8, 34.8, ANTHRACITE, 0.6, painted),
    rbox(0, y + 0.2, z + 34.4, 37.6, depth + 1, 1.7, ANTHRACITE, 0.6, painted),
    box(0, front - 0.7, z + 1.2, 34.8, 0.7, 21.8, JOINT, { ...fixed, ...sharp }), rbox(0, front - 0.5, z + 1.5, 34.2, 1.2, 21.2, ANTHRACITE, 0.35, painted),
    // Slot with the flap hinged at its top
    box(0, front - 0.7, z + 24.4, 32, 0.8, 8, JOINT, { ...fixed, ...sharp }),
    rbox(0, front - 0.1, z + 24.7, 31.4, 0.8, 7, C.metal, 0.35, { ...steel, pitch: 3 }), rbox(0, front + 0.5, z + 24.5, 31.4, 0.9, 0.8, C.metal, 0.35, steel),
    disc(0, front - 0.1, z + 32, 0.9, 31.4, C.metal, { ...steel, rotation: 90 }),
    // Name plate in a frame
    rbox(0, front, z + 14.8, 17, 0.9, 5, C.metal, 0.35, steel), box(0, front + 0.45, z + 15.6, 15.2, 0.1, 3.4, C.white, { ...fixed, ...sharp }),
    box(-1.4, front + 0.52, z + 17.4, 9, 0.04, 0.55, '#5a5e63', { ...fixed, ...sharp }), box(-3, front + 0.52, z + 16.4, 5.8, 0.04, 0.4, '#8b9096', { ...fixed, ...sharp }),
    facing(12.6, front - 0.1, z + 8, 3, 0.9, C.metal, [[0, 0], [0.5, 0], [0.5, 0.6], [0.4, 1], [0, 1]], steel), box(12.6, front + 0.82, z + 7.4, 0.35, 0.08, 1.2, JOINT, { ...fixed, ...sharp }),
  ];
}

function standingMailbox(parts: readonly Part[]): Part[] {
  const posts = parts.filter((p) => p.z === 0);
  return [
    ...posts.flatMap((p) => [
      { ...p, h: p.h - 1.4 }, rbox(p.x, 0, p.h - 1.5, 4.6, 6.6, 1.5, ANTHRACITE, 0.4, fixed),
      rbox(p.x, 0, 0, 8.6, 13, 1, C.metal, 0.3, steel), ...[-1, 1].map((s) => cyl(p.x, s * 4.8, 0.9, 1.7, 1.7, 0.8, SCREW, screw)),
      // Brackets that carry the box
      ...[86, 110].map((z) => box(Math.sign(p.x) * 18.6, 0, z, 1, 4, 5, ANTHRACITE, { ...painted, ...sharp })),
    ]),
    ...mailbox(0, 82, 22),
    // Compartment with a rolled newspaper
    ...parts.filter((p) => p.z >= 68 && p.z < 82 && p.w !== 7), box(0, -10.4, 69, 35, 0.8, 10.4, ANTHRACITE, { ...painted, ...sharp }),
    disc(3, 1.4, 72.4, 5.8, 17, '#d8d5cd', fixed), ...[4.4, 2.6].map((d) => hoop(3, 9.86, 72.4, d, d - 0.7, 0.08, '#8b8d8e', fixed)),
  ];
}

const doorbell = (fine: boolean): ModelPart[] => [
  rbox(0, -0.25, 0, 9, 1.5, 17, C.metal, 0.4, steel),
  // Camera behind dark glass with its sensors
  rbox(0, 0.5, 10.6, 7.4, 0.5, 5.4, '#0d1013', 0.25, { finish: 'screen', zone: 'fixed' }),
  hoop(0, 0.7, 13.3, 3.6, 2.8, 0.3, '#3d4146', screw),
  facing(0, 0.7, 13.3, 2.8, 0.55, C.darkGlass, [[0, 0], [0.5, 0], [0.46, 0.35], [0.32, 0.7], [0.14, 0.95], [0, 1]], { finish: 'screen', zone: 'fixed' }),
  ...[-2.7, 2.7].flatMap((x) => [12.2, 14.4].map((z) => disc(x, 0.77, z, 0.7, 0.08, '#4b2a2a', plastic))),
  solid(box(0, 0.52, 7.4, 5, 0.1, 2, JOINT, plastic), () =>
    dots(Array.from({ length: fine ? 27 : 15 }, (_, i): [number, number, number] => { const n = fine ? 9 : 5; return [((i % n) - (n - 1) / 2) * (4.8 / (n - 1)), 0.52, 7.6 + Math.floor(i / n) * 0.75]; }), 0.36, true)),
  // Lit ring around the button
  hoop(0, 0.4, 4, 5, 4.2, 0.45, C.metal, steel), hoop(0, 0.4, 4, 4.2, 3.6, 0.3, C.shade, { ...fixed, ...lit }),
  facing(0, 0.4, 4, 3.5, 0.6, C.white, [[0, 0], [0.5, 0], [0.5, 0.6], [0.42, 1], [0, 0.86]], { finish: 'lacquer', zone: 'fixed' }),
  ...[1, 16].map((z) => disc(0, 0.52, z, 0.7, 0.08, SCREW, screw)),
];

// ------------------------------------------------------------ small devices

const outdoorSocket = (parts: readonly Part[]): Part[] => {
  const shell = parts[0]!, look = { finish: 'lacquer', zone: 'body' } as const;
  return [
    shell,
    box(0, 1.05, 0.8, 7.5, 0.5, 7.4, JOINT, { ...plastic, ...sharp }),
    // Lid with an embossed field, a tab to lift it and the hinge above
    rbox(0, 1.75, 0.6, 7.6, 1.2, 7.7, shell.color, 0.45, look), rbox(0, 2.3, 1.5, 5.9, 0.35, 5.9, shell.color, 0.15, look),
    rbox(0, 2.2, 0.3, 2.8, 1.1, 0.9, shell.color, 0.3, look),
    ...[-2.6, 0, 2.6].map((x) => disc(x, 1.35, 8.5, 1.1, 2.2, x ? C.darkGrey : C.grey, { ...plastic, rotation: 90 })),
    lathe(0, -0.8, -1, 2.6, 2.6, 1.2, C.darkGrey, [[0, 0], [0.34, 0], [0.36, 0.3], [0.5, 0.36], [0.5, 1], [0, 1]], plastic),
  ];
};

const smokeDetector = (fine: boolean): Part[] => {
  const look = { finish: 'lacquer', zone: 'body' } as const, white = '#ffffff', slots = fine ? 24 : 12;
  return [
    lathe(0, 0, 3.3, 11, 11, 0.9, white, [[0, 0], [0.47, 0], [0.5, 0.3], [0.5, 1], [0, 1]], look),
    lathe(0, 0, 2.4, 9.4, 9.4, 1, JOINT, [[0, 0], [0.5, 0], [0.5, 1], [0, 1]], plastic),
    // Smoke gets in through the slots between the ribs
    ...Array.from({ length: slots }, (_, i) => {
      const a = (i / slots) * Math.PI * 2;
      return box(Math.cos(a) * 4.75, Math.sin(a) * 4.75, 2.4, 0.5, 0.55, 1, white, { ...look, ...sharp, rotation: (a * 180) / Math.PI });
    }),
    lathe(0, 0, 0.3, 10, 10, 2.2, white, [[0, 0], [0.2, 0], [0.34, 0.08], [0.43, 0.28], [0.49, 0.62], [0.5, 0.9], [0.48, 1], [0, 1]], look),
    lathe(0, 0, 0.1, 3.4, 3.4, 0.5, white, [[0, 0], [0.4, 0], [0.5, 0.4], [0.5, 1], [0, 1]], look), lathe(0, 0, 0.26, 4, 4, 0.2, '#b9bcbf', [[0.42, 0], [0.5, 0], [0.5, 1], [0.42, 1]], plastic),
    cyl(3.1, 0, 0.34, 0.5, 0.5, 0.3, '#c43b30', plastic),
  ];
};

/** Real triangles instead of stepped arrows on the keys for the shutters. */
function shutterKeys(parts: readonly Part[]): ModelPart[] {
  const steps = parts.filter((p) => p.d === 0.06 && p.h === 0.3);
  const arrows: ModelPart[] = [];
  for (let i = 0; i + 2 < steps.length; i += 3) {
    const [base, middle, tip] = steps.slice(i, i + 3) as [Part, Part, Part];
    const up = Math.sign(tip.z - base.z), z = middle.z + 0.15;
    arrows.push(solid(base, () => new THREE.BufferGeometry().copy(new THREE.ExtrudeGeometry(
      new THREE.Shape([[-0.75, -0.42], [0.75, -0.42], [0, 0.5]].map(([x, y]) => new THREE.Vector2(x! * 0.01, y! * up * 0.01))),
      { depth: 0.0006, bevelEnabled: false }).translate(base.x * 0.01, z * 0.01, (base.y - 0.03) * 0.01))));
  }
  return [...parts.filter((p) => !steps.includes(p)), ...arrows];
}

/** Turning knob with a grip edge on a collar. */
function dimmer(parts: readonly Part[], fine: boolean): Part[] {
  const knob = parts.find((p) => p.shape === 'cylinder')!, z = knob.z + knob.h / 2, look = { finish: 'lacquer', zone: 'body' } as const;
  return [
    ...parts.filter((p) => p !== knob),
    hoop(0, -0.45, z, 5.6, 4.7, 0.3, '#c9ccce', plastic),
    facing(0, -0.6, z, 4.6, 1.7, knob.color, [[0, 0], [0.5, 0], [0.5, 0.2], [0.47, 0.26], [0.47, 0.78], [0.44, 0.93], [0.38, 1], [0, 1]], look),
    ...Array.from({ length: fine ? 24 : 0 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2;
      return disc(Math.sin(a) * 2.15, 0.2, z + Math.cos(a) * 2.15, 0.26, 0.9, knob.color, look);
    }),
  ];
}

function thermostat(parts: readonly Part[], fine: boolean): Part[] {
  const [ring, glass] = parts.filter((p) => p.shape === 'cylinder' && p.w > 5) as [Part, Part], z = ring.z + ring.h / 2;
  return [
    ...parts.filter((p) => p !== ring && p !== glass),
    facing(0, -0.4, z, 6.7, 1.15, ring.color, [[0, 0], [0.5, 0], [0.5, 0.55], [0.47, 0.9], [0.43, 1], [0, 1]], { finish: 'lacquer', zone: 'body' }),
    facing(0, 0.55, z, 5.7, 0.25, glass.color, [[0, 0], [0.5, 0], [0.49, 0.7], [0.46, 1], [0, 1]], { finish: 'screen', zone: 'fixed' }),
    // Scale around the number: warm up to the chosen temperature
    ...Array.from({ length: fine ? 21 : 11 }, (_, k) => {
      const i = fine ? k : k * 2, a = ((i - 10) / 10) * 2.2;
      return disc(Math.sin(a) * 2.35, 0.82, z + Math.cos(a) * 2.35, 0.2, 0.06, i < 13 ? '#e88a4a' : '#59626a', plastic);
    }),
  ];
}

/** Items that people pull to any length: boards, posts and doors keep their real size. */
const PULLED = new Set(['balcony', 'balcony-posts', 'roof-terrace', 'fence-boards', 'fence-picket', 'garden-wall', 'canopy-flat', 'downlight-row',
  'kitchen-corner', 'kitchen-corner-carousel', 'wall-cabinet-corner']);

/**
 * The parts of a fitted item are stored divided by the scale of the object, which stretches them again in the scene.
 * These models are built in real centimeters in between, so that a screw stays round on a balcony of eight meters.
 */
export function inRealSize(item: CatalogItem, parts: readonly Part[], build: (parts: readonly Part[]) => readonly ModelPart[] | undefined): readonly ModelPart[] | undefined {
  const [, id, ...size] = /^([\w-]+)@(\d+)x(\d+)x(\d+)/.exec(item.id) ?? [];
  if (!id || !PULLED.has(id)) return build(parts);
  const x = Number(size[0]) / item.width, y = Number(size[1]) / item.depth, z = Number(size[2]) / item.height;
  const stretched = (part: ModelPart, sx: number, sy: number, sz: number, round: number): ModelPart => {
    const lying = part.pitch === 90, { mesh } = part;
    return {
      ...part, x: part.x * sx, w: part.w * sx, y: part.y * sy, d: part.d * (lying ? sz : sy), h: part.h * (lying ? sy : sz),
      // A lying part turns around its middle
      z: lying ? (part.z + part.h / 2) * sz - (part.h * sy) / 2 : part.z * sz,
      ...(part.radius === undefined ? {} : { radius: part.radius * round }),
      ...(mesh ? { mesh: () => mesh().scale(sx, sz, sy) } : {}),
    };
  };
  const largest = Math.max(x, y, z);
  return build(parts.map((part) => stretched(part, x, y, z, largest)))?.map((part) => stretched(part, 1 / x, 1 / y, 1 / z, 1 / largest));
}

export function outside(id: string, parts: readonly Part[], fine: boolean): ModelPart[] | undefined {
  switch (id) {
    case 'balcony': case 'balcony-posts': case 'roof-terrace': return deck(parts, fine);
    case 'fence-boards': return boardFence(parts);
    case 'fence-picket': return picketFence(parts, fine);
    case 'garden-wall': return gardenWall(parts);
    case 'canopy-flat': return flatCanopy(parts);
    case 'outdoor-light': return wallLight();
    case 'path-light': return pathLight();
    case 'mailbox-wall': return mailbox(-0.5, 0, 12);
    case 'mailbox-stand': return standingMailbox(parts);
    case 'doorbell': return doorbell(fine);
    case 'socket-outdoor': return outdoorSocket(parts);
    case 'smoke-detector': return smokeDetector(fine);
    case 'shutter-switch': case 'light-shutter-switch': return shutterKeys(parts);
    case 'light-dimmer': return dimmer(parts, fine);
    case 'room-thermostat': return thermostat(parts, fine);
  }
  return;
}
