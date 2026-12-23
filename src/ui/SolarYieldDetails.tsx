import { useState, type PointerEvent } from 'react';
import type { SolarYield } from '../model/solarYield';

const kwhFormat = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
/** Rounded, because the weather of a year is never exactly the typical one. */
export const roundKwh = (kwh: number): string => {
  const step = kwh >= 1000 ? 10 : kwh >= 100 ? 5 : 1;
  return kwhFormat.format(Math.round(kwh / step) * step);
};
export const percent = (share: number): string => (share > 0 && share < 0.01 ? 'unter 1 %' : `${Math.round(share * 100)} %`);

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
/** Causes of shade listed by name; the others are summed up. */
const MAX_CAUSES = 3;

/** What the modules of a roof bring month by month, what shades them and which modules bring how much. */
export function SolarYieldDetails({ result, north }: { result: SolarYield; north: number }) {
  return (
    <div className="solar-yield">
      <ShadeCauses result={result} />
      <MonthChart months={result.months} />
      <ModuleMap result={result} north={north} />
    </div>
  );
}

function ShadeCauses({ result }: { result: SolarYield }) {
  const { losses, openKwh } = result;
  // Below half a percent the shade is not worth a line
  const causes = losses.filter((loss) => loss.kwh / openKwh >= 0.005);
  if (causes.length === 0) return <p className="note">Kaum Schatten: Bäume, Nachbarhäuser und das eigene Haus nehmen fast nichts weg.</p>;
  const rest = causes.slice(MAX_CAUSES).reduce((sum, loss) => sum + loss.kwh, 0);
  return (
    <>
      <h4>Schatten kostet im Jahr</h4>
      <ul className="solar-causes">
        {causes.slice(0, MAX_CAUSES).map((loss) => (
          <li key={loss.name}>
            <span>{loss.name}</span>
            <span>{roundKwh(loss.kwh)} kWh</span>
          </li>
        ))}
        {rest > 0 && (
          <li>
            <span>Weitere</span>
            <span>{roundKwh(rest)} kWh</span>
          </li>
        )}
      </ul>
    </>
  );
}

/** Twelve bars; pointing at one (or tapping it) shows its month and value above the chart. */
function MonthChart({ months }: { months: readonly number[] }) {
  const [active, setActive] = useState<number | null>(null);
  const most = Math.max(...months, 1);
  const shown = active ?? months.indexOf(Math.max(...months));
  const pick = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setActive(Math.min(11, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * 12))));
  };
  return (
    <figure className="solar-months">
      <figcaption>
        <strong>Ertrag je Monat</strong>
        <span>
          {active === null && 'am meisten im '}
          {MONTHS[shown]}: {roundKwh(months[shown]!)} kWh
        </span>
      </figcaption>
      <div className="solar-bars" aria-hidden="true" onPointerMove={pick} onPointerDown={pick} onPointerLeave={(event) => event.pointerType === 'mouse' && setActive(null)}>
        {months.map((kwh, index) => (
          <div key={MONTHS[index]} className={active === null || active === index ? undefined : 'dimmed'}>
            <span style={{ height: `${(kwh / most) * 100}%` }} />
            <small>{MONTHS[index]![0]}</small>
          </div>
        ))}
      </div>
      <table className="visually-hidden">
        <caption>Ertrag je Monat in kWh</caption>
        <tbody>
          {months.map((kwh, index) => (
            <tr key={MONTHS[index]}>
              <th scope="row">{MONTHS[index]}</th>
              <td>{roundKwh(kwh)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** The modules from above as in the plan, the stronger the color the more they bring. */
function ModuleMap({ result, north }: { result: SolarYield; north: number }) {
  const [active, setActive] = useState<number | null>(null);
  const shapes = result.modules.map(({ plane, kwh }) => {
    const { center, along, up } = plane;
    const corner = (a: number, u: number) => ({
      x: center.x + along.x * a * (plane.sizeAlong / 2) + up.x * u * (plane.sizeUp / 2),
      y: center.y + along.y * a * (plane.sizeAlong / 2) + up.y * u * (plane.sizeUp / 2),
    });
    return { kwh, points: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)] };
  });
  const all = shapes.flatMap((shape) => shape.points);
  if (all.length === 0) return null;
  const minX = Math.min(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y));
  const width = Math.max(...all.map((p) => p.x)) - minX;
  const height = Math.max(...all.map((p) => p.y)) - minY;
  const best = Math.max(...shapes.map((shape) => shape.kwh));
  const least = Math.min(...shapes.map((shape) => shape.kwh));
  // At least 30 % between the ends of the scale, so small differences do not look large
  const low = Math.min(least, best * 0.7);
  const chosen = active === null ? undefined : shapes[active];
  const pad = Math.max(width, height) * 0.02;
  return (
    <figure className="solar-map">
      <figcaption>
        <strong>Ertrag je Modul</strong>
        <span>{chosen ? `Dieses Modul: ${roundKwh(chosen.kwh)} kWh` : best - least < 1 ? `je ${roundKwh(best)} kWh` : `${roundKwh(least)} bis ${roundKwh(best)} kWh`}</span>
      </figcaption>
      <div className="solar-map-area">
        <svg
          viewBox={`${minX - pad} ${minY - pad} ${width + 2 * pad} ${height + 2 * pad}`}
          role="img"
          aria-label={`Dach von oben mit ${shapes.length} Modulen, ${roundKwh(least)} bis ${roundKwh(best)} kWh je Modul`}
          onPointerLeave={(event) => event.pointerType === 'mouse' && setActive(null)}
        >
          {shapes.map((shape, index) => (
            <polygon
              key={index}
              points={shape.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
              style={{ fill: `color-mix(in srgb, var(--accent) ${Math.round(12 + (88 * (shape.kwh - low)) / Math.max(best - low, 1e-6))}%, var(--surface-2))` }}
              className={active === index ? 'active' : undefined}
              onPointerEnter={() => setActive(index)}
              onPointerDown={() => setActive(index)}
            />
          ))}
        </svg>
        <span className="solar-north" title="Norden" style={{ transform: `rotate(${north}deg)` }}>
          <span style={{ transform: `rotate(${-north}deg)` }}>N</span>
        </span>
      </div>
      <div className="solar-scale" aria-hidden="true">
        <span>wenig</span>
        <i />
        <span>viel</span>
      </div>
    </figure>
  );
}
