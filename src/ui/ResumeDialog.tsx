import { useEffect } from 'react';
import { newProject } from '../editor2d/actions';
import { backupAutosave } from '../io/autosave';
import { useServices } from './AppContext';
import { Icon } from './icons';

/**
 * Settings "Beim Start: Nachfragen": the last plan is already open behind this dialog,
 * the user decides whether to continue with it or to start with an empty plan.
 */
export function ResumeDialog({ onClose }: { onClose: () => void }) {
  const services = useServices();
  const project = services.project.project;
  const floors = project.floors.length;
  const rooms = project.floors.reduce((sum, floor) => sum + floor.rooms.length, 0);
  const summary = [
    `${floors} ${floors === 1 ? 'Geschoss' : 'Geschosse'}`,
    rooms > 0 ? `${rooms} ${rooms === 1 ? 'Raum' : 'Räume'}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const startEmpty = () => {
    // Keep the last plan restorable ("Einstellungen › Vorherigen Grundriss wiederherstellen")
    backupAutosave();
    newProject(services);
    services.editor.notify('Neuer, leerer Plan');
    onClose();
  };

  return (
    <div className="dialog-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="export-dialog resume-dialog" role="dialog" aria-modal="true" aria-labelledby="resume-title">
        <div className="export-header">
          <h2 id="resume-title">
            <Icon name="sample" size={20} /> Willkommen zurück
          </h2>
        </div>
        <div className="export-body">
          <p className="resume-text">
            Möchtest du an <strong>„{project.name}“</strong> weiterarbeiten?
            <br />
            <span className="resume-summary">{summary}</span>
          </p>
          <div className="settings-actions end">
            <button onClick={startEmpty}>
              <Icon name="newFile" />
              Neuer Plan
            </button>
            <button className="primary" onClick={onClose} autoFocus>
              <Icon name="check" />
              Weiterarbeiten
            </button>
          </div>
          <p className="settings-note">Ob diese Frage kommt, stellst du unter Einstellungen › Beim Start ein.</p>
        </div>
      </div>
    </div>
  );
}
