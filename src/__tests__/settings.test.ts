import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/catalog';
import { loadProject, loadSample, newProject, type EditorServices } from '../editor2d/actions';
import { EditorStore, isCatalogTool, type ToolId } from '../editor2d/editorState';
import { hasContent } from '../io/autosave';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { createSampleProject } from '../model/sampleProject';
import { describeBuild } from '../pwa/version';
import { DEFAULT_SETTINGS, LOOK_SENSITIVITY_MAX, LOOK_SENSITIVITY_MIN, parseSettings, resolveStartView } from '../ui/preferences';
import { TOOLS } from '../ui/ToolRail';

function services(startTool?: ToolId): EditorServices {
  const project = createEmptyProject();
  return {
    project: new ProjectStore(project),
    editor: new EditorStore(project.floors[0]!.id, startTool ? { startTool } : {}),
  };
}

describe('settings', () => {
  it('uses the defaults without saved settings or with a broken entry', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{kaputt')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('"text"')).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.startTool).toBe('select');
    expect(DEFAULT_SETTINGS.startup).toBe('welcome');
  });

  it('reads saved values and replaces unknown ones one by one', () => {
    const settings = parseSettings(JSON.stringify({ version: 2, startTool: 'wall', startup: 'new', startView: 'laser', lookSensitivity: 1.5 }));
    expect(settings).toEqual({ layout: 'classic', startTool: 'wall', startup: 'new', startView: 'auto', lookSensitivity: 1.5, furnished: false, landscape: true });
  });

  it('moves older start settings to the welcome screen ("Nachfragen" and the old default "Weitermachen")', () => {
    expect(parseSettings('{"startup": "ask"}').startup).toBe('welcome');
    expect(parseSettings('{"startup": "restore"}').startup).toBe('welcome');
    expect(parseSettings('{"startup": "new"}').startup).toBe('new');
    // Chosen again after the change: kept
    expect(parseSettings('{"version": 2, "startup": "restore"}').startup).toBe('restore');
    expect(parseSettings('{"version": 2, "startup": "ask"}').startup).toBe('welcome');
  });

  it('keeps the look speed within its limits', () => {
    expect(parseSettings('{"lookSensitivity": 99}').lookSensitivity).toBe(LOOK_SENSITIVITY_MAX);
    expect(parseSettings('{"lookSensitivity": -1}').lookSensitivity).toBe(LOOK_SENSITIVITY_MIN);
    expect(parseSettings('{"lookSensitivity": "fast"}').lookSensitivity).toBe(1);
  });

  it('offers every tool of the tool bar as start tool, stairs included', () => {
    for (const tool of TOOLS) expect(parseSettings(JSON.stringify({ startTool: tool.id })).startTool).toBe(tool.id);
    expect(TOOLS.map((tool) => tool.id)).toContain('stairs');
  });

  it('chooses the start view: plan only on phones, both on larger screens unless set', () => {
    expect(resolveStartView('auto', true)).toBe('2d');
    expect(resolveStartView('auto', false)).toBe('split');
    expect(resolveStartView('3d', true)).toBe('3d');
  });
});

describe('start tool', () => {
  it('is active at start', () => {
    expect(services('wall').editor.get().tool).toBe('wall');
    expect(services().editor.get().tool).toBe('select');
  });

  it('enables decorative props only when explicitly selected', () => {
    expect(parseSettings('{"furnished":"true"}').furnished).toBe(false);
    expect(parseSettings('{"landscape":false}').landscape).toBe(false);
    expect(parseSettings('{}').landscape).toBe(true);
    const settings = parseSettings('{"furnished":true}');
    expect(new EditorStore('eg', { furnished: settings.furnished }).get().furnished).toBe(true);
  });

  it('comes back after new, opened and example projects', () => {
    const s = services('furniture');
    s.editor.set({ tool: 'door' });
    newProject(s);
    expect(s.editor.get().tool).toBe('furniture');
    s.editor.set({ tool: 'site' });
    loadSample(s);
    expect(s.editor.get().tool).toBe('furniture');
    s.editor.set({ startTool: 'window', tool: 'wall' });
    loadProject(s, createEmptyProject());
    expect(s.editor.get().tool).toBe('window');
  });
});

describe('stairs tool', () => {
  it('places catalog items like the furniture tool', () => {
    expect(isCatalogTool('stairs')).toBe(true);
    expect(isCatalogTool('furniture')).toBe(true);
    expect(isCatalogTool('wall')).toBe(false);
  });

  it('keeps all stairs in the catalog (saved plans refer to them by id)', () => {
    const stairs = CATALOG.filter((item) => item.category === 'stairs').map((item) => item.id);
    expect(stairs).toEqual(expect.arrayContaining(['stair-straight', 'stair-l-left', 'stair-l-right', 'stair-spiral']));
  });
});

describe('start with the last plan', () => {
  it('only asks when the last plan has something in it', () => {
    expect(hasContent(createEmptyProject())).toBe(false);
    expect(hasContent(createSampleProject())).toBe(true);
  });
});

describe('version', () => {
  it('shows build time and commit, or that it is a development version', () => {
    expect(describeBuild({ time: null, commit: null })).toBe('Entwicklungsversion');
    const text = describeBuild({ time: '2026-12-03T22:10:00.000Z', commit: 'abc1234' });
    expect(text).toMatch(/^Stand .*2026.* · abc1234$/);
  });
});
