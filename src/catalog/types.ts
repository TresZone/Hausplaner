/**
 * Furniture catalog types. Every item is built from simple parts (boxes, cylinders, spheres, cones,
 * rounded prisms with an optional hollow such as a bathtub, turned shapes such as vases, and pillows).
 * The same parts produce the 3D model and the top-view symbol in the plan, so both always match.
 *
 * Local coordinates of an item (cm, at its default size):
 * x = width (left → right), y = depth (back → front, the front faces the room), z = up from the item's base.
 * The item's center is at x = 0, y = 0.
 */

export type CategoryId =
  | 'living'
  | 'sleeping'
  | 'kitchen'
  | 'bath'
  | 'office'
  | 'lighting'
  | 'switches'
  | 'decor'
  | 'utility'
  | 'exterior'
  | 'outdoor'
  | 'garage'
  | 'stairs'
  | 'roof'
  | 'placeholder';

export interface Category {
  readonly id: CategoryId;
  readonly name: string;
}

/** cushion: soft pillow shape, almost square from above, thin at the seam and full in the middle. */
export type PartShape = 'box' | 'cylinder' | 'sphere' | 'cone' | 'prism' | 'lathe' | 'cushion';

/** Corner of a prism footprint: position in units of the part size (−0.5 … 0.5) and corner radius in cm. */
export interface Corner {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** Hollow in the top of a prism (bathtub, washbasin, sink, shower tray), sizes in cm. */
export interface Hollow {
  /** Width of the rim around the hollow. */
  readonly rim: number;
  /** Depth of the hollow below the rim. */
  readonly depth: number;
  /** Rounding between the walls and the bottom of the hollow. Default: a third of the depth, at most 12. */
  readonly bottomRadius?: number;
  /** How far the walls lean inwards from the rim down to the bottom. Default: a sixth of the depth. */
  readonly taper?: number;
  /** Smallest corner radius of the hollow (cm), e.g. a rounded basin in a square block. */
  readonly radius?: number;
  /** Open at the bottom too: a ring (toilet seat, porthole, footrest ring). `depth` is ignored. */
  readonly through?: boolean;
}

/** Surface type of a part: decides gloss, metalness and fine structure in the "Realistisch" view. */
export type Finish =
  | 'wood'
  | 'lacquer'
  | 'fabric'
  | 'leather'
  | 'metal'
  | 'chrome'
  | 'steel'
  | 'mirror'
  | 'glass'
  | 'ceramic'
  | 'plastic'
  | 'paint'
  | 'plant'
  | 'stone'
  | 'terracotta'
  | 'screen'
  | 'water';

export interface Part {
  /** Applied to the underlying catalogue parts before procedural detailing. */
  readonly pull?: boolean;
  /** Optional override for generated details, e.g. a dark joint behind a painted front. */
  readonly zone?: import('../model/types').FurnitureZone | 'fixed';
  readonly shape: PartShape;
  /** Center of the part in the plan (cm). */
  readonly x: number;
  readonly y: number;
  /** Lower edge above the item's base (cm). */
  readonly z: number;
  /** Size along x, y (plan) and z (height), in cm. Cylinders/spheres/cones use w × d as ellipse diameters. */
  readonly w: number;
  readonly d: number;
  readonly h: number;
  /** CSS hex color. */
  readonly color: string;
  /** Sharp edges even in the detailed look (blocks that join into one surface, like stair steps). */
  readonly sharp?: boolean;
  /** 0..1, e.g. 0.35 for glass. Default 1. */
  readonly opacity?: number;
  /** Emits light-like glow (lamp shades). Real light sources follow in Phase 6. */
  readonly glow?: boolean;
  /** Hidden in the top view (e.g. a hanging lamp's cable). */
  readonly hideInPlan?: boolean;
  /** Walking (items with collision 'parts'): you pass through it, like the glass door of a shower. */
  readonly passable?: boolean;
  /** Walking: one stands on top of this part (entrance steps, floor of a balcony). */
  readonly tread?: boolean;
  /** Folding items: how the part moves while the item folds in 3D (see PartFold). */
  readonly fold?: PartFold;
  /** Gates: the part belongs to the leaf with this number and swings open with it (see CatalogItem.leaves). */
  readonly leaf?: number;
  /** Gates: part of the handle that is pressed down before the leaf swings. */
  readonly lever?: boolean;
  /** Surface type; if missing it is derived from the color (see catalog.ts partFinish). */
  readonly finish?: Finish;
  /** Solid board with a live edge: wood that runs over the whole part, with its own knots and cracks (viewer3d/diningTables.ts). */
  readonly slab?: boolean;
  /** Turn around the part's own vertical axis in degrees, clockwise in the plan (steps of a spiral stair). */
  readonly rotation?: number;
  /** Tilt around the part's own x axis in degrees; positive leans the top backwards (backrests). */
  readonly pitch?: number;
  /** box: rounded edges in cm (in every look). prism: radius of every corner when `corners` is not given. */
  readonly radius?: number;
  /** prism: convex footprint, clockwise in the plan. Default: the w × d rectangle. */
  readonly corners?: readonly Corner[];
  /** prism: hollow in the top. */
  readonly hollow?: Hollow;
  /** lathe: outline from bottom to top as [radius 0 … 0.5 of w and d, height 0 … 1 of h], turned around the vertical axis. */
  readonly profile?: readonly (readonly [number, number])[];
  /**
   * Kitchen units (boxes only): worktop or plinth (Sockel). Where kitchen units stand directly next to each
   * other, these parts are left out and drawn as one continuous worktop and plinth (see kitchenRuns.ts).
   */
  readonly role?: PartRole;
}

/** See Part.role. */
export type PartRole = 'worktop' | 'plinth';

/**
 * Stairs lead from the floor they stand on to the floor above. Their height follows the floor height,
 * and the floor above gets a hole (stairwell) where they come up.
 */
export interface StairInfo {
  /**
   * Largest hole in the ceiling / the floor above, as convex polygons in local item coordinates (cm).
   * Where the steps are low enough for headroom, the upper floor closes it again (see model/stairs.ts).
   */
  readonly cutouts: readonly (readonly { readonly x: number; readonly y: number }[])[];
  /**
   * Where a railing can run: each side of the stair as a line along the step edges, a few cm inside the
   * stair, from the bottom to the top (local cm; z = height of the step edge there, catalog height).
   */
  readonly railingSides: readonly (readonly StairRailPoint[])[];
  /**
   * Attic ladder (format 20): the way up is a hatch in the ceiling that closes. The hole always has its whole
   * size, the ladder ends at the ceiling and one climbs it like a steep ramp (see walk/ladder.ts).
   */
  readonly hatch?: boolean;
}

/** Point of a stair side: local item coordinates and height of the step edge (cm). */
export interface StairRailPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Light source of a lamp (local item coordinates in cm, like parts). */
export interface LampLight {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Brightness in candela (a 60 W bulb is about 70 cd). */
  readonly intensity: number;
  /**
   * Lamps whose shade only opens downwards (pendant, ceiling lamp): half-angle of the light cone in degrees.
   * Missing = the lamp shines in all directions (floor and table lamps with fabric shades).
   */
  readonly beam?: number;
  /** A linear diffuser along local X (cm), optionally aimed at the ceiling. */
  readonly span?: number;
  readonly upward?: boolean;
  /** Light of a fire: more orange than a lamp, and it flickers a little. */
  readonly fire?: boolean;
}

/** Real size of a placed object (cm), handed to CatalogItem.fit. */
export interface FitSize {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  /** Items with `openSides`: leave out the side panel on the left (−x) or right (+x). */
  readonly openLeft?: boolean;
  readonly openRight?: boolean;
  /** Folding items (`foldable`): the parts of the folded state (plan symbol, walking). */
  readonly folded?: boolean;
}

/**
 * A place to sit while walking (local item coordinates in cm, like parts). `z` is the height of the seat
 * surface, `facing` turns the view away from the item's front (+y) in degrees, clockwise in the plan.
 */
export interface Seat {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly facing?: number;
}

/** Part of the roof placed in the plan (format 20): a window in the slope or a dormer, by the shape of its roof. */
export type RoofElementKind = 'window' | 'shed' | 'gable' | 'flat';

/** One key of a switch: where it is on the front (cm, middle, like parts) and what it does unless told otherwise. */
export interface DeviceKey {
  /** dimmer: every press takes the next brightness. shade: up and down for shutters and blinds. */
  readonly kind: 'light' | 'dimmer' | 'shade';
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly h: number;
  /** What a new switch operates. Missing: everything in its room. */
  readonly lights?: 'main' | 'accent' | 'house';
  readonly shades?: 'house';
}

export interface WallDevice {
  /** Sign in the plan, after the usual signs of electrical drawings. */
  readonly symbol: 'switch' | 'shade' | 'socket' | 'data' | 'climate' | 'bell' | 'sensor';
  /** Keys that do something in the 3D view, from left to right. */
  readonly keys: readonly DeviceKey[];
}

/**
 * A leaf of a gate (cm, real size, like the parts of CatalogItem.fit). It turns around an upright line at `hinge` on
 * its back face and opens to the back (−y), into the garden.
 */
export interface GateLeaf {
  /** x of the hinge side. */
  readonly hinge: number;
  /** Where the leaf reaches from the hinge: 1 = to the right (+x), −1 = to the left. */
  readonly to: 1 | -1;
  readonly width: number;
  readonly thickness: number;
  /** Lower edge and height of the leaf. */
  readonly bottom: number;
  readonly height: number;
  /** Middle of the axle that the handle turns. */
  readonly spindle: { readonly x: number; readonly z: number };
}

export interface CatalogItem {
  /** Resolved by objectItem. Keep raw part colors intact for detail generators. */
  readonly design?: import('../model/types').FurnitureDesign;
  readonly id: string;
  readonly name: string;
  readonly category: CategoryId;
  /** Default size (cm): width (x), depth (y), height (z). */
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  /** Default height of the base above the floor (cm), e.g. for wall cabinets and ceiling lamps. */
  readonly elevation?: number;
  /**
   * Belongs to the ceiling of the room, whatever its height: 'ceiling' hangs right below it (lamps, recessed
   * spots), 'full' stands on the floor and reaches up to it (a built-in fireplace). Worked out when it is placed.
   */
  readonly mount?: 'ceiling' | 'full' | 'chimney';
  /** Placed with its back against a wall when moved close to one (sofa, bed, wardrobe …). */
  readonly againstWall?: boolean;
  /** Lines up along the plot boundary when moved close to it, on the inner side (hedges, privacy screens). */
  readonly againstBoundary?: boolean;
  /** Resolved by objectItem: this much (cm) is missing from the catalog lamp's cord, already taken off `height`. */
  readonly shorterCord?: number;
  /** Lamps: where the light comes from. */
  readonly light?: LampLight;
  /** Stairs: every step is its own obstacle you can climb, and the floor above gets a hole. */
  readonly stair?: StairInfo;
  /**
   * Balcony or roof terrace ('slab', with `posts` on its own feet) or an open void ('void', a hole in the floor and in
   * the ceiling below). Their railings come from model/platforms.ts.
   */
  readonly platform?: { readonly kind: 'slab' | 'void'; readonly posts?: boolean };
  /**
   * Walking: 'parts' collides with the single parts (a tree's trunk, the glass walls of a shower) instead of
   * the whole bounding box. Parts that start above head height (crown, parasol canopy, rain shower head),
   * parts low enough to step over (shower tray) and `passable` parts (shower door) never block.
   */
  readonly collision?: 'parts';
  /** Walking: places to sit down (chairs, sofas, benches). */
  readonly seats?: readonly Seat[];
  /**
   * Items that adapt to their size instead of being stretched (a hedge gets more bushes, a shelf more
   * boards): builds the parts for the real size in cm. `parts` must be `fit` at the default size.
   */
  readonly fit?: (size: FitSize) => Part[];
  /** Open shelves (with `fit`): the side panels can be left out, see PlacedObject.openSides. */
  readonly openSides?: boolean;
  /** More words the catalog search finds the item by (e.g. "Dachbodentreppe" for the attic ladder). */
  readonly keywords?: readonly string[];
  /**
   * Folding item (folding table): `fit` builds the open state, or the folded one with `folded`. The open
   * parts carry `fold`, so the 3D view can fold them up and down (while walking and in VR too), and the
   * object keeps its state in PlacedObject.folded.
   */
  readonly foldable?: boolean;
  /**
   * Gate: its leaves at the given size. They open like doors while walking (catalog/gates.ts); `fit` marks what moves
   * with Part.leaf.
   */
  readonly leaves?: (size: FitSize) => GateLeaf[];
  /** Roof windows and dormers: they become part of the house (model/attic.ts) instead of a piece of furniture. */
  readonly roofElement?: RoofElementKind;
  /** Switches, sockets and other controls on the wall or ceiling (format 25). */
  readonly device?: WallDevice;
  readonly parts: readonly Part[];
}

/**
 * A hinge line parallel to the item's x axis, at depth `y` and height `z` (cm, real size). Folded, the
 * part has turned about it by `angle` degrees; positive angles turn the front (+y) downwards.
 */
export interface FoldHinge {
  readonly y: number;
  readonly z: number;
  readonly angle: number;
  /** Part of the folding (0 … 1) during which this hinge turns: first the leg, then the top. Default 0 … 1. */
  readonly from?: number;
  readonly to?: number;
  /** Starts and stops gently (heavy parts such as the lid of an attic ladder). */
  readonly ease?: boolean;
}

/**
 * How a part of a folding item moves (see CatalogItem.foldable): it turns about its hinges, the innermost
 * first (a table leg folds against the top, which itself folds down). `shrink` telescopes the part about
 * its innermost hinge to this share of its height when folded (a leg longer than the top is deep).
 */
export interface PartFold {
  readonly hinges: readonly FoldHinge[];
  readonly shrink?: number;
}
