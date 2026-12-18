import type { CatalogItem, Part, Finish } from '../catalog/types';
import { detailParts } from '../catalog/detailParts';
import { catalogBase } from '../catalog/design';
import { C, rbox } from '../catalog/parts';
import { localToPlan } from '../catalog/placement';
import type { Floor, PlacedObject } from '../model/types';
import { seatPad } from './profiles';
import type { MarbleBacks } from './marble';
import type { ModelPart } from './seating';

export function detailModel(
  item: CatalogItem,
  parts: readonly Part[],
  fine: boolean,
  build: (raw: readonly Part[]) => readonly ModelPart[],
): readonly ModelPart[] {
  const d = item.design;
  if (!d) return build(parts);
  const { raw, extra } = detailParts(item, parts);
  const result = build(raw);
  if (!d.padding && !extra.length) return result;
  return [
    ...result.map((p): ModelPart => {
      if (!d.padding || p.shape !== 'box' || p.w < 28 || p.pitch === 20 || p.pitch === 18 || p.pitch === 15) return p;
      const back = (p.z === 43.5 || p.z === 47) && !!p.pitch && p.h >= 30;
      if (!back && !(p.z === 34 && p.h === 13)) return p;
      const cloud = d.padding === 'cloud';
      const pad = { ...p, h: p.h + (cloud ? 3 : 0), z: p.z - (cloud ? 1.5 : 0), d: p.d + (cloud && back ? 3 : 0) };
      return { ...pad, mesh: () => seatPad(pad, back, fine, d.padding === 'tuft', d.padding) };
    }),
    ...extra,
  ];
}

type Span = { start: number; end: number; height: number };
const finishes = {
  glass: ['#92b4ac', 'lacquer'],
  marble: [C.marble, 'stone'],
  oak: [C.oak, 'wood'],
  tile: ['#edeae1', 'ceramic'],
} as const;
// Each rear edge is clipped in its own local frame. Window sills and doors
// split the panel, including the return on mirrored L shaped units.
export function withSplash(item: CatalogItem, o: PlacedObject, floor?: Floor, backs?: MarbleBacks): CatalogItem {
  const kind = o.design?.splash;
  if (!kind) return item;
  const id = catalogBase(item),
    row = id === 'kitchen-row',
    corner = id.startsWith('kitchen-corner');
  const sign = o.mirrored ? -1 : 1;
  const w = item.width,
    d = item.depth,
    base = corner ? item.height : 90;
  const [color, finish] = finishes[kind];
  const panels: Part[] = [];
  const key: number[] = [];
  const draw = (side: boolean, start: number, end: number) => {
    const uScale = side ? o.scale.y : o.scale.x;
    const run: Span[] = [{ start, end, height: 55 / o.scale.z }];
    const xy = (u: number, v: number) => (side ? { x: sign * (-w / 2 + v), y: u } : { x: sign * u, y: -d / 2 + v });
    const origin = localToPlan(o, xy(0, 0)),
      unit = localToPlan(o, xy(1, 0));
    const dx = (unit.x - origin.x) / uScale,
      dy = (unit.y - origin.y) / uScale;
    if (floor)
      for (const opening of floor.openings) {
        const wall = floor.walls.find((a) => a.id === opening.wallId);
        if (!wall) continue;
        const vx = wall.end.x - wall.start.x,
          vy = wall.end.y - wall.start.y,
          len = Math.hypot(vx, vy);
        if (!len || Math.abs(dx * vx + dy * vy) < 0.98 * len) continue;
        const x = wall.start.x + (vx * opening.offset) / len - origin.x,
          y = wall.start.y + (vy * opening.offset) / len - origin.y;
        if (Math.abs(x * dy - y * dx) > wall.thickness / 2 + 10) continue;
        const bottom = o.elevation + base * o.scale.z;
        if (opening.sillHeight + opening.height < bottom) continue;
        const u = x * dx + y * dy,
          lo = (u - opening.width / 2 - 1) / uScale,
          hi = (u + opening.width / 2 + 1) / uScale;
        for (let i = run.length - 1; i >= 0; i--) {
          const r = run[i]!,
            a = Math.max(r.start, lo),
            b = Math.min(r.end, hi),
            height = (opening.sillHeight - bottom - 1) / o.scale.z;
          if (a >= b || height >= r.height) continue;
          run.splice(i, 1, { ...r, end: a }, { start: a, end: b, height }, { ...r, start: b });
        }
      }
    const panel = (
      u: number,
      v: number,
      z: number,
      length: number,
      depth: number,
      height: number,
      tint: string,
      material: Finish,
      r: number,
    ) => {
      const pos = xy(u, v);
      const part = rbox(pos.x, pos.y, z, side ? depth : length, side ? length : depth, height, tint, r, {
        finish: material,
        ...(material === 'glass' ? { opacity: 0.22 } : {}),
        zone: 'fixed',
        hideInPlan: true,
      });
      if (kind === 'marble' && backs) backs.add(o, part, side);
      else panels.push(part);
    };
    for (const span of run) {
      const { height } = span,
        length = span.end - span.start,
        center = (span.start + span.end) / 2;
      if (length < 0.35 || height < 0.35) continue;
      key.push(+side, span.start, span.end, height);
      if (kind !== 'tile') {
        panel(center, 0.74, base, length, 1.36, height, color, finish, 0.12);
        if (kind === 'glass') panel(center, 1.53, base, length, 0.17, height, C.glass, 'glass', 0.04);
        continue;
      }
      panel(center, 0.44, base, length, 0.8, height, '#948d81', 'paint', 0.06);
      const n = Math.max(1, Math.min(14, Math.round((length * uScale) / 20)));
      const pitch = 11 / o.scale.z;
      for (let j = 0; j < 5; j++)
        for (let i = 0; i < n; i++) {
          const a = length / n,
            b = Math.min(pitch, height - j * pitch);
          if (a < 0.3 || b < 0.3) continue;
          panel(span.start + a * (i + 0.5), 1.04, base + j * pitch + 0.1, a - 0.2, 0.52, b - 0.2, color, finish, 0.1);
        }
    }
  };
  draw(false, -w / 2 + (row ? 60 : 0), w / 2);
  if (corner) draw(true, -d / 2 + 1.6, d / 2);
  if (!panels.length) return item;
  return { ...item, id: item.id + '|splash=' + key.join(','), parts: [...item.parts, ...panels] };
}
