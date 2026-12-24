import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { type EditorServices, loadProject, loadSample, newProject } from '../editor2d/actions';
import { openPlotDialog, setMode } from '../editor2d/plotActions';
import type { ViewMode } from '../editor2d/editorState';
import { pickProjectFile, projectFile } from '../io/projectFile';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { deliverFile } from './deliverFile';
import { ClaudeDialog } from './ClaudeDialog';
import { ExportDialog } from './ExportDialog';
import type { UpdateService } from '../pwa/updates';
import { SettingsDialog } from './SettingsDialog';
import { FullscreenButton } from './FullscreenButton';
import { Icon, type IconName } from './icons';
import { COMPACT_QUERY, saveTheme } from './preferences';
import { useMediaQuery } from './useMediaQuery';
import { AreaTabs } from './AreaBar';

const isEmpty = (services: EditorServices) => services.project.project.floors.every((floor) => floor.walls.length === 0);

/** Lets the user pick a saved plan and opens it. Resolves true if a plan was opened. */
export async function openFile(services: EditorServices): Promise<boolean> {
  try {
    const picked = await pickProjectFile();
    if (!picked) return false;
    const { project, warnings } = picked;
    loadProject(services, project);
    services.editor.notify(`„${project.name}“ geöffnet${warnings.length > 0 ? `. Hinweis: ${warnings.join(' ')}` : ''}`);
    return true;
  } catch (error) {
    services.editor.notify(
      `Datei konnte nicht geöffnet werden. ${error instanceof Error ? error.message : ''}`,
      'error',
    );
    return false;
  }
}

const VIEW_OPTIONS: ReadonlyArray<{ mode: ViewMode; icon: IconName; label: string; title: string }> = [
  { mode: '2d', icon: 'view2d', label: 'Plan', title: 'Nur Grundriss' },
  { mode: 'split', icon: 'split', label: 'Beides', title: 'Grundriss und 3D nebeneinander' },
  { mode: '3d', icon: 'view3d', label: '3D', title: 'Nur 3D-Ansicht' },
];

/** App bar: file menu, view switch, undo/redo, theme, settings and help. */
export function TopBar({
  onHelp,
  onStartTour,
  updates,
}: {
  onHelp: () => void;
  /** Starts the guided tour (button in the settings). */
  onStartTour: () => void;
  updates: UpdateService;
}) {
  const services = useServices();
  const { editor, project } = services;
  const viewMode = useStore(editor, (s) => s.viewMode);
  const theme = useStore(editor, (s) => s.theme);
  const canUndo = useStore(project, (s) => s.canUndo);
  const canRedo = useStore(project, (s) => s.canRedo);
  const undoLabel = useStore(project, (s) => s.undoLabel);
  const online = useStore(project, (s) => s.project.mode === 'online');
  const redoLabel = useStore(project, (s) => s.redoLabel);
  const [exportOpen, setExportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [claudeMode, setClaudeMode] = useState<'edit' | 'paste' | null>(null);
  const closeClaude = useCallback(() => setClaudeMode(null), []);
  const updateReady = useStore(updates, (s) => s.state === 'ready');
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const compact = useMediaQuery(COMPACT_QUERY);
  const areas = useStore(editor, (s) => s.layout === 'areas') && viewMode !== '3d';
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
  }, [save, open, editor]);

  // What is drawn or undone next needs the plan; opening another house stays in 3D
  const toPlan = () => {
    if (viewMode === '3d') editor.showView(editor.visitOrigin);
  };
  const openPlot = () => {
    toPlan();
    openPlotDialog(services);
  };

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    saveTheme(next);
    editor.set({ theme: next });
  };

  return (
    <header className="topbar">
      {import.meta.env.MODE === 'beta' && <span className="beta-marker" title="Testversion mit eigenem Speicherstand">Beta</span>}
      {/* The house opens the app menu (file, sample, settings …); next to it saving is one tap */}
      <AppMenu
        onNew={() => {
          if (isEmpty(services) || window.confirm('Neues, leeres Projekt beginnen? Das aktuelle Projekt wird ersetzt.')) {
            toPlan();
            newProject(services);
            editor.notify('Neues Projekt');
          }
        }}
        onOpen={open}
        onSave={save}
        onExport={() => setExportOpen(true)}
        onPlot={openPlot}
        online={online}
        // Switching off is always safe; switching on is explained first (in the plot dialog)
        onToggleMode={() => (online ? setMode(services, 'offline') : openPlot())}
        onClaude={() => setClaudeMode('edit')}
        onPaste={() => {
          toPlan();
          setClaudeMode('paste');
        }}
        onSettings={() => setSettingsOpen(true)}
        settingsLabel={updateReady ? 'Einstellungen · Update bereit' : 'Einstellungen'}
        updateReady={updateReady}
        // Phones: no room in the bar, so light/dark and help move into the menu
        extra={
          compact
            ? [
                { icon: theme === 'dark' ? 'sun' : 'moon', label: theme === 'dark' ? 'Heller Modus' : 'Dunkler Modus', action: toggleTheme },
                { icon: 'help', label: 'Hilfe zum Werkzeug', action: onHelp },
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

      <button className="save-button" data-tour="save" onClick={save} title="Projekt speichern (Strg+S)" aria-label="Speichern">
        <Icon name="save" />
        <span className="label">Speichern</span>
      </button>

      {online && viewMode !== '3d' && (
        <button
          className="online-badge"
          data-tour="online"
          onClick={() => openPlotDialog(services)}
          title="Online-Modus: Grundstück suchen. Verbindungen nur zu amtlichen Servern (Suche, Karte, Umgebung, Luftbild)."
          aria-label="Online-Modus – Grundstück suchen"
        >
          <Icon name="globe" size={18} />
          <span className="label">Online</span>
        </button>
      )}

      {/* "Arbeitsbereiche" on large screens: the areas in the middle, the views shrink to icons */}
      {areas && !compact && <div className="spacer" />}
      {areas && !compact && <AreaTabs placement="top" />}
      {areas && !compact && <div className="spacer" />}

      <div className={`segmented${areas ? ' icons-only' : ''}`} role="tablist" aria-label="Ansicht" data-tour="views">
        {VIEW_OPTIONS.map((option) => (
          <button
            key={option.mode}
            role="tab"
            aria-selected={viewMode === option.mode}
            className={viewMode === option.mode ? 'active' : undefined}
            onClick={() => editor.showView(option.mode)}
            title={option.title}
          >
            <Icon name={option.icon} size={20} />
            <span className="label">{option.label}</span>
          </button>
        ))}
      </div>

      {!(areas && !compact) && <div className="spacer" />}

      {viewMode !== '3d' && <div className="button-group" data-tour="undo">
        <button className="icon-button" disabled={!canUndo} onClick={() => project.undo()} title={`Rückgängig: ${undoLabel ?? '–'} (Strg+Z)`} aria-label="Rückgängig">
          <Icon name="undo" />
        </button>
        <button className="icon-button" disabled={!canRedo} onClick={() => project.redo()} title={`Wiederholen: ${redoLabel ?? '–'} (Strg+Y)`} aria-label="Wiederholen">
          <Icon name="redo" />
        </button>
      </div>}
      <FullscreenButton />
      <button className="icon-button hide-compact" onClick={toggleTheme} title={theme === 'dark' ? 'Heller Modus' : 'Dunkler Modus'} aria-label="Farbmodus wechseln">
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
      </button>
      {exportOpen && <ExportDialog onClose={closeExport} />}
      {viewMode !== '3d' && <><button className="icon-button hide-compact" onClick={onHelp} title="Hilfe zum aktuellen Werkzeug" aria-label="Hilfe">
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
      </>}
      {settingsOpen && <SettingsDialog
          onClose={closeSettings}
          updates={updates}
          onStartTour={() => {
            closeSettings();
            onStartTour();
          }}
        />}
      {claudeMode && <ClaudeDialog mode={claudeMode} onClose={closeClaude} />}
    </header>
  );
}

/** The app menu behind the house button: all file actions, the sample house and the settings. */
export function AppMenu({
  onNew,
  onOpen,
  onSave,
  onExport,
  onPlot,
  online,
  onToggleMode,
  onSample,
  onClaude,
  onPaste,
  onSettings,
  settingsLabel,
  updateReady,
  extra,
  defaultOpen = false,
}: {
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onExport: () => void;
  /** Opens the plot dialog ("Grundstück laden"). */
  onPlot: () => void;
  /** The open project is in online mode. */
  online: boolean;
  onToggleMode: () => void;
  onSample: () => void;
  onClaude: () => void;
  onPaste: () => void;
  onSettings: () => void;
  settingsLabel: string;
  updateReady: boolean;
  extra: ReadonlyArray<{ icon: IconName; label: string; action: () => void }>;
  /** Start opened (used by tests, which render without clicks). */
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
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
    <div className="menu" ref={ref} data-tour="menu">
      <button
        className={`menu-trigger brand${open ? ' active' : ''}${updateReady ? ' has-badge' : ''}`}
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Menü"
        title="Menü: neu, öffnen, speichern, exportieren, Einstellungen"
      >
        <span className="logo" aria-hidden="true">
          <Icon name="sample" size={20} />
        </span>
        <span className="brand-name">Hausplaner</span>
        <span className="brand-chevron" aria-hidden="true">
          <Icon name="chevronDown" size={16} />
        </span>
      </button>
      {open && (
        <div className="menu-popup" role="menu">
          {item('newFile', 'Neues Projekt', '', onNew)}
          {item('open', 'Öffnen …', 'Strg+O', onOpen)}
          {item('save', 'Speichern', 'Strg+S', onSave)}
          {item('export', 'Exportieren …', 'PNG · PDF · 3D', onExport)}
          <hr />
          {item('plot', 'Grundstück laden …', online ? 'Online' : 'Datei', onPlot)}
          {item(online ? 'shield' : 'globe', online ? 'Offline-Modus einschalten' : 'Online-Modus einschalten …', '', onToggleMode)}
          <hr />
          {item('sample', 'Beispielhaus laden', '', onSample)}
          <hr />
          {item('chat', 'Mit Claude bearbeiten …', '', onClaude)}
          {item('paste', 'Aus Zwischenablage laden …', '', onPaste)}
          <hr />
          {extra.map((entry) => (
            <Fragment key={entry.label}>{item(entry.icon, entry.label, '', entry.action)}</Fragment>
          ))}
          {item('gear', settingsLabel, '', onSettings)}
        </div>
      )}
    </div>
  );
}
