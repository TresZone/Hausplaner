import { toilet } from './sanitary';
import { inRealSize } from './outside';
import { renewed } from './renewed';
import { accentCushion } from './upholstery';
import { botanical } from './botanicals';
import { joinery } from './joinery';
import { sampleFor } from '../catalog/design';
import { C, box, cyl, disc, rbox } from '../catalog/parts';
import type { CatalogItem, Part } from '../catalog/types';
import { seating, type ModelPart } from './seating';
import { fittings } from './fittings';
import { flatScreen } from './fixtures';
import { splitLeaf } from './organic';
import { curtain, hangingCloth } from './textiles';
import { pipe, seatPad, sheet } from './profiles';

// Keep the cabinet sides at the worktop and leave the full basin exposed.
// Positions come from the body, including offsets in a complete kitchen run.
function sinkBody(p: Part): Part[] {
  const { x, y, z, w, d, h, color } = p;
  const depth = 18;
  return [
    { ...p, h: h - depth },
    ...[-1, 1].flatMap((s) => [
      box(x + s * (w / 2 - 1), y, z + h - depth, 2, d, depth, color),
      box(x, y + s * (d / 2 - 1), z + h - depth, w - 4, 2, depth, color),
    ]),
  ];
}

function wardrobe(p: Part, fine: boolean): ModelPart[] | undefined {
  if (p.finish !== 'fabric') return;
  if (!p.radius) {
    const { x, y, z, h, w, d } = p;
    const shirt = { ...p, h: h * 0.93 };
    const depth = Math.max(w, d);
    const hook = (f: number, level: number): [number, number, number] => [
      x + (w > d ? depth * f : 0),
      y + (d > w ? depth * f : 0),
      z + level * h,
    ];
    const hanger = [hook(0, 0.91), hook(0, 0.966), hook(-0.036, 0.994), hook(0, 1.022), hook(0.037, 1.013), hook(0.04, 0.994)];
    return [
      { ...shirt, mesh: () => hangingCloth(shirt, fine, false) },
      { ...p, color: C.chrome, finish: 'chrome', mesh: () => pipe(hanger, 0.21, false) },
    ];
  }
  const layers = fine ? 3 : 2;
  return Array.from({ length: layers }, (_, i) => {
    const layer = {
      ...p,
      x: p.x + 0.27 * Math.sin(i + p.y),
      z: p.z + (i * p.h) / layers,
      h: p.h / layers - 0.1,
      w: p.w * (1 - i * 0.03),
      d: p.d - i * 0.3,
    };
    return { ...layer, mesh: () => seatPad(layer, false, false, false) };
  });
}

// Shallow recess behind a door so the joint stays visible in indirect light.
// A thin strip only, set back from the radius of the front.
function fronts(p: Part): Part[] | undefined {
  const { x, y, z, w, d, h } = p;
  if (p.shape !== 'box' || p.pitch || p.rotation || d !== 2 || w < 14 || h < 8 || p.radius) return;
  if (![C.white, C.offWhite, C.oak, C.walnut, C.lightWood].some((c) => c === p.color)) return;
  return [{ ...p, radius: 0.29 }, box(x, y - 0.8, z - 0.28, w + 0.46, 0.17, h + 0.56, '#494039', { sharp: true })];
}

function details(id: string, p: Part, fine: boolean, side: number): ModelPart[] | undefined {
  const { x, y, z, w, d, h } = p;
  if (id === 'curtain' && p.shape === 'cylinder') {
    if (x !== 0) return [];
    return [
      { ...p, w: 148, d: 10, mesh: () => curtain(fine) },
      ...Array.from({ length: 10 }, (_, i) => box((i - 4.5) * 16.35, -3, 243.5, 2.1, 1.8, 3.8, C.blackMetal)),
    ];
  }
  if (id === 'plant-monstera') {
    if (p.color === C.leafDark && p.shape === 'cylinder') return [];
    if (p.shape === 'sphere')
      return [
        { ...p, mesh: () => splitLeaf(p, fine) },
        {
          ...p,
          mesh: () =>
            pipe(
              [
                [x * 0.08, y * 0.08, 35],
                [x * 0.16, y * 0.16, z * 0.7 + 11],
                [x * 0.32, y * 0.32, z + 6],
                [x * 0.51, y * 0.51, z + 12],
              ],
              0.56,
              false,
            ),
        },
      ];
  }
  if (id === 'tv-board' && p.color === C.walnut && d === 2 && x === 0) {
    const count = fine ? 28 : 16;
    return [
      { ...p, color: C.darkWood },
      ...Array.from({ length: count }, (_, i) =>
        box(x + w * ((i + 0.5) / count - 0.5), y + 1.32, z, (w * 0.65) / count, 0.75, h, C.walnut, { sharp: true }),
      ),
    ];
  }
  if (id === 'tv-board') {
    if (p.color === C.screen) return [];
    if (w === 122) return flatScreen(y, z, w, h);
    // Sound bar: cloth front between closed ends, buttons on top
    if (w === 90) return [
      p, rbox(x, y + d / 2 - 0.5, z + 0.9, w - 5, 1.4, h - 1.9, '#3a3e43', 0.6, { finish: 'fabric', zone: 'fixed' }),
      ...[-3, -1, 1, 3].map((dx) => cyl(x + dx * 1.2, y, z + h - 0.02, 1.3, 1.3, 0.12, C.darkGrey, { zone: 'fixed' })),
    ];
  }
  if (id === 'laptop' && p.color === C.black) {
    const keys: Part[] = [p, rbox(0, 8.6, 1.5, 11, 5, 0.06, C.grey, 0.02)];
    if (fine)
      for (let row = 0; row < 5; row++)
        for (let col = 0; col < 14; col++) {
          if (row === 4 && col >= 4 && col <= 9) continue;
          keys.push(box((col - 6.5) * 1.98, y + (row - 2) * 1.92, z + h, 1.72, 1.66, 0.14, C.darkGrey, { sharp: true }));
        }
    keys.push(box(0, y + 3.84, z + h, 11.4, 1.66, 0.14, C.darkGrey));
    return keys;
  }
  if (id === 'laptop' && p.pitch) {
    // Glass over the whole lid, the picture of a hilly landscape and a task bar on it
    const angle = (p.pitch * Math.PI) / 180;
    const onLid = (across: number, up: number, off: number, width: number, height: number, thick: number, color: string): Part =>
      box(x + across, y + off * Math.cos(angle) - up * Math.sin(angle), z + h / 2 + off * Math.sin(angle) + up * Math.cos(angle) - height / 2,
        width, thick, height, color, { pitch: p.pitch, sharp: true, finish: 'screen', zone: 'fixed' });
    const steps = fine ? 40 : 16;
    const hills: ModelPart = { ...onLid(0, -6, 0.52, 31.6, 6, 0.03, '#2c5a55'), mesh: () => sheet(steps, 1, (u, v) => {
      const up = -8.75 + v * (4.6 + 2.2 * Math.sin(u * 7 + 1) + 1.1 * Math.sin(u * 15)), off = 0.62;
      return [x + (u - 0.5) * 31.6, y + off * Math.cos(angle) - up * Math.sin(angle), z + h / 2 + off * Math.sin(angle) + up * Math.cos(angle)];
    }, [x, y - 100, z]) };
    return [
      p, onLid(0, 0, 0.36, 33.2, 20.2, 0.16, '#0d0f12'), onLid(0, 0.35, 0.48, 31.6, 18.2, 0.06, '#5f8fb4'), onLid(0, -3.4, 0.54, 31.6, 7, 0.04, '#b9a08e'),
      hills, onLid(0, -8.2, 0.67, 31.6, 1.1, 0.03, '#1c242b'), ...[-3, -1.5, 0, 1.5, 3].map((dx) => onLid(dx, -8.2, 0.72, 0.7, 0.6, 0.02, C.offWhite)),
      onLid(0, 9.75, 0.48, 0.35, 0.35, 0.02, '#39424a'),
    ];
  }
  if (id === 'office-shelf' && p.finish === 'plastic' && d === 28)
    return [
      p,
      box(x, y + 14.04, z + 10, w - 0.75, 0.12, 16, C.offWhite),
      disc(x, y + 14.16, z + 5, 2.96, 0.3, C.metal),
      disc(x, y + 14.33, z + 5, 2.1, 0.08, C.black),
    ];
  if ((id === 'desk' || id === 'standing-desk') && p.shape === 'box' && w > 130) {
    return [
      ...(seating(id, p, fine, side) ?? [p]),
      cyl(side * 0.33 * w, y - 0.34 * d, z + h, 6, 6, 0.12, C.darkGrey),
      cyl(side * 0.33 * w, y - 0.34 * d, z + h + 0.11, 4.7, 4.7, 0.06, C.blackMetal),
    ];
  }
  if (id === 'bath-ladder' || id === 'towel-radiator') {
    if (p.h > 20 && (p.color === C.towel || p.color === C.towelBlue)) {
      const extra =
        id === 'bath-ladder' ? [rbox(x, 0, z + h - 2, w, 7, 2.2, p.color, 1), rbox(x, -2.8, z + h - 20, w, 1.8, 20, p.color, 0.85)] : [];
      return [{ ...p, mesh: () => hangingCloth(p, fine, true) }, ...extra];
    }
  }
  if (id === 'arc-lamp' && p.shape === 'cylinder' && p.pitch) {
    if (z > 10) return [];
    return [
      {
        ...p,
        mesh: () =>
          pipe(
            Array.from({ length: 10 }, (_, i) => {
              const a = (i * Math.PI) / 18;
              return [0, 60 - 135 * Math.cos(a), 8 + 192 * Math.sin(a)] as const;
            }),
            1.2,
            fine,
          ),
      },
    ];
  }
  if (id.startsWith('wardrobe-open')) return wardrobe(p, fine);
  if ((id === 'kitchen-sink' || id === 'kitchen-row') && w === 80 && d > 50 && Math.abs(h - 76) < 0.01 && Math.abs(z - 10) < 0.01)
    return sinkBody(p);
  if (id === 'sideboard' || id === 'dresser' || id === 'nightstand' || id === 'wardrobe' || id === 'tv-board') return fronts(p);
}

// Build details only in templates. Never append meshes to the project or the plan.
export function modelParts(item: CatalogItem, parts: readonly Part[], fine: boolean): readonly ModelPart[] {
  const side = item.id.includes('|mirrored') ? -1 : 1;
  const id = item.id.split(/[|+@]/)[0]!;
  if (id === 'toilet-wall' || id === 'toilet') return toilet(id === 'toilet-wall', fine);
  const customItem = inRealSize(item,parts,(real) => renewed(id,real,fine,side < 0,!!sampleFor(item.design,'body',item))) ?? botanical(id,parts,fine) ?? joinery(id,parts,fine,!!item.design?.style);
  if (customItem) return customItem;
  if (id === 'boxspring-bed' || id === 'double-bed') {
    // Keep the existing runner, quilt and tailored sleeping pillows.
    // The two front cushions sit partly in the quilt; use the same height
    // reference for both the standard and raised bed.
    const base = parts.find(p => p.shape === 'cushion' && p.color === C.pillow);
    if (base && !parts.some(p => p.shape === 'cushion' && p.color !== C.pillow)) {
      const cushions = [-1,1].map(sign => accentCushion({
        ...base, x:sign*30, y:base.y+25, z:base.z+1, w:55, h:34, d:19,
        pitch:19, rotation:-sign*5, color:sign>0 ? C.linen : C.fabricGreen,
      },fine,sign>0));
      return [...parts,...cushions];
    }
  }
  // When a run is levelled, the catalog part positions have already been
  // scaled. Generate fittings in their native frame then scale once as a unit.
  const anchor =
    item.id.includes('+join:') && (id === 'kitchen-sink' || id === 'kitchen-row')
      ? parts.find((p) => p.shape === 'prism' && p.w === 50 && p.d === 44)
      : undefined;
  const factor = anchor ? anchor.h / 20.4 : 1;
  return parts.flatMap((original): ModelPart[] => {
    const p = factor === 1 ? original : { ...original, z: original.z / factor, h: original.h / factor };
    const custom = details(id, p, fine, side) ?? fittings(id, p, fine, side) ?? seating(id, p, fine, side);
    if (custom)
      return factor === 1
        ? custom
        : custom.map((piece) => {
            const mesh = piece.mesh;
            return { ...piece, z: piece.z * factor, h: piece.h * factor, mesh: mesh ? () => mesh().scale(1, factor, 1) : undefined };
          });
    if (item.category === 'kitchen' || item.category === 'bath') return fronts(original) ?? [original];
    return [original];
  });
}
