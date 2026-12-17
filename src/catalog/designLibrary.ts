import { findCatalogItem } from './catalog';
import { availableZones, readDesign } from './design';
import type { DesignEntry, PlacedObject, SavedDesign } from '../model/types';

export function captureDesign(objects: readonly PlacedObject[]): DesignEntry[] {
  return objects.map(({ catalogId, design }) => (design ? { catalogId, design } : { catalogId }));
}

export function readLibrary(data: unknown): SavedDesign[] | undefined {
  if (!Array.isArray(data)) return;
  const list: SavedDesign[] = [];
  for (const entry of data) {
    if (typeof entry?.name !== 'string' || !Array.isArray(entry.entries)) continue;
    const name = entry.name.trim().slice(0, 55);
    if (!name || list.some((s) => s.name === name)) continue;
    const entries: DesignEntry[] = [];
    for (const row of entry.entries) {
      if (typeof row?.catalogId !== 'string') continue;
      const item = findCatalogItem(row.catalogId);
      if (!availableZones(item).length) continue;
      const design = readDesign(item, row.design);
      entries.push(design ? { catalogId: item.id, design } : { catalogId: item.id });
    }
    if (entries.length) list.push({ name, entries });
  }
  return list.length ? list : undefined;
}

// Repeated chairs/cupboards retain their individual finishes in selection order.
// Across types transfer compatible surfaces only. An incompatible clipboard
// must never silently reset a styled object.
export function matchDesigns(entries: readonly DesignEntry[], objects: readonly PlacedObject[]) {
  const changes = new Map<string, Pick<PlacedObject, 'design'>>();
  const groups = new Map<string, DesignEntry[]>();
  const offsets = new Map<string, number>();
  for (const entry of entries) {
    const same = groups.get(entry.catalogId) ?? [];
    same.push(entry);
    groups.set(entry.catalogId, same);
  }
  for (const obj of objects) {
    const item = findCatalogItem(obj.catalogId);
    if (!availableZones(item).length) continue;
    const same = groups.get(item.id);
    const offset = offsets.get(item.id) ?? 0;
    offsets.set(item.id, offset + 1);
    const row = same?.[offset % same.length] ?? (entries.length === 1 ? entries[0] : undefined);
    if (!row) continue;
    const raw = row.design;
    const design = readDesign(
      item,
      same || !raw ? raw : { ...raw, body: raw.body ?? raw.upper, upper: raw.upper ?? raw.body },
    );
    if (!same && (!raw || !design)) continue;
    if (JSON.stringify(design) !== JSON.stringify(obj.design)) changes.set(obj.id, { design });
  }
  return changes;
}
