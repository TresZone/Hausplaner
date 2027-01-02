import type { PlacedObject } from '../model/types';
import { catalogBase } from './design';
import { objectItem } from './objectItem';
import { C, box, cushion, cyl, lathe, rbox } from './parts';
import { objectCorners, objectSize, planToObjectAxes } from './placement';
import type { CatalogItem, Part } from './types';

/**
 * Decoration that belongs to a piece of furniture: plates on the dining table, books on the sideboard, towels
 * at the bathtub. It is derived from the furniture and never stored; the plan only says where it is wanted
 * (Room.decor, PlacedObject.decor, see model/decor.ts). Plan, 3D view, visit, VR and exports all draw the same
 * parts. Nobody bumps into decoration, and a click on it hits the furniture below.
 */

/** One thing that stands on (or lies in) a piece of furniture. Real cm, relative to the furniture's center. */
export interface DecorPiece {
  readonly name: string;
  /** Name of several of them ("4 Gedecke"); pieces without one come alone. */
  readonly plural?: string;
  /** Space it takes up: center, size and the height it stands on. */
  readonly foot: { readonly x: number; readonly y: number; readonly z: number; readonly w: number; readonly d: number };
  readonly parts: readonly Part[];
}

interface Size {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}
type Rule = (size: Size, item: CatalogItem) => readonly DecorPiece[];

// ------------------------------------------------------------ things

function vase(x: number, y: number, z: number): DecorPiece {
  const body: readonly (readonly [number, number])[] = [
    [0, 0], [0.26, 0], [0.44, 0.14], [0.5, 0.4], [0.44, 0.62], [0.2, 0.82], [0.19, 1], [0.14, 1], [0.13, 0.77], [0, 0.6],
  ];
  const twig = (side: number, i: number): Part[] => [
    cyl(x + side * 2, y, z + 19, 0.42, 0.42, 19 + i * 2, C.leafDark, { pitch: side * 13, rotation: 90 }),
    ...[0, 1, 2].map((n) => ({
      shape: 'sphere' as const,
      x: x + side * (4 + n) + 2.4 * (n % 2 ? 1 : -1),
      y,
      z: z + 30 + i * 2 + n * 3,
      w: 8,
      d: 3,
      h: 1.6,
      color: n === 1 ? C.leafDark : C.leaf,
      rotation: n * 37,
      pitch: side * 15,
    })),
  ];
  return {
    name: 'Vase',
    foot: { x, y, z, w: 16, d: 16 },
    parts: [lathe(x, y, z, 16, 16, 23, C.potGrey, body, { finish: 'ceramic' }), ...[-1, 0, 1].flatMap(twig)],
  };
}

const book = (x: number, y: number, z: number, rotation: number, color: string): Part[] => [
  box(x, y, z, 25, 18, 0.3, color, { rotation }),
  box(x, y, z + 0.3, 24.5, 17.4, 2.1, C.pillow, { rotation, finish: 'paint' }),
  box(x, y, z + 2.4, 25, 18, 0.3, color, { rotation }),
  box(x, y, z + 2.7, 10, 1, 0.05, C.brass, { rotation }),
];

const books = (x: number, y: number, z: number, lower: string, upper: string, turn = 9): DecorPiece => ({
  name: 'Bücher',
  foot: { x, y, z, w: 26, d: 20 },
  parts: [...book(x, y, z, 2, lower), ...book(x + 1, y, z + 2.8, turn, upper)],
});

const candle = (x: number, y: number, z: number): DecorPiece => ({
  name: 'Kerze',
  foot: { x, y, z, w: 15, d: 15 },
  parts: [
    cyl(x, y, z, 15, 15, 1.3, C.walnut),
    cyl(x, y, z + 1.3, 9, 9, 10, C.ceramic),
    cyl(x, y, z + 11.3, 7, 7, 0.2, C.offWhite),
    cyl(x, y, z + 11.4, 0.45, 0.45, 1, C.black),
  ],
});

const drinkingGlass = (x: number, y: number, z: number): Part =>
  lathe(x, y, z, 7.6, 7.6, 10, C.glass, [[0, 0], [0.4, 0], [0.5, 1], [0.47, 1], [0.36, 0.1], [0, 0.1]], { opacity: 0.42 });

const soap = (x: number, y: number, z: number): DecorPiece => ({
  name: 'Seifenspender',
  foot: { x, y, z, w: 6, d: 6 },
  parts: [
    cyl(x, y, z, 6, 6, 12, '#754029', { finish: 'screen' }),
    cyl(x, y, z + 3, 6.08, 6.08, 5.5, C.offWhite),
    cyl(x, y, z + 12, 3, 3, 1.4, C.blackMetal),
    cyl(x, y, z + 13.4, 1, 1, 2.4, C.chrome),
    rbox(x - Math.sign(x) * 1.6, y, z + 15.8, 5.5, 1.5, 0.9, C.blackMetal, 0.35),
  ],
});

const toothbrushes = (x: number, y: number, z: number): DecorPiece => ({
  name: 'Zahnputzbecher',
  foot: { x, y, z, w: 6.8, d: 6.8 },
  parts: [
    cyl(x, y, z, 6.8, 6.8, 9, C.ceramic),
    ...[-1, 1].map((n) => rbox(x + 1.4 * n, y, z + 8.8, 1, 1.3, 9, n === 1 ? C.oak : C.fabricGreen, 0.42, { finish: 'plastic' })),
  ],
});

/** Place mat with plate, napkin, cutlery and glass; `side` 1 = the diner sits in front (+y), −1 behind the table. */
function placeSetting(x: number, y: number, z: number, side: number): DecorPiece {
  const fork = x - 15 * side;
  const knife = x + 15 * side;
  const plate: readonly (readonly [number, number])[] = [
    [0, 0], [0.32, 0], [0.48, 0.76], [0.5, 0.96], [0.49, 1], [0.35, 0.27], [0.3, 0.22], [0, 0.22],
  ];
  return {
    name: 'Gedeck',
    plural: 'Gedecke',
    foot: { x, y, z, w: 43, d: 31 },
    parts: [
      rbox(x, y, z, 43, 31, 0.38, C.fabricGreen, 0.18),
      lathe(x, y, z + 0.38, 25, 25, 2.4, C.ceramic, plate),
      rbox(x, y, z + 0.92, 8, 15, 0.9, C.linen, 0.42, { rotation: side * 5 }),
      rbox(x, y, z + 1.82, 8.25, 2.1, 0.19, C.brass, 0.08, { rotation: side * 5 }),
      box(fork, y + side * 2.7, z + 0.4, 1.15, 15, 0.38, C.chrome, { sharp: true }),
      box(fork, y - side * 5.7, z + 0.4, 2.4, 2.2, 0.36, C.chrome, { sharp: true }),
      ...[-1, 0, 1].map((n) => box(fork + n * 0.97, y - side * 8.6, z + 0.4, 0.38, 3.8, 0.26, C.chrome, { sharp: true })),
      box(knife, y + side * 5, z + 0.4, 1.5, 10, 0.63, C.chrome, { sharp: true }),
      box(knife, y - side * 5, z + 0.52, 1.75, 10, 0.28, C.chrome, { sharp: true }),
      drinkingGlass(x + 17 * side, y - side * 11.2, z + 0.38),
    ],
  };
}

// ------------------------------------------------------------ where they go

/** Space one diner needs along the edge of the table. */
const SEAT_WIDTH = 62;

/** Settings along both long sides: two each on the usual table, more on a longer one. `inset` = edge to middle of the mat. */
function settings(width: number, depth: number, z: number, inset: number): DecorPiece[] {
  const each = Math.max(1, Math.floor(width / SEAT_WIDTH));
  const pitch = Math.max(SEAT_WIDTH, Math.min(68, width / each));
  const y = depth / 2 - inset;
  return Array.from({ length: each }, (_, i) => (i - (each - 1) / 2) * pitch).flatMap((x) =>
    [-1, 1].map((side) => placeSetting(x, side * y, z, side)),
  );
}

const cabinetTop: Rule = ({ width: w, height: h }) => [
  vase(-w * 0.3, 0, h),
  books(w * 0.24, 1, h, C.fabricGreen, C.walnut),
];

const deskTop: Rule = ({ width: w, depth: d, height: h }) => {
  const [x, y] = [-w * 0.27, d * 0.12];
  const [cx, cy] = [w * 0.4, -d * 0.3];
  return [
    {
      name: 'Notizbuch',
      foot: { x, y, z: h, w: 22, d: 23 },
      parts: [
        rbox(x, y, h, 15, 21, 1.4, C.fabricRust, 0.3, { rotation: -6, finish: 'leather' }),
        box(x, y, h + 0.25, 14.8, 20.4, 0.9, C.pillow, { rotation: -6, finish: 'paint' }),
        cyl(x + 9.6, y - 6.5, h + 0.4, 0.9, 0.9, 13, C.blackMetal, { pitch: 90 }),
      ],
    },
    {
      name: 'Stiftebecher',
      foot: { x: cx, y: cy, z: h, w: 8, d: 8 },
      parts: [
        cyl(cx, cy, h, 8, 8, 10, C.potGrey),
        ...[[-1.8, 0.8, C.oak], [1.6, 1.2, C.fabricGreen], [0.4, -1.8, C.blackMetal]].map(([dx, dy, color]) =>
          cyl(cx + Number(dx), cy + Number(dy), h + 1, 0.8, 0.8, 16 + Number(dx), String(color), { pitch: Number(dx) * 2 }),
        ),
      ],
    },
  ];
};

const basin =
  (rim: number, z: number, y: number, brushes = true): Rule =>
  ({ width: w, depth: d, height: h }, item) => {
    const x = w / 2 - rim;
    const top = (z * h) / item.height;
    const back = (y * d) / item.depth;
    return [soap(x, back, top), ...(brushes ? [toothbrushes(-x, back, top)] : [])];
  };

/** A second, coloured cushion in front of every pillow. */
const bedCushions =
  (color: string): Rule =>
  ({ width, depth, height }, item) => {
    const [sx, sy, sz] = [width / item.width, depth / item.depth, height / item.height];
    return item.parts
      .filter((part) => part.shape === 'cushion' && part.color === C.pillow)
      .map((part) => {
        const [x, y, z, w] = [part.x * sx, part.y * sy + 15, part.z * sz + 6, Math.min(part.w * sx - 3, 56)];
        return {
          name: 'Zierkissen',
          plural: 'Zierkissen',
          foot: { x, y, z, w, d: 20 },
          parts: [cushion(x, y, z, w, 17, 32, color, { pitch: 22, rotation: -Math.sign(part.x) * 4 })],
        };
      });
  };

/** By catalog id. The order of the pieces is the order of their names in the app. */
const RULES: Readonly<Record<string, Rule>> = {
  'dining-table': ({ width: w, depth: d, height: h }) => [...settings(w, d, h, 18), vase(0, 0, h)],
  'table-oval': ({ width: w, depth: d, height: h }) => [...settings(w - 50, d, h, 20), vase(0, 0, h)],
  'table-slab-x': ({ width: w, depth: d, height: h }) => [...settings(w, d, h, 24), vase(0, 0, h)],
  'table-slab-star': ({ width: w, depth: d, height: h }) => [...settings(w, d, h, 24), vase(0, 0, h)],
  'table-slab-skid': ({ width: w, depth: d, height: h }) => [...settings(w, d, h, 22), vase(0, 0, h)],
  'table-slab-large': ({ width: w, depth: d, height: h }) => [...settings(w, d, h, 26), vase(0, 0, h)],
  'round-table': ({ depth: d, height: h }) => [...[-1, 1].map((side) => placeSetting(0, side * (d / 2 - 28), h, side)), vase(0, 0, h)],
  'coffee-table': ({ width: w, height: h }) => [books(-w * 0.11, 1, h, C.darkGrey, C.fabricRust, -8), candle(w * 0.2, -3, h)],
  'coffee-table-round': ({ width: w, height: h }) => [books(-w * 0.15, 1, h, C.darkGrey, C.fabricRust, -8), candle(w * 0.23, -3, h)],
  // The two tables have different heights (35 and 43 cm)
  'table-pair': ({ width: w, height: h }) => [
    books(-w * 0.27, 0, (h * 35) / 43, C.darkGrey, C.fabricRust, -8),
    candle(w * 0.3, 0, h),
  ],
  sideboard: cabinetTop,
  'console-slats': cabinetTop,
  dresser: cabinetTop,
  'tv-board': ({ width: w, height: h }) => [books(-w * 0.36, 0, h * 0.4, C.fabricGreen, C.linen, -5)],
  'kitchen-island': ({ height: h }) => [
    {
      name: 'Schneidebrett',
      foot: { x: 0, y: 0, z: h, w: 41, d: 26 },
      parts: [rbox(0, 0, h, 41, 26, 2, C.oak, 1), cyl(9, 0, h + 2, 9, 9, 12, C.ceramic)],
    },
  ],
  nightstand: ({ width: w, depth: d, height: h }) => [
    {
      name: 'Buch',
      foot: { x: -w * 0.16, y: d * 0.27, z: h, w: 20, d: 14 },
      parts: [
        box(-w * 0.16, d * 0.27, h, 19, 12.5, 0.3, C.fabricBlue, { rotation: 4 }),
        box(-w * 0.16, d * 0.27, h + 0.3, 18.6, 12, 1.8, C.pillow, { rotation: 4, finish: 'paint' }),
        box(-w * 0.16, d * 0.27, h + 2.1, 19, 12.5, 0.3, C.fabricBlue, { rotation: 4 }),
      ],
    },
    { name: 'Wasserglas', foot: { x: w * 0.34, y: d * 0.27, z: h, w: 8, d: 8 }, parts: [drinkingGlass(w * 0.34, d * 0.27, h)] },
  ],
  desk: deskTop,
  'standing-desk': deskTop,
  'wall-desk': ({ width: w, height: h }) => [candle(-w * 0.36, 0, (h * 77) / 150)],
  'garden-table': ({ width: w, height: h }) => {
    const x = w * 0.18;
    const post = (dx: number, dy: number) => box(dx * 6.5, dy * 6.5, h + 1.2, 1, 1, 22, C.blackMetal);
    return [
      {
        name: 'Windlicht',
        foot: { x: 0, y: 0, z: h, w: 15, d: 15 },
        parts: [
          box(0, 0, h, 15, 15, 1.2, C.blackMetal),
          ...[-1, 1].flatMap((dx) => [-1, 1].map((dy) => post(dx, dy))),
          box(0, 0, h + 23.2, 15, 15, 1.2, C.blackMetal),
          cyl(0, 0, h + 1.2, 7, 7, 11, C.linen, { finish: 'plastic' }),
          cyl(0, 0, h + 12.2, 0.45, 0.45, 1, C.black),
        ],
      },
      {
        name: 'Tablett mit Gläsern',
        foot: { x, y: 0, z: h, w: 26, d: 26 },
        parts: [
          cyl(x, 0, h, 26, 26, 1.4, C.walnut),
          ...[[-5.5, -4.5], [5.5, -4], [0, 5.5]].map(([dx, dy]) => drinkingGlass(x + dx!, dy!, h + 1.4)),
        ],
      },
    ];
  },
  washbasin: basin(5, 84, -10),
  'washbasin-double': basin(5, 84, -10),
  'washbasin-vanity': basin(8, 85, -8),
  handbasin: basin(3.4, 88, -3, false),
  'bathtub-freestanding': ({ width: w, depth: d, height: h }) => {
    const x = -w * 0.26;
    return [
      {
        name: 'Wannenbrett mit Handtüchern',
        foot: { x, y: 0, z: h, w: 22, d },
        parts: [
          ...[-1, 0, 1].map((n) => rbox(x + n * 7.2, 0, h, 6.8, d, 1.8, C.walnut, 0.5)),
          ...[-1, 1].map((n) => box(x, n * (d / 2 - 11), h - 2, 21, 3, 2, C.walnut)),
          ...[-1, 1].map((n) => rbox(x, -15, h + 1.8 + (n + 1) * 1.8, 18, 26, 3.7, n === 1 ? C.towel : C.towelBlue, 1.7)),
          cyl(x - 2, 16, h + 1.8, 9, 9, 9, C.potGrey),
          cyl(x - 2, 16, h + 10.8, 7.8, 7.8, 0.12, C.linen),
          cyl(x - 2, 16, h + 10.9, 0.45, 0.45, 1, C.black),
        ],
      },
    ];
  },
  'boxspring-bed': bedCushions(C.fabricBlue),
  'double-bed': bedCushions(C.linen),
  'single-bed': bedCushions(C.linen),
};

// ------------------------------------------------------------ decoration of a placed object

/** Everything that could stand on this piece of furniture, whether or not something is in the way. */
export function decorPieces(object: PlacedObject): readonly DecorPiece[] {
  const item = objectItem(object);
  const rule = RULES[catalogBase(item)];
  if (!rule) return [];
  const size = objectSize(object, item);
  const taken: DecorPiece['foot'][] = [];
  return rule(size, item).filter(({ foot }) => {
    // Small furniture has no room for everything
    const inside = Math.abs(foot.x) + foot.w / 2 <= size.width / 2 + 1 && Math.abs(foot.y) + foot.d / 2 <= size.depth / 2 + 1;
    const free = !taken.some((other) => overlaps(foot, other));
    if (inside && free) taken.push(foot);
    return inside && free;
  });
}

type Rect = Pick<DecorPiece['foot'], 'x' | 'y' | 'w' | 'd'>;
const overlaps = (a: Rect, b: Rect) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.d + b.d) / 2;

/** Parts this close to the bottom of an object are what it stands on (cm). */
const BASE_HEIGHT = 3;

/** Rectangle on which `other` stands, in the axes of `host` (a vase counts with its foot, not with its leaves). */
function standsOn(host: PlacedObject, other: PlacedObject): Rect {
  const item = objectItem(other);
  const base = item.parts.filter((part) => part.z * other.scale.z < BASE_HEIGHT);
  const share = (half: (part: Part) => number, full: number) => (base.length ? Math.min(1, Math.max(...base.map(half)) / (full / 2)) : 1);
  const foot = {
    ...other,
    scale: {
      ...other.scale,
      x: other.scale.x * share((part) => Math.abs(part.x) + part.w / 2, item.width),
      y: other.scale.y * share((part) => Math.abs(part.y) + part.d / 2, item.depth),
    },
  };
  const corners = objectCorners(foot).map((corner) => planToObjectAxes(host, corner));
  const [xs, ys] = [corners.map((p) => p.x), corners.map((p) => p.y)];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, d: y1 - y0 };
}

/** The pieces that find room: whatever the user placed on the furniture wins over automatic decoration. */
export function freeDecorPieces(object: PlacedObject, objects: readonly PlacedObject[]): readonly DecorPiece[] {
  const pieces = decorPieces(object);
  if (pieces.length === 0) return pieces;
  const reach = Math.hypot(object.scale.x * 300, object.scale.y * 300);
  return pieces.filter(
    ({ foot }) =>
      !objects.some(
        (other) =>
          other.id !== object.id &&
          Math.abs(other.elevation - object.elevation - foot.z) < 3 &&
          Math.hypot(other.position.x - object.position.x, other.position.y - object.position.y) < reach &&
          overlaps(foot, standsOn(object, other)),
      ),
  );
}

/** "4 Gedecke, Vase" */
export function describePieces(pieces: readonly DecorPiece[]): string {
  const counts = new Map<string, { piece: DecorPiece; count: number }>();
  for (const piece of pieces) {
    const entry = counts.get(piece.name);
    if (entry) entry.count++;
    else counts.set(piece.name, { piece, count: 1 });
  }
  return [...counts.values()].map(({ piece, count }) => (count > 1 && piece.plural ? `${count} ${piece.plural}` : piece.name)).join(', ');
}

const built = new Map<string, CatalogItem>();
const BUILT_LIMIT = 200;

/**
 * The pieces as one model at the furniture's real size (never stretched with it). Furniture of the same size
 * with the same pieces shares the model, so it is drawn with instancing like the furniture itself.
 */
export function decorItem(object: PlacedObject, pieces: readonly DecorPiece[]): CatalogItem {
  const { width, depth, height } = objectSize(object);
  const size = [width, depth, height].map((value) => Math.round(value * 10) / 10);
  const spots = pieces.map(({ foot }) => `${Math.round(foot.x)}_${Math.round(foot.y)}_${Math.round(foot.z)}`).join('.');
  const id = `decoration-${catalogBase(objectItem(object))}-${size.join('x')}-${spots}`;
  let item = built.get(id);
  if (!item) {
    item = { id, name: 'Deko', category: 'decor', width, depth, height, parts: pieces.flatMap((piece) => piece.parts) };
    if (built.size >= BUILT_LIMIT) built.clear();
    built.set(id, item);
  }
  return item;
}
