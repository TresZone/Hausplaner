import { syncThemeColor } from '../pwa/themeColor';
import { useEffect, useState } from 'react';
import { Editor2D } from '../editor2d/Editor2D';
import type { EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { loadAutosave, startAutosave } from '../io/autosave';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { useStore } from '../utils/store';
import { Viewer3DView } from '../viewer3d/Viewer3DView';
import { AppContext } from './AppContext';
import { FileReadySheet } from './FileReadySheet';
import { COMPACT_QUERY, loadTheme, loadViewPreferences, saveViewPreferences } from './preferences';
import { SidePanel } from './SidePanel';
import { StatusBar } from './StatusBar';
import { Toast } from './Toast';
import { ToolHint } from './ToolHint';
import { ToolOptions } from './ToolOptions';
import { ToolRail } from './ToolRail';
import { TopBar } from './TopBar';

function createServices(): EditorServices {
  // Continue where the last session ended (saved automatically in the browser)
  const project = loadAutosave() ?? createEmptyProject();
  const compact = window.matchMedia(COMPACT_QUERY).matches;
  return {
    project: new ProjectStore(project),
    editor: new EditorStore(project.floors[0]?.id ?? '', {
      theme: loadTheme(),
      // Small screens start with the plan only; 2D + 3D side by side would be too cramped
      viewMode: compact ? '2d' : 'split',
      ...loadViewPreferences(),
    }),
  };
}

export function App() {
  const [services] = useState(createServices);
  const [helpRequested, setHelpRequested] = useState(false);
  const theme = useStore(services.editor, (s) => s.theme);
  const walking = useStore(services.editor, (s) => s.walking);

  useEffect(() => startAutosave(services.project), [services]);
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
        <TopBar onHelp={() => setHelpRequested(true)} />
        <ToolRail />
        <Workspace services={services}>
          <ToolHint forceOpen={helpRequested} onClose={() => setHelpRequested(false)} />
        </Workspace>
        <SidePanel />
        <StatusBar />
        <Toast />
        <FileReadySheet />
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
        <Editor2D />
        {viewMode !== '2d' && <Viewer3DView />}
        {viewMode !== '3d' && <div className="overlay-top">{children}</div>}
      </div>
    </main>
  );
}
