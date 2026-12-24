import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import { BACKDROP_MS, GUIDE_LINES, HOUSE_SKETCH, PLAN_SKETCH, shapeLength, shapePath } from '../ui/sketchBackdrop';
import { SketchBackdrop } from '../ui/SketchBackdrop';
import { GLYPHS, WORDMARK_MS, WORDMARK_TIMING, wordmarkLayout } from '../ui/sketchLettering';
import { SketchWordmark } from '../ui/SketchWordmark';
import { WelcomeDialog } from '../ui/WelcomeDialog';
import { WELCOME_EXIT_MS } from '../ui/motion';
import { alongTurn, mirrorAtFold, sideOfFold, turnLength } from '../ui/pageTurn';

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

describe('sketch lines behind the welcome screen', () => {
  const sketches = [HOUSE_SKETCH, PLAN_SKETCH];

  it('draws each sketch stroke by stroke, the pen never in two places at once', () => {
    for (const sketch of sketches) {
      expect(sketch.strokes.length).toBeGreaterThan(5);
      for (let i = 1; i < sketch.strokes.length; i++) {
        const previous = sketch.strokes[i - 1]!;
        expect(sketch.strokes[i]!.delay).toBeGreaterThanOrEqual(previous.delay + previous.duration - 0.002);
      }
      for (const stroke of sketch.strokes) {
        expect(stroke.length).toBeGreaterThan(0);
        expect(stroke.d).not.toContain('NaN');
      }
    }
  });

  it('keeps every line inside its little drawing', () => {
    for (const sketch of sketches) {
      const [, , width, height] = sketch.viewBox.split(' ').map(Number) as [number, number, number, number];
      for (const part of [...sketch.strokes, ...sketch.helpers]) {
        for (const segment of part.d.split(/(?=[MLA])/)) {
          const values = numbers(segment.slice(1));
          const [x, y] = segment[0] === 'A' ? values.slice(-2) : values;
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(width);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(height);
        }
      }
    }
  });

  it('measures lines and the door swing correctly', () => {
    expect(shapeLength({ kind: 'polyline', points: [[0, 0], [3, 4], [3, 10]] })).toBeCloseTo(11);
    expect(shapeLength({ kind: 'arc', center: [0, 0], radius: 10, from: 0, to: 90 })).toBeCloseTo(5 * Math.PI);
    expect(shapePath({ kind: 'arc', center: [0, 0], radius: 10, from: 0, to: 90 })).toBe('M10 0A10 10 0 0 1 0 10');
  });

  it('is finished about together with the lettering and then stays still', () => {
    expect(BACKDROP_MS).toBeLessThanOrEqual(WORDMARK_MS + 300);
    expect(GUIDE_LINES.length).toBeGreaterThanOrEqual(4);
    for (const line of GUIDE_LINES) {
      expect(line.position).toBeGreaterThanOrEqual(0);
      expect(line.position).toBeLessThanOrEqual(100);
    }
  });

  it('lies behind the content of the welcome screen and is hidden from screen readers', () => {
    const html = renderToStaticMarkup(createElement(SketchBackdrop));
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toMatch(/href|url\(|<text/);
    const welcome = renderToStaticMarkup(
      createElement(WelcomeDialog, {
        project: createEmptyProject(),
        onContinue: () => undefined,
        onTutorial: () => undefined,
        onNew: () => undefined,
        onOpen: () => Promise.resolve(false),
        onDismiss: () => undefined,
      }),
    );
    // First child of the card, so the content is painted above it
    expect(welcome.indexOf('class="welcome-art"')).toBeLessThan(welcome.indexOf('welcome-hero'));
    expect(welcome.indexOf('class="welcome-art"')).toBeGreaterThan(welcome.indexOf('role="dialog"'));
  });
});

// The test runner turns CSS imports into empty strings, so the stylesheet is read as a file
// (no Node types in this project, hence the loose typing of the module)
const fs = (await import(/* @vite-ignore */ `node:${'fs'}`)) as { readFileSync(path: URL, encoding: 'utf8'): string };
const styles = fs.readFileSync(new URL('../ui/styles.css', import.meta.url), 'utf8');

describe('leaving the welcome screen like a sheet torn off a notepad', () => {
  const props = {
    onContinue: () => undefined,
    onTutorial: () => undefined,
    onNew: () => undefined,
    onOpen: () => Promise.resolve(false),
    onDismiss: () => undefined,
  };

  it('has no small print at the bottom any more', () => {
    for (const project of [createEmptyProject(), createSampleProject()]) {
      const html = renderToStaticMarkup(createElement(WelcomeDialog, { project, ...props }));
      expect(html).not.toContain('welcome-note');
      expect(html).not.toContain('Deine Pläne bleiben auf deinem Gerät');
    }
  });

  it('turns like a page: first it lies there, in the end it has left the screen', () => {
    // A card in the middle of a PC window, and a phone
    for (const page of [{ width: 520, height: 680, right: 380, above: 60 }, { width: 430, height: 932, right: 0, above: 0 }]) {
      const end = turnLength(page);
      const corners = [[0, 0], [page.width, 0], [page.width, page.height], [0, page.height]] as const;
      const inside = (path: string, x: number, y: number) => {
        const points = [...path.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
        const sides = points.map(([ax, ay], i) => {
          const [bx, by] = points[(i + 1) % points.length]!;
          return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
        });
        return sides.every((side) => side >= -1) || sides.every((side) => side <= 1);
      };
      expect(corners.every(([x, y]) => inside(sideOfFold(page, 0, true), x, y))).toBe(true);
      expect(corners.some(([x, y]) => inside(sideOfFold(page, end + 1, true), x, y))).toBe(false);
      // The lower left corner goes first, the upper right one last
      const half = sideOfFold(page, alongTurn(page, page.width / 2, page.height / 2), true);
      expect([inside(half, 0, page.height), inside(half, page.width, 0)]).toEqual([false, true]);
      // The back of the page mirrors every corner to the other side of the fold: at the end beyond the window
      const values = mirrorAtFold(end).match(/-?[\d.]+/g)!.map(Number);
      const [tx, ty, a, b, c, d] = values as [number, number, number, number, number, number];
      for (const [x, y] of corners) {
        const [dx, dy] = [x, y - page.height];
        const at = [tx + a * dx + c * dy, page.height + ty + b * dx + d * dy] as const;
        expect(at[0] >= page.width + page.right - 1 || at[1] <= -page.above + 1).toBe(true);
      }
    }
    // Long enough to see, short enough not to hold anybody up
    expect(WELCOME_EXIT_MS).toBeGreaterThanOrEqual(500);
    expect(WELCOME_EXIT_MS).toBeLessThanOrEqual(1100);
  });

  it('marks the screen as leaving, so taps already reach the app underneath', () => {
    const html = renderToStaticMarkup(createElement(WelcomeDialog, { project: createSampleProject(), leaving: true, ...props }));
    expect(html).toContain('welcome-backdrop leaving');
    expect(html).toContain('inert');
    expect(styles).toMatch(/\.welcome-backdrop\.leaving \{[^}]*pointer-events: none/);
  });
});
