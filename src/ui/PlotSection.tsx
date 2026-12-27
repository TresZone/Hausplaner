import { type EditorServices } from '../editor2d/actions';
import {
  autoPlaceTheHouse,
  canLoadSurroundings,
  houseFitText,
  loadTheSurroundings,
  moveTheHouse,
  openPlotDialog,
  removeThePlot,
  removeTheSurroundings,
  setHouseEdit,
  showPlot,
  turnPlanToNorth,
} from '../editor2d/plotActions';
import { setShowAerial } from '../editor2d/aerialLoader';
import { AerialFile } from './AerialFile';
import { mainParcel, parcelArea } from '../model/parcels';
import { formatMeters, formatSquareMeters } from '../utils/format';
import { polygonPerimeter } from '../utils/geometry';
import { useStore } from '../utils/store';
import { Icon, type IconName } from './icons';
import { NumberField } from './NumberField';
import { PlotSources } from './OnlineInfo';
import { Heading, Info, More, SwitchRow } from './Info';
import { PlanOrientation } from './PlanOrientation';
import type { Site } from '../model/types';

/** One tap moves the house by this much (cm) or turns it by this much (degrees). */
const MOVE_STEP = 10;
const TURN_STEP = 1;

const MOVES: ReadonlyArray<{ icon: IconName; label: string; dx: number; dy: number }> = [
  { icon: 'chevronLeft', label: 'Haus nach links', dx: -MOVE_STEP, dy: 0 },
  { icon: 'chevronUp', label: 'Haus nach oben', dx: 0, dy: -MOVE_STEP },
  { icon: 'chevronDown', label: 'Haus nach unten', dx: 0, dy: MOVE_STEP },
  { icon: 'chevronRight', label: 'Haus nach rechts', dx: MOVE_STEP, dy: 0 },
];

/**
 * "Grundstück" in the panel of the ground floor (nothing selected): the loaded plot with its area, placing the
 * house on it (with the mouse or a finger, automatically, or in small steps), and loading or removing the plot.
 * The plot itself stays where the land registry put it.
 */
export function PlotSection({ services }: { services: EditorServices }) {
  const site = useStore(services.project, (s) => s.project.site);
  const houseEdit = useStore(services.editor, (s) => s.houseEdit);
  const floors = useStore(services.project, (s) => s.project.floors);
  const main = mainParcel(site);

  if (!main) {
    return (
      <div className="plot-section">
        <p className="note">Per Adresse, Karte oder Datei. Zurzeit nur in Hessen.</p>
        <button onClick={() => openPlotDialog(services)}>
          <Icon name="search" />
          Grundstück laden …
        </button>
      </div>
    );
  }

  const north = site.geo?.rotation ?? null;
  const fit = floors.some((floor) => floor.walls.length > 0) ? houseFitText(services) : null;
  return (
    <div className="plot-section">
      <div className="heading-row">
        <span>{fit ?? 'Haus aufs Grundstück setzen'}</span>
        <Info label="Haus aufs Grundstück setzen">
          „Haus platzieren“, dann das Haus ziehen und am runden Griff drehen. „Automatisch“ richtet es zur Grundstücksgrenze aus. Unter „Mehr“
          geht es in kleinen Schritten. Garten, Bäume und Hecken bleiben liegen.
        </Info>
      </div>
      <div className="plot-actions">
        <button className={houseEdit ? 'primary' : undefined} onClick={() => setHouseEdit(services, !houseEdit)} title="Haus mit der Maus oder dem Finger verschieben und am Griff drehen">
          <Icon name="select" />
          {houseEdit ? 'Fertig' : 'Haus platzieren'}
        </button>
        <button onClick={() => autoPlaceTheHouse(services)} title="Haus parallel zur Grundstücksgrenze drehen und in die Mitte des Grundstücks setzen">
          <Icon name="sparkle" />
          Automatisch
        </button>
      </div>
      <More hint="Feinjustieren, drehen, Daten">
        <div className="plot-move" role="group" aria-label="Haus verschieben und drehen">
          <button
            className="icon-button"
            onClick={() => moveTheHouse(services, { x: 0, y: 0 }, -TURN_STEP, 'house-step')}
            title="Haus 1° gegen den Uhrzeigersinn drehen"
            aria-label="Haus nach links drehen"
          >
            <Icon name="rotateLeft" />
          </button>
          {MOVES.map((move) => (
            <button
              key={move.label}
              className="icon-button"
              onClick={() => moveTheHouse(services, { x: move.dx, y: move.dy }, 0, 'house-step')}
              title={`${move.label} (${MOVE_STEP} cm)`}
              aria-label={move.label}
            >
              <Icon name={move.icon} />
            </button>
          ))}
          <button
            className="icon-button"
            onClick={() => moveTheHouse(services, { x: 0, y: 0 }, TURN_STEP, 'house-step')}
            title="Haus 1° im Uhrzeigersinn drehen"
            aria-label="Haus nach rechts drehen"
          >
            <Icon name="rotateRight" />
          </button>
        </div>
        {north !== null && (
          <>
            <NumberField
              label="Plan gegen Norden"
              value={north > 180 ? north - 360 : north}
              unit="°"
              min={-180}
              info="Dreht Grundstück und Haus gemeinsam, zum Beispiel damit das Haus im Plan gerade liegt. Das Haus bleibt dabei an seinem Platz auf dem Grundstück."
              onCommit={(value) => turnPlanToNorth(services, value - north)}
            />
          </>
        )}
        <PlanOrientation services={services} />
        <dl className="facts">
          <dt>Flurstück</dt>
          <dd>{main.number ?? main.label}</dd>
          {main.district && (
            <>
              <dt>Gemarkung</dt>
              <dd>{main.district}</dd>
            </>
          )}
          {main.flur && (
            <>
              <dt>Flur</dt>
              <dd>{main.flur}</dd>
            </>
          )}
          <dt>Fläche</dt>
          <dd>{formatSquareMeters(parcelArea(main))}</dd>
          <dt>Umfang</dt>
          <dd>{formatMeters(polygonPerimeter(main.polygon))}</dd>
        </dl>
        <div className="plot-actions">
          <button onClick={() => showPlot(services)} title="Das ganze Grundstück im Plan zeigen">
            <Icon name="fit" />
            Zeigen
          </button>
          <button onClick={() => openPlotDialog(services)}>
            <Icon name="plot" />
            Anderes …
          </button>
          <button className="danger" onClick={() => removeThePlot(services)}>
            <Icon name="trash" />
            Entfernen
          </button>
        </div>
      </More>
    </div>
  );
}

/** "Umgebung und Luftbild": neighbouring houses and streets from the land registry, and the aerial photo. */
export function SurroundingsSection({ services }: { services: EditorServices }) {
  const site = useStore(services.project, (s) => s.project.site);
  const online = useStore(services.project, (s) => s.project.mode === 'online');
  const showAerial = useStore(services.editor, (s) => s.showAerial);
  const aerialStatus = useStore(services.editor, (s) => s.aerialStatus);
  const hasSurroundings = site.areas.some((area) => area.cadastre);
  // Loaded before the app knew the real roofs (format 21), or while their server did not answer
  const onlyBlocks = hasSurroundings && !site.areas.some((area) => area.heightFrom === 'measured');
  const real = online && site.geo !== undefined;
  return (
    <div className="plot-section">
      {!real && <p className="note">Dafür brauchst du den Online-Modus und dein echtes Grundstück.</p>}
      {real && (
        <>
          <SwitchRow
            title="Luftbild"
            info="Das echte Luftbild des Landes Hessen, unter dem Plan und in 3D auf dem Boden. Es ist meist ein bis zwei Jahre alt."
            on={showAerial}
            onChange={(on) => setShowAerial(services, on)}
          />
          {showAerial && aerialStatus === 'loading' && <p className="note">Wird geladen …</p>}
          <AerialFile services={services} />
        </>
      )}
      <Heading
        title="Nachbarhäuser und Straßen"
        info={
          <>
            Vom Land Hessen, mit echter Dachform und Höhe, wo sie bekannt ist, sonst als schlichter Klotz. Selbst zeichnen geht im
            Garten-Werkzeug mit „Straße“, „Gehweg“ und „Nachbarhaus“.
          </>
        }
      />
      {onlyBlocks && canLoadSurroundings(services) && <p className="note">„Neu laden“ holt die echten Dachformen.</p>}
      {(canLoadSurroundings(services) || hasSurroundings) && (
        <div className="plot-actions">
          {canLoadSurroundings(services) && (
            <button onClick={() => void loadTheSurroundings(services)} title="Gebäude und Straßen rund um das Grundstück laden">
              <Icon name="download" />
              {hasSurroundings ? 'Neu laden' : 'Umgebung laden'}
            </button>
          )}
          {hasSurroundings && (
            <button className="danger" onClick={() => removeTheSurroundings(services)} title="Geladene Nachbarhäuser und Straßen entfernen">
              <Icon name="trash" />
              Entfernen
            </button>
          )}
        </div>
      )}
      {site.geo && <PlotSources />}
    </div>
  );
}

/** One line for the closed group "Umgebung und Luftbild". */
export function surroundingsSummary(site: Site, online: boolean, showAerial: boolean): string {
  const neighbours = site.areas.filter((area) => area.cadastre && area.kind === 'neighbour').length;
  const parts = [neighbours > 0 ? `${neighbours} ${neighbours === 1 ? 'Nachbarhaus' : 'Nachbarhäuser'}` : 'keine Nachbarhäuser'];
  if (online && site.geo) parts.push(showAerial ? 'Luftbild an' : 'Luftbild aus');
  return parts.join(' · ');
}

/** One line for the closed group "Grundstück". */
export function plotSummary(site: Site): string {
  const main = mainParcel(site);
  if (!main) return 'Noch nicht geladen';
  return `${main.number ? `Flurstück ${main.number}` : main.label} · ${formatSquareMeters(parcelArea(main))}`;
}
