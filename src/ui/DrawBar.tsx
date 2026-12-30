import { useState } from 'react';
import { formatMeters } from '../utils/format';
import { parseNumber } from '../utils/format';
import { useStore } from '../utils/store';
import { autoPlaceTheHouse, setHouseEdit } from '../editor2d/plotActions';
import { lineItem } from '../catalog/items/exterior';
import { useServices } from './AppContext';
import { Icon } from './icons';

/**
 * Shown while drawing walls: current length, a field to type an exact length
 * (handy on phones without keyboard shortcuts) and a "Fertig" button.
 */
export function DrawBar() {
  const services = useServices();
  const { editor } = services;
  const active = useStore(editor, (s) => s.chainActive && s.tool === 'wall');
  const draft = useStore(editor, (s) => s.draft);
  const siteCorners = useStore(editor, (s) => (s.tool === 'site' ? s.siteDraftPoints : 0));
  const hedge = useStore(editor, (s) => s.siteKind === 'hedge');
  const line = useStore(editor, (s) => lineItem(s.lineItemId).name);
  const houseEdit = useStore(editor, (s) => s.houseEdit);
  const [text, setText] = useState('');
  if (houseEdit) {
    return (
      <div className="drawbar" role="group" aria-label="Haus platzieren">
        <span className="drawbar-length">Haus ziehen · Griff dreht</span>
        <button onClick={() => autoPlaceTheHouse(services)} title="Haus parallel zur Grundstücksgrenze drehen und in die Mitte setzen">
          Automatisch
        </button>
        <button className="primary" onClick={() => setHouseEdit(services, false)} title="Haus platzieren beenden (Enter oder Esc)">
          Fertig
        </button>
      </div>
    );
  }
  if (siteCorners > 0) {
    const what = hedge ? line : 'Fläche';
    return (
      <div className="drawbar" role="group" aria-label={`${what} zeichnen`}>
        <span className="drawbar-length">
          {siteCorners} {hedge ? (siteCorners === 1 ? 'Punkt' : 'Punkte') : siteCorners === 1 ? 'Ecke' : 'Ecken'}
        </span>
        <button onClick={() => editor.request({ type: 'cancelSiteArea' })} title={`${what} verwerfen (Esc)`}>
          Abbrechen
        </button>
        <button
          className="primary"
          disabled={siteCorners < (hedge ? 2 : 3)}
          onClick={() => editor.request({ type: 'finishSiteArea' })}
          title={hedge ? 'Fertig ziehen (Enter, Doppelklick oder lange drücken)' : 'Fläche schließen (Enter, Doppelklick oder lange drücken)'}
        >
          Fertig
        </button>
      </div>
    );
  }
  if (!active) return null;

  const apply = () => {
    const value = parseNumber(text);
    if (value !== null && value >= 1) editor.request({ type: 'applyLength', length: value });
    setText('');
  };

  return (
    <div className="drawbar" role="group" aria-label="Wand zeichnen">
      <span className="drawbar-length">{draft ? formatMeters(draft.length) : 'Nächster Punkt …'}</span>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <input
          inputMode="decimal"
          placeholder="Länge in cm"
          aria-label="Länge der nächsten Wand in Zentimetern"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="icon-button" disabled={!text} title="Wand mit dieser Länge zeichnen" aria-label="Länge übernehmen">
          <Icon name="check" />
        </button>
      </form>
      <button className="primary" onClick={() => editor.request({ type: 'finishChain' })} title="Wandzug beenden (Esc, Doppelklick, Rechtsklick oder lange drücken)">
        Fertig
      </button>
    </div>
  );
}
