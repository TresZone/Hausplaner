import type { ProjectStore } from '../model/projectStore';
import type { Project } from '../model/types';
import { parseProject, serializeProject } from './projectJson';

const STORAGE_KEY = 'hausplaner.autosave';
const DELAY_MS = 600;

/** Project saved automatically in the browser during the last session, if any. */
export function loadAutosave(): Project | null {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    return text ? parseProject(text) : null;
  } catch {
    return null;
  }
}

/** Saves the project in the browser's local storage shortly after every change. Returns an unsubscribe function. */
export function startAutosave(store: ProjectStore): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSaved = store.project;
  const save = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (store.project === lastSaved) return;
    lastSaved = store.project;
    try {
      localStorage.setItem(STORAGE_KEY, serializeProject(lastSaved));
    } catch {
      // Storage full or blocked (private mode) – autosave is a convenience, so fail silently.
    }
  };
  const unsubscribe = store.subscribe(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(save, DELAY_MS);
  });
  // Save immediately when the tab is closed or reloaded
  window.addEventListener('pagehide', save);
  return () => {
    save();
    unsubscribe();
    window.removeEventListener('pagehide', save);
  };
}
