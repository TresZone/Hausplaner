import { useState } from 'react';
import { captureDesign } from '../catalog/designLibrary';
import type { EditorServices } from '../editor2d/actions';
import { applyCaptured, changeLibrary } from '../editor2d/finishes';
import type { DesignEntry, PlacedObject } from '../model/types';
import { useStore } from '../utils/store';
import { Icon } from './icons';

export function DesignTools({ services: s, objects }: { services: EditorServices; objects: readonly PlacedObject[] }) {
  const picked = useStore(s.editor, (state) => state.pickedDesign);
  const saved = s.project.project.designs ?? [];
  const [dialog, open] = useState<{ name: string; original?: string }>();
  const [error, warn] = useState('');
  function apply(entries: readonly DesignEntry[]) {
    const n = applyCaptured(s, objects, entries);
    s.editor.notify(
      n ? 'Design übertragen · ' + n + ' von ' + objects.length : 'Keine passenden Änderungen für diese Auswahl.',
    );
  }
  return (
    <>
      <div className="design-tools">
        <button
          title="Design der Auswahl aufnehmen"
          onClick={() => {
            s.editor.set({ pickedDesign: captureDesign(objects) });
            s.editor.notify('Design aufgenommen. Ziel auswählen und „Übernehmen“ antippen.');
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M13 6l5-4 4 4-5 5m-6-6 8 8m-6-6L4 16l-2 6 6-2 9-9" />
          </svg>
          Pipette
        </button>
        {picked && (
          <button className="design-scope" onClick={() => apply(picked)}>
            Übernehmen
          </button>
        )}
        <button
          title="Auswahl im Projekt speichern"
          onClick={() => {
            open({ name: '' });
            warn('');
          }}
        >
          <Icon name="plus" size={15} />
          Design
        </button>
      </div>
      {dialog && (
        <form
          className="design-library-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (changeLibrary(s, dialog.name, dialog.original ? undefined : objects, dialog.original)) {
              s.editor.notify(dialog.original ? 'Design umbenannt.' : 'Design im Projekt gespeichert.');
              open(undefined);
            } else warn('Bitte einen freien Namen wählen.');
          }}
        >
          <input
            placeholder="Designname"
            aria-label="Designname"
            maxLength={55}
            autoFocus
            value={dialog.name}
            onChange={(e) => {
              open({ ...dialog, name: e.target.value });
              warn('');
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') open(undefined);
            }}
          />
          <div className="design-tools">
            <button type="button" onClick={() => open(undefined)}>
              Abbrechen
            </button>
            <button type="submit" disabled={!dialog.name.trim()}>
              {dialog.original ? 'Umbenennen' : 'Speichern'}
            </button>
          </div>
          {error && <span role="alert">{error}</span>}
        </form>
      )}
      {saved.length > 0 && (
        <details className="saved-designs">
          <summary>Meine Designs ({saved.length})</summary>
          {saved.map((entry) => (
            <div key={entry.name} className="saved-design">
              <button onClick={() => apply(entry.entries)} title={'Anwenden – ' + entry.name}>
                {entry.name}
              </button>
              <button
                aria-label={entry.name + ' umbenennen'}
                onClick={() => {
                  warn('');
                  open({ name: entry.name, original: entry.name });
                }}
              >
                <Icon name="pencil" size={15} />
              </button>
              <button
                aria-label={entry.name + ' entfernen'}
                onClick={() => {
                  changeLibrary(s, entry.name, undefined, entry.name, true);
                  open(undefined);
                  s.editor.notify('Design entfernt. Mit Rückgängig wiederherstellen.');
                }}
              >
                <Icon name="trash" size={15} />
              </button>
            </div>
          ))}
        </details>
      )}
    </>
  );
}
