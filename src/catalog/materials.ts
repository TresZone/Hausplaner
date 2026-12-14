/**
 * Surface materials for walls, floors, ceilings and the facade.
 * Walls store the material id per side (Wall.materialLeftId / materialRightId), rooms per floor and ceiling
 * (Room.floorMaterialId / ceilingMaterialId). Besides the presets below, an id can be a free color: "color:#rrggbb".
 *
 * The pattern decides which texture is generated for the "Realistisch" view (see viewer3d/textures.ts);
 * "Planung" only uses the base color.
 */

export type SurfacePattern =
  | 'paint'
  | 'plaster'
  | 'wood'
  | 'herringbone'
  | 'tiles'
  | 'brick'
  | 'concrete'
  | 'carpet'
  | 'marble'
  | 'roofTiles'
  | 'grass'
  | 'cladding'
  | 'gravel';

export type MaterialGroup = 'paint' | 'plaster' | 'wood' | 'tiles' | 'textile' | 'roof' | 'garden';

export interface SurfaceMaterial {
  readonly id: string;
  readonly name: string;
  readonly group: MaterialGroup;
  readonly floorOnly?: boolean;
  readonly pattern: SurfacePattern;
  /** Base color (CSS hex). */
  readonly color: string;
  /** Second color: joints of tiles and bricks, veins of marble, gaps between planks. */
  readonly accent?: string;
  /** 0 = mirror-like, 1 = completely matt. */
  readonly roughness: number;
  /** Size of one texture repeat in meters (e.g. two tiles). */
  readonly repeat: number;
}

export const MATERIAL_GROUPS: ReadonlyArray<{ readonly id: MaterialGroup; readonly name: string }> = [
  { id: 'paint', name: 'Farbe' },
  { id: 'plaster', name: 'Putz & Stein' },
  { id: 'wood', name: 'Holz' },
  { id: 'tiles', name: 'Fliesen' },
  { id: 'textile', name: 'Teppich' },
  { id: 'roof', name: 'Dach' },
  { id: 'garden', name: 'Garten' },
];

const paint = (id: string, name: string, color: string): SurfaceMaterial => ({
  id, name, group: 'paint', pattern: 'paint', color, roughness: 0.85, repeat: 2,
});

export const SURFACE_MATERIALS: readonly SurfaceMaterial[] = [
  // Wall paints
  paint('paint-white', 'Weiß', '#f1eee7'),
  paint('paint-warm-grey', 'Warmgrau', '#d6d0c6'),
  paint('paint-sand', 'Sand', '#e2d3b8'),
  paint('paint-sage', 'Salbeigrün', '#b7c4ad'),
  paint('paint-blue', 'Taubenblau', '#a9b8c7'),
  paint('paint-terracotta', 'Terrakotta', '#c98f73'),
  paint('paint-anthracite', 'Anthrazit', '#4d5155'),
  { id: 'ceiling-white', name: 'Decke weiß', group: 'paint', pattern: 'paint', color: '#fbfaf6', roughness: 0.95, repeat: 2 },
  // Plaster, stone, facade
  { id: 'plaster-white', name: 'Putz weiß', group: 'plaster', pattern: 'plaster', color: '#eeebe4', roughness: 0.95, repeat: 1.5 },
  { id: 'plaster-grey', name: 'Putz grau', group: 'plaster', pattern: 'plaster', color: '#b9b7b1', roughness: 0.95, repeat: 1.5 },
  { id: 'brick-red', name: 'Klinker rot', group: 'plaster', pattern: 'brick', color: '#9c4a34', accent: '#d8d2c6', roughness: 0.9, repeat: 1.2 },
  { id: 'brick-light', name: 'Klinker hell', group: 'plaster', pattern: 'brick', color: '#d9c7a6', accent: '#8e8a82', roughness: 0.9, repeat: 1.2 },
  { id: 'concrete', name: 'Sichtbeton', group: 'plaster', pattern: 'concrete', color: '#a8a7a2', roughness: 0.85, repeat: 2.5 },
  { id: 'marble', name: 'Marmor', group: 'plaster', pattern: 'marble', color: '#ecebe8', accent: '#8f9296', roughness: 0.2, repeat: 1.6 },
  { id: 'stone-wall', name: 'Natursteinmauer', group: 'plaster', pattern: 'brick', color: '#988974', accent: '#6f6252', roughness: 0.9, repeat: 1.2 },
  // Wood
  { id: 'oak-parquet', name: 'Eiche Parkett', group: 'wood', pattern: 'wood', color: '#c9a57a', accent: '#8d6a45', roughness: 0.45, repeat: 1.6 },
  { id: 'oak-herringbone', name: 'Eiche Fischgrät', group: 'wood', floorOnly: true, pattern: 'herringbone', color: '#c19e76', accent: '#826345', roughness: 0.43, repeat: 3.4 },
  { id: 'oak-light', name: 'Eiche hell', group: 'wood', pattern: 'wood', color: '#dcc4a0', accent: '#a88a63', roughness: 0.5, repeat: 1.6 },
  { id: 'walnut', name: 'Nussbaum', group: 'wood', pattern: 'wood', color: '#7a5539', accent: '#4c3221', roughness: 0.4, repeat: 1.6 },
  { id: 'larch-cladding', name: 'Holzfassade Lärche', group: 'wood', pattern: 'cladding', color: '#b98e5e', accent: '#6d4f31', roughness: 0.8, repeat: 1.2 },
  // Tiles
  { id: 'tiles-white', name: 'Fliesen weiß', group: 'tiles', pattern: 'tiles', color: '#f4f4f2', accent: '#c9c6bf', roughness: 0.15, repeat: 0.6 },
  { id: 'tiles-grey', name: 'Fliesen grau 60 × 60', group: 'tiles', pattern: 'tiles', color: '#8f8d89', accent: '#6d6b67', roughness: 0.35, repeat: 1.2 },
  { id: 'tiles-sand', name: 'Fliesen Sand', group: 'tiles', pattern: 'tiles', color: '#d4c7b0', accent: '#a59a86', roughness: 0.35, repeat: 1.2 },
  { id: 'tiles-anthracite', name: 'Fliesen anthrazit', group: 'tiles', pattern: 'tiles', color: '#3f4246', accent: '#2b2d30', roughness: 0.3, repeat: 1.2 },
  // Textile
  { id: 'carpet-grey', name: 'Teppich grau', group: 'textile', pattern: 'carpet', color: '#8f9192', roughness: 1, repeat: 1 },
  { id: 'carpet-beige', name: 'Teppich beige', group: 'textile', pattern: 'carpet', color: '#c8b9a1', roughness: 1, repeat: 1 },
  // Roof coverings (Phase 7)
  { id: 'roof-tiles', name: 'Dachziegel rot', group: 'roof', pattern: 'roofTiles', color: '#9b4a32', accent: '#5e2a1c', roughness: 0.7, repeat: 1.2 },
  { id: 'roof-tiles-anthracite', name: 'Dachziegel anthrazit', group: 'roof', pattern: 'roofTiles', color: '#4a4c50', accent: '#26282b', roughness: 0.6, repeat: 1.2 },
  { id: 'roof-tiles-brown', name: 'Dachziegel braun', group: 'roof', pattern: 'roofTiles', color: '#6e4a36', accent: '#3b271c', roughness: 0.7, repeat: 1.2 },
  { id: 'roof-metal', name: 'Blechdach', group: 'roof', pattern: 'cladding', color: '#6f767c', accent: '#4a4f54', roughness: 0.45, repeat: 1.5 },
  { id: 'roof-gravel', name: 'Kies (Flachdach)', group: 'roof', pattern: 'gravel', color: '#a59f94', accent: '#6f6a62', roughness: 0.95, repeat: 0.8 },
  { id: 'roof-green', name: 'Gründach', group: 'roof', pattern: 'grass', color: '#7c9354', roughness: 1, repeat: 2 },
  // Garden surfaces (Phase 7): chosen by the kind of area, not offered in the pickers
  { id: 'garden-decking', name: 'Holzterrasse', group: 'garden', pattern: 'cladding', color: '#a8794e', accent: '#5f4129', roughness: 0.75, repeat: 1.2 },
  { id: 'garden-paving', name: 'Pflaster', group: 'garden', pattern: 'tiles', color: '#a19c94', accent: '#6c6862', roughness: 0.85, repeat: 0.5 },
  { id: 'garden-gravel', name: 'Kies', group: 'garden', pattern: 'gravel', color: '#c3b9a8', accent: '#857c6e', roughness: 0.95, repeat: 0.8 },
  { id: 'garden-soil', name: 'Beet', group: 'garden', pattern: 'gravel', color: '#5e4634', accent: '#3a2a1f', roughness: 1, repeat: 1.2 },
  // Surroundings (format 9): street, sidewalk and the plain blocks of the neighbouring houses
  { id: 'garden-asphalt', name: 'Asphalt', group: 'garden', pattern: 'concrete', color: '#5b5e62', roughness: 0.9, repeat: 1.5 },
  { id: 'garden-sidewalk', name: 'Gehwegplatten', group: 'garden', pattern: 'tiles', color: '#b9b5ae', accent: '#8a867f', roughness: 0.85, repeat: 0.3 },
  { id: 'neighbour-wall', name: 'Nachbarhaus', group: 'garden', pattern: 'plaster', color: '#e6e2da', roughness: 0.95, repeat: 2 },
  { id: 'neighbour-roof', name: 'Nachbarhaus Dach', group: 'garden', pattern: 'plaster', color: '#8d9095', roughness: 0.9, repeat: 2 },
];

/** Materials used directly by the 3D view (ground, default roof). */
export const SPECIAL_MATERIALS = {
  grass: { id: 'grass', name: 'Rasen', group: 'textile', pattern: 'grass', color: '#6f8f4a', roughness: 1, repeat: 3 },
  roofTiles: { id: 'roof-tiles', name: 'Dachziegel rot', group: 'roof', pattern: 'roofTiles', color: '#9b4a32', accent: '#5e2a1c', roughness: 0.7, repeat: 1.2 },
} as const satisfies Record<string, SurfaceMaterial>;

export const DEFAULT_MATERIALS = {
  wall: 'paint-white',
  facade: 'plaster-white',
  floor: 'oak-parquet',
  ceiling: 'ceiling-white',
  roof: 'roof-tiles',
  flatRoof: 'roof-gravel',
} as const;

const BY_ID = new Map<string, SurfaceMaterial>(
  [...Object.values(SPECIAL_MATERIALS), ...SURFACE_MATERIALS].map((material) => [material.id, material]),
);

const COLOR_PREFIX = 'color:';

/** Id of a free color, e.g. "color:#a0b0c0". */
export const colorMaterialId = (hex: string): string => `${COLOR_PREFIX}${hex.toLowerCase()}`;

/** Resolves a material id; unknown or missing ids fall back to `fallbackId`. */
export function findSurfaceMaterial(id: string | undefined, fallbackId: string): SurfaceMaterial {
  if (id?.startsWith(COLOR_PREFIX)) {
    const color = id.slice(COLOR_PREFIX.length);
    if (/^#[0-9a-f]{6}$/i.test(color)) return { ...paint(id, 'Eigene Farbe', color) };
  }
  return (id ? BY_ID.get(id) : undefined) ?? BY_ID.get(fallbackId) ?? SURFACE_MATERIALS[0]!;
}
