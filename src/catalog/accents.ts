import type { CeilingCove, IndirectLights, LedChannel, LedSetting, PlacedObject } from '../model/types';
import { findCatalogItem } from './catalog';
import { isUpper } from './design';

export const lightWhite = { warm: '#ffbc78', neutral: '#fff2dd' };
export const defaultLed: LedSetting = { color: lightWhite.warm, power: 1 };
export const defaultCove: CeilingCove = { ...defaultLed, drop: 13, gap: 16 };
export const channels: Record<LedChannel, string> = {
  task: 'Unterbauleuchte',
  base: 'Sockellicht',
  back: 'Hinterleuchtung',
  step: 'Stufenlicht',
  strip: 'Lichtband',
};
export const lightKeys = Object.keys(channels) as LedChannel[];
export const hoverHeight = 15;
export const floatingBeds = new Set(['double-bed', 'single-bed', 'boxspring-bed']);
export function channelsFor(id: string): LedChannel[] {
  const item = findCatalogItem(id);
  if (item.stair?.hatch) return [];
  if (item.stair || id === 'stair-custom') return ['step'];
  if (id === 'led-cove' || id === 'led-task') return ['strip'];
  const keys: LedChannel[] = [];
  if (isUpper(item) || id === 'kitchen-row') keys.push('task');
  if (
    item.parts.some((p) => p.role === 'plinth') ||
    floatingBeds.has(id) ||
    [
      'stove',
      'kitchen-island-flush',
      'kitchen-wine',
      'sideboard',
      'console-slats',
      'tv-board',
      'nightstand',
      'dresser',
      'bath-tall-cabinet',
      'washbasin',
      'washbasin-double',
      'washbasin-vanity',
      'wardrobe',
      'wardrobe-sliding',
      'bookshelf',
      'file-cabinet',
      'shelves',
      'tall-oven',
    ].includes(id)
  )
    keys.push('base');
  if (
    ['tv-wall', 'tv-board', 'mirror', 'mirror-round', 'mirror-cabinet', 'wall-desk'].includes(id) ||
    item.parts.some((p) => p.finish === 'mirror')
  )
    keys.push('back');
  return keys;
}
export function normalizeLight(value: unknown): LedSetting | undefined {
  if (!value || typeof value !== 'object') return;
  const { color, power } = value as LedSetting;
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color) || !Number.isFinite(power)) return;
  return { color: color.toLowerCase(), power: Math.max(0, Math.min(2, power)) };
}
export function readCove(value: unknown): CeilingCove | undefined {
  const led = normalizeLight(value);
  if (!led) return;
  const { drop, gap } = value as CeilingCove;
  return {
    ...led,
    drop: Number.isFinite(drop) ? Math.max(8, Math.min(35, drop)) : defaultCove.drop,
    gap: Number.isFinite(gap) ? Math.max(8, Math.min(45, gap)) : defaultCove.gap,
  };
}
export function readIndirect(catalogId: string, value: unknown): IndirectLights | undefined {
  if (!value || typeof value !== 'object') return;
  const result: Partial<Record<LedChannel, LedSetting>> = {};
  for (const key of channelsFor(catalogId)) {
    const led = normalizeLight((value as IndirectLights)[key]);
    if (led) result[key] = led;
  }
  return Object.keys(result).length ? result : undefined;
}
export const floating = (o: Pick<PlacedObject, 'catalogId' | 'indirect'>) =>
  !!o.indirect?.base && floatingBeds.has(o.catalogId);
