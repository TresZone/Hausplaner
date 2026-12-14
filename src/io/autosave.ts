import { storageKey } from '../pwa/storage';
import type { ProjectStore } from '../model/projectStore';
import type { Project } from '../model/types';
import { parseProject, serializeProject } from './projectJson';

const STORAGE_KEY = storageKey('hausplaner.autosave');
/** Copy of the last plan, kept when the app starts with an empty plan instead (settings: "Beim Start"). */
const BACKUP_KEY = storageKey('hausplaner.autosave.previous');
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

/** True if the plan has anything worth asking about (walls, furniture, rooms or garden areas). */
export function hasContent(project: Project): boolean {
  return (
    project.site.areas.length > 0 ||
    (project.site.parcels?.length ?? 0) > 0 ||
    project.floors.some((floor) => floor.walls.length > 0 || floor.objects.length > 0 || floor.rooms.length > 0)
  );
}

/**
 * Keeps a copy of the automatically saved plan before the app starts with an empty one,
 * so it can still be brought back from the settings.
 */
export function backupAutosave(): void {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (text) localStorage.setItem(BACKUP_KEY, text);
  } catch {
    // Storage blocked – nothing to keep
  }
}

/** The plan kept by backupAutosave(), if any. */
export function loadBackup(): Project | null {
  try {
    const text = localStorage.getItem(BACKUP_KEY);
    return text ? parseProject(text) : null;
  } catch {
    return null;
  }
}
