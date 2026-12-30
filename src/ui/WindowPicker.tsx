import { cornersFor } from '../model/cornerWindows';
import { Icon } from './icons';
import { Heading, Info, SwitchRow } from './Info';
import { NumberField } from './NumberField';
import { SINGLE_SASH_WIDTH, stackedPanes, windowMode, windowPanes } from '../catalog/windows';
import { activeFloor, type EditorServices, endCornerWindow, makeCornerWindow, setOpeningProperties } from '../editor2d/actions';
import type { Opening, WindowMode } from '../model/types';

function Diagram({ mode, wide }: { mode: WindowMode; wide: boolean }) {
  const panes = windowPanes({ width: wide ? 160 : 90, windowMode: mode });
  const w = wide ? 48 : 26;
  return (
    <svg aria-hidden="true" width="50" height="32" viewBox="0 0 52 34" stroke="currentColor" fill="none" strokeWidth="1.4">
      <g transform={`translate(${(52 - w) / 2} 2)`}>
        <rect width={w} height="30" rx="1" />
        {panes.length === 2 && <path d="M24 0v30" />}
        {panes.map(({ side, opens }) => {
          const width = w / panes.length;
          return (
            <g key={side} transform={side === 'right' ? 'translate(48) scale(-1 1)' : undefined}>
              <rect x="2.7" y="2.7" width={width - 5.4} height="24.6" fill="currentColor" fillOpacity=".08" strokeWidth=".8" />
              {opens && <>
                <path d={`M3 3L${width - 5} 15 3 27`} opacity=".55" strokeWidth="1" />
                <path d={`M${width - 2} 13v5`} strokeLinecap="round" strokeWidth="2.6" />
              </>}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

export function WindowPicker({ services, openings }: { services: EditorServices; openings: readonly Opening[] }) {
  const wide = openings.every(o => o.width > SINGLE_SASH_WIDTH);
  const modes: [WindowMode, string][] = [['openable', wide ? 'Beide öffnen' : 'Zum Öffnen'], ['fixed', 'Festverglasung']];
  if (wide) modes.push(['left', 'Nur links öffnen'], ['right', 'Nur rechts öffnen']);
  const ids = openings.map(o => o.id);
  return (
    <>
      <Heading title="Fensterart" info={wide ? 'Ansicht von innen. Bei einem beweglichen Flügel ist die andere Seite fest verglast.' : undefined} />
      <div className="door-styles window-styles" role="group" aria-label="Fensterart">
        {modes.map(([mode, label]) => {
          const active = openings.every(o => windowMode(o) === mode);
          return (
            <button key={mode} className={`door-style${active ? ' active' : ''}`} aria-pressed={active}
              onClick={() => setOpeningProperties(services, ids, { windowMode: mode === 'openable' ? undefined : mode })}>
              <Diagram mode={mode} wide={wide} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
      <SwitchRow
        title="Unten fest verglast"
        info="Eine feste Scheibe unter den Flügeln, zum Beispiel bei bodentiefen Fenstern im Obergeschoss."
        on={openings.some((o) => stackedPanes(o).length > 1)}
        onChange={(on) => setOpeningProperties(services, ids, { fixedBelow: on ? Math.round(Math.min(90, Math.min(...openings.map((o) => o.height)) * 0.4)) : undefined })}
      />
      {openings.some((o) => stackedPanes(o).length > 1) && (
        <NumberField
          label="Höhe unten"
          value={openings.every((o) => o.fixedBelow === openings[0]!.fixedBelow) ? (openings[0]!.fixedBelow ?? null) : null}
          unit="cm"
          min={30}
          onCommit={(fixedBelow) => setOpeningProperties(services, ids, { fixedBelow })}
        />
      )}
      {openings.length === 1 && <CornerButton services={services} opening={openings[0]!} />}
    </>
  );
}

/** Leads the window round the corner of the house, or ends that again. */
function CornerButton({ services, opening }: { services: EditorServices; opening: Opening }) {
  const floor = activeFloor(services);
  if (opening.corner) {
    return (
      <button className="wide-action" onClick={() => endCornerWindow(services, opening.id)} title="Die andere Hälfte entfällt, dieses Fenster rückt neben die Ecke">
        <Icon name="resetSize" />
        Von der Ecke lösen
      </button>
    );
  }
  if (cornersFor(opening, floor.walls, floor.openings).length === 0) return null;
  return (
    <div className="heading-row">
      <button className="wide-action" onClick={() => makeCornerWindow(services, opening.id)}>
        <Icon name="duplicate" />
        Über Eck weiterführen
      </button>
      <Info label="Eckfenster">
        Das Fenster reicht dann bis zur nächsten Hausecke und geht in der anderen Wand weiter. Beide Hälften haben immer dieselbe Höhe und Farbe, die
        Breite stellst du für jede Hälfte ein.
      </Info>
    </div>
  );
}
