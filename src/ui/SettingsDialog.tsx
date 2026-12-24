import { type ReactNode, useEffect, useState } from 'react';
import { loadProject } from '../editor2d/actions';
import type { ToolId } from '../editor2d/editorState';
import { loadBackup } from '../io/autosave';
import { APP_VERSION, BUILD_INFO, describeBuild, versionName } from '../pwa/version';
import type { UpdateService, UpdateState } from '../pwa/updates';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon, type IconName } from './icons';
import {
  type AppSettings,
  COMPACT_QUERY,
  LOOK_SENSITIVITY_MAX,
  LOOK_SENSITIVITY_MIN,
  type StartView,
  type StartupBehavior,
  type ThemeSetting,
  loadSettings,
  loadThemeSetting,
  markLayoutChosen,
  resetHints,
  saveSettings,
  saveTheme,
  systemTheme,
} from './preferences';
import { ChannelSetting } from './ChannelSetting';
import { TOOLS } from './ToolRail';
import { LayoutSketch } from './LayoutChoice';
import { LAYOUTS } from './workAreas';
import { useMediaQuery } from './useMediaQuery';

const STARTUP_OPTIONS: ReadonlyArray<{ value: StartupBehavior; label: string; text: string }> = [
  {
    value: 'welcome',
    label: 'Startbildschirm',
    text: 'Beim Start wählst du: mit dem letzten Haus weitermachen, eine neue Zeichnung beginnen oder eine Datei laden.',
  },
  { value: 'restore', label: 'Direkt weitermachen', text: 'Der zuletzt bearbeitete Grundriss ist sofort wieder da, ohne Startbildschirm.' },
  { value: 'new', label: 'Leerer Plan', text: 'Jedes Mal ein leerer Plan. Der letzte Stand bleibt hier unten wiederherstellbar.' },
];

const VIEW_OPTIONS: ReadonlyArray<{ value: StartView; label: string }> = [
  { value: 'auto', label: 'Automatisch' },
  { value: '2d', label: 'Plan' },
  { value: 'split', label: 'Beides' },
  { value: '3d', label: '3D' },
];

const THEME_OPTIONS: ReadonlyArray<{ value: ThemeSetting; label: string; icon: IconName }> = [
  { value: 'light', label: 'Hell', icon: 'sun' },
  { value: 'dark', label: 'Dunkel', icon: 'moon' },
  { value: 'system', label: 'Wie Gerät', icon: 'split' },
];

const UPDATE_TEXT: Record<UpdateState, string> = {
  unavailable: 'In dieser Version (Entwicklung oder Einzeldatei) gibt es keine automatischen Updates.',
  idle: 'Die App sucht beim Start selbst nach Updates. Hier kannst du sofort nachsehen.',
  checking: 'Suche nach einer neuen Version …',
  latest: 'Du hast die neueste Version.',
  ready: 'Eine neue Version ist geladen. Neu laden, um sie zu benutzen – dein Plan bleibt erhalten.',
  offline: 'Keine Internetverbindung. Versuch es später noch einmal.',
  error: 'Die Suche hat nicht geklappt. Versuch es später noch einmal.',
};

const sensitivityFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** "Einstellungen": how the app starts, look, walking and version/updates. Stored in the browser, not in the plan. */
export function SettingsDialog({
  onClose,
  updates,
  onStartTour,
}: {
  onClose: () => void;
  updates: UpdateService;
  /** Closes the settings and starts the guided tour. */
  onStartTour: () => void;
}) {
  const services = useServices();
  const { editor } = services;
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [theme, setTheme] = useState<ThemeSetting>(loadThemeSetting);
  const [hintsReset, setHintsReset] = useState(false);
  const phone = useMediaQuery(COMPACT_QUERY);
  const layoutInfo = LAYOUTS.find((entry) => entry.id === settings.layout);
  const [backupAvailable] = useState(() => loadBackup() !== null);
  const update = useStore(updates, (s) => s.state);
  const newVersion = useStore(updates, (s) => s.newVersion);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const change = (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveSettings(next);
    // Settings that also matter right now (the others apply at the next start)
    if (patch.startTool) editor.set({ startTool: patch.startTool });
    if (patch.layout) {
      markLayoutChosen();
      editor.set({ layout: patch.layout });
    }
    if (patch.furnished !== undefined) editor.set({ furnished: patch.furnished });
    if (patch.landscape !== undefined) editor.set({ landscape: patch.landscape });
    if (patch.lookSensitivity !== undefined) editor.set({ lookSensitivity: patch.lookSensitivity });
  };

  const changeTheme = (value: ThemeSetting) => {
    setTheme(value);
    saveTheme(value);
    editor.set({ theme: value === 'system' ? systemTheme() : value });
  };

  const restoreBackup = () => {
    const backup = loadBackup();
    if (!backup) return;
    if (!window.confirm(`„${backup.name}“ wiederherstellen? Der Plan, der gerade offen ist, wird ersetzt.`)) return;
    loadProject(services, backup);
    editor.notify(`„${backup.name}“ wiederhergestellt`);
    onClose();
  };

  return (
    <div className="dialog-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="export-dialog settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="export-header">
          <h2 id="settings-title">
            <Icon name="gear" size={20} /> Einstellungen
          </h2>
          <button className="icon-button" onClick={onClose} aria-label="Schließen" title="Schließen (Esc)">
            <Icon name="close" />
          </button>
        </div>

        <div className="export-body">
          <section className="export-section">
            <h3>Beim Start</h3>
            <Setting title="Wenn die App startet" text={STARTUP_OPTIONS.find((o) => o.value === settings.startup)?.text}>
              <Choice
                label="Wenn die App startet"
                options={STARTUP_OPTIONS}
                value={settings.startup}
                onChange={(startup) => change({ startup })}
              />
            </Setting>
            <Setting title="Startwerkzeug" text="Ist beim Start aktiv und nach „Neues Projekt“, „Öffnen“ oder dem Beispielhaus.">
              <div className="settings-tools" role="radiogroup" aria-label="Startwerkzeug">
                {TOOLS.map((tool) => (
                  <button
                    key={tool.id}
                    role="radio"
                    aria-checked={settings.startTool === tool.id}
                    className={settings.startTool === tool.id ? 'active' : undefined}
                    onClick={() => change({ startTool: tool.id as ToolId })}
                    title={tool.title}
                  >
                    <Icon name={tool.icon} size={22} />
                    <span>{tool.label}</span>
                  </button>
                ))}
              </div>
            </Setting>
            <Setting title="Ansicht beim Start" text="„Automatisch“: am Handy nur der Plan, auf größeren Bildschirmen Plan und 3D nebeneinander.">
              <Choice label="Ansicht beim Start" options={VIEW_OPTIONS} value={settings.startView} onChange={(startView) => change({ startView })} />
            </Setting>
          </section>

          <section className="export-section">
            <h3>Ansicht</h3>
            <Setting title="Anordnung der Werkzeuge" text={phone ? layoutInfo?.phoneText : layoutInfo?.text}>
              <div className="layout-options small" role="radiogroup" aria-label="Anordnung der Werkzeuge">
                {LAYOUTS.map((layout) => (
                  <button
                    key={layout.id}
                    role="radio"
                    aria-checked={settings.layout === layout.id}
                    className={`layout-option${settings.layout === layout.id ? ' active' : ''}`}
                    onClick={() => change({ layout: layout.id })}
                  >
                    <LayoutSketch layout={layout.id} phone={phone} />
                    <strong>{layout.name}</strong>
                  </button>
                ))}
              </div>
            </Setting>
          </section>

          <section className="export-section">
            <h3>Darstellung</h3>
            <Setting title="Farbmodus" text={theme === 'system' ? 'Folgt dem Hell-/Dunkelmodus deines Geräts.' : undefined}>
              <Choice label="Farbmodus" options={THEME_OPTIONS} value={theme} onChange={changeTheme} />
            </Setting>
            <Setting title="Deko in 3D" text="Zeigt in der realistischen Besichtigung etwa Geschirr, Bücher und Handtücher auf vorhandenen Möbeln. Der Plan bleibt unverändert.">
              <Choice
                label="Deko in 3D"
                options={[{ value: 'off', label: 'Aus' }, { value: 'on', label: 'An' }]}
                value={settings.furnished ? 'on' : 'off'}
                onChange={(value) => change({ furnished: value === 'on' })}
              />
            </Setting>
            <Setting title="Hügel am Horizont" text="Sanfte Hügel im Dunst rund um das Grundstück. Ausgeschaltet siehst du nur Boden und Himmel.">
              <Choice
                label="Hügel am Horizont"
                options={[{ value: 'off', label: 'Aus' }, { value: 'on', label: 'An' }]}
                value={settings.landscape ? 'on' : 'off'}
                onChange={(value) => change({ landscape: value === 'on' })}
              />
            </Setting>
          </section>

          <section className="export-section">
            <h3>Begehen</h3>
            <Setting
              title={`Umsehen: ${sensitivityFormat.format(settings.lookSensitivity)}×`}
              text="Wie schnell sich der Blick mit Maus, Touchpad oder Finger dreht."
            >
              <input
                className="settings-range"
                type="range"
                min={LOOK_SENSITIVITY_MIN}
                max={LOOK_SENSITIVITY_MAX}
                step={0.1}
                value={settings.lookSensitivity}
                onChange={(event) => change({ lookSensitivity: Number(event.target.value) })}
                aria-label="Geschwindigkeit beim Umsehen"
              />
            </Setting>
            <p className="settings-note">
              Laptop-Tipp: Windows schaltet das Touchpad beim Tippen kurz ab – dann reagiert der Blick nicht, solange du
              W A S D drückst. Abhilfe: Windows-Einstellungen › Bluetooth und Geräte › Touchpad › Tippen ›
              Touchpad-Empfindlichkeit auf „Höchste Empfindlichkeit“. Oder dich mit den Pfeiltasten bzw. Q und E drehen.
            </p>
          </section>

          <section className="export-section">
            <h3>Hilfe und Sicherung</h3>
            <Setting
              title="Tutorial"
              text="Die geführte Tour zeigt dir Schritt für Schritt alle Funktionen. Ist dein Plan leer, öffnet sie dafür das Beispielhaus."
            >
              <div className="settings-actions">
                <button className="primary" onClick={onStartTour}>
                  <Icon name="sparkle" />
                  Tutorial starten
                </button>
              </div>
            </Setting>
            <div className="settings-actions">
              <button
                onClick={() => {
                  resetHints();
                  setHintsReset(true);
                }}
                disabled={hintsReset}
              >
                <Icon name="help" />
                {hintsReset ? 'Tipps erscheinen wieder' : 'Tipps zu den Werkzeugen wieder zeigen'}
              </button>
              {backupAvailable && (
                <button onClick={restoreBackup}>
                  <Icon name="undo" />
                  Vorherigen Grundriss wiederherstellen
                </button>
              )}
            </div>
          </section>

          <section className="export-section">
            <h3>Version</h3>
            <ChannelSetting />
            <div className="export-card">
              <div className="export-card-head">
                <span className="export-icon" aria-hidden="true">
                  <Icon name="sample" size={22} />
                </span>
                <div>
                  <strong>Hausplaner{APP_VERSION && ` ${versionName(APP_VERSION)}`}</strong>
                  <p>{describeBuild(BUILD_INFO)}</p>
                </div>
              </div>
              <p className="export-summary" role="status" aria-live="polite">
                {update === 'ready' && newVersion ? `Version ${versionName(newVersion)} ist geladen. Neu laden, um sie zu benutzen – dein Plan bleibt erhalten.` : UPDATE_TEXT[update]}
              </p>
              {update !== 'unavailable' && (
                <div className="settings-actions end">
                  {update === 'ready' ? (
                    <button className="primary" onClick={() => updates.applyUpdate()}>
                      <Icon name="redo" />
                      Jetzt neu laden
                    </button>
                  ) : (
                    <button onClick={() => void updates.check()} disabled={update === 'checking'} aria-busy={update === 'checking'}>
                      <Icon name="redo" />
                      Nach Updates suchen
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function Setting({ title, text, children }: { title: string; text?: string | undefined; children: ReactNode }) {
  return (
    <div className="settings-item">
      <strong>{title}</strong>
      {children}
      {text && <p>{text}</p>}
    </div>
  );
}

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string; icon?: IconName }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented settings-choice" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          role="radio"
          aria-checked={value === option.value}
          className={value === option.value ? 'active' : undefined}
          onClick={() => onChange(option.value)}
        >
          {option.icon && <Icon name={option.icon} size={18} />}
          {option.label}
        </button>
      ))}
    </div>
  );
}
