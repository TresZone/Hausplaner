import { C, ball, box, cyl, fittedItem, item, lamp, lathe, rbox } from '../parts';
import type { CatalogItem, FitSize, Part } from '../types';

/** Lamps: turned shades and bases; every lamp is also a light source in the realistic view. */

const DRUM: [number, number][] = [[0, 0], [0.5, 0], [0.44, 1], [0, 1]];
const BELL: [number, number][] = [[0, 0], [0.5, 0], [0.49, 0.08], [0.33, 0.45], [0.14, 0.88], [0.1, 1], [0, 1]];

/** Arc of a floor lamp: from the base at the back (y0) up and over to the front (y1), as tilted tubes. */
function arc(y0: number, y1: number, z0: number, z1: number, segments: number): Part[] {
  const parts: Part[] = [];
  const point = (t: number) => {
    const angle = (t * Math.PI) / 2;
    return { y: y0 + (y1 - y0) * (1 - Math.cos(angle)), z: z0 + (z1 - z0) * Math.sin(angle) };
  };
  for (let i = 0; i < segments; i++) {
    const a = point(i / segments);
    const b = point((i + 1) / segments);
    const length = Math.hypot(b.y - a.y, b.z - a.z) + 1;
    const pitch = (-Math.atan2(b.y - a.y, b.z - a.z) * 180) / Math.PI;
    parts.push(cyl(0, (a.y + b.y) / 2, (a.z + b.z) / 2 - length / 2, 2.4, 2.4, length, C.chrome, { pitch }));
  }
  return parts;
}

/** Recessed spot: a slim ring and the light in it, flush with the ceiling. */
const spot = (x: number): Part[] => [
  lathe(x, 0, 0, 9, 9, 1, C.white, [[0.36, 0.5], [0.4, 0], [0.5, 0.35], [0.5, 1], [0.36, 1]]),
  cyl(x, 0, 0.5, 6.8, 6.8, 0.4, C.shade, { glow: true }),
];

/** Distance of the spots in a row (cm): a longer row gets more of them. */
const SPOT_DISTANCE = 90;
/** Row of recessed spots, evenly spread, half a distance from both ends: rows set end to end go on evenly. */
export function spotRow({ width }: FitSize): Part[] {
  const count = Math.max(1, Math.round(width / SPOT_DISTANCE));
  return Array.from({ length: count }, (_, i) => spot(width * ((i + 0.5) / count - 0.5))).flat();
}

export const LIGHTING_ITEMS: CatalogItem[] = [
  item('floor-lamp', 'Stehlampe', 'lighting', [40, 40, 165], [
    cyl(0, 0, 0, 28, 28, 2.5, C.blackMetal),
    cyl(0, 0, 2.5, 2.4, 2.4, 128, C.blackMetal),
    lathe(0, 0, 128, 40, 40, 37, C.shade, DRUM, { glow: true }),
  ], { light: lamp(0, 0, 150, 60) }),
  item('table-lamp', 'Tischlampe', 'lighting', [28, 28, 48], [
    lathe(0, 0, 0, 16, 16, 26, C.ceramic, [[0, 0], [0.3, 0], [0.42, 0.12], [0.5, 0.45], [0.38, 0.8], [0.14, 0.95], [0.14, 1], [0, 1]]),
    lathe(0, 0, 26, 28, 28, 22, C.shade, DRUM, { glow: true }),
  ], { light: lamp(0, 0, 36, 30) }),
  item('ceiling-lamp', 'Deckenleuchte', 'lighting', [45, 45, 12], [
    lathe(0, 0, 0, 45, 45, 10, C.shade, [[0, 0], [0.5, 0.15], [0.48, 0.45], [0.38, 0.85], [0.18, 1], [0, 1]], { glow: true }),
    cyl(0, 0, 10, 12, 12, 2, C.white),
  ], { elevation: 238, mount: 'ceiling', light: lamp(0, 0, -1, 90, 80) }),
  item('pendant-lamp', 'Pendelleuchte', 'lighting', [40, 40, 90], [
    ball(0, 0, 0, 12, 12, 12, C.shade, { glow: true }),
    lathe(0, 0, 5, 40, 40, 27, C.blackMetal, BELL, { finish: 'steel' }),
    cyl(0, 0, 32, 1, 1, 58, C.black, { hideInPlan: true }),
  ], { elevation: 160, mount: 'ceiling', light: lamp(0, 0, 1, 90, 55) }),
  item('wall-lamp', 'Wandleuchte', 'lighting', [20, 16, 22], [
    rbox(0, -7, 4, 10, 2, 14, C.brass, 0.8),
    box(0, -3, 10, 2, 6, 2, C.brass),
    lathe(0, 2, 0, 18, 12, 22, C.shade, DRUM, { glow: true }),
  ], { elevation: 180, againstWall: true, light: lamp(0, 2, 11, 35) }),
  item('arc-lamp', 'Bogenleuchte', 'lighting', [40, 180, 210], [
    rbox(0, -75, 0, 35, 30, 8, C.marble, 1),
    ...arc(-75, 60, 8, 200, 8),
    lathe(0, 60, 170, 40, 40, 30, C.chrome, BELL),
    ball(0, 60, 165, 12, 12, 12, C.shade, { glow: true }),
  ], { light: lamp(0, 60, 168, 60, 70) }),
  item('led-cove', 'LED-Lichtvoute', 'lighting', [120, 10, 6], [
    box(0, -4.5, 0, 120, 1, 6, C.white),
    rbox(0, 0, 0, 120, 10, 1.4, C.white, 0.3),
    rbox(0, 4.3, 0, 120, 1.4, 6, C.white, 0.3),
    rbox(0, 0, 1.4, 119, 5, 0.9, C.shade, 0.4, { glow: true }),
  ], { elevation: 218, againstWall: true, keywords: ['indirekt', 'Wandleiste', 'Deckenlicht', 'Lichtband'],
    light: { ...lamp(0, 1, 7, 62, 70), span: 119, upward: true } }),
  item('led-task', 'LED-Unterbauleuchte', 'lighting', [60, 4, 2], [
    rbox(0, 0, 0.6, 60, 4, 1.4, C.chrome, 0.35),
    rbox(0, 0, 0, 59, 3.2, 0.8, C.shade, 0.35, { glow: true }),
  ], { elevation: 143, keywords: ['Arbeitslicht', 'Lichtleiste', 'Küche', 'Lichtband'],
    light: { ...lamp(0, 0, -1, 24, 64), span: 59 } }),
  item('spot-rail', 'Strahlerschiene', 'lighting', [120, 12, 22], [
    box(0, 0, 18, 120, 4, 4, C.blackMetal),
    ...[-45, -15, 15, 45].flatMap((x) => [
      cyl(x, 0, 14, 2, 2, 4, C.blackMetal),
      cyl(x, 0, 4, 9, 9, 10, C.blackMetal, { pitch: 20 }),
      cyl(x, 1.9, 3.7, 7, 7, 0.6, C.shade, { glow: true, pitch: 20 }),
    ]),
  ], { elevation: 228, mount: 'ceiling', light: { ...lamp(0, 2, 2, 70, 70), span: 120 } }),
  item('downlight', 'Einbaustrahler', 'lighting', [9, 9, 1], spot(0), {
    elevation: 249, mount: 'ceiling', keywords: ['Spot', 'Deckenspot', 'Einbauspot', 'Downlight', 'Deckenstrahler'], light: lamp(0, 0, -1, 45, 48) }),
  fittedItem('downlight-row', 'Einbaustrahler, Reihe', 'lighting', [270, 9, 1], spotRow, {
    elevation: 249, mount: 'ceiling', keywords: ['Spots', 'Deckenspots', 'Einbauspots', 'Downlights', 'Deckenstrahler'],
    light: { ...lamp(0, 0, -1, 100, 58), span: 180 } }),
];
