/**
 * Photo textures for the "Realistisch" view (package 8): real surfaces photographed and scanned by Poly Haven
 * (https://polyhaven.com), licence CC0 (free for any use, no credit required – listed in the README anyway).
 * The files lie in public/textures/v1/<family>/ in two sizes and are made by tools/prepare_textures.py.
 *
 * One photo serves several materials: each material keeps its own color (the photo is tinted to the material's
 * color by its average color, see photoTint). Photos used for very different colors are stored in grey
 * (e.g. roof tiles in anthracite from a red clay photo); the others keep their natural shades. Materials without a photo (paints, tiles, carpet, marble, metal
 * roof) keep their generated textures, and so does every material while a photo is still loading or when it
 * cannot be loaded (single HTML file, offline before first use).
 */

export type PhotoFamily =
  | 'grass'
  | 'asphalt'
  | 'paving'
  | 'sidewalk'
  | 'gravel'
  | 'soil'
  | 'plaster'
  | 'brick'
  | 'brickGrey'
  | 'concrete'
  | 'woodFloor'
  | 'cladding'
  | 'decking'
  | 'roofTiles'
  | 'roofTilesGrey';

export interface PhotoTexture {
  /** Name of the asset at Poly Haven (https://polyhaven.com/a/<asset>). */
  readonly asset: string;
  readonly name: string;
  /** Size of the photographed piece in meters: one repeat of the texture. */
  readonly size: number;
  readonly author: string;
  /** Average color of the color map, linear RGB 0–1. */
  readonly mean: readonly [number, number, number];
  /** Average of the roughness map (0–1). */
  readonly roughness: number;
}

export const PHOTO_TEXTURES: Readonly<Record<PhotoFamily, PhotoTexture>> = {
  grass: { asset: 'leafy_grass', name: 'Rasen', size: 2.0, author: 'Charlotte Baglioni', mean: [0.2294, 0.1697, 0.0754], roughness: 0.685 },
  asphalt: { asset: 'asphalt_01', name: 'Asphalt', size: 2.08, author: 'Dario Barresi, Charlotte Baglioni', mean: [0.0602, 0.0602, 0.0602], roughness: 0.771 },
  paving: { asset: 'brick_pavement_02', name: 'Pflaster', size: 2.0, author: 'Charlotte Baglioni', mean: [0.0603, 0.0603, 0.0603], roughness: 0.881 },
  sidewalk: { asset: 'concrete_pavement', name: 'Gehwegplatten', size: 1.8, author: 'Charlotte Baglioni', mean: [0.1472, 0.1472, 0.1472], roughness: 0.862 },
  gravel: { asset: 'gravel_stones', name: 'Kies', size: 2.0, author: 'Amal Kumar', mean: [0.0537, 0.0537, 0.0537], roughness: 0.781 },
  soil: { asset: 'farm_soil', name: 'Erde', size: 2.0, author: 'Amal Kumar', mean: [0.0756, 0.0397, 0.0169], roughness: 0.977 },
  plaster: { asset: 'painted_plaster_wall', name: 'Putz', size: 2.0, author: 'Amal Kumar', mean: [0.3568, 0.3568, 0.3568], roughness: 0.919 },
  brick: { asset: 'red_brick', name: 'Klinker rot', size: 1.4, author: 'Rob Tuytel', mean: [0.2537, 0.1249, 0.0757], roughness: 0.923 },
  brickGrey: { asset: 'red_brick', name: 'Klinker (grau, eingefärbt)', size: 1.4, author: 'Rob Tuytel', mean: [0.1498, 0.1498, 0.1498], roughness: 0.923 },
  concrete: { asset: 'concrete_wall_008', name: 'Sichtbeton', size: 2.71, author: 'Dario Barresi, Charlotte Baglioni', mean: [0.2266, 0.2266, 0.2266], roughness: 0.737 },
  woodFloor: { asset: 'laminate_floor_02', name: 'Holzboden', size: 1.7, author: 'Dario Barresi, Charlotte Baglioni', mean: [0.3222, 0.2125, 0.1231], roughness: 0.377 },
  cladding: { asset: 'wood_planks', name: 'Holzschalung', size: 1.5, author: 'Amal Kumar', mean: [0.1851, 0.0959, 0.0397], roughness: 0.862 },
  decking: { asset: 'wood_floor_deck', name: 'Terrassendielen', size: 1.8, author: 'Dimitrios Savva', mean: [0.0466, 0.0466, 0.0466], roughness: 0.44 },
  roofTiles: { asset: 'clay_roof_tiles_02', name: 'Dachziegel rot', size: 2.5, author: 'Amal Kumar', mean: [0.2436, 0.0682, 0.0212], roughness: 0.915 },
  roofTilesGrey: { asset: 'clay_roof_tiles_02', name: 'Dachziegel (grau, eingefärbt)', size: 2.5, author: 'Amal Kumar', mean: [0.098, 0.098, 0.098], roughness: 0.915 },
};

/** Which photo each surface material uses; materials not listed keep their generated texture. */
const PHOTO_OF_MATERIAL: Readonly<Record<string, PhotoFamily>> = {
  grass: 'grass',
  'roof-green': 'grass',
  'garden-asphalt': 'asphalt',
  'garden-paving': 'paving',
  'garden-sidewalk': 'sidewalk',
  'garden-gravel': 'gravel',
  'roof-gravel': 'gravel',
  'garden-soil': 'soil',
  'plaster-white': 'plaster',
  'plaster-grey': 'plaster',
  'neighbour-wall': 'plaster',
  'neighbour-roof': 'plaster',
  'brick-red': 'brick',
  'brick-light': 'brickGrey',
  concrete: 'concrete',
  'oak-parquet': 'woodFloor',
  'oak-light': 'woodFloor',
  walnut: 'woodFloor',
  'larch-cladding': 'cladding',
  'garden-decking': 'decking',
  'roof-tiles': 'roofTiles',
  'roof-tiles-anthracite': 'roofTilesGrey',
  'roof-tiles-brown': 'roofTilesGrey',
};

export function photoFamilyOf(materialId: string): PhotoFamily | undefined {
  return PHOTO_OF_MATERIAL[materialId];
}

/** Pixel sizes of the files: the large ones for the highest quality, the small ones everywhere else. */
export const PHOTO_SIZES = [512, 1024] as const;
export type PhotoSize = (typeof PHOTO_SIZES)[number];

/** File size to load for a quality level's texture size: 1024 only where 1024 or more is asked for. */
export function photoSize(textureSize: number): PhotoSize {
  return textureSize >= 1024 ? 1024 : 512;
}

/** Path of one map, relative to the app (works in any sub folder, e.g. on GitHub Pages). */
export function photoUrl(family: PhotoFamily, map: 'color' | 'normal' | 'rough', size: PhotoSize): string {
  return `./textures/v1/${family}/${map}-${size}.jpg`;
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/**
 * Factors for the material color (linear RGB) that tint the photo to `hex`: the photo's average becomes the
 * material's color, its light and dark spots stay. Factors above 1 are fine (the photo is darker on average).
 */
export function photoTint(family: PhotoFamily, hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  const target = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((c) => toLinear(c / 255));
  const mean = PHOTO_TEXTURES[family].mean;
  return [0, 1, 2].map((i) => target[i]! / Math.max(mean[i]!, 0.005)) as [number, number, number];
}

/** Roughness factor so the photo's roughness map averages to the material's roughness. */
export function photoRoughness(family: PhotoFamily, roughness: number): number {
  return roughness / Math.max(PHOTO_TEXTURES[family].roughness, 0.05);
}
