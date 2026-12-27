import { useEffect, useState } from 'react';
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
import { Heading, More, Row, SelectRow, SwitchRow } from './Info';
import { KeyList } from './KeyList';
import { TOOLS } from './ToolRail';
import { LayoutSketch } from './LayoutChoice';
import { LAYOUTS } from './workAreas';
import { useMediaQuery } from './useMediaQuery';

const STARTUP_OPTIONS: ReadonlyArray<{ value: StartupBehavior; label: string }> = [
  { value: 'welcome', label: 'Startbildschirm' },
  { value: 'restore', label: 'Direkt weitermachen' },
  { value: 'new', label: 'Leerer Plan' },
];

const TOOL_OPTIONS: ReadonlyArray<{ value: ToolId; label: string }> = TOOLS.map((tool) => ({ value: tool.id, label: tool.label }));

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
  unavailable: 'Diese Version aktualisiert sich nicht selbst.',
  idle: '',
  checking: 'Suche nach einer neuen Version …',
  latest: 'Du hast die neueste Version.',
  ready: 'Neue Version bereit. Dein Plan bleibt erhalten.',
  offline: 'Keine Internetverbindung.',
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
            <h3>Aussehen</h3>
            <Row title="Farbmodus">
              <Choice label="Farbmodus" options={THEME_OPTIONS} value={theme} onChange={changeTheme} />
            </Row>
            <Heading title="Anordnung der Werkzeuge" info={LAYOUTS.map((layout) => `${layout.name}: ${phone ? layout.phoneText : layout.text}`).join(' ')} />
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
          </section>

          <section className="export-section">
            <h3>Beim Start</h3>
            <SelectRow
              title="App öffnet mit"
              info="„Direkt weitermachen“ zeigt sofort dein letztes Haus. Bei „Leerer Plan“ bleibt der letzte Stand unter „Hilfe“ wiederherstellbar."
              options={STARTUP_OPTIONS}
              value={settings.startup}
              onChange={(startup) => change({ startup })}
            />
            <SelectRow
              title="Ansicht"
              info="„Automatisch“: am Handy nur der Plan, auf größeren Bildschirmen Plan und 3D nebeneinander."
              options={VIEW_OPTIONS}
              value={settings.startView}
              onChange={(startView) => change({ startView })}
            />
            <SelectRow
              title="Werkzeug"
              info="Ist beim Start aktiv, auch nach „Neues Projekt“, „Öffnen“ und dem Beispielhaus."
              options={TOOL_OPTIONS}
              value={settings.startTool}
              onChange={(startTool) => change({ startTool })}
            />
          </section>

          <section className="export-section">
            <h3>3D</h3>
            <SwitchRow
              title="Deko"
              info="Zeigt in „Realistisch“ etwa Geschirr, Bücher und Handtücher auf deinen Möbeln. Der Plan bleibt unverändert."
              on={settings.furnished}
              onChange={(furnished) => change({ furnished })}
            />
            <SwitchRow title="Hügel am Horizont" on={settings.landscape} onChange={(landscape) => change({ landscape })} />
            <Row
              title="Tempo beim Umsehen"
              info="Wie schnell sich der Blick beim Begehen dreht. Laptop-Tipp: Reagiert das Touchpad nicht, solange du W A S D drückst, stell in den Windows-Einstellungen unter Bluetooth und Geräte › Touchpad › Tippen die Empfindlichkeit auf „Höchste“. Oder dreh dich mit den Pfeiltasten bzw. Q und E."
            >
              <span className="settings-value">{sensitivityFormat.format(settings.lookSensitivity)}×</span>
            </Row>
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
          </section>

          <section className="export-section">
            <Heading title="Hilfe" info="Das Tutorial zeigt dir Schritt für Schritt alle Funktionen. Ist dein Plan leer, öffnet es dafür das Beispielhaus." />
            <div className="settings-actions">
              <button onClick={onStartTour}>
                <Icon name="sparkle" />
                Tutorial starten
              </button>
              <button
                onClick={() => {
                  resetHints();
                  setHintsReset(true);
                }}
                disabled={hintsReset}
              >
                <Icon name="help" />
                {hintsReset ? 'Tipps erscheinen wieder' : 'Tipps wieder zeigen'}
              </button>
              {backupAvailable && (
                <button onClick={restoreBackup}>
                  <Icon name="undo" />
                  Vorherigen Grundriss wiederherstellen
                </button>
              )}
            </div>
            <More label="Tastenkürzel und Gesten">
              <KeyList />
            </More>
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
              <p className="export-summary settings-update" role="status" aria-live="polite">
                {update === 'ready' && newVersion ? `Version ${versionName(newVersion)} ist bereit. Dein Plan bleibt erhalten.` : UPDATE_TEXT[update]}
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
