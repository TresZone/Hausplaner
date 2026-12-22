import type { EditorServices } from '../editor2d/actions';
import type { EditorState, EditorStore } from '../editor2d/editorState';
import { BusyTracker } from '../utils/busy';

/**
 * On PCs the visit ("3D") has its own viewer next to the one of the split view, so it can be prepared while
 * the user still works on the plan. Each viewer gets its own look at the editor state.
 */
export type ViewRole = 'planner' | 'visit';

const NOTHING_SELECTED: EditorState['selectedIds'] = [];

type Update = Partial<EditorState> | ((current: EditorState) => Partial<EditorState>);

export function viewServices(services: EditorServices, role: ViewRole): EditorServices {
  const { editor } = services;
  const visiting = () => editor.get().viewMode === '3d';
  const shown = () => (role === 'visit') === visiting();
  const hiddenBusy = new BusyTracker();
  // Everything not mentioned here (subscribe, options …) is the real editor's
  const view = Object.create(editor) as EditorStore;
  let planner = editor.get();
  const get = (): EditorState => {
    // The visit is for looking around: it always sees itself, without a selection
    if (role === 'visit') return { ...editor.visitState, selectedIds: NOTHING_SELECTED };
    // The planner sleeps during a visit and wakes up as it was
    if (!visiting()) planner = editor.get();
    return planner;
  };
  const set = (update: Update): void => {
    const partial = { ...(typeof update === 'function' ? update(get()) : update) };
    // New furniture belongs in the middle of the planner's view, not of the visit
    if (role === 'visit') delete partial.view3dCenter;
    if (shown()) return editor.set(partial);
    // Leaving the visit ends a walk: only this may still come from a hidden view
    const { walking, walkSpot } = partial;
    editor.set({ ...(walking === false && { walking }), ...(walkSpot && { walkSpot }) });
  };
  const notify: EditorStore['notify'] = (text, kind) => {
    if (shown()) editor.notify(text, kind);
  };
  Object.defineProperties(view, {
    get: { value: get },
    set: { value: set },
    notify: { value: notify },
    // It remembers the way back on the editor itself
    showView: { value: editor.showView.bind(editor) },
    busy: { get: () => (shown() ? editor.busy : hiddenBusy) },
  });
  return { project: services.project, editor: view };
}

/** Whether this device has the memory and the power for a second, prepared 3D view. */
export function canPrepareVisit(device: { readonly handheld: boolean; readonly memory?: number; readonly cores?: number; readonly mode: string }): boolean {
  // The single-file build has no worker for the room light: preparing it would block the plan
  if (device.handheld || device.mode === 'single') return false;
  return (device.memory ?? 8) >= 8 && (device.cores ?? 4) >= 4;
}
