import { autoPlaceHouse, houseFit, placeHouse, turnPlanAndPlot } from '../model/housePlacement';
import { mainParcel, type ParcelData, placeParcels, removePlot, setPlot, setProjectMode } from '../model/parcels';
import { formatMeters } from '../utils/format';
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

/** Moves (cm) and turns (degrees) the house on the fixed plot; the garden stays. */
export function moveTheHouse(services: EditorServices, offset: Vec2, degrees: number, mergeKey?: string): void {
  services.project.execute(placeHouse(services.project.project, offset, degrees), { mergeKey });
}

/** Short text on how the house sits on the plot, e.g. "Abstand zur Grenze mind. 3,20 m". */
export function houseFitText(services: EditorServices): string | null {
  const fit = houseFit(services.project.project);
  if (!fit) return null;
  return fit.inside ? `Das Haus steht auf dem Grundstück, mindestens ${formatMeters(fit.clearance)} von der Grenze.` : 'Das Haus ragt über die Grundstücksgrenze.';
}

/** Turns the house parallel to the boundary and moves it to the middle of the plot. */
export function autoPlaceTheHouse(services: EditorServices): void {
  const command = autoPlaceHouse(services.project.project);
  if (!command) return;
  services.project.execute(command);
  showPlot(services);
  services.editor.notify(houseFitText(services) ?? 'Haus ausgerichtet');
}

/** Turns plot and house together against north (the house keeps its place on the plot). */
export function turnPlanToNorth(services: EditorServices, degrees: number): void {
  const command = turnPlanAndPlot(services.project.project, degrees);
  if (command) services.project.execute(command);
}

/** Starts or ends placing the house with the mouse or a finger. */
export function setHouseEdit(services: EditorServices, on: boolean): void {
  services.editor.set({ houseEdit: on, ...(on ? { selectedIds: [], tool: 'select' } : {}) });
  if (!on) {
    const text = houseFitText(services);
    if (text) services.editor.notify(text);
  }
}

export function removeThePlot(services: EditorServices): void {
  if (!services.project.project.site.parcels && !services.project.project.site.geo) return;
  services.project.execute(removePlot(services.project.project));
  services.editor.notify('Grundstück entfernt');
}

export const openPlotDialog = (services: EditorServices) => services.editor.set({ plotDialogOpen: true });
