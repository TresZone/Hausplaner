import type { Theme, ToolId } from '../editor2d/editorState';
import type { LampMode, QualitySetting, RenderMode } from '../viewer3d/renderSettings';

/** Small user preferences kept in the browser (not part of the project file). */
const THEME_KEY = 'hausplaner.theme';
const HINTS_KEY = 'hausplaner.hintsSeen';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked (private mode) – preferences are optional
  }
}

/** Saved theme, otherwise the operating system's setting. */
export function loadTheme(): Theme {
  const saved = read(THEME_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export const saveTheme = (theme: Theme): void => write(THEME_KEY, theme);

export function hintSeen(tool: ToolId): boolean {
  return (read(HINTS_KEY) ?? '').split(',').includes(tool);
}

export function markHintSeen(tool: ToolId): void {
  const seen = new Set((read(HINTS_KEY) ?? '').split(',').filter(Boolean));
  seen.add(tool);
  write(HINTS_KEY, [...seen].join(','));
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
  readonly timeOfDay: number;
  readonly lampMode: LampMode;
}

const VIEW_KEY = 'hausplaner.view3d';

export function loadViewPreferences(): Partial<ViewPreferences> {
  try {
    const data = JSON.parse(read(VIEW_KEY) ?? '{}') as Record<string, unknown>;
    const result: { -readonly [K in keyof ViewPreferences]?: ViewPreferences[K] } = {};
    if (data.renderMode === 'planning' || data.renderMode === 'realistic') result.renderMode = data.renderMode;
    if (data.renderQuality === 'auto' || data.renderQuality === 'low' || data.renderQuality === 'medium' || data.renderQuality === 'high') {
      result.renderQuality = data.renderQuality;
    }
    if (typeof data.timeOfDay === 'number' && data.timeOfDay >= 0 && data.timeOfDay <= 24) result.timeOfDay = data.timeOfDay;
    if (data.lampMode === 'auto' || data.lampMode === 'on' || data.lampMode === 'off') result.lampMode = data.lampMode;
    return result;
  } catch {
    return {};
  }
}

export const saveViewPreferences = (preferences: ViewPreferences): void => write(VIEW_KEY, JSON.stringify(preferences));
