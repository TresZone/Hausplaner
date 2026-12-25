import { applyTheme } from '../pwa/themeColor';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Editor2D } from '../editor2d/Editor2D';
import { type EditorServices, newNamedProject } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { backupAutosave, hasContent, loadAutosave, startAutosave } from '../io/autosave';
import type { UpdateService } from '../pwa/updates';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { useStore } from '../utils/store';
import { Viewer3DView } from '../viewer3d/Viewer3DView';
import { canPrepareVisit } from '../viewer3d/viewServices';
import { isHandheld } from '../utils/device';
import { AppContext, useServices } from './AppContext';
import { BusyBar } from './BusyBar';
import { FileReadySheet } from './FileReadySheet';
import { useEntrance, useExitTransition, WELCOME_EXIT_MS } from './motion';
import {
  COMPACT_QUERY,
  layoutChosen,
  loadSettings,
  markLayoutChosen,
  loadTheme,
  loadThemeSetting,
  dropFailedUltra,
  loadViewPreferences,
  markHintSeen,
  markWelcomeSeen,
  resolveStartView,
  saveSettings,
  saveViewPreferences,
  shouldShowWelcome,
  systemTheme,
  welcomeSeen,
} from './preferences';
import { SidePanel } from './SidePanel';
import { StatusBar } from './StatusBar';
import { Toast } from './Toast';
import { ToolHint } from './ToolHint';
import { ToolOptions } from './ToolOptions';
import { ToolRail } from './ToolRail';
import { openFile, TopBar } from './TopBar';
import { Tour, type TourResult } from './Tour';
import { beginTour, endTour, type TourSession } from './tourSteps';
import { UpdateBanner, VersionLine } from './UpdateBanner';
import { WelcomeDialog } from './WelcomeDialog';
import { PlotDialog } from './PlotDialog';
import { startAerialLoader } from '../editor2d/aerialLoader';
import type { ProjectMode } from '../model/types';
import type { UiLayout } from '../editor2d/editorState';
import { AreaRail, AreaStrip, AreaTabs } from './AreaBar';
import { LayoutChoice } from './LayoutChoice';
import { useMediaQuery } from './useMediaQuery';
import { areaOfTool } from './workAreas';

interface Startup {
  readonly services: EditorServices;
  /** Greet with the welcome screen (continue / tutorial, new drawing, open a file). */
  readonly showWelcome: boolean;
  /** Ultra did not finish loading last time (see dropFailedUltra). */
  readonly ultraFailed: boolean;
}

function createStartup(): Startup {
  const settings = loadSettings();
  const ultraFailed = dropFailedUltra();
  const saved = loadAutosave();
  // "Leerer Plan": keep a copy of the last plan before it is overwritten (restorable in the settings)
  const startEmpty = settings.startup === 'new' && saved !== null && hasContent(saved);
  if (startEmpty) backupAutosave();
  const project = startEmpty ? createEmptyProject() : (saved ?? createEmptyProject());
  const compact = window.matchMedia(COMPACT_QUERY).matches;
  const hasSavedPlan = saved !== null && hasContent(saved);
  const showWelcome = shouldShowWelcome(settings.startup, welcomeSeen(), hasSavedPlan);
  // Someone who already has a plan is no newcomer
  if (hasSavedPlan) markWelcomeSeen();
  const services: EditorServices = {
    project: new ProjectStore(project),
    editor: new EditorStore(project.floors[0]?.id ?? '', {
      theme: loadTheme(),
      viewMode: resolveStartView(settings.startView, compact),
      startTool: settings.startTool,
      layout: settings.layout,
      lookSensitivity: settings.lookSensitivity,
      furnished: settings.furnished,
      landscape: settings.landscape,
      ...loadViewPreferences(),
    }),
  };
  return { services, showWelcome, ultraFailed };
}

export function App({ updates }: { updates: UpdateService }) {
  const [startup] = useState(createStartup);
  const services = startup.services;
  const [helpRequested, setHelpRequested] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(startup.showWelcome);
  // "Später" on the update notice: it stays away until the next start (on the welcome screen and after it)
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [tour, setTour] = useState<TourSession | null>(null);
  // "Wie möchtest du arbeiten?": before the tutorial, and once for everyone who has not chosen yet
  const [layoutAsk, setLayoutAsk] = useState<'tour' | 'start' | null>(null);
  const [layoutAsked, setLayoutAsked] = useState(layoutChosen);
  const layout = useStore(services.editor, (s) => s.layout);
  const compact = useMediaQuery(COMPACT_QUERY);
  const areaClass = useStore(services.editor, (s) => s.workArea);
  const theme = useStore(services.editor, (s) => s.theme);
  const viewing = useStore(services.editor, (s) => s.viewMode === '3d');
  const walking = useStore(services.editor, (s) => s.walking);
  const plotDialogOpen = useStore(services.editor, (s) => s.plotDialogOpen);
  const closePlotDialog = useCallback(() => services.editor.set({ plotDialogOpen: false }), [services]);
  const entering = useEntrance();
  const welcome = useExitTransition(welcomeOpen, WELCOME_EXIT_MS);
  // Told once the welcome screen no longer covers it
  const ultraNotice = useRef(startup.ultraFailed);
  useEffect(() => {
    if (welcomeOpen || !ultraNotice.current) return;
    ultraNotice.current = false;
    services.editor.notify('„Ultra“ wurde beim letzten Mal nicht fertig geladen. Die Besichtigung startet deshalb mit „Hoch“.');
  }, [welcomeOpen, services]);

  useEffect(() => startAutosave(services.project), [services]);
  // Aerial photo of the real plot (online projects): loaded in the background whenever plot or switch change
  useEffect(() => startAerialLoader(services), [services]);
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
      const preferences = services.editor.viewPreferences;
      const key = JSON.stringify(preferences);
      if (key === previous) return;
      previous = key;
      saveViewPreferences(preferences);
    });
  }, [services]);
  const closeWelcome = useCallback(() => {
    markWelcomeSeen();
    setWelcomeOpen(false);
  }, []);
  // The tutorial first asks how the user wants to work, then explains that layout
  const startTour = useCallback(() => {
    closeWelcome();
    setLayoutAsk('tour');
  }, [closeWelcome]);
  const chooseLayout = useCallback(
    (chosen: UiLayout) => {
      saveSettings({ ...loadSettings(), layout: chosen });
      markLayoutChosen();
      setLayoutAsked(true);
      services.editor.set({ layout: chosen });
      if (layoutAsk === 'tour') setTour(beginTour(services));
      setLayoutAsk(null);
    },
    [layoutAsk, services],
  );
  const cancelLayout = useCallback(() => {
    // Closing the question at the first start keeps "Klassisch"; it is not asked again (the settings have it)
    if (layoutAsk === 'start') markLayoutChosen();
    setLayoutAsked(true);
    setLayoutAsk(null);
  }, [layoutAsk]);
  // Ask once at the first start, as soon as the welcome screen is gone
  useEffect(() => {
    if (!layoutAsked && !welcomeOpen && !tour && layoutAsk === null) setLayoutAsk('start');
  }, [layoutAsked, welcomeOpen, tour, layoutAsk]);
  // "Arbeitsbereiche": a tool chosen by its key (W, T, G …) brings its area along
  useEffect(
    () =>
      services.editor.subscribe(() => {
        const { layout: current, tool, workArea, siteKind } = services.editor.get();
        if (current !== 'areas') return;
        const area = areaOfTool(tool, workArea, siteKind);
        if (area !== workArea) services.editor.set({ workArea: area });
      }),
    [services],
  );
  // A panel group that was asked for but is not on screen must not open by surprise later
  useEffect(() => {
    let timer = 0;
    const unsubscribe = services.editor.subscribe(() => {
      if (services.editor.get().panelFocus === null || timer) return;
      timer = window.setTimeout(() => {
        timer = 0;
        if (services.editor.get().panelFocus !== null) services.editor.set({ panelFocus: null });
      }, 1500);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [services]);
  const startDrawing = useCallback(
    (name: string, mode: ProjectMode) => {
      // The last plan stays restorable ("Einstellungen › Vorherigen Grundriss wiederherstellen")
      if (hasContent(services.project.project)) backupAutosave();
      newNamedProject(services, name, mode);
      closeWelcome();
      // The wall tool explains itself with its tip the first time
      services.editor.set({ tool: 'wall' });
      if (mode === 'online') {
        // Online projects start with the plot search (the dialog is the feedback); drawing walls comes after
        services.editor.set({ plotDialogOpen: true });
      } else {
        services.editor.notify(`„${services.project.project.name}“ angelegt – zeichne die erste Wand`);
      }
    },
    [closeWelcome, services],
  );
  const openFromWelcome = useCallback(async () => {
    if (hasContent(services.project.project)) backupAutosave();
    const opened = await openFile(services);
    if (opened) closeWelcome();
    return opened;
  }, [closeWelcome, services]);
  const finishTour = useCallback(
    ({ emptyPlan, reachedStep }: TourResult) => {
      if (!tour) return;
      endTour(services, tour, emptyPlan);
      // Tools the tour already explained: their first-use tips would only repeat it
      for (const step of tour.steps.slice(0, reachedStep + 1)) if (step.tool) markHintSeen(step.tool);
      if (emptyPlan) services.editor.notify('Leerer Plan – viel Spaß beim Zeichnen!');
      else if (tour.loadedSample) services.editor.notify('Das Beispielhaus bleibt offen. Einen leeren Plan gibt es im Menü unter „Neues Projekt“.');
      setTour(null);
    },
    [services, tour],
  );

  // Layout effect: runs before the browser paints, so a theme change never shows one frame in the old colours
  useLayoutEffect(() => applyTheme(theme), [theme]);

  return (
    <AppContext.Provider value={services}>
      <div
        className={`app${viewing ? ' viewing' : ''} layout-${layout}${layout === 'areas' ? ` area-${areaClass}` : ''}${layout === 'areas' && !compact && areaClass === 'furnish' ? ' catalog-left' : ''}${walking ? ' walking' : ''}${tour ? ' touring' : ''}${entering ? ' entering' : ''}`}
      >
        <TopBar onHelp={() => setHelpRequested(true)} onStartTour={startTour} updates={updates} />
        {!viewing && (layout === 'classic' ? <ToolRail /> : compact ? <AreaTabs placement="bottom" /> : <AreaRail />)}
        <Workspace services={services} compact={compact}>
          {!tour && !welcomeOpen && <ToolHint forceOpen={helpRequested} onClose={() => setHelpRequested(false)} />}
        </Workspace>
        {!viewing && <><SidePanel /><StatusBar /></>}
        <Toast />
        <FileReadySheet />
        {!welcome.present && <UpdateBanner updates={updates} dismissed={updateDismissed} onDismiss={() => setUpdateDismissed(true)} />}
        {welcome.present && (
          <WelcomeDialog
            leaving={welcome.leaving}
            project={services.project.project}
            onContinue={closeWelcome}
            onTutorial={startTour}
            onNew={startDrawing}
            onOpen={openFromWelcome}
            onDismiss={closeWelcome}
            update={
              <>
                <UpdateBanner updates={updates} dismissed={updateDismissed} onDismiss={() => setUpdateDismissed(true)} inline />
                <VersionLine updates={updates} />
              </>
            }
          />
        )}
        {plotDialogOpen && !tour && <PlotDialog onClose={closePlotDialog} />}
        {tour && <Tour session={tour} onClose={finishTour} />}
        {layoutAsk && <LayoutChoice current={layout} purpose={layoutAsk} onChoose={chooseLayout} onCancel={cancelLayout} />}
      </div>
    </AppContext.Provider>
  );
}

const VISIT_START_DELAY_MS = 1500;

/**
 * The 3D views. Phones, tablets and small PCs have one, which is the split view or the visit. Other PCs keep
 * a visit of its own ready behind the plan, so the tab "3D" opens without waiting.
 */
function Views3D() {
  const { editor } = useServices();
  const viewMode = useStore(editor, (s) => s.viewMode);
  const [prepared] = useState(() =>
    canPrepareVisit({
      handheld: isHandheld(),
      memory: (navigator as { deviceMemory?: number }).deviceMemory,
      cores: navigator.hardwareConcurrency,
      mode: import.meta.env.MODE,
    }),
  );
  const [visitWanted, setVisitWanted] = useState(false);
  useEffect(() => {
    if (!prepared || visitWanted) return;
    if (viewMode === '3d') {
      setVisitWanted(true);
      return;
    }
    // Ultra is heavy work for the graphics card: never on its own, only once "3D" is opened
    if (editor.visitState.ultra) return;
    // The start of the app comes first
    const timer = setTimeout(() => setVisitWanted(true), VISIT_START_DELAY_MS);
    return () => clearTimeout(timer);
  }, [prepared, visitWanted, viewMode, editor]);
  if (!prepared) return viewMode === '2d' ? null : <Viewer3DView />;
  return (
    <>
      {(viewMode === 'split' || (viewMode === '3d' && editor.visitOrigin === 'split')) && <Viewer3DView key="planner" role="planner" />}
      {(visitWanted || viewMode === '3d') && <Viewer3DView key="visit" role="visit" />}
    </>
  );
}

function Workspace({ services, compact, children }: { services: EditorServices; compact: boolean; children: React.ReactNode }) {
  const viewMode = useStore(services.editor, (s) => s.viewMode);
  const tool = useStore(services.editor, (s) => s.tool);
  const areaStrip = useStore(services.editor, (s) => s.layout === 'areas') && compact;
  // The 2D editor stays mounted (hidden in 3D mode) to preserve the viewport. Editing shortcuts are suspended.
  return (
    <main className={`workspace view-${viewMode}`}>
      {/* Keyed by tool: the options of a new tool slide in (styles.css, "motion") */}
      {areaStrip && viewMode !== '3d' && <AreaStrip />}
      {viewMode !== '3d' && <ToolOptions key={tool} />}
      <div className="views">
        <BusyBar busy={services.editor.busy} />
        <Editor2D />
        <Views3D />
        {viewMode !== '3d' && <div className="overlay-top">{children}</div>}
      </div>
    </main>
  );
}
