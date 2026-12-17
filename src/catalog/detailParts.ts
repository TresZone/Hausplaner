import type { CatalogItem, Part } from './types';
import type { FurnitureDesign } from '../model/types';
import { catalogBase, isLeg, isPull, isFront } from './design';
import { C, rbox, cyl, lathe, disc, barHandle } from './parts';

function pull(p: Part, kind: FurnitureDesign['handles']): Part[] {
  if (kind === 'push') return [];
  const { x, y, color } = p,
    z = p.z + p.h / 2,
    vertical = p.h > p.w;
  const length = Math.max(p.w, p.h);
  const extra = { zone: 'trim' as const, pull: true };
  if (kind === 'button')
    return [
      disc(x, y - 0.33, z, 1.5, 1.65, color, extra),
      disc(x, y + 0.61, z, 3.55, 0.78, color, extra),
      disc(x, y + 1, z, 2.78, 0.16, color, extra),
    ];
  const bar = (offset: number, depth: number, thickness: number, len: number, sign: number, bevel: number) => {
    const u = vertical ? 0 : offset,
      v = vertical ? offset : 0;
    const w = vertical ? thickness : len,
      h = vertical ? len : thickness;
    return rbox(x + u, y + sign, z + v - h / 2, w, depth, h, color, bevel, extra);
  };
  if (kind === 'rail') return [bar(0, 1.96, 0.68, length * 1.12, -0.03, 0.14), bar(0, 0.52, 2.8, length * 1.12, 0.74, 0.15)];
  if (kind === 'bridge')
    return [
      bar(0, 0.85, 1.04, length, 0.6, 0.35),
      ...[-1, 1].map((s) => bar(s * (length / 2 - 1.6), 1.58, 1.25, 1.5, -0.3, 0.28)),
    ];
  return [p];
}

function feet(p: Part, kind: FurnitureDesign['legs']): Part[] {
  const { x, y, w, d, h, color } = p;
  if (kind === 'block') return [rbox(x, y, 0, w * 1.13, d * 1.13, h, color, 0.32)];
  if (kind === 'round') return [cyl(x, y, 0, w, d, h, color)];
  const cap = kind === 'brass' ? Math.min(7, h * 0.31) : 0;
  const pole = lathe(x, y, cap, w * 1.14, d * 1.14, h - cap, color, [
    [0, 0],
    [0.22, 0],
    [0.49, 0.97],
    [0.48, 1],
    [0, 1],
  ]);
  if (!cap) return [pole];
  return [
    pole,
    lathe(
      x,
      y,
      0,
      w,
      d,
      cap,
      C.brass,
      [
        [0, 0],
        [0.21, 0],
        [0.26, 0.94],
        [0.26, 1],
        [0, 1],
      ],
      { zone: 'fixed' },
    ),
  ];
}

export function detailParts(item: CatalogItem, parts: readonly Part[]) {
  const d = item.design!;
  const extra: Part[] = [];
  const raw = parts.filter((p) => {
    if (d.handles && isPull(item, p)) {
      extra.push(...pull(p, d.handles));
      return false;
    }
    if (d.legs && isLeg(p)) {
      extra.push(...feet(p, d.legs));
      return false;
    }
    return true;
  });

  if (d.handles && !parts.some((p) => p.pull) && ['kitchen-island-flush', 'tv-board'].includes(catalogBase(item))) {
    for (const p of parts.filter((p) => isFront(item, p) && p.d <= 3)) {
      const handle = barHandle(p.x, p.y + p.d / 2, p.z + p.h - 4, Math.min(p.w * 0.5, 34));
      extra.push(...pull(handle, d.handles));
    }
  }
  return { raw, extra };
}
