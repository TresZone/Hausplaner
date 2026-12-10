import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newNamedProject, renameProject, type EditorServices } from '../editor2d/actions';
import { EditorStore, type ToolId } from '../editor2d/editorState';
import { hasContent } from '../io/autosave';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { createSampleProject } from '../model/sampleProject';
import { UpdateService } from '../pwa/updates';
import { AppContext } from '../ui/AppContext';
import { markWelcomeSeen, shouldShowWelcome, welcomeSeen } from '../ui/preferences';
import { SettingsDialog } from '../ui/SettingsDialog';
import { groupButtonFace, groupOfTool, TOOL_GROUPS, TOOLS } from '../ui/ToolRail';
import {
  applyTourStep,
  beginTour,
  endTour,
  highlightFrame,
  MIN_CARD_HEIGHT,
  SELECTED_ROOM_TARGET,
  placeTourCard,
  placeTourCardSafe,
  type Rect,
  SPOT_EDGE,
  selectedRoomRect,
  stepText,
  TOUR_STEPS,
  type TourStep,
  viewForStep,
  visiblePart,
} from '../ui/tourSteps';
import { motionDuration, prefersReducedMotion } from '../ui/motion';
import { planSummary, WelcomeDialog } from '../ui/WelcomeDialog';
import { UpdateBanner } from '../ui/UpdateBanner';
import { DGM_DOWNLOAD_URL, TerrainSection } from '../ui/TerrainSection';

function services(project = createEmptyProject()): EditorServices {
  return { project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) };
}

const step = (id: string): TourStep => {
  const found = TOUR_STEPS.find((s) => s.id === id);
  if (!found) throw new Error(`step ${id} missing`);
  return found;
};

afterEach(() => vi.unstubAllGlobals());

describe('welcome screen', () => {
  it('shows at every start with the setting "Startbildschirm" (the default)', () => {
    expect(shouldShowWelcome('welcome', false, false)).toBe(true);
    expect(shouldShowWelcome('welcome', true, true)).toBe(true);
  });

  it('with the other settings only once, for a newcomer without a plan', () => {
    for (const startup of ['restore', 'new'] as const) {
      expect(shouldShowWelcome(startup, false, false)).toBe(true);
      expect(shouldShowWelcome(startup, true, false)).toBe(false);
      expect(shouldShowWelcome(startup, false, true)).toBe(false);
    }
  });

  it('remembers in the browser that it was shown', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    expect(welcomeSeen()).toBe(false);
    markWelcomeSeen();
    expect(welcomeSeen()).toBe(true);
  });

  it('still works when the browser blocks storage (private mode)', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(welcomeSeen()).toBe(false);
    expect(() => markWelcomeSeen()).not.toThrow();
  });

  const welcome = (project = createEmptyProject()) =>
    renderToStaticMarkup(
      createElement(WelcomeDialog, {
        project,
        onContinue: () => undefined,
        onTutorial: () => undefined,
        onNew: () => undefined,
        onOpen: () => Promise.resolve(false),
        onDismiss: () => undefined,
      }),
    );

  it('first start: tutorial on top, then new drawing and loading a file', () => {
    const html = welcome();
    expect(html).toContain('Willkommen!');
    const tutorial = html.indexOf('Tutorial starten');
    const draw = html.indexOf('Neue Zeichnung');
    const load = html.indexOf('Datei laden');
    expect(tutorial).toBeGreaterThan(0);
    expect(draw).toBeGreaterThan(tutorial);
    expect(load).toBeGreaterThan(draw);
    expect(html).not.toContain('Weitermachen');
  });

  it('with a house: "Weitermachen mit <name>" on top, the tutorial as a link below', () => {
    const html = welcome({ ...createSampleProject(), name: 'Haus am See' });
    expect(html).toContain('Willkommen zurück');
    const resume = html.indexOf('Weitermachen mit „Haus am See“');
    const draw = html.indexOf('Neue Zeichnung');
    const load = html.indexOf('Datei laden');
    const tutorial = html.indexOf('Tutorial starten');
    expect(resume).toBeGreaterThan(0);
    expect(draw).toBeGreaterThan(resume);
    expect(load).toBeGreaterThan(draw);
    expect(tutorial).toBeGreaterThan(load);
    expect(html).toContain('class="plan-preview"');
  });

  it('describes the plan in a few words', () => {
    expect(planSummary(createEmptyProject())).toBe('1 Geschoss');
    expect(planSummary(createSampleProject())).toMatch(/^2 Geschosse · \d+ Räume · [\d,]+ m²$/);
  });

  it('starts a new drawing with the chosen name, and the name can be changed later (with undo)', () => {
    const app = services(createSampleProject());
    newNamedProject(app, '  Haus am See ');
    expect(app.project.project.name).toBe('Haus am See');
    expect(hasContent(app.project.project)).toBe(false);
    newNamedProject(app, '   ');
    expect(app.project.project.name).toBe('Mein Haus');

    renameProject(app, 'Ferienhaus');
    expect(app.project.project.name).toBe('Ferienhaus');
    renameProject(app, '  ');
    expect(app.project.project.name).toBe('Ferienhaus');
    app.project.undo();
    expect(app.project.project.name).toBe('Mein Haus');
  });

  it('lets the tutorial be started again from the settings', () => {
    const updates = new UpdateService({ container: null, reload: () => undefined, isOnline: () => true, now: () => 0 });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
    const html = renderToStaticMarkup(
      createElement(
        AppContext.Provider,
        { value: services() },
        createElement(SettingsDialog, { onClose: () => undefined, updates, onStartTour: () => undefined }),
      ),
    );
    expect(html).toContain('Tutorial starten');
  });
});

describe('tool bar on phones', () => {
  it('puts every tool into exactly one of four groups', () => {
    expect(TOOL_GROUPS).toHaveLength(4);
    for (const tool of TOOLS) {
      expect(TOOL_GROUPS.filter((group) => group.tools.includes(tool.id))).toHaveLength(1);
    }
    expect(groupOfTool('wall').id).toBe('build');
    expect(groupOfTool('door').id).toBe('build');
    expect(groupOfTool('window').id).toBe('build');
    expect(groupOfTool('stairs').id).toBe('build');
    expect(groupOfTool('furniture').id).toBe('furniture');
  });

  it('leaves big buttons even on a small phone (360 px wide)', () => {
    const buttonWidth = (360 - 12) / TOOL_GROUPS.length;
    expect(buttonWidth).toBeGreaterThanOrEqual(80);
  });

  it('shows the active building tool on the "Bauen" button, otherwise the group name', () => {
    const build = TOOL_GROUPS.find((group) => group.id === 'build')!;
    expect(groupButtonFace(build, 'door', 'wall')).toEqual({ icon: 'door', label: 'Tür' });
    expect(groupButtonFace(build, 'select', 'window')).toEqual({ icon: 'window', label: 'Bauen' });
    expect(groupButtonFace(build, 'select', 'furniture')).toEqual({ icon: 'wall', label: 'Bauen' });
    const select = TOOL_GROUPS.find((group) => group.id === 'select')!;
    expect(groupButtonFace(select, 'wall', 'wall')).toEqual({ icon: 'select', label: 'Auswählen' });
  });
});

describe('guided tour', () => {
  it('covers the whole app', () => {
    const ids = TOUR_STEPS.map((s) => s.id);
    for (const topic of ['menu', 'views', 'tools', 'wall', 'openings', 'rooms', 'properties', 'undo', 'floors', 'stairs', 'furniture', 'site', 'view3d', 'realistic', 'walk', 'photo', 'save', 'done']) {
      expect(ids).toContain(topic);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has a text for mouse and touch, phone and big screen', () => {
    for (const s of TOUR_STEPS) {
      for (const touch of [false, true]) {
        for (const compact of [false, true]) {
          const text = stepText(s, { touch, compact });
          expect(text.length).toBeGreaterThan(40);
          expect(text).not.toMatch(/undefined|\$\{/);
        }
      }
    }
    expect(stepText(step('wall'), { touch: false, compact: false })).toContain('Doppelklick');
    expect(stepText(step('wall'), { touch: true, compact: true })).toContain('„Bauen“');
  });

  it('only points at parts of the app that are marked for it', () => {
    const sources = import.meta.glob(['../ui/*.tsx', '../editor2d/*.tsx', '../viewer3d/*.tsx'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>;
    const marked = new Set<string>();
    for (const text of Object.values(sources)) {
      for (const match of text.matchAll(/data-tour="([^"]+)"/g)) marked.add(match[1]!);
      // Panel groups pass their target on (<PanelGroup tour="plot">)
      for (const match of text.matchAll(/<PanelGroup[^>]*\stour="([^"]+)"/g)) marked.add(match[1]!);
    }
    // Marked with a template in ToolRail.tsx
    for (const tool of TOOLS) marked.add(`tool-${tool.id}`);
    for (const group of TOOL_GROUPS) marked.add(`tool-group-${group.id}`);
    // Not an element: the tour finds the selected room in the plan itself
    marked.add(SELECTED_ROOM_TARGET);
    for (const s of TOUR_STEPS) for (const target of s.targets ?? []) expect(marked, `${s.id}: ${target}`).toContain(target);
  });

  it('opens the sample house for an empty plan and offers to start empty afterwards', () => {
    const app = services();
    app.editor.set({ tool: 'wall', viewMode: '2d' });
    const session = beginTour(app);
    expect(session.loadedSample).toBe(true);
    expect(hasContent(app.project.project)).toBe(true);

    applyTourStep(app, step('view3d'), true);
    expect(app.editor.get().viewMode).toBe('3d');

    endTour(app, session, true);
    expect(hasContent(app.project.project)).toBe(false);
    expect(app.editor.get().tool).toBe('wall');
    expect(app.editor.get().viewMode).toBe('2d');
  });

  it('never replaces a plan the user drew', () => {
    const own = createSampleProject();
    const app = services({ ...own, name: 'Mein Haus' });
    const session = beginTour(app);
    expect(session.loadedSample).toBe(false);
    endTour(app, session, true);
    expect(app.project.project.name).toBe('Mein Haus');
    expect(hasContent(app.project.project)).toBe(true);
  });

  it('switches tool, view and selection for a step', () => {
    const app = services(createSampleProject());
    applyTourStep(app, step('stairs'), false);
    expect(app.editor.get().tool).toBe<ToolId>('stairs');

    applyTourStep(app, step('rooms'), false);
    const state = app.editor.get();
    expect(state.tool).toBe('select');
    expect(state.selectedIds).toHaveLength(1);
    const floor = app.project.project.floors.find((f) => f.id === state.activeFloorId)!;
    expect(floor.rooms.map((room) => room.id)).toContain(state.selectedIds[0]);

    applyTourStep(app, step('wall'), false);
    expect(app.editor.get().selectedIds).toEqual([]);
  });

  it('shows the plan or the 3D view as a step needs it', () => {
    expect(viewForStep('plan', '3d', true)).toBe('2d');
    expect(viewForStep('plan', '3d', false)).toBe('split');
    expect(viewForStep('plan', 'split', false)).toBe('split');
    expect(viewForStep('3d', '2d', false)).toBe('split');
    expect(viewForStep('3d', '2d', true)).toBe('3d');
    expect(viewForStep('3d', 'split', true)).toBe('3d');
    expect(viewForStep(undefined, '2d', true)).toBe('2d');
  });
});

describe('tour card position', () => {
  const viewport = { width: 390, height: 844 };
  const card = { width: 366, height: 220 };
  const overlaps = (a: Rect, b: Rect) =>
    Math.min(a.left + a.width, b.left + b.width) > Math.max(a.left, b.left) &&
    Math.min(a.top + a.height, b.top + b.height) > Math.max(a.top, b.top);
  const cardRect = (placement: ReturnType<typeof placeTourCard>, size: { width: number; height: number }): Rect => ({
    left: placement.left,
    top: placement.top,
    width: size.width,
    height: Math.min(size.height, placement.maxHeight),
  });

  it('is centered without an element', () => {
    expect(placeTourCard(null, card, viewport)).toMatchObject({ left: 12, top: 312, spot: null });
  });

  it('goes below an element at the top and above the tool bar at the bottom', () => {
    const menu = { left: 6, top: 6, width: 44, height: 44 };
    expect(placeTourCard(menu, card, viewport).top).toBe(64);
    const toolbar = { left: 0, top: 776, width: 390, height: 68 };
    const above = placeTourCard(toolbar, card, viewport);
    expect(above.top + card.height).toBeLessThanOrEqual(toolbar.top);
  });

  it('goes beside a tall element on a big screen', () => {
    const rail = { left: 0, top: 60, width: 84, height: 770 };
    const position = placeTourCard(rail, { width: 400, height: 220 }, { width: 1400, height: 860 });
    expect(position.left).toBeGreaterThanOrEqual(84);
  });

  it('never covers the element: a too tall card gets a scrolling text instead (small phone)', () => {
    const small = { width: 375, height: 548 };
    const tall = { width: 351, height: 500 };
    const toolbar = { left: 0, top: 480, width: 375, height: 68 };
    const placement = placeTourCard(toolbar, tall, small);
    expect(placement.maxHeight).toBeLessThan(tall.height);
    expect(placement.maxHeight).toBeGreaterThanOrEqual(MIN_CARD_HEIGHT);
    expect(overlaps(cardRect(placement, tall), toolbar)).toBe(false);
  });

  it('never covers any element that leaves room for it – checked on many places and phone sizes', () => {
    const sizes = [
      { width: 375, height: 548 },
      { width: 390, height: 664 },
      { width: 360, height: 740 },
      { width: 667, height: 375 },
      { width: 1024, height: 640 },
    ];
    for (const view of sizes) {
      const size = { width: Math.min(400, view.width - 24), height: 260 };
      for (let top = 0; top < view.height - 40; top += 37) {
        for (const height of [44, 68, 120]) {
          for (const [left, width] of [[0, 64], [8, 44], [0, view.width], [view.width - 60, 52]] as const) {
            const target = { left, top, width, height: Math.min(height, view.height - top) };
            const placement = placeTourCard(target, size, view);
            const rect = cardRect(placement, size);
            // A target too big to leave room is trimmed to its free part: that part must stay free
            const highlighted = placement.spot ?? target;
            expect(overlaps(rect, highlighted), JSON.stringify({ view, target })).toBe(false);
            expect(rect.top).toBeGreaterThanOrEqual(0);
            expect(rect.top + rect.height).toBeLessThanOrEqual(view.height);
          }
        }
      }
    }
  });

  it('docks at the edge for an element as big as the screen and highlights only the free part', () => {
    const plan = { left: 0, top: 120, width: 390, height: 640 };
    const placement = placeTourCard(plan, card, viewport);
    const rect = cardRect(placement, card);
    expect(rect.top).toBeGreaterThanOrEqual(12);
    expect(rect.top + rect.height).toBeLessThanOrEqual(viewport.height - 12);
    expect(placement.spot).not.toBeNull();
    expect(overlaps(rect, placement.spot!)).toBe(false);
  });

  it('docks at the side when held sideways, keeping the card readable', () => {
    const view3d = { left: 64, top: 48, width: 686, height: 294 };
    const size = { width: 320, height: 200 };
    const placement = placeTourCard(view3d, size, { width: 750, height: 342 });
    expect(placement.maxHeight).toBeGreaterThanOrEqual(size.height);
    expect(overlaps(cardRect(placement, size), placement.spot!)).toBe(false);
  });

  it('only highlights the part of an element that is on screen', () => {
    expect(visiblePart({ left: 0, top: 700, width: 390, height: 500 }, viewport)).toEqual({ left: 0, top: 700, width: 390, height: 144 });
    expect(visiblePart({ left: 0, top: 900, width: 390, height: 500 }, viewport)).toBeNull();
    expect(visiblePart({ left: 10, top: 10, width: 0, height: 0 }, viewport)).toBeNull();
  });

  it('finds the selected room on screen (rooms step)', () => {
    const app = services(createSampleProject());
    applyTourStep(app, step('rooms'), true);
    app.editor.set({ view: { scale: 0.5, offsetX: 0, offsetY: 0 } });
    const canvas = { left: 0, top: 100, width: 390, height: 600 };
    const rect = selectedRoomRect(app, canvas)!;
    expect(rect).not.toBeNull();
    expect(rect.top).toBeGreaterThanOrEqual(canvas.top);
    expect(rect.top + rect.height).toBeLessThanOrEqual(canvas.top + canvas.height);
    app.editor.set({ selectedIds: [] });
    expect(selectedRoomRect(app, canvas)).toBeNull();
  });
});

describe('tour highlight frame', () => {
  const phone = { width: 390, height: 844 };
  const notch = { top: 47, right: 0, bottom: 34, left: 0 };
  const inside = (frame: Rect, insets = { top: 0, right: 0, bottom: 0, left: 0 }) => {
    expect(frame.left).toBeGreaterThanOrEqual(insets.left + SPOT_EDGE);
    expect(frame.top).toBeGreaterThanOrEqual(insets.top + SPOT_EDGE);
    expect(frame.left + frame.width).toBeLessThanOrEqual(phone.width - insets.right - SPOT_EDGE);
    expect(frame.top + frame.height).toBeLessThanOrEqual(phone.height - insets.bottom - SPOT_EDGE);
  };

  it('keeps the frame around a corner button fully on screen', () => {
    // Regression: the padded frame around the house button at the top left ran off the screen.
    const frame = highlightFrame({ left: 4, top: 50, width: 44, height: 44 }, phone, notch);
    expect(frame).not.toBeNull();
    inside(frame!, notch);
  });

  it('keeps the frame around the bottom toolbar above the home indicator', () => {
    const toolbar = { left: 0, top: 744, width: 390, height: 100 };
    const frame = highlightFrame(toolbar, phone, notch);
    expect(frame).not.toBeNull();
    inside(frame!, notch);
  });

  it('pads a target in the middle of the screen evenly', () => {
    expect(highlightFrame({ left: 100, top: 200, width: 50, height: 40 }, phone)).toEqual({
      left: 94,
      top: 194,
      width: 62,
      height: 52,
    });
  });

  it('stays inside the safe area for random targets', () => {
    for (let i = 0; i < 200; i++) {
      const left = ((i * 37) % 420) - 15;
      const top = ((i * 53) % 880) - 20;
      const frame = highlightFrame({ left, top, width: 20 + ((i * 13) % 300), height: 20 + ((i * 7) % 200) }, phone, notch);
      if (frame) inside(frame, notch);
    }
  });

  it('places the card inside the safe area', () => {
    const card = { width: 366, height: 200 };
    const toolbar = highlightFrame({ left: 0, top: 744, width: 390, height: 100 }, phone, notch);
    const placement = placeTourCardSafe(toolbar, card, phone, notch);
    expect(placement.top).toBeGreaterThanOrEqual(notch.top);
    expect(placement.top + card.height).toBeLessThanOrEqual(toolbar!.top);
    const intro = placeTourCardSafe(null, card, phone, notch);
    expect(intro.top).toBeGreaterThanOrEqual(notch.top);
    expect(intro.top + card.height).toBeLessThanOrEqual(phone.height - notch.bottom);
  });
});

describe('animations', () => {
  const welcome = (leaving: boolean) =>
    renderToStaticMarkup(
      createElement(WelcomeDialog, {
        project: createSampleProject(),
        leaving,
        onContinue: () => undefined,
        onTutorial: () => undefined,
        onNew: () => undefined,
        onOpen: () => Promise.resolve(false),
        onDismiss: () => undefined,
      }),
    );

  it('fades the welcome screen out and ignores taps while it does', () => {
    expect(welcome(false)).not.toContain('leaving');
    const html = welcome(true);
    expect(html).toContain('welcome-backdrop leaving');
    expect(html).toContain('inert');
  });

  it('draws the walls of the plan preview one after another', () => {
    const html = welcome(false);
    const walls = html.match(/class="plan-preview-wall"/g) ?? [];
    expect(walls.length).toBeGreaterThan(3);
    const delays = [...html.matchAll(/animation-delay:([\d.]+)s/g)].map((m) => Number(m[1]));
    expect(delays.length).toBe(walls.length);
    expect(delays).toEqual([...delays].sort((a, b) => a - b));
    expect(Math.max(...delays)).toBeLessThan(1);
    expect(html).toContain('stroke-dasharray');
  });

  it('skips waiting for animations when the device asks for less motion', () => {
    expect(prefersReducedMotion()).toBe(false);
    expect(motionDuration(200)).toBe(200);
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query.includes('reduce') }) });
    expect(prefersReducedMotion()).toBe(true);
    expect(motionDuration(200)).toBe(0);
  });
});

describe('new version notice on the welcome screen', () => {
  const readyUpdates = () => {
    const updates = new UpdateService({ container: null, reload: () => undefined, isOnline: () => true, now: () => 0 });
    updates.set({ state: 'ready' });
    return updates;
  };
  const render = (dismissed: boolean) =>
    renderToStaticMarkup(
      createElement(WelcomeDialog, {
        project: createEmptyProject(),
        onContinue: () => undefined,
        onTutorial: () => undefined,
        onNew: () => undefined,
        onOpen: () => Promise.resolve(false),
        onDismiss: () => undefined,
        update: createElement(UpdateBanner, { updates: readyUpdates(), dismissed, onDismiss: () => undefined, inline: true }),
      }),
    );

  it('sits at the bottom of the welcome card, below the logo and the choices', () => {
    const html = render(false);
    expect(html).toContain('update-banner inline');
    expect(html.indexOf('Neue Version verfügbar')).toBeGreaterThan(html.indexOf('Datei laden'));
    expect(html.indexOf('Neue Version verfügbar')).toBeGreaterThan(html.indexOf('welcome-logo'));
  });

  it('stays away after "Später"', () => {
    expect(render(true)).not.toContain('Neue Version');
  });
});

describe('download link for the terrain model', () => {
  it('links the download center of Hessen from the panel section "Gelände"', () => {
    const html = renderToStaticMarkup(createElement(TerrainSection, { services: services(createSampleProject()) }));
    expect(html).toContain(`href="${DGM_DOWNLOAD_URL.replace(/&/g, '&amp;')}"`);
    expect(html).toContain('target="_blank"');
    expect(DGM_DOWNLOAD_URL).toMatch(/^https:\/\/gds\.hessen\.de\/.*DGM1/);
  });
});
