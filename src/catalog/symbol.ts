import { detailParts } from './detailParts';
import { designPart } from './design';
import type { CatalogItem, Part } from './types';

/**
 * Parts as they appear in the top view: lower parts first, so higher parts (table tops, pillows)
 * are drawn on top of what they cover. Used by the plan and by the catalog thumbnails.
 */
export function planParts(item: CatalogItem): Part[] {
  const details = item.design ? detailParts(item, item.parts) : null;
  const parts = details ? [...details.raw, ...details.extra].map((p) => designPart(item, p)) : item.parts;
  return parts.filter((part) => !part.hideInPlan).sort((a, b) => a.z + a.h - (b.z + b.h));
}

/** Mixes two hex colors (t = 0 → a, t = 1 → b). */
export function mixColor(a: string, b: string, t: number): string {
  const parse = (hex: string) => {
    const value = hex.replace('#', '');
    const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value.slice(0, 6);
    const n = Number.parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
  };
  const ca = parse(a);
  const cb = parse(b);
  const channel = (i: 0 | 1 | 2) => Math.round(ca[i] + (cb[i] - ca[i]) * t);
  return `#${[channel(0), channel(1), channel(2)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
