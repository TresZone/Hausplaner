import { type EditorServices, setStairRailing } from '../editor2d/actions';
import { isPlatform, railingStyle } from '../model/platforms';
import { STAIR_RAILING_STYLES, type PlacedObject, type StairRailingStyle } from '../model/types';

/** Names and short descriptions of the railing styles, in the order of the picker. */
export const STAIR_RAILING_OPTIONS: Readonly<Record<StairRailingStyle, { name: string; description: string }>> = {
  none: { name: 'Ohne', description: 'Kein Geländer an der Treppe (oben um die Öffnung bleibt ein schlichtes Stahlgeländer)' },
  bars: { name: 'Holz', description: 'Holzstäbe: Holz-Handlauf mit weißen Stäben, klassisch' },
  steel: { name: 'Stahl', description: 'Schlanke senkrechte Stäbe aus Stahl in Anthrazit, modern' },
  rods: { name: 'Edelstahl', description: 'Edelstahl-Pfosten mit Handlauf und waagrechten Stangen (Reling)' },
  glass: { name: 'Glas', description: 'Glasscheiben mit Edelstahl-Handlauf, modern und offen' },
};

/** Height of the line along the step edges in the preview, `offset` above it (SVG units, y down). */
const previewLine = (x: number, offset: number) => 42 - (4 / 7) * (x - 2) - offset;
const previewPath = (x0: number, x1: number, offset: number) =>
  `M${x0} ${previewLine(x0, offset).toFixed(1)} L${x1} ${previewLine(x1, offset).toFixed(1)}`;

/** Small side view of a stair with each railing style (drawn here, no image files). */
function RailingPreview({ style }: { style: StairRailingStyle }) {
  const stroke = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  // Six steps rising to the right; the railing runs parallel above the step edges
  const steps = 'M2 42h7v-4h7v-4h7v-4h7v-4h7v-4h7';
  const treads = [5.5, 12.5, 19.5, 26.5, 33.5, 40.5];
  return (
    <svg viewBox="0 0 48 44" width="34" height="31" aria-hidden="true">
      <path d={steps} {...stroke} strokeWidth={1.4} />
      {style === 'none' && <path d={previewPath(4, 44, 15)} {...stroke} strokeWidth={0.8} strokeDasharray="2 2.5" opacity={0.5} />}
      {style === 'bars' && (
        <>
          {treads.map((x, k) => (
            <path key={x} d={`M${x} ${42 - 4 * k}V${previewLine(x, 15).toFixed(1)}`} {...stroke} strokeWidth={0.9} />
          ))}
          <path d={previewPath(4, 44, 15)} {...stroke} strokeWidth={2.6} />
        </>
      )}
      {style === 'steel' && (
        <>
          {[5.5, 9, 12.5, 16, 19.5, 23, 26.5, 30, 33.5, 37, 40.5].map((x) => (
            <path key={x} d={`M${x} ${previewLine(x, 3).toFixed(1)}V${previewLine(x, 15).toFixed(1)}`} {...stroke} strokeWidth={0.9} />
          ))}
          <path d={`${previewPath(5.5, 40.5, 3)} ${previewPath(4, 44, 15)}`} {...stroke} strokeWidth={1.4} />
        </>
      )}
      {style === 'rods' && (
        <>
          <path d={`${previewPath(5.5, 40.5, 5)} ${previewPath(5.5, 40.5, 10)}`} {...stroke} strokeWidth={0.8} />
          {[0, 3, 5].map((k) => (
            <path key={k} d={`M${treads[k]} ${42 - 4 * k}V${previewLine(treads[k] ?? 0, 15).toFixed(1)}`} {...stroke} strokeWidth={1.4} />
          ))}
          <path d={previewPath(4, 44, 15)} {...stroke} strokeWidth={1.8} />
        </>
      )}
      {style === 'glass' && (
        <>
          <path
            d={`${previewPath(5, 42, 2)} L42 ${previewLine(42, 13).toFixed(1)} L5 ${previewLine(5, 13).toFixed(1)} Z`}
            fill="currentColor"
            opacity={0.22}
            stroke="currentColor"
            strokeWidth={0.6}
          />
          <path d={previewPath(4, 44, 15)} {...stroke} strokeWidth={1.6} />
        </>
      )}
    </svg>
  );
}

/** Railing of the selected stairs, balconies or voids: the 3D view shows it on the free sides. */
export function StairRailingPicker({ services, stairs }: { services: EditorServices; stairs: readonly PlacedObject[] }) {
  const ids = stairs.map((stair) => stair.id);
  const styles = new Set(stairs.map(railingStyle));
  const platforms = stairs.every(isPlatform);
  const current = styles.size === 1 ? [...styles][0] : undefined;
  return (
    <>
      <h3>Geländer</h3>
      <div className="door-styles railing-styles" role="radiogroup" aria-label={platforms ? 'Geländer' : 'Geländer der Treppe'}>
        {STAIR_RAILING_STYLES.map((style) => {
          const active = current === style;
          const option = STAIR_RAILING_OPTIONS[style];
          return (
            <button
              key={style}
              role="radio"
              aria-checked={active}
              className={`door-style${active ? ' active' : ''}`}
              onClick={() => setStairRailing(services, ids, style)}
              title={platforms && style === 'none' ? 'Kein Geländer' : option.description}
            >
              <RailingPreview style={style} />
              <span>{option.name}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
