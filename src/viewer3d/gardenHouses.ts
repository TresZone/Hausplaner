import * as THREE from 'three';
import { C, beam, box, cyl, disc, rbox } from '../catalog/parts';
import type { Part } from '../catalog/types';
import type { ModelPart } from './seating';

/** Carports and garden houses in the realistic visit: boards with joints, real gables, framed doors and roofing (cm). */

const JOINT = '#3c332b';
const ALU = '#565b60';
const GALVANIZED = '#a9aeb1';
const sharp = { sharp: true } as const;
const steel = { finish: 'steel' } as const;
const plastic = { finish: 'plastic', zone: 'fixed' } as const;
const fitting = { finish: 'steel', zone: 'fixed' } as const;

/** Upright board with an outline in the depth–height plane (gable), `x` is its middle, `t` its thickness. */
function gable(x: number, t: number, outline: readonly (readonly [y: number, z: number])[], color: string, extra: Partial<Part> = {}): ModelPart {
  return {
    ...box(x, 0, outline[0]![1], t, 10, 10, color), ...extra,
    mesh: () => {
      const shape = new THREE.Shape(outline.map(([y, z]) => new THREE.Vector2(-y * 0.01, z * 0.01)));
      return new THREE.ExtrudeGeometry(shape, { depth: t * 0.01, bevelEnabled: false }).translate(0, 0, -t * 0.005).rotateY(Math.PI / 2).translate(x * 0.01, 0, 0);
    },
  };
}

function carport(parts: readonly Part[], width: number, depth: number, fine: boolean): Part[] {
  const height = 240, post = 12;
  const posts = parts.filter((p) => p.w === post && p.d === post);
  const color = posts[0]!.color, wooden = color === C.oak;
  const out: Part[] = [];
  for (const p of posts) {
    const inward = p.y > 0 ? -1 : 1, side = p.x > 0 ? -1 : 1;
    out.push({ ...p, z: 5, h: p.h - 5, radius: 0.8 });
    if (wooden) out.push(
      // Steel shoe with bolts, two angle braces
      box(p.x, p.y, 0, 8, 8, 5, GALVANIZED, { ...fitting, ...sharp }), box(p.x, p.y, 0, 14, 14, 0.8, GALVANIZED, { ...fitting, ...sharp }),
      ...[-1, 1].map((s) => box(p.x + s * 6.3, p.y, 3, 0.5, 8, 15, GALVANIZED, { ...fitting, ...sharp })),
      ...[8, 14].map((z) => disc(p.x, p.y, z, 1.6, 14.4, GALVANIZED, { rotation: 90, ...fitting })),
      beam(p.x, p.y + inward * 4, 158, p.y + inward * 56, 212, 9, 8, color),
      { ...beam(0, -26, 158, 26, 212, 9, 8, color), x: p.x + side * 30, y: p.y, rotation: side > 0 ? -90 : 90 },
    );
    else out.push(rbox(p.x, p.y, 0, 20, 20, 1.6, color, 0.4), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => cyl(p.x + a * 7.6, p.y + b * 7.6, 1.4, 2.2, 2.2, 1.2, GALVANIZED, fitting))));
  }
  const x = Math.abs(posts[0]!.x), rafters = Math.round(depth / 62);
  for (const s of [-1, 1]) out.push(rbox(s * x, 0, height - 26, post, depth - 12, 18, color, 0.8));
  for (let i = 0; i < rafters; i++) out.push(rbox(0, -depth / 2 + 18 + (i * (depth - 36)) / (rafters - 1), height - 19, width - 8, 7, 13, color, 0.6));
  if (!wooden) out.push(rbox(0, 0, height - 18.6, 8, depth - 12, 12, color, 0.6));
  // Trapezoid sheet: a flat skin with raised ribs, boards and edge trims all around
  const ribs = Math.round((width - 10) / (fine ? 21 : 42));
  out.push(
    box(0, 0, height - 6, width - 5, depth - 5, 2, C.darkGrey, sharp),
    ...Array.from({ length: ribs }, (_, i) => box((i - (ribs - 1) / 2) * ((width - 14) / (ribs - 1)), 0, height - 4, fine ? 7 : 11, depth - 5, 2.6, C.darkGrey, sharp)),
  );
  for (const s of [-1, 1]) out.push(
    rbox(0, s * (depth / 2 - 1.4), height - 20, width, 2.8, 17, color, 0.5), rbox(s * (width / 2 - 1.4), 0, height - 20, 2.8, depth - 5.6, 17, color, 0.5),
    rbox(0, s * (depth / 2 - 1.8), height - 3.4, width, 3.6, 3.4, ALU, 0.4, fitting), rbox(s * (width / 2 - 1.8), 0, height - 3.4, 3.6, depth, 3.4, ALU, 0.4, fitting),
  );
  // Rain pipe at a rear post
  const rear = posts.find((p) => p.y < 0 && p.x > 0)!;
  out.push(
    cyl(rear.x + 2, rear.y - 11, 6, 7.4, 7.4, height - 26, GALVANIZED, fitting),
    ...[40, 170].map((z) => cyl(rear.x + 2, rear.y - 11, z, 8.6, 8.6, 2.4, ALU, fitting)),
    beam(rear.x + 2, rear.y - 11, 6, rear.y - 19, 1, 7, 7, GALVANIZED, { ...fitting, radius: 2 }),
  );
  return out;
}

/** Window with a frame, a cross bar and a sill, on a wall whose front is at `y`. */
function framedWindow(x: number, y: number, z: number, w: number, h: number, color: string, cross: boolean, sill = color): Part[] {
  return [
    box(x, y + 0.2, z, w, 0.8, h, '#1d2328', { finish: 'glass', opacity: 0.86 }),
    ...[-1, 1].map((s) => rbox(x + s * (w / 2 - 1.5), y + 0.8, z, 5, 3.4, h, color, 0.5)),
    ...[z - 1, z + h - 4].map((at) => rbox(x, y + 0.8, at, w + 2, 3.4, 5, color, 0.5)),
    ...(cross ? [box(x, y + 0.8, z, 2.4, 2, h, color, sharp), box(x, y + 0.8, z + h / 2 - 1.2, w, 2, 2.4, color, sharp)] : []),
    rbox(x, y + 2.4, z - 3.2, w + 10, 7, 2.2, sill, 0.6),
  ];
}

const roofPoint = (y: number, slope: number, ridge: number) => ridge - Math.abs(y) * slope;

function gardenShed(fine: boolean): ModelPart[] {
  const slope = Math.tan((20 * Math.PI) / 180), ridge = 226, eave = roofPoint(95, slope, ridge);
  const top = eave - 1.5;
  const parts: ModelPart[] = [
    box(0, 0, 0, 236, 186, 5, C.darkWood),
    box(0, 0, 4, 238, 188, top - 4, C.oak),
    ...[-1, 1].map((s) => gable(s * 118.2, 1.6, [[-94, top - 1], [94, top - 1], [94, roofPoint(94, slope, ridge - 1.6)], [0, ridge - 1.6], [-94, roofPoint(94, slope, ridge - 1.6)]], C.oak)),
  ];
  // Joints of the log boards, on the gables up to the slope
  for (let z = 18; z < ridge - 10; z += 13.6) {
    const reach = z < eave ? 94.15 : (ridge - 2 - z) / slope;
    for (const s of [-1, 1]) parts.push(box(s * 119.1, 0, z, 0.35, reach * 2, 0.8, JOINT, { ...plastic, ...sharp }));
    if (z < top) parts.push(box(0, 94.05, z, 238, 0.3, 0.8, JOINT, { ...plastic, ...sharp }), box(0, -94.05, z, 238, 0.3, 0.8, JOINT, { ...plastic, ...sharp }));
  }
  // Crossed board ends at the corners
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) parts.push(rbox(sx * 112, sy * 95, 4, 4.4, 3.4, top - 4, C.oak, 0.4), rbox(sx * 120, sy * 88, 4, 3.4, 4.4, top - 4, C.oak, 0.4));
  // Door of tongue and groove boards with ledges, long hinges, frame, handle and step
  parts.push(box(-40, 94.6, 5, 86, 1.6, 177, C.walnut));
  for (let i = 1; i < 7; i++) parts.push(box(-40 - 43 + i * 12.3, 95.45, 5, 0.6, 0.2, 177, JOINT, { ...plastic, ...sharp }));
  for (const z of [26, 92, 158]) parts.push(rbox(-40, 96, z, 82, 1.8, 11, C.walnut, 0.5));
  for (const z of [30, 162]) parts.push(rbox(-62, 97.1, z + 0.4, 40, 0.7, 3.2, C.blackMetal, 0.25), cyl(-82.6, 97, z - 0.5, 2.2, 2.2, 5, C.blackMetal));
  for (const s of [-1, 1]) parts.push(rbox(-40 + s * 46.4, 95.8, 4, 7, 3.4, 184, C.offWhite, 0.5));
  parts.push(rbox(-40, 95.8, 182, 100, 3.4, 7, C.offWhite, 0.5), rbox(-5, 97, 88, 3.6, 0.8, 15, C.blackMetal, 0.3), rbox(-8.6, 99.6, 98, 11, 1.7, 1.8, C.blackMetal, 0.7), cyl(-5, 98.4, 98, 1.6, 1.6, 1.8, C.blackMetal, { pitch: 90 }),
    rbox(-40, 100, 0, 92, 9, 4, C.darkWood, 0.5));
  parts.push(...framedWindow(65, 94.4, 90, 60, 60, C.offWhite, true));
  // Shingle roof: every course is a thin strip on top of the one below it
  const run = 103, courses = fine ? 9 : 5, step = run / courses, degrees = 20, length = 1 / Math.cos((degrees * Math.PI) / 180);
  for (const s of [-1, 1]) {
    parts.push({ ...box(0, (s * run) / 2, roofPoint(run / 2, slope, ridge) - 1.2, 244, run * length, 1.8, C.oak), pitch: -s * degrees });
    for (let i = 0; i < courses; i++) {
      const y = (i + 0.5) * step;
      parts.push(box(0, s * y, roofPoint(y, slope, ridge) + 0.9, 249, step * length + 1.6, 1, C.darkGrey, { ...sharp, pitch: -s * (degrees - 2.4) }));
      if (fine) for (let k = 0; k < 15; k++) parts.push(box(-119.5 + k * 16.5 + (i % 2) * 8, s * (y + 0.3), roofPoint(y, slope, ridge) + 1.35, 0.7, step * length * 0.96, 0.7, '#33363a', { ...plastic, ...sharp, pitch: -s * (degrees - 2.4) }));
    }
    // Barge boards at both gables, gutter board at the eaves
    for (const x of [-124, 124]) parts.push(beam(x, s * 104, roofPoint(104, slope, ridge) - 4.4, 0, ridge - 4.4, 2, 11, C.offWhite, { radius: 0.4 }));
  }
  parts.push(rbox(0, 0, ridge + 1.6, 249, 12, 1.6, C.darkGrey, 0.7));
  return parts;
}

function toolShed(fine: boolean): ModelPart[] {
  const wall = '#6f7c72', rib = '#66726a', trim = '#5d6860', panel = '#77857a';
  const slope = Math.tan((10 * Math.PI) / 180), ridge = 195, eave = roofPoint(60, slope, ridge);
  const parts: ModelPart[] = [
    box(0, 0, 0, 210, 130, 4, C.concrete),
    box(0, 0, 4, 200, 120, eave - 5, wall, { ...steel, ...sharp }),
    ...[-1, 1].map((s) => gable(s * 99, 2, [[-60, eave - 3], [60, eave - 3], [60, eave - 1], [0, ridge - 1], [-60, eave - 1]], wall, steel)),
  ];
  const pitch = fine ? 9 : 18;
  // Trapezoid ribs all around
  for (let x = -90; x <= 90; x += pitch) {
    parts.push(box(x, -60.6, 8, 3.4, 1.4, eave - 12, rib, { ...steel, ...sharp }));
    if (Math.abs(x) > 52) parts.push(box(x, 60.6, 8, 3.4, 1.4, eave - 12, rib, { ...steel, ...sharp }));
  }
  for (let y = -54; y <= 54; y += pitch) for (const s of [-1, 1]) parts.push(box(s * 100.6, y, 8, 1.4, 3.4, roofPoint(y, slope, ridge) - 12, rib, { ...steel, ...sharp }));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) parts.push(box(sx * 99.4, sy * 59.4, 4, 5, 5, eave - 6, trim, { ...steel, ...sharp }));
  // Two sliding doors in rails, each with a frame, beads and a recessed grip
  for (const s of [-1, 1]) {
    const x = s * 25.6, y = s > 0 ? 63.4 : 62;
    parts.push(rbox(x, y, 7, 51, 1.4, 166, panel, 0.4, steel));
    for (const dx of [-23.6, 23.6]) parts.push(rbox(x + dx, y + 0.7, 7, 3.4, 1.2, 166, trim, 0.4, steel));
    for (const z of [7, 58, 114, 169.4]) parts.push(rbox(x, y + 0.7, z, 50, 1.2, 3.6, trim, 0.4, steel));
    parts.push(rbox(s * 6.4, y + 1, 90, 3.6, 1.2, 16, C.blackMetal, 0.6), rbox(s * 6.4, y + 2, 92, 1.8, 1.6, 12, C.chrome, 0.7));
  }
  parts.push(rbox(0, 62.4, 173, 200, 5, 5, trim, 0.6, steel), rbox(0, 62.4, 4, 110, 5, 2.6, GALVANIZED, 0.4, steel), rbox(1, 65.4, 84, 5, 1.6, 4, C.brass, 0.6));
  // Two rows of vents in the gables
  if (fine) for (const s of [-1, 1]) for (let i = 0; i < 4; i++) parts.push(box(s * 100.8, 0, 170 + i * 3, 1.8, 18, 1, '#2f3532', { ...plastic, ...sharp }));
  for (const s of [-1, 1]) {
    const at = (y: number) => roofPoint(y, slope, ridge);
    parts.push(box(0, s * 32.6, at(32.6) + 0.2, 209, 66, 1.4, trim, { ...steel, ...sharp, pitch: -s * 10 }));
    for (let x = -96; x <= 96; x += fine ? 16 : 32) parts.push(box(x, s * 32.6, at(32.6) + 1.4, 4, 66, 1.8, trim, { ...steel, ...sharp, pitch: -s * 10 }));
    for (const x of [-104, 104]) parts.push(beam(x, s * 65, at(65) - 1.6, 0, ridge - 1.6, 1.6, 6, rib, { ...steel, ...sharp }));
    parts.push(rbox(0, s * 64.6, at(65) - 3.4, 210, 1.6, 4.4, rib, 0.4, steel));
  }
  parts.push(rbox(0, 0, ridge + 1.2, 209, 13, 2.2, trim, 0.8, steel));
  return parts;
}

function modernHouse(fine: boolean): ModelPart[] {
  const wood = '#5b4a3b', dark = '#4f4033', front = 80;
  const parts: ModelPart[] = [
    box(0, 0, 0, 398, 298, 8, C.concrete),
    box(0, -30, 8, 376, 216, 229, dark, { finish: 'paint', ...sharp }),
    // Terrace of boards with narrow gaps
    ...Array.from({ length: 5 }, (_, i) => rbox(0, 86.6 + i * 13.4, 8, 398, 12.6, 4, '#8b6b4c', 0.5, { finish: 'wood' })),
  ];
  // Rhombus cladding: upright battens with dark gaps, open around door and windows
  const step = fine ? 8.6 : 17.2, w = step - 1.6;
  const batten = (x: number, z: number, h: number): Part => box(x, front + 0.3, z, w, 4, h, wood, { finish: 'wood', ...sharp });
  for (let x = -186 + step / 2; x < 186; x += step) {
    const door = x > -133 && x < 13, window = x > 64 && x < 156;
    if (door) parts.push(batten(x, 220, 17));
    else if (window) parts.push(batten(x, 12, 104), batten(x, 204, 33));
    else parts.push(batten(x, 12, 225));
    parts.push(box(x, -140.3, 12, w, 4, 225, wood, { finish: 'wood', ...sharp }));
  }
  for (let y = -136 + step / 2; y < 78; y += step) for (const s of [-1, 1]) parts.push(box(s * 190, y, 12, 4, w, 225, wood, { finish: 'wood', ...sharp }));
  // Sliding glass door: two leaves in different tracks, slim frames, threshold and bar handle
  parts.push(box(-60, front - 0.6, 12, 144, 2, 207, '#14181b', { finish: 'plastic', ...sharp }), rbox(-60, front + 3, 11.6, 148, 7, 2, ALU, 0.4, steel));
  for (const s of [-1, 1]) {
    const x = -60 + s * 35.6, y = front + (s > 0 ? 2.6 : 1);
    parts.push(box(x, y, 16, 68, 0.6, 200, C.darkGlass, sharp));
    for (const dx of [-34, 34]) parts.push(rbox(x + dx, y + 0.4, 13, 4.4, 2.6, 206, C.blackMetal, 0.4));
    for (const z of [13, 214]) parts.push(rbox(x, y + 0.4, z, 72, 2.6, 5, C.blackMetal, 0.4));
  }
  parts.push(rbox(-26, front + 5.4, 96, 1.8, 2, 34, C.metal, 0.7));
  for (const s of [-1, 1]) parts.push(rbox(-60 + s * 73, front + 1.6, 12, 4, 7, 210, C.blackMetal, 0.4));
  parts.push(rbox(-60, front + 1.6, 217.6, 150, 7, 4, C.blackMetal, 0.4));
  // Wide window
  parts.push(box(110, front - 0.2, 118, 90, 2, 86, '#14181b', { finish: 'plastic', ...sharp }), box(110, front + 1.4, 120, 86, 0.6, 82, C.darkGlass, sharp), box(110, front + 2, 118, 2.6, 2.4, 86, C.blackMetal, sharp));
  for (const s of [-1, 1]) parts.push(rbox(110 + s * 44, front + 1.6, 116, 4, 7, 90, C.blackMetal, 0.4));
  for (const z of [115, 203]) parts.push(rbox(110, front + 1.6, z, 92, 7, 4, C.blackMetal, 0.4));
  // Flat roof: soffit boards, spots, deep fascia with a metal edge, gravel inside
  parts.push(
    box(0, 0, 236, 394, 294, 2, '#8b6b4c', { finish: 'wood', ...sharp }), box(0, 0, 238, 392, 292, 9, C.darkGrey, sharp),
    ...[-1, 1].flatMap((s) => [
      rbox(0, s * 148.4, 234, 400, 3.2, 16, C.darkGrey, 0.5), rbox(s * 198.4, 0, 234, 3.2, 293.6, 16, C.darkGrey, 0.5),
      rbox(s * 193, 142, 12, 10, 10, 224, dark, 0.8, { finish: 'wood' }), rbox(s * 193, 142, 11.6, 13, 13, 2, C.blackMetal, 0.4),
    ]),
    box(0, 0, 246.6, 390, 290, 1, '#77746e', { finish: 'paint', zone: 'fixed', ...sharp }),
    ...[-130, -45, 45, 130].map((x) => cyl(x, 116, 235.4, 8, 8, 0.8, C.offWhite)),
  );
  // Rain pipe at the rear corner, house lamp beside the door
  parts.push(cyl(186, -146, 4, 6, 6, 232, ALU, steel), rbox(38, front + 5, 158, 8, 6, 20, C.blackMetal, 0.8), rbox(38, front + 8.2, 160, 5, 0.6, 16, C.offWhite, 0.25));
  return parts;
}

export function gardenHouse(id: string, parts: readonly Part[], fine: boolean): ModelPart[] | undefined {
  switch (id) {
    case 'carport-single': return carport(parts, 320, 520, fine);
    case 'carport-double': return carport(parts, 600, 520, fine);
    case 'garden-shed': return gardenShed(fine);
    case 'tool-shed': return toolShed(fine);
    case 'garden-house-modern': return modernHouse(fine);
  }
  return;
}
