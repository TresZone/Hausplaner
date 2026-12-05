import type { StairConfig } from '../model/types';
import type { CatalogItem, Part, StairRailPoint } from './types';

/**
 * Stairs for the catalog. They are built from plain step blocks, so the 3D model, the plan symbol and
 * the walking physics (every step is something you can step onto) all come from the same parts.
 *
 * Height: the default floor height (275 cm). When a stair is placed, its height is set to the height
 * of the floor it stands on, so the top step ends exactly at the floor above.
 * The walking direction is from the front (+y, bottom step) to the back (-y).
 */

/** Number of risers; 275 cm / 15 ≈ 18 cm, a comfortable step. */
export const STAIR_RISERS = 15;
export const STAIR_HEIGHT = 275;
const TREAD = 25; // cm
const STEP_COLOR = '#c49a6c';
const POLE_COLOR = '#8f9499';

const step = (x: number, y: number, w: number, d: number, top: number, bottom = 0, rotation?: number): Part => ({
  shape: 'box',
  x,
  y,
  z: bottom,
  w,
  d,
  h: top - bottom,
  color: STEP_COLOR,
  finish: 'wood',
  // Neighboring steps form one closed side: rounded edges would show as grooves between them
  sharp: true,
  ...(rotation !== undefined ? { rotation } : {}),
});

const rise = (index: number) => (STAIR_HEIGHT * (index + 1)) / STAIR_RISERS;
/**
 * Each step reaches this far (cm) into the step below it. Without the overlap the seams between the
 * blocks show as bright dotted lines on the closed side of the stair.
 */
const OVERLAP = 1;
/** Railings stand this far (cm) inside the edge of the steps. */
const RAIL_INSET = 4;
const rail = (x: number, y: number, z: number): StairRailPoint => ({ x, y, z });


/** Straight flight: the top step is level with the floor above. */
function straight(width: number): CatalogItem {
  const depth = STAIR_RISERS * TREAD;
  const parts: Part[] = [];
  for (let i = 0; i < STAIR_RISERS; i++) {
    const extra = i > 0 ? OVERLAP : 0; // towards the lower step (+y)
    parts.push(step(0, depth / 2 - (i + 0.5) * TREAD + extra / 2, width, TREAD + extra, rise(i)));
  }
  const w = width / 2;
  const d = depth / 2;
  return {
    id: 'stair-straight',
    name: 'Gerade Treppe',
    category: 'stairs',
    width,
    depth,
    height: STAIR_HEIGHT,
    againstWall: false,
    stair: {
      cutouts: [[{ x: -w, y: -d }, { x: w, y: -d }, { x: w, y: d }, { x: -w, y: d }]],
      // Up along both sides: from the first nosing, along the slope to the last one, then over the top step
      railingSides: [-1, 1].map((side) => {
        const x = side * (w - RAIL_INSET);
        return [rail(x, d, rise(0)), rail(x, -d + TREAD, rise(STAIR_RISERS - 1)), rail(x, -d, rise(STAIR_RISERS - 1))];
      }),
    },
    parts,
  };
}

/**
 * L-shaped stair with a landing: the first flight goes up along the right side, the landing is in the
 * back-right corner and the second flight continues to the left along the back. `mirrored` swaps the sides.
 */
function lShaped(mirrored: boolean): CatalogItem {
  const flight = 100; // width of a flight
  const first = 7; // steps before the landing
  const second = STAIR_RISERS - first - 1;
  const width = flight + second * TREAD;
  const depth = flight + first * TREAD;
  const mx = (x: number) => (mirrored ? -x : x);
  const parts: Part[] = [];
  const right = width / 2 - flight / 2; // center x of the first flight
  for (let i = 0; i < first; i++) {
    const extra = i > 0 ? OVERLAP : 0; // towards the lower step (+y)
    parts.push(step(mx(right), depth / 2 - (i + 0.5) * TREAD + extra / 2, flight, TREAD + extra, rise(i)));
  }
  // Landing
  parts.push(step(mx(right), -depth / 2 + flight / 2 + OVERLAP / 2, flight, flight + OVERLAP, rise(first)));
  const back = -depth / 2 + flight / 2; // center y of the second flight
  for (let i = 0; i < second; i++) {
    // Towards the lower step (the landing is on the right, +x)
    const x = width / 2 - flight - (i + 0.5) * TREAD + OVERLAP / 2;
    parts.push(step(mx(x), back, TREAD + OVERLAP, flight, rise(first + 1 + i)));
  }
  const w = width / 2;
  const d = depth / 2;
  const box = (x0: number, y0: number, x1: number, y1: number) => {
    const [a, b] = mirrored ? [-x1, -x0] : [x0, x1];
    return [{ x: a, y: y0 }, { x: b, y: y0 }, { x: b, y: y1 }, { x: a, y: y1 }];
  };
  return {
    id: mirrored ? 'stair-l-right' : 'stair-l-left',
    name: mirrored ? 'L-Treppe, nach rechts' : 'L-Treppe, nach links',
    category: 'stairs',
    width,
    depth,
    height: STAIR_HEIGHT,
    stair: {
      // Two convex pieces: the first flight (with the landing) and the second flight
      cutouts: [box(w - flight, -d, w, d), box(-w, -d, w - flight, -d + flight)],
      railingSides: [
        // Outside: up the first flight, around the landing, up the second flight along the back
        [
          rail(mx(w - RAIL_INSET), d, rise(0)),
          rail(mx(w - RAIL_INSET), -d + flight, rise(first)),
          rail(mx(w - RAIL_INSET), -d + RAIL_INSET, rise(first)),
          rail(mx(w - flight + TREAD), -d + RAIL_INSET, rise(first)),
          rail(mx(-w + TREAD), -d + RAIL_INSET, rise(STAIR_RISERS - 1)),
          rail(mx(-w), -d + RAIL_INSET, rise(STAIR_RISERS - 1)),
        ],
        // Inside: up the first flight to the inner corner, then up the second flight
        [
          rail(mx(w - flight + RAIL_INSET), d, rise(0)),
          rail(mx(w - flight + RAIL_INSET), -d + flight - RAIL_INSET, rise(first)),
          rail(mx(-w + TREAD), -d + flight - RAIL_INSET, rise(STAIR_RISERS - 1)),
          rail(mx(-w), -d + flight - RAIL_INSET, rise(STAIR_RISERS - 1)),
        ],
      ],
    },
    parts,
  };
}

/** Spiral stair: the steps turn clockwise around a center pole by 330° in total. */
function spiral(diameter: number): CatalogItem {
  const radius = diameter / 2;
  const turn = 330 / STAIR_RISERS;
  const treadWidth = ((2 * Math.PI * radius * turn) / 360) * 1.15;
  const parts: Part[] = [
    { shape: 'cylinder', x: 0, y: 0, z: 0, w: 12, d: 12, h: STAIR_HEIGHT, color: POLE_COLOR, finish: 'metal' },
  ];
  for (let i = 0; i < STAIR_RISERS; i++) {
    const angle = 90 + i * turn; // first step points to the front (+y)
    const radians = (angle * Math.PI) / 180;
    const top = rise(i);
    parts.push(step((Math.cos(radians) * radius) / 2, (Math.sin(radians) * radius) / 2, radius, treadWidth, top, top - 5, angle));
  }
  const corners = 24;
  const ring = Array.from({ length: corners }, (_, i) => {
    const a = (i / corners) * Math.PI * 2;
    return { x: Math.cos(a) * (radius + 5), y: Math.sin(a) * (radius + 5) };
  });
  return {
    id: 'stair-spiral',
    name: 'Wendeltreppe',
    category: 'stairs',
    width: diameter + 10,
    depth: diameter + 10,
    height: STAIR_HEIGHT,
    stair: {
      cutouts: [ring],
      // Along the outer ends of the steps, a little beyond the first and the last one
      railingSides: [
        Array.from({ length: STAIR_RISERS + 2 }, (_, k) => {
          const i = Math.min(Math.max(k - 1, 0), STAIR_RISERS - 1);
          const angle = (((90 + (k - 1) * turn) * Math.PI) / 180);
          const r = radius - RAIL_INSET;
          return rail(Math.cos(angle) * r, Math.sin(angle) * r, rise(i));
        }),
      ],
    },
    parts,
  };
}

// ---------------------------------------------------------------- stairs made to measure (format 7)

/** Catalog id of the stair made to measure; its shape and dimensions are stored in PlacedObject.stair. */
export const CUSTOM_STAIR_ID = 'stair-custom';

/** What a new stair made to measure looks like: straight with a landing in the middle. */
export const DEFAULT_STAIR_CONFIG: StairConfig = {
  shape: 'straight',
  turn: 'left',
  width: 100,
  risers: 16,
  tread: 26,
  landingAfter: 8,
  landingDepth: 100,
  gap: 10,
};

/** Allowed ranges of the values (cm / count). */
export const STAIR_LIMITS = {
  width: [50, 250],
  risers: [3, 30],
  tread: [15, 45],
  landingDepth: [50, 400],
  gap: [0, 150],
} as const;

const clampTo = (value: number, [min, max]: readonly [number, number], fallback: number) =>
  Number.isFinite(value) ? Math.min(Math.max(value, min), max) : fallback;

/** A stair config with every value inside its range and a landing that fits the number of risers. */
export function normalizeStairConfig(config: Partial<StairConfig> | undefined): StairConfig {
  const base = { ...DEFAULT_STAIR_CONFIG, ...config };
  const shape = base.shape === 'l' || base.shape === 'u' ? base.shape : 'straight';
  const risers = Math.round(clampTo(base.risers, STAIR_LIMITS.risers, DEFAULT_STAIR_CONFIG.risers));
  // L and U need at least one step before and after the landing; straight stairs may have no landing (0)
  const minLanding = shape === 'straight' ? 0 : 1;
  const landingAfter = Math.round(Math.min(Math.max(Number.isFinite(base.landingAfter) ? base.landingAfter : 0, minLanding), risers - 2));
  return {
    shape,
    turn: base.turn === 'right' ? 'right' : 'left',
    width: clampTo(base.width, STAIR_LIMITS.width, DEFAULT_STAIR_CONFIG.width),
    risers,
    tread: clampTo(base.tread, STAIR_LIMITS.tread, DEFAULT_STAIR_CONFIG.tread),
    landingAfter: Math.max(landingAfter, minLanding),
    landingDepth: clampTo(base.landingDepth, STAIR_LIMITS.landingDepth, DEFAULT_STAIR_CONFIG.landingDepth),
    gap: clampTo(base.gap, STAIR_LIMITS.gap, DEFAULT_STAIR_CONFIG.gap),
  };
}

/**
 * A stair made to measure takes its size from its config. A stretch in x/y (scale, e.g. written by another
 * tool) is turned into the matching dimensions instead, so the steps, the panel and the comfort check show
 * the real sizes. Straight and U stairs map exactly; an L stair is solved for width and tread (both sides
 * depend on both) and falls back to an even stretch when that has no sensible answer.
 */
export function stairConfigWithScale(config: StairConfig, sx: number, sy: number): StairConfig {
  if (Math.abs(sx - 1) < 1e-3 && Math.abs(sy - 1) < 1e-3) return config;
  const round = (value: number) => Math.round(value * 10) / 10;
  const within = (value: number, [min, max]: readonly [number, number]) => Number.isFinite(value) && value >= min && value <= max;
  if (config.shape === 'l') {
    const a = config.landingAfter;
    const b = config.risers - a - 1;
    const footprintX = (config.width + b * config.tread) * sx;
    const footprintY = (config.width + a * config.tread) * sy;
    let tread = Number.NaN;
    let width = Number.NaN;
    if (a !== b) {
      tread = (footprintX - footprintY) / (b - a);
      width = footprintX - b * tread;
    }
    if (!within(tread, STAIR_LIMITS.tread) || !within(width, STAIR_LIMITS.width)) {
      const even = Math.sqrt(sx * sy);
      tread = config.tread * even;
      width = config.width * even;
    }
    return normalizeStairConfig({ ...config, width: round(width), tread: round(tread) });
  }
  return normalizeStairConfig({
    ...config,
    width: round(config.width * sx),
    gap: config.shape === 'u' ? round(config.gap * sx) : config.gap,
    tread: round(config.tread * sy),
    landingDepth: round(config.landingDepth * sy),
  });
}

/** Stable key of a config, used as the id of the generated item (furniture models are cached per id). */
const configKey = (c: StairConfig) =>
  `${CUSTOM_STAIR_ID}:${c.shape}:${c.turn}:${c.width}:${c.risers}:${c.tread}:${c.landingAfter}:${c.landingDepth}:${c.gap}`;

const customCache = new Map<string, CatalogItem>();

/** The catalog item of a stair made to measure (cached, so the same config gives the same object). */
export function customStairItem(config: Partial<StairConfig> | undefined): CatalogItem {
  const normalized = normalizeStairConfig(config);
  const key = configKey(normalized);
  let item = customCache.get(key);
  if (!item) {
    item = buildCustomStair(normalized, key);
    if (customCache.size > 200) customCache.clear();
    customCache.set(key, item);
  }
  return item;
}

/**
 * Builds a stair made to measure. Like the catalog stairs it is made of step blocks; it walks up from the
 * front (+y) to the back (−y). The landing counts as one step (it is one riser higher than the step before).
 * L and U stairs are built turning left and mirrored for a right turn.
 */
function buildCustomStair(config: StairConfig, id: string): CatalogItem {
  const { shape, width: w, risers, tread, landingAfter: a } = config;
  const riseOf = (index: number) => (STAIR_HEIGHT * (index + 1)) / risers;
  const mirror = shape !== 'straight' && config.turn === 'right';
  const mx = (x: number) => (mirror ? -x : x);
  const parts: Part[] = [];
  const cutouts: { x: number; y: number }[][] = [];
  const railingSides: StairRailPoint[][] = [];
  const box = (x0: number, y0: number, x1: number, y1: number) => {
    const [l, r] = mirror ? [-x1, -x0] : [x0, x1];
    return [{ x: l, y: y0 }, { x: r, y: y0 }, { x: r, y: y1 }, { x: l, y: y1 }];
  };
  /** Step block between x0..x1 and y0..y1 (unmirrored coordinates). */
  const block = (x0: number, y0: number, x1: number, y1: number, top: number) =>
    parts.push(step(mx((x0 + x1) / 2), (y0 + y1) / 2, x1 - x0, y1 - y0, top));
  const r = (x: number, y: number, z: number) => rail(mx(x), y, z);
  let width: number;
  let depth: number;
  const top = riseOf(risers - 1);

  if (shape === 'straight') {
    const landing = a > 0 ? config.landingDepth : 0;
    // Without a landing every riser has a step; with one, the landing takes the place of step a
    depth = a > 0 ? (risers - 1) * tread + landing : risers * tread;
    width = w;
    const d = depth / 2;
    let y = d; // front edge of the next step
    const nosings: { y: number; z: number }[] = [];
    for (let i = 0; i < risers; i++) {
      const length = a > 0 && i === a ? landing : tread;
      const extra = i > 0 ? OVERLAP : 0;
      nosings.push({ y, z: riseOf(i) });
      block(-w / 2, y - length, w / 2, y + extra, riseOf(i));
      y -= length;
    }
    cutouts.push(box(-w / 2, -d, w / 2, d));
    for (const side of [-1, 1]) {
      const x = side * (w / 2 - RAIL_INSET);
      const points = [r(x, d, riseOf(0))];
      if (a > 0) {
        const landingFront = nosings[a]!.y;
        // Level along the landing; the slope of the second flight starts one tread before its first nosing
        points.push(r(x, landingFront, riseOf(a)), r(x, Math.min(landingFront, landingFront - landing + tread), riseOf(a)));
      }
      points.push(r(x, -d + tread, top), r(x, -d, top));
      railingSides.push(points);
    }
  } else if (shape === 'l') {
    const b = risers - a - 1; // steps after the landing
    width = w + b * tread;
    depth = w + a * tread;
    const hw = width / 2;
    const d = depth / 2;
    const flightX0 = hw - w; // first flight runs along the right side
    for (let i = 0; i < a; i++) {
      const extra = i > 0 ? OVERLAP : 0;
      block(flightX0, d - (i + 1) * tread, hw, d - i * tread + extra, riseOf(i));
    }
    block(flightX0, -d, hw, -d + w + OVERLAP, riseOf(a));
    for (let i = 0; i < b; i++) {
      const x1 = flightX0 - i * tread + OVERLAP; // towards the landing (+x)
      block(flightX0 - (i + 1) * tread, -d, x1, -d + w, riseOf(a + 1 + i));
    }
    cutouts.push(box(flightX0, -d, hw, d), box(-hw, -d, flightX0, -d + w));
    railingSides.push(
      [
        r(hw - RAIL_INSET, d, riseOf(0)),
        r(hw - RAIL_INSET, -d + w, riseOf(a)),
        r(hw - RAIL_INSET, -d + RAIL_INSET, riseOf(a)),
        r(flightX0 + tread, -d + RAIL_INSET, riseOf(a)),
        r(-hw + tread, -d + RAIL_INSET, top),
        r(-hw, -d + RAIL_INSET, top),
      ],
      [
        r(flightX0 + RAIL_INSET, d, riseOf(0)),
        r(flightX0 + RAIL_INSET, -d + w - RAIL_INSET, riseOf(a)),
        r(-hw + tread, -d + w - RAIL_INSET, top),
        r(-hw, -d + w - RAIL_INSET, top),
      ],
    );
  } else {
    // U: first flight up along the right side, landing across the back, second flight back along the left
    const b = risers - a - 1;
    const landing = config.landingDepth;
    width = 2 * w + config.gap;
    depth = landing + Math.max(a, b) * tread;
    const hw = width / 2;
    const d = depth / 2;
    const rightX0 = hw - w;
    const leftX1 = -hw + w;
    const landingEdge = -d + landing; // front edge of the landing
    for (let i = 0; i < a; i++) {
      const extra = i > 0 ? OVERLAP : 0;
      // The first flight ends at the landing; with fewer steps than the second it starts further back
      const front = landingEdge + a * tread;
      block(rightX0, front - (i + 1) * tread, hw, front - i * tread + extra, riseOf(i));
    }
    block(-hw, -d, hw, landingEdge + OVERLAP, riseOf(a));
    for (let i = 0; i < b; i++) {
      const y0 = landingEdge + i * tread - OVERLAP; // towards the landing (−y)
      block(-hw, y0, leftX1, landingEdge + (i + 1) * tread, riseOf(a + 1 + i));
    }
    const firstFront = landingEdge + a * tread;
    const secondEnd = landingEdge + b * tread;
    // The stairwell eye (gap) belongs to the hole of the upper flight: the floor above never stays as a
    // narrow strip between the two flights
    cutouts.push(box(-hw, -d, hw, landingEdge), box(rightX0, landingEdge, hw, firstFront), box(-hw, landingEdge, rightX0, secondEnd));
    railingSides.push(
      // Outside: up the first flight, around the back of the landing, along the second flight
      [
        r(hw - RAIL_INSET, firstFront, riseOf(0)),
        r(hw - RAIL_INSET, landingEdge, riseOf(a)),
        r(hw - RAIL_INSET, -d + RAIL_INSET, riseOf(a)),
        r(-hw + RAIL_INSET, -d + RAIL_INSET, riseOf(a)),
        r(-hw + RAIL_INSET, landingEdge - tread, riseOf(a)),
        r(-hw + RAIL_INSET, secondEnd - tread, top),
        r(-hw + RAIL_INSET, secondEnd, top),
      ],
      // Inside (along the gap): up the first flight, across the landing, along the second flight
      [
        r(rightX0 + RAIL_INSET, firstFront, riseOf(0)),
        r(rightX0 + RAIL_INSET, landingEdge - RAIL_INSET, riseOf(a)),
        r(leftX1 - RAIL_INSET, landingEdge - RAIL_INSET, riseOf(a)),
        r(leftX1 - RAIL_INSET, secondEnd - tread, top),
        r(leftX1 - RAIL_INSET, secondEnd, top),
      ],
    );
  }

  const names: Record<StairConfig['shape'], string> = {
    straight: a > 0 ? 'Gerade Treppe mit Podest' : 'Gerade Treppe',
    l: 'L-Treppe mit Podest',
    u: 'U-Treppe mit Podest',
  };
  return {
    id,
    name: `${names[shape]} (nach Maß)`,
    category: 'stairs',
    width,
    depth,
    height: STAIR_HEIGHT,
    againstWall: false,
    stair: { cutouts, railingSides },
    parts,
  };
}

export const STAIR_ITEMS: readonly CatalogItem[] = [
  straight(100),
  lShaped(false),
  lShaped(true),
  spiral(160),
  { ...customStairItem(DEFAULT_STAIR_CONFIG), id: CUSTOM_STAIR_ID, name: 'Treppe nach Maß (mit Podest)' },
];

