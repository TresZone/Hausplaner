import { mainParcel, movePlot, type ParcelData, placeParcels, removePlot, setPlot, setProjectMode } from '../model/parcels';
import type { ProjectMode, Vec2 } from '../model/types';
import { boundsOf } from '../utils/geometry';
import { type EditorServices, groundFloor } from './actions';
import { fitBounds } from './viewport';

/** UI actions around the real plot ("Grundstück") and the offline/online mode (format 6). */

/** Switches the open project between offline and online. */
export function setMode(services: EditorServices, mode: ProjectMode): void {
  const project = services.project.project;
  if (project.mode === mode) return;
  services.project.execute(setProjectMode(project, mode));
  services.editor.notify(
    mode === 'online'
      ? 'Online-Modus: Du kannst jetzt dein Grundstück suchen.'
      : 'Offline-Modus: Dieses Projekt baut keine Verbindung mehr auf.',
  );
}

/** Takes a loaded plot into the plan (around the house) and shows it. */
export function applyPlot(services: EditorServices, main: ParcelData, neighbours: readonly ParcelData[]): void {
  const project = services.project.project;
  const site = placeParcels(project, main, neighbours);
  services.project.execute(setPlot(project, site, project.site.parcels ? 'Grundstück ersetzen' : 'Grundstück laden'));
  // The plot lies on the ground floor: switch there and show the whole plot
  const ground = groundFloor(services.project.project);
  services.editor.set({ ...(ground ? { activeFloorId: ground.id } : {}), selectedIds: [] });
  showPlot(services);
}

/** Zooms the plan so that the own plot (and the house) fit on screen. */
export function showPlot(services: EditorServices): void {
  const { viewportWidth, viewportHeight, view } = services.editor.get();
  const project = services.project.project;
  const main = mainParcel(project.site);
  if (!main || viewportWidth === 0 || viewportHeight === 0) return;
  const points: Vec2[] = [...main.polygon, ...project.floors.flatMap((floor) => floor.walls.flatMap((wall) => [wall.start, wall.end]))];
  const bounds = boundsOf(points);
  if (bounds) services.editor.set({ view: fitBounds(bounds, viewportWidth, viewportHeight, 60, view.rotation ?? 0) });
}

/** Moves (cm) and turns (degrees) the plot; `mergeKey` joins the steps of one input into one undo step. */
export function moveThePlot(services: EditorServices, offset: Vec2, degrees: number, mergeKey?: string): void {
  if (!services.project.project.site.parcels) return;
  services.project.execute(movePlot(services.project.project, offset, degrees), { mergeKey });
}

export function removeThePlot(services: EditorServices): void {
  if (!services.project.project.site.parcels && !services.project.project.site.geo) return;
  services.project.execute(removePlot(services.project.project));
  services.editor.notify('Grundstück entfernt');
}

export const openPlotDialog = (services: EditorServices) => services.editor.set({ plotDialogOpen: true });
