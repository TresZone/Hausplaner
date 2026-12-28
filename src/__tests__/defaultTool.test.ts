import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadProject, loadSample, newNamedProject, newProject, type EditorServices } from '../editor2d/actions';
import { EditorController } from '../editor2d/EditorController';
import { DEFAULT_TOOL, EditorStore } from '../editor2d/editorState';
import { FRESH_START_AFTER_MS, newPlanMessage, watchFreshStart } from '../editor2d/startTool';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';

function freshServices(): EditorServices {
  const project = createEmptyProject();
  return { project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) };
}

describe('default tool', () => {
  it('is "select", so a first tap never draws a wall', () => {
    expect(DEFAULT_TOOL).toBe('select');
  });

  it('is active when the app starts', () => {
    expect(freshServices().editor.get().tool).toBe('select');
  });

  it('comes back after a new project', () => {
    const services = freshServices();
    services.editor.set({ tool: 'wall' });
    newProject(services);
    expect(services.editor.get().tool).toBe('select');
  });

  it('comes back after loading the example house', () => {
    const services = freshServices();
    services.editor.set({ tool: 'door' });
    loadSample(services);
    expect(services.editor.get().tool).toBe('select');
  });

  it('comes back after opening a file and drops a pending furniture item', () => {
    const services = freshServices();
    services.editor.set({ tool: 'furniture', placingItemId: 'sofa' });
    loadProject(services, createEmptyProject());
    expect(services.editor.get().tool).toBe('select');
    expect(services.editor.get().placingItemId).toBeNull();
  });

  it('stays active after "Neue Zeichnung" on the welcome screen (bug: it switched to the wall tool)', () => {
    const services = freshServices();
    newNamedProject(services, 'Haus am See');
    expect(services.editor.get().tool).toBe('select');
    expect(newPlanMessage(services, 'classic', false)).toBe('„Haus am See“ angelegt. Weiter mit „Wand“.');
    expect(newPlanMessage(services, 'classic', true)).toContain('„Bauen“');
    expect(newPlanMessage(services, 'areas', true)).toContain('„Wand“');
  });

  it('is never overruled by the app itself: no screen sets the wall tool on its own', () => {
    const sources = import.meta.glob('../{ui,editor2d}/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const allowed = '../ui/tourSteps.ts'; // the tutorial shows the wall tool and puts it away at the end
    expect(Object.keys(sources)).toContain('../ui/App.tsx');
    for (const [file, text] of Object.entries(sources)) {
      if (file !== allowed) expect(text, file).not.toMatch(/set\(\{[^}]*tool: 'wall'/);
    }
  });
});

describe('opening the app again', () => {
  /** App in the background for `ms`, then in front again. */
  function away(services: EditorServices, ms: number): void {
    let listener = () => undefined as void;
    let time = 1000;
    const source = {
      visibilityState: 'visible',
      addEventListener: (_: string, added: () => void) => void (listener = added),
      removeEventListener: () => undefined,
    };
    watchFreshStart(services, source, () => time);
    source.visibilityState = 'hidden';
    listener();
    time += ms;
    source.visibilityState = 'visible';
    listener();
  }

  it('starts with "select" when the phone kept the app open with the wall tool', () => {
    const services = freshServices();
    services.editor.set({ tool: 'wall' });
    away(services, FRESH_START_AFTER_MS);
    expect(services.editor.get().tool).toBe('select');
  });

  it('keeps the tool after a quick look at another app', () => {
    const services = freshServices();
    services.editor.set({ tool: 'wall' });
    away(services, FRESH_START_AFTER_MS - 1);
    expect(services.editor.get().tool).toBe('wall');
  });

  it('keeps a started garden area', () => {
    const services = freshServices();
    services.editor.set({ tool: 'site', siteDraftPoints: 2 });
    away(services, FRESH_START_AFTER_MS);
    expect(services.editor.get().tool).toBe('site');
  });

  it('uses the start tool from the settings', () => {
    const services = freshServices();
    services.editor.set({ tool: 'wall', startTool: 'furniture' });
    away(services, FRESH_START_AFTER_MS);
    expect(services.editor.get().tool).toBe('furniture');
  });
});

describe('keys while a dialog is open', () => {
  afterEach(() => vi.unstubAllGlobals());

  function pressW(dialog: boolean): EditorServices {
    vi.stubGlobal('document', { querySelector: () => (dialog ? {} : null) });
    const services = freshServices();
    services.editor.set({ viewMode: '2d' });
    const controller = Object.assign(Object.create(EditorController.prototype) as object, { services, chain: null });
    const event = { key: 'w', target: null, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
    (controller as unknown as { onKeyDown(event: unknown): void }).onKeyDown(event);
    return services;
  }

  it('do not choose a tool behind the welcome screen', () => {
    expect(pressW(true).editor.get().tool).toBe('select');
    expect(pressW(false).editor.get().tool).toBe('wall');
  });
});
