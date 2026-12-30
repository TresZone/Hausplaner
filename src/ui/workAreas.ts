import type { CatalogGroupId } from '../catalog/shelves';
import { type EditorServices, groundFloor } from '../editor2d/actions';
import type { EditorState, SiteToolKind, ToolId, UiLayout, WorkArea } from '../editor2d/editorState';
import { openPlotDialog, setHouseEdit, showPlot } from '../editor2d/plotActions';
import { floorsBottomUp } from '../model/stairs';
import { mainParcel } from '../model/parcels';
import type { IconName } from './icons';

/**
 * The layout "Arbeitsbereiche": four work areas instead of one long tool bar. Each area shows only its own
 * tools and its own part of the panel. Both layouts edit the same plan with the same tools underneath; this
 * file only decides which tool belongs where and what a button of an area does.
 */

export interface LayoutInfo {
  readonly id: UiLayout;
  readonly name: string;
  /** One sentence for the choice at the first start and in the settings (large screens). */
  readonly text: string;
  /** The same for phones, where the bars sit at the bottom and the panel is pulled up from below. */
  readonly phoneText: string;
}

/** The two layouts with the names the user sees. */
export const LAYOUTS: readonly LayoutInfo[] = [
  {
    id: 'classic',
    name: 'Klassisch',
    text: 'Alle Werkzeuge in einer Leiste, alles auf einen Blick.',
    phoneText: 'Alle Werkzeuge unten in einer Leiste.',
  },
  {
    id: 'areas',
    name: 'Arbeitsbereiche',
    text: 'Bauen, Einrichten, Garten, Grundstück: jeder Bereich zeigt nur seine Werkzeuge.',
    phoneText: 'Unten vier Bereiche, oben nur die passenden Werkzeuge.',
  },
];

export const layoutName = (layout: UiLayout): string => LAYOUTS.find((entry) => entry.id === layout)?.name ?? '';

export interface AreaInfo {
  readonly id: WorkArea;
  readonly icon: IconName;
  readonly label: string;
  readonly title: string;
}

export const WORK_AREAS: readonly AreaInfo[] = [
  { id: 'build', icon: 'wall', label: 'Bauen', title: 'Bauen: Wände, Türen, Fenster, Treppen, Dach, Balkon und Haustechnik' },
  { id: 'furnish', icon: 'sofa', label: 'Einrichten', title: 'Einrichten: Möbel, Lampen, Schalter, Deko, Böden und Farben' },
  { id: 'garden', icon: 'garden', label: 'Garten', title: 'Garten: Rasen, Wege, Terrasse, Zäune, Pflanzen und Gartenmöbel' },
  { id: 'plot', icon: 'plot', label: 'Grundstück', title: 'Grundstück: laden, Haus platzieren, Gelände mit Höhen, Umgebung und Luftbild' },
];

export const areaInfo = (area: WorkArea): AreaInfo => WORK_AREAS.find((entry) => entry.id === area) ?? WORK_AREAS[0]!;

/** A button in the tool bar of an area. Most are tools; "Dach", "Suchen" and "Haus platzieren" are actions. */
export type AreaToolId =
  | 'select'
  | 'wall'
  | 'door'
  | 'window'
  | 'stairs'
  | 'roof'
  | 'furniture'
  | 'power'
  | 'decor'
  | 'house-parts'
  | 'site-area'
  | 'hedge'
  | 'height'
  | 'plants'
  | 'plot-search'
  | 'house';

export interface AreaTool {
  readonly id: AreaToolId;
  readonly icon: IconName;
  readonly label: string;
  readonly title: string;
}

const SELECT: AreaTool = { id: 'select', icon: 'select', label: 'Auswählen', title: 'Auswählen und verschieben (V)' };

const AREA_TOOLS: Record<WorkArea, readonly AreaTool[]> = {
  build: [
    SELECT,
    { id: 'wall', icon: 'wall', label: 'Wand', title: 'Wände zeichnen (W)' },
    { id: 'door', icon: 'door', label: 'Tür', title: 'Tür in eine Wand setzen (T)' },
    { id: 'window', icon: 'window', label: 'Fenster', title: 'Fenster in eine Wand setzen (N)' },
    { id: 'stairs', icon: 'stairs', label: 'Treppe', title: 'Treppe einsetzen (S)' },
    { id: 'roof', icon: 'roof', label: 'Dach', title: 'Dach einstellen: Form, Neigung, Material und Solarmodule' },
    { id: 'house-parts', icon: 'houseAdd', label: 'Haus & Technik', title: 'Vordach, Balkon, Dachfenster, Gauben, Heizung, Lüftung und Solartechnik einfügen' },
  ],
  furnish: [
    SELECT,
    { id: 'furniture', icon: 'sofa', label: 'Möbel', title: 'Möbel nach Raum einfügen (M)' },
    { id: 'power', icon: 'lamp', label: 'Licht & Strom', title: 'Lampen, Lichtschalter und Steckdosen einfügen' },
    { id: 'decor', icon: 'decor', label: 'Deko', title: 'Pflanzen, Bilder, Spiegel, Teppiche und Vorhänge einfügen' },
  ],
  garden: [
    SELECT,
    { id: 'site-area', icon: 'garden', label: 'Fläche', title: 'Rasen, Terrasse, Weg, Kies, Beet oder Wasser zeichnen (G)' },
    { id: 'hedge', icon: 'pencil', label: 'Hecke/Zaun', title: 'Hecke, Zaun oder Gartenmauer entlang einer Linie ziehen' },
    { id: 'plants', icon: 'sprout', label: 'Pflanzen & mehr', title: 'Pflanzen, Gartenmöbel, Zäune, Gartenhäuser, Geräte und Autos einfügen' },
  ],
  plot: [
    SELECT,
    { id: 'plot-search', icon: 'search', label: 'Suchen', title: 'Grundstück per Adresse, Flurstück oder Karte laden' },
    { id: 'house', icon: 'rotateRight', label: 'Platzieren', title: 'Haus auf dem Grundstück verschieben und drehen' },
    // The ground's heights belong to the plot (like the official terrain model), not to the garden
    { id: 'height', icon: 'terrain', label: 'Höhe', title: 'Höhenpunkt setzen: Gelände mit Hang' },
  ],
};

export const areaTools = (area: WorkArea): readonly AreaTool[] => AREA_TOOLS[area];

/** Buttons that open a group of the catalog. */
const CATALOG_TOOLS: Partial<Record<AreaToolId, CatalogGroupId>> = {
  furniture: 'furniture',
  power: 'power',
  decor: 'decor',
  'house-parts': 'house',
  plants: 'garden',
};

/** Where the things of a catalog group belong. */
const areaOfGroup = (group: CatalogGroupId): WorkArea => (group === 'house' ? 'build' : group === 'garden' ? 'garden' : 'furnish');

/** The groups "Einrichten" shows as tabs above its catalog on large screens. */
export const FURNISH_GROUPS: readonly CatalogGroupId[] = ['furniture', 'power', 'decor'];

/** Opens a group of the catalog; in "Arbeitsbereiche" together with the area it belongs to. */
export function openCatalog(services: EditorServices, group: CatalogGroupId): void {
  const { editor } = services;
  if (editor.get().layout === 'areas') enterArea(services, areaOfGroup(group));
  editor.set({ tool: 'furniture', catalogGroup: group, placingItemId: null });
}

const isAreaKind = (kind: SiteToolKind) => kind !== 'hedge' && kind !== 'height';

type ToolState = Pick<EditorState, 'tool' | 'siteKind' | 'houseEdit' | 'catalogGroup'>;

/** Whether a button of an area shows as pressed. */
export function areaToolActive(id: AreaToolId, state: ToolState): boolean {
  switch (id) {
    case 'select':
      return state.tool === 'select' && !state.houseEdit;
    case 'wall':
    case 'door':
    case 'window':
    case 'stairs':
      return state.tool === id;
    case 'furniture':
    case 'power':
    case 'decor':
    case 'house-parts':
    case 'plants':
      return state.tool === 'furniture' && state.catalogGroup === CATALOG_TOOLS[id];
    case 'site-area':
      return state.tool === 'site' && isAreaKind(state.siteKind);
    case 'hedge':
    case 'height':
      return state.tool === 'site' && state.siteKind === id;
    case 'house':
      return state.houseEdit;
    default:
      return false;
  }
}

/** "Platzieren" needs a loaded plot; the other buttons always work. */
export function areaToolEnabled(id: AreaToolId, services: EditorServices): boolean {
  return id !== 'house' || mainParcel(services.project.project.site) !== undefined;
}

/** What a tap on a button of an area does. */
export function applyAreaTool(services: EditorServices, id: AreaToolId, compact: boolean): void {
  const { editor, project } = services;
  const state = editor.get();
  if (state.houseEdit && id !== 'house') setHouseEdit(services, false);
  switch (id) {
    case 'select':
    case 'wall':
    case 'door':
    case 'window':
    case 'stairs':
      editor.chooseTool(id, compact);
      return;
    case 'furniture':
    case 'power':
    case 'decor':
    case 'house-parts':
    case 'plants':
      // A second tap closes the catalog again (phones: it covers half the plan)
      if (areaToolActive(id, state)) editor.chooseTool('select', compact);
      else openCatalog(services, CATALOG_TOOLS[id]!);
      return;
    case 'site-area':
      editor.chooseTool('site', compact);
      if (!isAreaKind(state.siteKind)) editor.set({ siteKind: 'lawn' });
      return;
    case 'hedge':
    case 'height':
      editor.chooseTool('site', compact);
      editor.set({ siteKind: id });
      return;
    case 'roof': {
      // The roof belongs to the top floor: show it there with its settings open
      const top = floorsBottomUp(project.project).at(-1);
      editor.set({
        tool: 'select',
        placingItemId: null,
        selectedIds: [],
        panelFocus: 'roof',
        // The 3D view shows the roof only with "Ganzes Haus"
        wholeHouse: true,
        ...(top && top.id !== state.activeFloorId ? { activeFloorId: top.id } : {}),
      });
      return;
    }
    case 'plot-search':
      openPlotDialog(services);
      return;
    case 'house':
      if (areaToolEnabled('house', services)) setHouseEdit(services, !state.houseEdit);
  }
}

/**
 * Area a tool belongs to; "Auswählen" belongs to every area, the catalog to the area of its open group, the garden
 * tool with height points to the plot.
 */
export function areaOfTool(tool: ToolId, current: WorkArea, siteKind?: SiteToolKind, group: CatalogGroupId = 'furniture'): WorkArea {
  switch (tool) {
    case 'wall':
    case 'door':
    case 'window':
    case 'stairs':
      return 'build';
    case 'site':
      return siteKind === 'height' ? 'plot' : 'garden';
    case 'furniture':
      return areaOfGroup(group);
    default:
      return current;
  }
}

/**
 * Group of the panel that opens by itself in an area (none: the panel keeps its groups as they are). Only the
 * plot: in the garden the open panel would cover the plan on phones, where you want to draw.
 */
const AREA_FOCUS: Partial<Record<WorkArea, string>> = { plot: 'plot' };

/**
 * Switches to another work area: its tools replace the others, a tool of another area is put away, and the
 * garden and the plot always show the ground floor (that is where they are).
 */
export function enterArea(services: EditorServices, area: WorkArea): void {
  const { editor, project } = services;
  const state = editor.get();
  if (state.workArea === area) return;
  if (state.houseEdit) setHouseEdit(services, false);
  const keepTool = areaOfTool(state.tool, area, state.siteKind, state.catalogGroup) === area;
  const ground = groundFloor(project.project);
  const toGround = (area === 'garden' || area === 'plot') && ground && ground.id !== state.activeFloorId;
  const focus = AREA_FOCUS[area];
  // "Einrichten" shows its catalog all the time, so it needs one of its own groups
  const ownGroup = area !== 'furnish' || FURNISH_GROUPS.includes(state.catalogGroup);
  editor.set({
    workArea: area,
    ...(ownGroup ? {} : { catalogGroup: 'furniture' as const }),
    ...(keepTool ? {} : { tool: 'select' as const, placingItemId: null }),
    ...(toGround ? { activeFloorId: ground.id, selectedIds: [] } : {}),
    ...(focus ? { panelFocus: focus } : {}),
  });
  // The plot area shows the whole plot with its boundary
  if (area === 'plot' && mainParcel(project.project.site)) showPlot(services);
}
