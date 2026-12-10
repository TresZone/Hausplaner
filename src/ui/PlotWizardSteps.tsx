import { useState } from 'react';
import type { EditorServices } from '../editor2d/actions';
import { setShowAerial } from '../editor2d/aerialLoader';
import { importTerrainFiles, terrainCutoutUrl } from '../editor2d/plotActions';
import { pickTerrainFiles } from '../io/terrainImport';
import { hasTerrain } from '../model/terrain';
import { useStore } from '../utils/store';
import { isAppleMobile } from './deliverFile';
import { Icon } from './icons';
import { DGM_DOWNLOAD_URL } from './TerrainSection';

/**
 * The guided steps after the plot is found ("Grundstück laden" as a little wizard): first the plot, then the real
 * ground heights (download link + open the file), then whether the aerial photo is shown. Offline projects skip
 * the aerial photo, which needs the online mode.
 */

export type PlotStep = 'find' | 'heights' | 'aerial';

const STEP_TITLES: Record<PlotStep, string> = {
  find: 'Grundstück finden',
  heights: 'Geländehöhen',
  aerial: 'Luftbild',
};

/** The steps of the wizard for a project in this mode. */
export function plotSteps(online: boolean): readonly PlotStep[] {
  return online ? ['find', 'heights', 'aerial'] : ['find', 'heights'];
}

/** The step after `step`, or null when the wizard is done. */
export function nextPlotStep(step: PlotStep, online: boolean): PlotStep | null {
  const steps = plotSteps(online);
  return steps[steps.indexOf(step) + 1] ?? null;
}

/** "Schritt 2 von 3 · Geländehöhen" with a dot per step. */
export function StepIndicator({ step, online }: { step: PlotStep; online: boolean }) {
  const steps = plotSteps(online);
  const index = steps.indexOf(step);
  return (
    <div className="wizard-steps" aria-label={`Schritt ${index + 1} von ${steps.length}`}>
      <ol>
        {steps.map((entry, i) => (
          <li key={entry} className={i < index ? 'done' : i === index ? 'current' : undefined} aria-current={i === index ? 'step' : undefined}>
            <span className="wizard-dot">{i < index ? <Icon name="check" size={14} /> : i + 1}</span>
            <span className="wizard-label">{STEP_TITLES[entry]}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Step "Geländehöhen": download the small height file of the land survey office of Hessen around the plot and open
 * it. The service refuses requests from other websites, so the browser downloads it through a plain link.
 */
export function HeightsStep({
  services,
  onNext,
  apple = typeof navigator !== 'undefined' && isAppleMobile(navigator),
}: {
  services: EditorServices;
  onNext: () => void;
  /** iPhone or iPad: explains the way through "Teilen › In Dateien sichern". */
  apple?: boolean;
}) {
  const terrain = useStore(services.project, (s) => s.project.site.terrain);
  const [reading, setReading] = useState(false);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const cutout = terrainCutoutUrl(services);
  const done = loaded !== null || (terrain?.grid !== undefined && hasTerrain(terrain));

  const open = async () => {
    const files = await pickTerrainFiles();
    if (files.length === 0) return;
    setReading(true);
    try {
      const message = await importTerrainFiles(services, files);
      if (message) setLoaded(message);
    } finally {
      setReading(false);
    }
  };

  return (
    <section className="export-section wizard-page">
      <h3>Echte Geländehöhen laden?</h3>
      <p className="settings-note">
        Mit den Höhen des Landes Hessen (Geländemodell DGM1, auf 1 m genau) siehst du Hang, Böschungen und die Höhe der Straße in der
        3D-Ansicht, für 180 × 180 m rund um dein Grundstück. Das ist kostenlos und eine kleine Datei (etwa 130 KB).
      </p>
      {cutout ? (
        <ol className="wizard-actions">
          <li>
            <a
              className={`button-link${downloaded || done ? '' : ' primary'}`}
              href={cutout}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setDownloaded(true)}
            >
              <Icon name="download" />
              1. Höhen herunterladen
            </a>
          </li>
          <li>
            <button className={downloaded && !done ? 'primary' : undefined} onClick={() => void open()} disabled={reading}>
              <Icon name="file" />
              2. Datei öffnen
            </button>
          </li>
        </ol>
      ) : (
        <p className="settings-note">Dafür fehlt die Lage des Grundstücks auf der Karte.</p>
      )}
      {done && (
        <p className="file-ready-hint" role="status">
          <Icon name="check" size={18} /> {loaded ?? 'Die Geländehöhen sind geladen.'}
        </p>
      )}
      {cutout && !done && (apple ? <AppleHint /> : <p className="settings-note">Die Datei heißt „he_dgm1.tiff“ und landet in deinen Downloads.</p>)}
      <p className="settings-note">
        Später geht es auch im Panel › Gelände. Statt der kleinen Datei klappt auch das ganze{' '}
        <a href={DGM_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">
          Gemeinde-Paket aus dem Downloadcenter
        </a>
        .
      </p>
      <div className="settings-actions end wizard-footer">
        <button className={done ? 'primary' : undefined} onClick={onNext}>
          {done ? 'Weiter' : 'Ohne Höhen weiter'}
          <Icon name="chevronRight" size={18} />
        </button>
      </div>
    </section>
  );
}

/** How the download works on an iPhone or iPad: Safari often shows the file instead of saving it. */
export function AppleHint() {
  return (
    <div className="wizard-hint" role="note">
      <strong>So geht es am iPhone und iPad</strong>
      <ol>
        <li>Tippe auf „1. Höhen herunterladen“. Safari öffnet einen neuen Tab.</li>
        <li>
          Safari zeigt die Datei meist als graues Bild. Tippe dann auf Teilen{' '}
          <span className="inline-icon" aria-label="Teilen-Symbol">
            <Icon name="share" size={16} />
          </span>{' '}
          › „In Dateien sichern“ und sichere sie unter „Downloads“. Fragt Safari stattdessen „Laden?“, tippe auf „Laden“.
        </li>
        <li>Wechsle zurück zum Hausplaner und tippe auf „2. Datei öffnen“ › Durchsuchen › Downloads › „he_dgm1.tiff“.</li>
      </ol>
    </div>
  );
}

/** Step "Luftbild": show the real aerial photo under the plan and on the ground in 3D, or not. */
export function AerialStep({ services, onDone }: { services: EditorServices; onDone: () => void }) {
  const showAerial = useStore(services.editor, (s) => s.showAerial);
  const choose = (on: boolean) => {
    setShowAerial(services, on);
    onDone();
  };
  return (
    <section className="export-section wizard-page">
      <h3>Luftbild anzeigen?</h3>
      <p className="settings-note">
        Das echte Luftbild des Landes Hessen liegt dann unter dem Plan und auf dem Boden der 3D-Ansicht. Es hilft beim Ausrichten
        und zeigt Bäume, Wege und Nachbarn. Es ist meist ein bis zwei Jahre alt.
      </p>
      <div className="wizard-choices">
        <button className={`welcome-choice${showAerial ? ' primary' : ''}`} onClick={() => choose(true)}>
          <span className="welcome-choice-icon">
            <Icon name="photo" />
          </span>
          <span className="welcome-choice-text">
            <strong>Mit Luftbild</strong>
            <span>Lädt ein Bild von etwa 180 × 180 m vom Land Hessen.</span>
          </span>
        </button>
        <button className={`welcome-choice${showAerial ? '' : ' primary'}`} onClick={() => choose(false)}>
          <span className="welcome-choice-icon">
            <Icon name="grid" />
          </span>
          <span className="welcome-choice-text">
            <strong>Ohne Luftbild</strong>
            <span>Schlichter Plan, schneller auf schwachen Geräten.</span>
          </span>
        </button>
      </div>
      <p className="settings-note">Umschalten kannst du jederzeit im Panel › Grundstück › Luftbild.</p>
    </section>
  );
}
