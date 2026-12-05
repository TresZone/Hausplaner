import { useState } from 'react';
import { type EditorServices, rotateView, rotateWholePlan } from '../editor2d/actions';
import { useStore } from '../utils/store';
import { Icon } from './icons';

const formatDegrees = (value: number) => `${String(Math.round(value * 10) / 10).replace('.', ',')}°`;

/**
 * Turning the plan (format 7): the whole house with every floor, the roof and the garden turns in the model,
 * for example to fit it onto the plot. Turning the view only shows the plan from another side.
 */
export function PlanOrientation({ services }: { services: EditorServices }) {
  const rotation = useStore(services.editor, (s) => s.view.rotation ?? 0);
  const [angle, setAngle] = useState('');
  const turnBy = () => {
    const value = Number(angle.replace(',', '.'));
    if (Number.isFinite(value) && value !== 0) rotateWholePlan(services, value);
    setAngle('');
  };
  return (
    <>
      <h3>Ausrichtung</h3>
      <p className="note">
        <b>Grundriss drehen</b> dreht das ganze Haus mit allen Geschossen, Möbeln, Dach und Garten, zum Beispiel
        passend zum Grundstück. Das Grundstück bleibt liegen.
      </p>
      <div className="button-pair">
        <button onClick={() => rotateWholePlan(services, -90)} title="Ganzen Grundriss um 90° gegen den Uhrzeigersinn drehen">
          <Icon name="rotateLeft" />
          90°
        </button>
        <button onClick={() => rotateWholePlan(services, 90)} title="Ganzen Grundriss um 90° im Uhrzeigersinn drehen">
          <Icon name="rotateRight" />
          90°
        </button>
      </div>
      <label className="field" title="Winkel im Uhrzeigersinn, negative Werte drehen gegen den Uhrzeigersinn">
        <span>Um Winkel drehen</span>
        <span className="field-input">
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
      </label>
      <button onClick={turnBy} disabled={angle.trim() === ''} title="Grundriss um den eingegebenen Winkel drehen">
        <Icon name="rotateRight" />
        Grundriss drehen
      </button>
      <p className="note">
        <b>Ansicht drehen</b> ändert nur, wie der Plan auf dem Bildschirm liegt (jetzt {formatDegrees(rotation)}).
      </p>
      <div className="button-row">
        <button onClick={() => rotateView(services, -90)} title="Ansicht um 90° gegen den Uhrzeigersinn drehen">
          <Icon name="rotateLeft" />
          Ansicht
        </button>
        <button onClick={() => rotateView(services, 90)} title="Ansicht um 90° im Uhrzeigersinn drehen">
          <Icon name="rotateRight" />
          Ansicht
        </button>
        <button onClick={() => rotateView(services, null)} disabled={rotation === 0} title="Ansicht wieder gerade stellen">
          <Icon name="compass" />
          Gerade
        </button>
      </div>
    </>
  );
}
