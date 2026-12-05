import { type EditorServices } from '../editor2d/actions';
import { moveThePlot, openPlotDialog, removeThePlot, showPlot } from '../editor2d/plotActions';
import { mainParcel, parcelArea } from '../model/parcels';
import { formatMeters, formatSquareMeters } from '../utils/format';
import { polygonPerimeter } from '../utils/geometry';
import { useStore } from '../utils/store';
import { Icon, type IconName } from './icons';
import { NumberField } from './NumberField';
import { PlotSources } from './OnlineInfo';

/** One tap moves the plot by this much (cm) or turns it by this much (degrees). */
const MOVE_STEP = 50;
const TURN_STEP = 1;

const MOVES: ReadonlyArray<{ icon: IconName; label: string; dx: number; dy: number }> = [
  { icon: 'chevronLeft', label: 'Grundstück nach links', dx: -MOVE_STEP, dy: 0 },
  { icon: 'chevronUp', label: 'Grundstück nach oben', dx: 0, dy: -MOVE_STEP },
  { icon: 'chevronDown', label: 'Grundstück nach unten', dx: 0, dy: MOVE_STEP },
  { icon: 'chevronRight', label: 'Grundstück nach rechts', dx: MOVE_STEP, dy: 0 },
];

/**
 * "Grundstück" in the panel of the ground floor (nothing selected): the loaded plot with its area, buttons to fit it
 * to the house (move in 50 cm steps, turn), and loading or removing it.
 */
export function PlotSection({ services }: { services: EditorServices }) {
  const site = useStore(services.project, (s) => s.project.site);
  const online = useStore(services.project, (s) => s.project.mode === 'online');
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
      <p className="note">Passt das Haus noch nicht? Verschiebe oder drehe das Grundstück, bis es stimmt.</p>
      <div className="plot-move" role="group" aria-label="Grundstück verschieben und drehen">
        <button
          className="icon-button"
          onClick={() => moveThePlot(services, { x: 0, y: 0 }, -TURN_STEP, 'plot-move')}
          title="Grundstück 1° gegen den Uhrzeigersinn drehen"
          aria-label="Grundstück nach links drehen"
        >
          <Icon name="rotateLeft" />
        </button>
        {MOVES.map((move) => (
          <button
            key={move.label}
            className="icon-button"
            onClick={() => moveThePlot(services, { x: move.dx, y: move.dy }, 0, 'plot-move')}
            title={`${move.label} (${MOVE_STEP} cm)`}
            aria-label={move.label}
          >
            <Icon name={move.icon} />
          </button>
        ))}
        <button
          className="icon-button"
          onClick={() => moveThePlot(services, { x: 0, y: 0 }, TURN_STEP, 'plot-move')}
          title="Grundstück 1° im Uhrzeigersinn drehen"
          aria-label="Grundstück nach rechts drehen"
        >
          <Icon name="rotateRight" />
        </button>
      </div>
      {north !== null && (
        <NumberField
          label="Drehung gegen Norden"
          value={north > 180 ? north - 360 : north}
          unit="°"
          min={-180}
          onCommit={(value) => moveThePlot(services, { x: 0, y: 0 }, value - north)}
        />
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
