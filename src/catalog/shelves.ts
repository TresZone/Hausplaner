import { CATALOG, findCatalogItem, matchesSearch, searchText } from './catalog';
import type { CatalogItem } from './types';

/**
 * How the catalog is laid out for people: five groups, each with a few shelves, each shelf with short headings.
 * Furniture is sorted by room, everything else by what it is for. The technical categories (`CatalogItem.category`)
 * stay as they are: the file format's documentation uses them.
 *
 * An item may stand on several shelves (a rug in the living room and under decoration). Every item needs at least
 * one place; a test says which one is missing.
 */

export type CatalogGroupId = 'furniture' | 'power' | 'decor' | 'house' | 'garden';

export interface ShelfSection {
  readonly title: string;
  readonly items: readonly string[];
}

export interface Shelf {
  readonly id: string;
  readonly name: string;
  /** Catalog item drawn on the shelf's button. */
  readonly symbol: string;
  readonly sections: readonly ShelfSection[];
}

export interface CatalogGroup {
  readonly id: CatalogGroupId;
  readonly name: string;
  /** What is in it, as a tooltip. */
  readonly title: string;
  readonly shelves: readonly Shelf[];
}

const section = (title: string, ...items: string[]): ShelfSection => ({ title, items });
const shelf = (id: string, name: string, symbol: string, ...sections: ShelfSection[]): Shelf => ({ id, name, symbol, sections });

export const CATALOG_GROUPS: readonly CatalogGroup[] = [
  {
    id: 'furniture',
    name: 'Möbel',
    title: 'Möbel nach Raum: Wohnen, Essen, Küche, Schlafen, Kinder, Bad, Büro und Flur',
    shelves: [
      shelf(
        'living',
        'Wohnen',
        'sofa-3',
        section('Sofas & Sessel', 'sofa-3', 'sofa-2', 'corner-sofa', 'sofa-lounge', 'armchair', 'armchair-fabric', 'chair-wrap', 'pouf'),
        section('Couchtische', 'coffee-table', 'coffee-table-round', 'table-pair'),
        section('Fernseher & Musik', 'tv-board', 'tv-wall', 'piano'),
        section('Schränke & Regale', 'sideboard', 'console-slats', 'bookshelf', 'shelf-open', 'shelf-open-oak', 'shelf-corner', 'shelf-corner-oak'),
        section('Kamine', 'fireplace-stove', 'fireplace-wall', 'fireplace-corner'),
        section('Teppiche', 'rug', 'rug-round'),
      ),
      shelf(
        'dining',
        'Essen',
        'dining-table',
        section('Massivholztische', 'table-slab-x', 'table-slab-star', 'table-slab-skid', 'table-slab-large'),
        section('Esstische', 'dining-table', 'round-table', 'table-oval', 'wall-table'),
        section('Stühle', 'chair-cantilever', 'chair-cantilever-arms', 'chair-cane', 'chair-shell', 'chair-armchair', 'chair-velvet', 'chair'),
        section('Bänke & Hocker', 'bench-padded', 'bench-slab', 'bench', 'bar-stool'),
        section('Stauraum', 'sideboard', 'console-slats'),
      ),
      shelf(
        'kitchen',
        'Küche',
        'stove',
        section('Unterschränke', 'kitchen-row', 'kitchen-base', 'kitchen-drawers', 'kitchen-corner', 'kitchen-corner-carousel'),
        section('Kochen & Spülen', 'stove', 'cooktop-induction', 'cooktop-downdraft', 'range-hood', 'kitchen-sink', 'dishwasher', 'coffee-machine'),
        section('Kühlschränke', 'fridge', 'fridge-side-by-side', 'fridge-french-door', 'tall-fridge-cabinet', 'kitchen-wine'),
        section('Hochschränke', 'tall-cabinet', 'tall-cabinet-double', 'tall-oven'),
        section('Oberschränke', 'wall-cabinet', 'wall-cabinet-glass', 'wall-cabinet-corner', 'wall-shelf-kitchen'),
        section('Kücheninseln & Hocker', 'kitchen-island', 'kitchen-island-flush', 'bar-stool'),
      ),
      shelf(
        'sleeping',
        'Schlafen',
        'double-bed',
        section('Betten', 'double-bed', 'boxspring-bed', 'single-bed'),
        section('Kleiderschränke', 'wardrobe', 'wardrobe-sliding', 'wardrobe-open', 'wardrobe-open-white', 'wardrobe-open-corner'),
        section('Nachttische & Kommoden', 'nightstand', 'dresser', 'wall-desk', 'bench-bed'),
      ),
      shelf(
        'kids',
        'Kinder',
        'crib',
        section('Betten', 'crib', 'bunk-bed', 'single-bed'),
        section('Lernen & Spielen', 'desk', 'office-chair', 'pouf', 'rug-round'),
        section('Stauraum', 'wardrobe', 'dresser', 'shelf-open'),
      ),
      shelf(
        'bath',
        'Bad',
        'bathtub-freestanding',
        section('WC', 'toilet-wall', 'toilet'),
        section('Waschtische', 'washbasin', 'washbasin-vanity', 'washbasin-double', 'handbasin'),
        section('Duschen & Wannen', 'shower', 'shower-walkin', 'bathtub', 'bathtub-corner', 'bathtub-freestanding', 'bath-tap-floor'),
        section('Schränke & Spiegel', 'mirror-cabinet', 'bath-tall-cabinet'),
        section('Handtücher & Matten', 'towel-radiator', 'bath-ladder', 'bath-mat'),
        section('Waschen & Putzen', 'washing-machine', 'dryer', 'drying-rack', 'robot-vacuum'),
      ),
      shelf(
        'office',
        'Büro',
        'desk',
        section('Schreibtische & Stühle', 'desk', 'standing-desk', 'office-chair'),
        section('Regale & Schränke', 'office-shelf', 'file-cabinet'),
        section('Geräte', 'monitor', 'laptop'),
      ),
      shelf(
        'hall',
        'Flur',
        'bench-hall',
        section('Garderobe', 'bench-hall', 'wardrobe-sliding', 'dresser'),
        section('Spiegel', 'mirror', 'mirror-round'),
      ),
    ],
  },
  {
    id: 'power',
    name: 'Licht & Strom',
    title: 'Lampen, Lichtschalter, Steckdosen, Thermostat und Klingel',
    shelves: [
      shelf(
        'lamps',
        'Lampen',
        'pendant-lamp',
        section('An der Decke', 'ceiling-lamp', 'pendant-lamp', 'globe-brass', 'spot-rail', 'downlight', 'downlight-row'),
        section('Zum Hinstellen', 'floor-lamp', 'arc-lamp', 'table-lamp'),
        section('An der Wand', 'wall-lamp', 'led-cove', 'led-task'),
        section('Für draußen', 'outdoor-light', 'path-light'),
      ),
      shelf(
        'switches',
        'Schalter',
        'light-switch',
        section('Licht', 'light-switch', 'light-switch-double', 'light-switch-triple', 'light-dimmer', 'switch-socket'),
        section('Rollladen', 'shutter-switch', 'light-shutter-switch'),
        section('Smart Home', 'smart-panel'),
      ),
      shelf(
        'sockets',
        'Steckdosen',
        'socket',
        section('Strom', 'socket', 'socket-double', 'socket-triple', 'socket-usb', 'switch-socket', 'socket-outdoor'),
        section('Internet & TV', 'data-socket'),
      ),
      shelf(
        'controls',
        'Klima & Tür',
        'room-thermostat',
        section('Heizung', 'room-thermostat'),
        section('Haustür', 'doorbell', 'intercom'),
        section('Sicherheit', 'smoke-detector'),
      ),
    ],
  },
  {
    id: 'decor',
    name: 'Deko',
    title: 'Pflanzen, Bilder, Spiegel, Teppiche, Vorhänge und Vasen',
    // Few things: one shelf, so there is nothing to choose first
    shelves: [
      shelf(
        'decor',
        'Deko',
        'plant-monstera',
        section('Pflanzen', 'plant-large', 'plant-monstera', 'plant-small', 'cactus'),
        section('Bilder & Spiegel', 'picture', 'mirror', 'mirror-round', 'wall-clock', 'acoustic-oak'),
        section('Teppiche & Vorhänge', 'rug', 'rug-round', 'bath-mat', 'curtain'),
        section('Zum Hinstellen', 'vase-branches', 'eucalyptus-vase', 'fruit-bowl', 'coffee-tray', 'vanity-set'),
      ),
    ],
  },
  {
    id: 'house',
    name: 'Haus & Technik',
    title: 'Eingang, Balkon, Dachfenster, Gauben, Heizung, Lüftung und Solartechnik',
    shelves: [
      shelf(
        'entrance',
        'Eingang',
        'entrance-steps',
        section('Vordach & Stufen', 'canopy-glass', 'canopy-flat', 'entrance-steps'),
        section('Briefkasten & Klingel', 'mailbox-wall', 'mailbox-stand', 'house-number', 'doorbell', 'intercom', 'outdoor-light'),
      ),
      shelf(
        'balcony',
        'Balkon',
        'balcony',
        section('Balkone & Dachterrasse', 'balcony', 'balcony-posts', 'juliet-balcony', 'roof-terrace'),
        section('Sonnenschutz', 'awning'),
      ),
      shelf(
        'roof',
        'Dach',
        'roof-window',
        section('Dachfenster & Gauben', 'roof-window', 'dormer-gable', 'dormer-shed', 'dormer-flat'),
        section('Schornstein', 'chimney'),
      ),
      shelf(
        'technology',
        'Technik',
        'heat-pump',
        section('Heizung & Warmwasser', 'heat-pump', 'heat-pump-indoor', 'heat-pump-indoor-wall', 'hot-water-tank'),
        section('Lüftung', 'ventilation-unit', 'ventilation-valve', 'ventilation-wall'),
        section('Strom & Solar', 'inverter', 'home-battery', 'meter-cabinet', 'distribution-box', 'wallbox', 'rack-19'),
      ),
    ],
  },
  {
    id: 'garden',
    name: 'Garten',
    title: 'Pflanzen, Gartenmöbel, Zäune, Gartenhäuser, Geräte, Garage und Autos',
    shelves: [
      shelf(
        'plants',
        'Pflanzen',
        'tree',
        section('Bäume & Hecken', 'tree', 'shrub', 'hedge', 'hedge-low'),
        section('Beete & Kübel', 'raised-bed', 'planter'),
      ),
      shelf(
        'garden-furniture',
        'Terrasse',
        'garden-table',
        section('Sitzen & Liegen', 'garden-table', 'garden-chair', 'garden-bench', 'garden-lounge', 'lounger'),
        section('Schatten', 'parasol', 'pergola-slat'),
        section('Feuer & Wasser', 'grill', 'fire-bowl', 'pool-round'),
      ),
      shelf(
        'fences',
        'Zaun & Tor',
        'fence-picket',
        section('Zäune & Mauern', 'fence-mesh', 'fence-boards', 'fence-picket', 'garden-wall', 'privacy-screen'),
        section('Tor', 'garden-gate'),
      ),
      shelf('sheds', 'Gartenhaus', 'garden-shed', section('Gartenhäuser', 'garden-shed', 'garden-house-modern', 'tool-shed')),
      shelf(
        'garden-tools',
        'Geräte',
        'wheelbarrow',
        section('Rasen & Beet', 'lawn-mower', 'robot-mower', 'wheelbarrow', 'garden-tools'),
        section('Licht & Müll', 'path-light', 'bins'),
      ),
      shelf(
        'garage',
        'Garage',
        'car-small',
        section('Autos & Räder', 'car-small', 'car-estate', 'car-suv', 'bicycle', 'e-bike'),
        section('Carport & Garage', 'carport-single', 'carport-double', 'garage-shelf', 'wallbox'),
      ),
    ],
  },
];

/** Offered below every list: a block with own measurements for anything the catalog does not have. */
export const OWN_SIZE: ShelfSection = section('Nichts Passendes dabei?', 'placeholder', 'placeholder-round');

/** Stairs have their own tool; only the search shows them beside everything else. */
const STAIRS: ShelfSection = { title: 'Treppen', items: CATALOG.filter((item) => item.category === 'stairs').map((item) => item.id) };

export const catalogGroup = (id: CatalogGroupId): CatalogGroup => CATALOG_GROUPS.find((group) => group.id === id) ?? CATALOG_GROUPS[0]!;

/** The shelf that is open in a group: the one used last, otherwise the first. */
export function openShelf(group: CatalogGroup, shelfId: string | undefined): Shelf {
  return group.shelves.find((entry) => entry.id === shelfId) ?? group.shelves[0]!;
}

export interface ItemList {
  readonly title: string;
  readonly items: readonly CatalogItem[];
}

export const sectionItems = ({ title, items }: ShelfSection): ItemList => ({ title, items: items.map(findCatalogItem) });

/** Whether a word of a heading starts with the search text ("sessel" finds everything under "Sofas & Sessel"). */
const headingMatches = (title: string, search: string): boolean =>
  search.length >= 3 && title.split(/[^\p{L}\p{N}]+/u).some((word) => searchText(word).startsWith(search));

/**
 * Searches the whole catalog, whatever is open: by name, keyword, heading and shelf. The results of the open group
 * come first, and every item appears once.
 */
export function searchCatalog(query: string, first: CatalogGroupId): readonly ItemList[] {
  const search = searchText(query);
  if (!search) return [];
  const seen = new Set<string>();
  const take = (title: string, ids: readonly string[], all: boolean): ItemList => ({
    title,
    items: ids
      .filter((id) => !seen.has(id))
      .map(findCatalogItem)
      .filter((item) => all || matchesSearch(item, query))
      .map((item) => {
        seen.add(item.id);
        return item;
      }),
  });
  const groups = [...CATALOG_GROUPS].sort((a, b) => Number(b.id === first) - Number(a.id === first));
  const found = groups.flatMap((group) =>
    group.shelves.flatMap((entry) =>
      entry.sections.map((part) =>
        take(
          entry.name === group.name ? `${group.name} · ${part.title}` : `${entry.name} · ${part.title}`,
          part.items,
          headingMatches(part.title, search) || headingMatches(entry.name, search),
        ),
      ),
    ),
  );
  return [...found, take(STAIRS.title, STAIRS.items, headingMatches(STAIRS.title, search)), take('Platzhalter', OWN_SIZE.items, false)].filter(
    (list) => list.items.length > 0,
  );
}
