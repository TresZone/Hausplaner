import type { EditorServices } from './actions';
import type { UiLayout } from './editorState';

/** Away for at least this long counts as opening the app again. A quick look at another app does not. */
export const FRESH_START_AFTER_MS = 60_000;

/** The parts of `document` that are used here (a small interface, so tests can pass a fake). */
export interface VisibilitySource {
  readonly visibilityState: string;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

/**
 * Back to the start tool from the settings (default "Select"). A started garden area stays open, because its
 * corners would be lost; walls are saved one by one, so ending a line of walls loses nothing.
 */
export function returnToStartTool({ editor }: EditorServices): void {
  const { tool, startTool, siteDraftPoints } = editor.get();
  if (tool === startTool || siteDraftPoints > 0) return;
  editor.set({ tool: startTool, placingItemId: null });
}

/**
 * Installed apps on phones are rarely closed: opening one again shows it exactly as it was left, also with the
 * wall tool from yesterday. After a break the app therefore starts with the start tool, like after a real start.
 * Returns a function that stops it.
 */
export function watchFreshStart(services: EditorServices, source: VisibilitySource, now: () => number = () => Date.now()): () => void {
  let hiddenSince: number | null = null;
  const onChange = () => {
    if (source.visibilityState !== 'visible') {
      hiddenSince ??= now();
      return;
    }
    const away = hiddenSince === null ? 0 : now() - hiddenSince;
    hiddenSince = null;
    if (away >= FRESH_START_AFTER_MS) returnToStartTool(services);
  };
  source.addEventListener('visibilitychange', onChange);
  return () => source.removeEventListener('visibilitychange', onChange);
}

/** Message after "Neue Zeichnung": says where the walls are, since "Select" is active and draws nothing. */
export function newPlanMessage({ project, editor }: EditorServices, layout: UiLayout, compact: boolean): string {
  const created = `„${project.project.name}“ angelegt.`;
  if (editor.get().tool === 'wall') return `${created} Zeichne die erste Wand.`;
  // Phones with "Klassisch" have the walls behind the button "Bauen"
  return `${created} Weiter mit „${layout === 'classic' && compact ? 'Bauen' : 'Wand'}“.`;
}
