import { objectItem } from '../catalog/objectItem';
import { isRoofElement } from '../model/attic';
import { isVoid } from '../model/platforms';
import type { Opening, Project, Roof, Wall } from '../model/types';
import { type ExportFile, safeFileName } from './download';
import { type ParsedProject, parseProjectWithReport, serializeProject } from './projectJson';

const FILE_EXTENSION = '.hausplan.json';

/** The project as a JSON file (to download or share). */
export function projectFile(project: Project): ExportFile {
  const blob = new Blob([serializeProject(project)], { type: 'application/json' });
  return { blob, name: `${safeFileName(project.name)}${FILE_EXTENSION}` };
}

/** The roof on top of full-height walls, as releases before the attic floors know it; a hip roof becomes a gable roof. */
const plainRoof = ({ knee: _knee, open: _open, gutter: _gutter, ...roof }: Roof): Roof => (roof.kind === 'hip' ? { ...roof, kind: 'gable' } : roof);
const plainWall = ({ panels: _panels, ...wall }: Wall): Wall => wall;
/** An open passage stays a door (the older release picks its design). */
const plainOpening = ({ shade: _shade, corner: _corner, fixedBelow: _fixedBelow, doorStyle, ...opening }: Opening): Opening => ({
  ...opening,
  ...(doorStyle && doorStyle !== 'passage' ? { doorStyle } : {}),
});

/** Export a copy for the previous release without changing the open design. */
export function projectFileV17(project: Project): ExportFile {
  const { designs: _designs, ...legacy } = project;
  const floors = project.floors.map(({ roof, annexRoofs, ...floor }) => ({
    ...floor,
    walls: floor.walls.map(plainWall),
    openings: floor.openings.map(plainOpening),
    ...(roof ? { roof: plainRoof(roof) } : {}),
    ...(annexRoofs ? { annexRoofs: annexRoofs.map((annex) => ({ ...plainRoof(annex), at: annex.at })) } : {}),
    rooms: floor.rooms.map(({ cove: _cove, decor: _decor, ...room }) => room),
    objects: floor.objects.filter((object) => !isRoofElement(object) && !isVoid(object) && !objectItem(object).device).map(({ design: _design, indirect: _indirect, decor: _decor, railing, ...object }) => ({ ...object, ...(railing ? { railing: railing === 'steel' ? ('rods' as const) : railing } : {}) })),
  }));
  const areas = project.site.areas.map(({ roof: _roof, heightFrom, ...area }) => ({
    ...area,
    ...(heightFrom && heightFrom !== 'measured' ? { heightFrom } : {}),
  }));
  const site = { ...project.site, areas };
  const blob = new Blob([JSON.stringify({ format: 'hausplaner', ...legacy, floors, site, version: 17 }, null, 2)], {
    type: 'application/json',
  });
  return { blob, name: safeFileName(project.name) + '-v17' + FILE_EXTENSION };
}

/** Opens a file dialog and reads the chosen project (with repair notes). Resolves with null if the user cancels. */
export function pickProjectFile(): Promise<ParsedProject | null> {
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
        .then((text) => resolve(parseProjectWithReport(text)))
        .catch(reject);
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
