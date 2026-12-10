import { useState } from 'react';
import { type EditorServices, rotateWholePlan } from '../editor2d/actions';
import { Icon } from './icons';
import { InfoNote } from './PanelGroup';

/**
 * "Grundriss drehen" (format 7): the whole house with every floor, the roof and the garden turns in the model,
 * for example to fit it onto the plot. Turning only the view is done at the compass in the plan.
 */
export function PlanOrientation({ services }: { services: EditorServices }) {
  const [angle, setAngle] = useState('');
  const turnBy = () => {
    const value = Number(angle.replace(',', '.'));
    if (Number.isFinite(value) && value !== 0) rotateWholePlan(services, value);
    setAngle('');
  };
  return (
    <div className="plan-orientation">
      <h4>Grundriss drehen</h4>
      <div className="plan-turn">
        <button onClick={() => rotateWholePlan(services, -90)} title="Ganzen Grundriss um 90° gegen den Uhrzeigersinn drehen" aria-label="Grundriss 90° nach links drehen">
          <Icon name="rotateLeft" />
          90°
        </button>
        <button onClick={() => rotateWholePlan(services, 90)} title="Ganzen Grundriss um 90° im Uhrzeigersinn drehen" aria-label="Grundriss 90° nach rechts drehen">
          <Icon name="rotateRight" />
          90°
        </button>
        <span className="field-input plan-turn-angle" title="Winkel im Uhrzeigersinn, negative Werte drehen gegen den Uhrzeigersinn">
          <input
            value={angle}
            inputMode="decimal"
            placeholder="z. B. 12,5"
            onChange={(e) => setAngle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') turnBy();
              if (e.key === 'Escape') setAngle('');
            }}
            aria-label="Grundriss um diesen Winkel im Uhrzeigersinn drehen"
          />
          <em>°</em>
        </span>
        <button onClick={turnBy} disabled={angle.trim() === ''} title="Grundriss um den eingegebenen Winkel drehen" aria-label="Grundriss um den Winkel drehen">
          <Icon name="check" />
        </button>
      </div>
      <InfoNote label="Grundriss oder Ansicht drehen?">
        „Grundriss drehen“ dreht das ganze Haus mit allen Geschossen, Möbeln, Dach und Garten, zum Beispiel passend zum Grundstück.
        Das Grundstück bleibt liegen. Nur die Ansicht drehst du am Kompass im Plan: ziehen dreht, ein Klick stellt sie wieder
        gerade.
      </InfoNote>
    </div>
  );
}
