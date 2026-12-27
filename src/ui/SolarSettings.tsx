import { type EditorServices, setRoof } from '../editor2d/actions';
import type { RoofSite } from '../model/buildingParts';
import { northRotation } from '../model/parcels';
import { useState } from 'react';
import { MODULE_TYPES, RACK_TILT, autoSolar, compassName, roofFaces, solarLayout } from '../model/solar';
import type { Floor, Roof, RoofFaceId, RoofSolar, SolarMount } from '../model/types';
import { useStore } from '../utils/store';
import { Icon } from './icons';
import { Heading, More } from './Info';
import { NumberField } from './NumberField';
import { SolarYieldDetails, percent, roundKwh } from './SolarYieldDetails';
import { useRoofYield } from './useRoofYield';

const kwpFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 2 });

const MOUNTS: ReadonlyArray<{ id: SolarMount; label: string; title: string }> = [
  { id: 'flat', label: 'Liegend', title: 'Flach auf dem Dach: am wenigsten Aufbau, etwas weniger Ertrag' },
  { id: 'south', label: 'Süd', title: `Nach Süden aufgeständert (${RACK_TILT.south}°), Reihen mit Abstand gegen Schatten` },
  { id: 'eastWest', label: 'Ost-West', title: `Paarweise nach Osten und Westen (${RACK_TILT.eastWest}°), passt mehr Module aufs Dach` },
];

/** "Automatisch belegen": the layout that brings the most, with a message what was left free and why. */
export function applyAutoSolar(
  services: EditorServices,
  floor: Floor,
  roof: Roof,
  north: number,
  site?: RoofSite | null,
  set: (roof: Roof) => void = (next) => setRoof(services, next),
): void {
  const result = autoSolar(floor, roof, north, undefined, site);
  if (!result) return;
  set({ ...roof, solar: result.solar });
  const layout = solarLayout(floor, { ...roof, solar: result.solar }, north, site);
  const free = result.skipped.map((face) => `${face.name} (nur ${percent(face.share)})`).join(', ');
  services.editor.notify(
    `${layout.count} Module, ${kwpFormat.format(layout.kwp)} kWp${free ? `. Frei gelassen: ${free}` : ''}`,
  );
}

/**
 * Solar modules on a roof (format 10): which faces are covered, module type, upright or lying, distance to the
 * edges, and what it brings (modules, kWp, yearly yield from the path of the sun with the shade around the roof). By default the roof of the top
 * floor; `roofSite` and `onSet` point it at the roof of a single-storey part (format 15).
 */
export function SolarSettings({
  services,
  floor,
  roof,
  roofSite,
  onSet,
}: {
  services: EditorServices;
  floor: Floor;
  roof: Roof;
  roofSite?: RoofSite | null;
  onSet?: (roof: Roof) => void;
}) {
  const project = useStore(services.project, (s) => s.project);
  const north = northRotation(project.site);
  const { result, current } = useRoofYield(project, floor, roof, roofSite);
  const solar = roof.solar;
  const set = onSet ?? ((next: Roof) => setRoof(services, next));
  const update = (values: Partial<RoofSolar>) => solar && set({ ...roof, solar: { ...solar, ...values } });
  const [customOpen, setCustomOpen] = useState(false);
  const auto = () => applyAutoSolar(services, floor, roof, north ?? 0, roofSite, set);

  if (!solar) {
    return (
      <>
        <Heading
          title="Solar"
          info="Belegt das Dach so, dass es am meisten bringt: Dachflächen nach Süden, Osten und Westen, hochkant oder quer, auf dem Flachdach aufgeständert. Danach kannst du alles ändern."
        />
        <button className="solar-auto" onClick={auto}>
          <Icon name="sparkle" />
          Automatisch belegen
        </button>
      </>
    );
  }

  const layout = solarLayout(floor, roof, north ?? 0, roofSite);
  const lost = result && result.openKwh > 0 ? 1 - result.kwh / result.openKwh : 0;
  const faces = roofFaces(floor, roof, roofSite);
  const presetId = MODULE_TYPES.find((type) => type.module.length === solar.module.length && type.module.width === solar.module.width && type.module.watts === solar.module.watts)?.id;
  const typeId = customOpen || !presetId ? 'custom' : presetId;
  const flat = faces.every((face) => face.tilt === 0);
  const mount = solar.mount ?? 'flat';
  const toggleFace = (id: RoofFaceId) => {
    const next = solar.faces.includes(id) ? solar.faces.filter((face) => face !== id) : [...solar.faces, id];
    if (next.length === 0) {
      const { solar: _removed, ...rest } = roof;
      set(rest);
    } else update({ faces: next });
  };
  return (
    <>
      <Heading
        title="Solar"
        info={`Die Sonne läuft für jeden Monat über dein Grundstück, mit dem typischen Wetter in Hessen. Schatten kommt von Nachbarhäusern, Bäumen und Hecken im Garten und vom eigenen Haus, so wie sie im Plan stehen; Laubbäume sind im Winter halb durchlässig. Berge und Wald rundherum kennt der Plan nicht. In echten Jahren schwankt der Ertrag um etwa 10 %, und Schatten auf einem Teil eines Moduls kann mehr kosten als hier gerechnet.${north === null ? ' Ohne geladenes Grundstück gilt: oben im Plan ist Norden.' : ''}`}
      />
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
      <button className="solar-auto" onClick={auto} title="Dachflächen, Ausrichtung und Aufbau so wählen, dass es am meisten bringt">
        <Icon name="sparkle" />
        Automatisch belegen
      </button>
      {flat && (
        <div className="segmented settings-choice solar-mounts" role="radiogroup" aria-label="Aufbau auf dem Flachdach">
          {MOUNTS.map((option) => (
            <button
              key={option.id}
              role="radio"
              aria-checked={mount === option.id}
              className={mount === option.id ? 'active' : undefined}
              onClick={() => update({ mount: option.id })}
              title={option.title}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
      <dl className="facts">
        <dt>Module</dt>
        <dd>{layout.count}</dd>
        <dt>Leistung</dt>
        <dd>{kwpFormat.format(layout.kwp)} kWp</dd>
        <dt>Ertrag</dt>
        <dd aria-live="polite">{result ? `ca. ${roundKwh(result.kwh)} kWh im Jahr` : layout.count > 0 ? 'wird berechnet …' : '0 kWh'}</dd>
        {result && layout.count > 0 && (
          <>
            <dt>Schatten</dt>
            <dd>{lost < 0.005 ? 'fast keiner' : `−${percent(lost)}`}</dd>
          </>
        )}
      </dl>
      <More label="Modul und Aufbau" hint={`${solar.module.watts} Wp`}>
        <label className="field stacked">
          <span>Modul</span>
          <select
            value={typeId}
            onChange={(event) => {
              const type = MODULE_TYPES.find((item) => item.id === event.target.value);
              setCustomOpen(!type);
              if (type) update({ module: type.module });
            }}
          >
            {MODULE_TYPES.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
            <option value="custom">Eigenes Modul …</option>
          </select>
        </label>
        {typeId === 'custom' && (
          <div className="solar-custom">
            <NumberField label="Länge" value={solar.module.length} unit="cm" min={50} onCommit={(length) => update({ module: { ...solar.module, length: Math.min(length, 300) } })} />
            <NumberField label="Breite" value={solar.module.width} unit="cm" min={50} onCommit={(width) => update({ module: { ...solar.module, width: Math.min(width, 200) } })} />
            <NumberField label="Leistung" value={solar.module.watts} unit="Wp" min={10} onCommit={(watts) => update({ module: { ...solar.module, watts: Math.min(watts, 1000) } })} />
          </div>
        )}
        <div className="button-pair">
          <button className={solar.portrait ? 'active' : undefined} aria-pressed={solar.portrait} onClick={() => update({ portrait: true })}>
            Hochkant
          </button>
          <button className={!solar.portrait ? 'active' : undefined} aria-pressed={!solar.portrait} onClick={() => update({ portrait: false })}>
            Quer
          </button>
        </div>
        <NumberField label="Abstand zum Rand" value={solar.margin} unit="cm" onCommit={(margin) => update({ margin: Math.min(margin, 200) })} />
          {flat && mount !== 'flat' && (
            <p className="note">
              Aufgeständert mit {RACK_TILT[mount]}°{mount === 'south' ? ', Reihen mit Abstand gegen Schatten' : ', paarweise Rücken an Rücken'}
            </p>
          )}
      </More>
      {result && layout.count > 0 && (
        <More label="Ertrag im Detail" hint="Schatten, Monate, Module">
          <div className={current ? undefined : 'solar-stale'}>
            <SolarYieldDetails result={result} north={north ?? 0} />
          </div>
        </More>
      )}
      <button
        className="danger"
        onClick={() => {
          const { solar: _removed, ...rest } = roof;
          set(rest);
        }}
      >
        <Icon name="trash" />
        Module entfernen
      </button>
    </>
  );
}
