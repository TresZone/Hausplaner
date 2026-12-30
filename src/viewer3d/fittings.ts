import { box, C, cyl, disc, lathe, rbox } from '../catalog/parts';
import type { Part } from '../catalog/types';
import { bathShell, loft, pipe } from './profiles';
import type { ModelPart } from './seating';

// Pleated linen over a rolled wire frame. Light passing through two layers
// at a fold is softer than at the crest. Bake the pattern with the profile
// so it stays put when two instances share geometry or the camera moves.
export function pleatedDrum(p: Part, fine: boolean) {
  const folds = fine ? 56 : 36;
  const sides = folds * (fine ? 4 : 2);
  const t = [0, .046, .2, .38, .53, .68, .82, .954, 1];
  const ring = (v: number, inset: number): [number,number,number,number] => {
    const factor = .5 - .06 * v;
    const tone = .31 + .69 / (1 + 7.8 * (v - .48) ** 2);
    return [p.w*factor-inset, p.d*factor-inset, p.z+p.h*v, tone];
  };
  const rows = [...t.map(v=>ring(v,0)), ...t.reverse().map(v=>ring(v,.24)), ring(0,0)];
  const g = loft(rows,sides,1,(x,y,z,_i,a) => {
    const f = .984+.016*Math.cos(a*folds);
    return [p.x+x*f,y,p.y+z*f];
  });
  const colors = g.getAttribute('color');
  for(let i=0;i<colors.count;i++){
    const v = colors.getX(i)*(.83+.17*Math.cos(2*Math.PI*(i%sides)*folds/sides));
    colors.setXYZ(i,v,v,v);
  }
  return g;
}

function pull(p: Part, vertical: boolean): Part[] {
  const { x, y, z, w, h, color } = p;
  const offset = (vertical ? h : w) * 0.39;
  const rail = vertical
    ? cyl(x, y + 0.4, z, 1.18, 1.18, h, color)
    : cyl(x, y + 0.4, z + h / 2 - w / 2, 1.18, 1.18, w, color, { pitch: 90, rotation: 90 });
  return [
    rail,
    ...[-1, 1].map((s) => disc(vertical ? x : x + s * offset, y - 0.34, z + h / 2 + (vertical ? s * offset : 0), 1.08, 1.52, color)),
  ];
}

function ring(x: number, y: number, z: number, diameter: number, width: number, color: string) {
  const inner = 0.5 - width / diameter;
  return lathe(x, y, z, diameter, diameter, 0.045, color, [
    [inner, 0],
    [0.5, 0],
    [0.5, 1],
    [inner, 1],
    [inner, 0],
  ]);
}

const sinks = new Set(['kitchen-sink', 'kitchen-row']);
const cookers = new Set(['stove', 'kitchen-row', 'cooktop-induction', 'cooktop-downdraft']);

export function fittings(id: string, p: Part, fine: boolean, side: number): ModelPart[] | undefined {
  const { x, y, z, w, d, h, color } = p;
  // Match barHandle / barHandleV, in the coordinates of the actual front.
  if (p.shape === 'box' && p.radius === 0.7 && d === 2 && !p.pitch && !p.rotation && ((w === 1.5 && h > 6) || (h === 1.5 && w > 6)))
    return pull(p, w === 1.5);
  if (id === 'bathtub-freestanding' && p.shape === 'prism') {
    if (p.hollow) return [{ ...p, mesh: () => bathShell(p, fine) }];
    return [{ ...p, w: 146, d: 58, radius: 28 }];
  }
  if (sinks.has(id) && color === C.chrome) {
    if (w === 6 && h < 1)
      return [
        p,
        cyl(x, y, z + h, 5, 5, 0.11, C.darkGrey),
        cyl(x, y, z + h + 0.11, 2, 2, 0.15, color),
        ...Array.from({ length: 10 }, (_, i) =>
          box(x + 1.6 * Math.sin((i * Math.PI) / 5), y - 1.6 * Math.cos((i * Math.PI) / 5), z + h + 0.11, 0.41, 1.56, 0.09, color, {
            rotation: i * 36,
            sharp: true,
          }),
        ),
      ];
    if ((w === 3.4 && d === 16) || (w === 2.6 && Math.abs(z - 101) < 0.01)) return [];
    if (w === 3.4 && Math.abs(h - 19) < 0.01)
      return [
        {
          ...p,
          mesh: () =>
            pipe(
              [
                [x, y, z],
                [x, y, 103.5],
                [x, y + 1.6, 108.2],
                [x, y + 6.6, 110.3],
                [x, y + 11.5, 108.5],
                [x, y + 13.5, 104],
                [x, y + 13.5, 102],
              ],
              1.54,
              fine,
            ),
        },
        cyl(x, y, 92, 4.25, 4.25, 9, C.chrome),
        cyl(x, y, 99.9, 4.43, 4.43, 0.5, C.blackMetal),
        cyl(x, y + 13.5, 100, 3.55, 3.55, 4, C.chrome),
        cyl(x, y + 13.5, 99.8, 2.7, 2.7, 0.25, C.blackMetal),
      ];
  }
  if (id === 'bath-tap-floor' && color === C.chrome) {
    if (w === 3.4)
      return [
        {
          ...p,
          mesh: () =>
            pipe(
              [
                [x, 0, 97],
                [x, 4, 97],
                [x, 9, 96.5],
                [x, 10.6, 94],
              ],
              1.5,
              fine,
            ),
        },
        cyl(x, 10.6, 93, 3.4, 3.4, 2, color),
      ];
    if (w === 3.5)
      return [
        p,
        disc(x, -0.1, 76, 6.4, 3.2, C.chrome),
        disc(x, 1.52, 76, 5.4, 0.15, C.darkGrey),
        rbox(x / 2, 0, 60, 8, 2, 2, C.chrome, 0.8),
        {
          ...p,
          mesh: () =>
            pipe(
              [
                [x, 0, 56],
                [x, 1, 28],
                [x, 2, 14],
                [x * 0.45, 3, 10],
                [0, 2, 14],
                [0, 1.3, 36],
                [0, 1, 88],
              ],
              0.76,
              fine,
            ),
        },
      ];
  }
  if (id === 'shower' && p.pitch === -12)
    return [
      p,
      disc(x, y + 2, 151, 9, 2.8, C.chrome),
      disc(x, y + 3.45, 151, 7, 0.35, C.darkGrey),
      {
        ...p,
        mesh: () =>
          pipe(
            [
              [x, y - 2, 131],
              [x - 3 * side, y + 1, 84],
              [x - 2 * side, y + 2, 54],
              [x + 5 * side, y + 2, 45],
              [x + 10 * side, y + 2, 55],
              [x + 6 * side, y, 96],
            ],
            0.69,
            fine,
          ),
      },
    ];
  if (id.startsWith('shower') && p.shape === 'cylinder' && z === 191) {
    const nozzles: Part[] = [p, cyl(x, y, z - 0.14, w - 1, d - 1, 0.16, C.darkGrey)];
    if (fine)
      for (const n of [6, 12, 18])
        for (let i = 0; i < n; i++) {
          const a = (i * Math.PI * 2) / n;
          nozzles.push(cyl(x + Math.cos(a) * w * n * 0.022, y + Math.sin(a) * d * n * 0.022, z - 0.32, 0.45, 0.45, 0.22, C.chrome));
        }
    return nozzles;
  }
  // Slim rings on the glass surface, leaving the cooktop visible in the centre.
  if (cookers.has(id) && p.shape === 'cylinder' && z >= 90.4 && z < 91 && w >= 14 && w <= 19 && h < 0.2) {
    return [
      ring(x, y, z + 0.012, w, 0.16, '#737982'),
      ...[-1, 1].map((s) => box(x + s * (w / 2 - 0.65), y, z + 0.048, 1.25, 0.17, 0.04, '#737982')),
    ];
  }
  if (id === 'cooktop-downdraft' && d === 46 && w === 12) {
    return [
      { ...p, color: C.blackMetal },
      ...Array.from({ length: 15 }, (_, i) => box(x, y + (i - 7) * 2.9, z + h, 10, 1.1, 0.12, C.screen)),
    ];
  }
  if (cookers.has(id) && p.pitch === 90 && w === 3.4) {
    return [
      disc(x, y - 0.04, z + h / 2, 4.52, 1.15, C.black),
      disc(x, y + 0.35, z + h / 2, 3.8, 1.64, C.metal),
      disc(x, y + 1.19, z + h / 2, 3.4, 0.1, C.chrome),
      box(x, y + 1.26, z + h / 2 + 0.63, 0.2, 0.08, 1.13, C.blackMetal),
    ];
  }
  if ((id === 'washing-machine' || id === 'dryer') && p.shape === 'prism') {
    return [
      lathe(
        x,
        y,
        z + h / 2 - 1.24,
        40,
        40,
        2.48,
        C.white,
        [
          [0.35, 0],
          [0.48, 0],
          [0.5, 0.3],
          [0.49, 0.78],
          [0.46, 1],
          [0.39, 1],
          [0.35, 0.8],
          [0.35, 0],
        ],
        { pitch: -90 },
      ),
      lathe(
        x,
        y + 0.18,
        z + h / 2 - 1,
        31,
        31,
        2,
        C.chrome,
        [
          [0.42, 0],
          [0.5, 0],
          [0.5, 0.93],
          [0.47, 1],
          [0.42, 0.77],
          [0.42, 0],
        ],
        { pitch: -90 },
      ),
      disc(x, y + 0.45, z + h / 2, 27, 0.85, C.screen),
      disc(x, y + 0.93, z + h / 2, 23, 0.18, C.darkGrey),
      disc(x, y + 1.05, z + h / 2, 21, 0.14, C.screen),
    ];
  }
  if (id === 'coffee-machine' && w === 10 && z === 21)
    return [
      p,
      rbox(x, y + 7, 21.2, 2, 10, 2, C.walnut, 0.8),
      cyl(x, y, 19, 3, 3, 2, C.chrome),
      ...Array.from({ length: 8 }, (_, i) => box(x, y + 4.4 + i * 0.83, 4.01, 27, 0.37, 0.09, C.metal)),
    ];
  if (id === 'kitchen-wine' && color === C.oak) {
    const bottles = [p];
    for (let i = 0; i < 5; i++) {
      const dx = x + (i - 2) * 9.6;
      bottles.push(
        disc(dx, y + 0.09, z + 5.6, 7.6, 0.6, '#23332c', { finish: 'screen' }),
        disc(dx, y + 0.46, z + 5.6, 4, 0.1, C.darkGlass, { finish: 'screen' }),
      );
    }
    return bottles;
  }
  if ((id === 'floor-lamp' || id === 'table-lamp') && color === C.shade) {
    return [
      {
        ...p,
        mesh: () => pleatedDrum(p,fine),
      },
      ...[0, 1].map((t) =>
        lathe(x, y, z + t * (h - 0.55), w * (1 - 0.12 * t), d * (1 - 0.12 * t), 0.55, C.brass, [
          [0.48, 0],
          [0.5, 0],
          [0.5, 1],
          [0.48, 1],
          [0.48, 0],
        ]),
      ),
      cyl(x, y, z, 2, 2, h * 0.33, C.brass),
      cyl(x, y, z + h * 0.31, 5, 5, 3, C.brass),
      { shape: 'sphere', x, y, z: z + h * 0.31 + 2, w: 7, d: 7, h: 9, color: C.shade, glow: true },
    ];
  }
}
