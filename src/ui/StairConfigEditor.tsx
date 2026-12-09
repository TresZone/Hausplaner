import { type EditorServices, makeStairsCustom, setStairConfig } from '../editor2d/actions';
import { objectSize } from '../catalog/placement';
import { CUSTOM_STAIR_ID, STAIR_LIMITS, normalizeStairConfig } from '../catalog/stairs';
import type { PlacedObject, StairConfig, StairConstruction, StairShape } from '../model/types';
import { Icon } from './icons';
import { NumberField } from './NumberField';

const SHAPES: ReadonlyArray<{ value: StairShape; label: string; title: string }> = [
  { value: 'straight', label: 'Gerade', title: 'Gerade Treppe, auf Wunsch mit Zwischenpodest' },
  { value: 'l', label: 'L-Form', title: 'Viertelgewendelt: zwei Läufe im rechten Winkel mit Podest in der Ecke' },
  { value: 'u', label: 'U-Form', title: 'Halbgewendelt: zwei Läufe nebeneinander mit Podest dazwischen' },
];

const CONSTRUCTIONS: ReadonlyArray<{ value: StairConstruction; label: string; title: string }> = [
  { value: 'solid', label: 'Massiv', title: 'Massive Stufen bis zum Boden' },
  { value: 'open', label: 'Offen, Stahl', title: 'Schwebende Stufen auf einer Stahlwange, darunter bleibt Platz' },
  { value: 'storage', label: 'Abstellraum', title: 'Massiv, mit einer Tür zum Abstellraum unter der Treppe' },
];

const clampTo = (value: number, [min, max]: readonly [number, number]) => Math.min(Math.max(value, min), max);
const formatCm = (value: number) => `${String(Math.round(value * 10) / 10).replace('.', ',')} cm`;

/**
 * Dimensions of a stair made to measure: shape, turn, flight width, number of risers, tread depth, landing
 * position and size. Catalog stairs (except the spiral stair) get a button to make them adjustable.
 */
export function StairConfigEditor({ services, stairs }: { services: EditorServices; stairs: readonly PlacedObject[] }) {
  const ids = stairs.map((stair) => stair.id);
  const single = stairs.length === 1 ? stairs[0] : undefined;
  if (!single) return null;
  if (single.catalogId !== CUSTOM_STAIR_ID) {
    if (single.catalogId === 'stair-spiral') return null;
    return (
      <>
        <h3>Maße der Treppe</h3>
        <button onClick={() => makeStairsCustom(services, ids)} title="Breite, Stufen, Auftritt und Podest frei einstellen">
          <Icon name="sliders" />
          Maße einstellen (mit Podest)
        </button>
      </>
    );
  }
  const config = normalizeStairConfig(single.stair);
  const set = (values: Partial<StairConfig>) => setStairConfig(services, ids, values);
  const height = objectSize(single).height;
  const rise = height / config.risers;
  const stepLength = 2 * rise + config.tread;
  const size = objectSize(single);
  const comfortable = rise >= 15 && rise <= 20 && stepLength >= 59 && stepLength <= 65;
  return (
    <>
      <h3>Form und Maße</h3>
      <div className="segmented-grid stair-shapes" role="radiogroup" aria-label="Form der Treppe">
        {SHAPES.map((option) => (
          <button
            key={option.value}
            role="radio"
            aria-checked={config.shape === option.value}
            className={config.shape === option.value ? 'active' : undefined}
            onClick={() => set({ shape: option.value })}
            title={option.title}
          >
            {option.label}
          </button>
        ))}
      </div>
      {config.shape !== 'straight' && (
        <div className="button-pair">
          <button
            className={config.turn === 'left' ? 'active' : undefined}
            aria-pressed={config.turn === 'left'}
            onClick={() => set({ turn: 'left' })}
            title="Beim Hinaufgehen nach links abbiegen"
          >
            Nach links
          </button>
          <button
            className={config.turn === 'right' ? 'active' : undefined}
            aria-pressed={config.turn === 'right'}
            onClick={() => set({ turn: 'right' })}
            title="Beim Hinaufgehen nach rechts abbiegen"
          >
            Nach rechts
          </button>
        </div>
      )}
      <h3>Bauart</h3>
      <div className="segmented-grid stair-shapes" role="radiogroup" aria-label="Bauart der Treppe">
        {CONSTRUCTIONS.map((option) => {
          const active = (config.construction ?? 'solid') === option.value;
          return (
            <button
              key={option.value}
              role="radio"
              aria-checked={active}
              className={active ? 'active' : undefined}
              onClick={() => set({ construction: option.value })}
              title={option.title}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      <NumberField label="Laufbreite" value={config.width} unit="cm" onCommit={(width) => set({ width: clampTo(width, STAIR_LIMITS.width) })} />
      <NumberField label="Stufen (Steigungen)" value={config.risers} unit="" onCommit={(risers) => set({ risers: Math.round(clampTo(risers, STAIR_LIMITS.risers)) })} />
      <NumberField label="Auftritt" value={config.tread} unit="cm" onCommit={(tread) => set({ tread: clampTo(tread, STAIR_LIMITS.tread) })} />
      <NumberField
        label={config.shape === 'straight' ? 'Podest nach Stufe (0 = ohne)' : 'Podest nach Stufe'}
        value={config.landingAfter}
        unit=""
        onCommit={(landingAfter) => set({ landingAfter: Math.round(landingAfter) })}
      />
      {(config.shape === 'u' || (config.shape === 'straight' && config.landingAfter > 0)) && (
        <NumberField
          label={config.shape === 'u' ? 'Podesttiefe' : 'Podestlänge'}
          value={config.landingDepth}
          unit="cm"
          onCommit={(landingDepth) => set({ landingDepth: clampTo(landingDepth, STAIR_LIMITS.landingDepth) })}
        />
      )}
      {config.shape === 'u' && (
        <NumberField label="Abstand der Läufe (Treppenauge)" value={config.gap} unit="cm" onCommit={(gap) => set({ gap: clampTo(gap, STAIR_LIMITS.gap) })} />
      )}
      <dl className="facts">
        <dt>Grundfläche</dt>
        <dd>
          {Math.round(size.width)} × {Math.round(size.depth)} cm
        </dd>
        <dt>Stufenhöhe</dt>
        <dd>{formatCm(rise)}</dd>
        <dt>Schrittmaß (2 × Höhe + Auftritt)</dt>
        <dd>{formatCm(stepLength)}</dd>
      </dl>
      <p className="note">
        {comfortable
          ? 'Bequem begehbar: Stufenhöhe 15–20 cm und Schrittmaß 59–65 cm.'
          : 'Tipp: Bequem sind Stufenhöhen von 15–20 cm und ein Schrittmaß von 59–65 cm. Ändere dafür die Zahl der Stufen oder den Auftritt.'}{' '}
        Das Podest zählt als eine Stufe. Die Höhe folgt der Geschosshöhe.
        {config.construction === 'open' && ' Unter der offenen Treppe ist Platz für Regale oder einen Abstellbereich; beim Begehen kannst du darunter gehen, wo es hoch genug ist.'}
        {config.construction === 'storage' && ' Die Tür zum Abstellraum sitzt seitlich am ersten Lauf, wo die Stufen hoch genug sind. Spiegeln setzt sie auf die andere Seite.'}
      </p>
    </>
  );
}
