import { C, box, cyl, lathe, rbox } from '../catalog/parts';
import { loft } from './profiles';
import type { ModelPart } from './seating';

type Section = [height: number, halfWidth: number, back: number, front: number];
const ceramic = { zone: 'ceramic', finish: 'ceramic' } as const;
const fixed = { zone: 'fixed' } as const;
const metal = { zone: 'trim' } as const;

/** D-shaped sections. The bowl and lid share a round nose, with straighter
 * flanks and a tight radius at the wall. All dimensions in catalogue cm. */
function shell(rows: Section[], fine: boolean, color: string = C.ceramic): ModelPart {
  const first = rows[0]!, last = rows[rows.length - 1]!;
  const back = Math.min(...rows.map(r => r[2])), front = Math.max(...rows.map(r => r[3]));
  const radius = Math.max(...rows.map(r => r[1]));
  const rings = rows.map(([y, w]) => [w, w, y] as const);
  return {
    ...box(0, (front + back) / 2, first[0], radius * 2, front - back, last[0] - first[0], color,
      color === C.ceramic ? ceramic : { zone: 'body', finish: 'lacquer' }),
    mesh: () => loft(rings, fine ? 64 : 32, 1, (x, y, z, k) => {
      const [, w, rear, nose] = rows[k]!;
      if (!w) return [0, y, (rear + nose) / 2];
      const centre = nose - Math.min(w * .97, (nose - rear) * .46);
      if (z >= 0) return [x, y, centre + (nose - centre) * z / w];
      const side = Math.sign(x) * w * (Math.abs(x) / w) ** .32;
      return [side, y, centre - (centre - rear) * (-z / w) ** .34];
    }),
  };
}

function flushPlate(): ModelPart[] {
  const plate = [
    rbox(0, -28.89, 96.2, 24.6, .22, 15.8, C.darkGrey, .1, fixed),
    rbox(0, -28.48, 96, 25, .71, 16.2, C.metal, .32, fixed),
    rbox(0, -28.1, 96.2, 24.6, .22, 15.8, '#42464a', .1, { ...fixed, finish: 'lacquer' }),
  ];
  for (const [x, d] of [[-4.9, 9.6], [5.45, 7.1]] as const) {
    // The annular shadow remains visible between the steel bezel and button.
    const button = (y: number, diameter: number, color: string) =>
      lathe(x, y, 104.1 - .12, diameter, diameter, .24, color,
        [[0, 0], [.48, 0], [.497, .16], [.5, .47], [.496, .85], [.48, 1], [0, 1]], { ...(color === C.metal ? metal : fixed), pitch: 90 });
    plate.push(button(-27.96, d, C.chrome), button(-27.81, d - .54, C.blackMetal), button(-27.65, d - 1.03, C.metal));
  }
  return plate;
}

export function toilet(wall: boolean, fine: boolean): ModelPart[] {
  const rear = wall ? -28.95 : -30.95;
  const front = wall ? 28.85 : 30.85;
  const base: Section[] = wall ? [
    [10.5, 0, -20, -1], [10.5, 9, -27, 4], [11, 12, -28, 8], [12, 14, rear, 12],
    [14, 15.6, rear, 16.7], [16.5, 16.65, rear, 21.3], [19, 17.45, rear, 24.5],
    [22, 17.95, rear, 26.65], [25.5, 18.3, rear, 28.05], [30, 18.45, rear, 28.65],
  ] : [
    [0, 0, -22, 8], [0, 13.4, rear, 13], [.5, 13.9, rear, 13.4], [2, 14, rear, 13.4],
    [12, 13.6, rear, 13.5], [16, 13.9, rear, 14.5], [18.5, 14.6, rear, 17.4],
    [21, 16, rear, 24.4], [23, 17.2, rear, 28.2], [25.5, 18, rear, 29.9], [30, 18.45, rear, 30.65],
  ];
  const bowl = shell([...base,
    [36, 18.56, rear, front], [38.7, 18.55, rear, front], [39.35, 18.43, rear + .1, front - .12],
    [39.82, 18.09, rear + .28, front - .46], [40, 17.5, rear + .75, front - 1],
    [40, 15.5, -17, front - 3], [40, 0, -17, front - 3],
  ], fine);
  const hinge = wall ? -17 : -13;
  const seat = shell([
    [40.38, 0, hinge + 1, front - 2], [40.38, 16.25, hinge + 1, front - 1.95],
    [40.62, 16.86, hinge + .7, front - 1.34], [41.38, 17.1, hinge + .5, front - 1.1],
    [41.74, 16.94, hinge + .65, front - 1.26], [41.8, 0, hinge + .65, front - 1.26],
  ], fine, C.white);
  const lid = shell([
    [41.96, 0, hinge + .4, front - .7], [41.96, 17.45, hinge + .4, front - .7],
    [42.08, 17.91, hinge + .08, front - .24], [42.35, 18.06, hinge, front - .09],
    [43.02, 18.06, hinge, front - .09], [43.36, 17.94, hinge + .1, front - .21],
    [43.54, 17.61, hinge + .4, front - .54], [43.63, 16.8, hinge + 1, front - 1.35],
    [43.78, 12, hinge + 6, front - 6], [43.86, 0, hinge + 6, front - 6],
  ], fine, C.white);
  const parts: ModelPart[] = [bowl, seat, lid];
  for (const x of [-7.8, 7.8]) {
    parts.push(cyl(x, hinge - .8, 40, 3.8, 3.8, .53, C.chrome, metal),
      rbox(x, hinge - .42, 40.4, 2.45, 2.25, 2.56, C.metal, .69, metal),
      rbox(x, hinge - .05, 41.64, 4.7, 1.77, 1.77, C.chrome, .83, metal));
  }
  if (wall) parts.push(...flushPlate());
  else parts.push(
    rbox(0, -23.2, 39.9, 36.5, 15.5, 37.1, C.ceramic, 2.8, ceramic),
    rbox(0, -23.2, 76.6, 34, 13.5, .76, C.grey, .36, fixed),
    rbox(0, -23.2, 77.14, 36.5, 15.5, 2.25, C.ceramic, 1, ceramic),
    cyl(0, -23.2, 79.35, 7.8, 5.2, .34, C.chrome, metal),
    cyl(-1.3, -23.2, 79.65, 3.8, 3.8, .32, C.metal, metal),
    cyl(2.07, -23.2, 79.65, 2.44, 2.44, .32, C.metal, metal),
  );
  return parts;
}
