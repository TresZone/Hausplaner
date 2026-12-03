import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { type EditorServices, loadProject, loadSample, newProject } from '../editor2d/actions';
import type { ViewMode } from '../editor2d/editorState';
import { pickProjectFile, projectFile } from '../io/projectFile';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { deliverFile } from './deliverFile';
import { ExportDialog } from './ExportDialog';
import type { UpdateService } from '../pwa/updates';
import { SettingsDialog } from './SettingsDialog';
import { Icon, type IconName } from './icons';
import { COMPACT_QUERY, saveTheme } from './preferences';
import { useMediaQuery } from './useMediaQuery';

const isEmpty = (services: EditorServices) => services.project.project.floors.every((floor) => floor.walls.length === 0);

async function openFile(services: EditorServices): Promise<void> {
  try {
    const project = await pickProjectFile();
    if (!project) return;
    loadProject(services, project);
    services.editor.notify(`„${project.name}“ geöffnet`);
  } catch (error) {
    services.editor.notify(
      `Datei konnte nicht geöffnet werden. ${error instanceof Error ? error.message : ''}`,
      'error',
    );
  }
}

const VIEW_OPTIONS: ReadonlyArray<{ mode: ViewMode; icon: IconName; label: string; title: string }> = [
  { mode: '2d', icon: 'view2d', label: 'Plan', title: 'Nur Grundriss' },
  { mode: 'split', icon: 'split', label: 'Beides', title: 'Grundriss und 3D nebeneinander' },
  { mode: '3d', icon: 'view3d', label: '3D', title: 'Nur 3D-Ansicht' },
];

/** App bar: file menu, view switch, undo/redo, theme, settings and help. */
export function TopBar({ onHelp, updates }: { onHelp: () => void; updates: UpdateService }) {
  const services = useServices();
  const { editor, project } = services;
  const viewMode = useStore(editor, (s) => s.viewMode);
  const theme = useStore(editor, (s) => s.theme);
  const canUndo = useStore(project, (s) => s.canUndo);
  const canRedo = useStore(project, (s) => s.canRedo);
  const undoLabel = useStore(project, (s) => s.undoLabel);
  const redoLabel = useStore(project, (s) => s.redoLabel);
  const [exportOpen, setExportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const updateReady = useStore(updates, (s) => s.state === 'ready');
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const compact = useMediaQuery(COMPACT_QUERY);
  const closeExport = useCallback(() => setExportOpen(false), []);

  const save = useCallback(() => {
    if (deliverFile(services, projectFile(project.project))) editor.notify('Projekt gespeichert');
  }, [project, editor, services]);
  const open = useCallback(() => void openFile(services), [services]);

  // Ctrl+S / Ctrl+O
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === 's') {
        event.preventDefault();
        save();
      } else if (key === 'o') {
        event.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [save, open]);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    saveTheme(next);
    editor.set({ theme: next });
  };

  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo" aria-hidden="true">
          <Icon name="sample" size={20} />
        </span>
        <span className="brand-name">Hausplaner</span>
      </div>

      <FileMenu
        onNew={() => {
          if (isEmpty(services) || window.confirm('Neues, leeres Projekt beginnen? Das aktuelle Projekt wird ersetzt.')) {
            newProject(services);
            editor.notify('Neues Projekt');
          }
        }}
        onOpen={open}
        onSave={save}
        onExport={() => setExportOpen(true)}
        // Phones: no room in the bar, so light/dark and help move into the menu
        extra={
          compact
            ? [
                { icon: theme === 'dark' ? 'sun' : 'moon', label: theme === 'dark' ? 'Heller Modus' : 'Dunkler Modus', action: toggleTheme },
                { icon: 'help', label: 'Hilfe zum Werkzeug', action: onHelp },
                { icon: 'gear', label: updateReady ? 'Einstellungen · Update bereit' : 'Einstellungen', action: () => setSettingsOpen(true) },
              ]
            : []
        }
        onSample={() => {
          if (isEmpty(services) || window.confirm('Beispielhaus laden? Das aktuelle Projekt wird ersetzt.')) {
            loadSample(services);
            editor.notify('Beispielhaus geladen');
          }
        }}
      />

      <div className="segmented" role="tablist" aria-label="Ansicht">
        {VIEW_OPTIONS.map((option) => (
          <button
            key={option.mode}
            role="tab"
            aria-selected={viewMode === option.mode}
            className={viewMode === option.mode ? 'active' : undefined}
            onClick={() => editor.set({ viewMode: option.mode })}
            title={option.title}
          >
            <Icon name={option.icon} size={20} />
            <span className="label">{option.label}</span>
          </button>
        ))}
      </div>

      <div className="spacer" />

      <div className="button-group">
        <button className="icon-button" disabled={!canUndo} onClick={() => project.undo()} title={`Rückgängig: ${undoLabel ?? '–'} (Strg+Z)`} aria-label="Rückgängig">
          <Icon name="undo" />
        </button>
        <button className="icon-button" disabled={!canRedo} onClick={() => project.redo()} title={`Wiederholen: ${redoLabel ?? '–'} (Strg+Y)`} aria-label="Wiederholen">
          <Icon name="redo" />
        </button>
      </div>
      <button className="icon-button hide-compact" onClick={toggleTheme} title={theme === 'dark' ? 'Heller Modus' : 'Dunkler Modus'} aria-label="Farbmodus wechseln">
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
      </button>
      {exportOpen && <ExportDialog onClose={closeExport} />}
      <button className="icon-button hide-compact" onClick={onHelp} title="Hilfe zum aktuellen Werkzeug" aria-label="Hilfe">
        <Icon name="help" />
      </button>
      <button
        className={`icon-button hide-compact${updateReady ? ' has-badge' : ''}`}
        onClick={() => setSettingsOpen(true)}
        title={updateReady ? 'Einstellungen – eine neue Version ist bereit' : 'Einstellungen: Start, Farbmodus, Begehen, Version'}
        aria-label="Einstellungen"
      >
        <Icon name="gear" />
      </button>
      {settingsOpen && <SettingsDialog onClose={closeSettings} updates={updates} />}
    </header>
  );
}

function FileMenu({
  onNew,
  onOpen,
  onSave,
  onExport,
  onSample,
  extra,
}: {
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onExport: () => void;
  onSample: () => void;
  extra: ReadonlyArray<{ icon: IconName; label: string; action: () => void }>;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const item = (icon: IconName, label: string, hint: string, action: () => void) => (
    <button
      role="menuitem"
      onClick={() => {
        setOpen(false);
        action();
      }}
    >
      <Icon name={icon} />
      <span>{label}</span>
      <kbd>{hint}</kbd>
    </button>
  );

  return (
    <div className="menu" ref={ref}>
      <button className={`menu-trigger${open ? ' active' : ''}`} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} aria-label="Datei" title="Datei: neu, öffnen, speichern, exportieren">
        <Icon name="file" />
        <span className="label">Datei</span>
      </button>
      {open && (
        <div className="menu-popup" role="menu">
          {item('newFile', 'Neues Projekt', '', onNew)}
          {item('open', 'Öffnen …', 'Strg+O', onOpen)}
          {item('save', 'Speichern', 'Strg+S', onSave)}
          {item('export', 'Exportieren …', 'PNG · PDF · 3D', onExport)}
          <hr />
          {item('sample', 'Beispielhaus laden', '', onSample)}
          {extra.length > 0 && <hr />}
          {extra.map((entry) => (
            <Fragment key={entry.label}>{item(entry.icon, entry.label, '', entry.action)}</Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
