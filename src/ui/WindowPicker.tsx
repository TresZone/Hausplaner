import { Heading } from './Info';
import { SINGLE_SASH_WIDTH, windowMode, windowPanes } from '../catalog/windows';
import { type EditorServices, setOpeningProperties } from '../editor2d/actions';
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
    </>
  );
}
