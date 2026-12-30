import type { ExportFile } from '../io/download';
import type { MapImage } from '../io/online/aerial';
import type { CatalogGroupId } from '../catalog/shelves';
import type { LampMode, QualitySetting, RenderMode } from '../viewer3d/renderSettings';
import type { WalkSpot } from '../viewer3d/walk/WalkMode';
import type { Id, SiteAreaKind } from '../model/types';

/** What the garden tool draws: an area of the given kind, a hedge along a line or a height point of the ground. */
export type SiteToolKind = SiteAreaKind | 'hedge' | 'height';
import { DEFAULT_DOOR, DEFAULT_WALL_HEIGHT, DEFAULT_WALL_THICKNESS, DEFAULT_WINDOW, type OpeningSize } from '../model/factory';
import { BusyTracker } from '../utils/busy';
import { Store } from '../utils/store';
import type { Vec2 } from '../utils/vec2';
import type { SnapKind } from './snapping';
import { DEFAULT_VIEW, type ViewState } from './viewport';

export type ToolId = 'select' | 'wall' | 'door' | 'window' | 'furniture' | 'stairs' | 'site';

/** Tools that place items from the catalog: furniture and (in their own tool) stairs. */
export const isCatalogTool = (tool: ToolId): boolean => tool === 'furniture' || tool === 'stairs';

/**
 * Tool that is active when the app starts and after a project is replaced (new, opened, example).
 * "Select" is safe: a tap or click never creates anything by accident.
 */
export const DEFAULT_TOOL: ToolId = 'select';

/**
 * How the tools are arranged ("Ansicht" in the settings): "classic" shows all tools in one bar and everything
 * in the panel; "areas" splits the app into four work areas (build, furnish, garden, plot), each with only
 * its own tools and panel. Both work on the same plan; only the arrangement differs.
 */
export type UiLayout = 'classic' | 'areas';

/** The four work areas of the layout "areas". */
export type WorkArea = 'build' | 'furnish' | 'garden' | 'plot';

/** Which views are visible: only the plan, plan and 3D side by side, or only 3D. */
export type ViewMode = '2d' | 'split' | '3d';

/** Tools that only work in the plan: drawing walls, doors, windows and garden areas. */
export const isPlanTool = (tool: ToolId): boolean => tool === 'wall' || tool === 'door' || tool === 'window' || tool === 'site';

/**
 * State change for choosing a tool. A drawing tool chosen while only the 3D view is visible would seem to do
 * nothing (you cannot draw in 3D), so the plan is shown as well: alone on phones, next to 3D on large screens.
 */
export function toolChoice(viewMode: ViewMode, tool: ToolId, compact: boolean): { tool: ToolId; viewMode?: ViewMode } {
  if (viewMode === '3d' && isPlanTool(tool)) return { tool, viewMode: compact ? '2d' : 'split' };
  return { tool };
}

export interface SnapSettings {
  /** Master switch. Holding Shift disables snapping temporarily. */
  readonly enabled: boolean;
  /** Grid step (cm) used for snapping points and lengths. */
  readonly gridSize: number;
  /** Angle step in degrees while drawing (15, 45, 90) or 0 for free angles. */
  readonly angleStep: number;
}

export interface WallDefaults {
  readonly thickness: number;
  readonly height: number;
}

/** Live information about the wall currently being drawn (for the status bar). */
export interface DraftInfo {
  readonly length: number;
  readonly angle: number;
  /** Length typed on the keyboard, applied with Enter. */
  readonly typedLength: string;
}

/** Editor/UI state. Not part of the project model and therefore not saved or undoable. */
export interface EditorState {
  readonly pickedDesign?: readonly import('../model/types').DesignEntry[];
  readonly tool: ToolId;
  /** Arrangement of tools and panel (see UiLayout). */
  readonly layout: UiLayout;
  /** Active work area in the layout "areas" (kept in "classic" too, so switching back finds it). */
  readonly workArea: WorkArea;
  /**
   * A group of the panel that should open and come into view (e.g. "roof" from the button "Dach");
   * the group clears it once it has done so.
   */
  readonly panelFocus: string | null;
  /** Tool that is active at start and after a project is replaced (chosen in the settings). */
  readonly startTool: ToolId;
  /** Speed of looking around with mouse / touchpad / finger while walking (1 = normal). */
  readonly lookSensitivity: number;
  readonly viewMode: ViewMode;
  readonly activeFloorId: Id;
  /** Selected walls, openings, rooms and furniture (ids are unique across all types). */
  readonly selectedIds: readonly Id[];
  readonly snap: SnapSettings;
  readonly wallDefaults: WallDefaults;
  /** Size used for new doors / windows. */
  readonly doorDefaults: OpeningSize;
  readonly windowDefaults: OpeningSize;
  readonly showDimensions: boolean;
  /** Catalog item that follows the mouse in the plan until it is placed with a click (furniture tool). */
  readonly placingItemId: string | null;
  /** Group shown in the catalog, and the shelf that was open last in each group (see catalog/shelves.ts). */
  readonly catalogGroup: CatalogGroupId;
  readonly catalogShelves: Readonly<Partial<Record<CatalogGroupId, string>>>;
  /** Point on the floor the 3D camera looks at (plan coordinates), used to place furniture in 3D. */
  readonly view3dCenter: Vec2 | null;
  readonly view: ViewState;
  /** Canvas size in CSS pixels. */
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly cursor: Vec2 | null;
  readonly snapKind: SnapKind;
  readonly draft: DraftInfo | null;
  /** True while a chain of walls is being drawn (shows the "Fertig" bar). */
  readonly chainActive: boolean;
  readonly theme: Theme;
  /** Look of the 3D view: plain "Planung" or "Realistisch". */
  readonly renderMode: RenderMode;
  readonly renderQuality: QualitySetting;
  /** Time of day for sun and sky in hours (6.5 = 6:30), realistic view. */
  readonly timeOfDay: number;
  /** Day of the year for the sun (1 … 365, see model/sun.ts); null follows today. */
  readonly sunDay: number | null;
  readonly lampMode: LampMode;
  /** 3D view shows the whole house with roof instead of cutting it above the active floor. */
  readonly wholeHouse: boolean;
  /** Hills on the horizon of the visit. */
  readonly landscape: boolean;
  readonly ultra: boolean;
  /** Kind of garden area drawn with the garden tool, or 'hedge': a line along which hedges grow. */
  readonly siteKind: SiteToolKind;
  /** What the line drawn with 'hedge' becomes: a hedge, a fence or a garden wall (catalog id, see LINE_ITEMS). */
  readonly lineItemId: string;
  /** Number of corners of the garden area being drawn (shows the "Fertig" bar). */
  readonly siteDraftPoints: number;
  /** First-person walk in the 3D view is active: the plan ignores keyboard shortcuts (WASD …). */
  readonly walking: boolean;
  /**
   * Where the last walk ended (this session only): the next walk on the same floor continues there,
   * so leaving the walk for the plan and coming back does not start over.
   */
  readonly walkSpot: WalkSpot | null;
  /** The photo dialog of the 3D view should open (set from the export dialog, cleared by the 3D view). */
  readonly photoPending: boolean;
  /** A finished export waiting in the "Datei ist fertig" sheet (phones and tablets, where downloads often fail). */
  readonly readyFile: ExportFile | null;
  /** The "Grundstück" dialog (search the real plot, online mode) is open. */
  readonly plotDialogOpen: boolean;
  /**
   * "Haus platzieren": the house is moved (drag) and turned (round handle) on the fixed plot with the mouse
   * or a finger; everything else in the plan is locked meanwhile.
   */
  readonly houseEdit: boolean;
  /** Short feedback message (e.g. "Gespeichert"); `id` changes with every new message. */
  readonly toast: Toast | null;
  /** Show the aerial photo of the real plot under the plan and on the 3D ground (online projects, kept between visits). */
  readonly showAerial: boolean;
  /** The loaded aerial photo around the plot (see editor2d/aerialLoader.ts); null while none is loaded. */
  readonly aerial: AerialPhoto | null;
  /** Loading state of the aerial photo, shown next to the switch. */
  readonly aerialStatus: 'idle' | 'loading' | 'ready' | 'failed';
}

/** A decoded aerial photo and the map rectangle it shows (drawn by the plan and the 3D view). */
export type AerialPhoto = MapImage<CanvasImageSource>;

export type Theme = 'light' | 'dark';

export interface Toast {
  readonly id: number;
  readonly text: string;
  readonly kind: 'info' | 'error';
}

/** Requests from the UI (buttons) to the 2D editor controller, e.g. "finish the wall you are drawing". */
export type EditorRequest =
  | { readonly type: 'finishChain' }
  | { readonly type: 'applyLength'; readonly length: number }
  | { readonly type: 'finishSiteArea' }
  | { readonly type: 'cancelSiteArea' };

export interface EditorStoreOptions {
  readonly startTool?: ToolId;
  readonly layout?: UiLayout;
  readonly lookSensitivity?: number;
  readonly landscape?: boolean;
  readonly theme?: Theme;
  readonly viewMode?: ViewMode;
  readonly renderMode?: RenderMode;
  readonly renderQuality?: QualitySetting;
  readonly visitQuality?: QualitySetting;
  readonly visitUltra?: boolean;
  readonly timeOfDay?: number;
  readonly sunDay?: number | null;
  readonly lampMode?: LampMode;
  readonly showAerial?: boolean;
}

export class EditorStore extends Store<EditorState> {
  /** Slow jobs (3D scene, textures, files) show the busy line while they run. */
  readonly busy = new BusyTracker();
  private readonly requestHandlers = new Set<(request: EditorRequest) => void>();
  private toastCounter = 0;

  constructor(activeFloorId: Id, options: EditorStoreOptions = {}) {
    super({
      tool: options.startTool ?? DEFAULT_TOOL,
      layout: options.layout ?? 'classic',
      workArea: 'build',
      panelFocus: null,
      startTool: options.startTool ?? DEFAULT_TOOL,
      lookSensitivity: options.lookSensitivity ?? 1,
      viewMode: options.viewMode ?? 'split',
      activeFloorId,
      selectedIds: [],
      snap: { enabled: true, gridSize: 10, angleStep: 15 },
      wallDefaults: { thickness: DEFAULT_WALL_THICKNESS, height: DEFAULT_WALL_HEIGHT },
      doorDefaults: DEFAULT_DOOR,
      windowDefaults: DEFAULT_WINDOW,
      showDimensions: true,
      placingItemId: null,
      catalogGroup: 'furniture',
      catalogShelves: {},
      view3dCenter: null,
      view: DEFAULT_VIEW,
      viewportWidth: 0,
      viewportHeight: 0,
      cursor: null,
      snapKind: 'none',
      draft: null,
      chainActive: false,
      theme: options.theme ?? 'light',
      renderMode: options.renderMode ?? 'planning',
      renderQuality: options.renderQuality ?? 'auto',
      timeOfDay: options.timeOfDay ?? 14,
      sunDay: options.sunDay ?? null,
      lampMode: options.lampMode ?? 'auto',
      wholeHouse: false,
      landscape: options.landscape ?? true,
      ultra: false,
      siteKind: 'lawn',
      lineItemId: 'hedge',
      siteDraftPoints: 0,
      walking: false,
      walkSpot: null,
      photoPending: false,
      readyFile: null,
      plotDialogOpen: false,
      houseEdit: false,
      toast: null,
      showAerial: options.showAerial ?? true,
      aerial: null,
      aerialStatus: 'idle',
    });
    const { visitQuality, visitUltra = false } = options;
    if (visitQuality) this.visitLook = { renderQuality: visitQuality, ultra: visitUltra };
    // The app opens with the visit right away
    if (visitUltra && options.viewMode === '3d') this.set({ ...this.visitLook });
  }

  /** Quality chosen in the visit, used again for the next one; missing until something was chosen there. */
  private visitLook?: Pick<EditorState, 'renderQuality' | 'ultra'>;

  private priorView?: {
    mode: Exclude<ViewMode, '3d'>;
    settings: Pick<EditorState, 'renderMode' | 'wholeHouse' | 'renderQuality'>;
  };

  /** The plan is also the way back when there was no previous view (e.g. a direct start). */
  get visitOrigin(): Exclude<ViewMode, '3d'> {
    return this.priorView?.mode ?? '2d';
  }

  /** The visit opens the entire building without changing the planner's cut or graphics settings. */
  showView(viewMode: ViewMode): void {
    const {viewMode: previous, renderMode, wholeHouse, renderQuality} = this.get();
    if (viewMode === '3d') {
      if (previous === '3d') return;
      this.priorView = { mode: previous, settings: { renderMode, wholeHouse, renderQuality } };
      this.set(this.visitState);
    } else {
      if (previous === viewMode) return;
      this.visitLook = this.chosenVisitLook();
      const restore = previous === '3d' ? this.priorView?.settings : undefined;
      this.priorView = undefined;
      this.set({viewMode, ...restore, ultra: false});
    }
  }

  /** The state the visit has, or would have if it were opened now. */
  get visitState(): EditorState {
    const state = this.get();
    return state.viewMode === '3d' ? state : { ...state, viewMode: '3d', renderMode: 'realistic', wholeHouse: true, ...this.visitLook };
  }

  private chosenVisitLook() {
    const { viewMode, renderQuality, ultra } = this.get();
    const planner = this.priorView?.settings;
    if (viewMode !== '3d') return this.visitLook;
    // Opened with the start of the app: its quality counts as the planner's, only Ultra is kept on its own
    if (!planner) return ultra || this.visitLook?.ultra ? { renderQuality, ultra } : this.visitLook;
    return this.visitLook || ultra || renderQuality !== planner.renderQuality ? { renderQuality, ultra } : undefined;
  }

  /** What is kept for the next start: the planner's own look, plus what was chosen in the visit. */
  get viewPreferences() {
    const { timeOfDay, sunDay, lampMode, showAerial, ...state } = this.get();
    const { renderMode, renderQuality } = this.priorView?.settings ?? state;
    const visit = this.chosenVisitLook();
    return {
      renderMode, renderQuality, timeOfDay, sunDay, lampMode, showAerial,
      ...(visit && { visitQuality: visit.renderQuality, ...(visit.ultra && { visitUltra: true }) }),
    };
  }

  /** Sends a request to whoever handles it (the 2D editor controller). */
  request(request: EditorRequest): void {
    for (const handler of this.requestHandlers) handler(request);
  }

  onRequest(handler: (request: EditorRequest) => void): () => void {
    this.requestHandlers.add(handler);
    return () => this.requestHandlers.delete(handler);
  }

  /** Chooses a tool; drawing tools bring the plan into view (see toolChoice). */
  chooseTool(tool: ToolId, compact = false): void {
    const { viewMode, layout, catalogGroup } = this.get();
    // "Arbeitsbereiche": the key M means the furniture of "Einrichten", even after plants or a balcony
    const furniture = tool === 'furniture' && layout === 'areas' && (catalogGroup === 'house' || catalogGroup === 'garden');
    this.set({ ...toolChoice(viewMode, tool, compact), placingItemId: null, ...(furniture ? { catalogGroup: 'furniture' as const } : {}) });
  }

  /** Shows a short message at the bottom of the screen. */
  notify(text: string, kind: Toast['kind'] = 'info'): void {
    this.set({ toast: { id: ++this.toastCounter, text, kind } });
  }
}
