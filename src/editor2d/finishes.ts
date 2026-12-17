import type { CeilingCove, DesignEntry, LedChannel, LedSetting, PlacedObject, SavedDesign } from '../model/types';
import { editFloor, updateObjects } from '../model/commands';
import { channelsFor, defaultLed, readCove, readIndirect } from '../catalog/accents';
import { captureDesign, matchDesigns } from '../catalog/designLibrary';
import { activeFloor, type EditorServices } from './actions';

export function changeLibrary(
  s: EditorServices,
  name: string,
  objects?: readonly PlacedObject[],
  original?: string,
  remove = false,
) {
  const before = s.project.project.designs;
  const list = [...(before ?? [])];
  const clean = name.trim().slice(0, 55);
  const index = list.findIndex((e) => e.name === original);
  if (!clean || (!objects && index < 0) || objects?.length === 0) return false;
  if ((objects || clean !== original) && list.some((e, i) => e.name === clean && i !== index)) return false;
  if (objects) list.push({ name: clean, entries: captureDesign(objects) });
  else if (!remove) list[index] = { ...list[index]!, name: clean };
  else list.splice(index, 1);
  const after: SavedDesign[] | undefined = list.length ? list : undefined;
  s.project.execute({
    label: objects ? 'Design speichern' : remove ? 'Design entfernen' : 'Design umbenennen',
    apply: (p) => ({ ...p, designs: after }),
    revert: (p) => ({ ...p, designs: before }),
  });
  return true;
}
export function applyCaptured(s: EditorServices, objects: readonly PlacedObject[], entries: readonly DesignEntry[]) {
  const changes = matchDesigns(entries, objects);
  if (changes.size) s.project.execute(updateObjects(activeFloor(s), changes, 'Design übertragen'));
  return changes.size;
}

export function changeLeds(
  s: EditorServices,
  objects: readonly PlacedObject[],
  channel: LedChannel,
  patch: Partial<LedSetting> | null,
  mergeKey?: string,
) {
  const changes = new Map<string, Partial<PlacedObject>>();
  for (const o of objects) {
    if (!channelsFor(o.catalogId).includes(channel)) continue;
    const indirect = readIndirect(o.catalogId, {
      ...o.indirect,
      [channel]: patch ? { ...(o.indirect?.[channel] ?? defaultLed), ...patch } : undefined,
    });
    if (JSON.stringify(indirect) !== JSON.stringify(o.indirect)) changes.set(o.id, { indirect });
  }
  if (changes.size) s.project.execute(updateObjects(activeFloor(s), changes, 'Indirektes Licht ändern'), { mergeKey });
}

export function changeCove(s: EditorServices, id: string, setting?: CeilingCove, mergeKey?: string) {
  const floor = activeFloor(s);
  const rooms = floor.rooms.map((r) => (r.id === id ? { ...r, cove: readCove(setting) } : r));
  s.project.execute(editFloor(floor, 'Lichtvoute ändern', { rooms }), { mergeKey });
}
