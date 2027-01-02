import type { CatalogItem, CategoryId, Corner, Finish, FitSize, Hollow, LampLight, Part, RoofElementKind, Seat, StairInfo } from './types';

/**
 * Building blocks for catalog items: colors with their surface type, part helpers and recurring
 * pieces (legs, handles, taps, cushions). All sizes in cm, see types.ts for the coordinate system.
 */

// ------------------------------------------------------------ colors

export const C = {
  wood: '#b98d62',
  lightWood: '#d8bc94',
  darkWood: '#6e5340',
  oak: '#c49a6c',
  walnut: '#7a5236',
  white: '#f1efea',
  offWhite: '#e4dfd6',
  grey: '#9aa0a6',
  darkGrey: '#4a4f55',
  black: '#2c2e33',
  metal: '#b8bcc0',
  chrome: '#d9dde1',
  blackMetal: '#34373c',
  brass: '#c2a167',
  fabricBlue: '#7d93ad',
  fabricGrey: '#a3a39d',
  fabricSand: '#cdbba2',
  fabricGreen: '#7f9479',
  fabricRust: '#b06f4f',
  velvet: '#5d6f86',
  velvetGreen: '#3f625c',
  fabricSlate: '#5f656c',
  linen: '#ece7dd',
  pillow: '#fbfaf7',
  blanket: '#8fa6b8',
  towel: '#d9d2c6',
  towelBlue: '#9fb3c4',
  ceramic: '#f8f8f6',
  water: '#a9cbe0',
  glass: '#cfe3ee',
  darkGlass: '#20262c',
  leaf: '#5f8f4e',
  leafDark: '#4a7440',
  leafLight: '#7fa864',
  bark: '#6b5443',
  pot: '#b8673f',
  potGrey: '#8d8a84',
  soil: '#5b4636',
  shade: '#f6ecd6',
  rug: '#c9a98b',
  rugBlue: '#8aa0b5',
  rugEdge: '#a8876a',
  screen: '#1f2226',
  stone: '#c7c2b8',
  marble: '#e8e5df',
  concrete: '#a9a6a0',
  canvas: '#e8dcc0',
  leather: '#7a4b2e',
  mirror: '#d9e4ea',
  fridgeDoor: '#c9cdd1',
  hob: '#1b1d20',
  rattan: '#c8a16a',
  fire: '#ffb35c',
  ember: '#4a342a',
} as const;

/** Surface type for the "Realistisch" view, derived from the colors above (a part can override it). */
const FINISH_BY_COLOR: Record<string, Finish> = {
  [C.wood]: 'wood', [C.lightWood]: 'wood', [C.darkWood]: 'wood', [C.oak]: 'wood', [C.walnut]: 'wood', '#9c7b5a': 'wood',
  [C.bark]: 'wood',
  [C.white]: 'lacquer', [C.offWhite]: 'lacquer',
  [C.grey]: 'plastic', [C.darkGrey]: 'plastic', [C.black]: 'plastic',
  // Polished taps and handles, satin steel for appliances, powder-coated black frames
  [C.chrome]: 'chrome', [C.brass]: 'chrome', [C.metal]: 'steel', [C.fridgeDoor]: 'steel', [C.blackMetal]: 'plastic',
  [C.mirror]: 'mirror',
  [C.fabricBlue]: 'fabric', [C.fabricGrey]: 'fabric', [C.fabricSand]: 'fabric', [C.fabricGreen]: 'fabric',
  [C.fabricRust]: 'fabric', [C.velvet]: 'fabric', [C.velvetGreen]: 'fabric', [C.fabricSlate]: 'fabric', [C.linen]: 'fabric', [C.pillow]: 'fabric', [C.blanket]: 'fabric',
  [C.towel]: 'fabric', [C.towelBlue]: 'fabric', [C.rug]: 'fabric', [C.rugBlue]: 'fabric', [C.rugEdge]: 'fabric',
  [C.canvas]: 'fabric', [C.shade]: 'fabric', [C.rattan]: 'fabric', '#d9cfbf': 'fabric',
  [C.leather]: 'leather',
  [C.ceramic]: 'ceramic', [C.water]: 'water', [C.glass]: 'glass', [C.darkGlass]: 'glass',
  [C.leaf]: 'plant', [C.leafDark]: 'plant', [C.leafLight]: 'plant', [C.pot]: 'terracotta', [C.soil]: 'terracotta',
  [C.potGrey]: 'stone',
  [C.screen]: 'screen', [C.hob]: 'screen', [C.stone]: 'stone', [C.marble]: 'stone', [C.concrete]: 'stone',
};

export function partFinish(part: Part): Finish {
  return part.finish ?? FINISH_BY_COLOR[part.color] ?? 'paint';
}

// ------------------------------------------------------------ part helpers

export type Extra = Pick<Part, 'zone' | 'pull' | 'opacity' | 'glow' | 'hideInPlan' | 'finish' | 'radius' | 'pitch' | 'rotation' | 'sharp' | 'passable' | 'role' | 'tread' | 'leaf' | 'lever' | 'slab'>;

export const box = (x: number, y: number, z: number, w: number, d: number, h: number, color: string, extra: Extra = {}): Part => ({
  shape: 'box', x, y, z, w, d, h, color, ...extra,
});
/** Box with rounded edges (radius in cm) in every look: cushions, mattresses, appliances. */
export const rbox = (x: number, y: number, z: number, w: number, d: number, h: number, color: string, radius: number, extra: Extra = {}): Part => ({
  shape: 'box', x, y, z, w, d, h, color, radius, ...extra,
});
export const cyl = (x: number, y: number, z: number, w: number, d: number, h: number, color: string, extra: Extra = {}): Part => ({
  shape: 'cylinder', x, y, z, w, d, h, color, ...extra,
});
export const ball = (x: number, y: number, z: number, w: number, d: number, h: number, color: string, extra: Extra = {}): Part => ({
  shape: 'sphere', x, y, z, w, d, h, color, ...extra,
});
export const cone = (x: number, y: number, z: number, w: number, d: number, h: number, color: string, extra: Extra = {}): Part => ({
  shape: 'cone', x, y, z, w, d, h, color, ...extra,
});
/** Pillow / cushion: puffy in the middle, thin at the seam, almost square from above. */
export const cushion = (x: number, y: number, z: number, w: number, d: number, h: number, color: string, extra: Extra = {}): Part => ({
  shape: 'cushion', x, y, z, w, d, h, color, ...extra,
});
/** Rounded block or bowl: footprint with rounded corners, optionally hollow on top. */
export const prism = (
  x: number, y: number, z: number, w: number, d: number, h: number, color: string,
  options: { corners?: readonly Corner[]; radius?: number; hollow?: Hollow } & Extra = {},
): Part => ({ shape: 'prism', x, y, z, w, d, h, color, ...options });
/** Turned shape (vase, lamp shade, bowl): profile points [radius 0 … 0.5, height 0 … 1] from bottom to top. */
export const lathe = (
  x: number, y: number, z: number, w: number, d: number, h: number, color: string,
  profile: readonly (readonly [number, number])[], extra: Extra = {},
): Part => ({ shape: 'lathe', x, y, z, w, d, h, color, profile, ...extra });

/**
 * Disc facing the front (a cylinder lying along the depth axis): knob, porthole glass, clock face.
 * `zCenter` is the height of its middle, `y` the middle of its thickness.
 */
export const disc = (x: number, y: number, zCenter: number, diameter: number, thickness: number, color: string, extra: Extra = {}): Part =>
  cyl(x, y, zCenter - thickness / 2, diameter, diameter, thickness, color, { pitch: 90, ...extra });

/**
 * Straight bar or board in the y–z plane from (y0, z0) to (y1, z1): ladder rails, mower handles.
 * `w` is its size along x, `d` its thickness.
 */
export function beam(x: number, y0: number, z0: number, y1: number, z1: number, w: number, d: number, color: string, extra: Extra = {}): Part {
  const length = Math.hypot(y1 - y0, z1 - z0);
  const pitch = (Math.atan2(y0 - y1, z1 - z0) * 180) / Math.PI;
  return box(x, (y0 + y1) / 2, (z0 + z1) / 2 - length / 2, w, d, length, color, { ...extra, ...(pitch ? { pitch } : {}) });
}

/**
 * Wood fire of the given size, standing at height `z`: a bed of embers, three charred logs leaning on each other
 * and a group of flames, the tallest in the middle. In 3D the cones become moving flames (viewer3d/fire.ts).
 */
export function woodFire(x: number, y: number, z: number, width: number, depth: number, height: number): Part[] {
  const log = (dx: number, dy: number, lift: number, thick: number, length: number, rotation: number, pitch: number): Part =>
    cyl(x + dx * width, y + dy * depth, z + lift - length / 2, thick, thick, length, C.ember, { pitch, rotation });
  const thick = width * 0.13;
  const tongues = [[0, 0, 0.34, 1], [-0.2, 0.1, 0.27, 0.72], [0.21, -0.04, 0.26, 0.66], [-0.08, -0.2, 0.25, 0.58], [0.1, 0.22, 0.23, 0.5]] as const;
  return [
    ball(x, y, z, width, depth, width * 0.13, C.ember),
    log(-0.12, 0.05, thick * 1.1, thick, width * 0.86, 62, 86),
    log(0.13, -0.03, thick * 1.2, thick * 0.92, width * 0.82, -48, 85),
    log(0, 0.02, thick * 1.95, thick * 0.8, width * 0.74, 8, 80),
    ...tongues.map(([dx, dy, w, h]) => cone(x + dx * width, y + dy * depth, z + thick * 0.8, w * width, w * depth, h * height, C.fire, { glow: true })),
  ];
}

/** Light of a wood fire, at the tips of its flames. */
export const fireLight = (x: number, y: number, z: number, intensity: number): LampLight => ({ x, y, z, intensity, fire: true });

/** Moves parts (e.g. a cabinet that hangs on the wall instead of standing on the floor). */
export const shift = (parts: readonly Part[], dx: number, dy: number, dz: number): Part[] =>
  parts.map((part) => ({ ...part, x: part.x + dx, y: part.y + dy, z: part.z + dz }));

// ------------------------------------------------------------ items

export interface ItemOptions {
  readonly elevation?: number;
  readonly againstWall?: boolean;
  readonly mount?: CatalogItem['mount'];
  readonly againstBoundary?: boolean;
  readonly light?: LampLight;
  readonly collision?: 'parts';
  readonly leaves?: CatalogItem['leaves'];
  readonly seats?: readonly Seat[];
  readonly keywords?: readonly string[];
  readonly foldable?: boolean;
  readonly openSides?: boolean;
  readonly stair?: StairInfo;
  readonly roofElement?: RoofElementKind;
  readonly platform?: CatalogItem['platform'];
}

export const item = (
  id: string,
  name: string,
  category: CategoryId,
  size: [number, number, number],
  parts: Part[],
  options: ItemOptions = {},
): CatalogItem => ({ id, name, category, width: size[0], depth: size[1], height: size[2], parts, ...options });

/** Item that is rebuilt for its real size instead of being stretched (see CatalogItem.fit). */
export const fittedItem = (
  id: string,
  name: string,
  category: CategoryId,
  size: [number, number, number],
  fit: (size: FitSize) => Part[],
  options: ItemOptions = {},
): CatalogItem => ({ ...item(id, name, category, size, fit({ width: size[0], depth: size[1], height: size[2] }), options), fit });

/** Seat at (x, y) with the seat surface at height z (cm). */
export const seat = (x: number, y: number, z: number, facing?: number): Seat => ({ x, y, z, ...(facing ? { facing } : {}) });

export const lamp = (x: number, y: number, z: number, intensity: number, beam?: number): LampLight => ({
  x, y, z, intensity, ...(beam !== undefined ? { beam } : {}),
});

// ------------------------------------------------------------ recurring pieces

/** Four legs in the corners of a w × d area (square, or round when `round` is set). */
export function legs(w: number, d: number, h: number, size: number, color: string, inset = 0, round = false): Part[] {
  const x = w / 2 - size / 2 - inset;
  const y = d / 2 - size / 2 - inset;
  return [[-x, -y], [x, -y], [-x, y], [x, y]].map(([px, py]) =>
    round ? cyl(px!, py!, 0, size, size, h, color) : box(px!, py!, 0, size, size, h, color));
}

/** Four tapered round legs (wider at the top), as on mid-century sofas and tables. */
export function taperedLegs(w: number, d: number, h: number, size: number, color: string, inset = 0): Part[] {
  const x = w / 2 - size / 2 - inset;
  const y = d / 2 - size / 2 - inset;
  const profile: [number, number][] = [[0, 0], [0.3, 0], [0.5, 1], [0, 1]];
  return [[-x, -y], [x, -y], [-x, y], [x, y]].map(([px, py]) => lathe(px!, py!, 0, size, size, h, color, profile));
}

/** Horizontal bar handle on a front (front face at `y`), centered at x/z. */
export const barHandle = (x: number, y: number, z: number, length: number, color: string = C.chrome): Part =>
  rbox(x, y + 1, z - 0.75, length, 2, 1.5, color, 0.7, { pull: true });

/** Vertical bar handle on a front (front face at `y`). */
export const barHandleV = (x: number, y: number, z: number, length: number, color: string = C.chrome): Part =>
  rbox(x, y + 1, z - length / 2, 1.5, 2, length, color, 0.7, { pull: true });

/**
 * Cabinet body with fronts: `rows` lists the front heights from the bottom (cm); each row has
 * `columns` doors or one drawer. A recessed dark plinth (Sockel) when `plinth` > 0.
 */
export function cabinet(
  w: number,
  d: number,
  h: number,
  body: string,
  front: string,
  options: {
    rows?: readonly number[];
    columns?: number;
    plinth?: number;
    handle?: 'bar' | 'none' | 'vertical';
    handleColor?: string;
    /** Wall cabinets: door handles at the bottom edge instead of the top. */
    handleLow?: boolean;
  } = {},
): Part[] {
  const plinth = options.plinth ?? 0;
  const columns = options.columns ?? 1;
  // Body, then 2 cm fronts, then 2 cm handles: together exactly d deep
  const frontFace = options.handle === 'none' ? d / 2 : d / 2 - 2;
  const parts: Part[] = [];
  if (plinth > 0) parts.push(box(0, -5, 0, w - 2, d - 12, plinth, C.darkGrey, { role: 'plinth' }));
  const bodyFront = frontFace - 2 + 0.05; // the fronts overlap the body a little (no gap, no shared face)
  parts.push(box(0, (-d / 2 + bodyFront) / 2, plinth, w, bodyFront + d / 2, h - plinth, body));
  const rows = options.rows ?? [h - plinth];
  let z = plinth;
  const gap = 0.4;
  for (const rowH of rows) {
    const drawer = rowH < 30 || columns === 0;
    const count = drawer ? 1 : columns;
    const doorW = w / count;
    for (let i = 0; i < count; i++) {
      const x = -w / 2 + doorW * (i + 0.5);
      parts.push(box(x, frontFace - 1, z + gap, doorW - gap * 2, 2, rowH - gap * 2, front));
      if (options.handle === 'none') continue;
      const handleColor = options.handleColor ?? C.chrome;
      if (drawer) parts.push(barHandle(x, frontFace, z + rowH - 7, Math.min(doorW * 0.5, 40), handleColor));
      else if (options.handle === 'vertical' || rowH > 100) {
        const side = count === 1 ? 1 : i % 2 === 0 ? 1 : -1;
        const hz = rowH > 100 ? Math.min(z + 100, z + rowH - 20) : z + rowH - 14;
        parts.push(barHandleV(x + side * (doorW / 2 - 4), frontFace, hz, Math.min(30, rowH * 0.4), handleColor));
      } else {
        parts.push(barHandle(x, frontFace, options.handleLow ? z + 6 : z + rowH - 6, Math.min(doorW * 0.4, 20), handleColor));
      }
    }
    z += rowH;
  }
  return parts;
}

/** Single-lever mixer tap standing on a counter (top surface at z), spout pointing to the front. */
export function deckTap(x: number, y: number, z: number, height = 18, reach = 12): Part[] {
  return [
    cyl(x, y, z, 5, 5, 1.5, C.chrome),
    cyl(x, y, z + 1.5, 3.2, 3.2, height - 3, C.chrome),
    rbox(x, y + reach / 2 - 1.5, z + height - 3, 3, reach, 2.8, C.chrome, 1.3),
    cyl(x, y + reach - 2.6, z + height - 5, 2.2, 2.2, 2.2, C.chrome),
    rbox(x, y - 2.2, z + height - 1.8, 1.6, 4, 1.2, C.chrome, 0.5, { pitch: -15 }),
  ];
}

/** Wall-mounted spout and lever (bathtub), on a wall at y = back, top of the tub at z. */
export function wallTap(x: number, back: number, z: number): Part[] {
  return [
    rbox(x, back + 3, z + 8, 14, 6, 6, C.chrome, 2.5),
    rbox(x, back + 9, z + 9, 4, 8, 3, C.chrome, 1.4),
    rbox(x + 4, back + 7, z + 14, 2, 5, 1.6, C.chrome, 0.7),
  ];
}

/** Profile of a slightly bellied pot with a rim (lathe), closed at top and bottom. */
export const POT_PROFILE: [number, number][] = [[0, 0], [0.36, 0], [0.42, 0.15], [0.47, 0.75], [0.5, 0.9], [0.5, 1], [0, 1]];
/** Straight cylinder pot that gets a little wider to the top. */
export const PLANTER_PROFILE: [number, number][] = [[0, 0], [0.4, 0], [0.5, 1], [0, 1]];

/** Soft leaf crown made of several overlapping spheres (deterministic), centered at x/y, from z up to z + h. */
export function leafCrown(x: number, y: number, z: number, w: number, d: number, h: number, colors: readonly string[] = [C.leaf, C.leafDark, C.leafLight]): Part[] {
  const blobs: [number, number, number, number][] = [
    [0, 0, 0.12, 0.75],
    [-0.22, -0.1, 0.05, 0.55],
    [0.22, 0.12, 0.1, 0.55],
    [0.05, -0.22, 0.25, 0.5],
    [-0.08, 0.22, 0.3, 0.5],
    [0.15, -0.05, 0.45, 0.45],
  ];
  return blobs.map(([bx, by, bz, size], i) => {
    const bw = w * size;
    const bd = d * size;
    const bh = h * size * 0.95;
    const cx = Math.max(-w / 2 + bw / 2, Math.min(w / 2 - bw / 2, bx * w));
    const cy = Math.max(-d / 2 + bd / 2, Math.min(d / 2 - bd / 2, by * d));
    const cz = Math.min(z + bz * h, z + h - bh);
    return ball(x + cx, y + cy, cz, bw, bd, bh, colors[i % colors.length]!);
  });
}
