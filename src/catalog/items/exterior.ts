import { C, beam, box, cyl, disc, type Extra, fittedItem, item, lamp, rbox } from '../parts';
import { isPlaceholderId } from './placeholder';
import type { CatalogItem, FitSize, GateLeaf, Part } from '../types';

/**
 * Around the front door and along the street (format 23): canopy, entrance steps, mailbox, house number, lights,
 * awning, fences, gates and garden walls. Most of them take over their real size instead of being stretched: a
 * longer fence gets more posts, higher steps get more of them. `zone` names what a design may color.
 */

/** Powder-coated metal, as most mailboxes, fences and canopies have today. */
const ANTHRACITE = '#3b3f45';
const metal = { finish: 'paint', zone: 'body' } as const;

/** Its digits come from the object's label (see viewer3d/houseNumber.ts). */
export const HOUSE_NUMBER_ID = 'house-number';
/** Shown until the user has entered the own number. */
export const DEFAULT_HOUSE_NUMBER = '1';
/** Objects with a text of their own: placeholders and the house number. */
export const hasLabel = (catalogId: string): boolean => isPlaceholderId(catalogId) || catalogId === HOUSE_NUMBER_ID;
/** What the numerals can show: digits, small letters a–f as in "12a", hyphen and slash. */
export const houseNumberText = (label: string | undefined): string =>
  (label ?? '').toLowerCase().replace(/[^0-9a-f/-]/g, '').slice(0, 6) || DEFAULT_HOUSE_NUMBER;
/** Width of one character and height of the numerals (cm). */
export const NUMERAL = { width: 13, height: 20, depth: 2.4 } as const;

/** The house number as wide as its characters; the 3D view turns the boxes into numerals. */
export function houseNumberItem(base: CatalogItem, label: string | undefined): CatalogItem {
  const text = houseNumberText(label);
  const width = text.length * NUMERAL.width;
  return { ...base, id: `${base.id}|no=${text}`, width, parts: numerals(text) };
}
function numerals(text: string): Part[] {
  const width = text.length * NUMERAL.width;
  return [...text].map((_, i) => box((i + 0.5) * NUMERAL.width - width / 2, 0, 0, NUMERAL.width - 3, NUMERAL.depth, NUMERAL.height, ANTHRACITE, metal));
}

const post = { finish: 'paint', zone: 'trim' } as const;
const steel = { finish: 'steel', zone: 'trim' } as const;
const wood = { finish: 'wood', zone: 'body' } as const;
const plaster = { finish: 'paint', zone: 'body' } as const;
const fixed = { zone: 'fixed' } as const;

// ------------------------------------------------------------ front door

/** Pane of glass on two slim consoles with stainless rods up to the wall. */
export function glassCanopy({ width: w, depth: d, height: h }: FitSize): Part[] {
  const consoles = w > 220 ? [-w / 2 + 25, 0, w / 2 - 25] : [-w / 2 + 25, w / 2 - 25];
  const back = -d / 2;
  const reach = d - 22;
  const rise = Math.max(8, h - 5);
  const length = Math.hypot(reach, rise);
  return [
    box(0, 1, 2, w, d - 2, 1.6, C.glass, { opacity: 0.34, ...fixed }),
    rbox(0, back + 1.5, 0.5, w - 2, 3, 4.5, C.metal, 0.4, steel),
    ...consoles.flatMap((x) => [
      rbox(x, back + 1, 0, 7, 2, h, C.metal, 0.5, steel),
      cyl(x, back + reach / 2 + 1, 3.6 + rise / 2 - length / 2, 1.4, 1.4, length, C.metal, { ...steel, pitch: (Math.atan2(reach, rise) * 180) / Math.PI }),
      cyl(x, back + reach + 1, 0, 4.4, 4.4, 4.6, C.metal, steel),
      cyl(x, back + 14, 0, 4.4, 4.4, 4.6, C.metal, steel),
    ]),
  ];
}

/** Flat canopy with a slim edge and a light on its underside about every 80 cm. */
export function flatCanopy({ width: w, depth: d, height: h }: FitSize): Part[] {
  const lights = Math.max(1, Math.round(w / 80));
  return [
    rbox(0, 0, 0.6, w, d, h - 0.6, ANTHRACITE, 0.6, metal),
    box(0, 0, 0.2, w - 6, d - 6, 0.6, C.white, { finish: 'paint', ...fixed }),
    ...Array.from({ length: lights }, (_, i) => cyl(w * ((i + 0.5) / lights - 0.5), 0, 0, 7, 7, 0.4, C.shade, { glow: true })),
  ];
}

/** Height a single entrance step may have at most (cm). */
const RISER = 18;
/** Entrance steps: from the ground up to the door, the landing at the wall, one more step every 18 cm. */
export function entranceSteps({ width: w, depth: d, height: h }: FitSize): Part[] {
  const count = Math.max(1, Math.ceil(h / RISER - 1e-6));
  const riser = h / count;
  // The landing keeps at least 60 cm (or half the depth), the steps share the rest
  const landing = count === 1 ? d : Math.max(d / 2, Math.min(d, Math.max(60, d - (count - 1) * 32)));
  const tread = count === 1 ? 0 : (d - landing) / (count - 1);
  return Array.from({ length: count }, (_, i): Part[] => {
    const depth = d - i * tread;
    const y = -d / 2 + depth / 2;
    return [
      box(0, y - 0.5, i * riser, w - 2, depth - 1, Math.max(0.5, riser - 3), C.concrete, { finish: 'stone', zone: 'fixed', sharp: true }),
      rbox(0, y, (i + 1) * riser - 3, w, depth, 3, C.potGrey, 0.4, { finish: 'stone', zone: 'top', tread: true }),
    ];
  }).flat();
}

/** Letter flap, name plate and the lock of a mailbox; `y` is its front face. */
const mailFront = (y: number, z: number, w: number, h: number): Part[] => [
  rbox(0, y - 0.3, z + h - 8.5, w - 6, 1.6, 5.5, C.metal, 0.4, steel),
  rbox(0, y - 0.4, z + h - 15, w - 14, 1.2, 3.4, C.white, 0.2, fixed),
  disc(w / 2 - 6, y, z + h / 2 - 5, 2, 0.6, C.metal, steel),
];

// ------------------------------------------------------------ fences, gates and walls

const POST = 6;
/** Posts at both ends and at most every `step` cm in between. */
function posts(w: number, h: number, step: number, size: number, color: string, extra: Extra): Part[] {
  const fields = Math.max(1, Math.ceil((w - size) / step));
  return Array.from({ length: fields + 1 }, (_, i) => rbox(-w / 2 + size / 2 + ((w - size) * i) / fields, 0, 0, size, size, h, color, 0.4, extra));
}

/** Double-bar mesh fence: slim upright bars between pairs of cross bars. */
export function meshFence({ width: w, height: h }: FitSize): Part[] {
  const inner = w - 2 * POST;
  const bars = Math.max(2, Math.round(inner / 10));
  const rows = Math.max(2, Math.round((h - 12) / 40));
  return [
    ...posts(w, h, 250, POST, ANTHRACITE, metal),
    ...Array.from({ length: bars }, (_, i) => box(-inner / 2 + (inner * (i + 0.5)) / bars, 0, 4, 0.7, 0.7, h - 8, ANTHRACITE, metal)),
    ...Array.from({ length: rows + 1 }, (_, i) => box(0, 0, 6 + ((h - 13) * i) / rows, w - POST, 1.6, 0.9, ANTHRACITE, metal)),
  ];
}

/** Modern fence of lying boards with narrow gaps. */
export function boardFence({ width: w, height: h }: FitSize): Part[] {
  const count = Math.max(2, Math.round((h - 5) / 14));
  const step = (h - 5) / count;
  return [
    ...posts(w, h, 180, 8, ANTHRACITE, post),
    ...Array.from({ length: count }, (_, i) => rbox(0, 0, 5 + step * i, w - 2, 2.4, step - 1.6, C.wood, 0.4, wood)),
  ];
}

/** Picket fence: upright laths with a pointed top on two rails. */
export function picketFence({ width: w, height: h }: FitSize): Part[] {
  const count = Math.max(2, Math.round(w / 13));
  const step = w / count;
  return [
    ...posts(w, h - 8, 200, 9, C.offWhite, wood).map((part) => ({ ...part, y: -2.5, d: 5 })),
    ...[h * 0.22, h * 0.7].map((z) => rbox(0, 0.6, z, w, 2.4, 8, C.offWhite, 0.3, { finish: 'lacquer', zone: 'body' })),
    ...Array.from({ length: count }, (_, i) => rbox(-w / 2 + step * (i + 0.5), 2.9, 5, Math.min(8, step - 2), 2, h - 5, C.offWhite, 1, { finish: 'lacquer', zone: 'body' })),
  ];
}

/** Rendered garden wall with a coping stone on top. */
export function gardenWall({ width: w, depth: d, height: h }: FitSize): Part[] {
  const cap = Math.min(5, h / 3);
  return [
    box(0, 0, 0, w, d - 4, h - cap, '#ebe7df', plaster),
    rbox(0, 0, h - cap, w, d, cap, C.potGrey, 0.6, { finish: 'stone', zone: 'top' }),
  ];
}

const GATE_POST = 10;
const GATE_LEAF = { thickness: 4, bottom: 6 } as const;

/** The leaves of a gate between two posts: one, from 180 cm on two that meet in the middle. */
export function gateLeaves({ width: w, height: h }: FitSize): GateLeaf[] {
  const inner = w - 2 * GATE_POST;
  const count = w >= 180 ? 2 : 1;
  const width = inner / count - 1.5;
  const sides = count === 1 ? ([1] as const) : ([1, -1] as const);
  return sides.map((to) => {
    const hinge = -to * (inner / 2 - 0.75);
    return { hinge, to, width, ...GATE_LEAF, height: h - 14, spindle: { x: hinge + to * (width - 2), z: Math.min(100, h * 0.7) + 1 } };
  });
}

/** Gate: posts that stand still and leaves with a handle on both sides that swing open. */
export function gardenGate(size: FitSize): Part[] {
  const { width: w, height: h } = size;
  const parts: Part[] = [-1, 1].map((side) => rbox(side * (w / 2 - GATE_POST / 2), 0, 0, GATE_POST, GATE_POST, h, ANTHRACITE, 0.6, metal));
  gateLeaves(size).forEach(({ hinge, to, width, thickness: d, bottom, height, spindle }, leaf) => {
    const x = hinge + to * (width / 2);
    const bars = Math.max(3, Math.round(width / 11));
    const frame = { ...metal, passable: true, leaf };
    const fitting = { ...steel, passable: true, leaf };
    parts.push(
      ...[bottom, bottom + height - 4].map((z) => box(x, 0, z, width, d, 4, ANTHRACITE, frame)),
      ...[-1, 1].map((side) => box(x + side * (width / 2 - 2), 0, bottom, 4, d, height, ANTHRACITE, frame)),
      ...Array.from({ length: bars }, (_, i) => box(x - width / 2 + 4 + ((width - 8) * (i + 0.5)) / bars, 0, bottom + 2, 2, 2, height - 4, ANTHRACITE, frame)),
      ...[bottom + 8, bottom + height - 17].map((z) => cyl(hinge - to * 0.2, -d / 2 - 0.4, z, 1.6, 1.6, 9, C.metal, fitting)),
    );
    for (const side of [-1, 1]) {
      parts.push(
        rbox(spindle.x, side * (d / 2 + 0.3), spindle.z - 9, 3, 0.6, 13, C.metal, 0.3, fitting),
        box(spindle.x, side * (d / 2 + 1.2), spindle.z - 0.8, 1.6, 2, 1.6, C.metal, { ...fitting, lever: true }),
        rbox(spindle.x - to * 5, side * (d / 2 + 2.2), spindle.z - 0.9, 11.6, 1.4, 1.8, C.metal, 0.6, { ...fitting, lever: true }),
      );
    }
  });
  return parts;
}

// ------------------------------------------------------------ awning

/** Depth (cm) of a rolled-in awning: only its case is left. */
export const AWNING_CASE = 24;
/** Awning: a case on the wall, the cloth sloping down to the front bar and folding arms below it. */
export function awning({ width: w, depth: d, height: h }: FitSize): Part[] {
  const back = -d / 2;
  const depth = Math.min(AWNING_CASE, d);
  const parts: Part[] = [rbox(0, back + depth / 2, h - 18, w, depth, 18, C.white, 5, { finish: 'lacquer', zone: 'trim' })];
  if (d < AWNING_CASE + 20) return parts;
  // From the slot of the case down to the front bar
  const from = { y: back + depth - 6, z: h - 12 };
  const to = { y: d / 2 - 4, z: 8 };
  const stripes = Math.max(3, Math.round(w / 32));
  const inner = w - 14;
  for (let i = 0; i < stripes; i++) {
    parts.push(beam(-inner / 2 + (inner * (i + 0.5)) / stripes, to.y, to.z, from.y, from.z, inner / stripes + 0.05, 0.5, i % 2 ? C.linen : '#8d9298', { finish: 'fabric', zone: i % 2 ? 'accent' : 'textile', sharp: true }));
  }
  parts.push(rbox(0, d / 2 - 4, 3, w - 8, 8, 8, C.white, 2.5, { finish: 'lacquer', zone: 'trim' }));
  for (const side of [-1, 1]) {
    // Folding arm, seen as one slim tube from the case to the bar
    parts.push(beam(side * (w / 2 - 40), to.y - 4, to.z - 4, from.y, from.z - 5, 4, 4, C.white, { finish: 'lacquer', zone: 'trim' }));
  }
  return parts;
}

// ------------------------------------------------------------ balconies and roof terraces

/** Boards laid across `d` cm, one stands on them; `z` is their underside. */
function boards(w: number, d: number, z: number, thick: number): Part[] {
  const count = Math.max(1, Math.round(d / 14.5));
  const step = d / count;
  return Array.from({ length: count }, (_, i) => rbox(0, -d / 2 + step * (i + 0.5), z, w, step - 0.6, thick, C.wood, 0.3, { finish: 'wood', zone: 'top', tread: true }));
}

/** Balcony: a slab with boards on top. The railing is no part of it, it follows the walls (model/platforms.ts). */
export function balconySlab({ width: w, depth: d, height: h }: FitSize): Part[] {
  const deck = Math.min(3, h / 3);
  return [box(0, 0, 0, w, d, h - deck - 0.5, C.offWhite, { ...plaster, hideInPlan: true }), ...boards(w - 4, d - 4, h - deck - 0.5, deck + 0.5)];
}

/** Boards on a slim frame, laid on a flat roof. */
export function roofDeck({ width: w, depth: d, height: h }: FitSize): Part[] {
  const deck = Math.min(3, h / 2);
  return [box(0, 0, 0, w - 1, d - 1, h - deck, ANTHRACITE, { finish: 'paint', zone: 'body', hideInPlan: true }), ...boards(w, d, h - deck, deck)];
}

/** Railing in front of a floor-length window: flat bars between two rails, on four brackets. */
export function julietBalcony({ width: w, depth: d, height: h }: FitSize): Part[] {
  const count = Math.max(2, Math.ceil((w - 4) / 11.5));
  const front = d / 2 - 1.5;
  return [
    rbox(0, front, h - 3, w, 3, 3, ANTHRACITE, 0.4, metal),
    box(0, front, 6, w, 1.4, 3, ANTHRACITE, metal),
    ...Array.from({ length: count + 1 }, (_, i) => box(-w / 2 + 1.5 + ((w - 3) * i) / count, front, 0, i === 0 || i === count ? 3 : 1.2, i === 0 || i === count ? 3 : 1.2, h - 3, ANTHRACITE, metal)),
    ...[-1, 1].flatMap((side) => [8, h - 14].map((z) => box(side * (w / 2 - 1.5), -1.5, z, 3, d - 3, 3, ANTHRACITE, { ...metal, hideInPlan: true }))),
  ];
}

/** Open void: only an area in the plan; the hole and its railing come from model/platforms.ts. */
const voidArea = ({ width: w, depth: d, height: h }: FitSize): Part[] => [box(0, 0, 0, w, d, h, C.offWhite, { opacity: 0.05, zone: 'fixed' })];
export const OPEN_VOID: CatalogItem = fittedItem('open-void', 'Luftraum (Galerie)', 'stairs', [300, 250, 2], voidArea, {
  elevation: -2, platform: { kind: 'void' }, keywords: ['Galerie', 'offene Decke', 'Deckenöffnung', 'Loch in der Decke', 'Empore', 'zweigeschossig'] });

// ------------------------------------------------------------ catalog

export const EXTERIOR_ITEMS: CatalogItem[] = [
  fittedItem('canopy-glass', 'Vordach, Glas', 'exterior', [160, 95, 40], glassCanopy, {
    elevation: 222, againstWall: true, collision: 'parts', keywords: ['Haustürdach', 'Glasvordach', 'Eingang', 'Überdachung'] }),
  fittedItem('canopy-flat', 'Vordach, flach mit Licht', 'exterior', [200, 110, 16], flatCanopy, {
    elevation: 224, againstWall: true, collision: 'parts', keywords: ['Haustürdach', 'Eingang', 'Überdachung'], light: lamp(0, 0, -1, 45, 60) }),
  fittedItem('entrance-steps', 'Eingangsstufen', 'exterior', [160, 120, 34], entranceSteps, {
    elevation: -34, againstWall: true, collision: 'parts', keywords: ['Treppe außen', 'Podest', 'Hauseingang', 'Stufe', 'Eingangspodest'] }),
  item('mailbox-wall', 'Briefkasten (Wand)', 'exterior', [37, 13, 36], [
    rbox(0, -0.5, 0, 37, 12, 36, ANTHRACITE, 1, metal),
    ...mailFront(5.6, 0, 37, 36),
  ], { elevation: 105, againstWall: true, keywords: ['Postkasten', 'Post', 'Zeitung'] }),
  item('mailbox-stand', 'Standbriefkasten mit Zeitungsfach', 'exterior', [45, 24, 125], [
    ...[-1, 1].map((side) => rbox(side * 20.5, 0, 0, 4, 6, 125, C.metal, 0.5, steel)),
    rbox(0, 0, 82, 37, 22, 36, ANTHRACITE, 1, metal),
    ...mailFront(11, 82, 37, 36),
    rbox(0, 0, 68, 37, 22, 1.4, ANTHRACITE, 0.4, metal),
    rbox(0, 0, 79, 37, 22, 3.2, ANTHRACITE, 0.4, metal),
    ...[-1, 1].map((side) => box(side * 17.8, 0, 69, 1.4, 22, 10.4, ANTHRACITE, metal)),
    cyl(0, 2, 70, 7, 7, 1, C.linen, { ...fixed, hideInPlan: true }),
  ], { againstBoundary: true, keywords: ['Postkasten', 'Post', 'Zeitung', 'Briefkastenanlage'] }),
  item(HOUSE_NUMBER_ID, 'Hausnummer', 'exterior', [NUMERAL.width, NUMERAL.depth, NUMERAL.height], numerals(DEFAULT_HOUSE_NUMBER), {
    elevation: 165, againstWall: true, keywords: ['Nummer', 'Ziffer', 'Zahl', 'Adresse'] }),
  item('outdoor-light', 'Außenleuchte, auf und ab', 'exterior', [11, 13, 22], [
    rbox(0, -5.5, 5, 9, 2, 12, ANTHRACITE, 0.6, metal),
    rbox(0, 1, 0.4, 11, 11, 21.2, ANTHRACITE, 1, metal),
    ...[0, 21.6].map((z) => box(0, 1, z, 8, 8, 0.4, C.shade, { glow: true })),
  ], { elevation: 185, againstWall: true, light: lamp(0, 3, -1, 40), keywords: ['Wandlampe außen', 'Up-Down-Leuchte', 'Fassadenleuchte', 'Haustürlampe', 'Lampe'] }),
  item('path-light', 'Wegeleuchte', 'exterior', [16, 16, 65], [
    rbox(0, 0, 0, 16, 16, 1.5, ANTHRACITE, 0.4, metal),
    rbox(0, 0, 1.5, 10, 10, 52, ANTHRACITE, 0.8, metal),
    box(0, 0, 53.5, 9, 9, 7.5, C.shade, { glow: true }),
    rbox(0, 0, 61, 12, 12, 4, ANTHRACITE, 0.6, metal),
  ], { light: lamp(0, 0, 57, 22), keywords: ['Pollerleuchte', 'Gartenlampe', 'Wegbeleuchtung', 'Außenleuchte', 'Lampe'] }),
  fittedItem('awning', 'Markise', 'exterior', [400, 250, 60], awning, {
    elevation: 200, againstWall: true, collision: 'parts', keywords: ['Sonnenschutz', 'Terrassendach', 'Sonnensegel', 'Gelenkarmmarkise'] }),
  fittedItem('balcony', 'Balkon', 'exterior', [360, 150, 22], balconySlab, {
    elevation: -24, againstWall: true, collision: 'parts', platform: { kind: 'slab' }, keywords: ['Austritt', 'Geländer', 'Loggia'] }),
  fittedItem('balcony-posts', 'Balkon auf Stützen', 'exterior', [400, 200, 22], balconySlab, {
    elevation: -24, againstWall: true, collision: 'parts', platform: { kind: 'slab', posts: true }, keywords: ['Austritt', 'Geländer', 'Vorstellbalkon', 'Pfosten'] }),
  fittedItem('roof-terrace', 'Dachterrasse', 'exterior', [400, 300, 8], roofDeck, {
    elevation: 0, againstWall: true, collision: 'parts', platform: { kind: 'slab' }, keywords: ['Terrasse', 'Flachdach', 'Geländer', 'Holzdeck'] }),
  fittedItem('juliet-balcony', 'Französischer Balkon', 'exterior', [136, 10, 92], julietBalcony, {
    elevation: 5, againstWall: true, keywords: ['Fenstergitter', 'Absturzsicherung', 'Geländer', 'bodentiefes Fenster'] }),
  fittedItem('fence-mesh', 'Zaun, Metallstäbe', 'exterior', [250, 6, 100], meshFence, {
    againstBoundary: true, keywords: ['Doppelstabmatte', 'Gartenzaun', 'Einfriedung', 'Gitter'] }),
  fittedItem('fence-boards', 'Zaun, Holz quer', 'exterior', [180, 8, 120], boardFence, {
    againstBoundary: true, keywords: ['Lattenzaun', 'Gartenzaun', 'Rhombus', 'Einfriedung'] }),
  fittedItem('fence-picket', 'Zaun, Latten', 'exterior', [200, 10, 90], picketFence, {
    againstBoundary: true, keywords: ['Lattenzaun', 'Staketenzaun', 'Gartenzaun', 'Landhaus', 'Einfriedung'] }),
  fittedItem('garden-wall', 'Gartenmauer', 'exterior', [300, 24, 100], gardenWall, {
    againstBoundary: true, keywords: ['Mauer', 'Grundstücksmauer', 'Einfriedung', 'Sichtschutz'] }),
  fittedItem('garden-gate', 'Gartentor', 'exterior', [110, 10, 100], gardenGate, {
    againstBoundary: true, collision: 'parts', leaves: gateLeaves, keywords: ['Hoftor', 'Pforte', 'Einfahrtstor', 'Tor', 'Gartentür'] }),
];

/** What can be drawn along a line in the garden, with the color of the line in the plan. */
export const LINE_ITEMS: ReadonlyArray<{ readonly id: string; readonly name: string; readonly color: string }> = [
  { id: 'hedge', name: 'Hecke', color: '#4a7440' },
  { id: 'fence-mesh', name: 'Zaun, Metallstäbe', color: ANTHRACITE },
  { id: 'fence-boards', name: 'Zaun, Holz quer', color: '#9c7349' },
  { id: 'fence-picket', name: 'Zaun, Latten', color: '#b9b2a3' },
  { id: 'garden-wall', name: 'Gartenmauer', color: '#8d8a84' },
];
export const lineItem = (id: string) => LINE_ITEMS.find((entry) => entry.id === id) ?? LINE_ITEMS[0]!;
