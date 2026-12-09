import { type EditorServices, setRoof } from '../editor2d/actions';
import { northRotation } from '../model/parcels';
import { DEFAULT_SOLAR, MODULE_TYPES, compassName, goodFaces, roofFaces, solarLayout } from '../model/solar';
import type { Floor, Roof, RoofFaceId, RoofSolar } from '../model/types';
import { useStore } from '../utils/store';
import { Icon } from './icons';
import { NumberField } from './NumberField';

const kwhFormat = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const kwpFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 2 });

/**
 * Solar modules on the roof of the top floor (format 10): which faces are covered, module type, upright or
 * lying, distance to the edges, and what it brings (modules, kWp, yearly yield estimated for Hessen).
 */
export function SolarSettings({ services, floor, roof }: { services: EditorServices; floor: Floor; roof: Roof }) {
  const site = useStore(services.project, (s) => s.project.site);
  const north = northRotation(site);
  const solar = roof.solar;
  const update = (values: Partial<RoofSolar>) => solar && setRoof(services, { ...roof, solar: { ...solar, ...values } });

  if (!solar) {
    return (
      <>
        <h3>Solar</h3>
        <p className="note">Belegt das Dach mit Solarmodulen und schätzt Leistung und Ertrag nach Ausrichtung und Neigung.</p>
        <button onClick={() => setRoof(services, { ...roof, solar: { ...DEFAULT_SOLAR, faces: goodFaces(floor, roof, north ?? 0) } })}>
          <Icon name="sun" />
          Module aufs Dach
        </button>
      </>
    );
  }

  const layout = solarLayout(floor, roof, north ?? 0);
  const faces = roofFaces(floor, roof);
  const typeId = MODULE_TYPES.find((type) => type.module.length === solar.module.length && type.module.width === solar.module.width && type.module.watts === solar.module.watts)?.id ?? 'custom';
  const toggleFace = (id: RoofFaceId) => {
    const next = solar.faces.includes(id) ? solar.faces.filter((face) => face !== id) : [...solar.faces, id];
    if (next.length === 0) {
      const { solar: _removed, ...rest } = roof;
      setRoof(services, rest);
    } else update({ faces: next });
  };
  return (
    <>
      <h3>Solar</h3>
      <div className="solar-faces" role="group" aria-label="Dachflächen mit Modulen">
        {faces.map((face) => {
          const on = solar.faces.includes(face.id);
          const placed = layout.faces.find((item) => item.face.id === face.id);
          const name = face.tilt === 0 ? 'Flachdach' : `${compassName(placed?.azimuth ?? 0)}seite`;
          return (
            <button key={face.id} className={on ? 'active' : undefined} aria-pressed={on} onClick={() => toggleFace(face.id)}>
              {face.tilt === 0 ? name : on && placed ? `${name} · ${placed.modules.length}` : name}
            </button>
          );
        })}
      </div>
      <label className="field">
        <span>Modul</span>
        <select
          value={typeId}
          onChange={(event) => {
            const type = MODULE_TYPES.find((item) => item.id === event.target.value);
            if (type) update({ module: type.module });
          }}
        >
          {MODULE_TYPES.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
          {typeId === 'custom' && <option value="custom">Eigenes Modul</option>}
        </select>
      </label>
      <div className="button-pair">
        <button className={solar.portrait ? 'active' : undefined} aria-pressed={solar.portrait} onClick={() => update({ portrait: true })}>
          Hochkant
        </button>
        <button className={!solar.portrait ? 'active' : undefined} aria-pressed={!solar.portrait} onClick={() => update({ portrait: false })}>
          Quer
        </button>
      </div>
      <NumberField label="Abstand zum Rand" value={solar.margin} unit="cm" onCommit={(margin) => update({ margin: Math.min(margin, 200) })} />
      <dl className="facts">
        <dt>Module</dt>
        <dd>{layout.count}</dd>
        <dt>Leistung</dt>
        <dd>{kwpFormat.format(layout.kwp)} kWp</dd>
        <dt>Ertrag</dt>
        <dd>ca. {kwhFormat.format(Math.round(layout.yearlyKwh / 10) * 10)} kWh im Jahr</dd>
      </dl>
      <p className="note">
        Schätzung für Hessen nach Ausrichtung und Neigung, ohne Schatten von Bäumen, Gauben oder Nachbarhäusern.{' '}
        {north === null ? 'Ohne geladenes Grundstück gilt: oben im Plan ist Norden.' : 'Die Nordrichtung kommt vom Grundstück.'}
      </p>
      <button
        className="danger"
        onClick={() => {
          const { solar: _removed, ...rest } = roof;
          setRoof(services, rest);
        }}
      >
        <Icon name="trash" />
        Module entfernen
      </button>
    </>
  );
}
