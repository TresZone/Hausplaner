import type { FrontProfile, FurnitureDesign, FurnitureStyle, FurnitureZone } from '../model/types';
import { C, partFinish } from './parts';
import { CUSTOM_STAIR_ID, STEEL_COLOR, STORAGE_DOOR_COLOR } from './stairs';
import type { CatalogItem, Finish, Part } from './types';

type Sample = { name: string; color: string; finish: Finish };
const sample = (name: string, color: string, finish: Finish): Sample => ({ name, color, finish });
export const samples = {
  pearl: sample('Porzellan', '#f4f1e9', 'lacquer'),
  sand: sample('Sand', '#c4b29b', 'lacquer'),
  fog: sample('Kiesel', '#92958f', 'lacquer'),
  graphite: sample('Graphit', '#35393d', 'lacquer'),
  sage: sample('Salbei', '#879880', 'lacquer'),
  pine: sample('Tanne', '#34534e', 'lacquer'),
  ocean: sample('Tintenblau', '#304862', 'lacquer'),
  clay: sample('Ton', '#aa6249', 'lacquer'),
  ash: sample('Ahorn', C.lightWood, 'wood'),
  oak: sample('Eiche', C.oak, 'wood'),
  walnut: sample('Nussbaum', C.walnut, 'wood'),
  smoked: sample('Räuchereiche', C.darkWood, 'wood'),
  marble: sample('Marmor', C.marble, 'stone'),
  stone: sample('Kalkstein', '#d2cabc', 'stone'),
  basalt: sample('Basalt', '#45494a', 'stone'),
  brass: sample('Messing', C.brass, 'chrome'),
  chrome: sample('Chrom', C.chrome, 'chrome'),
  bronze: sample('Bronze', '#976845', 'metal'),
  steel: sample('Edelstahl', C.metal, 'steel'),
  black: sample('Schwarz', C.blackMetal, 'plastic'),
  linen: sample('Leinen', C.linen, 'fabric'),
  tweed: sample('Tweed', C.fabricGrey, 'fabric'),
  boucle: sample('Bouclé', '#dfcba6', 'fabric'),
  moss: sample('Moos', C.fabricGreen, 'fabric'),
  rust: sample('Rostrot', C.fabricRust, 'fabric'),
  velvet: sample('Samtblau', C.velvet, 'fabric'),
  petrol: sample('Petrol', '#275358', 'fabric'),
  leather: sample('Cognac', '#a7653f', 'leather'),
  hide: sample('Espresso', '#523b34', 'leather'),
  ivory: sample('Elfenbein', '#f4efdf', 'ceramic'),
  slate: sample('Schiefer', '#525353', 'ceramic'),
  jade: sample('Jade', '#7e9e92', 'ceramic'),
  terra: sample('Terrakotta', '#b26a4c', 'terracotta'),
  blush: sample('Rosé', '#d1aa98', 'ceramic'),
  blue: sample('Kobalt', '#425d83', 'ceramic'),
};
export type SampleId = keyof typeof samples;

interface Collection {
  name: string;
  profile: FrontProfile;
  colors: Record<FurnitureZone, SampleId>;
}
export const collections: Record<FurnitureStyle, Collection> = {
  nordic: {
    name: 'Nordisch',
    profile: 'plain',
    colors: {
      body: 'ash',
      upper: 'ash',
      top: 'marble',
      trim: 'steel',
      textile: 'boucle',
      accent: 'moss',
      appliance: 'pearl',
      ceramic: 'ivory',
    },
  },
  country: {
    name: 'Landhaus',
    profile: 'frame',
    colors: {
      body: 'sage',
      upper: 'sage',
      top: 'oak',
      trim: 'brass',
      textile: 'linen',
      accent: 'rust',
      appliance: 'sand',
      ceramic: 'jade',
    },
  },
  loft: {
    name: 'Loft',
    profile: 'plain',
    colors: {
      body: 'graphite',
      upper: 'graphite',
      top: 'smoked',
      trim: 'black',
      textile: 'leather',
      accent: 'tweed',
      appliance: 'black',
      ceramic: 'slate',
    },
  },
  atelier: {
    name: 'Atelier',
    profile: 'fluted',
    colors: {
      body: 'walnut',
      upper: 'walnut',
      top: 'marble',
      trim: 'bronze',
      textile: 'petrol',
      accent: 'boucle',
      appliance: 'graphite',
      ceramic: 'terra',
    },
  },
  coast: {
    name: 'Küste',
    profile: 'frame',
    colors: {
      body: 'ocean',
      upper: 'ocean',
      top: 'stone',
      trim: 'chrome',
      textile: 'velvet',
      accent: 'linen',
      appliance: 'steel',
      ceramic: 'blue',
    },
  },
};

/**
 * Stairs (format 24) have other surfaces than furniture: `top` are the treads, `body` the risers and closed sides
 * and `trim` the steel. A style therefore chooses its own set for them.
 */
export type StairZone = 'top' | 'body' | 'trim';
export const stairCollections: Record<FurnitureStyle, Record<StairZone, SampleId>> = {
  nordic: { top: 'ash', body: 'pearl', trim: 'pearl' },
  country: { top: 'oak', body: 'sage', trim: 'black' },
  loft: { top: 'smoked', body: 'graphite', trim: 'black' },
  atelier: { top: 'walnut', body: 'sand', trim: 'bronze' },
  coast: { top: 'ash', body: 'ocean', trim: 'pearl' },
};
export const stairZones: Record<StairZone, string> = { top: 'Stufen', body: 'Setzstufen & Seiten', trim: 'Stahl' };

export const profiles: Record<FrontProfile, string> = { plain: 'Glatt', frame: 'Rahmen', fluted: 'Rillen' };
export const zones: Record<FurnitureZone, { name: string; options: SampleId[]; custom: Finish }> = {
  body: {
    name: 'Korpus',
    options: ['ash', 'oak', 'walnut', 'smoked', 'pearl', 'sand', 'sage', 'pine', 'clay', 'ocean', 'fog', 'graphite'],
    custom: 'lacquer',
  },
  upper: {
    name: 'Oberschränke',
    options: ['ash', 'oak', 'walnut', 'smoked', 'pearl', 'sand', 'sage', 'pine', 'clay', 'ocean', 'fog', 'graphite'],
    custom: 'lacquer',
  },
  top: {
    name: 'Platte',
    options: ['marble', 'stone', 'basalt', 'ash', 'oak', 'walnut', 'smoked', 'pearl', 'sand', 'graphite'],
    custom: 'lacquer',
  },
  textile: {
    name: 'Bezug',
    options: ['linen', 'boucle', 'tweed', 'moss', 'rust', 'velvet', 'petrol', 'leather', 'hide'],
    custom: 'fabric',
  },
  accent: { name: 'Akzente', options: ['linen', 'boucle', 'tweed', 'moss', 'rust', 'velvet', 'petrol'], custom: 'fabric' },
  trim: { name: 'Gestell & Details', options: ['steel', 'chrome', 'brass', 'black', 'bronze', 'pearl'], custom: 'lacquer' },
  appliance: {
    name: 'Geräte',
    options: ['steel', 'black', 'graphite', 'pearl', 'sand', 'sage', 'ocean', 'clay', 'pine'],
    custom: 'lacquer',
  },
  ceramic: { name: 'Keramik', options: ['ivory', 'slate', 'jade', 'terra', 'blush', 'blue'], custom: 'ceramic' },
};
export const zoneKeys = Object.keys(zones) as FurnitureZone[];
export const catalogBase = (item: CatalogItem) => item.id.split(/[|+@]/)[0]!;
/** A stair with steps, not the attic ladder or an open void of the same category. */
export const isStairItem = (item: CatalogItem) => item.category === 'stairs' && item.id.startsWith('stair-');
export const isKitchenUnit = (item: CatalogItem) =>
  item.category === 'kitchen' && !['bar-stool', 'wall-table', 'coffee-machine'].includes(catalogBase(item));

const tables = new Set([
  'coffee-table',
  'coffee-table-round',
  'table-pair',
  'dining-table',
  'round-table',
  'table-oval',
  'desk',
  'standing-desk',
  'wall-desk',
  'wall-table',
  'garden-table',
  'bench',
]);
const cabinets = new Set([
  'wardrobe',
  'sideboard',
  'nightstand',
  'dresser',
  'tv-board',
  'bath-tall-cabinet',
  'washbasin',
  'washbasin-double',
  'washbasin-vanity',
  'file-cabinet',
]);
const beds = new Set(['boxspring-bed', 'double-bed', 'single-bed', 'bunk-bed', 'crib']);
const softSeats = new Set(['sofa-2', 'sofa-3', 'corner-sofa', 'sofa-lounge', 'armchair', 'armchair-fabric']);
const protectedFinishes = new Set<Finish>(['glass', 'mirror', 'plant', 'water', 'screen']);
const ineligible = (item: CatalogItem) =>
  item.category === 'stairs' || item.category === 'placeholder' || item.id === 'unknown';

export function isUpper(item: CatalogItem) {
  return ['wall-cabinet', 'wall-cabinet-glass', 'wall-cabinet-corner', 'wall-shelf-kitchen'].includes(catalogBase(item));
}
export const detailOptions = {
  handles: { label: 'Griffe', values: { push: 'Grifflos', rail: 'Griffleiste', button: 'Knopf', bridge: 'Bügel' } },
  splash: { label: 'Rückwand', values: { glass: 'Glas', marble: 'Marmor', tile: 'Fliesen', oak: 'Eiche' } },
  legs: { label: 'Möbelfüße', values: { block: 'Eckig', round: 'Rund', taper: 'Konisch', brass: 'Messingkappe' } },
  padding: { label: 'Polsterform', values: { box: 'Geradlinig', cloud: 'Weich gerundet', tuft: 'Gesteppt' } },
} as const;
export type DetailKey = keyof typeof detailOptions;
export const detailKeys = Object.keys(detailOptions) as DetailKey[];
export function isPull(item: CatalogItem, p: Part) {
  if (!p.pull) return false;
  const id = catalogBase(item);
  if (id === 'stove' || id.startsWith('fridge')) return false;
  // Retain the handles that operate the oven and fridge.
  if (id === 'kitchen-row' && ((Math.abs(p.x) > 93 && p.h >= 29) || (Math.abs(p.x) === 80 && p.w === 44))) return false;
  return !(id === 'tall-oven' && p.w === 44);
}
const hasBack = new Set([
  'kitchen-base',
  'kitchen-drawers',
  'kitchen-sink',
  'dishwasher',
  'stove',
  'cooktop-induction',
  'cooktop-downdraft',
  'kitchen-corner',
  'kitchen-corner-carousel',
  'kitchen-row',
]);
export const isLeg = (p: Part) => p.z === 0 && p.h >= 5 && p.h <= 85 && p.w < 12 && p.d < 12 && !p.pitch;
export function supportsDetail(item: CatalogItem, key: DetailKey) {
  const id = catalogBase(item);
  if (key === 'handles')
    return id === 'kitchen-island-flush' || id === 'tv-board' || item.parts.some((p) => isPull(item, p));
  if (key === 'splash') return hasBack.has(id);
  if (key === 'padding') return softSeats.has(id) && item.parts.some((p) => p.z === 34 && p.shape === 'box');
  return ['living', 'sleeping', 'office'].includes(item.category) && item.parts.filter(isLeg).length >= 4;
}

// Identify parts before tinting. Keep glass, food, displays, light emitters and foliage intact.
export function zoneOf(item: CatalogItem, p: Part): FurnitureZone | undefined {
  const zone = originalZone(item, p);
  if (zone === 'body' && (isUpper(item) || (catalogBase(item) === 'kitchen-row' && p.z >= 139))) return 'upper';
  return zone;
}
function originalZone(item: CatalogItem, p: Part): FurnitureZone | undefined {
  if (p.zone) return p.zone === 'fixed' ? undefined : p.zone;
  if (isStairItem(item)) return stairZoneOf(p);
  if (ineligible(item) || p.glow || (p.opacity !== undefined && p.opacity < 1) || p.role === 'plinth') return;
  const f = partFinish(p),
    c = p.color,
    id = catalogBase(item);
  if (protectedFinishes.has(f) || c === C.bark || c === C.soil || c === C.fire || c === C.ember) return;
  if (p.role === 'worktop') return 'top';
  const metal = f === 'chrome' || f === 'metal' || f === 'steel' || c === C.blackMetal;
  if (tables.has(id) && ((p.d >= 32 && p.w >= 35 && p.h <= 6 && p.z > 20) || (id === 'wall-table' && c === C.oak)))
    return 'top';
  if (item.category === 'kitchen' && id !== 'bar-stool' && id !== 'wall-table') {
    if (id === 'wall-shelf-kitchen') return f === 'wood' ? 'body' : metal ? 'trim' : undefined;
    if (id === 'coffee-machine') return f === 'steel' ? 'appliance' : f === 'chrome' ? 'trim' : undefined;
    if (id === 'kitchen-wine') return c === C.blackMetal ? 'appliance' : f === 'steel' ? 'trim' : undefined;
    if (id === 'kitchen-island' && c === C.marble) return 'top';
    if (f === 'wood' || f === 'lacquer') return 'body';
    if (f === 'chrome') return 'trim';
    if (c === C.metal && p.shape === 'prism' && p.hollow) return 'trim';
    if (f === 'steel' || (c === C.blackMetal && p.d > 20 && p.h > 10)) return 'appliance';
    return;
  }
  if (id === 'pool-round' || (id === 'bins' && p.w >= 50) || (id === 'robot-mower' && c === '#3d7d46')) return 'appliance';
  if (id === 'picture') return f === 'wood' ? 'body' : undefined;
  if (id === 'wall-clock') return c === C.blackMetal ? 'trim' : undefined;
  if (id === 'piano') return c === C.black ? 'body' : c === C.brass ? 'trim' : undefined;
  if (id.startsWith('wardrobe-open'))
    return (f === 'wood' || f === 'lacquer') && p.shape === 'box' && !p.radius
      ? 'body'
      : f === 'chrome'
        ? 'trim'
        : undefined;
  if (id.startsWith('plant-') || id === 'cactus' || id === 'planter') {
    return f === 'ceramic' || f === 'stone' || f === 'terracotta' || f === 'lacquer' ? 'ceramic' : undefined;
  }
  if (id === 'office-chair' && c === C.darkGrey && p.w > 20) return 'textile';
  if (f === 'fabric' || f === 'leather') {
    if (c === C.pillow) return;
    if (softSeats.has(id) && (p.pitch === 20 || p.pitch === 18 || p.pitch === 15 || c === C.towel)) return 'accent';
    if (beds.has(id) && (p.shape === 'cushion' || (p.h <= 7 && p.d <= 80))) return 'accent';
    if (c === C.rugEdge) return 'accent';
    return 'textile';
  }
  if (f === 'ceramic' || f === 'terracotta') return 'ceramic';
  if (item.category === 'lighting') return metal || c === C.white ? 'trim' : undefined;
  if (id === 'washing-machine' || id === 'dryer') return f === 'lacquer' ? 'appliance' : metal ? 'trim' : undefined;
  if (f === 'wood' || f === 'lacquer') return 'body';
  if (metal || (tables.has(id) && c === C.darkGrey)) return 'trim';
  if (item.category === 'utility' && f === 'paint' && p.w >= 20 && p.h >= 10) return 'appliance';
  if (id === 'robot-vacuum' && c === C.darkGrey) return 'appliance';
  return;
}

function stairZoneOf(p: Part): StairZone | undefined {
  if (p.color === STORAGE_DOOR_COLOR) return 'body';
  if (p.color === STEEL_COLOR || p.shape === 'cylinder') return 'trim';
  return partFinish(p) === 'wood' ? 'top' : undefined;
}

/** What a stair shows depends on how it is built; the catalog entry of the stair made to measure stands for all ways. */
function zonesOfStair(item: CatalogItem): StairZone[] {
  if (item.id === CUSTOM_STAIR_ID) return ['body', 'top', 'trim'];
  return item.parts.some((p) => stairZoneOf(p) === 'trim') ? ['top', 'trim'] : ['body', 'top'];
}

/** Color of the chosen wooden treads, so a wooden handrail can match them. */
export function stairWood(item: CatalogItem): string | undefined {
  const value = isStairItem(item) ? sampleFor(item.design, 'top', item) : undefined;
  const tread = value ? resolveSample(value, 'top') : undefined;
  return tread?.finish === 'wood' ? tread.color : undefined;
}

/**
 * The planning view draws a closed stair from plain blocks. With a color for its sides every block becomes a tread
 * on top of a painted body.
 */
export function stairBlocks(item: CatalogItem, parts: readonly Part[]): readonly Part[] {
  if (!isStairItem(item) || !availableZones(item).includes('body') || !sampleFor(item.design, 'body', item)) return parts;
  const tread = 4;
  return parts.flatMap((p) =>
    stairZoneOf(p) === 'top' && p.h > tread
      ? [{ ...p, h: p.h - tread, zone: 'body' as const }, { ...p, z: p.z + p.h - tread, h: tread }]
      : [p],
  );
}

export function isFront(item: CatalogItem, p: Part) {
  const id = catalogBase(item);
  if (p.shape !== 'box' || p.pitch || p.rotation || p.role || p.h < 8 || Math.max(p.w, p.d) < 12 || Math.min(p.w, p.d) > 3.5)
    return false;
  if (item.category === 'kitchen') return p.color === C.offWhite && id !== 'coffee-machine';
  return cabinets.has(id) && p.d === 2 && ['wood', 'lacquer'].includes(partFinish(p)) && p.y > 0;
}

const zoneCache = new WeakMap<CatalogItem, FurnitureZone[]>();
export function availableZones(item: CatalogItem): FurnitureZone[] {
  const old = zoneCache.get(item);
  if (old) return old;
  if (isStairItem(item)) {
    const zones = zonesOfStair(item);
    zoneCache.set(item, zones);
    return zones;
  }
  const found = new Set(item.parts.map((p) => zoneOf(item, p)));
  if (item.design?.handles && item.design.handles !== 'push') found.add('trim');
  const result = zoneKeys.filter((z) => found.has(z));
  zoneCache.set(item, result);
  return result;
}
export function hasProfiles(item: CatalogItem) {
  return item.parts.some((p) => isFront(item, p));
}

export function frontProfile(design?: FurnitureDesign) {
  return design?.profile ?? (design?.style && collections[design.style].profile);
}
function allowsLeather(item: CatalogItem) {
  return !!item.seats && !beds.has(catalogBase(item));
}
export function choices(item: CatalogItem, zone: FurnitureZone) {
  const options = zones[zone].options;
  return zone === 'textile' && !allowsLeather(item) ? options.filter((key) => samples[key].finish !== 'leather') : options;
}
export function sampleFor(design: FurnitureDesign | undefined, zone: FurnitureZone, item: CatalogItem): string | undefined {
  const preset = design?.style && (isStairItem(item) ? stairCollections[design.style][zone as StairZone] : collections[design.style].colors[zone]);
  const id = design?.[zone] ?? preset;
  return zone === 'textile' && id === 'leather' && !allowsLeather(item) ? 'tweed' : id;
}
export function resolveSample(value: string, zone: FurnitureZone): Sample {
  return value.startsWith('#') ? sample('Eigene Farbe', value, zones[zone].custom) : samples[value as SampleId];
}

const own = (map: object, key: unknown): key is string => typeof key === 'string' && Object.hasOwn(map, key);
export function readDesign(item: CatalogItem, data: unknown): FurnitureDesign | undefined {
  if (!data || typeof data !== 'object' || Array.isArray(data) || !availableZones(item).length) return;
  const raw = data as Record<string, unknown>;
  const style = own(collections, raw.style) ? (raw.style as FurnitureStyle) : undefined;
  const result: Record<string, string> = {};
  if (style) result.style = style;
  if (own(profiles, raw.profile) && hasProfiles(item) && raw.profile !== frontProfile({ style }))
    result.profile = raw.profile;
  for (const key of detailKeys)
    if (own(detailOptions[key].values, raw[key]) && supportsDetail(item, key)) result[key] = raw[key];
  const eligible = availableZones(item);
  const optionalTrim = !!result.handles && result.handles !== 'push' && !eligible.includes('trim');
  for (const zone of optionalTrim ? [...eligible, 'trim' as const] : eligible) {
    const value = raw[zone];
    if (typeof value !== 'string') continue;
    if (/^#[0-9a-f]{6}$/i.test(value)) result[zone] = value.toLowerCase();
    else if (choices(item, zone).includes(value as SampleId) && value !== sampleFor({ style }, zone, item))
      result[zone] = value;
  }
  return Object.keys(result).length ? result : undefined;
}

// Both plan and visit resolve finishes from the same semantic parts. This runs
// after detailed models are generated so colors never disable a mesh generator.
export function designPart(item: CatalogItem, p: Part): Part {
  if (!item.design) return p;
  const zone = zoneOf(item, p);
  if (!zone || !availableZones(item).includes(zone)) return p;
  const value = sampleFor(item.design, zone, item);
  if (!value) return p;
  const { color, finish } = resolveSample(value, zone);
  return { ...p, color, finish };
}

const variants = new Map<string, CatalogItem>();
export function designItem(item: CatalogItem, design: FurnitureDesign | undefined): CatalogItem {
  if (!design) return item;
  const id =
    item.id +
    '|design=' +
    [design.style, design.profile, ...detailKeys.map((k) => design[k]), ...zoneKeys.map((z) => design[z])].join(':');
  let result = variants.get(id);
  if (!result) {
    result = { ...item, id, design };
    if (variants.size >= 400) variants.clear();
    variants.set(id, result);
  }
  return result;
}
