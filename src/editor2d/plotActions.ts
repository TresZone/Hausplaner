import { autoPlaceHouse, houseFit, placeHouse, turnPlanAndPlot } from '../model/housePlacement';
import { mainParcel, type ParcelData, placeParcels, planToUtm, removePlot, setPlot, setProjectMode } from '../model/parcels';
import { removeSurroundings, setSurroundings, surroundingAreas } from '../model/surroundings';
import { loadSurroundings, SURROUNDING_RADIUS } from '../io/online/surroundings';
import { createTerrainPoint, raiseHouse, setTerrain } from '../model/projectCommands';
import { formatSeaLevel, groundHeightAt, hasTerrain, terrainSurface } from '../model/terrain';
import { collectSources, rasterHeightAt, sampleHeights, terrainFromRaster } from '../io/terrainImport';
import { aerialBox } from '../io/online/aerial';
import { dgmCutoutUrl } from '../io/online/heights';
import { houseCenter } from '../model/parcels';
import { OnlineError } from '../io/online/onlineFetch';
import { polygonCentroid } from '../utils/geometry';
import { formatMeters } from '../utils/format';
import type { Id, ProjectMode, Vec2 } from '../model/types';
import { boundsOf } from '../utils/geometry';
import { findCatalogItem } from '../catalog/catalog';
import { localToPlan, objectSize } from '../catalog/placement';
import { type ObjectProps, updateObjects } from '../model/commands';
import { activeFloor, type EditorServices, groundFloor } from './actions';
import { fitBounds } from './viewport';

/** UI actions around the real plot ("Grundstück") and the offline/online mode (format 6). */

/** Switches the open project between offline and online. */
export function setMode(services: EditorServices, mode: ProjectMode): void {
  const project = services.project.project;
  if (project.mode === mode) return;
  services.project.execute(setProjectMode(project, mode));
  // Switched on, the plot dialog itself shows what comes next
  if (mode === 'offline') services.editor.notify('Online-Modus aus. Es wird nichts mehr geladen.');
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

/** True if the surroundings can be loaded: an online project with a plot from the land registry. */
export function canLoadSurroundings(services: EditorServices): boolean {
  const project = services.project.project;
  return project.mode === 'online' && project.site.geo !== undefined && mainParcel(project.site) !== undefined;
}

/**
 * Loads the neighbouring houses and the streets (with sidewalks) around the plot from the land registry of
 * Hessen and puts them into the plan as one undo step. Loading again replaces what was loaded before.
 */
export async function loadTheSurroundings(services: EditorServices, signal?: AbortSignal): Promise<void> {
  const before = services.project.project;
  const main = mainParcel(before.site);
  const geo = before.site.geo;
  if (before.mode !== 'online' || !geo || !main) return;
  const center = planToUtm(geo, polygonCentroid(main.polygon));
  services.editor.notify('Nachbarhäuser und Straßen werden geladen …');
  const end = services.editor.busy.begin();
  try {
    const data = await loadSurroundings(before.mode, center, { signal });
    const project = services.project.project;
    // Another house was opened or the plot was removed meanwhile: nothing to do
    if (project.id !== before.id || !project.site.geo) return;
    const areas = surroundingAreas(project, data, center, SURROUNDING_RADIUS);
    if (areas.length === 0) {
      const missing = data.buildingsMissing ? 'Nachbarhäuser' : data.landUseMissing ? 'Straßen' : null;
      services.editor.notify(
        missing
          ? `Die ${missing} waren gerade nicht erreichbar. „Umgebung laden“ versucht es erneut.`
          : 'Rund um das Grundstück stehen im Kataster keine Häuser oder Straßen.',
      );
      return;
    }
    services.project.execute(setSurroundings(project, areas, data));
    const houses = areas.filter((area) => area.kind === 'neighbour').length;
    const streets = areas.filter((area) => area.kind === 'road').length;
    const roofs = areas.filter((area) => area.roof).length;
    const houseText = `${houses} Gebäude${roofs > 0 ? ` (${roofs} mit echter Dachform)` : ''}`;
    const streetText = `${streets} ${streets === 1 ? 'Straßenstück' : 'Straßenstücke'}`;
    const loaded = [data.buildingsMissing ? null : houseText, data.landUseMissing ? null : streetText].filter(Boolean).join(' und ');
    const missing = data.buildingsMissing ? 'Nachbarhäuser' : data.landUseMissing ? 'Straßen' : null;
    services.editor.notify(
      `Umgebung geladen: ${loaded}.` +
        (missing ? ` Die ${missing} waren gerade nicht erreichbar. „Neu laden“ versucht es erneut.` : '') +
        (data.roofsMissing && !data.buildingsMissing ? ' Ohne Dachformen, die waren gerade nicht erreichbar. „Neu laden“ versucht es erneut.' : ''),
    );
  } catch (error) {
    if (error instanceof OnlineError && error.kind === 'aborted') return;
    const reason = error instanceof Error ? error.message : 'unbekannter Fehler';
    services.editor.notify(`Die Umgebung konnte nicht geladen werden: ${reason}`, 'error');
  } finally {
    end();
  }
}

export function removeTheSurroundings(services: EditorServices): void {
  const project = services.project.project;
  if (!project.site.areas.some((area) => area.cadastre)) return;
  services.project.execute(removeSurroundings(project));
  services.editor.notify('Umgebung entfernt (selbst gezeichnete Flächen bleiben)');
}

// ------------------------------------------------------------ terrain (format 12)

/** Removes the terrain: the ground is flat again. */
export function removeTheTerrain(services: EditorServices): void {
  if (!hasTerrain(services.project.project.site.terrain)) return;
  services.project.execute(setTerrain(services.project.project, undefined, 'Gelände entfernen'));
  services.editor.notify('Gelände entfernt – der Boden ist wieder eben.');
}

/** How high the ground floor lies above the ground in the middle of the house (cm), or null without a house. */
export function houseAboveGround(services: EditorServices): number | null {
  const project = services.project.project;
  const middle = houseCenter(project);
  if (!middle) return null;
  return -Math.round(groundHeightAt(project.site.terrain, middle));
}

/** Sets how high the ground floor lies above the ground in the middle of the house (cm): moves the terrain. */
export function setHouseAboveGround(services: EditorServices, above: number): void {
  const current = houseAboveGround(services);
  const project = services.project.project;
  const middle = houseCenter(project);
  if (current === null || !middle || Math.round(above) === current) return;
  if (!hasTerrain(project.site.terrain)) {
    // Flat ground without height points: one point lowers (or raises) the whole ground
    services.project.execute(setTerrain(project, { points: [createTerrainPoint(middle, -Math.round(above))] }, 'Haus anheben'));
    return;
  }
  services.project.execute(raiseHouse(project, Math.round(above) - current));
}

/** Entrance steps as high as the ground lies below the door, their top level with the floor inside (cm). */
export function fitEntranceSteps(services: EditorServices, ids: readonly Id[]): void {
  const floor = activeFloor(services);
  const terrain = services.project.project.site.terrain;
  const changes = new Map<Id, Partial<ObjectProps>>();
  for (const object of floor.objects) {
    if (!ids.includes(object.id) || object.catalogId !== 'entrance-steps') continue;
    const { depth } = objectSize(object);
    const foot = localToPlan(object, { x: 0, y: depth / 2 / object.scale.y });
    const height = Math.round(floor.elevation - groundHeightAt(terrain, foot));
    if (height < 5) continue;
    changes.set(object.id, { elevation: -height, scale: { ...object.scale, z: height / findCatalogItem(object.catalogId).height } });
  }
  if (changes.size > 0) services.project.execute(updateObjects(floor, changes, 'Stufen anpassen'));
}

// ------------------------------------------------------------ terrain model from a file (format 13)

/** True when a terrain model can be imported: it needs the plot, which links the plan to the map. */
export function canImportTerrain(services: EditorServices): boolean {
  const site = services.project.project.site;
  return site.geo !== undefined && mainParcel(site) !== undefined;
}

/**
 * Address of the free download of the heights around the plot (terrain model DGM1 of Hessen, the same square
 * that importTerrainFiles takes), or null without a plot. A link for the user: the app doesn't fetch it itself.
 */
export function terrainCutoutUrl(services: EditorServices): string | null {
  const site = services.project.project.site;
  const main = mainParcel(site);
  if (!site.geo || !main) return null;
  return dgmCutoutUrl(aerialBox(planToUtm(site.geo, polygonCentroid(main.polygon))));
}

/**
 * Takes the ground heights from official terrain model files (GeoTIFF, or ZIP archives of them) for the square
 * around the plot that the aerial photo covers. The house keeps its height above the ground in its middle.
 * One undo step; works offline. Returns the message of success (also shown as a toast), or null.
 */
export async function importTerrainFiles(services: EditorServices, files: readonly File[]): Promise<string | null> {
  const before = services.project.project;
  const geo = before.site.geo;
  const main = mainParcel(before.site);
  if (!geo || !main) {
    services.editor.notify('Lade zuerst das Grundstück.', 'error');
    return null;
  }
  const end = services.editor.busy.begin();
  services.editor.notify('Höhenmodell wird gelesen …');
  try {
    const box = aerialBox(planToUtm(geo, polygonCentroid(main.polygon)));
    const { raster, coverage, used } = await sampleHeights(await collectSources(files), box);
    const project = services.project.project;
    // Another house was opened or the plot changed meanwhile: the heights would land in the wrong place
    if (project.id !== before.id || project.site.geo !== geo) return null;
    const middle = houseCenter(project) ?? polygonCentroid(main.polygon);
    const above = houseAboveGround(services) ?? 0;
    const datum = Math.round(rasterHeightAt(raster, planToUtm(geo, middle)) * 100) + above;
    const terrain = terrainFromRaster(geo, raster, datum);
    services.project.execute(setTerrain(project, terrain, 'Gelände aus Datei laden'));
    const surface = terrainSurface(terrain);
    const sea = (height: number) => formatSeaLevel(height + datum);
    let message = `Gelände übernommen (${used.length === 1 ? used[0] : `${used.length} Dateien`}): ${sea(surface.minHeight)} bis ${sea(surface.maxHeight)}.`;
    if (coverage < 0.98) {
      message += ` Die Datei deckt nur ${Math.round(coverage * 100)} % der Umgebung ab. Für mehr die Nachbarkachel dazu wählen.`;
    }
    services.editor.notify(message);
    return message;
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unbekannter Fehler';
    services.editor.notify(`Das Höhenmodell konnte nicht gelesen werden: ${reason}`, 'error');
    return null;
  } finally {
    end();
  }
}
