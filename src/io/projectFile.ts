import type { Project } from '../model/types';
import { type ExportFile, safeFileName } from './download';
import { parseProject, serializeProject } from './projectJson';

const FILE_EXTENSION = '.hausplan.json';

/** The project as a JSON file (to download or share). */
export function projectFile(project: Project): ExportFile {
  const blob = new Blob([serializeProject(project)], { type: 'application/json' });
  return { blob, name: `${safeFileName(project.name)}${FILE_EXTENSION}` };
}

/** Opens a file dialog and reads the chosen project. Resolves with null if the user cancels. */
export function pickProjectFile(): Promise<Project | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      file
        .text()
        .then((text) => resolve(parseProject(text)))
        .catch(reject);
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
