import { C, box, cyl, disc, item, lathe, rbox } from '../parts';
import type { Extra } from '../parts';
import type { CatalogItem, DeviceKey, Part } from '../types';

/**
 * Switches, sockets and controls on the wall. Sizes follow the usual German flush-mounted range: frames of 81 mm,
 * 71 mm from box to box, switches with their middle at 105 cm and sockets at 30 cm above the floor.
 * What a switch operates is worked out in model/switches.ts; `device.keys` only says where its keys are.
 */

const FRAME = 8.1;
/** From box to box in a frame with several units. */
const STEP = 7.1;
const DEPTH = 1.4;
/** Middle of a switch and of a socket above the finished floor. */
const SWITCH_MIDDLE = 105;
const SOCKET_MIDDLE = 30;
const PRINT = '#8b9096';
const HOLE = '#1b1d20';
/** Purer than a painted wall, so that a switch shows on it. */
const WHITE = '#ffffff';
const SHADOW_GAP = '#6f7378';

const body: Extra = { zone: 'body', finish: 'lacquer' };
const printed: Extra = { zone: 'fixed', finish: 'paint', hideInPlan: true };

/**
 * Frame around `columns` × `rows` units, its lower left corner at x = −width / 2, z = 0. It stands on a narrow dark
 * plate: the fine line of shadow around it that makes a white switch stand out from a white wall.
 */
const frame = (columns: number, rows = 1, depth = DEPTH): Part[] => [
  box(0, -depth / 2 + 0.15, 0, frameSize(columns), 0.3, frameSize(rows), SHADOW_GAP, printed),
  rbox(0, -depth / 2 + 0.5, 0.17, frameSize(columns) - 0.34, 0.6, frameSize(rows) - 0.34, WHITE, 0.25, body),
];
const frameSize = (units: number): number => Math.round((FRAME + (units - 1) * STEP) * 10) / 10;
/** Middle of unit `i` of `count`, from the left or from the bottom. */
const unitX = (i: number, count: number): number => (i - (count - 1) / 2) * STEP;
const unitZ = (i: number): number => FRAME / 2 + i * STEP;

/** Flat key in front of the frame, very slightly tilted like a real rocker. */
const key = (x: number, z: number, w = 6.2, h = 6.2): Part => rbox(x, 0.35, z - h / 2, w, 0.5, h, WHITE, 0.15, { ...body, hideInPlan: true });

/** Arrow on a key of a shutter switch, in three steps: small enough to look like a triangle. */
const arrow = (x: number, z: number, up: boolean): Part[] => [1.15, 0.75, 0.35].map((w, i) =>
  box(x, 0.62, z - 0.15 + (up ? i - 1 : 1 - i) * 0.3, w, 0.06, 0.3, PRINT, printed));

/** German socket (Schuko): dish with rim, two holes and the two earth clips. */
function outlet(x: number, z: number): Part[] {
  const dish: [number, number][] = [[0, 0.8], [0.4, 0.8], [0.43, 0], [0.5, 0], [0.5, 1]];
  return [
    lathe(x, 0.25, z - 0.4, 5.2, 5.2, 0.8, WHITE, dish, { ...body, pitch: 90, hideInPlan: true }),
    ...[-0.95, 0.95].map((dx) => disc(x + dx, 0.09, z, 0.62, 0.1, HOLE, printed)),
    ...[-1.9, 1.9].map((dz) => box(x, 0.13, z + dz - 0.2, 0.55, 0.24, 0.4, C.metal, { zone: 'fixed', hideInPlan: true })),
  ];
}

/** Numbers as on a display: seven strokes per digit. */
const STROKES: Record<string, readonly number[]> = {
  '0': [0, 1, 2, 4, 5, 6], '1': [2, 5], '2': [0, 2, 3, 4, 6], '3': [0, 2, 3, 5, 6], '4': [1, 2, 3, 5],
  '5': [0, 1, 3, 5, 6], '6': [0, 1, 3, 4, 5, 6], '7': [0, 2, 5], '8': [0, 1, 2, 3, 4, 5, 6], '9': [0, 1, 2, 3, 5, 6],
};
function digits(text: string, x: number, y: number, z: number, height: number, color: string): Part[] {
  const w = height * 0.5, line = height * 0.11, gap = height * 0.24;
  const left = x - (text.length * w + (text.length - 1) * gap) / 2;
  return [...text].flatMap((digit, i) => {
    const cx = left + i * (w + gap) + w / 2;
    const half = height / 2;
    const flat = (level: number): Part => box(cx, y, z + level - line / 2, w * 0.8, 0.06, line, color, printed);
    const upright = (side: number, from: number): Part => box(cx + side * (w / 2 - line / 2), y, z + from + line * 0.6, line, 0.06, half - line * 1.2, color, printed);
    const strokes = [flat(height), upright(-1, half), upright(1, half), flat(half), upright(-1, 0), upright(1, 0), flat(0)];
    return (STROKES[digit] ?? []).map((index) => strokes[index]!);
  });
}

const light = (x: number, z: number, lights?: DeviceKey['lights'], w = 7, h = 7): DeviceKey => ({ kind: 'light', x, z, w, h, ...(lights ? { lights } : {}) });
const shade = (x: number, z: number, shades?: DeviceKey['shades'], w = 7, h = 7): DeviceKey => ({ kind: 'shade', x, z, w, h, ...(shades ? { shades } : {}) });
/** Key of a shutter switch: up above, down below, a fine line in between. */
const shutterKey = (x: number, z: number): Part[] => [
  key(x, z + 1.6, 6.2, 3), key(x, z - 1.6, 6.2, 3), ...arrow(x, z + 1.6, true), ...arrow(x, z - 1.6, false),
];

const wall = (elevation: number, keywords: readonly string[]) => ({ againstWall: true, elevation, keywords });
const switchAt = SWITCH_MIDDLE - FRAME / 2;
const socketAt = SOCKET_MIDDLE - FRAME / 2;
const CENTER = FRAME / 2;

const device = (entry: CatalogItem, symbol: NonNullable<CatalogItem['device']>['symbol'], keys: readonly DeviceKey[] = []): CatalogItem => ({ ...entry, device: { symbol, keys } });

export const SWITCH_ITEMS: CatalogItem[] = [
  device(item('light-switch', 'Lichtschalter', 'switches', [FRAME, DEPTH, FRAME], [...frame(1), key(0, CENTER)],
    wall(switchAt, ['Schalter', 'Wippschalter', 'Ausschalter', 'Wechselschalter', 'Taster', 'Licht'])), 'switch', [light(0, CENTER)]),
  device(item('light-switch-double', 'Doppelschalter', 'switches', [FRAME, DEPTH, FRAME], [...frame(1), key(-1.6, CENTER, 3), key(1.6, CENTER, 3)],
    wall(switchAt, ['Serienschalter', 'Lichtschalter zweifach', 'Licht'])), 'switch',
    [light(-1.75, CENTER, 'main', 3.5), light(1.75, CENTER, 'accent', 3.5)]),
  device(item('light-switch-triple', 'Lichtschalter, dreifach', 'switches', [frameSize(3), DEPTH, FRAME],
    [...frame(3), ...[0, 1, 2].map((i) => key(unitX(i, 3), CENTER))],
    wall(switchAt, ['Dreifachschalter', 'Schalterkombination', 'Licht'])), 'switch',
    [light(unitX(0, 3), CENTER, 'main'), light(unitX(1, 3), CENTER, 'accent'), light(unitX(2, 3), CENTER)]),
  device(item('light-dimmer', 'Dimmer', 'switches', [FRAME, 2.2, FRAME], [
    ...frame(1, 1, 2.2),
    disc(0, 0.2, CENTER, 4.4, 1.8, WHITE, { ...body, hideInPlan: true }),
    box(0, 1.08, CENTER + 1, 0.25, 0.04, 0.9, PRINT, printed),
  ], wall(switchAt, ['Drehdimmer', 'Lichtschalter', 'Helligkeit'])), 'switch', [{ kind: 'dimmer', x: 0, z: CENTER, w: 7, h: 7 }]),
  device(item('shutter-switch', 'Rollladenschalter', 'switches', [FRAME, DEPTH, FRAME], [...frame(1), ...shutterKey(0, CENTER)],
    wall(switchAt, ['Jalousieschalter', 'Rolladenschalter', 'Rollo', 'Raffstore', 'Taster'])), 'shade', [shade(0, CENTER)]),
  device(item('light-shutter-switch', 'Licht- und Rollladenschalter', 'switches', [frameSize(2), DEPTH, FRAME],
    [...frame(2), key(unitX(0, 2), CENTER), ...shutterKey(unitX(1, 2), CENTER)],
    wall(switchAt, ['Kombination', 'Jalousieschalter', 'Rolladenschalter', 'Lichtschalter'])), 'switch',
    [light(unitX(0, 2), CENTER), shade(unitX(1, 2), CENTER)]),
  device(item('switch-socket', 'Lichtschalter mit Steckdose', 'switches', [FRAME, DEPTH, frameSize(2)],
    [...frame(1, 2), key(0, unitZ(1)), ...outlet(0, unitZ(0))],
    wall(SWITCH_MIDDLE - unitZ(1), ['Kombination', 'Schalter-Steckdosen-Kombination', 'Schuko'])), 'switch', [light(0, unitZ(1))]),
  device(item('smart-panel', 'Smart-Home-Bedienfeld', 'switches', [18, 1.6, 11.5], [
    rbox(0, -0.1, 0, 18, 1.4, 11.5, C.black, 0.5, body),
    box(0, 0.62, 0.6, 16.8, 0.1, 10.3, C.screen, { zone: 'fixed', hideInPlan: true }),
    rbox(-4.3, 0.7, 1.2, 7.6, 0.08, 6.6, '#e9b45c', 0.03, printed),
    disc(-4.3, 0.76, 4.9, 2.2, 0.06, '#fff4dc', printed),
    box(-4.3, 0.76, 3, 1, 0.06, 0.7, '#fff4dc', printed),
    rbox(4.3, 0.7, 1.2, 7.6, 0.08, 6.6, '#4f7f9c', 0.03, printed),
    ...[0, 1, 2, 3].map((i) => box(4.3, 0.76, 2.7 + i * 1.1, 4, 0.06, 0.55, '#e8f1f5', printed)),
    ...digits('21', -6.4, 0.7, 8.7, 1.5, '#e9edf0'),
    box(3.6, 0.7, 9.2, 8.6, 0.06, 0.4, '#6c747c', printed),
  ], wall(118, ['Touchpanel', 'Zentralschalter', 'Alles aus', 'Zentral aus', 'KNX', 'Tablet', 'Haussteuerung', 'Szenen'])), 'switch',
    [light(-4.3, 4.5, 'house', 8.4, 8), shade(4.3, 4.5, 'house', 8.4, 8)]),
  device(item('socket', 'Steckdose', 'switches', [FRAME, DEPTH, FRAME], [...frame(1), ...outlet(0, CENTER)],
    wall(socketAt, ['Schuko', 'Steckdose einfach', 'Strom'])), 'socket'),
  device(item('socket-double', 'Steckdose, zweifach', 'switches', [frameSize(2), DEPTH, FRAME],
    [...frame(2), ...[0, 1].flatMap((i) => outlet(unitX(i, 2), CENTER))], wall(socketAt, ['Doppelsteckdose', 'Schuko', 'Strom'])), 'socket'),
  device(item('socket-triple', 'Steckdose, dreifach', 'switches', [frameSize(3), DEPTH, FRAME],
    [...frame(3), ...[0, 1, 2].flatMap((i) => outlet(unitX(i, 3), CENTER))], wall(socketAt, ['Dreifachsteckdose', 'Schuko', 'Strom'])), 'socket'),
  device(item('socket-usb', 'Steckdose mit USB-Lader', 'switches', [frameSize(2), DEPTH, FRAME], [
    ...frame(2), ...outlet(unitX(0, 2), CENTER), key(unitX(1, 2), CENTER),
    ...[-0.9, 0.9].map((dz) => rbox(unitX(1, 2), 0.6, CENTER + dz - 0.17, 1.1, 0.06, 0.34, HOLE, 0.02, printed)),
  ], wall(socketAt, ['USB', 'USB-C', 'Ladegerät', 'Handy laden', 'Schuko'])), 'socket'),
  device(item('socket-outdoor', 'Außensteckdose', 'switches', [8.4, 5.2, 9.4], [
    rbox(0, -0.8, 0, 8.4, 3.6, 9.4, C.grey, 0.8, body),
    rbox(0, 1.6, 0.7, 7, 1.4, 7.6, C.grey, 0.5, { ...body, hideInPlan: true }),
    cyl(0, 1.5, 8.1, 7.4, 0.9, 0.9, C.darkGrey, { zone: 'fixed', hideInPlan: true }),
  ], wall(40, ['Feuchtraumsteckdose', 'Klappdeckel', 'Garten', 'Terrasse', 'Schuko', 'Strom'])), 'socket'),
  device(item('data-socket', 'Netzwerk- und TV-Dose', 'switches', [frameSize(2), DEPTH, FRAME], [
    ...frame(2), key(unitX(0, 2), CENTER), key(unitX(1, 2), CENTER),
    ...[-1.35, 1.35].map((dx) => box(unitX(0, 2) + dx, 0.6, CENTER - 0.7, 1.4, 0.08, 1.2, HOLE, printed)),
    ...[-1.35, 1.35].map((dx) => disc(unitX(1, 2) + dx, 0.62, CENTER, 1.3, 0.1, C.metal, { zone: 'fixed', hideInPlan: true })),
    ...[-1.35, 1.35].map((dx) => disc(unitX(1, 2) + dx, 0.66, CENTER, 0.7, 0.06, HOLE, printed)),
  ], wall(socketAt, ['LAN', 'Internet', 'Antennendose', 'SAT', 'Fernsehen', 'RJ45'])), 'data'),
  device(item('room-thermostat', 'Raumthermostat', 'switches', [FRAME, 1.8, FRAME], [
    ...frame(1, 1, 1.8),
    disc(0, 0.15, CENTER, 6.6, 1, WHITE, { ...body, hideInPlan: true }),
    disc(0, 0.7, CENTER, 5.6, 0.2, C.screen, { zone: 'fixed', hideInPlan: true }),
    ...digits('21', -0.25, 0.83, CENTER - 0.8, 1.7, '#eef1f3'),
    disc(1.55, 0.82, CENTER + 0.85, 0.42, 0.06, '#eef1f3', printed),
    box(0, 0.82, CENTER - 1.75, 1.8, 0.06, 0.16, '#e88a4a', printed),
  ], wall(switchAt + 25, ['Thermostat', 'Temperaturregler', 'Heizung', 'Fußbodenheizung', 'Klima'])), 'climate'),
  device(item('intercom', 'Video-Sprechanlage', 'switches', [14, 2.2, 21], [
    rbox(0, -0.2, 0, 14, 1.8, 21, WHITE, 0.6, body),
    box(0, 0.74, 7.4, 12, 0.1, 9, C.screen, { zone: 'fixed', hideInPlan: true }),
    rbox(-3.6, 0.8, 2.2, 3, 0.3, 3, WHITE, 0.1, { ...body, hideInPlan: true }),
    rbox(0, 0.8, 2.2, 3, 0.3, 3, WHITE, 0.1, { ...body, hideInPlan: true }),
    rbox(3.6, 0.8, 2.2, 3, 0.3, 3, WHITE, 0.1, { ...body, hideInPlan: true }),
    disc(-3.6, 0.98, 3.7, 1, 0.08, '#4f9a62', printed),
    box(0, 0.98, 3.3, 1, 0.06, 0.8, PRINT, printed),
    disc(3.6, 0.98, 3.7, 1, 0.08, PRINT, printed),
    ...[0, 1, 2, 3].map((i) => box(0, 0.72, 17.6 + i * 0.6, 3.6, 0.06, 0.25, PRINT, printed)),
  ], wall(140, ['Gegensprechanlage', 'Türsprechanlage', 'Türöffner', 'Haustelefon', 'Klingel innen', 'Monitor'])), 'bell'),
  device(item('doorbell', 'Klingel mit Kamera', 'switches', [9, 2, 17], [
    rbox(0, -0.25, 0, 9, 1.5, 17, C.metal, 0.4, { zone: 'trim', finish: 'steel' }),
    disc(0, 0.65, 13.2, 4, 0.3, C.black, { zone: 'fixed', hideInPlan: true }),
    disc(0, 0.85, 13.2, 1.6, 0.12, C.darkGlass, printed),
    disc(0, 0.72, 4.2, 3, 0.4, WHITE, { zone: 'fixed', finish: 'lacquer', hideInPlan: true }),
    ...[0, 1, 2].map((i) => box(0, 0.53, 7.8 + i * 0.8, 4, 0.06, 0.3, HOLE, printed)),
  ], wall(112, ['Türklingel', 'Haustürklingel', 'Videoklingel', 'Gegensprechanlage', 'Eingang'])), 'bell'),
  device(item('smoke-detector', 'Rauchmelder', 'switches', [11, 11, 4.2], [
    cyl(0, 0, 3.4, 11, 11, 0.8, WHITE, { zone: 'body', finish: 'lacquer' }),
    cyl(0, 0, 1.2, 9.6, 9.6, 2.2, WHITE, { zone: 'body', finish: 'lacquer' }),
    cyl(0, 0, 0.4, 7.4, 7.4, 0.8, WHITE, { zone: 'body', finish: 'lacquer' }),
    cyl(0, 0, 0, 1.6, 1.6, 0.4, PRINT, { zone: 'fixed' }),
  ], { mount: 'ceiling', elevation: 245.8, keywords: ['Rauchwarnmelder', 'Feuermelder', 'Brandmelder', 'Decke'] }), 'sensor'),
];
