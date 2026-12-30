import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { groundFloor, type EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { createSampleProject } from '../model/sampleProject';
import { floorsBottomUp } from '../model/stairs';
import { AppContext } from '../ui/AppContext';
import { LayoutChoice } from '../ui/LayoutChoice';
import { parseSettings } from '../ui/preferences';
import {
  applyTourStep,
  AREA_TOUR_STEPS,
  beginTour,
  SELECTED_ROOM_TARGET,
  stepText,
  TOUR_STEPS,
  tourStepsFor,
} from '../ui/tourSteps';
import {
  applyAreaTool,
  areaOfTool,
  areaToolActive,
  areaToolEnabled,
  areaTools,
  enterArea,
  LAYOUTS,
  openCatalog,
  WORK_AREAS,
} from '../ui/workAreas';
import { PropertiesPanel } from '../ui/PropertiesPanel';
import { TerrainSection } from '../ui/TerrainSection';
import { HINTS } from '../ui/ToolHint';

function services(project = createSampleProject(), layout: 'classic' | 'areas' = 'areas'): EditorServices {
  return { project: new ProjectStore(project), editor: new EditorStore(groundFloor(project)!.id, { layout }) };
}

describe('layouts "Klassisch" and "Arbeitsbereiche"', () => {
  it('have names and a short explanation', () => {
    expect(LAYOUTS.map((layout) => layout.name)).toEqual(['Klassisch', 'Arbeitsbereiche']);
    for (const layout of LAYOUTS) expect(layout.text.length).toBeGreaterThan(40);
  });

  it('is kept in the settings; anything unknown means "Klassisch"', () => {
    expect(parseSettings(JSON.stringify({ version: 2, layout: 'areas' })).layout).toBe('areas');
    expect(parseSettings(JSON.stringify({ version: 2, layout: 'tabs' })).layout).toBe('classic');
    expect(parseSettings(null).layout).toBe('classic');
  });

  it('asks with a sketch of both', () => {
    const html = renderToStaticMarkup(createElement(LayoutChoice, { current: 'classic', purpose: 'tour', onChoose: () => {}, onCancel: () => {} }));
    expect(html).toContain('Wie möchtest du arbeiten?');
    expect(html).toContain('Klassisch');
    expect(html).toContain('Arbeitsbereiche');
    expect(html.match(/<svg class="layout-sketch"/g)).toHaveLength(2);
    expect(html).toContain('Weiter zur Tour');
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('work areas', () => {
  it('are build, furnish, garden and plot, each with "Auswählen" first', () => {
    expect(WORK_AREAS.map((area) => area.label)).toEqual(['Bauen', 'Einrichten', 'Garten', 'Grundstück']);
    for (const area of WORK_AREAS) expect(areaTools(area.id)[0]!.id).toBe('select');
    expect(areaTools('build').map((tool) => tool.id)).toEqual(['select', 'wall', 'door', 'window', 'stairs', 'roof', 'house-parts']);
  });

  it('know where each tool belongs, so a key like W brings its area along', () => {
    expect(areaOfTool('wall', 'garden')).toBe('build');
    expect(areaOfTool('stairs', 'plot')).toBe('build');
    expect(areaOfTool('site', 'build')).toBe('garden');
    expect(areaOfTool('furniture', 'build')).toBe('furnish');
    // The catalog belongs to the area of its open group: plants to the garden, balconies to the building
    expect(areaOfTool('furniture', 'garden', 'lawn', 'garden')).toBe('garden');
    expect(areaOfTool('furniture', 'furnish', 'lawn', 'house')).toBe('build');
    expect(areaOfTool('select', 'plot')).toBe('plot');
  });

  it('puts away a tool of another area and shows the ground floor in garden and plot', () => {
    const app = services();
    const upper = floorsBottomUp(app.project.project)[1]!;
    app.editor.set({ activeFloorId: upper.id, tool: 'wall' });
    enterArea(app, 'garden');
    const state = app.editor.get();
    expect(state.workArea).toBe('garden');
    expect(state.tool).toBe('select');
    expect(state.activeFloorId).toBe(groundFloor(app.project.project)!.id);
  });

  it('opens the plot group when entering "Grundstück"', () => {
    const app = services();
    enterArea(app, 'plot');
    expect(app.editor.get().panelFocus).toBe('plot');
  });

  it('"Dach" shows the top floor with the roof settings and the whole house in 3D', () => {
    const app = services();
    app.editor.set({ selectedIds: ['x'] });
    applyAreaTool(app, 'roof', false);
    const state = app.editor.get();
    expect(state.activeFloorId).toBe(floorsBottomUp(app.project.project).at(-1)!.id);
    expect(state.panelFocus).toBe('roof');
    expect(state.wholeHouse).toBe(true);
    expect(state.selectedIds).toEqual([]);
  });

  it('garden buttons choose what the garden tool draws', () => {
    const app = services();
    enterArea(app, 'garden');
    applyAreaTool(app, 'hedge', false);
    expect(app.editor.get()).toMatchObject({ tool: 'site', siteKind: 'hedge' });
    expect(areaToolActive('hedge', app.editor.get())).toBe(true);
    expect(areaToolActive('site-area', app.editor.get())).toBe(false);
    applyAreaTool(app, 'site-area', false);
    expect(app.editor.get().siteKind).toBe('lawn');
    applyAreaTool(app, 'height', false);
    expect(app.editor.get().siteKind).toBe('height');
    applyAreaTool(app, 'plants', false);
    expect(app.editor.get()).toMatchObject({ tool: 'furniture', catalogGroup: 'garden', workArea: 'garden' });
    expect(areaToolActive('plants', app.editor.get())).toBe(true);
    applyAreaTool(app, 'plants', false);
    expect(app.editor.get().tool).toBe('select');
  });

  it('every button of the catalog opens its own group, a second tap closes it', () => {
    const app = services();
    for (const [area, tool, group] of [
      ['furnish', 'furniture', 'furniture'],
      ['furnish', 'power', 'power'],
      ['furnish', 'decor', 'decor'],
      ['build', 'house-parts', 'house'],
      ['garden', 'plants', 'garden'],
    ] as const) {
      expect(areaTools(area).map((entry) => entry.id)).toContain(tool);
      enterArea(app, area);
      applyAreaTool(app, tool, true);
      expect(app.editor.get()).toMatchObject({ tool: 'furniture', catalogGroup: group, workArea: area });
      expect(areaTools(area).filter((entry) => areaToolActive(entry.id, app.editor.get())).map((entry) => entry.id)).toEqual([tool]);
      applyAreaTool(app, tool, true);
      expect(app.editor.get().tool).toBe('select');
    }
  });

  it('a group opened from another area brings its area along; "Einrichten" comes back with furniture', () => {
    const app = services();
    enterArea(app, 'furnish');
    openCatalog(app, 'house');
    expect(app.editor.get()).toMatchObject({ workArea: 'build', catalogGroup: 'house', tool: 'furniture' });
    app.editor.chooseTool('furniture');
    expect(app.editor.get().catalogGroup).toBe('furniture');
    openCatalog(app, 'garden');
    enterArea(app, 'furnish');
    expect(app.editor.get().catalogGroup).toBe('furniture');
    // "Klassisch" has all groups in one catalog: it stays where it was
    const classic = services(createSampleProject(), 'classic');
    openCatalog(classic, 'garden');
    classic.editor.chooseTool('select');
    classic.editor.chooseTool('furniture');
    expect(classic.editor.get().catalogGroup).toBe('garden');
  });

  it('"Platzieren" needs a plot', () => {
    expect(areaToolEnabled('house', services(createEmptyProject()))).toBe(false);
    const app = services();
    expect(areaToolEnabled('house', app)).toBe(true);
    applyAreaTool(app, 'house', false);
    expect(app.editor.get().houseEdit).toBe(true);
    applyAreaTool(app, 'select', false);
    expect(app.editor.get().houseEdit).toBe(false);
  });

  it('the panel shows only what belongs to the area', () => {
    // Material previews draw on a canvas, which the test runner does not have
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    const render = (app: EditorServices) => renderToStaticMarkup(createElement(AppContext.Provider, { value: app }, createElement(PropertiesPanel)));
    const app = services();
    enterArea(app, 'furnish');
    const furnish = render(app);
    expect(furnish).toContain('Summe Nettofläche');
    expect(furnish).not.toContain('Geschosshöhe');
    app.editor.set({ workArea: 'build' });
    const build = render(app);
    expect(build).toContain('Geschoss');
    expect(build).not.toContain('Summe Nettofläche');
    expect(build).not.toContain('data-group="plot"');
    enterArea(app, 'plot');
    expect(render(app)).toContain('data-group="plot"');
    // "Klassisch" keeps everything in one panel
    const classic = services(createSampleProject(), 'classic');
    const all = render(classic);
    expect(all).toContain('Summe Nettofläche');
    expect(all).toContain('data-group="plot"');
  });
});

describe('tour for "Arbeitsbereiche"', () => {
  it('is chosen by the layout and explains the areas', () => {
    expect(tourStepsFor('classic')).toBe(TOUR_STEPS);
    expect(tourStepsFor('areas')).toBe(AREA_TOUR_STEPS);
    const ids = AREA_TOUR_STEPS.map((s) => s.id);
    for (const topic of ['menu', 'views', 'areas', 'wall', 'openings', 'stairs', 'roof', 'floors', 'furniture', 'rooms', 'undo', 'site', 'plot', 'view3d', 'walk', 'save', 'done']) {
      expect(ids).toContain(topic);
    }
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('tools');
    // The classic tour got the roof too
    expect(TOUR_STEPS.map((s) => s.id)).toContain('roof');
  });

  it('has a text for mouse and touch, phone and big screen', () => {
    for (const s of AREA_TOUR_STEPS) {
      for (const touch of [false, true]) {
        for (const compact of [false, true]) {
          const text = stepText(s, { touch, compact });
          expect(text.length).toBeGreaterThan(40);
          expect(text).not.toMatch(/undefined|\$\{|Rund 100/);
        }
      }
    }
  });

  it('only points at parts of the app that are marked for it', () => {
    const sources = import.meta.glob(['../ui/*.tsx', '../editor2d/*.tsx', '../viewer3d/*.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const marked = new Set<string>();
    for (const text of Object.values(sources)) {
      for (const match of text.matchAll(/data-tour="([^"]+)"/g)) for (const name of match[1]!.split(' ')) marked.add(name);
      for (const match of text.matchAll(/<PanelGroup[^>]*\stour="([^"]+)"/g)) marked.add(match[1]!);
    }
    // Marked with templates in AreaBar.tsx
    for (const area of WORK_AREAS) {
      marked.add(`area-${area.id}`);
      for (const tool of areaTools(area.id)) marked.add(`tool-${tool.id}`);
    }
    marked.add(SELECTED_ROOM_TARGET);
    for (const s of AREA_TOUR_STEPS) for (const target of s.targets ?? []) expect(marked, `${s.id}: ${target}`).toContain(target);
  });

  it('switches to the area of each step', () => {
    const app = services();
    const session = beginTour(app);
    expect(session.steps).toBe(AREA_TOUR_STEPS);
    const step = (id: string) => AREA_TOUR_STEPS.find((s) => s.id === id)!;
    applyTourStep(app, step('furniture'), false);
    expect(app.editor.get()).toMatchObject({ workArea: 'furnish', tool: 'furniture' });
    applyTourStep(app, step('site'), false);
    expect(app.editor.get()).toMatchObject({ workArea: 'garden', tool: 'site' });
    applyTourStep(app, step('roof'), false);
    expect(app.editor.get()).toMatchObject({ workArea: 'build', panelFocus: 'roof' });
  });

  it('leaves the area alone in "Klassisch"', () => {
    const app = services(createSampleProject(), 'classic');
    applyTourStep(app, AREA_TOUR_STEPS.find((s) => s.id === 'site')!, false);
    expect(app.editor.get().workArea).toBe('build');
  });
});

describe('height points belong to the plot (Philipp: "Höhenpunkte unter Grundstück, nicht bei Garten")', () => {
  it('"Höhe" sits in the plot area, no longer in the garden', () => {
    expect(areaTools('garden').map((tool) => tool.id)).not.toContain('height');
    expect(areaTools('plot').map((tool) => tool.id)).toEqual(['select', 'plot-search', 'house', 'height']);
  });

  it('the garden tool with height points belongs to the plot, with areas still to the garden', () => {
    expect(areaOfTool('site', 'build', 'height')).toBe('plot');
    expect(areaOfTool('site', 'plot', 'lawn')).toBe('garden');
    expect(areaOfTool('site', 'build')).toBe('garden');
  });

  it('"Höhe" keeps the plot area; the garden puts the height tool away', () => {
    const app = services();
    enterArea(app, 'plot');
    applyAreaTool(app, 'height', false);
    expect(app.editor.get()).toMatchObject({ tool: 'site', siteKind: 'height', workArea: 'plot' });
    expect(areaToolActive('height', app.editor.get())).toBe(true);
    enterArea(app, 'garden');
    expect(app.editor.get().tool).toBe('select');
  });

  it('the garden step of the tour draws areas even when height points were chosen before', () => {
    const app = services();
    app.editor.set({ siteKind: 'height' });
    applyTourStep(app, AREA_TOUR_STEPS.find((s) => s.id === 'site')!, false);
    expect(app.editor.get()).toMatchObject({ workArea: 'garden', tool: 'site', siteKind: 'lawn' });
  });

  it('the panel shows the ground under the plot, not in the garden, with a button for height points', () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    const render = (app: EditorServices) => renderToStaticMarkup(createElement(AppContext.Provider, { value: app }, createElement(PropertiesPanel)));
    const app = services();
    enterArea(app, 'garden');
    const garden = render(app);
    expect(garden).not.toContain('data-group="terrain"');
    expect(garden).toContain('aria-label="Erklärung: Garten"');
    enterArea(app, 'plot');
    expect(render(app)).toContain('data-group="terrain"');
    // "Klassisch" has no plot tool: the button in "Gelände" sets height points there too
    const classic = services(createSampleProject(), 'classic');
    const section = renderToStaticMarkup(createElement(TerrainSection, { services: classic }));
    expect(section).toContain('Höhenpunkt setzen');
    applyAreaTool(classic, 'height', false);
    expect(classic.editor.get()).toMatchObject({ tool: 'site', siteKind: 'height' });
  });
});

describe('hint for height points', () => {
  it('has its own text instead of the one about drawing the garden', () => {
    expect(HINTS.height.title).toBe('Höhenpunkte setzen');
    expect(HINTS.height.text).toContain('±0');
    expect(HINTS.site.text).not.toContain('Höhenpunkt');
  });
});
