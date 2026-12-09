import { aerialBox, aerialImageSize, aerialUrl, boxKey, loadMapImage } from '../io/online/aerial';
import type { Fetcher } from '../io/online/onlineFetch';
import { OnlineError } from '../io/online/onlineFetch';
import { boxCorners, mainParcel, planToUtm } from '../model/parcels';
import type { Project } from '../model/types';
import type { UtmBox } from '../utils/utm';
import { polygonCentroid } from '../utils/geometry';
import type { EditorServices } from './actions';
import type { AerialPhoto } from './editorState';
import type { PlanImage } from './renderer';

/**
 * Keeps the aerial photo of the real plot loaded while the switch "Luftbild" is on: in online projects with a
 * plot from the land registry, the photo around the plot is fetched once (about 0.5 MB) and kept in the editor
 * state, where the plan and the 3D view draw it. It is not saved in the project file.
 */

/** The box the aerial photo should cover for this project, or null when there is none to show. */
export function wantedAerialBox(project: Project, showAerial: boolean): UtmBox | null {
  if (!showAerial || project.mode !== 'online' || !project.site.geo) return null;
  const main = mainParcel(project.site);
  if (!main) return null;
  return aerialBox(planToUtm(project.site.geo, polygonCentroid(main.polygon)));
}

export interface AerialLoaderOptions {
  readonly fetcher?: Fetcher;
  /** Turns the downloaded file into an image that can be drawn (the browser's createImageBitmap). */
  readonly decode?: (blob: Blob) => Promise<CanvasImageSource & { readonly width: number; readonly height: number }>;
}

const browserDecode = (blob: Blob) => createImageBitmap(blob);

/** Starts watching project and switch; returns the function that stops it. */
export function startAerialLoader(services: EditorServices, options: AerialLoaderOptions = {}): () => void {
  const decode = options.decode ?? browserDecode;
  let loadingKey: string | null = null;
  let controller: AbortController | null = null;
  /** Box that failed last: not tried again until the plot or the switch changes. */
  let failedKey: string | null = null;

  const update = () => {
    const project = services.project.project;
    const { showAerial, aerial, aerialStatus } = services.editor.get();
    const box = wantedAerialBox(project, showAerial);
    if (!box) {
      controller?.abort();
      controller = null;
      loadingKey = null;
      failedKey = null;
      if (aerial || aerialStatus !== 'idle') services.editor.set({ aerial: null, aerialStatus: 'idle' });
      return;
    }
    const key = boxKey(box);
    if (aerial?.key === key || loadingKey === key || failedKey === key) return;
    controller?.abort();
    const current = new AbortController();
    controller = current;
    loadingKey = key;
    failedKey = null;
    services.editor.set({ aerialStatus: 'loading' });
    void (async () => {
      try {
        const blob = await loadMapImage(project.mode, aerialUrl(box), { signal: current.signal, fetcher: options.fetcher });
        const image = await decode(blob);
        if (controller !== current) return;
        const size = aerialImageSize(box);
        const photo: AerialPhoto = { key, box, image, width: image.width || size.width, height: image.height || size.height };
        services.editor.set({ aerial: photo, aerialStatus: 'ready' });
      } catch (error) {
        if (controller !== current) return;
        if (error instanceof OnlineError && error.kind === 'aborted') return;
        failedKey = key;
        services.editor.set({ aerialStatus: 'failed' });
        const reason = error instanceof Error ? error.message : 'unbekannter Fehler';
        services.editor.notify(`Das Luftbild konnte nicht geladen werden: ${reason}`, 'error');
      } finally {
        if (controller === current) {
          controller = null;
          loadingKey = null;
        }
      }
    })();
  };

  /** "Luftbild" switched off and on again: a failed photo gets another try. */
  let previousShow = services.editor.get().showAerial;
  const onEditor = () => {
    const { showAerial } = services.editor.get();
    if (showAerial !== previousShow) {
      previousShow = showAerial;
      failedKey = null;
    }
    update();
  };
  const unsubscribeProject = services.project.subscribe(update);
  const unsubscribeEditor = services.editor.subscribe(onEditor);
  update();
  return () => {
    unsubscribeProject();
    unsubscribeEditor();
    controller?.abort();
    controller = null;
  };
}

/** Switches the aerial photo on or off. */
export function setShowAerial(services: EditorServices, on: boolean): void {
  services.editor.set({ showAerial: on });
}

/** Where the loaded aerial photo lies under the plan (follows the plan when it is turned against north). */
export function aerialPlanImage(project: Project, aerial: AerialPhoto | null): PlanImage | null {
  const geo = project.site.geo;
  if (!aerial || !geo || project.mode !== 'online') return null;
  const { nw, ne, sw } = boxCorners(geo, aerial.box);
  return { image: aerial.image, width: aerial.width, height: aerial.height, nw, ne, sw };
}
