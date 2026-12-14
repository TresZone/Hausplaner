import { box, C, cyl, disc, lathe } from '../catalog/parts';
import type { CatalogItem, Part } from '../catalog/types';

// Millimetre details belong to the visit mesh only. Use the existing fronts
// as anchors so mirrored kitchens and joined units keep their dimensions.
const enamel = '#11161b';
const panel = '#080c10';
export const indicator = '#b4eaff';
const glass = { finish: 'screen' } as const;

function display(p: Part, oven = false): Part[] {
  const x = p.x,
    y = p.y + p.d / 2 + 0.033,
    z = p.z + p.h / 2;
  const lines: Part[] = [];
  const segment = (dx: number, dz: number, w: number, h: number) =>
    lines.push(box(x + dx, y, z + dz - h / 2, w, 0.05, h, indicator, { sharp: true }));
  // Small seven-segment temperature readout.
  if (!oven) segment(-1.75, 0, 1.05, 0.14);
  const numbers = oven
    ? ([
        [-1.95, 'bc'],
        [-0.38, 'abcdefg'],
        [1.21, 'abcdef'],
      ] as const)
    : ([
        [-0.35, 'bc'],
        [1.26, 'abcdefg'],
      ] as const);
  for (const [dx, digits] of numbers) {
    for (const [i, d] of ['a', 'g', 'd'].entries()) if (digits.includes(d)) segment(dx, 1.04 - i * 1.04, 1, 0.14);
    for (const [i, d] of ['f', 'b', 'e', 'c'].entries())
      if (digits.includes(d)) segment(dx + (i % 2 ? 0.54 : -0.54), i < 2 ? 0.52 : -0.52, 0.14, 0.86);
  }
  lines.push(disc(x + 2.55, y, z + 0.92, 0.41, 0.05, indicator));
  return lines;
}

function oven(p: Part): Part[] {
  const x = p.x,
    y = p.y + p.d / 2,
    z = p.z;
  const parts: Part[] = [
    box(x, y - 0.22, z - 0.9, p.w + 1.8, 0.46, p.h + 1.8, panel, glass),
    box(x, y + 0.05, z, p.w, 0.12, p.h, '#202832', glass),
  ];
  for (const h of [0.22, 0.47, 0.72]) {
    parts.push(box(x, y + 0.14, z + p.h * h, p.w - 2, 0.06, 0.22, '#434950', glass));
    for (const sign of [-1, 1])
      parts.push(box(x + sign * (p.w / 2 - 2.4), y + 0.14, z + p.h * h + 0.25, 2.4, 0.06, 0.42, '#565e66', glass));
  }
  return parts;
}

export function visitParts(item: CatalogItem): readonly Part[] {
  const id = item.id.split(/[+|]/)[0]!;
  if (id === 'pendant-lamp') {
    return [
      ...item.parts.filter((p) => p.shape !== 'lathe'),
      // Hollow rolled lip, cable ferrule and ceiling rose
      lathe(0, 0, 5, 40, 40, 27, C.blackMetal, [
        [0.5, 0],
        [0.5, 0.04],
        [0.48, 0.12],
        [0.36, 0.42],
        [0.17, 0.82],
        [0.12, 0.97],
        [0.1, 1],
        [0, 1],
        [0, 0.94],
        [0.103, 0.94],
        [0.15, 0.8],
        [0.34, 0.4],
        [0.46, 0.1],
        [0.48, 0],
        [0.5, 0],
      ]),
      cyl(0, 0, 32, 5, 5, 4, C.brass),
      cyl(0, 0, 87, 12, 12, 3, C.blackMetal),
      lathe(0, 0, 4.9, 40, 40, 0.65, C.brass, [
        [0.475, 0],
        [0.5, 0],
        [0.5, 1],
        [0.475, 1],
        [0.475, 0],
      ]),
    ];
  }
  if (!['stove', 'fridge', 'kitchen-row', 'range-hood', 'tall-oven', 'fridge-side-by-side'].includes(id)) return item.parts;
  const out: Part[] = [];
  for (const p of item.parts) {
    const { x, y, z, w, d, h } = p;
    const front = y + d / 2;
    if (p.color === C.darkGlass) {
      if (id === 'fridge-side-by-side') out.push({ ...p, ...glass });
      else out.push(...oven(p));
      continue;
    }
    if (p.color === C.metal && w === 59 && d === 1) {
      out.push({ ...p, color: enamel, ...glass });
      for (const sign of [-1, 1]) out.push(box(x + sign * 29.12, front, z, 0.58, 0.21, h, C.metal));
      for (let i = 0; i < 3; i++) out.push(box(x, front + 0.04, z + h - 1 - i * 0.52, 54, 0.12, 0.24, '#353a3f'));
      continue;
    }
    out.push(p);
    if (p.color === C.fridgeDoor) {
      out.push(box(x, y - d / 2, z - 0.38, w - 0.4, 0.44, h + 0.76, C.blackMetal));
    }
    if (p.color === C.screen) {
      if (w > h) out.push(...display(p));
      else {
        for (const offset of [-4, 0, 4]) out.push(disc(x, front + 0.06, z + 6 + offset, 2.28, 0.14, C.darkGrey));
        out.push(box(x, front + 0.05, z + 14, w * 0.64, 0.1, 0.24, indicator));
      }
    }
    if (p.color === C.metal && w === 60 && d === 48) {
      out.push(box(x, front, z + 2, 57, 0.16, 3, enamel, glass));
      for (let n = 0; n < 5; n++) out.push(disc(x + 10 + 3 * n, front + 0.13, z + 3.5, 1.28, 0.2, C.chrome));
      for (let n = 0; n < 14; n++) out.push(box(x, y - 17 + n * 1.4, z, 50, 0.72, 0.16, C.darkGrey));
    }
    if (p.color === C.blackMetal && w === 59 && h === 9) {
      const control = box(x, front + 0.08, z + 2, 9, 0.2, 5, panel, glass);
      out.push(control, ...display(control, true));
    }
  }
  return out;
}
