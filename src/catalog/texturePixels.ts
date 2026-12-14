import type { SurfacePattern } from './materials';

/**
 * Procedural textures, computed pixel by pixel (no images to download, works offline and in tests).
 * Every texture tiles seamlessly: all noise is periodic over the texture.
 *
 * Output per texture: color (sRGB), height (0..1, used for the normal map) and roughness (0..1).
 */

/** Furniture finishes: grayscale detail textures that are tinted by the part's color. */
export type DetailPattern = 'woodGrain' | 'fabric' | 'leather' | 'brushed' | 'plant';
export type FinishPattern = 'satinSteel' | 'satinPaint' | 'glaze' | 'polymer' | 'powder' | 'clay';
export type TexturePattern = FinishPattern | SurfacePattern | DetailPattern | 'quartz' | 'porcelain' | 'eggshell';

export interface TextureSpec {
  readonly pattern: TexturePattern;
  /** CSS hex colors; detail patterns ignore them (they are tinted later). */
  readonly color: string;
  readonly accent?: string;
  readonly roughness: number;
  readonly seed?: number;
}

export interface TexturePixels {
  readonly size: number;
  /** RGBA, sRGB. */
  readonly color: Uint8ClampedArray;
  /** RGBA, tangent-space normal map. */
  readonly normal: Uint8ClampedArray;
  /** RGBA, roughness in the green channel (three.js reads G for roughness). */
  readonly roughness: Uint8ClampedArray;
}

// ------------------------------------------------------------ noise

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Value noise on a lattice that wraps around, so the texture tiles. Periods can differ per axis (wood grain). */
class PeriodicNoise {
  private readonly values: Float32Array;

  constructor(
    private readonly periodX: number,
    private readonly periodY: number,
    seed: number,
  ) {
    const next = random(seed);
    this.values = new Float32Array(periodX * periodY);
    for (let i = 0; i < this.values.length; i++) this.values[i] = next();
  }

  /** u, v in 0..1 (wrapping). Returns 0..1. */
  sample(u: number, v: number): number {
    const x = (((u % 1) + 1) % 1) * this.periodX;
    const y = (((v % 1) + 1) % 1) * this.periodY;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = smooth(x - x0);
    const fy = smooth(y - y0);
    const x1 = (x0 + 1) % this.periodX;
    const y1 = (y0 + 1) % this.periodY;
    const at = (ix: number, iy: number) => this.values[iy * this.periodX + ix]!;
    const top = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * fx;
    const bottom = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * fx;
    return top + (bottom - top) * fy;
  }
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Fractal noise: several octaves, each with double frequency and half weight. Returns about 0..1. */
function fractalNoise(
  periodX: number,
  periodY: number,
  octaves: number,
  seed: number,
  maxCells = Number.POSITIVE_INFINITY,
): (u: number, v: number) => number {
  // Octaves finer than maxCells cells per texture would fall between the pixels (moiré): leave them out
  let usable = 1;
  while (usable < octaves && Math.max(periodX, periodY) << usable <= maxCells) usable++;
  octaves = usable;
  const layers = Array.from({ length: octaves }, (_, i) => new PeriodicNoise(periodX << i, periodY << i, seed + i * 101));
  let total = 0;
  for (let i = 0; i < octaves; i++) total += 0.5 ** i;
  return (u, v) => {
    let sum = 0;
    for (let i = 0; i < octaves; i++) sum += layers[i]!.sample(u, v) * 0.5 ** i;
    return sum / total;
  };
}

/** Stable pseudo-random number for an integer cell (plank, tile, brick). */
function hash(a: number, b: number, seed: number): number {
  let h = Math.imul(a ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul(b + seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return ((h >>> 0) % 10000) / 10000;
}

function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace('#', '').slice(0, 6), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Threads per fabric texture in each direction (a texture covers 10 cm, see FINISHES in furniture.ts). */
export const FABRIC_THREADS = 32;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const fract = (v: number) => v - Math.floor(v);

// ------------------------------------------------------------ patterns

/** Result of one pixel: color mix (0 = base, 1 = accent), brightness factor, height and roughness. */
interface Sample {
  accent: number;
  shade: number;
  height: number;
  roughness: number;
}

type PixelShader = (u: number, v: number, out: Sample) => void;

/** How strongly the height is turned into surface relief in the normal map. */
const RELIEF: Record<TexturePattern, number> = {
  satinSteel: .04, satinPaint: .075, glaze: .07, polymer: .16, powder: .21, clay: .55,
  quartz: 0.19, porcelain: 0.47, eggshell: 0.12, paint: 0.2, plaster: 2.2, wood: 2, herringbone: 1.4, tiles: 3, brick: 4, concrete: 1.6, carpet: 2.5, marble: 0.4,
  roofTiles: 5, grass: 3, cladding: 4, gravel: 4, woodGrain: 1.2, fabric: 1.8, leather: 2.2, brushed: 0.8, plant: 2.5,
};

/**
 * Finest detail a texture may have: one noise cell per MIN_CELL_PIXELS pixels. Anything finer cannot be shown
 * by the pixel grid and turns into wavy moiré lines, above all on phones (see the "moiré" tests).
 */
export const MIN_CELL_PIXELS = 3;

function shaderFor(spec: TextureSpec, seed: number, size: number): PixelShader {
  const base = spec.roughness;
  const maxCells = Math.max(4, Math.floor(size / MIN_CELL_PIXELS));
  /** Periodic noise with at most maxCells cells per texture side. */
  const noiseCells = (periodX: number, periodY: number, noiseSeed: number) =>
    new PeriodicNoise(Math.min(periodX, maxCells), Math.min(periodY, maxCells), noiseSeed);
  const fractal = (periodX: number, periodY: number, octaves: number, noiseSeed: number) =>
    fractalNoise(periodX, periodY, octaves, noiseSeed, maxCells);
  switch (spec.pattern) {
    // Microstructure lives mostly in reflected light. Smooth finishes keep their
    // base colour. There are deliberately no grooves on brushed appliance steel.
    case 'satinSteel': {
      const grind = noiseCells(6, 124, seed);
      const finish = fractal(4, 4, 3, seed + 9);
      const polish = noiseCells(2, 77, seed + 19);
      return (u,v,o) => {
        const grain = grind.sample(u,v) - .5;
        const mark = Math.max(0, polish.sample(u, v) - .81);
        o.accent = 0;
        o.shade = 1 + .014 * grain;
        o.roughness = base + .073 * grain + .082 * (finish(u,v) - .5) + .18 * mark;
        o.height = .5;
      };
    }
    case 'satinPaint':
    case 'glaze':
    case 'powder':
    case 'clay':
    case 'polymer': {
      const clay = spec.pattern === 'clay';
      const smoothSurface = spec.pattern === 'glaze' || spec.pattern === 'satinPaint';
      const scale = smoothSurface ? .068 : clay ? .36 : .22;
      const grain = noiseCells(96, 96, seed);
      const wear = fractal(4, 5, 3, seed + 71);
      const dimples = noiseCells(57, 55, seed + 55);
      return (u,v,o) => {
        const f = grain.sample(u,v)-.5;
        const broad = wear(u,v)-.5;
        const pits = Math.max(0, .13-dimples.sample(u,v));
        o.accent = 0;
        o.shade = 1 + scale * (.19 * f + .31 * broad - pits);
        o.roughness = base + (.048 + .35 * scale) * f + broad * .092 + (clay ? .4 : .12)*pits;
        o.height = .5 + scale * (f + .3 * broad - 1.6 * pits);
      };
    }
    // Visit materials. Keep the mineral flecks in the albedo and gloss;
    // a polished surface has almost no relief between grains.
    case 'quartz': {
      const field = fractal(6, 6, 4, seed);
      const chips = noiseCells(210, 210, seed+22);
      const mineral = fractal(7, 9, 4, seed+14);
      return (u,v,o) => {
        const f = chips.sample(u,v);
        const vein = field(u + .13 * field(v,u),v);
        const resin = mineral(u,v);
        const thread = Math.exp(-Math.abs(vein-.45)*92);
        o.accent = .26*thread + Math.max(0,(.2-f)*1.6) + .052*resin;
        o.shade = .88 + .14*vein + .085*f + .08*resin;
        o.roughness = base + .095*(.5-f) + .074*thread;
        o.height = .5 + .08 * (f-.5);
      };
    }
    case 'porcelain': {
      // Two slabs across. The grout has a recessed lip and a matte finish.
      const cloud = fractal(5, 6, 5, seed);
      const fine = noiseCells(190, 190, seed+9);
      return (u,v,o) => {
        const edge = Math.min(Math.abs(2*u-Math.round(2*u)),Math.abs(2*v-Math.round(2*v)));
        const grout = 1-smooth(clamp01((edge-.0015)/.005));
        const grain = fine.sample(u,v);
        const tone = cloud(u,v);
        const slab = hash(Math.floor(2*u), Math.floor(2*v), seed);
        const stoneware = base >= .3;
        const mottling = stoneware ? .195 : .058;
        const lip = 1-smooth(clamp01(edge/.015));
        o.shade = 1 + mottling*(tone-.5) + .048*(slab-.5) + (stoneware ? .062 : .016)*(grain-.5) - .034*lip;
        o.height = .66 - .22*grout - .12*lip + (stoneware ? .055 : .009)*grain;
        o.accent = .87*grout + (stoneware ? .23*Math.max(0,.27-grain) : 0);
        o.roughness = base + (.84-base)*grout + .13*(tone-.5) + .07*lip;
      };
    }
    case 'eggshell': {
      const stipple = noiseCells(144,144,seed);
      return (u,v,o) => {
        const f = stipple.sample(u,v);
        o.shade = .989+.022*f;
        o.height = .36+.28*f;
        o.roughness = base + .12*(f-.5);
        o.accent = 0;
      };
    }
    case 'paint': {
      const noise = fractal(8, 8, 4, seed);
      return (u, v, o) => {
        const n = noise(u, v);
        o.accent = 0; o.shade = 0.985 + 0.03 * n; o.height = n; o.roughness = base;
      };
    }
    case 'plaster': {
      const noise = fractal(12, 12, 5, seed);
      const fine = noiseCells(160, 160, seed + 7);
      return (u, v, o) => {
        const n = noise(u, v);
        const f = fine.sample(u, v);
        o.accent = 0; o.shade = 0.93 + 0.1 * n + 0.03 * f; o.height = 0.6 * n + 0.4 * f; o.roughness = base;
      };
    }
    case 'concrete': {
      const noise = fractal(6, 6, 5, seed);
      const pores = noiseCells(90, 90, seed + 3);
      return (u, v, o) => {
        const n = noise(u, v);
        const pore = pores.sample(u, v) > 0.86 ? 1 : 0;
        o.accent = 0; o.shade = 0.84 + 0.24 * n - 0.18 * pore; o.height = n - 0.6 * pore; o.roughness = base - 0.1 * n;
      };
    }
    case 'carpet': {
      const fibres = noiseCells(200, 200, seed);
      const patches = fractal(6, 6, 3, seed + 9);
      return (u, v, o) => {
        const f = fibres.sample(u, v);
        o.accent = 0; o.shade = 0.8 + 0.25 * f + 0.08 * patches(u, v); o.height = f; o.roughness = 1;
      };
    }
    case 'grass': {
      const blades = noiseCells(220, 90, seed);
      const patches = fractal(5, 5, 4, seed + 5);
      return (u, v, o) => {
        const b = blades.sample(u, v);
        const p = patches(u, v);
        o.accent = 0; o.shade = 0.65 + 0.45 * b + 0.2 * (p - 0.5); o.height = b; o.roughness = 1;
      };
    }
    case 'marble': {
      const noise = fractal(4, 4, 5, seed);
      return (u, v, o) => {
        const n = noise(u, v);
        const wave = Math.abs(Math.sin((u * 2 + v * 3 + n * 3.5) * Math.PI));
        const vein = (1 - wave) ** 10;
        o.accent = clamp01(vein * 0.9); o.shade = 0.97 + 0.05 * n; o.height = 0.5; o.roughness = base + 0.15 * vein;
      };
    }
    case 'herringbone': {
      // A repeating 4:1 parquet bond, turned 45 degrees. Also used for the picker and offline fallback.
      const grain = fractal(4, 2, 2, seed);
      const joint = Math.min(0.19, Math.max(0.014, 15 / size));
      return (u, v, o) => {
        const x = 8 * (u + v), y = 8 * (v - u);
        const delta = (Math.floor(x) - Math.floor(y) + 32) % 8;
        const horizontal = delta < 4;
        const along = (horizontal ? delta + fract(x) : 7 - delta + fract(y)) / 4;
        const across = fract(horizontal ? y : x);
        const board = (Math.floor(horizontal ? y : x) + 16) % 8;
        const tone = hash(board, horizontal ? 1 : 0, seed);
        const lines = grain(across + tone, along);
        const edge = Math.min(across, 1 - across, 4 * along, 4 * (1 - along));
        const gap = 1 - smooth(clamp01(edge / joint));
        o.accent = gap * 0.6 + (1 - lines) * 0.14;
        o.shade = 0.815 + 0.255 * tone + 0.115 * lines;
        o.height = 0.65 + 0.09 * lines - 0.36 * gap;
        o.roughness = base + 0.38 * gap + 0.11 * (lines - 0.5);
      };
    }
    case 'wood':
    case 'woodGrain':
    case 'cladding': {
      // Grain: coarse enough that its lines stay several pixels apart (finer grain shimmered in waves)
      const grain = fractal(32, 3, 3, seed);
      const knots = fractal(6, 6, 3, seed + 11);
      const columns = spec.pattern === 'wood' ? 8 : spec.pattern === 'cladding' ? 6 : 1;
      const rowsPerColumn = spec.pattern === 'wood' ? 2 : 1;
      // Joints between planks: at least 0.75 pixels on each side (1.5 in all), so they never break up into dots
      const jointU = Math.max((0.75 * columns) / size, 0.0044);
      const jointV = Math.max((0.75 * rowsPerColumn) / size, 0.0022);
      return (u, v, o) => {
        const column = Math.floor(u * columns);
        const shifted = v + hash(column, 0, seed);
        const row = Math.floor(fract(shifted) * rowsPerColumn);
        const plank = column * 7 + row;
        const g = grain(u + hash(plank, 1, seed) * 0.37, fract(shifted));
        const lines = 0.5 + 0.5 * Math.sin((g * 12 + u * columns * 2.5) * Math.PI);
        const localU = fract(u * columns);
        const localV = fract(fract(shifted) * rowsPerColumn);
        const edge = Math.min(localU, 1 - localU);
        const end = rowsPerColumn > 1 ? Math.min(localV, 1 - localV) : 1;
        const gap = columns > 1 && (edge < jointU || end < jointV) ? 1 : 0;
        const tint = 0.88 + 0.22 * hash(plank, 2, seed);
        o.accent = gap ? 1 : clamp01(lines * 0.35 + (knots(u, v) - 0.5) * 0.25);
        o.shade = gap ? 0.55 : tint;
        o.height = gap ? 0 : 0.85 + 0.15 * lines;
        o.roughness = gap ? 1 : base + 0.12 * lines;
      };
    }
    case 'tiles': {
      const noise = fractal(16, 16, 3, seed);
      const tiles = 2;
      const grout = 0.022;
      return (u, v, o) => {
        const tu = u * tiles;
        const tv = v * tiles;
        const lu = fract(tu);
        const lv = fract(tv);
        const inGrout = lu < grout || lu > 1 - grout || lv < grout || lv > 1 - grout;
        const edge = Math.min(lu, 1 - lu, lv, 1 - lv);
        const tint = 0.96 + 0.06 * hash(Math.floor(tu), Math.floor(tv), seed);
        o.accent = inGrout ? 1 : 0;
        o.shade = inGrout ? 0.95 + 0.1 * noise(u, v) : tint + 0.02 * noise(u, v);
        o.height = inGrout ? 0 : Math.min(1, 0.6 + edge * 12);
        o.roughness = inGrout ? 0.9 : base;
      };
    }
    case 'brick': {
      const noise = fractal(24, 24, 4, seed);
      const rows = 16;
      const columns = 4;
      const mortarV = 0.14;
      const mortarU = 0.035;
      return (u, v, o) => {
        const row = Math.floor(v * rows);
        const cu = u * columns + (row % 2 ? 0.5 : 0);
        const column = Math.floor(cu);
        const lu = fract(cu);
        const lv = fract(v * rows);
        const inMortar = lv < mortarV || lu < mortarU;
        const n = noise(u, v);
        o.accent = inMortar ? 1 : 0;
        o.shade = inMortar ? 0.9 + 0.15 * n : 0.8 + 0.3 * hash(column % columns, row, seed) + 0.12 * (n - 0.5);
        o.height = inMortar ? 0.1 : 0.75 + 0.25 * n;
        o.roughness = base;
      };
    }
    case 'gravel': {
      // Pebbles: a cellular pattern of round stones with dark gaps
      const cells = 14;
      const noise = fractal(10, 10, 3, seed);
      return (u, v, o) => {
        const cu = u * cells;
        const cv = v * cells;
        const ix = Math.floor(cu);
        const iy = Math.floor(cv);
        let nearest = 9;
        let id = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const gx = ix + dx;
            const gy = iy + dy;
            const wx = ((gx % cells) + cells) % cells;
            const wy = ((gy % cells) + cells) % cells;
            const px = gx + 0.2 + 0.6 * hash(wx, wy, seed);
            const py = gy + 0.2 + 0.6 * hash(wy, wx, seed + 7);
            const dist = Math.hypot(cu - px, cv - py);
            if (dist < nearest) {
              nearest = dist;
              id = wx * 31 + wy;
            }
          }
        }
        const stone = clamp01(1 - nearest * 1.6);
        const gap = stone < 0.12 ? 1 : 0;
        o.accent = gap ? 1 : 0.35 * hash(id, 3, seed);
        o.shade = 0.8 + 0.3 * hash(id, 1, seed) + 0.1 * (noise(u, v) - 0.5);
        o.height = Math.sqrt(stone);
        o.roughness = base;
      };
    }
    case 'roofTiles': {
      const noise = fractal(16, 16, 3, seed);
      const rows = 8;
      const columns = 6;
      return (u, v, o) => {
        const row = Math.floor(v * rows);
        const cu = u * columns + (row % 2 ? 0.5 : 0);
        const lu = fract(cu);
        const lv = fract(v * rows);
        const curve = Math.sin(lu * Math.PI);
        const overlap = lv > 0.85 ? 1 : 0;
        o.accent = overlap ? 0.8 : clamp01(0.25 - curve * 0.25);
        o.shade = 0.75 + 0.3 * curve + 0.1 * (noise(u, v) - 0.5) + 0.12 * hash(Math.floor(cu), row, seed);
        o.height = overlap ? 0.2 : 0.4 + 0.5 * curve + lv * 0.1;
        o.roughness = base;
      };
    }
    case 'fabric': {
      // Plain weave: threads alternately over and under. Every thread is at least 8 pixels wide at 256 px,
      // so the pattern never falls between the pixels (that caused the wavy moiré lines before).
      const threads = FABRIC_THREADS;
      const fibres = noiseCells(64, 64, seed);
      const mottle = fractal(4, 4, 3, seed + 5);
      return (u, v, o) => {
        const tu = u * threads;
        const tv = v * threads;
        const i = Math.floor(tu);
        const j = Math.floor(tv);
        const lu = tu - i;
        const lv = tv - j;
        const warpOnTop = (i + j) % 2 === 0;
        // Round cross-section of the thread on top, slightly arched along its length
        const across = Math.sin(Math.PI * (warpOnTop ? lu : lv));
        const along = Math.sin(Math.PI * (warpOnTop ? lv : lu));
        const lift = 0.35 + 0.65 * across * (0.7 + 0.3 * along);
        // Every yarn has its own, slightly different tone (gives the woven look without regular stripes)
        const tone = warpOnTop ? hash(i % threads, 0, seed) : hash(0, j % threads, seed + 1);
        const f = fibres.sample(u, v);
        o.accent = 0;
        o.shade = 0.86 + 0.08 * lift + 0.05 * (tone - 0.5) + 0.07 * (mottle(u, v) - 0.5) + 0.03 * (f - 0.5);
        o.height = lift * 0.8 + f * 0.2;
        o.roughness = 0.95;
      };
    }
    case 'leather': {
      const cells = noiseCells(64, 64, seed);
      const fine = fractal(16, 16, 3, seed + 2);
      return (u, v, o) => {
        const ridge = 1 - Math.abs(2 * cells.sample(u, v) - 1);
        o.accent = 0; o.shade = 0.9 + 0.08 * ridge + 0.05 * fine(u, v); o.height = ridge; o.roughness = 0.45 + 0.2 * (1 - ridge);
      };
    }
    case 'brushed': {
      // At most one streak per 2 pixels (finer streaks alias into waves)
      const streaks = noiseCells(2, 128, seed);
      return (u, v, o) => {
        const s = streaks.sample(v, u);
        o.accent = 0; o.shade = 0.92 + 0.08 * s; o.height = s; o.roughness = 0.3 + 0.15 * s;
      };
    }
    case 'plant': {
      const leaves = fractal(10, 10, 4, seed);
      return (u, v, o) => {
        const n = leaves(u, v);
        const veins = 0.5 + 0.5 * Math.sin((u * 6 + n * 4) * Math.PI * 2);
        o.accent = 0; o.shade = 0.7 + 0.45 * n; o.height = n * 0.7 + veins * 0.3; o.roughness = 0.65;
      };
    }
  }
}

/** Detail patterns are gray and get their color from the material, so one texture serves every color. */
const isDetail = (pattern: TexturePattern) =>
  pattern === 'woodGrain' || pattern === 'fabric' || pattern === 'leather' || pattern === 'brushed' || pattern === 'plant';

export function generateTexturePixels(spec: TextureSpec, size: number): TexturePixels {
  const seed = spec.seed ?? 1234;
  const shader = shaderFor(spec, seed, size);
  const detail = isDetail(spec.pattern);
  const base = detail ? ([235, 235, 235] as const) : hexToRgb(spec.color);
  const accent = detail ? base : hexToRgb(spec.accent ?? spec.color);
  const count = size * size;
  const color = new Uint8ClampedArray(count * 4);
  const roughness = new Uint8ClampedArray(count * 4);
  const heights = new Float32Array(count);
  const sample: Sample = { accent: 0, shade: 1, height: 0, roughness: 1 };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      shader(x / size, y / size, sample);
      const i = y * size + x;
      const a = clamp01(sample.accent);
      for (let c = 0; c < 3; c++) {
        color[i * 4 + c] = ((base[c]! * (1 - a) + accent[c]! * a) * sample.shade) | 0;
      }
      color[i * 4 + 3] = 255;
      heights[i] = clamp01(sample.height);
      const r = clamp01(sample.roughness) * 255;
      roughness[i * 4] = r;
      roughness[i * 4 + 1] = r;
      roughness[i * 4 + 2] = r;
      roughness[i * 4 + 3] = 255;
    }
  }
  return { size, color, roughness, normal: normalsFromHeight(heights, size, RELIEF[spec.pattern] * (size / 256)) };
}

/** Sobel filter with wrap-around, so the normal map tiles like the color map. */
function normalsFromHeight(heights: Float32Array, size: number, strength: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  const h = (x: number, y: number) => heights[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx =
        h(x + 1, y - 1) + 2 * h(x + 1, y) + h(x + 1, y + 1) - h(x - 1, y - 1) - 2 * h(x - 1, y) - h(x - 1, y + 1);
      const dy =
        h(x - 1, y + 1) + 2 * h(x, y + 1) + h(x + 1, y + 1) - h(x - 1, y - 1) - 2 * h(x, y - 1) - h(x + 1, y - 1);
      const nx = -dx * strength;
      const ny = dy * strength; // texture v runs downwards in the image, upwards in UV space
      const length = Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      out[i] = ((nx / length) * 0.5 + 0.5) * 255;
      out[i + 1] = ((ny / length) * 0.5 + 0.5) * 255;
      out[i + 2] = ((1 / length) * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}
