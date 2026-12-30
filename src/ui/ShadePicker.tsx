import { FRAME_COLORS } from '../catalog/doors';
import { SHADE_KINDS, canHaveShade, shadeColor } from '../catalog/shades';
import { applyShadeEverywhere, type EditorServices, setShade } from '../editor2d/actions';
import type { FrameColor, Opening, WindowShade } from '../model/types';
import { Icon } from './icons';
import { SelectRow } from './Info';

type Choice = WindowShade['kind'] | 'none' | 'mixed';

/** Roller shutter or external blind of the selected windows: kind, how far it is lowered, color. */
export function ShadePicker({ services, openings }: { services: EditorServices; openings: readonly Opening[] }) {
  if (!openings.every(canHaveShade)) return null;
  const ids = openings.map((opening) => opening.id);
  const shared = <T,>(pick: (opening: Opening) => T): T | undefined => (new Set(openings.map(pick)).size === 1 ? pick(openings[0]!) : undefined);
  const kind: Choice = shared((opening) => opening.shade?.kind ?? 'none') ?? 'mixed';
  const closed = shared((opening) => opening.shade?.closed ?? 0);
  const options: { value: Choice; label: string }[] = [
    ...(kind === 'mixed' ? [{ value: 'mixed' as const, label: 'Verschieden' }] : []),
    { value: 'none', label: 'Ohne' },
    ...SHADE_KINDS.map((entry) => ({ value: entry.id, label: entry.name })),
  ];
  const any = openings.some((opening) => opening.shade);
  return (
    <>
      <SelectRow
        title="Sonnenschutz"
        info="Rollladen: geschlossene Lamellen, ganz unten wird es dunkel. Raffstore: Lamellen, zwischen denen noch Licht hereinkommt."
        value={kind}
        options={options}
        onChange={(value) => value !== 'mixed' && setShade(services, ids, value === 'none' ? null : { kind: value })}
      />
      {any && (
        <>
          <div className="lamp-brightness">
            <label className="light-label" htmlFor="shade-closed">
              Heruntergelassen
              <output className="light-value">{closed === undefined ? 'verschieden' : closed === 0 ? 'offen' : closed === 100 ? 'ganz zu' : `${closed} %`}</output>
            </label>
            <input
              id="shade-closed"
              type="range"
              min={0}
              max={100}
              step={5}
              value={closed ?? 0}
              onChange={(event) => setShade(services, ids, { closed: Number(event.target.value) }, `shade-${ids.join()}`)}
              aria-label="Sonnenschutz heruntergelassen in Prozent"
            />
          </div>
          <SelectRow
            title="Farbe"
            value={shared(shadeColor) ?? 'white'}
            options={FRAME_COLORS.map((color) => ({ value: color.id as FrameColor, label: color.name }))}
            onChange={(color) => setShade(services, ids, { color })}
          />
          {openings.length === 1 && (
            <button className="wide-action" onClick={() => applyShadeEverywhere(services, openings[0]!)}>
              <Icon name="duplicate" />
              Für alle Fenster im Haus
            </button>
          )}
        </>
      )}
    </>
  );
}
