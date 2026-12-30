import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { groundFloor } from '../model/cellar';
import type { EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { boxesOverlap, keepApart, rotatedLabelBox } from '../editor2d/textLayout';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { createSampleProject } from '../model/sampleProject';
import type { Project } from '../model/types';
import { AppContext } from '../ui/AppContext';
import { Info } from '../ui/Info';
import { PanelGroup } from '../ui/PanelGroup';
import { plotSummary, surroundingsSummary } from '../ui/PlotSection';
import { panelGroupOpen, savePanelGroupOpen } from '../ui/preferences';
import { floorSummaryLine, PropertiesPanel, roofSummary } from '../ui/PropertiesPanel';
import { terrainSummary } from '../ui/TerrainSection';
import { SnapMenu, ToolOptions } from '../ui/ToolOptions';

function services(project: Project = createEmptyProject()): EditorServices {
  return { project: new ProjectStore(project), editor: new EditorStore(groundFloor(project)!.id) };
}

/** A tiny localStorage for the open state of the panel groups. */
function stubStorage(): Map<string, string> {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  });
  return data;
}

afterEach(() => vi.unstubAllGlobals());

describe('panel in groups (UI variant A)', () => {
  it('shows a closed group as title and one line, an open one with its content', () => {
    stubStorage();
    const closed = renderToStaticMarkup(createElement(PanelGroup, { id: 'roof', icon: 'roof', title: 'Dach', summary: 'Satteldach, 35°', children: 'INHALT' }));
    expect(closed).toContain('Dach');
    expect(closed).toContain('Satteldach, 35°');
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).not.toContain('INHALT');
    const open = renderToStaticMarkup(createElement(PanelGroup, { id: 'floor', icon: 'floors', title: 'Geschoss', defaultOpen: true, tour: 'x', children: 'INHALT' }));
    expect(open).toContain('INHALT');
    expect(open).toContain('data-tour="x"');
  });

  it('remembers which groups are open', () => {
    const data = stubStorage();
    expect(panelGroupOpen('roof', false)).toBe(false);
    savePanelGroupOpen('roof', true);
    savePanelGroupOpen('plot', false);
    expect(panelGroupOpen('roof', false)).toBe(true);
    expect(panelGroupOpen('plot', true)).toBe(false);
    expect(panelGroupOpen('terrain', true)).toBe(true);
    data.set('hausplaner.panelGroups', 'kaputt');
    expect(panelGroupOpen('roof', false)).toBe(false);
    const html = renderToStaticMarkup(createElement(PanelGroup, { id: 'plot2', icon: 'plot', title: 'Grundstück', children: 'INHALT' }));
    expect(html).not.toContain('INHALT');
    savePanelGroupOpen('plot2', true);
    expect(renderToStaticMarkup(createElement(PanelGroup, { id: 'plot2', icon: 'plot', title: 'Grundstück', children: 'INHALT' }))).toContain('INHALT');
  });

  it('keeps explanations behind an (i) until asked', () => {
    const html = renderToStaticMarkup(createElement(Info, { label: 'Was heißt das?', children: 'Lange Erklärung' }));
    expect(html).toContain('Was heißt das?');
    expect(html).not.toContain('Lange Erklärung');
  });

  it('sums up each group in one line', () => {
    const sample = createSampleProject();
    const ground = groundFloor(sample)!;
    expect(floorSummaryLine(ground)).toMatch(/hoch · \d+ Räume · .*m²/);
    expect(floorSummaryLine(createEmptyProject().floors[0]!)).toMatch(/noch leer$/);
    expect(roofSummary(undefined)).toBe('Kein Dach');
    expect(roofSummary({ ...sample.floors.find((floor) => floor.roof)!.roof!, kind: 'flat' })).toBe('Flachdach');
    expect(roofSummary({ ...sample.floors.find((floor) => floor.roof)!.roof!, kind: 'gable', pitch: 35 })).toBe('Satteldach, 35°, Kniestock 120 cm');
    expect(plotSummary(createEmptyProject().site)).toBe('Noch nicht geladen');
    expect(terrainSummary(undefined)).toBe('Eben');
    expect(surroundingsSummary(createEmptyProject().site, true, true)).toBe('keine Nachbarhäuser');
  });

  it('shows the groups in the panel when nothing is selected', () => {
    stubStorage();
    // The floor group shows material pictures that need a canvas; closed it shows only its line
    savePanelGroupOpen('floor', false);
    const s = services(createSampleProject());
    const html = renderToStaticMarkup(createElement(AppContext.Provider, { value: s }, createElement(PropertiesPanel)));
    for (const title of ['Geschoss', 'Grundstück', 'Gelände']) expect(html).toContain(`<strong>${title}`);
    expect(html).toContain('data-tour="plot"');
    // The view is turned at the compass in the plan, no longer with buttons in the panel
    expect(html).not.toContain('Ansicht wieder gerade stellen');
  });
});

describe('magnet menu and garden bar', () => {
  it('puts magnet, grid, angle and dimensions behind one button', () => {
    const s = services();
    const html = renderToStaticMarkup(createElement(AppContext.Provider, { value: s }, createElement(SnapMenu)));
    expect(html).toContain('Magnet');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).not.toContain('<select');
    // Tools without settings get no bar at all
    expect(renderToStaticMarkup(createElement(AppContext.Provider, { value: s }, createElement(ToolOptions)))).toBe('');
    s.editor.set({ tool: 'wall' });
    const bar = renderToStaticMarkup(createElement(AppContext.Provider, { value: s }, createElement(ToolOptions)));
    expect(bar).toContain('Dicke');
    expect(bar).not.toContain('Raster');
  });

  it('chooses garden areas from one list instead of a row of chips', () => {
    const s = services();
    s.editor.set({ tool: 'site', siteKind: 'terrace' });
    const html = renderToStaticMarkup(createElement(AppContext.Provider, { value: s }, createElement(ToolOptions)));
    expect(html).toContain('Fläche');
    // Nine kinds of areas, and one list for hedge, fences and garden wall
    expect(html.match(/<select.*?<\/select>/gs)?.map((select) => select.match(/<option/g)?.length)).toEqual(expect.arrayContaining([9, 6]));
    expect(html).toContain('<option value="terrace" selected="">Terrasse</option>');
    for (const label of ['Hecke', 'Höhenpunkt', 'Pflanzen &amp; Möbel', '>Höhe<', '>Pflanzen<']) expect(html).toContain(label);
    expect(html.match(/class="site-kind[ "]/g)?.length).toBe(2);
  });
});

describe('labels in the plan keep apart', () => {
  it('measures turned labels and finds overlaps', () => {
    const flat = rotatedLabelBox({ x: 100, y: 50 }, 0, 40, 16);
    expect(flat).toEqual({ minX: 80, minY: 42, maxX: 120, maxY: 58 });
    const upright = rotatedLabelBox({ x: 100, y: 50 }, Math.PI / 2, 40, 16);
    expect(upright.maxX - upright.minX).toBeCloseTo(16);
    expect(upright.maxY - upright.minY).toBeCloseTo(40);
    expect(boxesOverlap(flat, upright)).toBe(true);
    expect(boxesOverlap(flat, { minX: 121, minY: 0, maxX: 140, maxY: 100 })).toBe(false);
  });

  it('leaves out the less important of two overlapping labels', () => {
    const box = (x: number) => ({ minX: x, minY: 0, maxX: x + 50, maxY: 20 });
    const kept = keepApart([
      { id: 'big', box: box(0) },
      { id: 'small', box: box(30) },
      { id: 'far', box: box(200) },
    ]);
    expect(kept.map((label) => label.id)).toEqual(['big', 'far']);
  });
});
