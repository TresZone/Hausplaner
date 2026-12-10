import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { terrainCutoutUrl } from '../editor2d/plotActions';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { createSampleProject } from '../model/sampleProject';
import type { GeoReference, Project } from '../model/types';
import { isAppleMobile } from '../ui/deliverFile';
import {
  AerialStep,
  HeightsStep,
  nextPlotStep,
  parcelQueryText,
  plotSteps,
  plotSummary,
  PlotDialogTitle,
  PlotSummary,
  previousPlotStep,
  StepIndicator,
} from '../ui/PlotWizardSteps';

function services(project: Project): EditorServices {
  return { project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) };
}

/** The sample house on a plot that is linked to the map (as after "Grundstück laden"). */
function withPlot(): Project {
  const sample = createSampleProject();
  const geo: GeoReference = { crs: 'EPSG:25832', easting: 478000, northing: 5552100, rotation: 0 };
  return { ...sample, mode: 'online', site: { ...sample.site, geo } };
}

const noop = () => {};

// The style sheet is read as text (no Node types in this project, hence the loose typing of the module)
const fs = (await import(/* @vite-ignore */ `node:${'fs'}`)) as { readFileSync(path: URL, encoding: 'utf8'): string };
const styles = fs.readFileSync(new URL('../ui/styles.css', import.meta.url), 'utf8');

describe('guided plot setup ("Grundstück laden" in steps)', () => {
  it('goes from the plot to the heights and, online, to the aerial photo', () => {
    expect(plotSteps(true)).toEqual(['find', 'heights', 'aerial']);
    expect(nextPlotStep('find', true)).toBe('heights');
    expect(nextPlotStep('heights', true)).toBe('aerial');
    expect(nextPlotStep('aerial', true)).toBeNull();
    // Offline projects have no aerial photo: the heights are the last step
    expect(plotSteps(false)).toEqual(['find', 'heights']);
    expect(nextPlotStep('heights', false)).toBeNull();
  });

  it('goes back one step at a time, but not before the search (wish: a back arrow after every step)', () => {
    expect(previousPlotStep('find', true)).toBeNull();
    expect(previousPlotStep('heights', true)).toBe('find');
    expect(previousPlotStep('aerial', true)).toBe('heights');
    expect(previousPlotStep('heights', false)).toBe('find');
    // The arrow replaces the plot icon in the title from the second step on
    const first = renderToStaticMarkup(createElement(PlotDialogTitle, { step: 'find', onBack: noop }));
    expect(first).toContain('Grundstück laden');
    expect(first).not.toContain('Zurück');
    for (const step of ['heights', 'aerial'] as const) {
      const html = renderToStaticMarkup(createElement(PlotDialogTitle, { step, onBack: noop }));
      expect(html).toContain('aria-label="Zurück zum vorigen Schritt"');
      expect(html).toContain('Grundstück einrichten');
    }
  });

  it('shows the typed address and the parcel found for it on the next pages (wish: confirmation)', () => {
    const main = {
      label: 'Flurstück 12/4',
      district: 'Wieseck',
      flur: '3',
      number: '12/4',
      officialArea: 612,
      address: 'Musterweg 3',
      ring: [],
    };
    const summary = plotSummary({ main, searched: 'Musterweg 3, Gießen' });
    expect(summary.searched).toBe('Musterweg 3, Gießen');
    expect(summary.title).toBe('Gemarkung Wieseck · Flur 3 · Flurstück 12/4');
    expect(summary.detail).toContain('612');
    expect(summary.detail).toContain('Lage: Musterweg 3');
    const html = renderToStaticMarkup(createElement(PlotSummary, { plot: { main, searched: 'Musterweg 3, Gießen' } }));
    expect(html).toContain('Deine Eingabe');
    expect(html).toContain('Musterweg 3, Gießen');
    expect(html).toContain('Gefundenes Grundstück');
    expect(html).toContain('Gemarkung Wieseck');
    // Without an official area the outline gives it: 20 × 30 m
    const ring = [
      { easting: 0, northing: 0 },
      { easting: 20, northing: 0 },
      { easting: 20, northing: 30 },
      { easting: 0, northing: 30 },
    ];
    expect(plotSummary({ main: { label: 'Flurstück 7', ring }, searched: 'x' }).detail).toContain('600');
    expect(parcelQueryText(' Wieseck ', '', '12/4')).toBe('Gemarkung Wieseck · Flurstück 12/4');
  });

  it('gives every step the same room with its name visible, also on phones (bug: squeezed, step 3 over the edge)', () => {
    const rules = styles.slice(styles.indexOf('.wizard-steps {'), styles.indexOf('.wizard-page {'));
    expect(rules).toContain('grid-auto-columns: 1fr');
    expect(rules).not.toMatch(/wizard-label\s*{[^}]*display:\s*none/);
    expect(rules).toMatch(/\.wizard-dot\s*{[^}]*width:\s*32px/);
    const html = renderToStaticMarkup(createElement(StepIndicator, { step: 'aerial', online: true }));
    expect(html.match(/class="wizard-label"/g)).toHaveLength(3);
  });

  it('shows where the user is', () => {
    const html = renderToStaticMarkup(createElement(StepIndicator, { step: 'heights', online: true }));
    expect(html).toContain('Schritt 2 von 3');
    expect(html).toContain('aria-current="step"');
    expect(html.indexOf('Grundstück<')).toBeLessThan(html.indexOf('Geländehöhen'));
    expect(html).toContain('Luftbild');
    expect(renderToStaticMarkup(createElement(StepIndicator, { step: 'heights', online: false }))).toContain('Schritt 2 von 2');
  });

  it('offers the height download for the plot, then opening the file', () => {
    const plot = services(withPlot());
    const html = renderToStaticMarkup(createElement(HeightsStep, { services: plot, onNext: noop, apple: false }));
    expect(html).toContain(`href="${terrainCutoutUrl(plot)!.replace(/&/g, '&amp;')}"`);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('1. Höhen herunterladen');
    expect(html).toContain('2. Datei öffnen');
    expect(html).toContain('Ohne Höhen weiter');
    expect(html).toContain('he_dgm1.tiff');
    expect(html).not.toContain('So geht es am iPhone');
  });

  it('explains the way through "Teilen › In Dateien sichern" on iPhone and iPad', () => {
    const html = renderToStaticMarkup(createElement(HeightsStep, { services: services(withPlot()), onNext: noop, apple: true }));
    expect(html).toContain('So geht es am iPhone und iPad');
    expect(html).toContain('In Dateien sichern');
    expect(html).toContain('Durchsuchen › Downloads');
  });

  it('says why there is no download without the plot on the map', () => {
    const html = renderToStaticMarkup(createElement(HeightsStep, { services: services(createEmptyProject()), onNext: noop, apple: false }));
    expect(html).not.toContain('Höhen herunterladen');
    expect(html).toContain('Lage des Grundstücks');
  });

  it('asks whether the aerial photo is shown', () => {
    const html = renderToStaticMarkup(createElement(AerialStep, { services: services(withPlot()), onDone: noop }));
    expect(html).toContain('Mit Luftbild');
    expect(html).toContain('Ohne Luftbild');
    expect(html).toContain('Panel › Grundstück › Luftbild');
  });

  it('recognizes iPhones and iPads (also iPads that say they are a Mac)', () => {
    expect(isAppleMobile({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' })).toBe(true);
    expect(isAppleMobile({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true);
    expect(isAppleMobile({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false);
    expect(isAppleMobile({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9)' })).toBe(false);
  });
});
