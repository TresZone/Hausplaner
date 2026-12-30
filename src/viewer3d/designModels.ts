import * as THREE from 'three';
import { catalogBase, frontProfile, isFront, stairBlocks } from '../catalog/design';
import { C, cyl, lathe, rbox } from '../catalog/parts';
import type { CatalogItem, Part } from '../catalog/types';
import type { FrontProfile, FurnitureStyle } from '../model/types';
import type { ModelPart } from './seating';
import { pipe, seatPad, tableEdge } from './profiles';
import { detailModel } from './furnitureOptions';
import { HOUSE_NUMBER_ID } from '../catalog/items/exterior';
import { numeralModels } from './houseNumber';
import { modelParts } from './modelParts';

// Cabinet panels stay within the catalog envelope. In particular, keep the
// handle sockets, sink openings and the side leaf on mirrored corners.
function leaf(p: Part, profile: FrontProfile, mirrored: boolean, fine: boolean): ModelPart[] {
  const sideways = p.w < p.d;
  const sign = sideways && mirrored ? -1 : 1;
  const w = sideways ? p.d : p.w,
    d = sideways ? p.w : p.d,
    h = p.h;
  const depth = Math.min(d * 0.34, 0.68);
  const piece = (u: number, v: number, z: number, width: number, thickness: number, height: number): ModelPart => ({
    ...p,
    x: p.x + (sideways ? v * sign : u),
    y: p.y + (sideways ? u : v),
    z: p.z + z,
    w: sideways ? thickness : width,
    d: sideways ? width : thickness,
    h: height,
    radius: Math.min(0.24, thickness * 0.34),
    zone: 'body',
  });
  const reveal = piece(0, -d * 0.39, -0.18, w + 0.36, d * 0.08, h + 0.36);
  const gap: ModelPart = { ...reveal, color: '#3a302a', finish: 'paint', zone: 'fixed', sharp: true };
  if (profile === 'plain') return [gap, { ...p, zone: 'body', radius: 0.28 }];
  const base = piece(0, -depth / 2, 0, w, d - depth, h);
  const face = (d - depth) / 2;
  if (profile === 'frame') {
    const rail = Math.min(w * 0.17, h * 0.21, 5.1);
    return [
      gap,
      base,
      ...[-1, 1].flatMap((s) => [
        piece((s * (w - rail)) / 2, face, 0, rail, depth, h),
        piece(0, face, s === 1 ? h - rail : 0, w - 2 * rail, depth, rail),
      ]),
    ];
  }
  // One indexed sheet per panel, including the return on each vertical edge.
  const ribbed: ModelPart = {
    ...p,
    zone: 'body',
    mesh: () => {
      const steps = fine ? 8 : 4,
        n = Math.min(128, Math.max(3, Math.round(w / 2.65))) * steps;
      const g = new THREE.PlaneGeometry(1, 1, n, 1);
      const xyz = g.getAttribute('position'),
        uv = g.getAttribute('uv');
      for (let i = 0; i < xyz.count; i++) {
        const index = i % (n + 1),
          u = w * (index / n - 0.5),
          z = h * (xyz.getY(i) + 0.5);
        const rib = Math.sin((Math.PI * (index % steps)) / steps) ** 0.61;
        const v = d / 2 - depth + depth * rib;
        xyz.setXYZ(i, (p.x + (sideways ? sign * v : u)) * 0.01, (p.z + z) * 0.01, (p.y + (sideways ? -sign * u : v)) * 0.01);
        uv.setXY(i, u * 0.01, z * 0.01);
      }
      g.computeVertexNormals();
      return g;
    },
  };
  return [gap, base, ribbed];
}

function pendant(style: FurnitureStyle): ModelPart[] {
  const opal = style === 'nordic' || style === 'coast';
  const base = [cyl(0, 0, 22, 0.58, 0.58, 67, C.blackMetal), cyl(0, 0, 87, 10, 10, 3, C.blackMetal)];
  if (opal)
    return [
      ...base,
      cyl(0, 0, 25, 6, 6, 7, C.chrome),
      lathe(
        0,
        0,
        0,
        style === 'nordic' ? 32 : 27,
        style === 'nordic' ? 32 : 27,
        27,
        C.shade,
        [
          [0, 0],
          [0.16, 0.015],
          [0.29, 0.068],
          [0.41, 0.18],
          [0.48, 0.33],
          [0.5, 0.5],
          [0.48, 0.65],
          [0.42, 0.78],
          [0.32, 0.9],
          [0.2, 0.97],
          [0.12, 1],
          [0, 1],
        ],
        { glow: true, finish: 'ceramic' },
      ),
      cyl(0, 0, 26, 11, 11, 1, C.chrome),
      ...(style === 'coast' ? [cyl(0, 0, 12.7, 27.3, 27.3, 1, C.brass)] : []),
    ];
  const industrial = style === 'loft';
  const width = industrial ? 40 : 36;
  return [
    ...base,
    cyl(0, 0, 22, 6, 6, 8, C.chrome),
    lathe(
      0,
      0,
      4,
      width,
      width,
      20,
      C.blackMetal,
      industrial
        ? [
            [0, 0],
            [0.5, 0],
            [0.5, 0.04],
            [0.48, 0.07],
            [0.23, 0.57],
            [0.21, 0.8],
            [0.16, 1],
            [0, 1],
          ]
        : [
            [0, 0],
            [0.5, 0],
            [0.5, 0.04],
            [0.34, 0.9],
            [0.31, 0.98],
            [0.27, 1],
            [0, 1],
          ],
    ),
    cyl(0, 0, 3.8, width, width, 1, C.brass),
    lathe(
      0,
      0,
      0.2,
      width - 5,
      width - 5,
      3.7,
      C.shade,
      [
        [0, 0],
        [0.25, 0.1],
        [0.42, 0.45],
        [0.5, 1],
        [0, 1],
      ],
      { glow: true, finish: 'ceramic' },
    ),
  ];
}

const rod = (path: Parameters<typeof pipe>[0], radius: number, color: string, fine: boolean): ModelPart => ({
  ...cyl(0, 0, 0, 2 * radius, 2 * radius, 1, color),
  mesh: () => pipe(path, radius, fine),
});

function chair(style: FurnitureStyle, fine: boolean): ModelPart[] {
  const tall = style === 'loft' || style === 'atelier';
  const wood = C.oak;
  const seat = rbox(0, 1, 42, 43, 43, 7, C.fabricSand, 2.7);
  const result: ModelPart[] = [
    { ...seat, mesh: () => seatPad(seat, false, fine, false) },
    rbox(0, 1, 40, 41, 40, 3, wood, 1.3),
  ];
  for (const s of [-1, 1]) {
    result.push(
      rod(
        [
          [s * 19, 21, 0],
          [s * 17, 17, 28],
          [s * 17, 17, 41],
        ],
        1.65,
        wood,
        fine,
      ),
      rod(
        [
          [s * 19, -21, 0],
          [s * 17, -16, 41],
          [s * 18, -19, 63],
          [s * 18, -22, 82],
        ],
        1.72,
        wood,
        fine,
      ),
    );
  }
  if (tall) {
    const back = rbox(0, -17.5, 54, 43, 7, 33, C.fabricSand, 3, { pitch: 7 });
    result.push({ ...back, mesh: () => seatPad(back, true, fine, style === 'atelier') });
  } else {
    for (let i = -2; i <= 2; i++)
      result.push(
        rod(
          [
            [i * 6, -16.3, 42],
            [i * 6, -17.2, 63],
            [i * 6, -21.5, 81],
          ],
          1,
          wood,
          fine,
        ),
      );
    result.push(rbox(0, -21.4, 78, 43.5, 5, 8, wood, 2.35));
    for (const s of [-1, 1])
      result.push(
        rod(
          [
            [s * 18.4, -19, 19],
            [s * 18.4, 19, 19],
          ],
          1.12,
          wood,
          false,
        ),
      );
  }
  return result;
}

function stool(fine: boolean): ModelPart[] {
  const result: ModelPart[] = [
    lathe(0, 0, 64, 39, 39, 11, C.leather, [
      [0, 0],
      [0.4, 0],
      [0.48, 0.13],
      [0.5, 0.24],
      [0.5, 0.77],
      [0.48, 0.91],
      [0.41, 1],
      [0, 1],
    ]),
    cyl(0, 0, 61.5, 36, 36, 3, C.blackMetal),
    lathe(0, 0, 23, 36, 36, 2, C.chrome, [
      [0.445, 0],
      [0.49, 0],
      [0.5, 0.4],
      [0.49, 1],
      [0.445, 1],
      [0.445, 0],
    ]),
  ];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      result.push(
        rod(
          [
            [sx * 15, sy * 15, 0],
            [sx * 12.3, sy * 12.3, 24],
            [sx * 9, sy * 9, 63],
          ],
          1.65,
          C.blackMetal,
          fine,
        ),
      );
  return result;
}

function table(style: FurnitureStyle, fine: boolean): ModelPart[] {
  const top = rbox(0, 0, 71, 160, 90, 4, C.oak, 1.2);
  const parts: ModelPart[] = [{ ...top, mesh: () => tableEdge(top, fine, false) }];
  for (const s of [-1, 1]) {
    const x = s * 53;
    if (style === 'atelier') {
      parts.push(
        lathe(x, 0, 0, 41, 64, 71, C.walnut, [
          [0, 0],
          [0.5, 0],
          [0.49, 0.045],
          [0.35, 0.86],
          [0.37, 0.96],
          [0.41, 1],
          [0, 1],
        ]),
      );
    } else {
      for (const y of [-34, 34]) parts.push(rbox(x, y, 0, 6, 5, 71, C.oak, 0.64));
      for (const z of [0, 66]) parts.push(rbox(x, 0, z, 6, 63, 5, C.oak, 0.58));
    }
  }
  return parts;
}

/** Replace only visible pieces. Seat anchors, bounding boxes and catalog IDs stay unchanged. */
export function designedModel(
  item: CatalogItem,
  parts: readonly Part[],
  visit: boolean,
  fine: boolean,
): readonly ModelPart[] {
  return detailModel(item, parts, fine, (raw) => baseModel(item, raw, visit, fine));
}
function baseModel(item: CatalogItem, parts: readonly Part[], visit: boolean, fine: boolean): readonly ModelPart[] {
  const id = catalogBase(item);
  if (id === HOUSE_NUMBER_ID) return numeralModels(item);
  const style = item.design?.style;
  if (style) {
    if (id === 'pendant-lamp' && style !== 'atelier') return pendant(style);
    if (id === 'chair' && !item.design?.legs && style !== 'nordic') return chair(style, fine);
    if (id === 'bar-stool' && style !== 'loft' && style !== 'atelier') return stool(fine);
    if (id === 'dining-table' && !item.design?.legs && (style === 'loft' || style === 'atelier')) return table(style, fine);
  }
  if (id === 'chair' && item.design?.legs) return parts;
  const profile = frontProfile(item.design);
  const render = (pieces: readonly Part[]) => (visit ? modelParts(item, pieces, fine) : stairBlocks(item, pieces));
  if (!profile) return render(parts);
  const fronts = parts.filter((p) => isFront(item, p));
  if (!fronts.length) return render(parts);
  const hardware: Part[] = [];
  const rest = parts.filter((p) => {
    if (fronts.includes(p)) return false;
    // The visit island normally generates a pull with every fluted panel.
    // Keep its catalog pulls when its fronts are supplied here instead.
    if (id === 'kitchen-island' && p.color === C.chrome) {
      hardware.push(p);
      return false;
    }
    return true;
  });
  const mirrored = item.id.includes('|mirrored');
  return [...render(rest), ...hardware, ...fronts.flatMap((p) => leaf(p, profile, mirrored, fine))];
}
