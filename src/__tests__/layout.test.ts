import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { UpdateService } from '../pwa/updates';
import { APP_HEIGHT_VAR, installViewportGuard, pinViewport, type ViewportDocument, type ViewportWindow } from '../pwa/viewportGuard';
import { AppContext } from '../ui/AppContext';
import { AppMenu, TopBar } from '../ui/TopBar';

/** A fake browser window: the page can be scrolled (as iOS does after rotating) and events can be fired. */
function fakeViewport(options: { scrollY?: number; focused?: string } = {}) {
  const listeners = new Map<string, Set<() => void>>();
  const timers = new Map<number, () => void>();
  let nextTimer = 1;
  const style = new Map<string, string>();
  const root = { scrollTop: 0, scrollLeft: 0 };
  const win: ViewportWindow & { scrollX: number; scrollY: number; innerHeight: number } = {
    scrollX: 0,
    scrollY: options.scrollY ?? 0,
    innerHeight: 844,
    scrollTo(x, y) {
      this.scrollX = x;
      this.scrollY = y;
    },
    addEventListener: (type, listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener: (type, listener) => listeners.get(type)?.delete(listener),
    setTimeout: (handler) => {
      timers.set(nextTimer, handler);
      return nextTimer++;
    },
    clearTimeout: (id) => timers.delete(id),
    visualViewport: null,
  };
  const doc: ViewportDocument = {
    documentElement: { scrollTop: 0, style: { setProperty: (name, value) => style.set(name, value) } },
    body: { scrollTop: 0 },
    activeElement: options.focused ? { tagName: options.focused } : null,
    getElementById: (id) => (id === 'root' ? root : null),
  };
  const fire = (type: string) => listeners.get(type)?.forEach((listener) => listener());
  const runTimers = () => {
    const pending = [...timers.values()];
    timers.clear();
    pending.forEach((handler) => handler());
  };
  return { win, doc, root, style, fire, runTimers, listenerCount: () => [...listeners.values()].reduce((n, set) => n + set.size, 0) };
}

describe('phone held sideways and back (viewport guard)', () => {
  it('scrolls the page back when iOS left it shifted up after rotating', () => {
    const { win, doc, fire, runTimers, style } = fakeViewport();
    const stop = installViewportGuard(win, doc);
    // Rotate: iOS reports the new height late and leaves the page scrolled by the status bar height
    win.scrollY = 59;
    win.innerHeight = 390;
    fire('orientationchange');
    expect(win.scrollY).toBe(0);
    win.scrollY = 59;
    win.innerHeight = 844;
    runTimers();
    expect(win.scrollY).toBe(0);
    expect(style.get(APP_HEIGHT_VAR)).toBe('844px');
    stop();
  });

  it('also resets a scrolled app container and stops listening when removed', () => {
    const view = fakeViewport();
    const stop = installViewportGuard(view.win, view.doc);
    view.root.scrollTop = 120;
    view.fire('scroll');
    expect(view.root.scrollTop).toBe(0);
    stop();
    expect(view.listenerCount()).toBe(0);
  });

  it('leaves the page alone while the keyboard is open for a text field', () => {
    const { win, doc } = fakeViewport({ scrollY: 200, focused: 'INPUT' });
    expect(pinViewport(win, doc)).toBe(false);
    expect(win.scrollY).toBe(200);
  });
});

function services(): EditorServices {
  const project = createEmptyProject();
  return { project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) };
}

describe('top bar: house opens the menu, next to it saving', () => {
  const updates = new UpdateService({ container: null, reload: () => undefined, isOnline: () => true, now: () => 0 });

  it('makes the house the menu button and the old paper icon a save button', () => {
    const html = renderToStaticMarkup(createElement(AppContext.Provider, { value: services() }, createElement(TopBar, { onHelp: () => undefined, onStartTour: () => undefined, updates })));
    const menuButton = html.indexOf('aria-label="Menü"');
    const logo = html.indexOf('class="logo"');
    const save = html.indexOf('aria-label="Speichern"');
    expect(menuButton).toBeGreaterThanOrEqual(0);
    expect(logo).toBeGreaterThan(menuButton);
    expect(save).toBeGreaterThan(logo);
    expect(html).not.toContain('aria-label="Datei"');
  });

  it('keeps the house menu in the 3D view, too, and no second camera', () => {
    const app = services();
    app.editor.set({ viewMode: '3d' });
    const html = renderToStaticMarkup(createElement(AppContext.Provider, { value: app }, createElement(TopBar, { onHelp: () => undefined, onStartTour: () => undefined, updates })));
    expect(html).toContain('aria-label="Menü"');
    expect(html).not.toContain('Ansicht exportieren');
  });

  it('lists all items in the menu, including settings and the Claude exchange', () => {
    const noop = () => undefined;
    const html = renderToStaticMarkup(
      createElement(AppMenu, {
        onNew: noop, onOpen: noop, onSave: noop, onExport: noop, onPlot: noop, online: false, onToggleMode: noop, onSample: noop,
        onClaude: noop, onSettings: noop, settingsLabel: 'Einstellungen', updateReady: false, extra: [], defaultOpen: true,
      }),
    );
    for (const label of ['Neues Projekt', 'Öffnen …', 'Speichern', 'Exportieren …', 'Grundstück laden …', 'Online-Modus', 'Beispielhaus laden', 'Mit Claude bearbeiten …', 'Einstellungen']) {
      expect(html, label).toContain(label);
    }
    // The online mode is a switch like everything else that is on or off
    expect(html).toMatch(/role="menuitemcheckbox" aria-checked="false"[^>]*>(?:(?!<\/button>).)*Online-Modus/);
  });
});
