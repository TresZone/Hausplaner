import { objectItem } from '../catalog/objectItem';
import { shadeOf } from '../catalog/shades';
import { coveRef, floorSwitchShades, lampRef, objectStripsRef } from '../model/switches';
import type { Floor, IndirectLights, Opening, PlacedObject } from '../model/types';
import { pointInPolygon } from '../utils/geometry';
import { accentLines, mountedLights } from './accentLines';
import { lampPositions } from './furniture';
import { padRoomLight } from './probeBorders';
import type { Field, RoomPart } from './roomLight';
import type { LampStates, ShadeStates } from './switchStates';

/**
 * Light switches and moving shutters change the baked light of the room they belong to (see roomLight.ts). Baking a
 * whole storey takes up to two seconds. Light never passes from one room to the next in this field, so only the rooms
 * that change are baked again, in small steps between the pictures. What a room looked like is remembered: switching
 * back and forth costs nothing the second time.
 */

/** What differs from the plan at the moment. */
export interface LiveHouse {
  readonly lamps: LampStates;
  /** The general setting: lamps are on (dusk, or switched on in the menu). */
  readonly lampsOn: boolean;
  readonly shades: ShadeStates;
}

/** Texels of one room: for each panel four bytes per texel. */
type Patch = readonly Uint8Array[];

type Bake = (floor: Floor, size: number, shadowIds: readonly string[], only: RoomPart) => Generator<void, Field>;

/** Remembered states of rooms. A living room on the finest setting takes about half a megabyte. */
const MEMORY = 40;
/** The light follows a moving shutter in steps of this many percent. */
const SHADE_STEP = 8;

type Part = RoomPart['part'];
const PARTS: readonly Part[] = ['lamps', 'sky'];
/** Channels of a panel (counted from the end: strips, surface) that belong to the lamps; all others to the daylight. */
function lampChannels(panel: number, count: number): readonly boolean[] {
  const levels = (count - 4) / 2;
  if (panel === 0) return [false, true, false, false];
  if (panel === 1) return [false, false, false, true];
  if (panel < 2 + levels) return [true, true, true, true];
  if (panel < 2 + 2 * levels) return [false, true, false, false];
  return panel === count - 2 ? [true, true, true, true] : [true, false, false, true];
}

export const fieldPanels = (field: Field): Uint8Array[] =>
  [field.pixels, field.direction, ...field.direct, ...field.diffuse, field.strips, field.surface];

/**
 * The floor with lamps as bright and shutters as low as they are now. Everything else stays the same object. Without
 * `fires` a stove is dark: by day it only lights the room together with all the other lamps.
 */
export function floorNow(floor: Floor, level: (ref: string) => number, shades?: Pick<ShadeStates, 'apply'>, fires = true): Floor {
  const objects = floor.objects.map((object): PlacedObject => {
    const own = lampRef(object);
    let result = object;
    if (!fires && objectItem(object).light?.fire) result = { ...result, brightness: 0 };
    if (own) {
      const share = level(own);
      if (share !== 1) result = { ...result, brightness: (object.brightness ?? 1) * share };
    }
    const strips = objectStripsRef(object);
    if (object.indirect && strips !== own) {
      const share = level(strips);
      if (share !== 1) {
        const indirect = Object.fromEntries(Object.entries(object.indirect).map(([key, led]) => [key, { ...led, power: led.power * share }])) as IndirectLights;
        result = { ...result, indirect };
      }
    }
    return result;
  });
  const rooms = floor.rooms.map((room) => {
    if (!room.cove) return room;
    const share = level(coveRef(room.id));
    return share === 1 ? room : { ...room, cove: { ...room.cove, power: room.cove.power * share } };
  });
  return { ...floor, objects, rooms, openings: shades ? floor.openings.map((opening) => shades.apply(opening)) : floor.openings };
}

/** Which lamps and shutters light which room: by where they are, exactly as the field is baked. */
function roomSources(floor: Floor): { lamps: string[][]; fires: boolean[]; shades: string[][] } {
  const lamps = floor.rooms.map(() => new Set<string>());
  const fires = floor.rooms.map(() => false);
  const roomAt = (x: number, y: number) => floor.rooms.findIndex((entry) => pointInPolygon({ x, y }, entry.polygon));
  const at = (x: number, y: number, ref: string) => {
    const room = roomAt(x, y);
    if (room >= 0) lamps[room]!.add(ref);
  };
  for (const { objectId, position, fire } of lampPositions(mountedLights(floor).objects, true)) {
    const [x, y] = [position.x * 100, position.z * 100];
    if (!fire) at(x, y, objectId);
    else if (roomAt(x, y) >= 0) fires[roomAt(x, y)] = true;
  }
  for (const { ref, a, b, barrier } of accentLines(floor)) {
    // A little in front of the wall, like stripLight.ts
    for (const t of [0.02, 0.5, 0.98]) at((a.x + (b.x - a.x) * t + barrier.x * 0.08) * 100, (a.z + (b.z - a.z) * t + barrier.z * 0.08) * 100, ref);
  }
  const shades = floor.rooms.map(({ id }) => floorSwitchShades(floor).filter((shade) => shade.roomId === id).map((shade) => shade.id));
  return { lamps: lamps.map((refs) => [...refs]), fires, shades };
}

interface Storey {
  readonly floor: Floor;
  /** As baked for the plan. */
  readonly baked: Field;
  /** As shown; the same as `baked` until something differs. */
  shown: Field;
  readonly sources: ReturnType<typeof roomSources>;
  /** Texels of each room. */
  readonly texels: Int32Array[];
  /** State shown in each room ('' = as in the plan). */
  readonly keys: Readonly<Record<Part, string>>[];
}

interface State {
  readonly key: string;
  /** Known without baking. */
  readonly patch?: () => Patch;
  readonly floor: () => Floor;
  readonly shadowIds: readonly string[];
}

interface Task {
  readonly storey: number;
  readonly room: number;
  readonly part: Part;
  readonly key: string;
  /** The storey as it should look; worked out when it is the task's turn. */
  readonly floor: () => Floor;
  /** Lamps whose direct light comes from real lamps in the scene instead (see lampChoice.ts). */
  readonly shadowIds: readonly string[];
  /** Only remembered for later. */
  readonly ahead?: boolean;
}

const name = (storey: number, room: number, part: Part, key: string): string => `${storey}|${room}|${part}|${key}`;

export class LiveField {
  private storeys: Storey[] = [];
  private readonly memory = new Map<string, Patch>();
  private queue: Task[] = [];
  private job: (Task & { readonly work: Generator<void, Field> }) | null = null;
  private shadowIds: readonly string[] = [];

  /** `write` puts the rows of a storey that changed into the texture. */
  constructor(private readonly bake: Bake, private readonly write: (storey: number, field: Field, firstRow: number, lastRow: number) => void) {}

  prepare(floors: readonly Floor[], fields: readonly Field[], shadowIds: readonly string[]): void {
    this.memory.clear();
    this.queue = [];
    this.job = null;
    this.shadowIds = shadowIds;
    this.storeys = floors.map((floor, i) => {
      const baked = fields[i]!;
      const texels: number[][] = floor.rooms.map(() => []);
      baked.labels.forEach((label, index) => label && texels[label - 1]!.push(index));
      return { floor, baked, shown: baked, sources: roomSources(floor), texels: texels.map((list) => Int32Array.from(list)), keys: floor.rooms.map(() => ({ lamps: '', sky: '' })) };
    });
  }

  /** Same light, other objects for the floors (only the decoration changed). */
  replaceFloors(floors: readonly Floor[]): void {
    this.storeys = this.storeys.map((storey, i) => ({ ...storey, floor: floors[i] ?? storey.floor }));
  }

  get pending(): boolean {
    return this.job !== null || this.queue.length > 0;
  }

  /** Compares every room with how it should look now. Returns true if rooms were changed at once. */
  follow(house: LiveHouse): boolean {
    this.queue = [];
    let written = false;
    this.storeys.forEach((storey, s) => {
      storey.floor.rooms.forEach((_room, r) => {
        const states = { lamps: this.lampState(house, storey, r), sky: this.skyState(house, storey, r) };
        for (const part of PARTS) {
          const { key, patch, floor, shadowIds } = states[part];
          if (key === storey.keys[r]![part]) continue;
          const known = patch?.() ?? this.memory.get(name(s, r, part, key));
          if (known) {
            this.paste(s, r, part, key, known);
            written = true;
          } else this.queue.push({ storey: s, room: r, part, key, floor, shadowIds });
        }
      });
    });
    const { job } = this;
    const wanted = job && this.queue.find((task) => task.storey === job.storey && task.room === job.room && task.part === job.part);
    // A shutter on its way: let the room be finished as it was a moment ago, so its light follows in steps
    if (!wanted || (wanted.key !== job!.key && job!.part === 'lamps')) this.job = null;
    // Pressed while its light was still being prepared: now it counts, so it is shown as soon as it is ready
    else if (wanted.key === job!.key) this.job = { ...job!, ahead: false };
    if (written) this.flush();
    return written;
  }

  /** The state some lamps would have after a press on their switch: baked ahead, so the press itself shows at once. */
  expect(house: LiveHouse): void {
    this.storeys.forEach((storey, s) => {
      storey.floor.rooms.forEach((_room, r) => {
        const { key, patch, floor, shadowIds } = this.lampState(house, storey, r);
        if (this.queue.some((task) => task.storey === s && task.room === r && task.part === 'lamps' && task.key === key)) return;
        if (patch || key === storey.keys[r]!.lamps || this.memory.has(name(s, r, 'lamps', key))) return;
        this.queue.push({ storey: s, room: r, part: 'lamps', key, floor, shadowIds, ahead: true });
      });
    });
  }

  private lampState({ lamps, lampsOn }: LiveHouse, storey: Storey, r: number): State {
    const refs = storey.sources.lamps[r]!;
    const extra = lamps.anyExtra;
    // Lamps are off and none was switched on: the field is not lit by them anyway and can stay as baked
    const levels = new Map(refs.map((ref) => [ref, lampsOn || extra ? lamps.level(ref) : 1]));
    const floor = () => floorNow(storey.floor, (ref) => levels.get(ref) ?? 1, undefined, !extra);
    const values = [...levels.values()];
    if (!extra && values.every((value) => value === 1)) return { key: '', patch: () => this.cut(storey, storey.baked, r), floor, shadowIds: this.shadowIds };
    const dark = values.every((value) => value === 0) && (extra || !storey.sources.fires[r]);
    // By day the real lamps of the scene are off: then all light comes from the field
    const shadowIds = extra ? [] : this.shadowIds;
    return {
      key: dark ? 'off' : JSON.stringify([extra, values]), floor, shadowIds,
      ...(dark ? { patch: () => withoutLamps(this.cut(storey, storey.baked, r)) } : {}),
    };
  }

  private skyState({ shades }: LiveHouse, storey: Storey, r: number): State {
    const positions = new Map(storey.sources.shades[r]!.map((id) => [id, stepped(shades, storey.floor, id)]));
    const values = [...positions.values()];
    const floor = () => floorNow(storey.floor, () => 1, { apply: (opening) => lowerTo(opening, positions.get(opening.id) ?? null) });
    if (values.every((value) => value === null)) return { key: '', patch: () => this.cut(storey, storey.baked, r), floor, shadowIds: [] };
    return { key: JSON.stringify(values), floor, shadowIds: [] };
  }

  /** Bakes changed rooms for at most `budget` milliseconds. Returns true if a room was changed. */
  work(budget: number): boolean {
    const end = performance.now() + budget;
    let written = false;
    while (performance.now() < end) {
      if (!this.job) {
        const next = this.queue.shift();
        if (!next) break;
        this.job = { ...next, work: this.bake(next.floor(), sizeOf(this.storeys[next.storey]!.baked), next.shadowIds, next) };
      }
      const step = this.job.work.next();
      if (!step.done) continue;
      const { storey, room, part, key, ahead } = this.job;
      this.job = null;
      this.queue = this.queue.filter((task) => task.storey !== storey || task.room !== room || task.part !== part || task.key !== key);
      const patch = this.cut(this.storeys[storey]!, step.value, room);
      this.remember(name(storey, room, part, key), patch);
      if (ahead) continue;
      this.paste(storey, room, part, key, patch);
      written = true;
    }
    if (written) this.flush();
    return written;
  }

  /** Everything at once, for a photo. */
  finish(): void {
    while (this.pending) this.work(1000);
  }

  private remember(key: string, patch: Patch): void {
    this.memory.set(key, patch);
    if (this.memory.size > MEMORY) this.memory.delete(this.memory.keys().next().value!);
  }

  private cut(storey: Storey, field: Field, room: number): Patch {
    const texels = storey.texels[room]!;
    return fieldPanels(field).map((panel) => {
      const part = new Uint8Array(texels.length * 4);
      texels.forEach((index, i) => {
        for (let c = 0; c < 4; c++) part[i * 4 + c] = panel[index * 4 + c]!;
      });
      return part;
    });
  }

  private readonly touched = new Map<number, { first: number; last: number }>();

  private paste(s: number, room: number, part: Part, key: string, patch: Patch): void {
    const storey = this.storeys[s]!;
    if (storey.shown === storey.baked) storey.shown = copyField(storey.baked);
    const texels = storey.texels[room]!;
    const size = sizeOf(storey.baked);
    const panels = fieldPanels(storey.shown);
    panels.forEach((panel, k) => {
      const values = patch[k]!;
      lampChannels(k, panels.length).forEach((lamps, c) => {
        if (lamps !== (part === 'lamps')) return;
        for (let i = 0; i < texels.length; i++) panel[texels[i]! * 4 + c] = values[i * 4 + c]!;
      });
    });
    storey.keys[room] = { ...storey.keys[room]!, [part]: key };
    if (!texels.length) return;
    // One more row on each side: the light fades into the reveals of doors (see probeBorders.ts)
    const margin = Math.ceil(size / 12);
    const rows = { first: Math.max(0, Math.floor(texels[0]! / size) - margin), last: Math.min(size - 1, Math.floor(texels[texels.length - 1]! / size) + margin) };
    const known = this.touched.get(s);
    this.touched.set(s, known ? { first: Math.min(known.first, rows.first), last: Math.max(known.last, rows.last) } : rows);
  }

  private flush(): void {
    for (const [s, { first, last }] of this.touched) {
      const { floor, shown, baked } = this.storeys[s]!;
      padRoomLight(floor, sizeOf(baked), baked.area, baked.labels, shown.pixels, shown.direction, [...shown.diffuse, shown.strips]);
      this.write(s, shown, first, last);
    }
    this.touched.clear();
  }
}

const sizeOf = (field: Field): number => Math.sqrt(field.labels.length);

const copyField = (field: Field): Field => ({
  ...field,
  pixels: field.pixels.slice(), direction: field.direction.slice(), surface: field.surface.slice(), strips: field.strips.slice(),
  direct: field.direct.map((panel) => panel.slice()), diffuse: field.diffuse.map((panel) => panel.slice()),
});

/** A room with all its lamps off: known without baking anything. */
function withoutLamps(patch: Patch): Patch {
  const [pixels, direction, ...rest] = patch.map((panel) => panel.slice());
  const levels = (rest.length - 2) / 2;
  const [direct, diffuse] = [rest.slice(0, levels), rest.slice(levels, 2 * levels)];
  const [strips, surface] = [rest[2 * levels]!, rest[2 * levels + 1]!];
  for (let i = 0; i < pixels!.length; i += 4) {
    pixels![i + 1] = 0;
    direction![i + 3] = 128;
    for (const panel of direct) {
      panel[i] = panel[i + 1] = panel[i + 2] = 128;
      panel[i + 3] = 0;
    }
    for (const panel of diffuse) panel[i + 1] = 0;
    surface[i] = surface[i + 3] = 0;
  }
  strips.fill(0);
  return [pixels!, direction!, ...direct, ...diffuse, strips, surface];
}

/** Position of a shutter in the steps the light follows it in; null: as in the plan. */
function stepped(shades: ShadeStates, floor: Floor, id: string): number | null {
  const opening = floor.openings.find((entry) => entry.id === id);
  const stored = opening && shadeOf(opening)?.closed;
  const closed = shades.closed(id);
  if (stored === undefined || closed === stored) return null;
  return closed % 100 === 0 ? closed : Math.round(closed / SHADE_STEP) * SHADE_STEP;
}

const lowerTo = (opening: Opening, closed: number | null): Opening =>
  closed === null || !opening.shade ? opening : { ...opening, shade: { ...opening.shade, closed } };
