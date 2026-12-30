import * as THREE from 'three';
import { box, C, cyl, lathe, partFinish, rbox } from '../catalog/parts';
import type { Part } from '../catalog/types';
import { plank } from './interior';
import { accentCushion, chaiseThrow } from './upholstery';
import { loft, place, seatPad, tableEdge } from './profiles';

export interface ModelPart extends Part {
  readonly mesh?: () => THREE.BufferGeometry;
  /** Drawn with the garden leaves: the dark inside of a crown or the twigs cut out of the leaf picture. */
  readonly leaves?: 'crown' | 'spray';
}

export const sofas = new Set(['sofa-2', 'sofa-3', 'corner-sofa', 'sofa-lounge', 'armchair', 'armchair-fabric']);
const tables = new Set([
  'coffee-table',
  'coffee-table-round',
  'table-pair',
  'dining-table',
  'round-table',
  'table-oval',
  'desk',
  'standing-desk',
]);
const splayed = new Set(['coffee-table', 'dining-table', 'chair', 'sideboard', 'wall-desk', 'chair-wrap']);

// Bend the supports towards the apron without lifting their feet off the floor.
function leg(p: Part, fine: boolean) {
  const shift = Math.min(4.5, p.h * 0.105);
  const pts = [
    [0, 0],
    [0.28, 0],
    [0.32, 0.014],
    [0.49, 0.8],
    [0.5, 0.95],
    [0.48, 1],
    [0, 1],
  ];
  const g = new THREE.LatheGeometry(
    pts.map(([r, t]) => new THREE.Vector2(r! * p.w * 0.01, (t! - 0.5) * p.h * 0.01)),
    fine ? 20 : 12,
  );
  const pos = g.getAttribute('position'),
    uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / (p.h * 0.01) + 0.5;
    pos.setXYZ(i, pos.getX(i) - Math.sign(p.x) * t * shift * 0.01, pos.getY(i), pos.getZ(i) - Math.sign(p.y) * t * shift * 0.01);
    uv.setXY(i, uv.getX(i) * p.w * 0.03, t * p.h * 0.01);
  }
  g.computeVertexNormals();
  return place(g, p);
}

function arm(p: Part, fine: boolean) {
  const w = p.w / 2,
    d = p.d / 2,
    t = p.h / 2;
  const g = loft(
    [
      [0, 0, -t, 0.55],
      [w - 1, d - 2, -t, 0.72],
      [w - 0.5, d - 1, -t + 1, 0.8],
      [w - 0.3, d - 0.5, 0, 0.91],
      [w, d, t - 8, 0.94],
      [w - 0.25, d - 0.3, t - 5, 0.98],
      [w - 0.7, d - 0.6, t - 4, 0.64],
      [w - 0.32, d - 0.4, t - 3.7, 1],
      [w - 0.9, d - 1, t - 3, 0.93],
      [w - 2, d - 2, t - 1.6, 1],
      [w - 4, d - 4, t - 0.35, 1],
      [0, 0, t, 1],
    ],
    fine ? 56 : 28,
    0.39,
    (x, y, z) => [x, y + ((y + t) / (2 * t)) ** 2 * (10 * (0.5 - z / p.d) ** 3 - 1.3 * Math.cos(z * 0.06)), z],
  );
  return place(g, p);
}

// Wrap-around upholstered shell, tapered towards the front of each arm.
function curvedShell(p: Part, fine: boolean) {
  const count = fine ? 64 : 32;
  const g = new THREE.BoxGeometry(1, 1, 1, count, fine ? 12 : 6, 4);
  const pos = g.getAttribute('position'),
    uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const s = pos.getX(i) * 2,
      a = s * 2.08,
      t = pos.getY(i) + 0.5,
      v = pos.getZ(i);
    const top = 1 - 0.39 * Math.abs(s) ** 2.4;
    const seam = Math.exp(-((t - 0.86) ** 2) * 630);
    const breadth = 1 - 0.32 * (2 * t - 1) ** 8 - 0.25 * s ** 12 - 0.05 * seam;
    const r = (p.w / 2 - 5 - v * 10 * breadth) * (1 - 0.047 * (1 - t) - 0.015 * s ** 12);
    const y = p.h * (t * top - 0.5) - 6 * v * v * t;
    pos.setXYZ(i, 0.01 * r * Math.sin(a), 0.01 * y, 0.01 * (-r * Math.cos(a) - 1));
    uv.setXY(i, a * 0.32, y * 0.01);
  }
  g.clearGroups();
  g.computeVertexNormals();
  return place(g, p);
}

function stool(p: Part, side: number): Part[] {
  const { x, y, z } = p;
  return [
    lathe(x, y, z, 38, 38, 11, C.leather, [
      [0, 0],
      [0.33, 0],
      [0.43, 0.07],
      [0.48, 0.21],
      [0.5, 0.43],
      [0.498, 0.54],
      [0.486, 0.57],
      [0.499, 0.61],
      [0.48, 0.81],
      [0.43, 0.92],
      [0.32, 0.99],
      [0.23, 1],
      [0, 0.94],
    ]),
    lathe(x, y, z - 4, 26, 26, 4, C.blackMetal, [
      [0, 0],
      [0.14, 0],
      [0.2, 0.35],
      [0.48, 0.72],
      [0.5, 0.95],
      [0.5, 1],
      [0, 1],
    ]),
    cyl(x, y, 1.3, 6.4, 6.4, 28, C.blackMetal),
    cyl(x, y, 29, 6.8, 6.8, 1, C.blackMetal),
    ...[-1, 1].map((s) => rbox(x + s * 8.6, y, 25.25, 14, 1.6, 1.5, C.chrome, 0.55)),
    rbox(x + 8 * side, y, 60, 14, 1, 1, C.blackMetal, 0.44),
    rbox(x + 14 * side, y + 1, 59.7, 3, 5, 1.5, C.blackMetal, 0.6),
  ];
}

export function seating(id: string, p: Part, fine: boolean, side: number): ModelPart[] | undefined {
  const { w, d, h, x, y, z } = p;
  const pad = (back: boolean, tuft = false): ModelPart => ({ ...p, mesh: () => seatPad(p, back, fine, tuft) });
  if (sofas.has(id) && p.shape === 'box') {
    if (z === 34) return d>120 && id==='corner-sofa' ? [pad(false),chaiseThrow(p,fine)] : [pad(false)];
    if (z === 47 && h !== 36) {
      // Bring the cushion forward so the top doesn't disappear inside the rail.
      const back = { ...p, y: y + 6, h: h + 7, w: w+1.6, z: z - 3.5, d: 23, pitch: 14+2*Math.cos(x), rotation:Math.sin(x)*1.5 };
      return [{ ...back, mesh: () => seatPad(back, true, fine, true) }];
    }
    if (z === 47 && h === 36) {
      const pillow={...p, y:y+20, z:43, d:23, h:43, rotation:-Math.sign(x)*15,pitch:18};
      const accent=[accentCushion(pillow,fine)];
      if (id==='corner-sofa' && p.color===C.fabricGreen) {
        const second={...pillow,color:C.linen,w:47,h:30,x:x*.61,z:44,y:y+27,rotation:7,pitch:15};
        accent.push(accentCushion(second,fine,true));
      }
      return accent;
    }
    if (w === 18) return [{ ...p, mesh: () => arm(p, fine) }];
    if (d === 20) return [{ ...p, h: h - 10, radius: 7 }];
    if (h === 22) return [{ ...p, z: 14, h: 20, radius: 5 }, rbox(x, y, 10.5, w - 7, d - 7, 4, C.darkWood, 1.2)];
  }
  if (id === 'chair-wrap' && p.shape === 'prism') return [{ ...p, mesh: () => curvedShell({ ...p, w: 82, y: 0 }, fine) }];
  if (id === 'chair-wrap' && p.shape === 'box') return [];
  if (id === 'chair-wrap' && p.shape === 'cylinder')
    return [
      {
        ...p,
        shape: 'lathe',
        profile: [
          [0, 0],
          [0.4, 0],
          [0.47, 0.07],
          [0.49, 0.22],
          [0.5, 0.7],
          [0.49, 0.9],
          [0.46, 1],
          [0, 1],
        ],
      },
    ];
  if (id === 'chair-wrap' && p.shape === 'lathe' && z === 32)
    return [
      {
        ...p,
        mesh: () =>
          place(
            loft(
              [
                [0, 0, -6.5, 0.76],
                [27, 29, -6.5, 0.8],
                [30, 31, -5.7, 0.87],
                [31, 32, -4.1, 0.94],
                [31.5, 33, 0.6, 0.95],
                [31.1, 32.6, 1.4, 0.58],
                [31.55, 33, 1.65, 1],
                [31.25, 32.85, 2, 0.91],
                [30, 32, 4, 1],
                [27, 29, 5.6, 1],
                [23, 25, 6.45, 1],
                [13, 15, 6, 1],
                [0, 0, 5.6, 1],
              ],
              fine ? 56 : 28,
              1,
            ),
            p,
          ),
      },
    ];
  if (id === 'table-oval' && h === 67) {
    const ribs = fine ? 44 : 28;
    return [
      {
        ...p,
        mesh: () =>
          place(
            loft(
              [
                [0, 0, -33.5],
                [21, 21, -33.5],
                [22, 22, -33],
                [22, 22, 33],
                [21, 21, 33.5],
                [0, 0, 33.5],
              ],
              ribs * 6,
              1,
              (u, v, t, _k, a) => {
                const r = 0.994 + 0.018 * Math.cos(a * ribs);
                return [u * r, v, t * r];
              },
            ),
            p,
          ),
      },
    ];
  }
  if (id === 'bench-bed' && p.shape === 'cylinder')
    return [
      {
        ...p,
        shape: 'lathe',
        profile: [
          [0, 0],
          [0.4, 0],
          [0.48, 0.01],
          [0.5, 0.04],
          [0.48, 0.06],
          [0.49, 0.08],
          [0.5, 0.5],
          [0.49, 0.92],
          [0.48, 0.94],
          [0.5, 0.96],
          [0.48, 0.99],
          [0.4, 1],
          [0, 1],
        ],
      },
    ];
  if (id==='bar-stool' && p.shape==='prism') return [{...p,color:C.brass},cyl(0,0,22.5,7.4,7.4,4,C.brass)];
  if (id==='bar-stool' && p.shape==='cylinder' && z>0) return [{...p,color:C.blackMetal}];
  if (id === 'bar-stool' && p.color === C.leather) return stool(p, side);
  if (id === 'bar-stool' && p.z === 0)
    return [
      lathe(x, y, 0, 36, 36, 3, C.blackMetal, [
        [0, 0],
        [0.49, 0],
        [0.5, 0.17],
        [0.497, 0.33],
        [0.48, 0.43],
        [0.14, 0.66],
        [0.09, 1],
        [0, 1],
      ]),
    ];
  if (
    ['chair', 'chair-wrap', 'office-chair', 'bench-hall', 'bench-bed', 'lounger', 'garden-lounge'].includes(id) &&
    p.shape === 'box' &&
    partFinish(p) === 'fabric' &&
    w > 30
  ) {
    if (id === 'office-chair' && d < h) {
      const adjusted = { ...p, d: 8, y: -22, pitch: 9 };
      return [{ ...adjusted, mesh: () => seatPad(adjusted, true, fine, true) }, rbox(0, -25, 67, 33, 5, 8, C.blackMetal, 2)];
    }
    return [pad(d < h)];
  }
  if (id === 'dining-table' && p.shape === 'box' && z === 63)
    return [-1, 1].flatMap((s) => [rbox(0, s * 33, 63, 136, 3, 8, C.oak, 0.6), rbox(s * 66, 0, 63, 3, 65, 8, C.oak, 0.6)]);
  if (tables.has(id) && w >= 45 && d >= 40 && h >= 2 && h <= 4 && z > 30)
    return [{ ...p, ...(p.color===C.oak?{color:plank,finish:'wood' as const}:{}),mesh: () => tableEdge(p, fine, p.shape === 'cylinder') }];
  if (splayed.has(id) && p.shape === 'lathe' && w <= 7 && z === 0) return [{ ...p, mesh: () => leg(p, fine) }];
  if (['office-chair', 'file-cabinet'].includes(id) && p.shape === 'sphere' && w === 5) {
    return [
      box(x, y, 1.8, 2, 3, 3.8, C.blackMetal),
      ...[-1, 1].map((s) => cyl(x + s * 1.53, y, 1.7, 4.8, 4.8, 1.4, C.black, { pitch: 90, rotation: 90 })),
    ];
  }
  if (id === 'garden-lounge' && w === 222) return Array.from({ length: 6 }, (_, i) => rbox(x, y, z + i * 8.5, w, d, 7.8, C.oak, 0.6));
  if (id === 'garden-lounge' && w === 6 && z === 29)
    return [rbox(x, y, z + 19, w, d, 5, C.oak, 1), ...[-33, 0, 33].map((offset) => box(x, y + offset, z, 5, 5, 20, C.oak))];
  if (id === 'pouf' && p.shape === 'lathe')
    return [
      {
        ...p,
        profile: [
          [0, 0],
          [0.37, 0],
          [0.45, 0.03],
          [0.48, 0.09],
          [0.5, 0.34],
          [0.5, 0.8],
          [0.49, 0.84],
          [0.463, 0.85],
          [0.49, 0.86],
          [0.48, 0.9],
          [0.43, 0.97],
          [0.35, 1],
          [0, 0.96],
        ],
      },
    ];
}
