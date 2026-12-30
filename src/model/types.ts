import type { Vec2 } from '../utils/vec2';
import type { NeighbourRoof } from './neighbourRoof';

export type { Vec2 };
export type Id = string;

/**
 * Version of the JSON format. Increase it whenever the structure changes and add a
 * migration step in io/projectJson.ts so that older files can still be opened.
 */
export const MODEL_VERSION = 25;

export type LedChannel = 'task' | 'base' | 'back' | 'step' | 'strip';
export interface LedSetting {
  readonly color: string;
  /** Relative output, 0..2. */
  readonly power: number;
}
export interface CeilingCove extends LedSetting {
  /** Dimensions in cm from the original ceiling and walls. */
  readonly drop: number;
  readonly gap: number;
}
export type IndirectLights = Readonly<Partial<Record<LedChannel, LedSetting>>>;
export interface DesignEntry {
  readonly catalogId: string;
  readonly design?: FurnitureDesign;
}
export interface SavedDesign {
  readonly name: string;
  readonly entries: readonly DesignEntry[];
}

/**
 * The single source of truth. 2D plan and (later) 3D scene are derived from it, never the other way round.
 * All objects are immutable: changes create new objects (see model/commands.ts).
 *
 * Units: centimeters. Plan coordinates: x to the right, y downwards (3D will map plan-y to world-z).
 */
export interface Project {
  readonly designs?: readonly SavedDesign[];
  readonly version: number;
  readonly id: Id;
  readonly name: string;
  readonly floors: readonly Floor[];
  readonly materials: readonly Material[];
  /** Garden and outdoor surfaces around the house (Phase 7). */
  readonly site: Site;
  /**
   * Offline (default) or online project (format 6). Only online projects may contact the official map servers,
   * e.g. to load the real plot ("Grundstück"); offline projects never contact any server.
   */
  readonly mode: ProjectMode;
}

export type ProjectMode = 'offline' | 'online';

export interface Floor {
  readonly id: Id;
  readonly name: string;
  /** Height of the finished floor above ground level (cm). */
  readonly elevation: number;
  /** Default storey height (cm), used for new walls and later for ceilings. */
  readonly height: number;
  readonly walls: readonly Wall[];
  /** Doors and windows. */
  readonly openings: readonly Opening[];
  /** Rooms, detected automatically from the walls. */
  readonly rooms: readonly Room[];
  /** Furniture and other placed objects (Phase 5); stairs are objects too (catalog category "stairs"). */
  readonly objects: readonly PlacedObject[];
  /** Roof on top of this floor's walls (Phase 7); usually only on the top floor. */
  readonly roof?: Roof;
  /**
   * Own roofs over the parts of this floor that the floor above does not cover (format 15), e.g. a
   * single-storey granny flat or garage next to a two-storey house. Parts without one get a plain flat roof.
   */
  readonly annexRoofs?: readonly AnnexRoof[];
}

/** 'hip' (format 23): four faces of the same slope, two at the sides and one at each end. */
export type RoofKind = 'gable' | 'shed' | 'flat' | 'hip';

/** Color of gutters and downpipes (format 23). */
export const GUTTER_COLORS = ['zinc', 'anthracite', 'white', 'copper'] as const;
export type GutterColor = (typeof GUTTER_COLORS)[number];

/**
 * Roof over the rectangle around a floor's outer walls (Phase 7).
 * Gable (Satteldach): two slopes meeting at the ridge. Shed (Pultdach): one slope. Flat (Flachdach).
 */
export interface Roof {
  readonly kind: RoofKind;
  /** Slope in degrees (ignored for flat roofs). */
  readonly pitch: number;
  /** How far the roof reaches past the outer walls (cm). */
  readonly overhang: number;
  /** Direction of the ridge in the plan: along x (left–right) or y (top–bottom). Shed roofs rise across it. */
  readonly ridge: 'x' | 'y';
  /** Shed roofs: the high side is at the larger coordinate instead of the smaller one. */
  readonly flipped?: boolean;
  readonly materialId?: Id;
  /**
   * Turn of the roof in the plan (degrees, clockwise, format 7): set when the whole plan is turned by an angle
   * that is not a multiple of 90°, so the roof follows the house. Missing = 0.
   */
  readonly angle?: number;
  /** Solar modules on the roof (format 10). Missing: none. */
  readonly solar?: RoofSolar;
  /**
   * Attic floor (format 20), pitched roofs only: height of the knee wall ("Kniestock", cm), measured inside at
   * the eave wall. The roof then comes down into the storey and its rooms get sloped ceilings. Missing: the
   * roof sits on top of the full-height walls and the rooms below have a flat ceiling.
   */
  readonly knee?: number;
  /** Attic floor (format 20): no flat ceiling, the rooms are open up to the ridge. Missing = flat ceiling at wall height. */
  readonly open?: boolean;
  /** Gutters along the eaves and downpipes to the ground (format 23), not on flat roofs. Missing: none. */
  readonly gutter?: GutterColor;
}

/**
 * Roof over one part of a floor that has no floor above it (format 15). The part is found again from a point
 * inside it, so the roof stays with its part while walls are moved (see model/buildingParts.ts).
 */
export interface AnnexRoof extends Roof {
  /** A point inside the part (plan cm). */
  readonly at: Vec2;
}

/** One face of a roof: the first (or only) one, or the second face of a gable roof. */
export type RoofFaceId = 'a' | 'b';

/** A solar module type: size (cm) and peak power (watts). */
export interface SolarModule {
  readonly length: number;
  readonly width: number;
  readonly watts: number;
}

/** Solar modules on a roof (format 10): as many as fit on the chosen faces, in a regular grid. */
export interface RoofSolar {
  /** Faces covered with modules. */
  readonly faces: readonly RoofFaceId[];
  readonly module: SolarModule;
  /** Upright modules (long side up the slope); otherwise lying. */
  readonly portrait: boolean;
  /** Distance of the modules from the roof edges, ridge included (cm). */
  readonly margin: number;
  /** Flat roofs (format 14): how the modules stand. Missing = lying flat, as before. */
  readonly mount?: SolarMount;
}

/**
 * How solar modules stand on a flat roof: lying flat on it, raised on racks towards south (15°, rows with a
 * gap against shading) or in east-west pairs (10°, back to back, more modules on the same roof).
 */
export type SolarMount = 'flat' | 'south' | 'eastWest';

export type SiteAreaKind =
  | 'lawn'
  | 'terrace'
  | 'paving'
  | 'gravel'
  | 'bed'
  | 'water'
  // Surroundings (format 9): street (asphalt), sidewalk (raised, with a curb) and neighbouring houses as blocks
  | 'road'
  | 'sidewalk'
  | 'neighbour';

/** A surface of the garden drawn as a polygon on the ground (plan cm). */
export interface SiteArea {
  readonly id: Id;
  readonly kind: SiteAreaKind;
  readonly polygon: readonly Vec2[];
  /** Neighbouring house (format 9): height of the block (cm). Missing: NEIGHBOUR_HEIGHT. */
  readonly height?: number;
  /** Short description, e.g. "Wohnhaus · Musterweg 3" for a house from the land registry (format 9). */
  readonly label?: string;
  /**
   * Loaded from the land registry (format 9) with "Umgebung laden": such areas are replaced when the
   * surroundings are loaded again. Areas drawn by hand never are.
   */
  readonly cadastre?: boolean;
  /** Neighbouring house from the land registry (format 11): storeys above ground, when the registry knows them. */
  readonly storeys?: number;
  /**
   * Neighbouring house (format 11): how the app estimated `height` – from the storeys in the registry, or a
   * plain guess because the registry has no storeys. Missing: the height was entered by hand (or is older).
   */
  readonly heightFrom?: NeighbourHeightSource;
  /**
   * Neighbouring house (format 21): its real roof from the 3D building model of the state, corners in plan cm
   * with z above the ground of the house. `height` is then the height of the ridge. Missing: a plain block.
   */
  readonly roof?: NeighbourRoof;
}

/** 'measured' (format 21): from the 3D building model. */
export type NeighbourHeightSource = 'storeys' | 'guess' | 'measured';

/** Height of a neighbouring house without a known height (cm): two storeys. */
export const NEIGHBOUR_HEIGHT = 650;
/** Kinds that belong to the surroundings, not to the own garden. */
export const SURROUNDING_KINDS: readonly SiteAreaKind[] = ['road', 'sidewalk', 'neighbour'];

export interface Site {
  readonly areas: readonly SiteArea[];
  /** Where the plan lies on earth (format 6). Missing: not placed (no real plot loaded). */
  readonly geo?: GeoReference;
  /** Land parcels ("Flurstücke") around the house (format 6): the own plot and its neighbours. */
  readonly parcels?: readonly Parcel[];
  /** Shape of the ground (format 12): height points of a slope. Missing or without points: flat ground. */
  readonly terrain?: Terrain;
}

/**
 * The ground around the house (format 12), described by height points ("Höhenpunkte"). Between the points the
 * ground runs in straight slopes (a triangle net, as surveyors draw it, see model/terrain.ts); beyond the outer
 * points it keeps the height of the nearest edge. All heights refer to ±0 = finished floor of the ground floor
 * (the level of the floors with elevation 0), so the house itself never moves.
 */
export interface Terrain {
  readonly points: readonly TerrainPoint[];
  /**
   * Heights of an official terrain model (format 13, imported from a GeoTIFF, e.g. "DGM1" of Hessen). When it is
   * there, it gives the ground and the height points are not used.
   */
  readonly grid?: TerrainGrid;
  /** Height above sea level ("NHN", cm) of ±0, known after importing a terrain model (format 13). */
  readonly datum?: number;
}

/**
 * A raster of ground heights (format 13): `rows` × `columns` cells of `step` cm, laid into the plan turned by
 * `angle`. Row 0 is the north edge of the map, column 0 the west edge; along a row the plan point moves by
 * (step, 0) turned clockwise by `angle`, along a column by (0, step) turned the same way.
 */
export interface TerrainGrid {
  /** Plan position (cm) of the center of the first cell (north-west corner). */
  readonly origin: Vec2;
  /** Clockwise turn of the raster in the plan (degrees): the map's rotation against the plan when it was imported. */
  readonly angle: number;
  /** Distance between the cell centers (cm). */
  readonly step: number;
  readonly columns: number;
  readonly rows: number;
  /** Heights above ±0 (cm), row after row from north to south, each row from west to east. */
  readonly heights: readonly number[];
}

/** Largest number of cells of an imported terrain raster. */
export const MAX_TERRAIN_CELLS = 90_000;

/** A known height of the ground at a point of the plan. */
export interface TerrainPoint {
  readonly id: Id;
  readonly position: Vec2;
  /** Height of the ground above ±0 (cm); negative: below the ground floor. */
  readonly height: number;
}

/** Lowest and highest height of a terrain point (cm): 50 m below and above the ground floor. */
export const TERRAIN_HEIGHT_RANGE = [-5000, 5000] as const;

/**
 * Link between the plan and the official coordinate system ETRS89 / UTM zone 32N (EPSG:25832, meters),
 * which the land survey offices in Hessen use. See model/parcels.ts for the conversion.
 */
export interface GeoReference {
  readonly crs: 'EPSG:25832';
  /** UTM easting (m) of the plan point (0, 0). */
  readonly easting: number;
  /** UTM northing (m) of the plan point (0, 0). */
  readonly northing: number;
  /** Clockwise rotation of the plan against grid north (degrees). 0: north is up in the plan. */
  readonly rotation: number;
}

/** A land parcel ("Flurstück") as a polygon in the plan (cm). Read-only data from the land registry or a file. */
export interface Parcel {
  readonly id: Id;
  /** The user's own plot (drawn strongly); false: a neighbour (drawn thin). */
  readonly main: boolean;
  /** Short name, e.g. "Flurstück 123/4". */
  readonly label: string;
  /** Gemarkung (cadastral district), e.g. "Musterhausen". */
  readonly district?: string;
  /** Flur number within the Gemarkung. */
  readonly flur?: string;
  /** Flurstück number, e.g. "123/4". */
  readonly number?: string;
  /** Official area (m²) when known; otherwise computed from the polygon. */
  readonly officialArea?: number;
  readonly polygon: readonly Vec2[];
}

/** A straight wall segment. start/end lie on the wall's center line. */
export interface Wall {
  readonly id: Id;
  readonly start: Vec2;
  readonly end: Vec2;
  /** Wall thickness (cm). */
  readonly thickness: number;
  /** Wall height (cm). */
  readonly height: number;
  /** Material of the left (+normal) and right (−normal) face (Phase 6). */
  readonly materialLeftId?: Id;
  readonly materialRightId?: Id;
  /** Parts of the two faces with a surface of their own (format 23). A later panel lies on top of earlier ones. */
  readonly panels?: readonly WallPanel[];
}

/**
 * Part of one wall side with another surface (format 23): half-height tiles, the plinth of the house, a wooden
 * field between the windows. Heights are measured from the floor, from/to along the wall from its start (cm).
 */
export interface WallPanel {
  readonly side: 'left' | 'right';
  readonly materialId: Id;
  readonly bottom: number;
  readonly top: number;
  /** Missing: from the start / up to the end of the wall. */
  readonly from?: number;
  readonly to?: number;
}

export type OpeningKind = 'door' | 'window';

/**
 * Look of a door leaf (see catalog/doors.ts): plain, raised panels, country-style boards,
 * glass inset, a front door, (format 5) a sectional garage door that runs up under the ceiling, and
 * (format 8) a glazed terrace door, a sliding door running in front of the wall and a lift-and-slide door
 * (two large glass panes, one of them slides in front of the other). 'passage' (format 23) is an open doorway:
 * no leaf and no frame, the plastered wall simply ends there.
 * Missing = automatic: front door in outer walls, plain inside.
 */
export type DoorStyle = 'flat' | 'panels' | 'country' | 'glass' | 'entrance' | 'garage' | 'terrace' | 'sliding' | 'lift-slide' | 'passage';

/**
 * Color of window frames and of the frames of glass doors (format 8), chosen separately for the inside
 * and the outside of the house. Missing = white.
 */
export type FrameColor = 'white' | 'grey' | 'anthracite' | 'black' | 'oak';

/** Surface of door leaf and frame (see catalog/doors.ts). Missing = default of the style. */
export type DoorFinish = 'white' | 'grey' | 'oak' | 'walnut' | 'anthracite';

export type WindowMode = 'openable' | 'fixed' | 'left' | 'right';

/** Door or window cut into a wall. */
export interface Opening {
  readonly id: Id;
  readonly wallId: Id;
  readonly kind: OpeningKind;
  /** Distance from the wall's start point to the opening's center, along the wall (cm). */
  readonly offset: number;
  readonly width: number;
  readonly height: number;
  /** Height of the lower edge above the floor; 0 for doors (cm). */
  readonly sillHeight: number;
  /**
   * Doors: leaf opens to the wall's right (−normal) side instead of the left (+normal) side.
   * Garage doors run into the room by default; this flag sends them to the other side.
   */
  readonly swingFlipped?: boolean;
  /** Doors: hinge at the jamb nearer to the wall's end instead of its start. */
  readonly hingeFlipped?: boolean;
  /** Doors: design of the leaf (format version 3). Missing = automatic. */
  readonly doorStyle?: DoorStyle;
  /** Doors: color or wood of leaf and frame (format version 3). Missing = default of the style. */
  readonly doorFinish?: DoorFinish;
  /**
   * Windows, terrace doors and lift-and-slide doors: frame color on the side of the rooms (format 8).
   * Inside and outside follow the rooms, not the wall's sides. Missing = white.
   */
  readonly frameInside?: FrameColor;
  /** Frame color on the outside of the house (format 8). Missing = white. */
  readonly frameOutside?: FrameColor;
  /** Windows only. Left/right are viewed from the room. Absent = all casements openable. */
  readonly windowMode?: WindowMode;
  /**
   * Corner windows (format 23): this window goes round the corner at this end of its wall, where the window of the
   * other wall meets it. Its offset follows from its width; both halves have the same height.
   */
  readonly corner?: 'start' | 'end';
  /** Windows only (format 23): height of a fixed pane below the sashes (cm), e.g. under a floor-to-ceiling window. */
  readonly fixedBelow?: number;
  /** Sun protection outside windows, terrace doors and lift-and-slide doors (format 23). Missing: none. */
  readonly shade?: WindowShade;
}

/** Roller shutter ("Rollladen") or external blind ("Raffstore") in front of a window (format 23). */
export interface WindowShade {
  readonly kind: 'shutter' | 'raffstore';
  /** How far it is lowered: 0 = up, 100 = closed. */
  readonly closed: number;
  /** Missing: like the frame outside. */
  readonly color?: FrameColor;
}

/**
 * Room detected automatically from closed wall loops (see model/rooms.ts).
 * The polygon follows the inner wall faces, so its area is the net floor area.
 * Name and materials are kept when the walls change and the room is detected again.
 */
export interface Room {
  readonly cove?: CeilingCove;
  readonly id: Id;
  readonly name: string;
  readonly polygon: readonly Vec2[];
  readonly floorMaterialId?: Id;
  readonly ceilingMaterialId?: Id;
  /**
   * The furniture in this room is decorated (format 22): plates on the dining table, books on the sideboard …
   * What stands where follows from the furniture (catalog/decoration.ts). Missing = false.
   */
  readonly decor?: boolean;
}

/** Piece of furniture or decoration: an instance of a catalog item (see catalog/catalog.ts). */
export interface PlacedObject {
  readonly id: Id;
  readonly catalogId: string;
  /** Center of the object's footprint in the plan (cm). */
  readonly position: Vec2;
  /** Height of the object's base above the floor (cm). */
  readonly elevation: number;
  /** Rotation around the vertical axis in degrees, clockwise in the plan; 0 = front faces down (+y). */
  readonly rotation: number;
  /** Size relative to the catalog item: x = width, y = depth (plan), z = height. */
  readonly scale: { readonly x: number; readonly y: number; readonly z: number };
  /** Lamps only: brightness relative to the catalog lamp (1 = 100 %, 0 = off). Missing = 1. */
  readonly brightness?: number;
  readonly indirect?: IndirectLights;
  /** Stairs (format 4): railing along the free sides, missing = "none". Balconies and voids (format 23): missing = "steel". */
  readonly railing?: StairRailingStyle;
  /** Mirrored left–right (format 7), e.g. a corner sofa with the long side on the other end. Missing = false. */
  readonly mirrored?: boolean;
  /** Placeholders only (format 7): text shown on the box in the plan, e.g. "Einbauschrank". */
  readonly label?: string;
  /** Placeholders only (format 7): color of the box as "#rrggbb". Missing = the catalog color. */
  readonly color?: string;
  /** Stair made to measure only (format 7, catalogId "stair-custom"): shape and dimensions. */
  readonly stair?: StairConfig;
  /**
   * Open shelves and wardrobes only (format 16): side panels left out, so the boards join the next shelf
   * or a corner unit without a double wall. Left and right as seen from the front. Missing = both panels.
   */
  readonly openSides?: OpenSides;
  /** Optional per-instance finishes (format 18; stairs: format 24). Missing means the original catalog model. */
  readonly design?: FurnitureDesign;
  /**
   * Folding tables (format 17) and attic ladders (format 20): folded up. Walking and in VR they can be folded up
   * and down for a try without changing this (like doors). Missing = open.
   */
  readonly folded?: boolean;
  /** Decorated differently from its room (format 22), or outside of any room. Missing = like the room (outside: false). */
  readonly decor?: boolean;
  /**
   * Switches only (format 25): what each key operates, in the order of the keys. A missing entry (or list) means the
   * usual: the lamps or shutters of the room the switch is in. Whether they are on or lowered right now belongs to the
   * 3D view, like open doors.
   */
  readonly controls?: readonly SwitchLink[];
}

/**
 * What one key of a switch operates. `all`: every lamp of its room, `main`: the lamps at the ceiling, `accent`: all
 * others (indirect light, floor, table and wall lamps), `house`: every lamp of the house. Or single ones:
 * the id of a lamp, `<object id>#led` for the light strips of a piece of furniture, `room:<room id>` for the
 * light gap of a suspended ceiling. Shutters: `room`, `house` or the ids of windows and doors.
 */
export type LightGroup = 'all' | 'main' | 'accent' | 'house';
export type ShadeGroup = 'room' | 'house';
export interface SwitchLink {
  readonly lights?: LightGroup | readonly string[];
  readonly shades?: ShadeGroup | readonly Id[];
}

export type FurnitureStyle = 'nordic' | 'loft' | 'country' | 'atelier' | 'coast';
export type FrontProfile = 'plain' | 'frame' | 'fluted';
export type FurnitureZone = 'upper' | 'body' | 'top' | 'trim' | 'textile' | 'accent' | 'appliance' | 'ceramic';
export interface FurnitureDesign extends Readonly<Partial<Record<FurnitureZone, string>>> {
  readonly style?: FurnitureStyle;
  readonly profile?: FrontProfile;
  readonly handles?: 'push' | 'rail' | 'button' | 'bridge';
  readonly splash?: 'glass' | 'marble' | 'tile' | 'oak';
  readonly legs?: 'block' | 'round' | 'taper' | 'brass';
  readonly padding?: 'box' | 'cloud' | 'tuft';
}

/** Side panels of a shelf that are left out (see PlacedObject.openSides). */
export type OpenSides = 'left' | 'right' | 'both';

/**
 * Shape of a stair made to measure (format 7):
 * straight (gerade, optionally with a landing in between), L-shaped (viertelgewendelt mit Podest)
 * or U-shaped (halbgewendelt mit Podest, the second flight comes back next to the first).
 */
export type StairShape = 'straight' | 'l' | 'u';
export const STAIR_SHAPES: readonly StairShape[] = ['straight', 'l', 'u'];

/**
 * Dimensions of a stair made to measure (cm). The stair is built from these values, so the plan symbol,
 * the 3D model, the stairwell and walking always match. Its height follows the floor height (scale.z).
 */
export interface StairConfig {
  readonly shape: StairShape;
  /** L and U: direction of the turn when walking up. */
  readonly turn: 'left' | 'right';
  /** Width of a flight (Laufbreite). */
  readonly width: number;
  /** Number of risers (Steigungen); the last step is level with the floor above. */
  readonly risers: number;
  /** Depth of a step (Auftritt). */
  readonly tread: number;
  /** Risers before the landing (Podest); straight stairs: 0 = no landing. */
  readonly landingAfter: number;
  /** Straight: length of the landing in walking direction. U: depth of the landing. L: not used (square). */
  readonly landingDepth: number;
  /** U only: gap between the two flights (Treppenauge). */
  readonly gap: number;
  /**
   * How the stair is built (format 8): solid steps down to the floor (default), floating treads on stepped
   * steel stringers, hollow underneath ('open'), or solid with a storage cupboard door in its side ('storage').
   */
  readonly construction?: StairConstruction;
}

export type StairConstruction = 'solid' | 'open' | 'storage';

/**
 * Railing of a stair (format 4): none, wooden handrail with vertical bars, stainless steel with horizontal
 * rods, or glass panels with a steel handrail. Sides along a wall get a plain wall handrail instead.
 */
export type StairRailingStyle = 'none' | 'bars' | 'steel' | 'rods' | 'glass';
export const STAIR_RAILING_STYLES: readonly StairRailingStyle[] = ['none', 'bars', 'steel', 'rods', 'glass'];

/** Surface material (Phase 6). */
export interface Material {
  readonly id: Id;
  readonly name: string;
  /** CSS hex color, e.g. "#d9d4c7". */
  readonly color: string;
  readonly roughness: number;
}
