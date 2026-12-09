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
import { mainParcel, parcelArea } from '../model/parcels';
import { formatMeters, formatSquareMeters } from '../utils/format';
import { polygonPerimeter } from '../utils/geometry';
import { useStore } from '../utils/store';
import { Icon, type IconName } from './icons';
import { NumberField } from './NumberField';
import { PlotSources } from './OnlineInfo';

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
  const online = useStore(services.project, (s) => s.project.mode === 'online');
  const houseEdit = useStore(services.editor, (s) => s.houseEdit);
  const showAerial = useStore(services.editor, (s) => s.showAerial);
  const aerialStatus = useStore(services.editor, (s) => s.aerialStatus);
  const floors = useStore(services.project, (s) => s.project.floors);
  const main = mainParcel(site);

  if (!main) {
    return (
      <section className="plot-section" data-tour="plot">
        <h3>
          <Icon name="plot" size={18} /> Grundstück
        </h3>
        <p className="note">
          {online
            ? 'Lade dein echtes Grundstück per Adresse oder Flurstück (zurzeit nur in Hessen).'
            : 'Im Online-Modus lädst du dein echtes Grundstück per Adresse oder Flurstück (Hessen). Offline geht es mit einer Grundstücksdatei.'}
        </p>
        <button onClick={() => openPlotDialog(services)}>
          <Icon name={online ? 'search' : 'open'} />
          Grundstück laden …
        </button>
      </section>
    );
  }

  const north = site.geo?.rotation ?? null;
  const hasSurroundings = site.areas.some((area) => area.cadastre);
  const fit = floors.some((floor) => floor.walls.length > 0) ? houseFitText(services) : null;
  return (
    <section className="plot-section" data-tour="plot">
      <h3>
        <Icon name="plot" size={18} /> Grundstück
      </h3>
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
      <p className="note">
        Das Grundstück liegt fest. Das Haus setzt du darauf: mit der Maus oder dem Finger ziehen und am runden Griff
        drehen, automatisch ausrichten lassen oder in kleinen Schritten. Garten, Bäume und Hecken bleiben dabei liegen.
      </p>
      {fit && <p className="note">{fit}</p>}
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
            onCommit={(value) => turnPlanToNorth(services, value - north)}
          />
          <p className="note">Dreht Grundstück und Haus gemeinsam, zum Beispiel damit das Haus im Plan gerade liegt. Das Haus bleibt dabei an seinem Platz auf dem Grundstück.</p>
        </>
      )}
      <h4>Umgebung</h4>
      <p className="note">
        {online && site.geo
          ? 'Nachbarhäuser als Klötze und Straßen mit Gehweg aus dem Kataster Hessen. '
          : 'Im Online-Modus lädt die App Nachbarhäuser und Straßen aus dem Kataster Hessen. '}
        Selbst zeichnen geht im Garten-Werkzeug (Straße, Gehweg, Nachbarhaus).
      </p>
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
              Umgebung entfernen
            </button>
          )}
        </div>
      )}
      <h4>Luftbild</h4>
      <p className="note">
        {online && site.geo
          ? 'Das echte Luftbild des Landes Hessen liegt unter dem Plan und auf dem Boden der 3D-Ansicht. Es ist meist ein bis zwei Jahre alt.'
          : 'Im Online-Modus zeigt die App das echte Luftbild unter dem Plan und in 3D.'}
        {online && site.geo && showAerial && aerialStatus === 'loading' && ' Wird geladen …'}
        {online && site.geo && showAerial && aerialStatus === 'failed' && ' Es konnte nicht geladen werden – aus- und wieder einschalten versucht es erneut.'}
      </p>
      {online && site.geo && (
        <div className="plot-actions">
          <button
            className={showAerial ? 'primary' : undefined}
            aria-pressed={showAerial}
            onClick={() => setShowAerial(services, !showAerial)}
            title={showAerial ? 'Luftbild ausblenden' : 'Luftbild unter dem Plan und in 3D zeigen'}
          >
            <Icon name="image" />
            {showAerial ? 'Luftbild an' : 'Luftbild aus'}
          </button>
        </div>
      )}
      <div className="plot-actions">
        <button onClick={() => showPlot(services)} title="Den ganzen Plot im Plan zeigen">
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
      {site.geo && <PlotSources />}
    </section>
  );
}
