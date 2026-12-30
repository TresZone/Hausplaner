import { useEffect, useState } from 'react';
import { AWNING_CASE, DEFAULT_HOUSE_NUMBER, HOUSE_NUMBER_ID, houseNumberText } from '../catalog/items/exterior';
import { objectSize } from '../catalog/placement';
import { type EditorServices, setObjectLabel, setObjectProperties } from '../editor2d/actions';
import { fitEntranceSteps, houseAboveGround, setHouseAboveGround } from '../editor2d/plotActions';
import type { PlacedObject } from '../model/types';
import { useStore } from '../utils/store';
import { Icon } from './icons';
import { Info, SwitchRow } from './Info';

/** Extra fields of things around the house (format 23): the digits of the house number, steps and awning. */
export function ExteriorFields({ services, objects }: { services: EditorServices; objects: readonly PlacedObject[] }) {
  const all = (id: string) => objects.every((object) => object.catalogId === id);
  if (all(HOUSE_NUMBER_ID)) return <HouseNumberField services={services} objects={objects} />;
  if (all('entrance-steps')) return <EntranceStepsFields services={services} objects={objects} />;
  if (all('awning')) return <AwningSwitch services={services} objects={objects} />;
  return null;
}

function HouseNumberField({ services, objects }: { services: EditorServices; objects: readonly PlacedObject[] }) {
  const ids = objects.map((object) => object.id);
  const stored = objects.every((object) => object.label === objects[0]!.label) ? houseNumberText(objects[0]!.label) : '';
  const [text, setText] = useState(stored);
  useEffect(() => setText(stored), [stored]);
  return (
    <label className="field">
      <span>Nummer</span>
      <span className="field-input wide">
        <input
          className="text"
          value={text}
          maxLength={6}
          placeholder={DEFAULT_HOUSE_NUMBER}
          onChange={(event) => setText(event.target.value)}
          onBlur={() => {
            setObjectLabel(services, ids, houseNumberText(text));
            setText(houseNumberText(text));
          }}
          onKeyDown={(event) => event.key === 'Enter' && (event.target as HTMLInputElement).blur()}
          aria-label="Hausnummer, zum Beispiel 12a"
        />
      </span>
    </label>
  );
}

/** Steps lead from the ground up to the door: as high as the ground floor lies above the ground. */
function EntranceStepsFields({ services, objects }: { services: EditorServices; objects: readonly PlacedObject[] }) {
  // Follows changes of the terrain
  useStore(services.project, (s) => s.project.site.terrain);
  const above = houseAboveGround(services);
  const height = Math.round(objectSize(objects[0]!).height);
  if (above !== null && above < 5) {
    return (
      <div className="notice-block">
        <p className="note">Haus und Gelände liegen gleich hoch, die Stufen sind deshalb unter der Erde.</p>
        <button className="wide-action" onClick={() => setHouseAboveGround(services, height)}>
          <Icon name="terrain" />
          Haus {height} cm höher setzen
        </button>
      </div>
    );
  }
  return (
    <div className="heading-row">
      <button className="wide-action" onClick={() => fitEntranceSteps(services, objects.map((object) => object.id))}>
        <Icon name="terrain" />
        An das Gelände anpassen
      </button>
      <Info label="Eingangsstufen">
        Die oberste Fläche liegt auf Höhe des Fußbodens. Die Stufen reichen bis zum Gelände davor, höchstens 18 cm je Stufe. Wie hoch das Haus steht,
        stellst du bei „Gelände“ ein („Fußboden über Gelände“).
      </Info>
    </div>
  );
}

function AwningSwitch({ services, objects }: { services: EditorServices; objects: readonly PlacedObject[] }) {
  const ids = objects.map((object) => object.id);
  const out = objects.every((object) => objectSize(object).depth > AWNING_CASE + 20);
  return (
    <SwitchRow
      title="Ausgefahren"
      on={out}
      onChange={(on) => setObjectProperties(services, ids, { depth: on ? 250 : AWNING_CASE })}
      info="Wie weit die Markise reicht, stellst du mit „Tiefe“ ein. Eingefahren bleibt nur der Kasten an der Wand."
    />
  );
}
