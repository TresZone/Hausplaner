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

export const STAIR_ITEMS: readonly CatalogItem[] = [straight(100), lShaped(false), lShaped(true), spiral(160)];

