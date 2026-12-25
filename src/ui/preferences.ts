import { storageKey } from '../pwa/storage';
import { DEFAULT_TOOL, type Theme, type ToolId, type UiLayout, type ViewMode } from '../editor2d/editorState';
import type { LampMode, QualitySetting, RenderMode } from '../viewer3d/renderSettings';
import { isDayOfYear } from '../model/sun';

/** Small user preferences kept in the browser (not part of the project file). */
const THEME_KEY = 'hausplaner.theme';
const HINTS_KEY = 'hausplaner.hintsSeen';
const WELCOME_KEY = 'hausplaner.welcomeSeen';

function read(key: string): string | null {
  try {
    return localStorage.getItem(storageKey(key));
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(storageKey(key), value);
  } catch {
    // Storage blocked (private mode) – preferences are optional
  }
}

/** Light, dark, or "system": follow the device (also when it switches in the evening). */
export type ThemeSetting = Theme | 'system';

export function loadThemeSetting(): ThemeSetting {
  const saved = read(THEME_KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

export const systemTheme = (): Theme =>
  window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

/** Saved theme, otherwise the operating system's setting. */
export function loadTheme(): Theme {
  const setting = loadThemeSetting();
  return setting === 'system' ? systemTheme() : setting;
}

export const saveTheme = (theme: ThemeSetting): void => write(THEME_KEY, theme);

/** Forgets which tool tips were shown, so each one appears again the next time its tool is chosen. */
export const resetHints = (): void => write(HINTS_KEY, '');

/** Tools and "height" (the garden tool with height points, which has its own hint). */
export type HintId = ToolId | 'height';

export function hintSeen(tool: HintId): boolean {
  return (read(HINTS_KEY) ?? '').split(',').includes(tool);
}

export function markHintSeen(tool: HintId): void {
  const seen = new Set((read(HINTS_KEY) ?? '').split(',').filter(Boolean));
  seen.add(tool);
  write(HINTS_KEY, [...seen].join(','));
}

const VR_MIRROR_KEY = 'hausplaner.vrMirror';
/** VR on a PC: show what the headset sees on the monitor too (off unless switched on). */
export const loadVRMirror = (): boolean => read(VR_MIRROR_KEY) === '1';
export const saveVRMirror = (on: boolean): void => write(VR_MIRROR_KEY, on ? '1' : '0');

const LAYOUT_CHOSEN_KEY = 'hausplaner.layoutChosen';
/** Whether the user has picked "Klassisch" or "Arbeitsbereiche" once (asked at the first start and in the tutorial). */
export const layoutChosen = (): boolean => read(LAYOUT_CHOSEN_KEY) === '1';
export const markLayoutChosen = (): void => write(LAYOUT_CHOSEN_KEY, '1');

/** Whether the welcome screen was ever shown on this device. */
export const welcomeSeen = (): boolean => read(WELCOME_KEY) === '1';
export const markWelcomeSeen = (): void => write(WELCOME_KEY, '1');

/**
 * Whether the welcome screen shows at this start: always with the setting "Startbildschirm" (the default).
 * With the other settings only once, for a newcomer without a saved plan, so the tutorial can be found.
 */
export function shouldShowWelcome(startup: StartupBehavior, seen: boolean, hasSavedPlan: boolean): boolean {
  return startup === 'welcome' || (!seen && !hasSavedPlan);
}

/**
 * Phones and small windows: the layout switches to the compact one (bottom bar + bottom sheet in portrait,
 * slim tool rail + side drawer for phones in landscape).
 */
export const COMPACT_QUERY = '(max-width: 760px), (max-height: 500px) and (pointer: coarse)';
/** Phones held sideways (little height): tools on the left, properties in a drawer on the right. */
export const LANDSCAPE_PHONE_QUERY = '(max-height: 500px) and (orientation: landscape) and (pointer: coarse)';

/** Settings of the 3D view (look, quality, time of day, lamps), kept between visits. */
export interface ViewPreferences {
  readonly renderMode: RenderMode;
  readonly renderQuality: QualitySetting;
  /** Quality chosen in the visit ("3D"); missing: the visit follows the planner's. */
  readonly visitQuality?: QualitySetting;
  /** "Ultra" chosen in the visit (PCs only), on top of the quality "high". */
  readonly visitUltra?: boolean;
  readonly timeOfDay: number;
  /** Day of the year for the sun; null follows today. */
  readonly sunDay: number | null;
  readonly lampMode: LampMode;
  /** Aerial photo under the plan and on the 3D ground (online projects with a real plot). */
  readonly showAerial: boolean;
}

const VIEW_KEY = 'hausplaner.view3d';

const isQualitySetting = (value: unknown): value is QualitySetting =>
  value === 'auto' || value === 'low' || value === 'medium' || value === 'high';

export function loadViewPreferences(): Partial<ViewPreferences> {
  try {
    const data = JSON.parse(read(VIEW_KEY) ?? '{}') as Record<string, unknown>;
    const result: { -readonly [K in keyof ViewPreferences]?: ViewPreferences[K] } = {};
    if (data.renderMode === 'planning' || data.renderMode === 'realistic') result.renderMode = data.renderMode;
    if (isQualitySetting(data.renderQuality)) result.renderQuality = data.renderQuality;
    if (isQualitySetting(data.visitQuality)) result.visitQuality = data.visitQuality;
    // Not the `visitUltra` that version 0.2.118 saved: a PC froze with it, so Ultra has to be chosen again
    if (data.keepUltra === true && result.visitQuality === 'high') result.visitUltra = true;
    if (typeof data.timeOfDay === 'number' && data.timeOfDay >= 0 && data.timeOfDay <= 24) result.timeOfDay = data.timeOfDay;
    if (data.sunDay === null || isDayOfYear(data.sunDay)) result.sunDay = data.sunDay;
    if (data.lampMode === 'auto' || data.lampMode === 'on' || data.lampMode === 'off') result.lampMode = data.lampMode;
    if (typeof data.showAerial === 'boolean') result.showAerial = data.showAerial;
    return result;
  } catch {
    return {};
  }
}

export const saveViewPreferences = ({ visitUltra, ...rest }: Partial<ViewPreferences>): void =>
  write(VIEW_KEY, JSON.stringify({ ...rest, ...(visitUltra && { keepUltra: true }) }));

const ULTRA_LOADING_KEY = 'hausplaner.ultraLoading';
/** Noted while the visit is prepared in Ultra. Still there at the next start: the browser gave up on it. */
export const markUltraLoading = (loading: boolean): void => {
  if (loading || read(ULTRA_LOADING_KEY)) write(ULTRA_LOADING_KEY, loading ? '1' : '');
};

/** A PC that Ultra was too much for must not fail with it at every start: goes back to "high" and returns true. */
export function dropFailedUltra(): boolean {
  if (read(ULTRA_LOADING_KEY) !== '1') return false;
  markUltraLoading(false);
  const { visitUltra, ...rest } = loadViewPreferences();
  if (visitUltra) saveViewPreferences(rest);
  return visitUltra === true;
}

// ------------------------------------------------------------------ settings page ("Einstellungen")

/**
 * What happens when the app starts: the welcome screen (continue, new drawing, open a file – the default),
 * straight back to the last plan, or always an empty plan.
 */
export type StartupBehavior = 'welcome' | 'restore' | 'new';
/** View at start: "auto" = plan only on phones, plan and 3D side by side on larger screens. */
export type StartView = 'auto' | ViewMode;

export interface AppSettings {
  /** Arrangement of the tools: "Klassisch" or "Arbeitsbereiche" (asked once, changeable in the settings). */
  readonly layout: UiLayout;
  readonly startTool: ToolId;
  readonly startup: StartupBehavior;
  readonly startView: StartView;
  /** Look speed while walking (mouse, touchpad, swipe); 1 = normal. */
  readonly lookSensitivity: number;
  /** Optional decorative props, independent of the saved floor plan. */
  readonly furnished: boolean;
  /** Soft hills on the horizon of the visit. */
  readonly landscape: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  layout: 'classic',
  startTool: DEFAULT_TOOL,
  startup: 'welcome',
  startView: 'auto',
  lookSensitivity: 1,
  furnished: false,
  landscape: true,
};

export const LOOK_SENSITIVITY_MIN = 0.3;
export const LOOK_SENSITIVITY_MAX = 3;

const SETTINGS_KEY = 'hausplaner.settings';
/**
 * Version of the saved settings. Version 1 had "Weitermachen" as default and "Nachfragen" as an option;
 * both became the welcome screen in version 2 (asked for: the welcome screen on every start).
 */
const SETTINGS_VERSION = 2;
const TOOL_IDS: readonly ToolId[] = ['select', 'wall', 'door', 'window', 'furniture', 'stairs', 'site'];

/** Reads saved settings; unknown or broken values fall back to the defaults one by one. */
export function parseSettings(text: string | null): AppSettings {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(text ?? '{}');
    if (parsed && typeof parsed === 'object') data = parsed as Record<string, unknown>;
  } catch {
    // Broken entry: use the defaults
  }
  const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(value as T) ? (value as T) : fallback;
  const sensitivity = typeof data.lookSensitivity === 'number' && Number.isFinite(data.lookSensitivity)
    ? Math.min(LOOK_SENSITIVITY_MAX, Math.max(LOOK_SENSITIVITY_MIN, data.lookSensitivity))
    : DEFAULT_SETTINGS.lookSensitivity;
  return {
    layout: pick(data.layout, ['classic', 'areas'] as const, DEFAULT_SETTINGS.layout),
    startTool: pick(data.startTool, TOOL_IDS, DEFAULT_SETTINGS.startTool),
    startup: migrateStartup(data.startup, data.version),
    startView: pick(data.startView, ['auto', '2d', 'split', '3d'] as const, DEFAULT_SETTINGS.startView),
    lookSensitivity: sensitivity,
    furnished: data.furnished === true,
    landscape: data.landscape !== false,
  };
}

/** Start behaviour from saved settings; older versions are moved to the welcome screen. */
function migrateStartup(value: unknown, version: unknown): StartupBehavior {
  const current = typeof version === 'number' && version >= SETTINGS_VERSION;
  if (value === 'new') return 'new';
  if (value === 'restore' && current) return 'restore';
  // "ask" (old), "restore" saved before version 2 (it was the default) and anything unknown
  return 'welcome';
}

export const loadSettings = (): AppSettings => parseSettings(read(SETTINGS_KEY));
export const saveSettings = (settings: AppSettings): void =>
  write(SETTINGS_KEY, JSON.stringify({ ...settings, version: SETTINGS_VERSION }));

/** View the app opens with. */
export function resolveStartView(setting: StartView, compact: boolean): ViewMode {
  if (setting !== 'auto') return setting;
  // Small screens start with the plan only; 2D + 3D side by side would be too cramped
  return compact ? '2d' : 'split';
}

const PANEL_GROUPS_KEY = 'hausplaner.panelGroups';
/** Which groups of the panel are open ("Geschoss", "Dach", "Grundstück" …); groups not saved use their default. */
export function panelGroupOpen(id: string, fallback: boolean): boolean {
  try {
    const saved: unknown = JSON.parse(read(PANEL_GROUPS_KEY) ?? '{}');
    const value = saved && typeof saved === 'object' ? (saved as Record<string, unknown>)[id] : undefined;
    return typeof value === 'boolean' ? value : fallback;
  } catch {
    return fallback;
  }
}

export function savePanelGroupOpen(id: string, open: boolean): void {
  let saved: Record<string, boolean> = {};
  try {
    const parsed: unknown = JSON.parse(read(PANEL_GROUPS_KEY) ?? '{}');
    if (parsed && typeof parsed === 'object') saved = { ...(parsed as Record<string, boolean>) };
  } catch {
    // Damaged entry: start over
  }
  saved[id] = open;
  write(PANEL_GROUPS_KEY, JSON.stringify(saved));
}
