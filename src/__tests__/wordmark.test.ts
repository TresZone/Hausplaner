import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import { GLYPHS, WORDMARK_MS, WORDMARK_TIMING, wordmarkLayout } from '../ui/sketchLettering';
import { SketchWordmark } from '../ui/SketchWordmark';
import { WelcomeDialog } from '../ui/WelcomeDialog';

const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe('sketched "Hausplaner" lettering', () => {
  const layout = wordmarkLayout();

  it('has its own drawn shape for every letter (no font file needed)', () => {
    for (const char of 'Hausplaner') expect(GLYPHS[char], char).toBeDefined();
    // H a u s p l a n e r: 3 + 2 + 2 + 1 + 2 + 1 + 2 + 2 + 1 + 2 strokes
    expect(layout.ink).toHaveLength(18);
    for (const stroke of layout.ink) {
      expect(stroke.d.startsWith('M')).toBe(true);
      expect(stroke.length).toBeGreaterThan(5);
      expect(stroke.d).not.toContain('NaN');
    }
  });

  it('keeps all lines inside the picture', () => {
    const [minX, minY, width, height] = layout.viewBox.split(' ').map(Number) as [number, number, number, number];
    const all = [...layout.ink, ...layout.sketch, ...layout.guides].map((part) => part.d);
    for (const d of all) {
      // Path data alternates x and y (arcs: the radii and flags come first, then the end point)
      for (const segment of d.split(/(?=[MLA])/)) {
        const values = numbers(segment.slice(1));
        const [x, y] = segment[0] === 'A' ? values.slice(-2) : values;
        expect(x).toBeGreaterThanOrEqual(minX);
        expect(x).toBeLessThanOrEqual(minX + width);
        expect(y).toBeGreaterThanOrEqual(minY);
        expect(y).toBeLessThanOrEqual(minY + height);
      }
    }
  });

  it('first the guide lines, then the dashed sketch, then the ink – in reading order', () => {
    const t = WORDMARK_TIMING;
    const guideDelays = layout.guides.map((g) => g.delay);
    const sketchDelays = layout.sketch.map((s) => s.delay);
    const inkDelays = layout.ink.map((s) => s.delay);
    expect(Math.min(...guideDelays)).toBeLessThan(Math.min(...sketchDelays));
    expect(Math.min(...sketchDelays)).toBeLessThan(Math.min(...inkDelays));
    // The sketch runs letter by letter, the ink stroke by stroke
    expect(sketchDelays).toEqual([...sketchDelays].sort((a, b) => a - b));
    expect(inkDelays).toEqual([...inkDelays].sort((a, b) => a - b));
    // Many short dashes, the ink never starts a stroke before the previous one ended
    expect(layout.sketch.length).toBeGreaterThan(60);
    for (let i = 1; i < layout.ink.length; i++) {
      const previous = layout.ink[i - 1]!;
      expect(layout.ink[i]!.delay).toBeGreaterThanOrEqual(previous.delay + previous.duration - 0.002);
    }
    const last = layout.ink[layout.ink.length - 1]!;
    expect(last.delay + last.duration).toBeLessThanOrEqual(t.settleStart);
  });

  it('is short: everything is finished after about two and a half seconds', () => {
    expect(WORDMARK_MS).toBeLessThanOrEqual(2600);
    const latest = Math.max(...[...layout.guides, ...layout.sketch].map((p) => p.delay));
    expect(latest * 1000).toBeLessThan(WORDMARK_MS);
  });

  it('renders as one labelled picture with the ink dash as long as each stroke', () => {
    const html = renderToStaticMarkup(createElement(SketchWordmark));
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Hausplaner"');
    const inkStrokes = [...html.matchAll(/stroke-dasharray:([\d.]+) ([\d.]+);--len:([\d.]+)/g)];
    expect(inkStrokes).toHaveLength(layout.ink.length);
    for (const [, dash, gap, len] of inkStrokes) {
      // Hidden at the start (offset past the dash and the round cap), fully drawn at offset 0
      expect(Number(len)).toBeGreaterThan(Number(dash));
      expect(Number(gap)).toBeGreaterThan(Number(len));
    }
    expect(html).toContain('--delay:');
    // No external font or file is loaded
    expect(html).not.toMatch(/href|url\(|<text/);
  });

  it('sits on the welcome screen, at the first start and when coming back', () => {
    const props = {
      onContinue: () => undefined,
      onTutorial: () => undefined,
      onNew: () => undefined,
      onOpen: () => Promise.resolve(false),
      onDismiss: () => undefined,
    };
    for (const project of [createEmptyProject(), createSampleProject()]) {
      const html = renderToStaticMarkup(createElement(WelcomeDialog, { project, ...props }));
      const logo = html.indexOf('welcome-logo');
      const wordmark = html.indexOf('class="wordmark"');
      const title = html.indexOf('id="welcome-title"');
      expect(logo).toBeGreaterThan(0);
      expect(wordmark).toBeGreaterThan(logo);
      expect(title).toBeGreaterThan(wordmark);
    }
  });
});
