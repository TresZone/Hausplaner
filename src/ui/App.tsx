import { syncThemeColor } from '../pwa/themeColor';
import { useEffect, useState } from 'react';
import { Editor2D } from '../editor2d/Editor2D';
import type { EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { backupAutosave, hasContent, loadAutosave, startAutosave } from '../io/autosave';
import type { UpdateService } from '../pwa/updates';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { useStore } from '../utils/store';
import { Viewer3DView } from '../viewer3d/Viewer3DView';
import { AppContext } from './AppContext';
import { BusyBar } from './BusyBar';
import { FileReadySheet } from './FileReadySheet';
import {
  COMPACT_QUERY,
  loadSettings,
  loadTheme,
  loadThemeSetting,
  loadViewPreferences,
  resolveStartView,
  saveViewPreferences,
  systemTheme,
} from './preferences';
import { ResumeDialog } from './ResumeDialog';
import { SidePanel } from './SidePanel';
import { StatusBar } from './StatusBar';
import { Toast } from './Toast';
import { ToolHint } from './ToolHint';
import { ToolOptions } from './ToolOptions';
import { ToolRail } from './ToolRail';
import { TopBar } from './TopBar';
import { UpdateBanner } from './UpdateBanner';

interface Startup {
  readonly services: EditorServices;
  /** The last plan was restored and the user wants to be asked first (settings: "Nachfragen"). */
  readonly askToResume: boolean;
}

function createStartup(): Startup {
  const settings = loadSettings();
  const saved = loadAutosave();
  // "Leerer Plan": keep a copy of the last plan before it is overwritten (restorable in the settings)
  const startEmpty = settings.startup === 'new' && saved !== null && hasContent(saved);
  if (startEmpty) backupAutosave();
  const project = startEmpty ? createEmptyProject() : (saved ?? createEmptyProject());
  const compact = window.matchMedia(COMPACT_QUERY).matches;
  return {
    services: {
      project: new ProjectStore(project),
      editor: new EditorStore(project.floors[0]?.id ?? '', {
        theme: loadTheme(),
        viewMode: resolveStartView(settings.startView, compact),
        startTool: settings.startTool,
        lookSensitivity: settings.lookSensitivity,
        ...loadViewPreferences(),
      }),
    },
    askToResume: settings.startup === 'ask' && saved !== null && hasContent(saved),
  };
}

export function App({ updates }: { updates: UpdateService }) {
  const [startup] = useState(createStartup);
  const services = startup.services;
  const [resumeOpen, setResumeOpen] = useState(startup.askToResume);
  const [helpRequested, setHelpRequested] = useState(false);
  const theme = useStore(services.editor, (s) => s.theme);
  const walking = useStore(services.editor, (s) => s.walking);

  useEffect(() => startAutosave(services.project), [services]);
  useEffect(() => updates.startAutoCheck(), [updates]);
  // Colour mode "Wie Gerät": follow the device when it switches (e.g. in the evening)
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const onChange = () => {
      if (loadThemeSetting() === 'system') services.editor.set({ theme: systemTheme() });
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [services]);
  // Remember look, quality, time of day and lamp setting of the 3D view
  useEffect(() => {
    let previous = '';
    return services.editor.subscribe(() => {
      const { renderMode, renderQuality, timeOfDay, lampMode } = services.editor.get();
      const key = `${renderMode}|${renderQuality}|${timeOfDay}|${lampMode}`;
      if (key === previous) return;
      previous = key;
      saveViewPreferences({ renderMode, renderQuality, timeOfDay, lampMode });
    });
  }, [services]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    syncThemeColor(theme);
  }, [theme]);

  return (
    <AppContext.Provider value={services}>
      <div className={`app${walking ? ' walking' : ''}`}>
        <TopBar onHelp={() => setHelpRequested(true)} updates={updates} />
        <ToolRail />
        <Workspace services={services}>
          <ToolHint forceOpen={helpRequested} onClose={() => setHelpRequested(false)} />
        </Workspace>
        <SidePanel />
        <StatusBar />
        <Toast />
        <FileReadySheet />
        <UpdateBanner updates={updates} />
        {resumeOpen && <ResumeDialog onClose={() => setResumeOpen(false)} />}
      </div>
    </AppContext.Provider>
  );
}

function Workspace({ services, children }: { services: EditorServices; children: React.ReactNode }) {
  const viewMode = useStore(services.editor, (s) => s.viewMode);
  // The 2D editor stays mounted (hidden in 3D mode) so keyboard shortcuts like Ctrl+Z keep working.
  return (
    <main className={`workspace view-${viewMode}`}>
      {viewMode !== '3d' && <ToolOptions />}
      <div className="views">
        <BusyBar busy={services.editor.busy} />
        <Editor2D />
        {viewMode !== '2d' && <Viewer3DView />}
        {viewMode !== '3d' && <div className="overlay-top">{children}</div>}
      </div>
    </main>
  );
}
